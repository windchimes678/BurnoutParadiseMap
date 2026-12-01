/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Crosshair, Plug, Unplug, X } from 'lucide-react';
import { LocationSearch, SearchableLocation } from './components/LocationSearch';
import { MapControls } from './components/MapControls';
import { VectorMapCanvas } from './components/VectorMapCanvas';
import { useGpsTelemetry } from './hooks/useGpsTelemetry';
import {
  DriveTheme,
  MapLayerVisibility,
  MapPOI,
  RoadLookupResult,
  SpeedUnit,
} from './types/navigation';
import { formatCardinalHeading, lookupRoadAt } from './utils/mapLookup';

const STORAGE_KEYS = {
  theme: 'pgps_theme',
  unit: 'pgps_unit',
  wsHost: 'pgps_ws_host',
  wsPort: 'pgps_ws_port',
};

interface InspectedPoint {
  x: number;
  z: number;
  lookup: RoadLookupResult;
  poi?: MapPOI;
}

export default function App() {
  const [theme, setTheme] = useState<DriveTheme>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.theme);
    if (saved === 'light' || saved === 'dark') return saved;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });

  const [unit, setUnit] = useState<SpeedUnit>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.unit);
    return saved === 'kmh' ? 'kmh' : 'mph';
  });

  const [wsHost, setWsHost] = useState<string>(
    () => localStorage.getItem(STORAGE_KEYS.wsHost) || window.location.hostname || '192.168.1.100'
  );
  const [wsPort, setWsPort] = useState<string>(
    () => localStorage.getItem(STORAGE_KEYS.wsPort) || '8765'
  );
  const [wsEnabled, setWsEnabled] = useState(false);
  const [wsPanelOpen, setWsPanelOpen] = useState(false);

  const [layers, setLayers] = useState<MapLayerVisibility>({
    pois: true,
    trafficLanes: true,
    shortcuts: true,
    streetLabels: true,
    collectibles: false,
  });

  const [followCar, setFollowCar] = useState(true);
  const [headingUp, setHeadingUp] = useState(false);
  const [zoomSignal, setZoomSignal] = useState({ delta: 0, seq: 0 });
  const [overviewSignal, setOverviewSignal] = useState(0);
  const [focusSignal, setFocusSignal] = useState({ x: 0, z: 0, zoom: 0.45, seq: 0 });
  const [inspected, setInspected] = useState<InspectedPoint | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    localStorage.setItem(STORAGE_KEYS.theme, theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.unit, unit);
  }, [unit]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.wsHost, wsHost);
  }, [wsHost]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.wsPort, wsPort);
  }, [wsPort]);

  const { frame, status, lastError, pushFrame } = useGpsTelemetry({
    wsEnabled,
    wsHost,
    wsPort,
  });

  // Auto-connect when served directly by the mod's built-in HTTP server (http://<PC-IP>:8765/)
  useEffect(() => {
    if (window.location.protocol !== 'http:' || !window.location.hostname) return;
    const port = window.location.port || '80';
    if (port === '3000' || port === '5173') return;

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 2500);

    fetch('/telemetry', { cache: 'no-store', signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && typeof data.x === 'number' && typeof data.z === 'number') {
          setWsHost(window.location.hostname);
          setWsPort(port);
          pushFrame(data);
          setWsEnabled(true);
        }
      })
      .catch(() => {
        // Not served by telemetry mod; stay in standby
      })
      .finally(() => {
        window.clearTimeout(timer);
      });

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [pushFrame]);

  const liveRoad = useMemo(
    () => lookupRoadAt(frame.x, frame.z, frame.y),
    [Math.round(frame.x / 6), Math.round(frame.y / 3), Math.round(frame.z / 6)]
  );

  const handleToggleLayer = useCallback((key: keyof MapLayerVisibility) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const handleSelectSearchLocation = useCallback((loc: SearchableLocation) => {
    setFollowCar(false);
    setHeadingUp(false);
    setFocusSignal((s) => ({ x: loc.x, z: loc.z, zoom: loc.zoom, seq: s.seq + 1 }));
    const lookup = lookupRoadAt(loc.x, loc.z);
    setInspected({
      x: loc.x,
      z: loc.z,
      lookup,
      poi: loc.poi,
    });
  }, []);

  const displaySpeed =
    unit === 'mph' ? Math.round(frame.speedMps * 2.23694) : Math.round(frame.speedMps * 3.6);
  const cardinal = formatCardinalHeading(frame.headingDeg);

  const statusText =
    status === 'connected'
      ? frame.inGame
        ? 'Wi-Fi GPS Live'
        : 'Connected · In Menu'
      : status === 'connecting'
        ? 'Connecting'
        : status === 'disconnected'
          ? 'Reconnecting'
          : 'GPS Standby';

  const hudPrimaryTitle =
    status === 'connected' && !frame.inGame ? 'In Menu · Standby' : liveRoad.streetName;

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#9CC7F7] dark:bg-[#0F2138] select-none">
      {/* Full-bleed Game-Accurate Vector Map */}
      <VectorMapCanvas
        theme={theme}
        frame={frame}
        layers={layers}
        selectedPin={
          inspected
            ? {
                x: inspected.x,
                z: inspected.z,
                label: inspected.poi?.name ?? inspected.lookup.streetName,
              }
            : null
        }
        followCar={followCar}
        headingUp={headingUp}
        zoomSignal={zoomSignal}
        overviewSignal={overviewSignal}
        focusSignal={focusSignal}
        onBreakFollow={() => setFollowCar(false)}
        onToggleHeadingUp={() => {
          setFollowCar(true);
          setHeadingUp((h) => !h);
        }}
        onSelectPoint={(x, z, lookup, poi) => setInspected({ x, z, lookup, poi })}
      />

      {/* Top-Left Compact Live GPS HUD & Location Search */}
      <div className="pointer-events-none fixed top-3 left-3 z-20 pt-safe flex flex-col gap-2 w-[calc(100vw-88px)] sm:w-80 max-w-sm">
        <LocationSearch theme={theme} onSelect={handleSelectSearchLocation} />
        <div className="pointer-events-auto rounded-xl bg-[var(--md-surface)]/95 backdrop-blur-md border border-[var(--md-outline)] shadow-sm px-3.5 py-2.5">
          <div className="flex items-center justify-between gap-2.5">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-[var(--md-on-surface)] truncate">
                {hudPrimaryTitle}
              </div>
              <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[var(--md-on-surface-variant)] truncate">
                {status === 'connected' && frame.inGame && (
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"
                    aria-hidden="true"
                  />
                )}
                <span className="truncate">{liveRoad.districtName}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tabular shrink-0">
                  {Math.round(frame.x)}, {Math.round(frame.y)}, {Math.round(frame.z)}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div className="text-right">
                <div className="text-base font-bold font-mono-tabular leading-none text-[var(--md-on-surface)]">
                  {displaySpeed}
                </div>
                <div className="mt-0.5 text-[10px] font-medium text-[var(--md-on-surface-variant)] tabular-nums">
                  {unit.toUpperCase()} · {cardinal}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setWsPanelOpen((v) => !v)}
                aria-label="Configure Wi-Fi GPS socket"
                aria-expanded={wsPanelOpen}
                title={statusText}
                className={`min-h-[44px] min-w-[44px] rounded-lg border flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-primary)] cursor-pointer ${
                  status === 'connected'
                    ? 'bg-emerald-500/12 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                    : wsEnabled
                      ? 'bg-amber-500/12 border-amber-500/40 text-amber-700 dark:text-amber-300'
                      : 'bg-[var(--md-surface-variant)] border-[var(--md-outline)] text-[var(--md-on-surface)]'
                }`}
              >
                {wsEnabled ? <Plug className="w-4 h-4" /> : <Unplug className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {wsPanelOpen && (
            <div className="mt-2.5 pt-2.5 border-t border-[var(--md-outline)] space-y-2 text-xs">
              <div className="flex items-center justify-between text-[11px] text-[var(--md-on-surface-variant)]">
                <span>Wi-Fi GPS WebSocket</span>
                <span className="font-medium text-[var(--md-on-surface)]">{statusText}</span>
              </div>

              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={wsHost}
                  onChange={(e) => setWsHost(e.target.value)}
                  placeholder="192.168.1.100"
                  aria-label="PC Host IP"
                  className="w-full min-w-0 min-h-[38px] rounded-lg border border-[var(--md-outline)] bg-[var(--md-surface-variant)] px-2.5 py-1.5 text-xs font-mono-tabular text-[var(--md-on-surface)] focus:outline-none focus:border-[var(--md-primary)]"
                />
                <input
                  type="text"
                  value={wsPort}
                  onChange={(e) => setWsPort(e.target.value)}
                  placeholder="8765"
                  aria-label="WebSocket Port"
                  className="w-16 shrink-0 min-h-[38px] rounded-lg border border-[var(--md-outline)] bg-[var(--md-surface-variant)] px-2 py-1.5 text-xs font-mono-tabular text-[var(--md-on-surface)] focus:outline-none focus:border-[var(--md-primary)]"
                />
                <button
                  type="button"
                  onClick={() => setWsEnabled((e) => !e)}
                  className={`shrink-0 min-h-[38px] px-3 py-1.5 rounded-lg font-semibold text-xs whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-primary)] cursor-pointer ${
                    wsEnabled
                      ? 'bg-[var(--md-surface-container)] text-[var(--md-on-surface)]'
                      : 'bg-[var(--md-primary)] text-white dark:text-[#16181C] hover:opacity-90'
                  }`}
                >
                  {wsEnabled ? 'Disconnect' : 'Connect'}
                </button>
              </div>

              {lastError && (
                <div className="text-[11px] text-amber-700 dark:text-amber-300 leading-snug">
                  {lastError}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Top-Right Vector Map Toolbar */}
      <div className="pointer-events-none fixed top-3 right-3 z-20 pt-safe">
        <MapControls
          theme={theme}
          unit={unit}
          followCar={followCar}
          headingUp={headingUp}
          layers={layers}
          onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          onToggleHeadingUp={() => {
            setFollowCar(true);
            setHeadingUp((h) => !h);
          }}
          onRecenter={() => setFollowCar(true)}
          onOverviewCity={() => {
            setFollowCar(false);
            setHeadingUp(false);
            setOverviewSignal((s) => s + 1);
          }}
          onZoomIn={() => setZoomSignal((s) => ({ delta: 1, seq: s.seq + 1 }))}
          onZoomOut={() => setZoomSignal((s) => ({ delta: -1, seq: s.seq + 1 }))}
          onToggleLayer={handleToggleLayer}
          onToggleUnit={() => setUnit((u) => (u === 'mph' ? 'kmh' : 'mph'))}
        />
      </div>

      {/* Bottom-Left Compact Coordinate Inspector Bar (on map click) */}
      {inspected && (
        <div className="pointer-events-none fixed bottom-3 left-3 right-3 sm:right-auto z-20 pb-safe flex justify-start">
          <div className="pointer-events-auto flex items-center gap-3 rounded-xl bg-[var(--md-surface)]/95 backdrop-blur-md border border-[var(--md-outline)] shadow-md px-3.5 py-2.5 max-w-md w-full sm:w-auto">
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-[var(--md-on-surface)] truncate">
                {inspected.poi?.name ?? inspected.lookup.streetName}
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--md-on-surface-variant)] truncate">
                {inspected.lookup.districtName} ·{' '}
                <span className="font-mono-tabular">
                  ({Math.round(inspected.x)}, {Math.round(inspected.lookup.elevationY)},{' '}
                  {Math.round(inspected.z)})
                </span>
              </div>
            </div>

            {!wsEnabled && (
              <button
                type="button"
                onClick={() => {
                  pushFrame({
                    x: inspected.x,
                    y: inspected.lookup.elevationY,
                    z: inspected.z,
                    speedMps: 0,
                  });
                  setFollowCar(true);
                }}
                className="min-h-[42px] sm:min-h-[38px] px-3 rounded-lg bg-[var(--md-primary)] text-white dark:text-[#16181C] text-xs font-semibold whitespace-nowrap shrink-0 flex items-center gap-1.5 hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-primary)] transition-opacity cursor-pointer"
              >
                <Crosshair className="w-3.5 h-3.5" />
                <span>Move GPS</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setInspected(null)}
              aria-label="Close coordinate inspector"
              className="min-h-[42px] min-w-[42px] sm:min-h-[38px] sm:min-w-[38px] rounded-lg hover:bg-[var(--md-surface-variant)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-primary)] flex items-center justify-center text-[var(--md-on-surface-variant)] cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
