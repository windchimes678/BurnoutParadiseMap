import { useCallback, useEffect, useRef, useState } from 'react';
import { GpsConnectionStatus, TelemetryFrame } from '../types/navigation';

// Default spawn: Paradise Square (Downtown Paradise)
const DEFAULT_FRAME: TelemetryFrame = {
  x: 1389,
  y: 12,
  z: -1220,
  headingDeg: 0,
  speedMps: 0,
  inGame: false,
  timestamp: Date.now(),
};

export interface ParadiseGpsBridge {
  pushFrame: (partial: Partial<TelemetryFrame> & { x: number; z: number }) => void;
  getLastFrame: () => TelemetryFrame;
}

declare global {
  interface Window {
    __PARADISE_GPS__?: ParadiseGpsBridge;
  }
}

interface UseGpsTelemetryOptions {
  wsEnabled: boolean;
  wsHost: string;
  wsPort: string;
}

export function useGpsTelemetry({ wsEnabled, wsHost, wsPort }: UseGpsTelemetryOptions) {
  const [frame, setFrame] = useState<TelemetryFrame>(DEFAULT_FRAME);
  const [status, setStatus] = useState<GpsConnectionStatus>('idle');
  const [lastError, setLastError] = useState<string | null>(null);
  const frameRef = useRef<TelemetryFrame>(DEFAULT_FRAME);

  const pushFrame = useCallback(
    (data: Partial<TelemetryFrame> & { x: number; z: number }) => {
      const prev = frameRef.current;
      const next: TelemetryFrame = {
        x: data.x,
        y: typeof data.y === 'number' && Number.isFinite(data.y) ? data.y : prev.y,
        z: data.z,
        headingDeg:
          typeof data.headingDeg === 'number' && Number.isFinite(data.headingDeg)
            ? ((data.headingDeg % 360) + 360) % 360
            : prev.headingDeg,
        speedMps:
          typeof data.speedMps === 'number' && Number.isFinite(data.speedMps) ? data.speedMps : 0,
        inGame: data.inGame !== false,
        timestamp: Date.now(),
      };
      frameRef.current = next;
      setFrame(next);
    },
    []
  );

  // Expose window.__PARADISE_GPS__ and window.postMessage bridge for external mod / test tools
  useEffect(() => {
    window.__PARADISE_GPS__ = {
      pushFrame,
      getLastFrame: () => frameRef.current,
    };

    const onMessage = (evt: MessageEvent) => {
      const payload = evt.data;
      if (
        payload &&
        typeof payload === 'object' &&
        payload.type === 'PARADISE_GPS_FRAME' &&
        typeof payload.x === 'number' &&
        typeof payload.z === 'number'
      ) {
        pushFrame(payload);
      }
    };

    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      delete window.__PARADISE_GPS__;
    };
  }, [pushFrame]);

  // Real-time LAN WebSocket receiver
  useEffect(() => {
    if (!wsEnabled) {
      setStatus('idle');
      setLastError(null);
      return;
    }

    const cleanHost = wsHost.trim() || '192.168.1.100';
    const cleanPort = wsPort.trim() || '8765';
    const isHttps = window.location.protocol === 'https:' && window.location.hostname !== 'localhost';
    const url = `ws://${cleanHost}:${cleanPort}/ws`;

    let ws: WebSocket | null = null;
    let reconnectTimer: number | undefined;
    let closed = false;

    const connect = () => {
      if (closed) return;
      setStatus('connecting');
      setLastError(
        isHttps
          ? `HTTPS pages block ws:// LAN sockets. Open http://${cleanHost}:${cleanPort} on local Wi-Fi.`
          : null
      );

      try {
        ws = new WebSocket(url);
        ws.onopen = () => {
          setStatus('connected');
          setLastError(null);
        };
        ws.onmessage = (evt) => {
          try {
            const data = JSON.parse(evt.data as string);
            if (typeof data.x === 'number' && typeof data.z === 'number') {
              pushFrame(data);
            }
          } catch {
            // Ignore malformed packets
          }
        };
        ws.onerror = () => {
          setStatus('disconnected');
          if (!isHttps) {
            setLastError(`Cannot reach ${url}`);
          }
        };
        ws.onclose = () => {
          if (!closed) {
            setStatus('disconnected');
            reconnectTimer = window.setTimeout(connect, 2500);
          }
        };
      } catch (err) {
        setStatus('disconnected');
        setLastError(err instanceof Error ? err.message : 'WebSocket connection error');
      }
    };

    connect();
    return () => {
      closed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [wsEnabled, wsHost, wsPort, pushFrame]);

  return {
    frame,
    status,
    lastError,
    pushFrame,
  };
}
