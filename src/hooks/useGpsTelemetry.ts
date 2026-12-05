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
      const inGame = data.inGame !== false;
      const hasKey = (k: keyof TelemetryFrame) => Object.prototype.hasOwnProperty.call(data, k);
      const cleanStr = (v: unknown) =>
        typeof v === 'string' && v.trim().length > 0 ? v.trim() : undefined;
      const cleanNum = (v: unknown) => {
        if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
        return Object.is(v, -0) ? 0 : v;
      };
      const cleanBool = (v: unknown) => (typeof v === 'boolean' ? v : undefined);

      const nextRaceActive =
        !inGame
          ? false
          : typeof data.raceActive === 'boolean'
            ? data.raceActive
            : prev.raceActive;
      const raceCleared = !inGame || nextRaceActive === false;

      const nextEventActive =
        !inGame
          ? false
          : typeof data.eventActive === 'boolean'
            ? data.eventActive
            : prev.eventActive;
      const eventCleared = !inGame || nextEventActive === false;

      let nextPlayers = prev.players;
      if (!inGame) {
        nextPlayers = [];
      } else if (hasKey('players') && Array.isArray(data.players)) {
        const parsed: NonNullable<TelemetryFrame['players']> = [];
        for (const raw of data.players) {
          if (!raw || typeof raw !== 'object') continue;
          const x = cleanNum(raw.x);
          const z = cleanNum(raw.z);
          if (x === undefined || z === undefined) continue;
          const h = cleanNum(raw.headingDeg) ?? 0;
          parsed.push({
            slot: cleanNum(raw.slot) ?? parsed.length,
            x,
            y: cleanNum(raw.y) ?? 0,
            z,
            headingDeg: ((h % 360) + 360) % 360,
            speedMps: cleanNum(raw.speedMps) ?? 0,
            vehicleId: cleanStr(raw.vehicleId),
            name: cleanStr(raw.name),
            paintColour: cleanNum(raw.paintColour),
            paintPalette: cleanNum(raw.paintPalette),
            crashing: cleanBool(raw.crashing),
          });
        }
        nextPlayers = parsed;
      }

      const next: TelemetryFrame = {
        x: data.x,
        y: cleanNum(data.y) ?? prev.y,
        z: data.z,
        headingDeg:
          typeof data.headingDeg === 'number' && Number.isFinite(data.headingDeg)
            ? ((data.headingDeg % 360) + 360) % 360
            : prev.headingDeg,
        speedMps: cleanNum(data.speedMps) ?? 0,
        inGame,
        timestamp: Date.now(),

        vehicleId: !inGame
          ? undefined
          : hasKey('vehicleId')
            ? cleanStr(data.vehicleId)
            : prev.vehicleId,
        vehicleName: !inGame
          ? undefined
          : hasKey('vehicleName')
            ? cleanStr(data.vehicleName)
            : prev.vehicleName,
        vehicleMfg: !inGame
          ? undefined
          : hasKey('vehicleMfg')
            ? cleanStr(data.vehicleMfg)
            : prev.vehicleMfg,
        vehicleType: !inGame
          ? undefined
          : hasKey('vehicleType')
            ? cleanNum(data.vehicleType)
            : prev.vehicleType,
        boostType: !inGame
          ? undefined
          : hasKey('boostType')
            ? cleanNum(data.boostType)
            : prev.boostType,
        boostCurrent: !inGame
          ? undefined
          : hasKey('boostCurrent')
            ? cleanNum(data.boostCurrent)
            : prev.boostCurrent,
        boostMax: !inGame
          ? undefined
          : hasKey('boostMax')
            ? cleanNum(data.boostMax)
            : prev.boostMax,
        boostTime: !inGame
          ? undefined
          : hasKey('boostTime')
            ? cleanNum(data.boostTime)
            : prev.boostTime,
        boostFull: !inGame
          ? undefined
          : hasKey('boostFull')
            ? cleanBool(data.boostFull)
            : prev.boostFull,
        paintColour: !inGame
          ? undefined
          : hasKey('paintColour')
            ? cleanNum(data.paintColour)
            : prev.paintColour,
        paintPalette: !inGame
          ? undefined
          : hasKey('paintPalette')
            ? cleanNum(data.paintPalette)
            : prev.paintPalette,
        livery: !inGame
          ? undefined
          : hasKey('livery')
            ? cleanNum(data.livery)
            : prev.livery,
        crashing: !inGame
          ? undefined
          : hasKey('crashing')
            ? cleanBool(data.crashing)
            : prev.crashing,
        deformed: !inGame
          ? undefined
          : hasKey('deformed')
            ? cleanBool(data.deformed)
            : prev.deformed,
        touchingWall: !inGame
          ? undefined
          : hasKey('touchingWall')
            ? cleanBool(data.touchingWall)
            : prev.touchingWall,
        inAir: !inGame
          ? undefined
          : hasKey('inAir')
            ? cleanBool(data.inAir)
            : prev.inAir,

        streetId: !inGame
          ? undefined
          : hasKey('streetId')
            ? cleanNum(data.streetId)
            : prev.streetId,
        timeOfDay: !inGame
          ? undefined
          : hasKey('timeOfDay')
            ? cleanNum(data.timeOfDay)
            : prev.timeOfDay,

        eventActive: nextEventActive,
        eventType: eventCleared
          ? undefined
          : hasKey('eventType')
            ? cleanNum(data.eventType)
            : prev.eventType,
        eventOnline: eventCleared
          ? undefined
          : hasKey('eventOnline')
            ? cleanBool(data.eventOnline)
            : prev.eventOnline,
        eventTimerSec: eventCleared
          ? undefined
          : hasKey('eventTimerSec')
            ? cleanNum(data.eventTimerSec)
            : prev.eventTimerSec,
        eventScore: eventCleared
          ? undefined
          : hasKey('eventScore')
            ? cleanNum(data.eventScore)
            : prev.eventScore,
        eventTarget: eventCleared
          ? undefined
          : hasKey('eventTarget')
            ? cleanNum(data.eventTarget)
            : prev.eventTarget,
        eventProgress: eventCleared
          ? undefined
          : hasKey('eventProgress')
            ? cleanNum(data.eventProgress)
            : prev.eventProgress,

        raceActive: nextRaceActive,
        raceFinishName: raceCleared
          ? undefined
          : cleanStr(data.raceFinishName) ?? prev.raceFinishName,
        raceFinishX: raceCleared
          ? undefined
          : cleanNum(data.raceFinishX) ?? prev.raceFinishX,
        raceFinishY: raceCleared
          ? undefined
          : cleanNum(data.raceFinishY) ?? prev.raceFinishY,
        raceFinishZ: raceCleared
          ? undefined
          : cleanNum(data.raceFinishZ) ?? prev.raceFinishZ,

        players: nextPlayers,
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
