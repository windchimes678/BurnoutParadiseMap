/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  CornerUpLeft,
  CornerUpRight,
  Crosshair,
  Flag,
  List,
  Maximize2,
  Navigation,
  Plug,
  RotateCcw,
  Unplug,
  X,
} from 'lucide-react';
import { LocationSearch, SearchableLocation } from './components/LocationSearch';
import { MapCameraControls, MapUtilityControls } from './components/MapControls';
import { VectorMapCanvas } from './components/VectorMapCanvas';
import { POI_CATEGORY_META } from './data/paradisePOIs';
import { useGpsTelemetry } from './hooks/useGpsTelemetry';
import {
  ComputedRoute,
  DriveTheme,
  MapLayerVisibility,
  MapPOI,
  RoadLookupResult,
  RouteDestination,
  RouteManeuverType,
  SpeedUnit,
} from './types/navigation';
import { formatCardinalHeading, lookupRoadAt } from './utils/mapLookup';
import {
  computeRouteProgress,
  findFastestRoute,
  formatEta,
  formatRouteDistance,
} from './utils/routePlanner';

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
  collectibleLabel?: string;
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
  const [driveZoomSignal, setDriveZoomSignal] = useState({ minZoom: 0.56, seq: 0 });
  const [fitBoundsSignal, setFitBoundsSignal] = useState({
    minX: 0,
    maxX: 0,
    minZ: 0,
    maxZ: 0,
    seq: 0,
  });
  const [inspected, setInspected] = useState<InspectedPoint | null>(null);
  const [destination, setDestination] = useState<RouteDestination | null>(null);
  const [activeRoute, setActiveRoute] = useState<ComputedRoute | null>(null);
  const [stepsOpen, setStepsOpen] = useState(false);
  const lastRerouteAtRef = useRef(0);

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

  // Desktop keyboard shortcuts (+ / - zoom, C center, H heading-up, Esc dismiss)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      if (e.key === '+' || e.key === '=') {
        setZoomSignal((s) => ({ delta: 1, seq: s.seq + 1 }));
      } else if (e.key === '-' || e.key === '_') {
        setZoomSignal((s) => ({ delta: -1, seq: s.seq + 1 }));
      } else if (e.key === 'c' || e.key === 'C') {
        setFollowCar(true);
      } else if (e.key === 'h' || e.key === 'H') {
        setFollowCar(true);
        setHeadingUp((h) => !h);
      } else if (e.key === 'Escape') {
        setInspected(null);
        setStepsOpen(false);
        setWsPanelOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const liveRoad = useMemo(
    () => lookupRoadAt(frame.x, frame.z, frame.y),
    [Math.round(frame.x / 6), Math.round(frame.y / 3), Math.round(frame.z / 6)]
  );

  const fitRouteBounds = useCallback((route: ComputedRoute) => {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < route.points.length; i++) {
      const p = route.points[i];
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
    if (Number.isFinite(minX)) {
      setFollowCar(false);
      setHeadingUp(false);
      setFitBoundsSignal((s) => ({ minX, maxX, minZ, maxZ, seq: s.seq + 1 }));
    }
  }, []);

  const enterDriveView = useCallback(() => {
    setFollowCar(true);
    setHeadingUp(true);
    setDriveZoomSignal((s) => ({ minZoom: 0.56, seq: s.seq + 1 }));
  }, []);

  const startNavigation = useCallback(
    (dest: RouteDestination, previewRoute = true) => {
      setDestination(dest);
      const computed = findFastestRoute(frame.x, frame.z, frame.y, dest);
      setActiveRoute(computed);
      setStepsOpen(false);
      lastRerouteAtRef.current = Date.now();
      setInspected(null);
      if (computed && previewRoute) {
        fitRouteBounds(computed);
      }
    },
    [fitRouteBounds, frame.x, frame.y, frame.z]
  );

  const clearNavigation = useCallback(() => {
    setDestination(null);
    setActiveRoute(null);
    setStepsOpen(false);
  }, []);

  const routeProgress = useMemo(() => {
    if (!activeRoute) return null;
    return computeRouteProgress(activeRoute, frame.x, frame.z, frame.speedMps);
  }, [activeRoute, frame.speedMps, frame.x, frame.z]);

  // Auto-reroute when car leaves the active route corridor (> 65m off-path)
  useEffect(() => {
    if (!destination || !activeRoute || !routeProgress || routeProgress.arrived) return;
    if (routeProgress.distanceToRouteM <= 65) return;

    const now = Date.now();
    if (now - lastRerouteAtRef.current < 600) return;
    lastRerouteAtRef.current = now;

    const updated = findFastestRoute(frame.x, frame.z, frame.y, destination);
    if (updated) {
      setActiveRoute(updated);
    }
  }, [activeRoute, destination, frame.x, frame.y, frame.z, routeProgress]);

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

  const handleRouteSearchLocation = useCallback(
    (loc: SearchableLocation) => {
      startNavigation(
        {
          x: loc.x,
          z: loc.z,
          name: loc.name,
          subtitle: loc.subtitle,
          poi: loc.poi,
        },
        true
      );
    },
    [startNavigation]
  );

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

  const isDriveViewActive = followCar && headingUp;
  const nextTurnPoint =
    routeProgress && !routeProgress.arrived
      ? { x: routeProgress.nextStep.x, z: routeProgress.nextStep.z }
      : null;

  const inspectedTitle =
    inspected?.collectibleLabel ?? inspected?.poi?.name ?? inspected?.lookup.streetName ?? '';
  const inspectedDistM = inspected
    ? Math.hypot(inspected.x - frame.x, inspected.z - frame.z)
    : 0;

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#9CC7F7] dark:bg-[#0F2138] select-none">
      {/* Full-bleed Game-Accurate Vector Map */}
      <VectorMapCanvas
        theme={theme}
        unit={unit}
        frame={frame}
        layers={layers}
        selectedPin={
          inspected
            ? {
                x: inspected.x,
                z: inspected.z,
                label: inspectedTitle,
              }
            : null
        }
        activeRoute={activeRoute}
        nextTurnPoint={nextTurnPoint}
        followCar={followCar}
        headingUp={headingUp}
        zoomSignal={zoomSignal}
        overviewSignal={overviewSignal}
        focusSignal={focusSignal}
        fitBoundsSignal={fitBoundsSignal}
        driveZoomSignal={driveZoomSignal}
        onBreakFollow={() => setFollowCar(false)}
        onToggleHeadingUp={() => {
          setFollowCar(true);
          setHeadingUp((h) => !h);
        }}
        onSelectPoint={(x, z, lookup, poi, collectibleLabel) =>
          setInspected({ x, z, lookup, poi, collectibleLabel })
        }
      />

      {/* Top-Left Location Search & Neutral Live GPS Telemetry Card */}
      <div className="pointer-events-none fixed top-3 left-3 z-30 pt-safe flex flex-col gap-2 w-[calc(100vw-76px)] sm:w-84 max-w-sm">
        <LocationSearch
          theme={theme}
          carPos={{ x: frame.x, z: frame.z }}
          unit={unit}
          onSelect={handleSelectSearchLocation}
          onRoute={handleRouteSearchLocation}
        />

        {/* Neutral Live GPS Telemetry Card */}
        <div className="pointer-events-auto rounded-2xl bg-[var(--md-surface)]/95 backdrop-blur-md border border-[var(--md-outline)] shadow-sm px-3.5 py-2">
          <div className="flex items-center justify-between gap-2.5">
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-semibold text-[var(--md-on-surface)] truncate">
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
                className={`min-h-[40px] min-w-[40px] rounded-xl border flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-primary)] cursor-pointer ${
                  status === 'connected'
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                    : wsEnabled
                      ? 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300'
                      : 'bg-[var(--md-surface-variant)] border-[var(--md-outline)] text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)]'
                }`}
              >
                {wsEnabled ? <Plug className="w-4 h-4" /> : <Unplug className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {wsPanelOpen && (
            <div className="mt-2 pt-2 border-t border-[var(--md-outline)] space-y-2 text-xs">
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
                  className="w-full min-w-0 min-h-[40px] rounded-lg border border-[var(--md-outline)] bg-[var(--md-surface-variant)] px-2.5 py-1.5 text-xs font-mono-tabular text-[var(--md-on-surface)] focus:outline-none focus:border-[var(--md-primary)]"
                />
                <input
                  type="text"
                  value={wsPort}
                  onChange={(e) => setWsPort(e.target.value)}
                  placeholder="8765"
                  aria-label="WebSocket Port"
                  className="w-16 shrink-0 min-h-[40px] rounded-lg border border-[var(--md-outline)] bg-[var(--md-surface-variant)] px-2 py-1.5 text-xs font-mono-tabular text-[var(--md-on-surface)] focus:outline-none focus:border-[var(--md-primary)]"
                />
                <button
                  type="button"
                  onClick={() => setWsEnabled((e) => !e)}
                  className={`shrink-0 min-h-[40px] px-3 py-1.5 rounded-lg font-semibold text-xs whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-primary)] cursor-pointer ${
                    wsEnabled
                      ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 hover:bg-rose-500/25'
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

      {/* Top-Right Utility Controls (Theme & Layers/Units) */}
      <div className="pointer-events-none fixed top-3 right-3 z-30 pt-safe">
        <MapUtilityControls
          theme={theme}
          unit={unit}
          layers={layers}
          onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
          onToggleLayer={handleToggleLayer}
          onToggleUnit={() => setUnit((u) => (u === 'mph' ? 'kmh' : 'mph'))}
        />
      </div>

      {/* Bottom Ergonomic Stack: Thumb-Zone Camera Controls + Inspector + Green Drive View Tile */}
      <div className="pointer-events-none fixed bottom-3 left-3 right-3 z-20 pb-safe flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        {/* Bottom-Right Thumb-Zone Camera Controls (above bottom cards on mobile, bottom-right on desktop) */}
        <div className="self-end order-1 sm:order-2">
          <MapCameraControls
            followCar={followCar}
            headingUp={headingUp}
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
          />
        </div>

        {/* Bottom-Left Stack: Coordinate/POI Inspector + Green Drive View Tile */}
        <div className="order-2 sm:order-1 flex flex-col items-start gap-2 w-full sm:w-96 max-w-md">
          {inspected && (
            <div className="pointer-events-auto w-full rounded-2xl bg-[var(--md-surface)]/95 backdrop-blur-md border border-[var(--md-outline)] shadow-lg px-3.5 py-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-[var(--md-on-surface)] truncate">
                    {inspectedTitle}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--md-on-surface-variant)] truncate">
                    {inspected.poi
                      ? `${POI_CATEGORY_META[inspected.poi.type].label} · ${inspected.lookup.districtName}`
                      : inspected.lookup.districtName}
                    <span aria-hidden="true"> · </span>
                    <span className="font-mono-tabular font-medium text-[var(--md-on-surface)]/80">
                      {formatRouteDistance(inspectedDistM, unit)}
                    </span>
                    <span aria-hidden="true"> · </span>
                    <span className="font-mono-tabular">
                      ({Math.round(inspected.x)}, {Math.round(inspected.lookup.elevationY)},{' '}
                      {Math.round(inspected.z)})
                    </span>
                  </div>
                  {inspected.poi?.hint && (
                    <div className="mt-1 text-[11px] text-[var(--md-on-surface-variant)] truncate">
                      {inspected.poi.hint}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setInspected(null)}
                  aria-label="Close coordinate inspector"
                  className="min-h-[40px] min-w-[40px] -mt-1 -mr-1.5 rounded-xl hover:bg-[var(--md-surface-variant)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-primary)] flex items-center justify-center text-[var(--md-on-surface-variant)] cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="mt-2.5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    startNavigation(
                      {
                        x: inspected.x,
                        y: inspected.lookup.elevationY,
                        z: inspected.z,
                        name: inspectedTitle,
                        subtitle: inspected.lookup.districtName,
                        poi: inspected.poi,
                      },
                      true
                    )
                  }
                  className="flex-1 min-h-[44px] sm:min-h-[40px] px-3.5 rounded-xl bg-[var(--md-primary)] text-white dark:text-[#16181C] text-xs font-semibold whitespace-nowrap flex items-center justify-center gap-1.5 hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-primary)] transition-opacity cursor-pointer"
                >
                  <Navigation className="w-3.5 h-3.5" />
                  <span>Route Here</span>
                </button>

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
                      if (destination) {
                        const updated = findFastestRoute(
                          inspected.x,
                          inspected.z,
                          inspected.lookup.elevationY,
                          destination
                        );
                        if (updated) setActiveRoute(updated);
                      }
                      setFollowCar(true);
                    }}
                    className="min-h-[44px] sm:min-h-[40px] px-3 rounded-xl bg-[var(--md-surface-variant)] hover:bg-[var(--md-surface-container)] text-[var(--md-on-surface)] text-xs font-semibold whitespace-nowrap shrink-0 flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-primary)] transition-colors cursor-pointer"
                  >
                    <Crosshair className="w-3.5 h-3.5" />
                    <span>Move GPS</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Green Bottom Drive View & Turn-by-Turn Navigation Tile */}
          {destination && activeRoute && routeProgress && (
            <div className="pointer-events-auto w-full rounded-2xl bg-emerald-700/95 dark:bg-emerald-900/95 backdrop-blur-md border border-emerald-500/75 dark:border-emerald-700/80 text-white shadow-xl px-3.5 py-3">
              {stepsOpen && (
                <div className="mb-2.5 pb-2 border-b border-white/15 max-h-44 overflow-y-auto overscroll-contain space-y-1">
                  {activeRoute.steps.map((step, idx) => {
                    const isCurrent =
                      !routeProgress.arrived &&
                      step.x === routeProgress.nextStep.x &&
                      step.z === routeProgress.nextStep.z &&
                      step.instruction === routeProgress.nextStep.instruction;
                    return (
                      <div
                        key={`${idx}_${step.distanceFromStartM}`}
                        className={`flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-xs ${
                          isCurrent ? 'bg-white/18 font-semibold' : 'text-emerald-50/90'
                        }`}
                      >
                        <span className="w-6 h-6 rounded-md bg-white/15 flex items-center justify-center shrink-0">
                          <ManeuverIcon type={step.type} size="sm" />
                        </span>
                        <span className="min-w-0 flex-1 truncate">{step.instruction}</span>
                        <span className="text-[11px] font-mono-tabular text-emerald-100/80 shrink-0">
                          {formatRouteDistance(step.distanceFromStartM, unit)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0 text-white">
                  <ManeuverIcon
                    type={routeProgress.arrived ? 'arrive' : routeProgress.nextStep.type}
                  />
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-sm font-bold font-mono-tabular text-white">
                      {routeProgress.arrived
                        ? 'Arrived'
                        : formatRouteDistance(routeProgress.distanceToNextStepM, unit)}
                    </span>
                    <span className="text-[11px] font-medium font-mono-tabular text-emerald-100/90 shrink-0">
                      {formatRouteDistance(routeProgress.remainingDistanceM, unit)} ·{' '}
                      {formatEta(routeProgress.estimatedSeconds)}
                    </span>
                  </div>
                  <div className="mt-0.5 text-xs sm:text-sm font-semibold text-white truncate">
                    {routeProgress.arrived
                      ? `Arrived at ${destination.name}`
                      : routeProgress.nextStep.instruction}
                  </div>
                  <div className="mt-0.5 text-[11px] text-emerald-100/85 truncate">
                    To {destination.name} · {activeRoute.steps.length} steps
                  </div>
                </div>
              </div>

              <div className="mt-2.5 pt-2.5 border-t border-white/15 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={enterDriveView}
                  className={`flex-1 min-h-[42px] sm:min-h-[38px] px-3 rounded-xl text-xs font-semibold whitespace-nowrap flex items-center justify-center gap-1.5 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                    isDriveViewActive
                      ? 'bg-white text-emerald-900 shadow-xs'
                      : 'bg-white/18 hover:bg-white/28 text-white'
                  }`}
                >
                  <Navigation className="w-3.5 h-3.5" />
                  <span>{isDriveViewActive ? 'Drive View On' : 'Drive View'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => fitRouteBounds(activeRoute)}
                  className="min-h-[42px] sm:min-h-[38px] px-2.5 rounded-xl bg-white/12 hover:bg-white/22 text-xs font-semibold text-white whitespace-nowrap shrink-0 flex items-center gap-1 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>Overview</span>
                </button>

                <button
                  type="button"
                  onClick={() => setStepsOpen((v) => !v)}
                  aria-expanded={stepsOpen}
                  aria-label="Toggle turn-by-turn steps"
                  className="min-h-[42px] sm:min-h-[38px] px-2.5 rounded-xl bg-white/12 hover:bg-white/22 text-xs font-semibold text-white whitespace-nowrap shrink-0 flex items-center gap-1 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <List className="w-3.5 h-3.5" />
                  {stepsOpen ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronUp className="w-3.5 h-3.5" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={clearNavigation}
                  aria-label="End navigation route"
                  className="min-h-[42px] min-w-[42px] sm:min-h-[38px] sm:min-w-[38px] px-2.5 rounded-xl bg-rose-500/30 hover:bg-rose-500/45 text-xs font-semibold text-white whitespace-nowrap shrink-0 flex items-center justify-center gap-1 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <X className="w-4 h-4" />
                  <span className="hidden sm:inline">End</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function ManeuverIcon({
  type,
  size = 'md',
}: {
  type: RouteManeuverType;
  size?: 'sm' | 'md';
}) {
  const cls = size === 'sm' ? 'w-3.5 h-3.5' : 'w-5 h-5';
  switch (type) {
    case 'slight_left':
      return <ArrowUpLeft className={cls} />;
    case 'left':
    case 'sharp_left':
      return <CornerUpLeft className={cls} />;
    case 'slight_right':
      return <ArrowUpRight className={cls} />;
    case 'right':
    case 'sharp_right':
      return <CornerUpRight className={cls} />;
    case 'uturn':
      return <RotateCcw className={cls} />;
    case 'arrive':
      return <Flag className={cls} />;
    default:
      return <ArrowUp className={cls} />;
  }
}
