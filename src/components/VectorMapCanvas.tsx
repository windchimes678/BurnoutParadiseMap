import React, { useEffect, useRef } from 'react';
import {
  DISTRICTS,
  GREEN_ZONES,
  MAINLAND_POLYGON,
  MOUNTAIN_CONTOURS,
  QUARRY_POLYGONS,
  RAIL_LINES,
  URBAN_BLOCKS,
  WATER_BODIES,
  WATER_ISLANDS,
} from '../data/paradiseBasemap';
import {
  BILLBOARD_COORDS,
  PARADISE_POIS,
  POI_CATEGORY_META,
  SMASH_GATE_COORDS,
} from '../data/paradisePOIs';
import {
  ROAD_LABEL_ANCHORS,
  ROAD_SECTION_COUNT,
  ROAD_SECTION_DATA,
  ROAD_SECTION_STRIDE,
} from '../data/paradiseRoadData';
import { TRAFFIC_LANE_DATA } from '../data/paradiseTrafficLanes';
import {
  ComputedRoute,
  DriveTheme,
  MapLayerVisibility,
  MapPOI,
  RoadClass,
  RoadLookupResult,
  SpeedUnit,
  TelemetryFrame,
} from '../types/navigation';
import { lookupRoadAt } from '../utils/mapLookup';

interface VectorMapCanvasProps {
  theme: DriveTheme;
  unit: SpeedUnit;
  frame: TelemetryFrame;
  layers: MapLayerVisibility;
  selectedPin: { x: number; z: number; label: string } | null;
  activeRoute: ComputedRoute | null;
  traveledDistanceM?: number;
  nextTurnStep: { x: number; z: number; outgoingAngleRad?: number } | null;
  followCar: boolean;
  headingUp: boolean;
  zoomSignal: { delta: number; seq: number };
  overviewSignal: number;
  focusSignal: { x: number; z: number; zoom: number; seq: number };
  fitBoundsSignal: { minX: number; maxX: number; minZ: number; maxZ: number; seq: number };
  driveZoomSignal?: { minZoom: number; seq: number };
  onBreakFollow: () => void;
  onToggleHeadingUp: () => void;
  onSelectPoint: (
    x: number,
    z: number,
    lookup: RoadLookupResult,
    poi?: MapPOI,
    collectibleLabel?: string
  ) => void;
}

const CLS_LIST: RoadClass[] = ['street', 'arterial', 'highway', 'shortcut', 'car_park', 'offroad'];
const DRAW_ORDER: RoadClass[] = ['offroad', 'shortcut', 'car_park', 'street', 'arterial', 'highway'];

const HIGHWAY_SHIELDS: Array<{ x: number; z: number; label: string }> = [
  { x: -3207, z: -2955, label: 'I-88' },
  { x: -3415, z: -1877, label: 'I-88' },
  { x: -1393, z: -2955, label: 'I-88' },
  { x: 708, z: -2054, label: 'I-88' },
  { x: 3029, z: -561, label: 'I-88' },
  { x: 684, z: 837, label: 'I-88' },
  { x: -372, z: -950, label: 'I-88' },
  { x: -680, z: 1280, label: 'S. BAY' },
];

// === Pre-baked Path2D Basemap & Polygon Geometry ===
function buildPolygonPath(pts: Array<[number, number]>): Path2D {
  const path = new Path2D();
  if (pts.length > 0) {
    path.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) {
      path.lineTo(pts[i][0], pts[i][1]);
    }
    path.closePath();
  }
  return path;
}

function getCompassPosition(width: number) {
  if (width >= 640) {
    return { x: width - 86, y: 36 };
  }
  return { x: width - 34, y: 132 };
}

const MAINLAND_PATH = buildPolygonPath(MAINLAND_POLYGON);

const GREEN_ZONES_PATH = (() => {
  const path = new Path2D();
  for (const gz of GREEN_ZONES) {
    if (gz.length === 0) continue;
    path.moveTo(gz[0][0], gz[0][1]);
    for (let i = 1; i < gz.length; i++) {
      path.lineTo(gz[i][0], gz[i][1]);
    }
    path.closePath();
  }
  return path;
})();

const URBAN_BLOCKS_PATH = (() => {
  const path = new Path2D();
  for (const [bx, bz, bw, bh] of URBAN_BLOCKS) {
    path.rect(bx, bz, bw, bh);
  }
  return path;
})();

const WATER_PATH = (() => {
  const path = new Path2D();
  for (const wb of WATER_BODIES) {
    const pts = wb.polygon;
    if (pts.length === 0) continue;
    path.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) {
      path.lineTo(pts[i][0], pts[i][1]);
    }
    path.closePath();
  }
  return path;
})();

const WATER_ISLANDS_PATH = (() => {
  const path = new Path2D();
  for (const isl of WATER_ISLANDS) {
    const pts = isl.polygon;
    if (pts.length === 0) continue;
    path.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) {
      path.lineTo(pts[i][0], pts[i][1]);
    }
    path.closePath();
  }
  return path;
})();

const MOUNTAIN_CONTOUR_PATHS = MOUNTAIN_CONTOURS.map((band) => {
  const path = new Path2D();
  for (const poly of band.polygons) {
    if (poly.length < 3) continue;
    path.moveTo(poly[0][0], poly[0][1]);
    for (let i = 1; i < poly.length; i++) {
      path.lineTo(poly[i][0], poly[i][1]);
    }
    path.closePath();
  }
  return { elevationM: band.elevationM, path };
});

const QUARRY_PATHS = QUARRY_POLYGONS.map((poly) => buildPolygonPath(poly));

const RAIL_PATH = (() => {
  const path = new Path2D();
  for (const line of RAIL_LINES) {
    if (line.length < 2) continue;
    path.moveTo(line[0][0], line[0][1]);
    for (let i = 1; i < line.length; i++) {
      path.lineTo(line[i][0], line[i][1]);
    }
  }
  return path;
})();

// Pre-bake 7,525 AI.DAT quads into 4 topological 3D layers x 6 classes + Tunnels
interface LayerBucket {
  fill: Record<RoadClass, Path2D>;
  curb: Record<RoadClass, Path2D>;
}

function makeEmptyClassPaths(): Record<RoadClass, Path2D> {
  return {
    street: new Path2D(),
    arterial: new Path2D(),
    highway: new Path2D(),
    shortcut: new Path2D(),
    car_park: new Path2D(),
    offroad: new Path2D(),
  };
}

const TUNNEL_FILL_PATH = new Path2D();
const TUNNEL_CURB_PATH = new Path2D();
const ROAD_LAYERS: LayerBucket[] = [0, 1, 2, 3].map(() => ({
  fill: makeEmptyClassPaths(),
  curb: makeEmptyClassPaths(),
}));

(function bakeRoadPolygons() {
  for (let i = 0; i < ROAD_SECTION_COUNT; i++) {
    const o = i * ROAD_SECTION_STRIDE;
    const x0 = ROAD_SECTION_DATA[o];
    const z0 = ROAD_SECTION_DATA[o + 1];
    const x1 = ROAD_SECTION_DATA[o + 2];
    const z1 = ROAD_SECTION_DATA[o + 3];
    const x2 = ROAD_SECTION_DATA[o + 4];
    const z2 = ROAD_SECTION_DATA[o + 5];
    const x3 = ROAD_SECTION_DATA[o + 6];
    const z3 = ROAD_SECTION_DATA[o + 7];
    const meta = ROAD_SECTION_DATA[o + 9];

    const seamMask = meta & 0x0f;
    const cls = CLS_LIST[(meta >> 4) & 7] ?? 'street';
    const layer = Math.min(3, (meta >> 7) & 3);
    const isTunnel = ((meta >> 9) & 1) === 1;

    const fillPath = isTunnel ? TUNNEL_FILL_PATH : ROAD_LAYERS[layer].fill[cls];
    const curbPath = isTunnel ? TUNNEL_CURB_PATH : ROAD_LAYERS[layer].curb[cls];

    fillPath.moveTo(x0, z0);
    fillPath.lineTo(x1, z1);
    fillPath.lineTo(x2, z2);
    fillPath.lineTo(x3, z3);
    fillPath.closePath();

    // Only stroke exterior non-portal edges so connected segments have zero transverse seams
    const vx = [x0, x1, x2, x3];
    const vz = [z0, z1, z2, z3];
    for (let k = 0; k < 4; k++) {
      if ((seamMask & (1 << k)) === 0) {
        const nk = (k + 1) & 3;
        curbPath.moveTo(vx[k], vz[k]);
        curbPath.lineTo(vx[nk], vz[nk]);
      }
    }
  }
})();

// Pre-bake B5TRAFFIC.BNDL 6,131 lane strips + directional flow arrow anchors
const { TRAFFIC_STD_PATH, TRAFFIC_WIDE_PATH, TRAFFIC_ARROW_ANCHORS } = (() => {
  const std = new Path2D();
  const wide = new Path2D();
  const anchors: number[] = []; // packed [x, z, cos, sin, isWide]
  let ptr = 0;
  const len = TRAFFIC_LANE_DATA.length;
  while (ptr < len) {
    const isWide = TRAFFIC_LANE_DATA[ptr++];
    const count = TRAFFIC_LANE_DATA[ptr++];
    const target = isWide ? wide : std;
    if (count >= 2) {
      let px = TRAFFIC_LANE_DATA[ptr];
      let pz = TRAFFIC_LANE_DATA[ptr + 1];
      target.moveTo(px, pz);
      const stepDist = isWide ? 82 : 110;
      let distSinceArrow = stepDist * 0.55;
      for (let k = 1; k < count; k++) {
        const nx = TRAFFIC_LANE_DATA[ptr + k * 2];
        const nz = TRAFFIC_LANE_DATA[ptr + k * 2 + 1];
        target.lineTo(nx, nz);
        const dx = nx - px;
        const dz = nz - pz;
        const segLen = Math.hypot(dx, dz);
        if (segLen > 1) {
          const cosA = dx / segLen;
          const sinA = dz / segLen;
          let pos = stepDist - distSinceArrow;
          while (pos <= segLen) {
            anchors.push(px + cosA * pos, pz + sinA * pos, cosA, sinA, isWide);
            pos += stepDist;
          }
          distSinceArrow = segLen - (pos - stepDist);
        }
        px = nx;
        pz = nz;
      }
    }
    ptr += count * 2;
  }
  return {
    TRAFFIC_STD_PATH: std,
    TRAFFIC_WIDE_PATH: wide,
    TRAFFIC_ARROW_ANCHORS: new Float32Array(anchors),
  };
})();

function lerpAngleDeg(a: number, b: number, t: number): number {
  const diff = ((b - a + 540) % 360) - 180;
  return (a + diff * t + 360) % 360;
}

interface ScreenRect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function overlapsAny(rects: ScreenRect[], candidate: ScreenRect): boolean {
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    if (
      candidate.x1 < r.x2 &&
      candidate.x2 > r.x1 &&
      candidate.y1 < r.y2 &&
      candidate.y2 > r.y1
    ) {
      return true;
    }
  }
  return false;
}

export const VectorMapCanvas: React.FC<VectorMapCanvasProps> = ({
  theme,
  unit,
  frame,
  layers,
  selectedPin,
  activeRoute,
  traveledDistanceM = 0,
  nextTurnStep,
  followCar,
  headingUp,
  zoomSignal,
  overviewSignal,
  focusSignal,
  fitBoundsSignal,
  driveZoomSignal,
  onBreakFollow,
  onToggleHeadingUp,
  onSelectPoint,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const stateRef = useRef({
    theme,
    unit,
    frame,
    layers,
    selectedPin,
    activeRoute,
    traveledDistanceM,
    nextTurnStep,
    followCar,
    headingUp,
    onToggleHeadingUp,
  });
  stateRef.current = {
    theme,
    unit,
    frame,
    layers,
    selectedPin,
    activeRoute,
    traveledDistanceM,
    nextTurnStep,
    followCar,
    headingUp,
    onToggleHeadingUp,
  };

  const camRef = useRef({
    x: frame.x,
    z: frame.z,
    zoom: 0.38,
    rotationRad: 0,
  });
  const flyTargetRef = useRef<{ x: number; z: number; zoom: number } | null>(null);
  const followZoomTargetRef = useRef<number | null>(null);
  const manualDriveZoomRef = useRef(false);
  const smoothCarRef = useRef({
    x: frame.x,
    z: frame.z,
    headingDeg: frame.headingDeg,
  });

  useEffect(() => {
    if (zoomSignal.seq === 0) return;
    flyTargetRef.current = null;
    followZoomTargetRef.current = null;
    if (stateRef.current.followCar && stateRef.current.headingUp) {
      manualDriveZoomRef.current = true;
    }
    const factor = zoomSignal.delta > 0 ? 1.38 : 0.72;
    camRef.current.zoom = Math.max(0.05, Math.min(2.8, camRef.current.zoom * factor));
  }, [zoomSignal]);

  useEffect(() => {
    if (!driveZoomSignal || driveZoomSignal.seq === 0) return;
    flyTargetRef.current = null;
    manualDriveZoomRef.current = false;
    if (camRef.current.zoom < driveZoomSignal.minZoom) {
      followZoomTargetRef.current = driveZoomSignal.minZoom;
    }
  }, [driveZoomSignal]);

  useEffect(() => {
    if (overviewSignal === 0) return;
    followZoomTargetRef.current = null;
    const canvas = canvasRef.current;
    const w = canvas?.clientWidth || window.innerWidth;
    const h = canvas?.clientHeight || window.innerHeight;
    const fitZoom = Math.min(w / 8600, h / 8000);
    flyTargetRef.current = {
      x: -550,
      z: -920,
      zoom: Math.max(0.05, Math.min(0.28, fitZoom)),
    };
    camRef.current.rotationRad = 0;
  }, [overviewSignal]);

  useEffect(() => {
    if (focusSignal.seq === 0) return;
    followZoomTargetRef.current = null;
    flyTargetRef.current = {
      x: focusSignal.x,
      z: focusSignal.z,
      zoom: Math.max(0.05, Math.min(2.8, focusSignal.zoom)),
    };
  }, [focusSignal]);

  useEffect(() => {
    if (fitBoundsSignal.seq === 0) return;
    followZoomTargetRef.current = null;
    const canvas = canvasRef.current;
    const w = canvas?.clientWidth || window.innerWidth;
    const h = canvas?.clientHeight || window.innerHeight;
    const spanX = Math.max(260, fitBoundsSignal.maxX - fitBoundsSignal.minX);
    const spanZ = Math.max(260, fitBoundsSignal.maxZ - fitBoundsSignal.minZ);
    const padFactor = w < 640 ? 0.56 : 0.66;
    const fitZoom = Math.max(
      0.06,
      Math.min(0.85, Math.min((w * padFactor) / spanX, (h * padFactor) / spanZ))
    );
    const mobileCenterShiftZ = w < 640 ? 22 / fitZoom : 0;
    flyTargetRef.current = {
      x: (fitBoundsSignal.minX + fitBoundsSignal.maxX) * 0.5,
      z: (fitBoundsSignal.minZ + fitBoundsSignal.maxZ) * 0.5 + mobileCenterShiftZ,
      zoom: fitZoom,
    };
    camRef.current.rotationRad = 0;
  }, [fitBoundsSignal]);

  const gestureRef = useRef<{
    activePointers: Map<number, { x: number; y: number }>;
    dragStartScreen: { x: number; y: number } | null;
    dragMoved: boolean;
    lastPinchDist: number | null;
    lastPinchMid: { x: number; y: number } | null;
    lastTap: { time: number; x: number; y: number } | null;
  }>({
    activePointers: new Map(),
    dragStartScreen: null,
    dragMoved: false,
    lastPinchDist: null,
    lastPinchMid: null,
    lastTap: null,
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let rafId = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
    };
    resize();
    window.addEventListener('resize', resize);

    const render = () => {
      resize();
      const s = stateRef.current;
      const isDark = s.theme === 'dark';
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = canvas.width / dpr;
      const height = canvas.height / dpr;

      const sc = smoothCarRef.current;
      const distJump = Math.hypot(s.frame.x - sc.x, s.frame.z - sc.z);
      if (distJump > 350) {
        sc.x = s.frame.x;
        sc.z = s.frame.z;
        sc.headingDeg = s.frame.headingDeg;
      } else {
        sc.x += (s.frame.x - sc.x) * 0.28;
        sc.z += (s.frame.z - sc.z) * 0.28;
        sc.headingDeg = lerpAngleDeg(sc.headingDeg, s.frame.headingDeg, 0.28);
      }

      const cam = camRef.current;
      if (!(s.followCar && s.headingUp)) {
        manualDriveZoomRef.current = false;
      }

      if (s.followCar) {
        flyTargetRef.current = null;
        if (s.headingUp) {
          const headRad = (sc.headingDeg * Math.PI) / 180;
          const lookAheadM = s.frame.inGame ? Math.min(70, Math.max(0, s.frame.speedMps) * 0.85) : 0;
          const targetCamX = sc.x + Math.sin(headRad) * lookAheadM;
          const targetCamZ = sc.z - Math.cos(headRad) * lookAheadM;
          cam.x += (targetCamX - cam.x) * 0.2;
          cam.z += (targetCamZ - cam.z) * 0.2;

          if (!manualDriveZoomRef.current) {
            const speedZoom = Math.max(
              0.34,
              Math.min(0.68, 0.68 - ((Math.max(0, s.frame.speedMps - 12)) / 66) * 0.34)
            );
            if (followZoomTargetRef.current !== null && cam.zoom < followZoomTargetRef.current - 0.01) {
              const targetZoom = Math.max(followZoomTargetRef.current, speedZoom);
              cam.zoom += (targetZoom - cam.zoom) * 0.16;
            } else {
              followZoomTargetRef.current = null;
              cam.zoom += (speedZoom - cam.zoom) * 0.07;
            }
          }
        } else {
          cam.x += (sc.x - cam.x) * 0.22;
          cam.z += (sc.z - cam.z) * 0.22;
          if (followZoomTargetRef.current !== null) {
            cam.zoom += (followZoomTargetRef.current - cam.zoom) * 0.18;
            if (Math.abs(followZoomTargetRef.current - cam.zoom) < 0.002) {
              cam.zoom = followZoomTargetRef.current;
              followZoomTargetRef.current = null;
            }
          }
        }
      } else if (flyTargetRef.current) {
        followZoomTargetRef.current = null;
        const ft = flyTargetRef.current;
        cam.x += (ft.x - cam.x) * 0.2;
        cam.z += (ft.z - cam.z) * 0.2;
        cam.zoom += (ft.zoom - cam.zoom) * 0.2;
        if (
          Math.hypot(ft.x - cam.x, ft.z - cam.z) < 0.8 &&
          Math.abs(ft.zoom - cam.zoom) < 0.002
        ) {
          cam.x = ft.x;
          cam.z = ft.z;
          cam.zoom = ft.zoom;
          flyTargetRef.current = null;
        }
      }
      const targetRot = s.followCar && s.headingUp ? (-sc.headingDeg * Math.PI) / 180 : 0;
      let rotDiff = targetRot - cam.rotationRad;
      while (rotDiff > Math.PI) rotDiff -= Math.PI * 2;
      while (rotDiff < -Math.PI) rotDiff += Math.PI * 2;
      cam.rotationRad += rotDiff * 0.18;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const centerYOffset =
        s.followCar && s.headingUp ? (s.activeRoute ? height * 0.62 : height * 0.57) : height * 0.5;
      const invZ = 1 / cam.zoom;

      const viewHalfDiag = Math.hypot(width, height) * 0.65 * invZ + 180;
      const viewMinX = cam.x - viewHalfDiag;
      const viewMaxX = cam.x + viewHalfDiag;
      const viewMinZ = cam.z - viewHalfDiag;
      const viewMaxZ = cam.z + viewHalfDiag;

      const cosR = Math.cos(cam.rotationRad);
      const sinR = Math.sin(cam.rotationRad);
      const worldToScreen = (wx: number, wz: number) => {
        const dx = (wx - cam.x) * cam.zoom;
        const dz = (wz - cam.z) * cam.zoom;
        return {
          sx: width / 2 + dx * cosR - dz * sinR,
          sy: centerYOffset + dx * sinR + dz * cosR,
        };
      };

      ctx.save();
      ctx.scale(dpr, dpr);

      // 1. Ocean Backdrop
      ctx.fillStyle = isDark ? '#0F2138' : '#9CC7F7';
      ctx.fillRect(0, 0, width, height);

      ctx.save();
      ctx.translate(width / 2, centerYOffset);
      ctx.rotate(cam.rotationRad);
      ctx.scale(cam.zoom, cam.zoom);
      ctx.translate(-cam.x, -cam.z);

      // 2. Mainland Polygon (with fixed NW boundary)
      ctx.fillStyle = isDark ? '#1E232B' : '#F4F5F6';
      ctx.fill(MAINLAND_PATH);
      ctx.lineWidth = 14;
      ctx.strokeStyle = isDark ? '#1A3556' : '#7AB0EE';
      ctx.stroke(MAINLAND_PATH);

      // 3. Elevation Relief, Parks, Urban Footprints & Landmarks (clipped to mainland)
      ctx.save();
      ctx.clip(MAINLAND_PATH);

      const contourFills = isDark
        ? ['#222731', '#262C37', '#2B323F', '#303847']
        : ['#ECEEF1', '#E4E7EC', '#DCE1E7', '#D2D8E0'];
      for (let ci = 0; ci < MOUNTAIN_CONTOUR_PATHS.length; ci++) {
        ctx.fillStyle = contourFills[ci] ?? contourFills[contourFills.length - 1];
        ctx.fill(MOUNTAIN_CONTOUR_PATHS[ci].path);
      }

      ctx.fillStyle = isDark ? '#1D362E' : '#BEE6C4';
      ctx.fill(GREEN_ZONES_PATH);

      if (URBAN_BLOCKS.length > 0 && cam.zoom >= 0.13) {
        ctx.fillStyle = isDark ? '#262C36' : '#E5E8EC';
        ctx.fill(URBAN_BLOCKS_PATH);
      }

      // Lone Peaks Quarry stepped pit polygons from WORLDCOL.BIN (-2192, 722)
      for (let qi = 0; qi < QUARRY_PATHS.length; qi++) {
        ctx.fillStyle =
          qi === 0
            ? isDark
              ? '#2C2720'
              : '#EAE3D5'
            : isDark
              ? '#221D18'
              : '#DDD3BE';
        ctx.fill(QUARRY_PATHS[qi]);
      }

      // Lone Peaks Stock Car Track dirt oval (-1100, -1435)
      ctx.save();
      ctx.translate(-1100, -1435);
      ctx.rotate(0.08);
      ctx.beginPath();
      ctx.ellipse(0, 0, 118, 175, 0, 0, Math.PI * 2);
      ctx.fillStyle = isDark ? '#2B251D' : '#EAE1D0';
      ctx.fill();
      ctx.lineWidth = 18;
      ctx.strokeStyle = isDark ? '#3A3227' : '#DDD1BC';
      ctx.stroke();
      ctx.restore();

      // The Airfield dirt clearing (-2820, -20)
      ctx.save();
      ctx.translate(-2820, -20);
      ctx.rotate(-0.18);
      ctx.beginPath();
      ctx.roundRect(-125, -44, 250, 88, 22);
      ctx.fillStyle = isDark ? '#2C261F' : '#EAE1D0';
      ctx.fill();
      ctx.restore();

      // South Mountain Dirt Loop (-2481, 1889)
      ctx.save();
      ctx.translate(-2481, 1889);
      ctx.rotate(-0.15);
      ctx.beginPath();
      ctx.ellipse(0, 0, 185, 115, 0, 0, Math.PI * 2);
      ctx.lineWidth = 16;
      ctx.strokeStyle = isDark ? '#3A3227' : '#DDD1BC';
      ctx.stroke();
      ctx.restore();

      // Sunset Valley Stadium (-2672, -1158) & Baseball Field (-2785, -1360)
      ctx.save();
      ctx.translate(-2672, -1158);
      ctx.rotate(-0.18);
      ctx.beginPath();
      ctx.ellipse(0, 0, 148, 118, 0, 0, Math.PI * 2);
      ctx.fillStyle = isDark ? '#1E4333' : '#9DD6AD';
      ctx.fill();
      ctx.lineWidth = 14;
      ctx.strokeStyle = isDark ? '#3A4554' : '#D2D6DC';
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.translate(-2785, -1360);
      ctx.rotate(-0.35);
      ctx.beginPath();
      ctx.moveTo(0, 48);
      ctx.arc(0, 48, 92, -Math.PI * 0.78, -Math.PI * 0.22);
      ctx.closePath();
      ctx.fillStyle = isDark ? '#1E4333' : '#9DD6AD';
      ctx.fill();
      ctx.lineWidth = 8;
      ctx.strokeStyle = isDark ? '#3A4554' : '#D2D6DC';
      ctx.stroke();
      ctx.restore();

      // Monument Park Plaza (2600, -350)
      ctx.save();
      ctx.translate(2600, -350);
      ctx.fillStyle = isDark ? '#1E4333' : '#A9DCB6';
      ctx.beginPath();
      ctx.roundRect(-130, -115, 260, 230, 18);
      ctx.fill();
      ctx.restore();

      // Wildcats Baseball Stadium (3033, 87)
      ctx.beginPath();
      ctx.ellipse(3033, 87, 120, 102, 0, 0, Math.PI * 2);
      ctx.fillStyle = isDark ? '#1E4333' : '#9DD6AD';
      ctx.fill();
      ctx.lineWidth = 10;
      ctx.strokeStyle = isDark ? '#3A4554' : '#D2D6DC';
      ctx.stroke();

      ctx.restore();

      // Harbor Town Cargo Ships, Naval Aircraft Carriers & Oil Storage Tanks
      ctx.save();
      ctx.fillStyle = isDark ? '#343D4B' : '#BCC3CE';
      ctx.strokeStyle = isDark ? '#4B5563' : '#8A93A2';
      ctx.lineWidth = 3.5;

      // 2 Cargo Ships & Drydock Jetty + 2 Aircraft Carriers
      for (const [cx, cz, len, wid, ang, isShipHull] of [
        [-525, 1455, 175, 38, 1.24, true],
        [-145, 1265, 200, 48, 0.78, true],
        [45, 1500, 195, 32, 0.14, false],
        [-48, 1525, 295, 62, 1.36, false],
        [255, 1475, 280, 62, 0.88, false],
      ] as const) {
        ctx.save();
        ctx.translate(cx, cz);
        ctx.rotate(ang);
        ctx.beginPath();
        if (isShipHull) {
          ctx.roundRect(-len / 2, -wid / 2, len, wid, wid * 0.42);
        } else {
          ctx.roundRect(-len / 2, -wid / 2, len, wid, 6);
        }
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // 5 Harbor Fuel Tanks along waterfront peninsula
      ctx.fillStyle = isDark ? '#3B4554' : '#DCE1E8';
      ctx.strokeStyle = isDark ? '#566275' : '#949EAA';
      ctx.lineWidth = 2.5;
      for (const [tx, tz] of [
        [555, 1447],
        [613, 1404],
        [652, 1381],
        [690, 1362],
        [727, 1337],
      ] as const) {
        ctx.beginPath();
        ctx.arc(tx, tz, 17, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();

      // 4. Verified Lakes, Dam Basin, River Channels & Silver Lake Islands
      ctx.fillStyle = isDark ? '#0F2138' : '#9CC7F7';
      ctx.fill(WATER_PATH);
      ctx.lineWidth = 5;
      ctx.strokeStyle = isDark ? '#1A3556' : '#7AB0EE';
      ctx.stroke(WATER_PATH);

      ctx.fillStyle = isDark ? '#1D362E' : '#BEE6C4';
      ctx.fill(WATER_ISLANDS_PATH);
      ctx.lineWidth = 4;
      ctx.strokeStyle = isDark ? '#1A3556' : '#7AB0EE';
      ctx.stroke(WATER_ISLANDS_PATH);

      // Silver Lake Dam structure (-1420, 595)
      ctx.save();
      ctx.translate(-1420, 595);
      ctx.rotate(-0.18);
      ctx.fillStyle = isDark ? '#374151' : '#D5D9E0';
      ctx.fillRect(-210, -14, 420, 28);
      ctx.restore();

      // Railway corridor
      if (cam.zoom >= 0.14) {
        ctx.save();
        ctx.lineCap = 'butt';
        ctx.strokeStyle = isDark ? '#3B4252' : '#B4BAC4';
        ctx.lineWidth = 6;
        ctx.stroke(RAIL_PATH);
        ctx.setLineDash([20, 20]);
        ctx.strokeStyle = isDark ? '#1E232B' : '#FFFFFF';
        ctx.lineWidth = 3;
        ctx.stroke(RAIL_PATH);
        ctx.restore();
      }

      // 5. Underground Tunnels (AI.DAT 0x80000000) rendered below surface roads
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.fillStyle = isDark ? '#1B212A' : '#E2E6EB';
      ctx.fill(TUNNEL_FILL_PATH);
      ctx.setLineDash([14, 10]);
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = isDark ? '#495464' : '#9AA0A6';
      ctx.stroke(TUNNEL_CURB_PATH);
      ctx.setLineDash([]);
      ctx.restore();

      // 6. 7,525 Exact Variable-Width AI.DAT Road Polygons (Elevation Layers 0 -> 3)
      const palette = isDark
        ? {
            street: { fill: '#313946', curb: '#14181E' },
            arterial: { fill: '#3F4A5B', curb: '#11151B' },
            highway: { fill: '#B68438', curb: '#624319' },
            shortcut: { fill: '#28303B', curb: '#181D24' },
            car_park: { fill: '#2E3A4D', curb: '#17202E' },
            offroad: { fill: '#3A3227', curb: '#262018' },
          }
        : {
            street: { fill: '#FFFFFF', curb: '#C8CFD8' },
            arterial: { fill: '#FFFFFF', curb: '#B4BCC6' },
            highway: { fill: '#FCE088', curb: '#E39C27' },
            shortcut: { fill: '#EBECEF', curb: '#B8BEC6' },
            car_park: { fill: '#E8EEF7', curb: '#9CB3D4' },
            offroad: { fill: '#E7DEC8', curb: '#C7BA9D' },
          };

      const minCasingPx = cam.zoom >= 0.12 ? Math.max(2.6, 1.8 * invZ) : Math.max(1.5, 1.1 * invZ);

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      for (let layer = 0; layer < ROAD_LAYERS.length; layer++) {
        const bucket = ROAD_LAYERS[layer];
        for (const cls of DRAW_ORDER) {
          if (cls === 'shortcut' && (!s.layers.shortcuts || cam.zoom < 0.13)) continue;
          if (cls === 'street' && cam.zoom < 0.08) continue;

          const fillPath = bucket.fill[cls];
          const curbPath = bucket.curb[cls];
          const colors = palette[cls];

          // Pass A: Exterior curb casing + crisp overpass drop-shadow on bridge layers > 0
          if (layer > 0) {
            ctx.strokeStyle = isDark ? 'rgba(0,0,0,0.56)' : 'rgba(15,23,42,0.22)';
            ctx.lineWidth = minCasingPx * 2.4;
            ctx.stroke(curbPath);
          }

          ctx.strokeStyle = colors.curb;
          ctx.lineWidth = cls === 'highway' ? minCasingPx * 1.45 : minCasingPx;
          ctx.stroke(curbPath);

          // Pass B: Exact polygon fill + thin matching edge stroke to eliminate subpixel AA hairlines
          ctx.fillStyle = colors.fill;
          ctx.fill(fillPath);
          ctx.strokeStyle = colors.fill;
          ctx.lineWidth = 0.7;
          ctx.stroke(fillPath);
        }
      }
      ctx.restore();

      // 7. B5TRAFFIC.BNDL Lane Dividers & Directional Flow Arrows
      if (s.layers.trafficLanes && cam.zoom >= 0.16) {
        ctx.save();
        if (cam.zoom >= 0.24) {
          ctx.lineCap = 'butt';
          ctx.setLineDash([7, 9]);
          ctx.lineWidth = Math.max(0.8, 0.85 * invZ);
          ctx.strokeStyle = isDark ? 'rgba(203, 213, 225, 0.28)' : 'rgba(100, 116, 139, 0.34)';
          ctx.stroke(TRAFFIC_STD_PATH);

          ctx.setLineDash([10, 10]);
          ctx.lineWidth = Math.max(1.0, 1.15 * invZ);
          ctx.strokeStyle = isDark ? 'rgba(253, 224, 71, 0.42)' : 'rgba(180, 83, 9, 0.38)';
          ctx.stroke(TRAFFIC_WIDE_PATH);
          ctx.setLineDash([]);
        }

        // Directional traffic lane arrows (highway lanes visible from zoom 0.16, city lanes from 0.26)
        const showStdArrows = cam.zoom >= 0.26;
        const aLen = Math.max(2.8, 3.6 * invZ);
        const aHalfW = aLen * 0.62;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.lineWidth = Math.max(0.95, 1.15 * invZ);

        // Draw wide highway directional arrows
        ctx.beginPath();
        for (let i = 0; i < TRAFFIC_ARROW_ANCHORS.length; i += 5) {
          const isWide = TRAFFIC_ARROW_ANCHORS[i + 4] === 1;
          if (!isWide) continue;
          const ax = TRAFFIC_ARROW_ANCHORS[i];
          const az = TRAFFIC_ARROW_ANCHORS[i + 1];
          if (ax < viewMinX || ax > viewMaxX || az < viewMinZ || az > viewMaxZ) continue;
          const cosA = TRAFFIC_ARROW_ANCHORS[i + 2];
          const sinA = TRAFFIC_ARROW_ANCHORS[i + 3];
          const tipX = ax + cosA * aLen * 0.55;
          const tipZ = az + sinA * aLen * 0.55;
          const baseX = ax - cosA * aLen * 0.45;
          const baseZ = az - sinA * aLen * 0.45;
          const perpX = -sinA * aHalfW;
          const perpZ = cosA * aHalfW;
          ctx.moveTo(baseX + perpX, baseZ + perpZ);
          ctx.lineTo(tipX, tipZ);
          ctx.lineTo(baseX - perpX, baseZ - perpZ);
        }
        ctx.strokeStyle = isDark ? 'rgba(253, 224, 71, 0.62)' : 'rgba(146, 64, 14, 0.58)';
        ctx.stroke();

        // Draw standard street traffic directional arrows when zoomed closer
        if (showStdArrows) {
          const sLen = aLen * 0.85;
          const sHalfW = sLen * 0.6;
          ctx.beginPath();
          for (let i = 0; i < TRAFFIC_ARROW_ANCHORS.length; i += 5) {
            const isWide = TRAFFIC_ARROW_ANCHORS[i + 4] === 1;
            if (isWide) continue;
            const ax = TRAFFIC_ARROW_ANCHORS[i];
            const az = TRAFFIC_ARROW_ANCHORS[i + 1];
            if (ax < viewMinX || ax > viewMaxX || az < viewMinZ || az > viewMaxZ) continue;
            const cosA = TRAFFIC_ARROW_ANCHORS[i + 2];
            const sinA = TRAFFIC_ARROW_ANCHORS[i + 3];
            const tipX = ax + cosA * sLen * 0.55;
            const tipZ = az + sinA * sLen * 0.55;
            const baseX = ax - cosA * sLen * 0.45;
            const baseZ = az - sinA * sLen * 0.45;
            const perpX = -sinA * sHalfW;
            const perpZ = cosA * sHalfW;
            ctx.moveTo(baseX + perpX, baseZ + perpZ);
            ctx.lineTo(tipX, tipZ);
            ctx.lineTo(baseX - perpX, baseZ - perpZ);
          }
          ctx.strokeStyle = isDark ? 'rgba(203, 213, 225, 0.46)' : 'rgba(71, 85, 105, 0.48)';
          ctx.stroke();
        }
        ctx.restore();
      }

      // 7b. Active Fastest GPS Route Ribbon (Split Traveled vs Remaining Ahead)
      if (s.activeRoute && s.activeRoute.points.length >= 2) {
        const pts = s.activeRoute.points;
        const splitAt = Math.max(0, s.traveledDistanceM || 0);
        const traveledPts: Array<{ x: number; z: number }> = [];
        const remainingPts: Array<{ x: number; z: number }> = [];

        if (splitAt <= 0.5) {
          for (let i = 0; i < pts.length; i++) {
            remainingPts.push(pts[i]);
          }
        } else {
          let accumDist = 0;
          let splitDone = false;
          traveledPts.push(pts[0]);

          for (let i = 0; i < pts.length - 1; i++) {
            const a = pts[i];
            const b = pts[i + 1];
            const segLen = Math.hypot(b.x - a.x, b.z - a.z);
            if (!splitDone) {
              if (accumDist + segLen >= splitAt && segLen > 1e-4) {
                const t = Math.max(0, Math.min(1, (splitAt - accumDist) / segLen));
                const splitPt = {
                  x: a.x + (b.x - a.x) * t,
                  z: a.z + (b.z - a.z) * t,
                };
                traveledPts.push(splitPt);
                remainingPts.push(splitPt);
                remainingPts.push(b);
                splitDone = true;
              } else {
                traveledPts.push(b);
              }
            } else {
              remainingPts.push(b);
            }
            accumDist += segLen;
          }

          if (!splitDone && pts.length > 0) {
            const last = pts[pts.length - 1];
            remainingPts.push(last);
          }
        }

        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        // Driven trail behind car (muted slate-blue)
        if (traveledPts.length >= 2) {
          ctx.beginPath();
          ctx.moveTo(traveledPts[0].x, traveledPts[0].z);
          for (let i = 1; i < traveledPts.length; i++) {
            ctx.lineTo(traveledPts[i].x, traveledPts[i].z);
          }
          ctx.lineWidth = Math.max(5.8, 5.6 * invZ);
          ctx.strokeStyle = isDark ? 'rgba(71, 85, 105, 0.55)' : 'rgba(100, 116, 139, 0.42)';
          ctx.stroke();

          ctx.lineWidth = Math.max(3.4, 3.2 * invZ);
          ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.65)' : 'rgba(148, 163, 184, 0.78)';
          ctx.stroke();
        }

        // Remaining active GPS route ribbon ahead
        if (remainingPts.length >= 2) {
          ctx.beginPath();
          ctx.moveTo(remainingPts[0].x, remainingPts[0].z);
          for (let i = 1; i < remainingPts.length; i++) {
            ctx.lineTo(remainingPts[i].x, remainingPts[i].z);
          }

          // Outer casing for crisp separation from asphalt & highways
          ctx.lineWidth = Math.max(7.2, 7.0 * invZ);
          ctx.strokeStyle = isDark ? '#0B3A75' : '#1557B0';
          ctx.stroke();

          // Inner glowing GPS route line
          ctx.lineWidth = Math.max(4.4, 4.2 * invZ);
          ctx.strokeStyle = isDark ? '#669DF6' : '#1A73E8';
          ctx.stroke();

          // Directional chevrons strictly along remaining path ahead
          const stepEvery = 52 * invZ;
          let accum = stepEvery * 0.5;
          ctx.strokeStyle = isDark ? '#E8F0FE' : '#FFFFFF';
          ctx.lineWidth = Math.max(1.3, 1.45 * invZ);
          const chevSize = Math.max(2.6, 2.8 * invZ);

          for (let i = 0; i < remainingPts.length - 1; i++) {
            const ax = remainingPts[i].x;
            const az = remainingPts[i].z;
            const bx = remainingPts[i + 1].x;
            const bz = remainingPts[i + 1].z;
            const dx = bx - ax;
            const dz = bz - az;
            const segLen = Math.hypot(dx, dz);
            if (segLen < 1) continue;
            const ux = dx / segLen;
            const uz = dz / segLen;
            let pos = accum;
            while (pos <= segLen) {
              const cx = ax + ux * pos;
              const cz = az + uz * pos;
              if (cx >= viewMinX && cx <= viewMaxX && cz >= viewMinZ && cz <= viewMaxZ) {
                const ang = Math.atan2(uz, ux);
                ctx.save();
                ctx.translate(cx, cz);
                ctx.rotate(ang);
                ctx.beginPath();
                ctx.moveTo(-chevSize * 0.65, -chevSize * 0.75);
                ctx.lineTo(chevSize * 0.55, 0);
                ctx.lineTo(-chevSize * 0.65, chevSize * 0.75);
                ctx.stroke();
                ctx.restore();
              }
              pos += stepEvery;
            }
            accum = pos - segLen;
          }
        }

        // Next upcoming maneuver junction marker + outgoing directional turn arrow
        if (s.nextTurnStep) {
          const nt = s.nextTurnStep;
          const ntr = Math.max(6.8, 7.8 * invZ);
          ctx.save();
          ctx.translate(nt.x, nt.z);

          ctx.beginPath();
          ctx.arc(0, 0, ntr, 0, Math.PI * 2);
          ctx.fillStyle = '#F59E0B';
          ctx.fill();
          ctx.lineWidth = Math.max(2.0, 2.2 * invZ);
          ctx.strokeStyle = '#FFFFFF';
          ctx.stroke();

          if (nt.outgoingAngleRad !== undefined) {
            ctx.rotate(nt.outgoingAngleRad);
            const ar = ntr * 0.52;
            ctx.beginPath();
            ctx.moveTo(-ar * 0.75, 0);
            ctx.lineTo(ar * 0.7, 0);
            ctx.moveTo(ar * 0.15, -ar * 0.55);
            ctx.lineTo(ar * 0.78, 0);
            ctx.lineTo(ar * 0.15, ar * 0.55);
            ctx.strokeStyle = '#FFFFFF';
            ctx.lineWidth = Math.max(1.8, 2.0 * invZ);
            ctx.stroke();
          }
          ctx.restore();
        }
        ctx.restore();
      }

      // 8. TRIGGERS.DAT Collectibles Layer (400 Smash Gates + 120 Billboards)
      if (s.layers.collectibles && cam.zoom >= 0.11) {
        const sr = Math.max(3.2, 4.2 * invZ);
        // 400 Smash Gates (amber diamonds)
        ctx.fillStyle = isDark ? '#FBBF24' : '#F59E0B';
        ctx.strokeStyle = isDark ? '#111827' : '#FFFFFF';
        ctx.lineWidth = 1.1 * invZ;
        ctx.beginPath();
        for (let i = 0; i < SMASH_GATE_COORDS.length; i += 3) {
          const sx = SMASH_GATE_COORDS[i];
          const sz = SMASH_GATE_COORDS[i + 2];
          if (sx < viewMinX || sx > viewMaxX || sz < viewMinZ || sz > viewMaxZ) continue;
          ctx.moveTo(sx, sz - sr);
          ctx.lineTo(sx + sr, sz);
          ctx.lineTo(sx, sz + sr);
          ctx.lineTo(sx - sr, sz);
          ctx.closePath();
        }
        ctx.fill();
        ctx.stroke();

        // 120 Billboards (crimson squares)
        const br = sr * 0.9;
        ctx.fillStyle = isDark ? '#F87171' : '#DC2626';
        ctx.beginPath();
        for (let i = 0; i < BILLBOARD_COORDS.length; i += 3) {
          const bx = BILLBOARD_COORDS[i];
          const bz = BILLBOARD_COORDS[i + 2];
          if (bx < viewMinX || bx > viewMaxX || bz < viewMinZ || bz > viewMaxZ) continue;
          ctx.rect(bx - br, bz - br, br * 2, br * 2);
        }
        ctx.fill();
        ctx.stroke();
      }

      // 9. Highway Shields, Overlap-Culled Street Names & District Labels
      const placedLabels: ScreenRect[] = [];
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      for (const sh of HIGHWAY_SHIELDS) {
        if (sh.x < viewMinX || sh.x > viewMaxX || sh.z < viewMinZ || sh.z > viewMaxZ) continue;
        ctx.save();
        ctx.translate(sh.x, sh.z);
        ctx.rotate(-cam.rotationRad);
        const sw = 36 * invZ;
        const shH = 17 * invZ;
        ctx.beginPath();
        ctx.roundRect(-sw / 2, -shH / 2, sw, shH, 2.5 * invZ);
        ctx.fillStyle = isDark ? '#28303D' : '#FFFFFF';
        ctx.fill();
        ctx.lineWidth = 1.4 * invZ;
        ctx.strokeStyle = isDark ? '#D99B43' : '#E37400';
        ctx.stroke();
        ctx.font = `700 ${9.5 * invZ}px "Plus Jakarta Sans", sans-serif`;
        ctx.fillStyle = isDark ? '#FCD34D' : '#B06000';
        ctx.fillText(sh.label, 0, 0.5 * invZ);
        ctx.restore();
      }

      if (s.layers.streetLabels && cam.zoom >= 0.19) {
        const fontSize = 11 * invZ;
        ctx.font = `500 ${fontSize}px "Plus Jakarta Sans", sans-serif`;
        for (const anchor of ROAD_LABEL_ANCHORS) {
          if (!anchor.art && cam.zoom < 0.27) continue;
          if (
            anchor.x < viewMinX ||
            anchor.x > viewMaxX ||
            anchor.z < viewMinZ ||
            anchor.z > viewMaxZ
          ) {
            continue;
          }
          const { sx, sy } = worldToScreen(anchor.x, anchor.z);
          const halfW = anchor.name.length * 3.4 + 10;
          const rect: ScreenRect = { x1: sx - halfW, y1: sy - 9, x2: sx + halfW, y2: sy + 9 };
          if (overlapsAny(placedLabels, rect)) continue;
          placedLabels.push(rect);

          ctx.save();
          ctx.translate(anchor.x, anchor.z);
          ctx.rotate(-cam.rotationRad);
          ctx.lineWidth = 3 * invZ;
          ctx.strokeStyle = isDark ? 'rgba(30,35,43,0.94)' : 'rgba(244,245,246,0.95)';
          ctx.strokeText(anchor.name, 0, 0);
          ctx.fillStyle = isDark ? '#D5DAE0' : '#3C4043';
          ctx.fillText(anchor.name, 0, 0);
          ctx.restore();
        }
      }

      if (cam.zoom < 0.36) {
        const dFontSize = 12 * invZ;
        ctx.font = `700 ${dFontSize}px "Plus Jakarta Sans", sans-serif`;
        for (const d of DISTRICTS) {
          if (
            d.labelX < viewMinX ||
            d.labelX > viewMaxX ||
            d.labelZ < viewMinZ ||
            d.labelZ > viewMaxZ
          ) {
            continue;
          }
          ctx.save();
          ctx.translate(d.labelX, d.labelZ);
          ctx.rotate(-cam.rotationRad);
          ctx.lineWidth = 3 * invZ;
          ctx.strokeStyle = isDark ? 'rgba(30,35,43,0.92)' : 'rgba(244,245,246,0.95)';
          ctx.strokeText(d.name.toUpperCase(), 0, 0);
          ctx.fillStyle = isDark ? '#9AA0A6' : '#5F6368';
          ctx.fillText(d.name.toUpperCase(), 0, 0);
          ctx.restore();
        }
      }
      ctx.restore();

      // 10. Verified POIs Layer (73 Locations)
      if (s.layers.pois) {
        const isFarOverview = cam.zoom < 0.14;
        const baseR = (isFarOverview ? 6.0 : 8.0) * invZ;
        for (const poi of PARADISE_POIS) {
          if (poi.x < viewMinX || poi.x > viewMaxX || poi.z < viewMinZ || poi.z > viewMaxZ) continue;
          const meta = POI_CATEGORY_META[poi.type];
          const color = isDark ? meta.colorDark : meta.colorLight;

          ctx.save();
          ctx.translate(poi.x, poi.z);
          ctx.rotate(-cam.rotationRad);

          ctx.beginPath();
          if (poi.type === 'car_park') {
            const w = baseR * 1.48;
            ctx.roundRect(-w / 2, -w / 2, w, w, baseR * 0.25);
          } else if (poi.type === 'junkyard') {
            for (let k = 0; k < 6; k++) {
              const ang = (Math.PI / 3) * k - Math.PI / 6;
              const px = Math.cos(ang) * baseR;
              const py = Math.sin(ang) * baseR;
              if (k === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.closePath();
          } else {
            ctx.arc(0, 0, baseR, 0, Math.PI * 2);
          }

          ctx.fillStyle = color;
          ctx.fill();
          ctx.lineWidth = 1.5 * invZ;
          ctx.strokeStyle = isDark ? '#16181C' : '#FFFFFF';
          ctx.stroke();

          const glyph =
            poi.type === 'gas_station'
              ? 'G'
              : poi.type === 'repair_shop'
                ? 'R'
                : poi.type === 'paint_shop'
                  ? 'P'
                  : poi.type === 'junkyard'
                    ? 'J'
                    : poi.type === 'car_park'
                      ? 'P'
                      : poi.isRaceFinish
                        ? '⚑'
                        : '★';
          ctx.fillStyle = isDark ? '#16181C' : '#FFFFFF';
          ctx.font = `700 ${baseR * 1.0}px "Plus Jakarta Sans", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(glyph, 0, 0.5 * invZ);

          const wantsLabel =
            (poi.type === 'landmark' && (poi.isRaceFinish || cam.zoom >= 0.16)) ||
            (poi.type !== 'landmark' && cam.zoom >= 0.34);

          if (wantsLabel) {
            const { sx, sy } = worldToScreen(poi.x, poi.z);
            const halfW = poi.name.length * 3.2 + 8;
            const labelY = sy + baseR * cam.zoom + 10;
            const rect: ScreenRect = {
              x1: sx - halfW,
              y1: labelY - 8,
              x2: sx + halfW,
              y2: labelY + 8,
            };
            if (!overlapsAny(placedLabels, rect)) {
              placedLabels.push(rect);
              ctx.font = `600 ${10.5 * invZ}px "Plus Jakarta Sans", sans-serif`;
              ctx.lineWidth = 3 * invZ;
              ctx.strokeStyle = isDark ? 'rgba(30,35,43,0.95)' : 'rgba(244,245,246,0.95)';
              ctx.strokeText(poi.name, 0, baseR + 10 * invZ);
              ctx.fillStyle = isDark ? '#ECEFF4' : '#181A1F';
              ctx.fillText(poi.name, 0, baseR + 10 * invZ);
            }
          }

          ctx.restore();
        }
      }

      // 11. Selected Inspection Pin (skip if identical to active destination pin)
      const sameAsDest =
        s.selectedPin &&
        s.activeRoute &&
        Math.hypot(
          s.selectedPin.x - s.activeRoute.destination.x,
          s.selectedPin.z - s.activeRoute.destination.z
        ) < 4;

      if (s.selectedPin && !sameAsDest) {
        ctx.save();
        ctx.translate(s.selectedPin.x, s.selectedPin.z);
        ctx.rotate(-cam.rotationRad);
        const pr = 11 * invZ;
        ctx.beginPath();
        ctx.arc(0, -pr * 1.2, pr * 0.72, Math.PI * 0.85, Math.PI * 2.15);
        ctx.lineTo(0, 0);
        ctx.closePath();
        ctx.fillStyle = '#EA4335';
        ctx.fill();
        ctx.lineWidth = 2 * invZ;
        ctx.strokeStyle = '#FFFFFF';
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, -pr * 1.2, pr * 0.28, 0, Math.PI * 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.restore();
      }

      // 11b. Active Destination Marker
      if (s.activeRoute) {
        const dest = s.activeRoute.destination;
        ctx.save();
        ctx.translate(dest.x, dest.z);
        ctx.rotate(-cam.rotationRad);
        const pr = 13 * invZ;

        // Ground target ring
        ctx.beginPath();
        ctx.arc(0, 0, pr * 0.52, 0, Math.PI * 2);
        ctx.fillStyle = isDark ? 'rgba(52, 211, 153, 0.24)' : 'rgba(16, 185, 129, 0.24)';
        ctx.fill();
        ctx.lineWidth = 1.6 * invZ;
        ctx.strokeStyle = isDark ? '#34D399' : '#059669';
        ctx.stroke();

        // Teardrop destination pin
        ctx.beginPath();
        ctx.arc(0, -pr * 1.25, pr * 0.76, Math.PI * 0.85, Math.PI * 2.15);
        ctx.lineTo(0, 0);
        ctx.closePath();
        ctx.fillStyle = isDark ? '#10B981' : '#059669';
        ctx.fill();
        ctx.lineWidth = 2 * invZ;
        ctx.strokeStyle = '#FFFFFF';
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(0, -pr * 1.25, pr * 0.28, 0, Math.PI * 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.restore();
      }

      // 12. Real-Time GPS Marker (Theme-Synchronized Puck & Chevron)
      const primaryFill = isDark ? '#8AB4F8' : '#1A73E8';
      const foldFill = isDark ? '#5A8FE8' : '#1557B0';
      const haloFill = isDark ? 'rgba(22, 24, 28, 0.94)' : 'rgba(255, 255, 255, 0.96)';
      const haloStroke = isDark ? 'rgba(138, 180, 248, 0.42)' : 'rgba(26, 115, 232, 0.26)';
      const chevronBorder = isDark ? '#16181C' : '#FFFFFF';
      const cr = 12 * invZ;

      ctx.save();
      ctx.translate(sc.x, sc.z);

      // Subtle pulse ring when live telemetry stream is active
      const prefersReducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      if (s.frame.inGame && !prefersReducedMotion) {
        const pulsePhase = ((performance.now() % 1800) / 1800);
        const pulseR = cr * (1.45 + pulsePhase * 1.15);
        ctx.beginPath();
        ctx.arc(0, 0, pulseR, 0, Math.PI * 2);
        ctx.strokeStyle = isDark
          ? `rgba(138, 180, 248, ${(1 - pulsePhase) * 0.42})`
          : `rgba(26, 115, 232, ${(1 - pulsePhase) * 0.34})`;
        ctx.lineWidth = 1.6 * invZ;
        ctx.stroke();
      }

      // Crisp surface-matched navigation puck halo
      ctx.save();
      ctx.shadowColor = isDark ? 'rgba(0, 0, 0, 0.5)' : 'rgba(15, 23, 42, 0.18)';
      ctx.shadowBlur = 8;
      ctx.shadowOffsetY = 2;
      ctx.beginPath();
      ctx.arc(0, 0, cr * 1.48, 0, Math.PI * 2);
      ctx.fillStyle = haloFill;
      ctx.fill();
      ctx.restore();

      ctx.beginPath();
      ctx.arc(0, 0, cr * 1.48, 0, Math.PI * 2);
      ctx.lineWidth = 1.4 * invZ;
      ctx.strokeStyle = haloStroke;
      ctx.stroke();

      // Rotated navigation chevron
      ctx.rotate((sc.headingDeg * Math.PI) / 180);

      ctx.beginPath();
      ctx.moveTo(0, -cr * 1.02);
      ctx.lineTo(cr * 0.78, cr * 0.78);
      ctx.lineTo(0, cr * 0.36);
      ctx.lineTo(-cr * 0.78, cr * 0.78);
      ctx.closePath();
      ctx.lineJoin = 'round';
      ctx.lineWidth = 2.0 * invZ;
      ctx.strokeStyle = chevronBorder;
      ctx.stroke();
      ctx.fillStyle = primaryFill;
      ctx.fill();

      // Right-half dimension facet matched cleanly to theme
      ctx.beginPath();
      ctx.moveTo(0, -cr * 1.02);
      ctx.lineTo(cr * 0.78, cr * 0.78);
      ctx.lineTo(0, cr * 0.36);
      ctx.closePath();
      ctx.fillStyle = foldFill;
      ctx.fill();

      ctx.restore();
      ctx.restore();

      // 13. Compass Bezel (clear of top-right controls on desktop & mobile)
      const isHeadingMode = s.followCar && s.headingUp;
      const { x: compassX, y: compassY } = getCompassPosition(width);
      const compassR = 20;

      ctx.save();
      ctx.translate(compassX, compassY);
      ctx.globalAlpha = isHeadingMode ? 0.94 : 0.78;

      ctx.save();
      ctx.shadowColor = isDark ? 'rgba(0, 0, 0, 0.42)' : 'rgba(15, 23, 42, 0.14)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 2;
      ctx.beginPath();
      ctx.arc(0, 0, compassR, 0, Math.PI * 2);
      ctx.fillStyle = isDark ? 'rgba(22, 24, 29, 0.82)' : 'rgba(255, 255, 255, 0.88)';
      ctx.fill();
      ctx.restore();

      ctx.beginPath();
      ctx.arc(0, 0, compassR, 0, Math.PI * 2);
      ctx.lineWidth = isHeadingMode ? 1.35 : 1;
      ctx.strokeStyle = isHeadingMode
        ? isDark
          ? 'rgba(138, 180, 248, 0.65)'
          : 'rgba(26, 115, 232, 0.5)'
        : isDark
          ? 'rgba(60, 68, 82, 0.75)'
          : 'rgba(218, 220, 224, 0.88)';
      ctx.stroke();

      ctx.rotate(cam.rotationRad);

      for (let t = 0; t < 8; t++) {
        const ang = (Math.PI / 4) * t;
        const isCardinal = t % 2 === 0;
        const rOuter = compassR - 2.5;
        const rInner = isCardinal ? compassR - 5.2 : compassR - 4;
        ctx.beginPath();
        ctx.moveTo(Math.sin(ang) * rInner, -Math.cos(ang) * rInner);
        ctx.lineTo(Math.sin(ang) * rOuter, -Math.cos(ang) * rOuter);
        ctx.lineWidth = isCardinal ? 1.2 : 0.85;
        ctx.strokeStyle = isDark ? 'rgba(154, 160, 166, 0.48)' : 'rgba(95, 99, 104, 0.42)';
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.moveTo(0, -10.5);
      ctx.lineTo(3.4, 0);
      ctx.lineTo(0, -1.3);
      ctx.lineTo(-3.4, 0);
      ctx.closePath();
      ctx.fillStyle = isDark ? '#F28B82' : '#EA4335';
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(0, 10.5);
      ctx.lineTo(3.4, 0);
      ctx.lineTo(0, 1.3);
      ctx.lineTo(-3.4, 0);
      ctx.closePath();
      ctx.fillStyle = isDark ? 'rgba(154, 160, 166, 0.52)' : 'rgba(95, 99, 104, 0.45)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(0, 0, 1.5, 0, Math.PI * 2);
      ctx.fillStyle = isDark ? '#ECEFF4' : '#FFFFFF';
      ctx.fill();

      ctx.save();
      ctx.translate(0, -14.8);
      ctx.rotate(-cam.rotationRad);
      ctx.font = '700 8px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = isDark ? '#F28B82' : '#D93025';
      ctx.fillText('N', 0, 0.4);
      ctx.restore();

      ctx.restore();

      // 14. Dynamic Metric / Imperial Scale Bar
      const targetBarPx = 76;
      const metersPerPx = 1 / cam.zoom;
      let scalePx = targetBarPx;
      let scaleLabel = '';

      if (s.unit === 'mph') {
        const feetCandidates = [50, 100, 200, 500, 1000, 1320, 2640, 5280, 10560];
        const rawFeet = targetBarPx * metersPerPx * 3.28084;
        let bestFeet = feetCandidates[0];
        let bestDiff = Infinity;
        for (const cand of feetCandidates) {
          const d = Math.abs(cand - rawFeet);
          if (d < bestDiff) {
            bestDiff = d;
            bestFeet = cand;
          }
        }
        scalePx = (bestFeet / 3.28084) * cam.zoom;
        scaleLabel =
          bestFeet >= 5280
            ? `${(bestFeet / 5280).toFixed(bestFeet % 5280 === 0 ? 0 : 1)} mi`
            : bestFeet === 1320
              ? '0.25 mi'
              : bestFeet === 2640
                ? '0.5 mi'
                : `${bestFeet} ft`;
      } else {
        const meterCandidates = [20, 50, 100, 200, 500, 1000, 2000, 5000];
        const rawM = targetBarPx * metersPerPx;
        let bestM = meterCandidates[0];
        let bestDiff = Infinity;
        for (const cand of meterCandidates) {
          const d = Math.abs(cand - rawM);
          if (d < bestDiff) {
            bestDiff = d;
            bestM = cand;
          }
        }
        scalePx = bestM * cam.zoom;
        scaleLabel = bestM >= 1000 ? `${bestM / 1000} km` : `${bestM} m`;
      }

      const clampedScalePx = Math.max(38, Math.min(110, scalePx));
      const scaleRightX = width >= 640 ? width - 70 : width - 64;
      const scaleY = width >= 640 ? height - 22 : 135;

      ctx.save();
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      ctx.lineWidth = 3;
      ctx.strokeStyle = isDark ? 'rgba(15, 33, 56, 0.85)' : 'rgba(255, 255, 255, 0.9)';
      ctx.strokeText(scaleLabel, scaleRightX, scaleY - 4);
      ctx.fillStyle = isDark ? '#DCE3EC' : '#2D323A';
      ctx.fillText(scaleLabel, scaleRightX, scaleY - 4);

      ctx.lineWidth = 3.5;
      ctx.strokeStyle = isDark ? 'rgba(15, 33, 56, 0.78)' : 'rgba(255, 255, 255, 0.88)';
      ctx.beginPath();
      ctx.moveTo(scaleRightX - clampedScalePx, scaleY - 3);
      ctx.lineTo(scaleRightX - clampedScalePx, scaleY);
      ctx.lineTo(scaleRightX, scaleY);
      ctx.lineTo(scaleRightX, scaleY - 3);
      ctx.stroke();

      ctx.lineWidth = 1.6;
      ctx.strokeStyle = isDark ? '#DCE3EC' : '#2D323A';
      ctx.beginPath();
      ctx.moveTo(scaleRightX - clampedScalePx, scaleY - 3);
      ctx.lineTo(scaleRightX - clampedScalePx, scaleY);
      ctx.lineTo(scaleRightX, scaleY);
      ctx.lineTo(scaleRightX, scaleY - 3);
      ctx.stroke();
      ctx.restore();

      ctx.restore();

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  const screenToWorld = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, z: 0 };
    const rect = canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const s = stateRef.current;
    const cam = camRef.current;
    const centerYOffset =
      s.followCar && s.headingUp
        ? s.activeRoute
          ? rect.height * 0.62
          : rect.height * 0.57
        : rect.height * 0.5;

    const dx = sx - rect.width / 2;
    const dy = sy - centerYOffset;
    const cos = Math.cos(-cam.rotationRad);
    const sin = Math.sin(-cam.rotationRad);
    const rx = dx * cos - dy * sin;
    const ry = dx * sin + dy * cos;

    return {
      x: cam.x + rx / cam.zoom,
      z: cam.z + ry / cam.zoom,
    };
  };

  const zoomAtScreenPoint = (clientX: number, clientY: number, newZoom: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const cam = camRef.current;
    const oldZoom = cam.zoom;
    const clamped = Math.max(0.05, Math.min(2.8, newZoom));
    if (Math.abs(clamped - oldZoom) < 1e-6) return;

    if (!stateRef.current.followCar) {
      const rect = canvas.getBoundingClientRect();
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      const s = stateRef.current;
      const centerYOffset =
        s.followCar && s.headingUp
          ? s.activeRoute
            ? rect.height * 0.62
            : rect.height * 0.57
          : rect.height * 0.5;
      const dx = sx - rect.width / 2;
      const dy = sy - centerYOffset;
      const cos = Math.cos(-cam.rotationRad);
      const sin = Math.sin(-cam.rotationRad);
      const rx = dx * cos - dy * sin;
      const ry = dx * sin + dy * cos;
      cam.x += rx * (1 / oldZoom - 1 / clamped);
      cam.z += ry * (1 / oldZoom - 1 / clamped);
    }
    cam.zoom = clamped;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    (e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId);
    const g = gestureRef.current;
    g.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (g.activePointers.size === 1) {
      g.dragStartScreen = { x: e.clientX, y: e.clientY };
      g.dragMoved = false;
      g.lastPinchDist = null;
      g.lastPinchMid = null;
    } else if (g.activePointers.size === 2) {
      const pts = Array.from(g.activePointers.values());
      g.lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      g.lastPinchMid = {
        x: (pts[0].x + pts[1].x) * 0.5,
        y: (pts[0].y + pts[1].y) * 0.5,
      };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const g = gestureRef.current;
    const prev = g.activePointers.get(e.pointerId);
    if (!prev) return;
    g.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (g.activePointers.size === 2) {
      flyTargetRef.current = null;
      followZoomTargetRef.current = null;
      const pts = Array.from(g.activePointers.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const mid = {
        x: (pts[0].x + pts[1].x) * 0.5,
        y: (pts[0].y + pts[1].y) * 0.5,
      };

      if (g.lastPinchMid) {
        const mdx = mid.x - g.lastPinchMid.x;
        const mdy = mid.y - g.lastPinchMid.y;
        if (Math.hypot(mdx, mdy) > 1.5) {
          if (stateRef.current.followCar) onBreakFollow();
          const cam = camRef.current;
          const cos = Math.cos(-cam.rotationRad);
          const sin = Math.sin(-cam.rotationRad);
          cam.x -= (mdx * cos - mdy * sin) / cam.zoom;
          cam.z -= (mdx * sin + mdy * cos) / cam.zoom;
        }
      }

      if (g.lastPinchDist && g.lastPinchDist > 0) {
        if (stateRef.current.followCar && stateRef.current.headingUp) {
          manualDriveZoomRef.current = true;
        }
        const scale = dist / g.lastPinchDist;
        zoomAtScreenPoint(mid.x, mid.y, camRef.current.zoom * scale);
      }

      g.lastPinchDist = dist;
      g.lastPinchMid = mid;
      g.dragMoved = true;
      return;
    }

    if (g.activePointers.size === 1 && g.dragStartScreen) {
      const totalMoved = Math.hypot(
        e.clientX - g.dragStartScreen.x,
        e.clientY - g.dragStartScreen.y
      );
      if (totalMoved > 6) {
        flyTargetRef.current = null;
        g.dragMoved = true;
        if (stateRef.current.followCar) onBreakFollow();

        const dx = e.clientX - prev.x;
        const dy = e.clientY - prev.y;
        const cam = camRef.current;
        const cos = Math.cos(-cam.rotationRad);
        const sin = Math.sin(-cam.rotationRad);
        const wx = (dx * cos - dy * sin) / cam.zoom;
        const wz = (dx * sin + dy * cos) / cam.zoom;
        cam.x -= wx;
        cam.z -= wz;
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const g = gestureRef.current;
    const wasMoved = g.dragMoved;
    const wasSingle = g.activePointers.size === 1;
    g.activePointers.delete(e.pointerId);
    if (g.activePointers.size < 2) {
      g.lastPinchDist = null;
      g.lastPinchMid = null;
    }

    if (wasSingle && !wasMoved) {
      const rect = e.currentTarget.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const { x: compassX, y: compassY } = getCompassPosition(rect.width);
      if (Math.hypot(sx - compassX, sy - compassY) <= 26) {
        g.lastTap = null;
        stateRef.current.onToggleHeadingUp();
        return;
      }

      const now = performance.now();
      const prevTap = g.lastTap;
      if (
        prevTap &&
        now - prevTap.time < 280 &&
        Math.hypot(e.clientX - prevTap.x, e.clientY - prevTap.y) < 28
      ) {
        g.lastTap = null;
        const world = screenToWorld(e.clientX, e.clientY);
        const nextZoom = Math.min(2.8, camRef.current.zoom * 1.85);
        if (stateRef.current.followCar) {
          const distFromCar = Math.hypot(
            world.x - stateRef.current.frame.x,
            world.z - stateRef.current.frame.z
          );
          if (distFromCar > 75 / camRef.current.zoom) {
            onBreakFollow();
            flyTargetRef.current = { x: world.x, z: world.z, zoom: nextZoom };
          } else {
            flyTargetRef.current = null;
            if (stateRef.current.headingUp) {
              manualDriveZoomRef.current = true;
            }
            camRef.current.zoom = nextZoom;
          }
        } else {
          flyTargetRef.current = { x: world.x, z: world.z, zoom: nextZoom };
        }
        return;
      }
      g.lastTap = { time: now, x: e.clientX, y: e.clientY };

      const world = screenToWorld(e.clientX, e.clientY);
      const s = stateRef.current;

      if (s.layers.pois) {
        const hitRadiusM = 20 / camRef.current.zoom;
        let closestPoi: MapPOI | null = null;
        let closestDist = hitRadiusM;
        for (const poi of PARADISE_POIS) {
          const d = Math.hypot(poi.x - world.x, poi.z - world.z);
          if (d < closestDist) {
            closestDist = d;
            closestPoi = poi;
          }
        }
        if (closestPoi) {
          const lookup = lookupRoadAt(closestPoi.x, closestPoi.z);
          onSelectPoint(closestPoi.x, closestPoi.z, lookup, closestPoi);
          return;
        }
      }

      if (s.layers.collectibles) {
        const hitRadiusM = 16 / camRef.current.zoom;
        let bestCollectible: { x: number; z: number; label: string } | null = null;
        let bestDist = hitRadiusM;
        for (let i = 0; i < SMASH_GATE_COORDS.length; i += 3) {
          const cx = SMASH_GATE_COORDS[i];
          const cz = SMASH_GATE_COORDS[i + 2];
          const d = Math.hypot(cx - world.x, cz - world.z);
          if (d < bestDist) {
            bestDist = d;
            bestCollectible = { x: cx, z: cz, label: `Smash Gate #${i / 3 + 1}` };
          }
        }
        for (let i = 0; i < BILLBOARD_COORDS.length; i += 3) {
          const bx = BILLBOARD_COORDS[i];
          const bz = BILLBOARD_COORDS[i + 2];
          const d = Math.hypot(bx - world.x, bz - world.z);
          if (d < bestDist) {
            bestDist = d;
            bestCollectible = { x: bx, z: bz, label: `Burnout Billboard #${i / 3 + 1}` };
          }
        }
        if (bestCollectible) {
          const lookup = lookupRoadAt(bestCollectible.x, bestCollectible.z);
          onSelectPoint(bestCollectible.x, bestCollectible.z, lookup, undefined, bestCollectible.label);
          return;
        }
      }

      const lookup = lookupRoadAt(world.x, world.z);
      onSelectPoint(world.x, world.z, lookup);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    flyTargetRef.current = null;
    followZoomTargetRef.current = null;
    if (stateRef.current.followCar && stateRef.current.headingUp) {
      manualDriveZoomRef.current = true;
    }
    const factor = e.deltaY < 0 ? 1.16 : 0.86;
    zoomAtScreenPoint(e.clientX, e.clientY, camRef.current.zoom * factor);
  };

  return (
    <canvas
      ref={canvasRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onWheel={handleWheel}
      className="block w-full h-full touch-none cursor-grab active:cursor-grabbing"
      aria-label="Interactive Paradise City Vector Map"
    />
  );
};
