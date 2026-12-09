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
  Merge,
  MoveUpLeft,
  MoveUpRight,
  Navigation,
  Plug,
  RotateCcw,
  Split,
  Unplug,
  Users,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { LocationSearch, SearchableLocation } from './components/LocationSearch';
import { BooleanLayerKey, MapCameraControls, MapUtilityControls } from './components/MapControls';
import { VectorMapCanvas } from './components/VectorMapCanvas';
import { VehicleBadge } from './components/VehicleBadge';
import { PARADISE_POIS, POI_CATEGORY_META } from './data/paradisePOIs';
import { lookupStreetById } from './data/streetRules';
import { lookupVehicleById, resolvePaintInfo } from './data/vehicleCatalog';
import { useGpsTelemetry } from './hooks/useGpsTelemetry';
import { useWakeLock } from './hooks/useWakeLock';
import {
  ComputedRoute,
  DriveTheme,
  MapLayerVisibility,
  MapPOI,
  POICategory,
  RemotePlayerTelemetry,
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

const RACE_FINISH_POIS = PARADISE_POIS.filter((p) => p.isRaceFinish);

const STORAGE_KEYS = {
  theme: 'pgps_theme',
  unit: 'pgps_unit',
  wsHost: 'pgps_ws_host',
  wsPort: 'pgps_ws_port',
  allowShortcuts: 'pgps_allow_shortcuts',
  voiceEnabled: 'pgps_voice_enabled',
  view25D: 'pgps_view25d',
  layers: 'pgps_layers',
};

const DEFAULT_LAYERS: MapLayerVisibility = {
  pois: true,
  poiCategories: {
    landmark: true,
    repair_shop: true,
    gas_station: true,
    paint_shop: true,
    junkyard: true,
    car_park: true,
  },
  trafficLanes: true,
  shortcuts: true,
  streetLabels: true,
  buildings: true,
  smashGates: false,
  billboards: false,
  superJumps: true,
};

interface InspectedPoint {
  x: number;
  z: number;
  lookup: RoadLookupResult;
  poi?: MapPOI;
  collectibleLabel?: string;
  player?: RemotePlayerTelemetry;
}

function formatEventMode(eventType?: number, eventOnline?: boolean): string {
  switch (eventType) {
    case 0:
      return eventOnline ? 'Online Race' : 'Race';
    case 2:
    case 16:
      return 'Showtime';
    case 3:
      return 'Road Rage';
    case 5:
      return 'Burning Route';
    case 7:
    case 12:
    case 14:
    case 17:
      return 'Stunt Run';
    case 8:
      return 'Marked Man';
    case 10:
      return 'Freeburn Race';
    default:
      return eventOnline ? 'Online Event' : 'Active Event';
  }
}

function formatTimeOfDay(hours?: number): string | null {
  if (typeof hours !== 'number' || !Number.isFinite(hours) || hours < 0) return null;
  const wrapped = ((hours % 24) + 24) % 24;
  let hh = Math.floor(wrapped);
  let mm = Math.round((wrapped - hh) * 60);
  if (mm >= 60) {
    mm = 0;
    hh = (hh + 1) % 24;
  }
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function formatEventTimer(sec?: number): string | null {
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec <= 0) return null;
  const total = Math.ceil(sec);
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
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

  const [layers, setLayers] = useState<MapLayerVisibility>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.layers);
      if (!raw) return DEFAULT_LAYERS;
      const parsed = JSON.parse(raw) as Partial<MapLayerVisibility>;
      return {
        pois: typeof parsed.pois === 'boolean' ? parsed.pois : DEFAULT_LAYERS.pois,
        poiCategories: {
          ...DEFAULT_LAYERS.poiCategories,
          ...(parsed.poiCategories && typeof parsed.poiCategories === 'object'
            ? parsed.poiCategories
            : {}),
        },
        trafficLanes:
          typeof parsed.trafficLanes === 'boolean'
            ? parsed.trafficLanes
            : DEFAULT_LAYERS.trafficLanes,
        shortcuts:
          typeof parsed.shortcuts === 'boolean' ? parsed.shortcuts : DEFAULT_LAYERS.shortcuts,
        streetLabels:
          typeof parsed.streetLabels === 'boolean'
            ? parsed.streetLabels
            : DEFAULT_LAYERS.streetLabels,
        buildings:
          typeof parsed.buildings === 'boolean' ? parsed.buildings : DEFAULT_LAYERS.buildings,
        smashGates:
          typeof parsed.smashGates === 'boolean'
            ? parsed.smashGates
            : DEFAULT_LAYERS.smashGates,
        billboards:
          typeof parsed.billboards === 'boolean'
            ? parsed.billboards
            : DEFAULT_LAYERS.billboards,
        superJumps:
          typeof parsed.superJumps === 'boolean'
            ? parsed.superJumps
            : DEFAULT_LAYERS.superJumps,
      };
    } catch {
      return DEFAULT_LAYERS;
    }
  });

  const [followCar, setFollowCar] = useState(true);
  const [headingUp, setHeadingUp] = useState(false);
  const [view25D, setView25D] = useState<boolean>(
    () => localStorage.getItem(STORAGE_KEYS.view25D) !== 'false'
  );
  const [zoomSignal, setZoomSignal] = useState({ delta: 0, seq: 0 });
  const [overviewSignal, setOverviewSignal] = useState(0);
  const [focusSignal, setFocusSignal] = useState({ x: 0, z: 0, zoom: 0.45, seq: 0 });
  const [driveZoomSignal, setDriveZoomSignal] = useState({ minZoom: 0.56, seq: 0 });
  const [nudgeSignal, setNudgeSignal] = useState({ dx: 0, dy: 0, dRot: 0, seq: 0 });
  const [fitBoundsSignal, setFitBoundsSignal] = useState({
    minX: 0,
    maxX: 0,
    minZ: 0,
    maxZ: 0,
    seq: 0,
  });
  const [inspected, setInspected] = useState<InspectedPoint | null>(null);
  const [stepPreviewPin, setStepPreviewPin] = useState<{
    x: number;
    y?: number;
    z: number;
    label: string;
  } | null>(null);
  const [playersPanelOpen, setPlayersPanelOpen] = useState(false);
  const [destination, setDestination] = useState<RouteDestination | null>(null);
  const [activeRoute, setActiveRoute] = useState<ComputedRoute | null>(null);
  const [stepsOpen, setStepsOpen] = useState(false);
  const [allowShortcuts, setAllowShortcuts] = useState<boolean>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.allowShortcuts);
    return saved !== 'false';
  });
  const [voiceEnabled, setVoiceEnabled] = useState<boolean>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.voiceEnabled);
    return saved === 'true';
  });
  const [reroutingNotice, setReroutingNotice] = useState(false);
  const lastRerouteAtRef = useRef(0);
  const lastReroutePosRef = useRef<{ x: number; z: number; spokenAt: number }>({
    x: 0,
    z: 0,
    spokenAt: 0,
  });
  const rerouteTimerRef = useRef<number | null>(null);
  const lastSpokenKeyRef = useRef<string>('');
  const handledRaceKeyRef = useRef<string | null>(null);
  const dismissedRaceKeyRef = useRef<string | null>(null);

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

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.allowShortcuts, String(allowShortcuts));
  }, [allowShortcuts]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.view25D, String(view25D));
  }, [view25D]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.layers, JSON.stringify(layers));
    } catch {
      // Ignore storage quota errors
    }
  }, [layers]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.voiceEnabled, String(voiceEnabled));
    if (!voiceEnabled && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore browser speech synthesis cancellation failures
      }
    }
  }, [voiceEnabled]);

  const { frame, status, lastError, pushFrame } = useGpsTelemetry({
    wsEnabled,
    wsHost,
    wsPort,
  });

  useWakeLock(Boolean(activeRoute) || wsEnabled || (followCar && headingUp));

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

  // Desktop keyboard shortcuts (+ / - zoom, WASD/Arrows pan, Q/E rotate, C center, H heading-up, V 2D/3D, Esc dismiss)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }

      if (e.key === '+' || e.key === '=') {
        setZoomSignal((s) => ({ delta: 1, seq: s.seq + 1 }));
      } else if (e.key === '-' || e.key === '_') {
        setZoomSignal((s) => ({ delta: -1, seq: s.seq + 1 }));
      } else if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        setFollowCar(false);
        setHeadingUp(false);
        setNudgeSignal((s) => ({ dx: 0, dy: -1, dRot: 0, seq: s.seq + 1 }));
      } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        e.preventDefault();
        setFollowCar(false);
        setHeadingUp(false);
        setNudgeSignal((s) => ({ dx: 0, dy: 1, dRot: 0, seq: s.seq + 1 }));
      } else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        setFollowCar(false);
        setHeadingUp(false);
        setNudgeSignal((s) => ({ dx: -1, dy: 0, dRot: 0, seq: s.seq + 1 }));
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        setFollowCar(false);
        setHeadingUp(false);
        setNudgeSignal((s) => ({ dx: 1, dy: 0, dRot: 0, seq: s.seq + 1 }));
      } else if (e.key === 'q' || e.key === 'Q') {
        setFollowCar(false);
        setHeadingUp(false);
        setNudgeSignal((s) => ({ dx: 0, dy: 0, dRot: -0.14, seq: s.seq + 1 }));
      } else if (e.key === 'e' || e.key === 'E') {
        setFollowCar(false);
        setHeadingUp(false);
        setNudgeSignal((s) => ({ dx: 0, dy: 0, dRot: 0.14, seq: s.seq + 1 }));
      } else if (e.key === 'c' || e.key === 'C') {
        setStepPreviewPin(null);
        setFollowCar(true);
      } else if (e.key === 'h' || e.key === 'H') {
        setStepPreviewPin(null);
        setFollowCar(true);
        setHeadingUp((h) => !h);
      } else if (e.key === 'v' || e.key === 'V') {
        setView25D((v) => !v);
      } else if (e.key === 'Escape') {
        setInspected(null);
        setStepPreviewPin(null);
        setStepsOpen(false);
        setWsPanelOpen(false);
        setPlayersPanelOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const roadQx = Math.round(frame.x / 6);
  const roadQy = Math.round(frame.y / 3);
  const roadQz = Math.round(frame.z / 6);
  const liveRoad = useMemo(
    () => lookupRoadAt(frame.x, frame.z, frame.y),
    // Quantized to 6m horizontal / 3m vertical buckets to avoid thrashing on tiny telemetry jitter
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [roadQx, roadQy, roadQz]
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
      setStepPreviewPin(null);
      setFollowCar(false);
      setHeadingUp(false);
      setFitBoundsSignal((s) => ({ minX, maxX, minZ, maxZ, seq: s.seq + 1 }));
    }
  }, []);

  const enterDriveView = useCallback(() => {
    setStepPreviewPin(null);
    setFollowCar(true);
    setHeadingUp(true);
    setDriveZoomSignal((s) => ({ minZoom: 0.56, seq: s.seq + 1 }));
  }, []);

  const speakPrompt = useCallback(
    (text: string) => {
      if (!voiceEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.rate = 1.04;
        window.speechSynthesis.speak(utterance);
      } catch {
        // Ignore browsers blocking speech synthesis without gesture
      }
    },
    [voiceEnabled]
  );

  const startNavigation = useCallback(
    (dest: RouteDestination, previewRoute = true) => {
      setDestination(dest);
      const computed = findFastestRoute(frame.x, frame.z, frame.y, dest, {
        allowShortcuts,
        headingDeg: frame.headingDeg,
        speedMps: frame.speedMps,
      });
      setActiveRoute(computed);
      setStepsOpen(false);
      lastRerouteAtRef.current = Date.now();
      lastReroutePosRef.current = { x: frame.x, z: frame.z, spokenAt: lastReroutePosRef.current.spokenAt };
      lastSpokenKeyRef.current = '';
      setInspected(null);
      if (computed && previewRoute) {
        fitRouteBounds(computed);
      }
    },
    [allowShortcuts, fitRouteBounds, frame.headingDeg, frame.speedMps, frame.x, frame.y, frame.z]
  );

  const clearNavigation = useCallback(() => {
    if (frame.raceActive && handledRaceKeyRef.current) {
      dismissedRaceKeyRef.current = handledRaceKeyRef.current;
    }
    setDestination(null);
    setActiveRoute(null);
    setStepPreviewPin(null);
    setStepsOpen(false);
    setReroutingNotice(false);
    lastSpokenKeyRef.current = '';
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore speech cancellation error
      }
    }
  }, [frame.raceActive]);

  const toggleAllowShortcuts = useCallback(() => {
    const nextVal = !allowShortcuts;
    setAllowShortcuts(nextVal);
    if (destination) {
      const updated = findFastestRoute(frame.x, frame.z, frame.y, destination, {
        allowShortcuts: nextVal,
        headingDeg: frame.headingDeg,
        speedMps: frame.speedMps,
      });
      if (updated) {
        setActiveRoute(updated);
        lastSpokenKeyRef.current = '';
      }
    }
  }, [allowShortcuts, destination, frame.headingDeg, frame.speedMps, frame.x, frame.y, frame.z]);

  const routeProgress = useMemo(() => {
    if (!activeRoute) return null;
    return computeRouteProgress(activeRoute, frame.x, frame.z, frame.speedMps, frame.y);
  }, [activeRoute, frame.speedMps, frame.x, frame.y, frame.z]);

  // Auto-reroute when car leaves the active route corridor (> 65m off-path or wrong vertical deck)
  useEffect(() => {
    if (!destination || !activeRoute || !routeProgress || routeProgress.arrived) return;
    if (routeProgress.distanceToRouteM <= 65) return;

    const now = Date.now();
    const prevPos = lastReroutePosRef.current;
    const movedSinceLastReroute = Math.hypot(frame.x - prevPos.x, frame.z - prevPos.z);
    if (now - lastRerouteAtRef.current < 1500) return;
    if (lastRerouteAtRef.current > 0 && movedSinceLastReroute < 18 && now - lastRerouteAtRef.current < 6000) {
      return;
    }
    lastRerouteAtRef.current = now;
    lastReroutePosRef.current.x = frame.x;
    lastReroutePosRef.current.z = frame.z;

    const updated = findFastestRoute(frame.x, frame.z, frame.y, destination, {
      allowShortcuts,
      headingDeg: frame.headingDeg,
      speedMps: frame.speedMps,
    });
    if (updated) {
      setActiveRoute(updated);
      lastSpokenKeyRef.current = '';
      setReroutingNotice(true);
      if (rerouteTimerRef.current) window.clearTimeout(rerouteTimerRef.current);
      rerouteTimerRef.current = window.setTimeout(() => setReroutingNotice(false), 1600);
      if (now - prevPos.spokenAt >= 5000) {
        lastReroutePosRef.current.spokenAt = now;
        speakPrompt(routeProgress.isOffRouteVertically ? 'Wrong level, rerouting' : 'Rerouting');
      }
    }
  }, [
    activeRoute,
    allowShortcuts,
    destination,
    frame.headingDeg,
    frame.speedMps,
    frame.x,
    frame.y,
    frame.z,
    routeProgress,
    speakPrompt,
  ]);

  // Hands-free voice prompts for upcoming turns & arrival
  useEffect(() => {
    if (!voiceEnabled || !routeProgress || !destination) return;
    if (routeProgress.arrived) {
      const key = `arrived_${destination.name}`;
      if (lastSpokenKeyRef.current !== key) {
        lastSpokenKeyRef.current = key;
        speakPrompt(`You have arrived at ${destination.name}`);
      }
      return;
    }

    const d = routeProgress.distanceToNextStepM;
    const idx = routeProgress.nextStepIndex;
    if (d <= 130) {
      const key = `near_${idx}`;
      if (lastSpokenKeyRef.current !== key) {
        lastSpokenKeyRef.current = key;
        speakPrompt(routeProgress.nextStep.instruction);
      }
    } else if (d <= 450) {
      const key = `prep_${idx}`;
      if (lastSpokenKeyRef.current !== key && lastSpokenKeyRef.current !== `near_${idx}`) {
        lastSpokenKeyRef.current = key;
        speakPrompt(
          `In ${formatRouteDistance(d, unit)}, ${routeProgress.nextStep.instruction}`
        );
      }
    }
  }, [destination, routeProgress, speakPrompt, unit, voiceEnabled]);

  // Auto-route & launch Drive View when live telemetry reports an active race finish
  useEffect(() => {
    if (!frame.raceActive) {
      handledRaceKeyRef.current = null;
      dismissedRaceKeyRef.current = null;
      return;
    }

    const hasCoords =
      typeof frame.raceFinishX === 'number' &&
      Number.isFinite(frame.raceFinishX) &&
      typeof frame.raceFinishZ === 'number' &&
      Number.isFinite(frame.raceFinishZ);
    const rawName = frame.raceFinishName?.trim() || '';

    let matchedPoi: MapPOI | undefined;
    if (hasCoords) {
      let bestDist = 140;
      for (const poi of RACE_FINISH_POIS) {
        const d = Math.hypot(poi.x - frame.raceFinishX!, poi.z - frame.raceFinishZ!);
        if (d < bestDist) {
          bestDist = d;
          matchedPoi = poi;
        }
      }
    }
    if (!matchedPoi && rawName) {
      const low = rawName.toLowerCase();
      matchedPoi = RACE_FINISH_POIS.find(
        (p) => p.name.toLowerCase() === low || low.includes(p.name.toLowerCase())
      );
    }

    if (!matchedPoi && !hasCoords) return;

    if (
      matchedPoi &&
      (handledRaceKeyRef.current === matchedPoi.id || dismissedRaceKeyRef.current === matchedPoi.id)
    ) {
      return;
    }

    const finishX = matchedPoi ? matchedPoi.x : frame.raceFinishX!;
    const finishZ = matchedPoi ? matchedPoi.z : frame.raceFinishZ!;
    if (!matchedPoi && rawName) {
      const prelimKey = `${Math.round(finishX)}_${Math.round(finishZ)}_${rawName.toLowerCase()}`;
      if (handledRaceKeyRef.current === prelimKey || dismissedRaceKeyRef.current === prelimKey) {
        return;
      }
    }

    const finishLookup = lookupRoadAt(
      finishX,
      finishZ,
      matchedPoi?.y ?? frame.raceFinishY
    );
    const finishY = matchedPoi?.y ?? frame.raceFinishY ?? finishLookup.elevationY;
    const finishName = matchedPoi?.name || rawName || finishLookup.streetName;
    const eventLabel = frame.eventActive
      ? formatEventMode(frame.eventType, frame.eventOnline)
      : 'Race';
    const raceKey = matchedPoi
      ? matchedPoi.id
      : `${Math.round(finishX)}_${Math.round(finishZ)}_${finishName.toLowerCase()}`;

    if (handledRaceKeyRef.current === raceKey || dismissedRaceKeyRef.current === raceKey) {
      return;
    }

    handledRaceKeyRef.current = raceKey;
    startNavigation(
      {
        x: finishX,
        y: finishY,
        z: finishZ,
        name: finishName,
        subtitle: `${eventLabel} Finish · ${finishLookup.districtName}`,
        poi: matchedPoi,
      },
      false
    );
    enterDriveView();
    speakPrompt(`${eventLabel} started, routing to ${finishName}`);
  }, [
    enterDriveView,
    frame.eventActive,
    frame.eventOnline,
    frame.eventType,
    frame.raceActive,
    frame.raceFinishName,
    frame.raceFinishX,
    frame.raceFinishY,
    frame.raceFinishZ,
    speakPrompt,
    startNavigation,
  ]);

  useEffect(() => {
    return () => {
      if (rerouteTimerRef.current) window.clearTimeout(rerouteTimerRef.current);
    };
  }, []);

  const handleToggleLayer = useCallback((key: BooleanLayerKey) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const handleTogglePoiCategory = useCallback((cat: POICategory) => {
    setLayers((prev) => ({
      ...prev,
      poiCategories: {
        ...prev.poiCategories,
        [cat]: !prev.poiCategories[cat],
      },
    }));
  }, []);

  const handleResetPoiCategories = useCallback(() => {
    setLayers((prev) => ({
      ...prev,
      poiCategories: { ...DEFAULT_LAYERS.poiCategories },
    }));
  }, []);

  const handleSelectSearchLocation = useCallback((loc: SearchableLocation) => {
    setStepPreviewPin(null);
    setFollowCar(false);
    setHeadingUp(false);
    setFocusSignal((s) => ({ x: loc.x, z: loc.z, zoom: loc.zoom, seq: s.seq + 1 }));
    const targetY = loc.y ?? loc.poi?.y;
    const lookup = lookupRoadAt(loc.x, loc.z, targetY);
    setInspected({
      x: loc.x,
      z: loc.z,
      lookup,
      poi: loc.poi,
    });
  }, []);

  const handleRouteSearchLocation = useCallback(
    (loc: SearchableLocation) => {
      const targetY = loc.y ?? loc.poi?.y;
      const lookup = lookupRoadAt(loc.x, loc.z, targetY);
      startNavigation(
        {
          x: loc.x,
          y: targetY ?? lookup.elevationY,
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

  const handleSelectPlayer = useCallback((player: RemotePlayerTelemetry, focusMap = false) => {
    const lookup = lookupRoadAt(player.x, player.z, player.y);
    setInspected({
      x: player.x,
      z: player.z,
      lookup,
      player,
    });
    setPlayersPanelOpen(false);
    if (focusMap) {
      setFollowCar(false);
      setHeadingUp(false);
      setFocusSignal((s) => ({ x: player.x, z: player.z, zoom: 0.45, seq: s.seq + 1 }));
    }
  }, []);

  const displaySpeed =
    unit === 'mph' ? Math.round(frame.speedMps * 2.23694) : Math.round(frame.speedMps * 3.6);
  const cardinal = formatCardinalHeading(frame.headingDeg);

  const vehicleMeta = useMemo(() => lookupVehicleById(frame.vehicleId), [frame.vehicleId]);
  const paintInfo = useMemo(
    () =>
      resolvePaintInfo(
        frame.paintColour ?? vehicleMeta?.defCol,
        frame.paintPalette ?? vehicleMeta?.defPal
      ),
    [frame.paintColour, frame.paintPalette, vehicleMeta]
  );
  const officialStreet = useMemo(() => lookupStreetById(frame.streetId), [frame.streetId]);
  const formattedTimeOfDay = useMemo(
    () => (frame.inGame ? formatTimeOfDay(frame.timeOfDay) : null),
    [frame.inGame, frame.timeOfDay]
  );
  const activeEventLabel = useMemo(
    () => (frame.eventActive ? formatEventMode(frame.eventType, frame.eventOnline) : null),
    [frame.eventActive, frame.eventOnline, frame.eventType]
  );
  const formattedEventTimer = useMemo(
    () => formatEventTimer(frame.eventTimerSec),
    [frame.eventTimerSec]
  );
  const remotePlayers = frame.players ?? [];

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
    status === 'connected' && !frame.inGame
      ? 'In Menu · Standby'
      : officialStreet?.name ?? liveRoad.streetName;

  const isDriveViewActive = followCar && headingUp;
  const nextTurnStep =
    routeProgress && !routeProgress.arrived
      ? {
          x: routeProgress.nextStep.x,
          y: routeProgress.nextStep.y,
          z: routeProgress.nextStep.z,
          outgoingAngleRad: routeProgress.nextStep.outgoingAngleRad,
          branchAnglesRad: routeProgress.nextStep.branchAnglesRad,
          isComplexJunction: routeProgress.nextStep.isComplexJunction,
        }
      : null;

  const liveInspectedPlayer = useMemo(() => {
    if (!inspected?.player) return undefined;
    return remotePlayers.find((p) => p.slot === inspected.player!.slot) ?? inspected.player;
  }, [inspected, remotePlayers]);

  const inspectedX = liveInspectedPlayer?.x ?? inspected?.x ?? 0;
  const inspectedZ = liveInspectedPlayer?.z ?? inspected?.z ?? 0;
  const inspectedY =
    liveInspectedPlayer?.y ?? inspected?.poi?.y ?? inspected?.lookup.elevationY ?? 0;
  const inspectedPlayerVeh = useMemo(
    () => lookupVehicleById(liveInspectedPlayer?.vehicleId),
    [liveInspectedPlayer?.vehicleId]
  );
  const inspectedPlayerPaint = useMemo(
    () =>
      liveInspectedPlayer
        ? resolvePaintInfo(liveInspectedPlayer.paintColour, liveInspectedPlayer.paintPalette)
        : null,
    [liveInspectedPlayer]
  );

  const inspectedTitle = liveInspectedPlayer
    ? liveInspectedPlayer.name ||
      inspectedPlayerVeh?.name ||
      `Rival ${liveInspectedPlayer.slot + 1}`
    : inspected?.collectibleLabel ?? inspected?.poi?.name ?? inspected?.lookup.streetName ?? '';
  const inspectedDistM = inspected
    ? Math.hypot(inspectedX - frame.x, inspectedZ - frame.z)
    : 0;

  const searchQx = Math.round(frame.x / 25) * 25;
  const searchQz = Math.round(frame.z / 25) * 25;
  const searchCarPos = useMemo(() => ({ x: searchQx, z: searchQz }), [searchQx, searchQz]);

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
                x: inspectedX,
                y: inspectedY,
                z: inspectedZ,
                label: inspectedTitle,
              }
            : null
        }
        stepPreviewPin={stepPreviewPin}
        activeRoute={activeRoute}
        traveledDistanceM={routeProgress?.traveledDistanceM ?? 0}
        nextTurnDistanceM={
          routeProgress && !routeProgress.arrived ? routeProgress.distanceToNextStepM : undefined
        }
        nextTurnStep={nextTurnStep}
        followCar={followCar}
        headingUp={headingUp}
        view25D={view25D}
        zoomSignal={zoomSignal}
        overviewSignal={overviewSignal}
        focusSignal={focusSignal}
        fitBoundsSignal={fitBoundsSignal}
        driveZoomSignal={driveZoomSignal}
        nudgeSignal={nudgeSignal}
        onBreakFollow={() => setFollowCar(false)}
        onRecenterCar={() => {
          setStepPreviewPin(null);
          setFollowCar(true);
        }}
        onToggleHeadingUp={() => {
          setStepPreviewPin(null);
          setFollowCar(true);
          setHeadingUp((h) => !h);
        }}
        onSelectPlayer={(player) => handleSelectPlayer(player, false)}
        onSelectPoint={(x, z, lookup, poi, collectibleLabel) => {
          setStepPreviewPin(null);
          setInspected({ x, z, lookup, poi, collectibleLabel });
        }}
      />

      {/* Top-Left Location Search & Neutral Live GPS Telemetry Card */}
      <div className="pointer-events-none fixed top-3 left-3 z-30 pt-safe flex flex-col gap-2 w-[calc(100vw-76px)] sm:w-84 max-w-sm">
        <LocationSearch
          theme={theme}
          carPos={searchCarPos}
          unit={unit}
          onSelect={handleSelectSearchLocation}
          onRoute={handleRouteSearchLocation}
        />

        {/* Neutral Live GPS Telemetry Card */}
        <div className="pointer-events-auto rounded-2xl bg-[var(--md-surface)]/95 border border-[var(--md-outline)] shadow-sm px-3.5 py-2.5">
          <div className="flex items-center justify-between gap-2.5">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <div className="text-xs sm:text-sm font-semibold text-[var(--md-on-surface)] truncate">
                  {hudPrimaryTitle}
                </div>
              </div>
              <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[var(--md-on-surface-variant)] truncate">
                {status === 'connected' && frame.inGame && (
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"
                    aria-hidden="true"
                  />
                )}
                <span className="truncate">{liveRoad.districtName}</span>
                {formattedTimeOfDay && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tabular shrink-0">{formattedTimeOfDay}</span>
                  </>
                )}
                {(liveRoad.isTunnel || routeProgress?.inTunnel) && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="shrink-0">Tunnel</span>
                  </>
                )}
                {liveRoad.stackTotal && liveRoad.stackTotal >= 2 && liveRoad.stackLevel ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tabular shrink-0 font-medium text-[var(--md-on-surface)]/85">
                      Deck {liveRoad.stackLevel}/{liveRoad.stackTotal}
                    </span>
                  </>
                ) : liveRoad.bridgeClearanceM && liveRoad.bridgeClearanceM >= 4 ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tabular shrink-0">
                      Bridge +{Math.round(liveRoad.bridgeClearanceM)}m
                    </span>
                  </>
                ) : null}
                <span aria-hidden="true">·</span>
                <span className="font-mono-tabular shrink-0">
                  {Math.round(frame.x)}, {Math.round(frame.y)}, {Math.round(frame.z)}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <div className="text-right pr-0.5">
                <div className="text-base font-bold font-mono-tabular leading-none text-[var(--md-on-surface)]">
                  {displaySpeed}
                </div>
                <div className="mt-0.5 text-[10px] font-medium text-[var(--md-on-surface-variant)] tabular-nums">
                  {unit.toUpperCase()} · {cardinal}
                </div>
              </div>

              {remotePlayers.length > 0 && (
                <button
                  type="button"
                  onClick={() => setPlayersPanelOpen((v) => !v)}
                  aria-label="Toggle rivals and online players"
                  aria-expanded={playersPanelOpen}
                  title="Rivals & Online Players"
                  className={`min-h-[40px] px-2 rounded-xl border flex items-center justify-center gap-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-primary)] cursor-pointer ${
                    playersPanelOpen
                      ? 'bg-[var(--md-primary-container)] border-[var(--md-primary)]/40 text-[var(--md-on-primary-container)]'
                      : 'bg-[var(--md-surface-variant)] border-[var(--md-outline)] text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-surface)]'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span className="text-xs font-semibold font-mono-tabular">
                    {remotePlayers.length}
                  </span>
                </button>
              )}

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

          {frame.inGame && (frame.vehicleId || frame.vehicleName) && (
            <VehicleBadge frame={frame} vehicleMeta={vehicleMeta} paintInfo={paintInfo} />
          )}

          {frame.eventActive && activeEventLabel && !destination && (
            <div className="mt-2 pt-2 border-t border-[var(--md-outline)] flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="px-1.5 py-0.5 rounded-[4px] bg-amber-500/15 border border-amber-500/35 text-[10px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300 shrink-0">
                  {activeEventLabel}
                </span>
                {frame.eventTarget !== undefined && frame.eventTarget > 0 && (
                  <span className="font-mono-tabular text-[11px] font-medium text-[var(--md-on-surface)] truncate">
                    {Math.round(frame.eventScore ?? 0).toLocaleString()} /{' '}
                    {Math.round(frame.eventTarget).toLocaleString()}
                  </span>
                )}
              </div>
              {formattedEventTimer && (
                <span className="font-mono-tabular text-xs font-bold text-[var(--md-on-surface)] shrink-0">
                  {formattedEventTimer}
                </span>
              )}
            </div>
          )}

          {playersPanelOpen && remotePlayers.length > 0 && (
            <div className="mt-2 pt-2 border-t border-[var(--md-outline)] space-y-1 max-h-44 overflow-y-auto overscroll-contain">
              {remotePlayers.map((rp) => {
                const rpVeh = lookupVehicleById(rp.vehicleId);
                const rpPaint = resolvePaintInfo(rp.paintColour, rp.paintPalette);
                const rpSpeed =
                  unit === 'mph'
                    ? Math.round(rp.speedMps * 2.23694)
                    : Math.round(rp.speedMps * 3.6);
                const rpDist = Math.hypot(rp.x - frame.x, rp.z - frame.z);
                return (
                  <button
                    key={rp.slot}
                    type="button"
                    onClick={() => handleSelectPlayer(rp, true)}
                    className="w-full min-h-[42px] rounded-lg px-2 py-1.5 bg-[var(--md-surface-variant)]/70 hover:bg-[var(--md-surface-container)] flex items-center justify-between gap-2 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-primary)]"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-[3px] border border-black/20 dark:border-white/25 shrink-0"
                        style={{ backgroundColor: rp.crashing ? '#EF4444' : rpPaint.hex }}
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs font-semibold text-[var(--md-on-surface)] truncate">
                            {rp.name || rpVeh?.name || `Rival ${rp.slot + 1}`}
                          </span>
                          {rp.crashing && (
                            <span className="px-1 py-0.5 rounded-[4px] bg-rose-500/15 border border-rose-500/35 text-[9px] font-semibold uppercase text-rose-700 dark:text-rose-300 leading-none shrink-0">
                              Crash
                            </span>
                          )}
                        </div>
                        {rp.name && rpVeh?.name && (
                          <div className="text-[10px] text-[var(--md-on-surface-variant)] truncate">
                            {rpVeh.name}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="text-right shrink-0 font-mono-tabular">
                      <div className="text-[11px] font-semibold text-[var(--md-on-surface)]">
                        {formatRouteDistance(rpDist, unit)}
                      </div>
                      <div className="text-[10px] text-[var(--md-on-surface-variant)]">
                        {rpSpeed} {unit.toUpperCase()}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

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
          onTogglePoiCategory={handleTogglePoiCategory}
          onResetPoiCategories={handleResetPoiCategories}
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
            view25D={view25D}
            onToggleHeadingUp={() => {
              setStepPreviewPin(null);
              setFollowCar(true);
              setHeadingUp((h) => !h);
            }}
            onToggle25D={() => setView25D((v) => !v)}
            onRecenter={() => {
              setStepPreviewPin(null);
              setFollowCar(true);
            }}
            onOverviewCity={() => {
              setStepPreviewPin(null);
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
            <div className="pointer-events-auto w-full rounded-2xl bg-[var(--md-surface)]/96 border border-[var(--md-outline)] shadow-lg px-3.5 py-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {inspectedPlayerPaint && (
                      <span
                        className="w-2.5 h-2.5 rounded-[3px] border border-black/20 dark:border-white/25 shrink-0"
                        style={{
                          backgroundColor: liveInspectedPlayer?.crashing
                            ? '#EF4444'
                            : inspectedPlayerPaint.hex,
                        }}
                        aria-hidden="true"
                      />
                    )}
                    <div className="text-sm font-semibold text-[var(--md-on-surface)] truncate">
                      {inspectedTitle}
                    </div>
                    {liveInspectedPlayer?.crashing && (
                      <span className="px-1.5 py-0.5 rounded-[4px] bg-rose-500/15 border border-rose-500/40 text-[9px] font-semibold uppercase text-rose-700 dark:text-rose-300 leading-none shrink-0">
                        Crashing
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[var(--md-on-surface-variant)] truncate">
                    {liveInspectedPlayer
                      ? `${inspectedPlayerVeh?.name || 'Rival Vehicle'} · ${Math.round(
                          liveInspectedPlayer.speedMps * (unit === 'mph' ? 2.23694 : 3.6)
                        )} ${unit.toUpperCase()}`
                      : inspected.poi
                        ? `${POI_CATEGORY_META[inspected.poi.type].label} · ${inspected.lookup.districtName}`
                        : inspected.lookup.districtName}
                    {!liveInspectedPlayer &&
                    inspected.lookup.stackTotal &&
                    inspected.lookup.stackTotal >= 2 &&
                    inspected.lookup.stackLevel ? (
                      <>
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono-tabular font-medium text-[var(--md-on-surface)]/80">
                          Deck {inspected.lookup.stackLevel}/{inspected.lookup.stackTotal}
                        </span>
                      </>
                    ) : !liveInspectedPlayer &&
                      inspected.lookup.bridgeClearanceM &&
                      inspected.lookup.bridgeClearanceM >= 4 ? (
                      <>
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono-tabular">
                          +{Math.round(inspected.lookup.bridgeClearanceM)}m bridge
                        </span>
                      </>
                    ) : null}
                    <span aria-hidden="true"> · </span>
                    <span className="font-mono-tabular font-medium text-[var(--md-on-surface)]/80">
                      {formatRouteDistance(inspectedDistM, unit)}
                    </span>
                    <span aria-hidden="true"> · </span>
                    <span className="font-mono-tabular">
                      ({Math.round(inspectedX)}, {Math.round(inspectedY)},{' '}
                      {Math.round(inspectedZ)})
                    </span>
                  </div>
                  {inspected.poi?.hint && !liveInspectedPlayer && (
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
                        x: inspectedX,
                        y: inspectedY,
                        z: inspectedZ,
                        name: inspectedTitle,
                        subtitle: liveInspectedPlayer
                          ? inspectedPlayerVeh?.name || 'Rival Player'
                          : inspected.lookup.districtName,
                        poi: inspected.poi,
                      },
                      true
                    )
                  }
                  className="flex-1 min-h-[44px] sm:min-h-[40px] px-3.5 rounded-xl bg-[var(--md-primary)] text-white dark:text-[#16181C] text-xs font-semibold whitespace-nowrap flex items-center justify-center gap-1.5 hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-primary)] transition-opacity cursor-pointer"
                >
                  <Navigation className="w-3.5 h-3.5" />
                  <span>{liveInspectedPlayer ? 'Route to Player' : 'Route Here'}</span>
                </button>

                {!wsEnabled && !liveInspectedPlayer && (
                  <button
                    type="button"
                    onClick={() => {
                      pushFrame({
                        x: inspectedX,
                        y: inspectedY,
                        z: inspectedZ,
                        speedMps: 0,
                      });
                      if (destination) {
                        const updated = findFastestRoute(
                          inspectedX,
                          inspectedZ,
                          inspectedY,
                          destination,
                          { allowShortcuts }
                        );
                        if (updated) {
                          setActiveRoute(updated);
                          lastSpokenKeyRef.current = '';
                          lastRerouteAtRef.current = Date.now();
                          lastReroutePosRef.current.x = inspectedX;
                          lastReroutePosRef.current.z = inspectedZ;
                        }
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
            <div className="pointer-events-auto w-full rounded-2xl bg-emerald-700/96 dark:bg-emerald-900/96 border border-emerald-500/75 dark:border-emerald-700/80 text-white shadow-xl px-3.5 py-3">
              {frame.eventActive && activeEventLabel && (
                <div className="mb-2 pb-1.5 border-b border-white/15 flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="px-1.5 py-0.5 rounded-[4px] bg-white/18 text-[10px] font-semibold uppercase tracking-wide text-white shrink-0">
                      {activeEventLabel}
                    </span>
                    {frame.eventTarget !== undefined && frame.eventTarget > 0 && (
                      <span className="font-mono-tabular text-[11px] text-emerald-50/90 truncate">
                        {Math.round(frame.eventScore ?? 0).toLocaleString()} /{' '}
                        {Math.round(frame.eventTarget).toLocaleString()}
                      </span>
                    )}
                  </div>
                  {formattedEventTimer && (
                    <span className="font-mono-tabular text-xs font-bold text-white shrink-0">
                      {formattedEventTimer}
                    </span>
                  )}
                </div>
              )}
              {stepsOpen && (
                <div className="mb-2.5 pb-2 border-b border-white/15">
                  <div className="mb-1.5 flex items-center justify-between gap-2 px-1">
                    <span className="text-[11px] font-semibold text-emerald-100/85">
                      Turn-by-Turn ({activeRoute.steps.length} steps)
                    </span>
                    <button
                      type="button"
                      onClick={toggleAllowShortcuts}
                      aria-pressed={allowShortcuts}
                      className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-semibold whitespace-nowrap flex items-center gap-1 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                        allowShortcuts
                          ? 'bg-white/20 text-white hover:bg-white/28'
                          : 'bg-white/8 text-emerald-100/80 hover:bg-white/16'
                      }`}
                    >
                      <Zap className="w-3 h-3" />
                      <span>Shortcuts: {allowShortcuts ? 'On' : 'Off'}</span>
                    </button>
                  </div>

                  <div className="max-h-44 overflow-y-auto overscroll-contain space-y-1">
                    {activeRoute.steps.map((step, idx) => {
                      const isCurrent =
                        !routeProgress.arrived && idx === routeProgress.nextStepIndex;
                      return (
                        <button
                          key={`${idx}_${step.distanceFromStartM}`}
                          type="button"
                          onClick={() => {
                            setFollowCar(false);
                            setHeadingUp(false);
                            setStepPreviewPin({
                              x: step.x,
                              y: step.y,
                              z: step.z,
                              label: step.instruction,
                            });
                            setFocusSignal((s) => ({
                              x: step.x,
                              z: step.z,
                              zoom: 0.62,
                              seq: s.seq + 1,
                            }));
                          }}
                          className={`w-full min-h-[42px] text-left flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-xs transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                            isCurrent
                              ? 'bg-white/18 font-semibold text-white'
                              : 'text-emerald-50/90 hover:bg-white/10'
                          }`}
                        >
                          <span className="w-6 h-6 rounded-md bg-white/15 flex items-center justify-center shrink-0">
                            <ManeuverIcon type={step.type} size="sm" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="truncate">{step.instruction}</div>
                            {(step.hint || step.elevationDeltaM !== undefined) && (
                              <div className="text-[10px] text-emerald-100/75 truncate">
                                {step.hint}
                                {step.hint && step.elevationDeltaM !== undefined ? ' · ' : ''}
                                {step.elevationDeltaM !== undefined
                                  ? `${step.elevationDeltaM > 0 ? `+${step.elevationDeltaM}` : step.elevationDeltaM} m ${step.elevationDeltaM > 0 ? 'up' : 'down'}`
                                  : ''}
                              </div>
                            )}
                          </div>
                          <span className="text-[11px] font-mono-tabular text-emerald-100/80 shrink-0">
                            {formatRouteDistance(step.distanceFromStartM, unit)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex items-start gap-3">
                <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center shrink-0 text-white">
                  {!routeProgress.arrived &&
                  routeProgress.nextStep.branchAnglesRad &&
                  routeProgress.nextStep.branchAnglesRad.length > 0 &&
                  routeProgress.nextStep.incomingAngleRad !== undefined &&
                  routeProgress.nextStep.outgoingAngleRad !== undefined ? (
                    <ManeuverSchematic
                      incomingAngleRad={routeProgress.nextStep.incomingAngleRad}
                      outgoingAngleRad={routeProgress.nextStep.outgoingAngleRad}
                      branchAnglesRad={routeProgress.nextStep.branchAnglesRad}
                    />
                  ) : (
                    <ManeuverIcon
                      type={routeProgress.arrived ? 'arrive' : routeProgress.nextStep.type}
                    />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="flex items-baseline gap-1.5 min-w-0">
                      <span className="text-sm font-bold font-mono-tabular text-white shrink-0">
                        {routeProgress.arrived
                          ? 'Arrived'
                          : formatRouteDistance(routeProgress.distanceToNextStepM, unit)}
                      </span>
                      {!routeProgress.arrived &&
                        (routeProgress.nextStep.hint ||
                          routeProgress.nextStep.elevationDeltaM !== undefined) && (
                          <span className="text-xs font-medium text-emerald-100/90 truncate">
                            {routeProgress.nextStep.hint && (
                              <>
                                <span aria-hidden="true">· </span>
                                {routeProgress.nextStep.hint}
                              </>
                            )}
                            {routeProgress.nextStep.elevationDeltaM !== undefined && (
                              <>
                                <span aria-hidden="true"> · </span>
                                <span className="font-mono-tabular">
                                  {routeProgress.nextStep.elevationDeltaM > 0
                                    ? `+${routeProgress.nextStep.elevationDeltaM} m up`
                                    : `${routeProgress.nextStep.elevationDeltaM} m down`}
                                </span>
                              </>
                            )}
                          </span>
                        )}
                    </div>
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
                    {reroutingNotice
                      ? routeProgress.isOffRouteVertically
                        ? 'Wrong level · recalculating fastest route…'
                        : 'Recalculating fastest route…'
                      : `To ${destination.name} · ${activeRoute.steps.length} steps`}
                  </div>
                </div>
              </div>

              {!routeProgress.arrived && routeProgress.followingStep && (
                <div className="mt-2 pt-1.5 border-t border-white/12 flex items-center gap-1.5 text-[11px] text-emerald-50/95 min-w-0">
                  <span className="font-semibold text-emerald-100/80 shrink-0">Then</span>
                  <span aria-hidden="true" className="text-emerald-200/60">
                    ·
                  </span>
                  <ManeuverIcon type={routeProgress.followingStep.type} size="sm" />
                  <span className="truncate font-medium">
                    {routeProgress.followingStep.instruction}
                  </span>
                </div>
              )}

              {/* Journey Completion Progress Track */}
              <div
                className="mt-2.5 h-1 w-full rounded-full bg-white/18 overflow-hidden"
                aria-hidden="true"
              >
                <div
                  className="h-full rounded-full bg-white/90 transition-[width] duration-300"
                  style={{ width: `${Math.round(routeProgress.progressFraction * 100)}%` }}
                />
              </div>

              <div className="mt-2.5 pt-2.5 border-t border-white/15 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={enterDriveView}
                  className={`flex-1 min-h-[44px] sm:min-h-[38px] px-3 rounded-xl text-xs font-semibold whitespace-nowrap flex items-center justify-center gap-1.5 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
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
                  aria-label="Route overview"
                  title="Fit full route overview"
                  className="min-h-[44px] min-w-[44px] sm:min-h-[38px] sm:min-w-[38px] px-2.5 rounded-xl bg-white/12 hover:bg-white/22 text-xs font-semibold text-white whitespace-nowrap shrink-0 flex items-center justify-center gap-1 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Overview</span>
                </button>

                <button
                  type="button"
                  onClick={() => setVoiceEnabled((v) => !v)}
                  aria-pressed={voiceEnabled}
                  aria-label={voiceEnabled ? 'Mute voice guidance' : 'Enable voice guidance'}
                  title={voiceEnabled ? 'Voice guidance on' : 'Voice guidance muted'}
                  className={`min-h-[44px] min-w-[44px] sm:min-h-[38px] sm:min-w-[38px] rounded-xl flex items-center justify-center shrink-0 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                    voiceEnabled
                      ? 'bg-white text-emerald-900 shadow-xs'
                      : 'bg-white/12 hover:bg-white/22 text-white'
                  }`}
                >
                  {voiceEnabled ? (
                    <Volume2 className="w-4 h-4" />
                  ) : (
                    <VolumeX className="w-4 h-4" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setStepsOpen((v) => !v)}
                  aria-expanded={stepsOpen}
                  aria-label="Toggle turn-by-turn steps"
                  title="Turn-by-turn steps & route options"
                  className={`min-h-[44px] min-w-[44px] sm:min-h-[38px] sm:min-w-[38px] px-2.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 flex items-center justify-center gap-1 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                    stepsOpen
                      ? 'bg-white text-emerald-900 shadow-xs'
                      : 'bg-white/12 hover:bg-white/22 text-white'
                  }`}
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
                  className="min-h-[44px] min-w-[44px] sm:min-h-[38px] sm:min-w-[38px] px-2.5 rounded-xl bg-rose-500/35 hover:bg-rose-500/50 text-xs font-semibold text-white whitespace-nowrap shrink-0 flex items-center justify-center gap-1 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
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

function ManeuverSchematic({
  incomingAngleRad,
  outgoingAngleRad,
  branchAnglesRad,
}: {
  incomingAngleRad: number;
  outgoingAngleRad: number;
  branchAnglesRad: number[];
}) {
  const toRel = (ang: number, len: number) => {
    const rel = ang - incomingAngleRad;
    return {
      x: Math.sin(rel) * len,
      y: 2 - Math.cos(rel) * len,
    };
  };

  const outRel = outgoingAngleRad - incomingAngleRad;
  const tip = toRel(outgoingAngleRad, 11);
  const headBase = toRel(outgoingAngleRad, 6.2);
  const perpX = Math.cos(outRel) * 3.5;
  const perpY = Math.sin(outRel) * 3.5;

  return (
    <svg
      viewBox="-16 -16 32 32"
      className="w-7 h-7"
      aria-hidden="true"
    >
      {/* Diverging unchosen branches */}
      {branchAnglesRad.map((ang, i) => {
        const pt = toRel(ang, 10);
        return (
          <line
            key={i}
            x1={0}
            y1={2}
            x2={pt.x.toFixed(1)}
            y2={pt.y.toFixed(1)}
            stroke="rgba(255,255,255,0.34)"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        );
      })}
      {/* Incoming stem + chosen active branch */}
      <polyline
        points={`0,13 0,2 ${tip.x.toFixed(1)},${tip.y.toFixed(1)}`}
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Directional arrowhead on chosen exit */}
      <polygon
        points={`${tip.x.toFixed(1)},${tip.y.toFixed(1)} ${(headBase.x + perpX).toFixed(1)},${(headBase.y + perpY).toFixed(1)} ${(headBase.x - perpX).toFixed(1)},${(headBase.y - perpY).toFixed(1)}`}
        fill="#FFFFFF"
      />
    </svg>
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
    case 'exit_left':
      return <MoveUpLeft className={cls} />;
    case 'exit_right':
      return <MoveUpRight className={cls} />;
    case 'merge_left':
      return <Merge className={`${cls} -rotate-45`} />;
    case 'merge_right':
      return <Merge className={`${cls} rotate-45`} />;
    case 'fork_left':
      return <Split className={`${cls} -rotate-12`} />;
    case 'fork_right':
      return <Split className={`${cls} rotate-12`} />;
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
