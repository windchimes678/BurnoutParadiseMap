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
  ISLAND_STRUCTURES,
  ROAD_CORNER_Y,
  TERRAIN_GRID_META,
  TERRAIN_GRID_Y,
  URBAN_BLOCK_HEIGHTS,
  sampleTerrainY,
} from '../data/paradiseElevationData';
import {
  BILLBOARD_COORDS,
  PARADISE_POIS,
  POI_CATEGORY_META,
  SMASH_GATE_COORDS,
  SUPER_JUMP_COORDS,
  SUPER_JUMP_NAMES,
} from '../data/paradisePOIs';
import {
  ROAD_LABEL_ANCHORS,
  ROAD_SECTION_COUNT,
  ROAD_SECTION_DATA,
  ROAD_SECTION_STRIDE,
} from '../data/paradiseRoadData';
import { TRAFFIC_LANE_DATA } from '../data/paradiseTrafficLanes';
import { lookupVehicleById, resolvePaintInfo } from '../data/vehicleCatalog';
import {
  ComputedRoute,
  DriveTheme,
  MapLayerVisibility,
  MapPOI,
  POICategory,
  RemotePlayerTelemetry,
  RoadClass,
  RoadLookupResult,
  SpeedUnit,
  TelemetryFrame,
} from '../types/navigation';
import { lookupRoadAt } from '../utils/mapLookup';
import type { Vector3DScene } from './Vector3DScene';

interface VectorMapCanvasProps {
  theme: DriveTheme;
  unit: SpeedUnit;
  frame: TelemetryFrame;
  layers: MapLayerVisibility;
  selectedPin: { x: number; y?: number; z: number; label: string } | null;
  stepPreviewPin?: { x: number; y?: number; z: number; label: string } | null;
  activeRoute: ComputedRoute | null;
  traveledDistanceM?: number;
  nextTurnDistanceM?: number;
  nextTurnStep: {
    x: number;
    y?: number;
    z: number;
    outgoingAngleRad?: number;
    branchAnglesRad?: number[];
    isComplexJunction?: boolean;
  } | null;
  followCar: boolean;
  headingUp: boolean;
  view25D: boolean;
  zoomSignal: { delta: number; seq: number };
  overviewSignal: number;
  focusSignal: { x: number; z: number; zoom: number; seq: number };
  fitBoundsSignal: { minX: number; maxX: number; minZ: number; maxZ: number; seq: number };
  driveZoomSignal?: { minZoom: number; seq: number };
  nudgeSignal?: { dx: number; dy: number; dRot: number; seq: number };
  onBreakFollow: () => void;
  onRecenterCar: () => void;
  onToggleHeadingUp: () => void;
  onSelectPlayer?: (player: RemotePlayerTelemetry) => void;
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
const CLS_ORDER_RANK: Record<RoadClass, number> = {
  offroad: 0,
  shortcut: 1,
  car_park: 2,
  street: 3,
  arterial: 4,
  highway: 5,
};

const HIGHWAY_SHIELDS: Array<{ x: number; y: number; z: number; label: string }> = [
  { x: -3207, z: -2955, label: 'I-88' },
  { x: -3415, z: -1877, label: 'I-88' },
  { x: -1393, z: -2955, label: 'I-88' },
  { x: 708, z: -2054, label: 'I-88' },
  { x: 3029, z: -561, label: 'I-88' },
  { x: 684, z: 837, label: 'I-88' },
  { x: -372, z: -950, label: 'I-88' },
  { x: -680, z: 1280, label: 'S. BAY' },
].map((sh) => {
  const lk = lookupRoadAt(sh.x, sh.z);
  return { ...sh, y: (lk.distanceM < 45 ? lk.elevationY : Math.max(0, sampleTerrainY(sh.x, sh.z))) + 6 };
});

const ROAD_LABEL_ANCHORS_3D = ROAD_LABEL_ANCHORS.map((a) => {
  const lk = lookupRoadAt(a.x, a.z);
  return {
    ...a,
    y: (lk.distanceM < 35 ? lk.elevationY : Math.max(0, sampleTerrainY(a.x, a.z))) + 1.5,
  };
});

// === Pre-baked Path2D Basemap & Polygon Geometry (2D fast path) ===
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
const QUARRY_3D_HEIGHTS = [24, 14, 3, -6];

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

// Pre-bake 7,525 AI.DAT quads into 4 topological 3D layers x 6 classes + Tunnels (2D Path2D)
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

// === Pre-baked 3D Spatial Index for 2.5D Frustum Culling ===
const QUAD_AVG_Y = new Float32Array(ROAD_SECTION_COUNT);
const QUAD_GROUND_Y = new Float32Array(ROAD_SECTION_COUNT);
const QUAD_CX = new Float32Array(ROAD_SECTION_COUNT);
const QUAD_CZ = new Float32Array(ROAD_SECTION_COUNT);
const QUAD_CLS_IDX = new Uint8Array(ROAD_SECTION_COUNT);
const QUAD_LAYER = new Uint8Array(ROAD_SECTION_COUNT);
const QUAD_TUNNEL = new Uint8Array(ROAD_SECTION_COUNT);
const QUAD_SEAM = new Uint8Array(ROAD_SECTION_COUNT);
const QUAD_IS_BRIDGE = new Uint8Array(ROAD_SECTION_COUNT);
const QUAD_CELL_SIZE = 180;
const packCanvasGridKey = (gx: number, gz: number) => ((gx + 2048) << 12) | (gz + 2048);
const QUAD_GRID = new Map<number, number[]>();

(function bakeRoadPolygonsAnd3DGrid() {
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
    const flatY = ROAD_SECTION_DATA[o + 8];
    const meta = ROAD_SECTION_DATA[o + 9];

    const seamMask = meta & 0x0f;
    const clsIdx = Math.min(5, (meta >> 4) & 7);
    const cls = CLS_LIST[clsIdx] ?? 'street';
    const layer = Math.min(3, (meta >> 7) & 3);
    const isTunnel = ((meta >> 9) & 1) === 1;

    const fillPath = isTunnel ? TUNNEL_FILL_PATH : ROAD_LAYERS[layer].fill[cls];
    const curbPath = isTunnel ? TUNNEL_CURB_PATH : ROAD_LAYERS[layer].curb[cls];

    fillPath.moveTo(x0, z0);
    fillPath.lineTo(x1, z1);
    fillPath.lineTo(x2, z2);
    fillPath.lineTo(x3, z3);
    fillPath.closePath();

    const vx = [x0, x1, x2, x3];
    const vz = [z0, z1, z2, z3];
    for (let k = 0; k < 4; k++) {
      if ((seamMask & (1 << k)) === 0) {
        const nk = (k + 1) & 3;
        curbPath.moveTo(vx[k], vz[k]);
        curbPath.lineTo(vx[nk], vz[nk]);
      }
    }

    const cx = (x0 + x1 + x2 + x3) * 0.25;
    const cz = (z0 + z1 + z2 + z3) * 0.25;
    const cOff = i * 5;
    const avgY =
      cOff + 4 < ROAD_CORNER_Y.length
        ? (ROAD_CORNER_Y[cOff] +
            ROAD_CORNER_Y[cOff + 1] +
            ROAD_CORNER_Y[cOff + 2] +
            ROAD_CORNER_Y[cOff + 3]) *
          0.25
        : flatY;
    const rawGroundY = cOff + 4 < ROAD_CORNER_Y.length ? ROAD_CORNER_Y[cOff + 4] : flatY;
    const groundY = rawGroundY > -12.5 ? rawGroundY : sampleTerrainY(cx, cz);

    QUAD_AVG_Y[i] = avgY;
    QUAD_GROUND_Y[i] = groundY;
    QUAD_CX[i] = cx;
    QUAD_CZ[i] = cz;
    QUAD_CLS_IDX[i] = clsIdx;
    QUAD_LAYER[i] = layer;
    QUAD_TUNNEL[i] = isTunnel ? 1 : 0;
    QUAD_SEAM[i] = seamMask;
    const clearance = avgY - groundY;
    QUAD_IS_BRIDGE[i] = !isTunnel && (clearance > 3.5 || (layer > 0 && clearance > 1.8)) ? 1 : 0;

    const key = packCanvasGridKey(Math.floor(cx / QUAD_CELL_SIZE), Math.floor(cz / QUAD_CELL_SIZE));
    let bucket = QUAD_GRID.get(key);
    if (!bucket) {
      bucket = [];
      QUAD_GRID.set(key, bucket);
    }
    bucket.push(i);
  }
})();

interface UrbanBuilding3D {
  bx: number;
  bz: number;
  bw: number;
  bh: number;
  yBase: number;
  height: number;
  cx: number;
  cz: number;
}

const URBAN_CELL_SIZE = 220;
const URBAN_GRID = new Map<number, UrbanBuilding3D[]>();

(function bakeUrbanBuildings3D() {
  const addBldg = (bx: number, bz: number, bw: number, bh: number, yBase: number, height: number) => {
    const cx = bx + bw * 0.5;
    const cz = bz + bh * 0.5;
    const key = packCanvasGridKey(Math.floor(cx / URBAN_CELL_SIZE), Math.floor(cz / URBAN_CELL_SIZE));
    let list = URBAN_GRID.get(key);
    if (!list) {
      list = [];
      URBAN_GRID.set(key, list);
    }
    list.push({ bx, bz, bw, bh, yBase, height, cx, cz });
  };

  for (let i = 0; i < URBAN_BLOCKS.length; i++) {
    const [bx, bz, bw, bh] = URBAN_BLOCKS[i];
    const height = i < URBAN_BLOCK_HEIGHTS.length ? URBAN_BLOCK_HEIGHTS[i] : 0;
    if (height < 3.0) continue;
    const yBase = Math.max(-1.0, sampleTerrainY(bx + bw * 0.5, bz + bh * 0.5));
    addBldg(bx, bz, bw, bh, yBase, Math.min(95, height));
  }

  for (let i = 0; i + 5 < ISLAND_STRUCTURES.length; i += 6) {
    const cx = ISLAND_STRUCTURES[i];
    const cz = ISLAND_STRUCTURES[i + 1];
    const w = ISLAND_STRUCTURES[i + 2];
    const d = ISLAND_STRUCTURES[i + 3];
    const yBase = ISLAND_STRUCTURES[i + 4];
    const h = ISLAND_STRUCTURES[i + 5];
    if (h < 4.5) continue;
    addBldg(cx - w * 0.5, cz - d * 0.5, w, d, yBase, Math.min(85, h));
  }
})();

// Pre-compute 3D water basin elevations & shoreline point elevations
const MAINLAND_POINTS_3D: Array<[number, number, number]> = MAINLAND_POLYGON.map(([x, z]) => [
  x,
  Math.max(-0.5, sampleTerrainY(x, z) - 0.8),
  z,
]);

const WATER_BODIES_3D = WATER_BODIES.map((wb) => {
  const pts = wb.polygon;
  let sx = 0;
  let sz = 0;
  for (let i = 0; i < pts.length; i++) {
    sx += pts[i][0];
    sz += pts[i][1];
  }
  const cx = pts.length > 0 ? sx / pts.length : 0;
  const cz = pts.length > 0 ? sz / pts.length : 0;
  const isHarborOrRiverMouth = wb.name === 'Harbor Bay' || (cz > 1050 && cx > -1000);
  const lakeY = isHarborOrRiverMouth ? -0.4 : Math.max(-0.4, sampleTerrainY(cx, cz) - 0.5);
  return {
    name: wb.name,
    pts3D: pts.map(([x, z]): [number, number, number] => [x, lakeY, z]),
  };
});

const WATER_ISLANDS_3D = WATER_ISLANDS.map((isl) => ({
  pts3D: isl.polygon.map(([x, z]): [number, number, number] => [
    x,
    Math.max(0, sampleTerrainY(x, z) + 0.3),
    z,
  ]),
}));

const GREEN_ZONES_3D = GREEN_ZONES.map((gz) =>
  gz.map(([x, z]): [number, number, number] => [x, sampleTerrainY(x, z) + 0.15, z])
);

const QUARRY_3D = QUARRY_POLYGONS.map((poly, idx) =>
  poly.map(([x, z]): [number, number, number] => [x, QUARRY_3D_HEIGHTS[idx] ?? 0, z])
);

// Pre-bake B5TRAFFIC.BNDL 6,131 lane strips + directional flow arrow anchors (with deck Y)
const { TRAFFIC_STD_PATH, TRAFFIC_WIDE_PATH, TRAFFIC_ARROW_ANCHORS } = (() => {
  const std = new Path2D();
  const wide = new Path2D();
  const anchors: number[] = []; // packed [x, z, cos, sin, isWide, wy]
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
            const ax = px + cosA * pos;
            const az = pz + sinA * pos;
            const lk = lookupRoadAt(ax, az);
            const wy = (lk.distanceM < 32 ? lk.elevationY : Math.max(0, sampleTerrainY(ax, az))) + 0.35;
            anchors.push(ax, az, cosA, sinA, isWide, wy);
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

// === 3D Perspective Camera Projection & Inverse Ground-Plane Raycast ===
const MIN_DEPTH_M = 48;

interface CameraProj {
  width: number;
  height: number;
  cxScreen: number;
  cyScreen: number;
  camX: number;
  camY: number;
  camZ: number;
  zoom: number;
  cosR: number;
  sinR: number;
  pitchRad: number;
  cosT: number;
  sinT: number;
  focalPx: number;
  camDist: number;
}

function createCameraProj(
  width: number,
  height: number,
  cam: { x: number; z: number; zoom: number; rotationRad: number },
  tiltT: number,
  camY: number,
  followCar: boolean,
  headingUp: boolean,
  hasActiveRoute: boolean
): CameraProj {
  const cxScreen = width * 0.5;
  const cyScreen =
    followCar && headingUp ? (hasActiveRoute ? height * 0.64 : height * 0.59) : height * 0.5;
  const zoomBlend = Math.max(0, Math.min(1, (cam.zoom - 0.11) / 0.22));
  const targetPitchRad = 0.66 + zoomBlend * (0.955 - 0.66); // ~38 deg at full overview -> ~54.7 deg driving
  const pitchRad = tiltT * targetPitchRad;
  const focalPx = Math.max(600, Math.min(1150, height * 1.06));
  const camDist = focalPx / Math.max(0.04, cam.zoom);

  return {
    width,
    height,
    cxScreen,
    cyScreen,
    camX: cam.x,
    camY,
    camZ: cam.z,
    zoom: cam.zoom,
    cosR: Math.cos(cam.rotationRad),
    sinR: Math.sin(cam.rotationRad),
    pitchRad,
    cosT: Math.cos(pitchRad),
    sinT: Math.sin(pitchRad),
    focalPx,
    camDist,
  };
}

function projectPoint3D(proj: CameraProj, wx: number, wy: number, wz: number) {
  const dx = wx - proj.camX;
  const dz = wz - proj.camZ;
  const rx = dx * proj.cosR - dz * proj.sinR;
  const rz = dx * proj.sinR + dz * proj.cosR;
  const ry = wy - proj.camY;
  const yScreenW = rz * proj.cosT - ry * proj.sinT;
  const zCam = rz * proj.sinT + ry * proj.cosT;
  const depth = proj.camDist - zCam;
  if (depth < MIN_DEPTH_M) {
    return null;
  }
  const scale = proj.focalPx / depth;
  return {
    sx: proj.cxScreen + rx * scale,
    sy: proj.cyScreen + yScreenW * scale,
    depth,
    scale,
  };
}

interface ClipVert3D {
  rx: number;
  yw: number;
  depth: number;
}

function toCamSpace(proj: CameraProj, wx: number, wy: number, wz: number): ClipVert3D {
  const dx = wx - proj.camX;
  const dz = wz - proj.camZ;
  const rx = dx * proj.cosR - dz * proj.sinR;
  const rz = dx * proj.sinR + dz * proj.cosR;
  const ry = wy - proj.camY;
  return {
    rx,
    yw: rz * proj.cosT - ry * proj.sinT,
    depth: proj.camDist - (rz * proj.sinT + ry * proj.cosT),
  };
}

function clipAndProjectPolygon(
  proj: CameraProj,
  pts: Array<[number, number, number]>
): Array<{ sx: number; sy: number }> | null {
  if (pts.length < 3) return null;
  const clipped: ClipVert3D[] = [];
  let prev = toCamSpace(proj, pts[pts.length - 1][0], pts[pts.length - 1][1], pts[pts.length - 1][2]);
  let prevInside = prev.depth >= MIN_DEPTH_M;

  for (let i = 0; i < pts.length; i++) {
    const curr = toCamSpace(proj, pts[i][0], pts[i][1], pts[i][2]);
    const currInside = curr.depth >= MIN_DEPTH_M;
    if (currInside !== prevInside) {
      const t = (MIN_DEPTH_M - prev.depth) / (curr.depth - prev.depth || 1e-6);
      clipped.push({
        rx: prev.rx + (curr.rx - prev.rx) * t,
        yw: prev.yw + (curr.yw - prev.yw) * t,
        depth: MIN_DEPTH_M,
      });
    }
    if (currInside) {
      clipped.push(curr);
    }
    prev = curr;
    prevInside = currInside;
  }

  if (clipped.length < 3) return null;
  const out: Array<{ sx: number; sy: number }> = new Array(clipped.length);
  for (let i = 0; i < clipped.length; i++) {
    const invD = proj.focalPx / clipped[i].depth;
    out[i] = {
      sx: proj.cxScreen + clipped[i].rx * invD,
      sy: proj.cyScreen + clipped[i].yw * invD,
    };
  }
  return out;
}

function clipAndProjectQuad(
  proj: CameraProj,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  x2: number,
  y2: number,
  z2: number,
  x3: number,
  y3: number,
  z3: number
): Array<{ sx: number; sy: number }> | null {
  const c0 = toCamSpace(proj, x0, y0, z0);
  const c1 = toCamSpace(proj, x1, y1, z1);
  const c2 = toCamSpace(proj, x2, y2, z2);
  const c3 = toCamSpace(proj, x3, y3, z3);

  // Fast accept when all 4 corners are comfortably in front of the near plane
  if (
    c0.depth >= MIN_DEPTH_M &&
    c1.depth >= MIN_DEPTH_M &&
    c2.depth >= MIN_DEPTH_M &&
    c3.depth >= MIN_DEPTH_M
  ) {
    const s0 = proj.focalPx / c0.depth;
    const s1 = proj.focalPx / c1.depth;
    const s2 = proj.focalPx / c2.depth;
    const s3 = proj.focalPx / c3.depth;
    return [
      { sx: proj.cxScreen + c0.rx * s0, sy: proj.cyScreen + c0.yw * s0 },
      { sx: proj.cxScreen + c1.rx * s1, sy: proj.cyScreen + c1.yw * s1 },
      { sx: proj.cxScreen + c2.rx * s2, sy: proj.cyScreen + c2.yw * s2 },
      { sx: proj.cxScreen + c3.rx * s3, sy: proj.cyScreen + c3.yw * s3 },
    ];
  }

  return clipAndProjectPolygon(proj, [
    [x0, y0, z0],
    [x1, y1, z1],
    [x2, y2, z2],
    [x3, y3, z3],
  ]);
}

function clipAndProjectSeg(
  proj: CameraProj,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number
): { sx1: number; sy1: number; sx2: number; sy2: number } | null {
  let a = toCamSpace(proj, ax, ay, az);
  let b = toCamSpace(proj, bx, by, bz);
  const aIn = a.depth >= MIN_DEPTH_M;
  const bIn = b.depth >= MIN_DEPTH_M;
  if (!aIn && !bIn) return null;
  if (!aIn && bIn) {
    const t = (MIN_DEPTH_M - a.depth) / (b.depth - a.depth || 1e-6);
    a = { rx: a.rx + (b.rx - a.rx) * t, yw: a.yw + (b.yw - a.yw) * t, depth: MIN_DEPTH_M };
  } else if (aIn && !bIn) {
    const t = (MIN_DEPTH_M - b.depth) / (a.depth - b.depth || 1e-6);
    b = { rx: b.rx + (a.rx - b.rx) * t, yw: b.yw + (a.yw - b.yw) * t, depth: MIN_DEPTH_M };
  }
  const sa = proj.focalPx / a.depth;
  const sb = proj.focalPx / b.depth;
  return {
    sx1: proj.cxScreen + a.rx * sa,
    sy1: proj.cyScreen + a.yw * sa,
    sx2: proj.cxScreen + b.rx * sb,
    sy2: proj.cyScreen + b.yw * sb,
  };
}

function unprojectGround(
  proj: CameraProj,
  sx: number,
  sy: number
): { x: number; z: number } {
  const v = (sy - proj.cyScreen) / proj.focalPx;
  const denom = proj.cosT + v * proj.sinT;
  const rz =
    denom <= 0.16
      ? (-proj.camDist * 0.94) / Math.max(0.24, proj.sinT)
      : (v * proj.camDist) / denom;
  const depth = Math.max(24, proj.camDist - rz * proj.sinT);
  const rx = ((sx - proj.cxScreen) / proj.focalPx) * depth;
  return {
    x: proj.camX + rx * proj.cosR + rz * proj.sinR,
    z: proj.camZ - rx * proj.sinR + rz * proj.cosR,
  };
}

function tracePoly(ctx: CanvasRenderingContext2D, pts: Array<{ sx: number; sy: number }>) {
  ctx.beginPath();
  ctx.moveTo(pts[0].sx, pts[0].sy);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i].sx, pts[i].sy);
  }
  ctx.closePath();
}

function pointInScreenPoly(sx: number, sy: number, poly: Array<{ sx: number; sy: number }>): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].sx;
    const yi = poly[i].sy;
    const xj = poly[j].sx;
    const yj = poly[j].sy;
    if (yi > sy !== yj > sy && sx < ((xj - xi) * (sy - yi)) / (yj - yi + 1e-9) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function lerpAngleDeg(a: number, b: number, t: number): number {
  const diff = ((b - a + 540) % 360) - 180;
  return (a + diff * t + 360) % 360;
}

class ScreenRectBuffer {
  private data = new Float32Array(512);
  private count = 0;

  reset() {
    this.count = 0;
  }

  tryPlace(x1: number, y1: number, x2: number, y2: number): boolean {
    const n = this.count * 4;
    const d = this.data;
    for (let i = 0; i < n; i += 4) {
      if (x1 < d[i + 2] && x2 > d[i] && y1 < d[i + 3] && y2 > d[i + 1]) {
        return false;
      }
    }
    if (n + 4 > d.length) {
      const next = new Float32Array(d.length * 2);
      next.set(d);
      this.data = next;
    }
    d[n] = x1;
    d[n + 1] = y1;
    d[n + 2] = x2;
    d[n + 3] = y2;
    this.count++;
    return true;
  }
}

const SHARED_PLACED_LABELS = new ScreenRectBuffer();

const HEX_COS = new Float32Array(6);
const HEX_SIN = new Float32Array(6);
for (let k = 0; k < 6; k++) {
  const ang = (Math.PI / 3) * k - Math.PI / 6;
  HEX_COS[k] = Math.cos(ang);
  HEX_SIN[k] = Math.sin(ang);
}

const POI_GLYPH: Record<POICategory, string> = {
  gas_station: 'G',
  repair_shop: 'R',
  paint_shop: 'P',
  junkyard: 'J',
  car_park: 'P',
  landmark: '★',
};

const SHADOW_SPRITE_CACHE = new Map<string, HTMLCanvasElement>();
function getRadialShadowSprite(rgbaEdge: string): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  let c = SHADOW_SPRITE_CACHE.get(rgbaEdge);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const gCtx = c.getContext('2d');
  if (!gCtx) return null;
  const grad = gCtx.createRadialGradient(32, 32, 10, 32, 32, 31);
  grad.addColorStop(0, rgbaEdge);
  grad.addColorStop(0.55, rgbaEdge);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  gCtx.fillStyle = grad;
  gCtx.fillRect(0, 0, 64, 64);
  SHADOW_SPRITE_CACHE.set(rgbaEdge, c);
  return c;
}

const SORTED_3D_POIS_BUF: Array<{
  poi: MapPOI;
  basePt: NonNullable<ReturnType<typeof projectPoint3D>>;
  headPt: NonNullable<ReturnType<typeof projectPoint3D>>;
}> = [];

type HoveredMapTarget = {
  kind: 'compass' | 'car_edge' | 'player' | 'poi' | 'collectible';
  label: string;
  sub?: string;
  markerSx: number;
  markerSy: number;
};

function resolveHoveredMapTarget(
  sx: number,
  sy: number,
  width: number,
  rotRad: number,
  scX: number,
  scZ: number,
  unit: SpeedUnit,
  followCar: boolean,
  headingUp: boolean,
  showPois: boolean,
  showCollectibles: boolean,
  carEdgeHit: { sx: number; sy: number } | null,
  hitCache: {
    players: Array<{ player: RemotePlayerTelemetry; sx: number; sy: number }>;
    pois: Array<{ poi: MapPOI; sx: number; sy: number }>;
    collectibles: Array<{ x: number; y: number; z: number; sx: number; sy: number; label: string }>;
  }
): HoveredMapTarget | null {
  const isHeadingMode = followCar && headingUp;
  const { x: compassX, y: compassY } = getCompassPosition(width);
  const cdx = sx - compassX;
  const cdy = sy - compassY;
  if (cdx * cdx + cdy * cdy <= 24 * 24) {
    return {
      kind: 'compass',
      label:
        !followCar && Math.abs(rotRad) > 0.03
          ? 'Reset North-Up'
          : isHeadingMode
            ? 'Switch to North-Up'
            : 'Switch to Heading-Up',
      markerSx: compassX,
      markerSy: compassY,
    };
  }

  if (carEdgeHit) {
    const edx = sx - carEdgeHit.sx;
    const edy = sy - carEdgeHit.sy;
    if (edx * edx + edy * edy <= 24 * 24) {
      return {
        kind: 'car_edge',
        label: 'Back to GPS Marker',
        markerSx: carEdgeHit.sx,
        markerSy: carEdgeHit.sy,
      };
    }
  }

  if (hitCache.players.length > 0) {
    let bestDistSq = 24 * 24;
    let bestPlayer: { player: RemotePlayerTelemetry; sx: number; sy: number } | null = null;
    for (let i = 0; i < hitCache.players.length; i++) {
      const entry = hitCache.players[i];
      const dx = entry.sx - sx;
      const dy = entry.sy - sy;
      const dSq = dx * dx + dy * dy;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestPlayer = entry;
      }
    }
    if (bestPlayer) {
      const vName = lookupVehicleById(bestPlayer.player.vehicleId)?.name;
      const pName = bestPlayer.player.name || vName || `Rival ${bestPlayer.player.slot + 1}`;
      return {
        kind: 'player',
        label: pName,
        sub: formatMapDistance(Math.hypot(bestPlayer.player.x - scX, bestPlayer.player.z - scZ), unit),
        markerSx: bestPlayer.sx,
        markerSy: bestPlayer.sy,
      };
    }
  }

  if (showPois && hitCache.pois.length > 0) {
    let bestDistSq = 22 * 22;
    let bestPoi: { poi: MapPOI; sx: number; sy: number } | null = null;
    for (let i = 0; i < hitCache.pois.length; i++) {
      const entry = hitCache.pois[i];
      const dx = entry.sx - sx;
      const dy = entry.sy - sy;
      const dSq = dx * dx + dy * dy;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestPoi = entry;
      }
    }
    if (bestPoi) {
      return {
        kind: 'poi',
        label: bestPoi.poi.name,
        sub: `${POI_CATEGORY_META[bestPoi.poi.type].label} · ${formatMapDistance(
          Math.hypot(bestPoi.poi.x - scX, bestPoi.poi.z - scZ),
          unit
        )}`,
        markerSx: bestPoi.sx,
        markerSy: bestPoi.sy,
      };
    }
  }

  if (showCollectibles && hitCache.collectibles.length > 0) {
    let bestDistSq = 16 * 16;
    let bestCol: { x: number; y: number; z: number; sx: number; sy: number; label: string } | null = null;
    for (let i = 0; i < hitCache.collectibles.length; i++) {
      const entry = hitCache.collectibles[i];
      const dx = entry.sx - sx;
      const dy = entry.sy - sy;
      const dSq = dx * dx + dy * dy;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestCol = entry;
      }
    }
    if (bestCol) {
      return {
        kind: 'collectible',
        label: bestCol.label,
        sub: formatMapDistance(Math.hypot(bestCol.x - scX, bestCol.z - scZ), unit),
        markerSx: bestCol.sx,
        markerSy: bestCol.sy,
      };
    }
  }

  return null;
}

function formatMapDistance(meters: number, unit: SpeedUnit): string {
  if (unit === 'mph') {
    const feet = meters * 3.28084;
    if (feet < 950) return `${Math.max(10, Math.round(feet / 10) * 10)} ft`;
    return `${(meters / 1609.344).toFixed(meters >= 8047 ? 1 : 2)} mi`;
  }
  if (meters < 950) return `${Math.max(5, Math.round(meters / 5) * 5)} m`;
  return `${(meters / 1000).toFixed(meters >= 10000 ? 1 : 2)} km`;
}

export const VectorMapCanvas: React.FC<VectorMapCanvasProps> = ({
  theme,
  unit,
  frame,
  layers,
  selectedPin,
  stepPreviewPin,
  activeRoute,
  traveledDistanceM = 0,
  nextTurnDistanceM,
  nextTurnStep,
  followCar,
  headingUp,
  view25D,
  zoomSignal,
  overviewSignal,
  focusSignal,
  fitBoundsSignal,
  driveZoomSignal,
  nudgeSignal,
  onBreakFollow,
  onRecenterCar,
  onToggleHeadingUp,
  onSelectPlayer,
  onSelectPoint,
}) => {
  const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const glSceneRef = useRef<Vector3DScene | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const stateRef = useRef({
    theme,
    unit,
    frame,
    layers,
    selectedPin,
    stepPreviewPin,
    activeRoute,
    traveledDistanceM,
    nextTurnDistanceM,
    nextTurnStep,
    followCar,
    headingUp,
    view25D,
    onBreakFollow,
    onRecenterCar,
    onToggleHeadingUp,
    onSelectPlayer,
  });
  stateRef.current = {
    theme,
    unit,
    frame,
    layers,
    selectedPin,
    stepPreviewPin,
    activeRoute,
    traveledDistanceM,
    nextTurnDistanceM,
    nextTurnStep,
    followCar,
    headingUp,
    view25D,
    onBreakFollow,
    onRecenterCar,
    onToggleHeadingUp,
    onSelectPlayer,
  };

  const camRef = useRef({
    x: frame.x,
    z: frame.z,
    zoom: 0.38,
    rotationRad: 0,
  });
  const flyTargetRef = useRef<{ x: number; z: number; zoom: number } | null>(null);
  const followZoomTargetRef = useRef<number | null>(null);
  const zoomAnimRef = useRef<{
    targetZoom: number;
    clientX: number;
    clientY: number;
    useAnchor: boolean;
  } | null>(null);
  const rotTargetRef = useRef<number | null>(null);
  const panVelRef = useRef<{ vx: number; vz: number }>({ vx: 0, vz: 0 });
  const manualDriveZoomRef = useRef(false);
  const tiltFactorRef = useRef(view25D ? 1 : 0);
  const smoothCamYRef = useRef(frame.y);
  const smoothSpeedRef = useRef(frame.speedMps);
  const smoothCarRef = useRef({
    x: frame.x,
    y: frame.y,
    z: frame.z,
    headingDeg: frame.headingDeg,
  });
  const scheduleRenderRef = useRef<() => void>(() => {});
  const pointerHoverScreenRef = useRef<{ sx: number; sy: number } | null>(null);
  const hoveredTargetRef = useRef<{
    kind: 'compass' | 'car_edge' | 'player' | 'poi' | 'collectible';
    label: string;
    sub?: string;
    markerSx: number;
    markerSy: number;
  } | null>(null);
  const carEdgeHitRef = useRef<{ sx: number; sy: number } | null>(null);

  // Track last-rendered screen coordinates of icons & elevated quads for exact 2.5D tap-picking
  const interactiveHitCacheRef = useRef<{
    players: Array<{ player: RemotePlayerTelemetry; sx: number; sy: number }>;
    pois: Array<{ poi: MapPOI; sx: number; sy: number }>;
    collectibles: Array<{ x: number; y: number; z: number; sx: number; sy: number; label: string }>;
    elevatedQuads: Array<{ idx: number; avgY: number; poly: Array<{ sx: number; sy: number }> }>;
  }>({
    players: [],
    pois: [],
    collectibles: [],
    elevatedQuads: [],
  });

  const prefersReducedMotionRef = useRef(false);
  const viewportRef = useRef({
    w: typeof window !== 'undefined' ? window.innerWidth : 1024,
    h: typeof window !== 'undefined' ? window.innerHeight : 768,
    dpr: 1,
    left: 0,
    top: 0,
  });

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return;
    prefersReducedMotionRef.current = mq.matches;
    const onChange = (ev: MediaQueryListEvent) => {
      prefersReducedMotionRef.current = ev.matches;
    };
    if (mq.addEventListener) {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, []);

  useEffect(() => {
    scheduleRenderRef.current();
  }, [
    theme,
    unit,
    frame,
    layers,
    selectedPin,
    stepPreviewPin,
    activeRoute,
    traveledDistanceM,
    nextTurnDistanceM,
    nextTurnStep,
    followCar,
    headingUp,
    view25D,
    zoomSignal,
    overviewSignal,
    focusSignal,
    fitBoundsSignal,
    driveZoomSignal,
    nudgeSignal,
  ]);

  useEffect(() => {
    if (zoomSignal.seq === 0) return;
    flyTargetRef.current = null;
    followZoomTargetRef.current = null;
    panVelRef.current.vx = 0;
    panVelRef.current.vz = 0;
    if (stateRef.current.followCar && stateRef.current.headingUp) {
      manualDriveZoomRef.current = true;
    }
    const factor = zoomSignal.delta > 0 ? 1.38 : 0.72;
    const baseZoom = zoomAnimRef.current?.targetZoom ?? camRef.current.zoom;
    const nextZoom = Math.max(0.05, Math.min(2.8, baseZoom * factor));
    if (prefersReducedMotionRef.current) {
      zoomAnimRef.current = null;
      camRef.current.zoom = nextZoom;
    } else {
      zoomAnimRef.current = {
        targetZoom: nextZoom,
        clientX: 0,
        clientY: 0,
        useAnchor: false,
      };
    }
    scheduleRenderRef.current();
  }, [zoomSignal]);

  useEffect(() => {
    if (!driveZoomSignal || driveZoomSignal.seq === 0) return;
    flyTargetRef.current = null;
    zoomAnimRef.current = null;
    panVelRef.current.vx = 0;
    panVelRef.current.vz = 0;
    manualDriveZoomRef.current = false;
    if (camRef.current.zoom < driveZoomSignal.minZoom) {
      followZoomTargetRef.current = driveZoomSignal.minZoom;
    }
    scheduleRenderRef.current();
  }, [driveZoomSignal]);

  useEffect(() => {
    if (overviewSignal === 0) return;
    followZoomTargetRef.current = null;
    zoomAnimRef.current = null;
    panVelRef.current.vx = 0;
    panVelRef.current.vz = 0;
    const w = viewportRef.current.w || window.innerWidth;
    const h = viewportRef.current.h || window.innerHeight;
    const fitZoom = Math.min(w / 8600, h / 8000);
    flyTargetRef.current = {
      x: -550,
      z: -920,
      zoom: Math.max(0.05, Math.min(0.28, fitZoom)),
    };
    rotTargetRef.current = 0;
  }, [overviewSignal]);

  useEffect(() => {
    if (focusSignal.seq === 0) return;
    followZoomTargetRef.current = null;
    zoomAnimRef.current = null;
    panVelRef.current.vx = 0;
    panVelRef.current.vz = 0;
    flyTargetRef.current = {
      x: focusSignal.x,
      z: focusSignal.z,
      zoom: Math.max(0.05, Math.min(2.8, focusSignal.zoom)),
    };
  }, [focusSignal]);

  useEffect(() => {
    if (fitBoundsSignal.seq === 0) return;
    followZoomTargetRef.current = null;
    zoomAnimRef.current = null;
    panVelRef.current.vx = 0;
    panVelRef.current.vz = 0;
    const w = viewportRef.current.w || window.innerWidth;
    const h = viewportRef.current.h || window.innerHeight;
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
    rotTargetRef.current = 0;
  }, [fitBoundsSignal]);

  useEffect(() => {
    if (!nudgeSignal || nudgeSignal.seq === 0) return;
    flyTargetRef.current = null;
    zoomAnimRef.current = null;
    const cam = camRef.current;
    if (nudgeSignal.dRot !== 0) {
      rotTargetRef.current = null;
      cam.rotationRad += nudgeSignal.dRot;
    }
    if (nudgeSignal.dx !== 0 || nudgeSignal.dy !== 0) {
      const worldStep = 90 / Math.max(0.05, cam.zoom);
      const cosR = Math.cos(cam.rotationRad);
      const sinR = Math.sin(cam.rotationRad);
      const vx = nudgeSignal.dx * worldStep;
      const vz = nudgeSignal.dy * worldStep;
      panVelRef.current.vx = (vx * cosR + vz * sinR) * 0.22;
      panVelRef.current.vz = (-vx * sinR + vz * cosR) * 0.22;
    }
    scheduleRenderRef.current();
  }, [nudgeSignal]);

  const gestureRef = useRef<{
    activePointers: Map<number, { x: number; y: number }>;
    dragStartScreen: { x: number; y: number } | null;
    dragMoved: boolean;
    isRightDrag: boolean;
    lastMoveTime: number;
    lastPinchDist: number | null;
    lastPinchMid: { x: number; y: number } | null;
    lastPinchAngle: number | null;
    pinchRotAccum: number;
    pinchRotUnlocked: boolean;
    lastTap: { time: number; x: number; y: number } | null;
  }>({
    activePointers: new Map(),
    dragStartScreen: null,
    dragMoved: false,
    isRightDrag: false,
    lastMoveTime: 0,
    lastPinchDist: null,
    lastPinchMid: null,
    lastPinchAngle: null,
    pinchRotAccum: 0,
    pinchRotUnlocked: false,
    lastTap: null,
  });

  const routeSplitCacheRef = useRef<{
    route: ComputedRoute | null;
    splitBucket: number;
    useWebGL3D: boolean;
    traveled: Array<{ x: number; y: number; z: number; layer: number; isTunnel: boolean }>;
    remaining: Array<{ x: number; y: number; z: number; layer: number; isTunnel: boolean }>;
  }>({
    route: null,
    splitBucket: -1,
    useWebGL3D: false,
    traveled: [],
    remaining: [],
  });

  useEffect(() => {
    if (!view25D || glSceneRef.current) return;
    const glCanvas = glCanvasRef.current;
    if (!glCanvas) return;
    let cancelled = false;
    import('./Vector3DScene')
      .then(({ Vector3DScene: SceneCtor }) => {
        if (cancelled || !glCanvasRef.current || glSceneRef.current) return;
        const glScene = SceneCtor.create(
          glCanvasRef.current,
          stateRef.current.theme,
          TRAFFIC_ARROW_ANCHORS
        );
        glSceneRef.current = glScene;
        scheduleRenderRef.current();
      })
      .catch(() => {
        // Fallback 2.5D canvas handles rendering if dynamic import fails
      });
    return () => {
      cancelled = true;
    };
  }, [view25D]);

  useEffect(() => {
    return () => {
      glSceneRef.current?.dispose();
      glSceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let rafId = 0;
    let softwareTimerId = 0;
    let disposed = false;

    const syncViewportSize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(1, Math.round(rect.width) || canvas.clientWidth);
      const h = Math.max(1, Math.round(rect.height) || canvas.clientHeight);
      viewportRef.current.w = w;
      viewportRef.current.h = h;
      viewportRef.current.dpr = dpr;
      viewportRef.current.left = rect.left;
      viewportRef.current.top = rect.top;
      const targetW = Math.round(w * dpr);
      const targetH = Math.round(h * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
    };

    const scheduleRender = () => {
      if (disposed || rafId !== 0) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        if (!disposed) render();
      });
    };
    scheduleRenderRef.current = scheduleRender;

    const onResize = () => {
      syncViewportSize();
      scheduleRender();
    };

    syncViewportSize();
    window.addEventListener('resize', onResize);
    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
    resizeObserver?.observe(canvas);

    const render = () => {
      const vp = viewportRef.current;
      if (vp.w <= 0 || vp.h <= 0) {
        syncViewportSize();
      }
      const s = stateRef.current;
      const isDark = s.theme === 'dark';
      const dpr = vp.dpr;
      const width = vp.w;
      const height = vp.h;
      const prefersReducedMotion = prefersReducedMotionRef.current;

      let stillMoving = Boolean(s.frame.inGame && !prefersReducedMotion) ||
        gestureRef.current.activePointers.size > 0;

      // Smooth car telemetry
      const sc = smoothCarRef.current;
      const distJump = Math.hypot(s.frame.x - sc.x, s.frame.z - sc.z);
      if (distJump > 350 || Math.abs(s.frame.y - sc.y) > 80) {
        sc.x = s.frame.x;
        sc.y = s.frame.y;
        sc.z = s.frame.z;
        sc.headingDeg = s.frame.headingDeg;
      } else {
        sc.x += (s.frame.x - sc.x) * 0.28;
        sc.y += (s.frame.y - sc.y) * 0.28;
        sc.z += (s.frame.z - sc.z) * 0.28;
        sc.headingDeg = lerpAngleDeg(sc.headingDeg, s.frame.headingDeg, 0.28);
        if (Math.abs(s.frame.x - sc.x) < 0.05) sc.x = s.frame.x;
        if (Math.abs(s.frame.y - sc.y) < 0.05) sc.y = s.frame.y;
        if (Math.abs(s.frame.z - sc.z) < 0.05) sc.z = s.frame.z;
        let hDiff = s.frame.headingDeg - sc.headingDeg;
        while (hDiff > 180) hDiff -= 360;
        while (hDiff < -180) hDiff += 360;
        if (Math.abs(hDiff) < 0.15) {
          sc.headingDeg = s.frame.headingDeg;
        }
        if (
          Math.hypot(s.frame.x - sc.x, s.frame.z - sc.z) > 0.08 ||
          Math.abs(s.frame.y - sc.y) > 0.08 ||
          Math.abs(hDiff) > 0.2
        ) {
          stillMoving = true;
        }
      }

      // Smooth camera tilt animation (0 = 2D flat, 1 = 2.5D tilted perspective)
      const targetTilt = s.view25D ? 1 : 0;
      if (prefersReducedMotion) {
        tiltFactorRef.current = targetTilt;
      } else if (tiltFactorRef.current !== targetTilt) {
        tiltFactorRef.current += (targetTilt - tiltFactorRef.current) * 0.16;
        if (Math.abs(targetTilt - tiltFactorRef.current) < 0.002) {
          tiltFactorRef.current = targetTilt;
        } else {
          stillMoving = true;
        }
      }
      const tiltT = tiltFactorRef.current;

      const cam = camRef.current;
      const prevCamX = cam.x;
      const prevCamZ = cam.z;
      const prevCamZoom = cam.zoom;
      const prevCamRot = cam.rotationRad;
      if (!(s.followCar && s.headingUp)) {
        manualDriveZoomRef.current = false;
      }

      // Smoothly filter speed to prevent telemetry jitter from pulsing drive-view zoom
      smoothSpeedRef.current += (s.frame.speedMps - smoothSpeedRef.current) * 0.14;
      if (Math.abs(s.frame.speedMps - smoothSpeedRef.current) < 0.05) {
        smoothSpeedRef.current = s.frame.speedMps;
      }

      // Smooth animated zoom (wheel / +/- button ticks)
      if (zoomAnimRef.current && gestureRef.current.activePointers.size === 0) {
        const za = zoomAnimRef.current;
        const nextZ = cam.zoom + (za.targetZoom - cam.zoom) * 0.34;
        const done = Math.abs(za.targetZoom - nextZ) < 0.0006;
        const appliedZ = done ? za.targetZoom : nextZ;

        if (!s.followCar && za.useAnchor) {
          const projBefore = createCameraProj(
            width,
            height,
            cam,
            tiltT,
            smoothCamYRef.current,
            s.followCar,
            s.headingUp,
            Boolean(s.activeRoute)
          );
          const wBefore = unprojectGround(projBefore, za.clientX, za.clientY);
          cam.zoom = appliedZ;
          const projAfter = createCameraProj(
            width,
            height,
            cam,
            tiltT,
            smoothCamYRef.current,
            s.followCar,
            s.headingUp,
            Boolean(s.activeRoute)
          );
          const wAfter = unprojectGround(projAfter, za.clientX, za.clientY);
          cam.x += wBefore.x - wAfter.x;
          cam.z += wBefore.z - wAfter.z;
        } else {
          cam.zoom = appliedZ;
        }
        if (done) {
          zoomAnimRef.current = null;
        } else {
          stillMoving = true;
        }
      }

      if (s.followCar) {
        flyTargetRef.current = null;
        panVelRef.current.vx = 0;
        panVelRef.current.vz = 0;
        rotTargetRef.current = null;
        if (s.headingUp) {
          const headRad = (sc.headingDeg * Math.PI) / 180;
          const baseLook = s.frame.inGame ? Math.min(70, Math.max(0, smoothSpeedRef.current) * 0.85) : 0;
          const hasCloseTurn =
            Boolean(s.activeRoute && s.nextTurnStep) &&
            typeof s.nextTurnDistanceM === 'number' &&
            s.nextTurnDistanceM < 280;
          const turnDamp =
            hasCloseTurn && (s.nextTurnDistanceM ?? 999) < 220
              ? 0.45 + 0.55 * (Math.max(0, s.nextTurnDistanceM!) / 220)
              : 1;
          const lookAheadM = baseLook * turnDamp;
          const targetCamX = sc.x + Math.sin(headRad) * lookAheadM;
          const targetCamZ = sc.z - Math.cos(headRad) * lookAheadM;
          cam.x += (targetCamX - cam.x) * 0.2;
          cam.z += (targetCamZ - cam.z) * 0.2;
          if (Math.abs(targetCamX - cam.x) < 0.05) cam.x = targetCamX;
          if (Math.abs(targetCamZ - cam.z) < 0.05) cam.z = targetCamZ;

          if (!manualDriveZoomRef.current && !zoomAnimRef.current) {
            let speedZoom = Math.max(
              0.35,
              Math.min(0.68, 0.68 - ((Math.max(0, smoothSpeedRef.current - 12)) / 66) * 0.33)
            );
            if (hasCloseTurn) {
              const u = 1 - Math.max(0, s.nextTurnDistanceM!) / 280;
              const ease = u * u * (3 - 2 * u);
              const junctionZoom = s.nextTurnStep?.isComplexJunction ? 0.88 : 0.78;
              speedZoom = Math.max(speedZoom, speedZoom + (junctionZoom - speedZoom) * ease);
            }
            if (followZoomTargetRef.current !== null && cam.zoom < followZoomTargetRef.current - 0.01) {
              const targetZoom = Math.max(followZoomTargetRef.current, speedZoom);
              cam.zoom += (targetZoom - cam.zoom) * 0.16;
              stillMoving = true;
            } else {
              followZoomTargetRef.current = null;
              cam.zoom += (speedZoom - cam.zoom) * 0.085;
              if (Math.abs(speedZoom - cam.zoom) < 0.001) {
                cam.zoom = speedZoom;
              } else {
                stillMoving = true;
              }
            }
          }
        } else {
          cam.x += (sc.x - cam.x) * 0.22;
          cam.z += (sc.z - cam.z) * 0.22;
          if (Math.abs(sc.x - cam.x) < 0.05) cam.x = sc.x;
          if (Math.abs(sc.z - cam.z) < 0.05) cam.z = sc.z;
          if (followZoomTargetRef.current !== null && !zoomAnimRef.current) {
            cam.zoom += (followZoomTargetRef.current - cam.zoom) * 0.18;
            if (Math.abs(followZoomTargetRef.current - cam.zoom) < 0.002) {
              cam.zoom = followZoomTargetRef.current;
              followZoomTargetRef.current = null;
            } else {
              stillMoving = true;
            }
          }
        }
      } else if (flyTargetRef.current) {
        followZoomTargetRef.current = null;
        panVelRef.current.vx = 0;
        panVelRef.current.vz = 0;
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
        } else {
          stillMoving = true;
        }
      } else if (
        gestureRef.current.activePointers.size === 0 &&
        (Math.abs(panVelRef.current.vx) > 0.08 || Math.abs(panVelRef.current.vz) > 0.08)
      ) {
        if (prefersReducedMotion) {
          panVelRef.current.vx = 0;
          panVelRef.current.vz = 0;
        } else {
          cam.x = Math.max(-5200, Math.min(4400, cam.x + panVelRef.current.vx));
          cam.z = Math.max(-5200, Math.min(2800, cam.z + panVelRef.current.vz));
          panVelRef.current.vx *= 0.89;
          panVelRef.current.vz *= 0.89;
          if (Math.hypot(panVelRef.current.vx, panVelRef.current.vz) < 0.12) {
            panVelRef.current.vx = 0;
            panVelRef.current.vz = 0;
          } else {
            stillMoving = true;
          }
        }
      }

      if (s.followCar && s.headingUp) {
        const targetRot = (-sc.headingDeg * Math.PI) / 180;
        let rotDiff = targetRot - cam.rotationRad;
        while (rotDiff > Math.PI) rotDiff -= Math.PI * 2;
        while (rotDiff < -Math.PI) rotDiff += Math.PI * 2;
        if (Math.abs(rotDiff) < 0.0015) {
          cam.rotationRad = targetRot;
        } else {
          cam.rotationRad += rotDiff * 0.18;
          stillMoving = true;
        }
      } else if (rotTargetRef.current !== null) {
        let rotDiff = rotTargetRef.current - cam.rotationRad;
        while (rotDiff > Math.PI) rotDiff -= Math.PI * 2;
        while (rotDiff < -Math.PI) rotDiff += Math.PI * 2;
        if (Math.abs(rotDiff) < 0.002 || prefersReducedMotion) {
          cam.rotationRad = rotTargetRef.current;
          rotTargetRef.current = null;
        } else {
          cam.rotationRad += rotDiff * 0.2;
          stillMoving = true;
        }
      }

      if (
        Math.hypot(cam.x - prevCamX, cam.z - prevCamZ) > 0.08 ||
        Math.abs(cam.zoom - prevCamZoom) > 0.0005 ||
        Math.abs(cam.rotationRad - prevCamRot) > 0.0005
      ) {
        stillMoving = true;
      }

      // Smooth 2.5D vertical pivot elevation so camera stays anchored cleanly to local terrain/road deck
      const targetCamY = s.followCar
        ? sc.y
        : cam.zoom < 0.15
          ? 20
          : Math.max(0, sampleTerrainY(cam.x, cam.z));
      const prevCamY = smoothCamYRef.current;
      smoothCamYRef.current += (targetCamY - smoothCamYRef.current) * 0.14;
      if (Math.abs(targetCamY - smoothCamYRef.current) < 0.04) {
        smoothCamYRef.current = targetCamY;
      } else if (Math.abs(smoothCamYRef.current - prevCamY) > 0.02) {
        stillMoving = true;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const hitCache = interactiveHitCacheRef.current;
      hitCache.players.length = 0;
      hitCache.pois.length = 0;
      hitCache.collectibles.length = 0;
      hitCache.elevatedQuads.length = 0;

      const is25DActive = tiltT >= 0.015;
      const glScene = glSceneRef.current;
      const useWebGL3D = Boolean(is25DActive && glScene && !glScene.isContextLost());
      if (glCanvasRef.current) {
        glCanvasRef.current.style.opacity = useWebGL3D ? '1' : '0';
        glCanvasRef.current.style.visibility = useWebGL3D ? 'visible' : 'hidden';
      }

      // Pre-split active route into traveled vs remaining ahead (memoized at 0.5m steps)
      interface RouteRenderPt {
        x: number;
        y: number;
        z: number;
        layer: number;
        isTunnel: boolean;
      }
      const splitAtRaw = Math.max(0, s.traveledDistanceM || 0);
      const splitBucket = Math.round(splitAtRaw * 2);
      const rCache = routeSplitCacheRef.current;
      let traveledPts: RouteRenderPt[];
      let remainingPts: RouteRenderPt[];
      if (
        rCache.route === s.activeRoute &&
        rCache.splitBucket === splitBucket &&
        rCache.useWebGL3D === useWebGL3D
      ) {
        traveledPts = rCache.traveled;
        remainingPts = rCache.remaining;
      } else {
        traveledPts = [];
        remainingPts = [];
        if (s.activeRoute && s.activeRoute.points.length >= 2) {
          const pts = s.activeRoute.points;
          if (splitAtRaw <= 0.5) {
            for (let i = 0; i < pts.length; i++) {
              remainingPts.push({
                x: pts[i].x,
                y: pts[i].y,
                z: pts[i].z,
                layer: pts[i].layer ?? 0,
                isTunnel: Boolean(pts[i].isTunnel),
              });
            }
          } else {
            let accumDist = 0;
            let splitDone = false;
            if (!useWebGL3D) {
              traveledPts.push({
                x: pts[0].x,
                y: pts[0].y,
                z: pts[0].z,
                layer: pts[0].layer ?? 0,
                isTunnel: Boolean(pts[0].isTunnel),
              });
            }
            for (let i = 0; i < pts.length - 1; i++) {
              const a = pts[i];
              const b = pts[i + 1];
              const segLen = Math.hypot(b.x - a.x, b.z - a.z);
              const bPt: RouteRenderPt = {
                x: b.x,
                y: b.y,
                z: b.z,
                layer: b.layer ?? 0,
                isTunnel: Boolean(b.isTunnel),
              };
              if (!splitDone) {
                if (accumDist + segLen >= splitAtRaw && segLen > 1e-4) {
                  const t = Math.max(0, Math.min(1, (splitAtRaw - accumDist) / segLen));
                  const splitPt: RouteRenderPt = {
                    x: a.x + (b.x - a.x) * t,
                    y: a.y + (b.y - a.y) * t,
                    z: a.z + (b.z - a.z) * t,
                    layer: t > 0.5 ? b.layer ?? 0 : a.layer ?? 0,
                    isTunnel: Boolean(t > 0.5 ? b.isTunnel : a.isTunnel),
                  };
                  if (!useWebGL3D) traveledPts.push(splitPt);
                  remainingPts.push(splitPt);
                  remainingPts.push(bPt);
                  splitDone = true;
                } else if (!useWebGL3D) {
                  traveledPts.push(bPt);
                }
              } else {
                remainingPts.push(bPt);
              }
              accumDist += segLen;
            }
            if (!splitDone && pts.length > 0) {
              const last = pts[pts.length - 1];
              remainingPts.push({
                x: last.x,
                y: last.y,
                z: last.z,
                layer: last.layer ?? 0,
                isTunnel: Boolean(last.isTunnel),
              });
            }
          }
        }
        rCache.route = s.activeRoute;
        rCache.splitBucket = splitBucket;
        rCache.useWebGL3D = useWebGL3D;
        rCache.traveled = traveledPts;
        rCache.remaining = remainingPts;
      }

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

      const invZ = 1 / cam.zoom;
      const placedLabels = SHARED_PLACED_LABELS;
      placedLabels.reset();

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      if (useWebGL3D && glScene) {
        glScene.render({
          theme: s.theme,
          camInput: {
            width,
            height,
            camX: cam.x,
            camY: smoothCamYRef.current,
            camZ: cam.z,
            zoom: cam.zoom,
            rotationRad: cam.rotationRad,
            tiltT,
            followCar: s.followCar,
            headingUp: s.headingUp,
            hasActiveRoute: Boolean(s.activeRoute),
          },
          showShortcuts: s.layers.shortcuts,
          showTrafficLanes: s.layers.trafficLanes,
          showBuildings: s.layers.buildings,
          activeRoute: s.activeRoute,
          traveledDistanceM: s.traveledDistanceM,
        });
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      const camProj = createCameraProj(
        width,
        height,
        cam,
        tiltT,
        smoothCamYRef.current,
        s.followCar,
        s.headingUp,
        Boolean(s.activeRoute)
      );

      if (!is25DActive) {
        // =========================================================================
        // 2D TOP-DOWN PIPELINE (Fast Path2D + True Layer-by-Layer Route Occlusion)
        // =========================================================================
        const centerYOffset =
          s.followCar && s.headingUp
            ? s.activeRoute
              ? height * 0.64
              : height * 0.59
            : height * 0.5;
        const viewHalfDiag = Math.hypot(width, height) * 0.65 * invZ + 180;
        const viewMinX = cam.x - viewHalfDiag;
        const viewMaxX = cam.x + viewHalfDiag;
        const viewMinZ = cam.z - viewHalfDiag;
        const viewMaxZ = cam.z + viewHalfDiag;

        const cosR = Math.cos(cam.rotationRad);
        const sinR = Math.sin(cam.rotationRad);
        const worldToScreen2D = (wx: number, wz: number) => {
          const dx = (wx - cam.x) * cam.zoom;
          const dz = (wz - cam.z) * cam.zoom;
          return {
            sx: width / 2 + dx * cosR - dz * sinR,
            sy: centerYOffset + dx * sinR + dz * cosR,
          };
        };

        // 1. Ocean Backdrop
        ctx.fillStyle = isDark ? '#0F2138' : '#9CC7F7';
        ctx.fillRect(0, 0, width, height);

        ctx.save();
        ctx.translate(width / 2, centerYOffset);
        ctx.rotate(cam.rotationRad);
        ctx.scale(cam.zoom, cam.zoom);
        ctx.translate(-cam.x, -cam.z);

        // 2. Mainland Polygon
        ctx.fillStyle = isDark ? '#1E232B' : '#F4F5F6';
        ctx.fill(MAINLAND_PATH);
        ctx.lineWidth = 14;
        ctx.strokeStyle = isDark ? '#1A3556' : '#7AB0EE';
        ctx.stroke(MAINLAND_PATH);

        // 3. Elevation Relief, Parks, Urban Footprints & Landmarks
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

        // Stock Car Track, Airfield, South Mountain Dirt Loop, Stadiums, Monument Park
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

        ctx.save();
        ctx.translate(-2820, -20);
        ctx.rotate(-0.18);
        ctx.beginPath();
        ctx.roundRect(-125, -44, 250, 88, 22);
        ctx.fillStyle = isDark ? '#2C261F' : '#EAE1D0';
        ctx.fill();
        ctx.restore();

        ctx.save();
        ctx.translate(-2481, 1889);
        ctx.rotate(-0.15);
        ctx.beginPath();
        ctx.ellipse(0, 0, 185, 115, 0, 0, Math.PI * 2);
        ctx.lineWidth = 16;
        ctx.strokeStyle = isDark ? '#3A3227' : '#DDD1BC';
        ctx.stroke();
        ctx.restore();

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

        ctx.save();
        ctx.translate(2600, -350);
        ctx.fillStyle = isDark ? '#1E4333' : '#A9DCB6';
        ctx.beginPath();
        ctx.roundRect(-130, -115, 260, 230, 18);
        ctx.fill();
        ctx.restore();

        ctx.beginPath();
        ctx.ellipse(3033, 87, 120, 102, 0, 0, Math.PI * 2);
        ctx.fillStyle = isDark ? '#1E4333' : '#9DD6AD';
        ctx.fill();
        ctx.lineWidth = 10;
        ctx.strokeStyle = isDark ? '#3A4554' : '#D2D6DC';
        ctx.stroke();

        ctx.restore();

        // Harbor ships & tanks
        ctx.save();
        ctx.fillStyle = isDark ? '#343D4B' : '#BCC3CE';
        ctx.strokeStyle = isDark ? '#4B5563' : '#8A93A2';
        ctx.lineWidth = 3.5;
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

        // 4. Water, Islands, Dam, Railway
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

        ctx.save();
        ctx.translate(-1420, 595);
        ctx.rotate(-0.18);
        ctx.fillStyle = isDark ? '#374151' : '#D5D9E0';
        ctx.fillRect(-210, -14, 420, 28);
        ctx.restore();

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

        // 5. Underground Tunnels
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

        const strokeFilteredRoute2D = (
          arr: RouteRenderPt[],
          predicate: (a: RouteRenderPt, b: RouteRenderPt) => boolean,
          casingWidth: number,
          casingColor: string,
          fillWidth: number,
          fillColor: string,
          dashed?: number[]
        ) => {
          if (arr.length < 2) return;
          ctx.save();
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          if (dashed) ctx.setLineDash(dashed);

          ctx.beginPath();
          let anySeg = false;
          for (let i = 0; i < arr.length - 1; i++) {
            const a = arr[i];
            const b = arr[i + 1];
            if (!predicate(a, b)) continue;
            ctx.moveTo(a.x, a.z);
            ctx.lineTo(b.x, b.z);
            anySeg = true;
          }
          if (anySeg) {
            if (casingWidth > 0) {
              ctx.lineWidth = casingWidth;
              ctx.strokeStyle = casingColor;
              ctx.stroke();
            }
            ctx.lineWidth = fillWidth;
            ctx.strokeStyle = fillColor;
            ctx.stroke();
          }
          ctx.setLineDash([]);
          ctx.restore();
        };

        // Tunnel route portion rendered underneath ground surface roads
        if (traveledPts.length >= 2) {
          strokeFilteredRoute2D(
            traveledPts,
            (a, b) => a.isTunnel || b.isTunnel,
            Math.max(5.8, 5.6 * invZ),
            isDark ? 'rgba(71, 85, 105, 0.55)' : 'rgba(100, 116, 139, 0.42)',
            Math.max(3.4, 3.2 * invZ),
            isDark ? 'rgba(148, 163, 184, 0.65)' : 'rgba(148, 163, 184, 0.78)'
          );
        }
        if (remainingPts.length >= 2) {
          strokeFilteredRoute2D(
            remainingPts,
            (a, b) => a.isTunnel || b.isTunnel,
            Math.max(7.2, 7.0 * invZ),
            isDark ? '#0B3A75' : '#1557B0',
            Math.max(4.4, 4.2 * invZ),
            isDark ? '#669DF6' : '#1A73E8'
          );
        }

        // 6. Per-Layer Road Polygons Interleaved Depth-by-Depth (0 -> 1 -> 2 -> 3)
        const minCasingPx = cam.zoom >= 0.12 ? Math.max(2.6, 1.8 * invZ) : Math.max(1.5, 1.1 * invZ);
        const drawRoadLayer2D = (layerIdx: number) => {
          const bucket = ROAD_LAYERS[layerIdx];
          ctx.save();
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          for (const cls of DRAW_ORDER) {
            if (cls === 'shortcut' && (!s.layers.shortcuts || cam.zoom < 0.13)) continue;
            if (cls === 'street' && cam.zoom < 0.08) continue;

            const fillPath = bucket.fill[cls];
            const curbPath = bucket.curb[cls];
            const colors = palette[cls];

            if (layerIdx > 0) {
              ctx.strokeStyle = isDark ? 'rgba(0,0,0,0.56)' : 'rgba(15,23,42,0.22)';
              ctx.lineWidth = minCasingPx * 2.4;
              ctx.stroke(curbPath);
            }

            ctx.strokeStyle = colors.curb;
            ctx.lineWidth = cls === 'highway' ? minCasingPx * 1.45 : minCasingPx;
            ctx.stroke(curbPath);

            ctx.fillStyle = colors.fill;
            ctx.fill(fillPath);
            ctx.strokeStyle = colors.fill;
            ctx.lineWidth = 0.7;
            ctx.stroke(fillPath);
          }
          ctx.restore();
        };

        for (let layerIdx = 0; layerIdx < ROAD_LAYERS.length; layerIdx++) {
          drawRoadLayer2D(layerIdx);

          if (traveledPts.length >= 2) {
            strokeFilteredRoute2D(
              traveledPts,
              (a, b) => !(a.isTunnel || b.isTunnel) && Math.max(a.layer, b.layer) === layerIdx,
              Math.max(5.8, 5.6 * invZ),
              isDark ? 'rgba(71, 85, 105, 0.55)' : 'rgba(100, 116, 139, 0.42)',
              Math.max(3.4, 3.2 * invZ),
              isDark ? 'rgba(148, 163, 184, 0.65)' : 'rgba(148, 163, 184, 0.78)'
            );
          }
          if (remainingPts.length >= 2) {
            strokeFilteredRoute2D(
              remainingPts,
              (a, b) => !(a.isTunnel || b.isTunnel) && Math.max(a.layer, b.layer) === layerIdx,
              Math.max(7.2, 7.0 * invZ),
              isDark ? '#0B3A75' : '#1557B0',
              Math.max(4.4, 4.2 * invZ),
              isDark ? '#669DF6' : '#1A73E8'
            );
          }
        }

        // 7. Traffic Lanes & Arrows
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

          const showStdArrows = cam.zoom >= 0.26;
          const aLen = Math.max(2.8, 3.6 * invZ);
          const aHalfW = aLen * 0.62;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.lineWidth = Math.max(0.95, 1.15 * invZ);

          ctx.beginPath();
          for (let i = 0; i < TRAFFIC_ARROW_ANCHORS.length; i += 6) {
            if (TRAFFIC_ARROW_ANCHORS[i + 4] !== 1) continue;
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

          if (showStdArrows) {
            const sLen = aLen * 0.85;
            const sHalfW = sLen * 0.6;
            ctx.beginPath();
            for (let i = 0; i < TRAFFIC_ARROW_ANCHORS.length; i += 6) {
              if (TRAFFIC_ARROW_ANCHORS[i + 4] === 1) continue;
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

        // 7b. Under-bridge ghost trace + route chevrons + next turn beacon
        if (s.activeRoute && s.activeRoute.points.length >= 2 && remainingPts.length >= 2) {
          strokeFilteredRoute2D(
            remainingPts,
            (a, b) => Math.max(a.layer, b.layer) < 2 || a.isTunnel || b.isTunnel,
            0,
            'transparent',
            Math.max(2.6, 2.5 * invZ),
            isDark ? 'rgba(102, 157, 246, 0.44)' : 'rgba(26, 115, 232, 0.34)',
            [8 * invZ, 7 * invZ]
          );

          ctx.save();
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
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
          ctx.restore();
        }

        if (s.nextTurnStep) {
          const nt = s.nextTurnStep;
          const ntr = Math.max(6.8, 7.8 * invZ);
          ctx.save();
          ctx.translate(nt.x, nt.z);

          if (nt.branchAnglesRad && nt.branchAnglesRad.length > 0 && cam.zoom >= 0.22) {
            ctx.strokeStyle = isDark ? 'rgba(226, 232, 240, 0.5)' : 'rgba(51, 65, 85, 0.45)';
            ctx.lineWidth = Math.max(1.8, 2.0 * invZ);
            ctx.lineCap = 'round';
            for (let b = 0; b < nt.branchAnglesRad.length; b++) {
              const bAng = nt.branchAnglesRad[b];
              ctx.beginPath();
              ctx.moveTo(Math.cos(bAng) * (ntr * 1.1), Math.sin(bAng) * (ntr * 1.1));
              ctx.lineTo(Math.cos(bAng) * (ntr * 2.0), Math.sin(bAng) * (ntr * 2.0));
              ctx.stroke();
            }
          }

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
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.stroke();
          }
          ctx.restore();
        }

        // 8. Collectibles (Smash Gates, Billboards & Super Jumps)
        if ((s.layers.smashGates || s.layers.billboards || s.layers.superJumps) && cam.zoom >= 0.08) {
          const halfW = width * 0.5;
          const sr = Math.max(3.2, 4.2 * invZ);
          ctx.strokeStyle = isDark ? '#111827' : '#FFFFFF';
          ctx.lineWidth = 1.1 * invZ;

          if (s.layers.smashGates && cam.zoom >= 0.11) {
            ctx.fillStyle = isDark ? '#FBBF24' : '#F59E0B';
            ctx.beginPath();
            for (let i = 0; i < SMASH_GATE_COORDS.length; i += 3) {
              const sx = SMASH_GATE_COORDS[i];
              const sz = SMASH_GATE_COORDS[i + 2];
              if (sx < viewMinX || sx > viewMaxX || sz < viewMinZ || sz > viewMaxZ) continue;
              const dx = (sx - cam.x) * cam.zoom;
              const dz = (sz - cam.z) * cam.zoom;
              hitCache.collectibles.push({
                x: sx,
                y: SMASH_GATE_COORDS[i + 1],
                z: sz,
                sx: halfW + dx * cosR - dz * sinR,
                sy: centerYOffset + dx * sinR + dz * cosR,
                label: `Smash Gate #${i / 3 + 1}`,
              });
              ctx.moveTo(sx, sz - sr);
              ctx.lineTo(sx + sr, sz);
              ctx.lineTo(sx, sz + sr);
              ctx.lineTo(sx - sr, sz);
              ctx.closePath();
            }
            ctx.fill();
            ctx.stroke();
          }

          if (s.layers.billboards && cam.zoom >= 0.11) {
            const br = sr * 0.9;
            ctx.fillStyle = isDark ? '#F87171' : '#DC2626';
            ctx.beginPath();
            for (let i = 0; i < BILLBOARD_COORDS.length; i += 3) {
              const bx = BILLBOARD_COORDS[i];
              const bz = BILLBOARD_COORDS[i + 2];
              if (bx < viewMinX || bx > viewMaxX || bz < viewMinZ || bz > viewMaxZ) continue;
              const dx = (bx - cam.x) * cam.zoom;
              const dz = (bz - cam.z) * cam.zoom;
              hitCache.collectibles.push({
                x: bx,
                y: BILLBOARD_COORDS[i + 1],
                z: bz,
                sx: halfW + dx * cosR - dz * sinR,
                sy: centerYOffset + dx * sinR + dz * cosR,
                label: `Burnout Billboard #${i / 3 + 1}`,
              });
              ctx.rect(bx - br, bz - br, br * 2, br * 2);
            }
            ctx.fill();
            ctx.stroke();
          }

          if (s.layers.superJumps) {
            const jr = Math.max(4.4, 5.4 * invZ);
            ctx.fillStyle = isDark ? '#22D3EE' : '#0891B2';
            ctx.lineWidth = 1.35 * invZ;
            ctx.beginPath();
            for (let i = 0; i < SUPER_JUMP_COORDS.length; i += 3) {
              const jx = SUPER_JUMP_COORDS[i];
              const jz = SUPER_JUMP_COORDS[i + 2];
              if (jx < viewMinX || jx > viewMaxX || jz < viewMinZ || jz > viewMaxZ) continue;
              const dx = (jx - cam.x) * cam.zoom;
              const dz = (jz - cam.z) * cam.zoom;
              const idx = i / 3;
              hitCache.collectibles.push({
                x: jx,
                y: SUPER_JUMP_COORDS[i + 1],
                z: jz,
                sx: halfW + dx * cosR - dz * sinR,
                sy: centerYOffset + dx * sinR + dz * cosR,
                label: `Super Jump #${idx + 1} · ${SUPER_JUMP_NAMES[idx]}`,
              });
              ctx.moveTo(jx - sinR * jr * 1.15, jz - cosR * jr * 1.15);
              ctx.lineTo(jx + cosR * jr + sinR * jr * 0.78, jz - sinR * jr + cosR * jr * 0.78);
              ctx.lineTo(jx - cosR * jr + sinR * jr * 0.78, jz + sinR * jr + cosR * jr * 0.78);
              ctx.closePath();
            }
            ctx.fill();
            ctx.stroke();
          }
        }

        // 9. Highway Shields, Streets & Districts (Collision-Culled)
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        for (const sh of HIGHWAY_SHIELDS) {
          if (sh.x < viewMinX || sh.x > viewMaxX || sh.z < viewMinZ || sh.z > viewMaxZ) continue;
          const scr = worldToScreen2D(sh.x, sh.z);
          if (!placedLabels.tryPlace(scr.sx - 20, scr.sy - 10, scr.sx + 20, scr.sy + 10)) continue;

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
            if (anchor.x < viewMinX || anchor.x > viewMaxX || anchor.z < viewMinZ || anchor.z > viewMaxZ) {
              continue;
            }
            const { sx, sy } = worldToScreen2D(anchor.x, anchor.z);
            const halfW = anchor.name.length * 3.4 + 10;
            if (!placedLabels.tryPlace(sx - halfW, sy - 9, sx + halfW, sy + 9)) continue;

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

        if (cam.zoom < 0.38) {
          const distAlpha = cam.zoom <= 0.24 ? 1 : Math.max(0, (0.38 - cam.zoom) / 0.14);
          const dFontSize = 12 * invZ;
          ctx.save();
          ctx.globalAlpha = distAlpha;
          ctx.font = `700 ${dFontSize}px "Plus Jakarta Sans", sans-serif`;
          for (const d of DISTRICTS) {
            if (d.labelX < viewMinX || d.labelX > viewMaxX || d.labelZ < viewMinZ || d.labelZ > viewMaxZ) {
              continue;
            }
            const scr = worldToScreen2D(d.labelX, d.labelZ);
            const halfW = d.name.length * 3.8 + 8;
            if (!placedLabels.tryPlace(scr.sx - halfW, scr.sy - 9, scr.sx + halfW, scr.sy + 9)) continue;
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
          ctx.restore();
        }
        ctx.restore();

        // 10. POIs
        if (s.layers.pois) {
          const isFarOverview = cam.zoom < 0.14;
          const baseR = (isFarOverview ? 6.0 : 8.0) * invZ;
          for (const poi of PARADISE_POIS) {
            if (!s.layers.poiCategories[poi.type]) continue;
            if (poi.x < viewMinX || poi.x > viewMaxX || poi.z < viewMinZ || poi.z > viewMaxZ) continue;
            const meta = POI_CATEGORY_META[poi.type];
            const color = isDark ? meta.colorDark : meta.colorLight;
            const scr = worldToScreen2D(poi.x, poi.z);
            hitCache.pois.push({ poi, sx: scr.sx, sy: scr.sy });

            ctx.save();
            ctx.translate(poi.x, poi.z);
            ctx.rotate(-cam.rotationRad);

            ctx.beginPath();
            if (poi.type === 'car_park') {
              const w = baseR * 1.48;
              ctx.roundRect(-w / 2, -w / 2, w, w, baseR * 0.25);
            } else if (poi.type === 'junkyard') {
              for (let k = 0; k < 6; k++) {
                const px = HEX_COS[k] * baseR;
                const py = HEX_SIN[k] * baseR;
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
              poi.type === 'landmark' && poi.isRaceFinish ? '⚑' : POI_GLYPH[poi.type];
            ctx.fillStyle = isDark ? '#16181C' : '#FFFFFF';
            ctx.font = `700 ${baseR * 1.0}px "Plus Jakarta Sans", sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(glyph, 0, 0.5 * invZ);

            const wantsLabel =
              (poi.type === 'landmark' && (poi.isRaceFinish || cam.zoom >= 0.16)) ||
              (poi.type !== 'landmark' && cam.zoom >= 0.34);

            if (wantsLabel) {
              const halfW = poi.name.length * 3.2 + 8;
              const labelY = scr.sy + baseR * cam.zoom + 10;
              if (placedLabels.tryPlace(scr.sx - halfW, labelY - 8, scr.sx + halfW, labelY + 8)) {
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

        // 11. Selected Inspection Pin & Crow-Flies Bearing Line
        const sameAsDest =
          s.selectedPin &&
          s.activeRoute &&
          Math.hypot(
            s.selectedPin.x - s.activeRoute.destination.x,
            s.selectedPin.z - s.activeRoute.destination.z
          ) < 4;

        if (s.selectedPin && !sameAsDest) {
          const pinDistM = Math.hypot(s.selectedPin.x - sc.x, s.selectedPin.z - sc.z);
          if (pinDistM > 28) {
            ctx.save();
            ctx.beginPath();
            ctx.setLineDash([7 * invZ, 6 * invZ]);
            ctx.moveTo(sc.x, sc.z);
            ctx.lineTo(s.selectedPin.x, s.selectedPin.z);
            ctx.lineWidth = 1.6 * invZ;
            ctx.strokeStyle = isDark ? 'rgba(248, 113, 113, 0.58)' : 'rgba(220, 38, 38, 0.48)';
            ctx.stroke();
            ctx.setLineDash([]);

            if (pinDistM * cam.zoom >= 70) {
              const midX = (sc.x + s.selectedPin.x) * 0.5;
              const midZ = (sc.z + s.selectedPin.z) * 0.5;
              const dLabel = formatMapDistance(pinDistM, s.unit);
              ctx.translate(midX, midZ);
              ctx.rotate(-cam.rotationRad);
              ctx.font = `600 ${9.5 * invZ}px "JetBrains Mono", monospace`;
              const tw = (dLabel.length * 6.2 + 12) * invZ;
              const th = 16 * invZ;
              ctx.beginPath();
              ctx.roundRect(-tw * 0.5, -th * 0.5, tw, th, 4 * invZ);
              ctx.fillStyle = isDark ? 'rgba(22, 24, 28, 0.9)' : 'rgba(255, 255, 255, 0.92)';
              ctx.fill();
              ctx.lineWidth = 1 * invZ;
              ctx.strokeStyle = isDark ? 'rgba(248, 113, 113, 0.5)' : 'rgba(220, 38, 38, 0.4)';
              ctx.stroke();
              ctx.fillStyle = isDark ? '#FCA5A5' : '#B91C1C';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(dLabel, 0, 0.5 * invZ);
            }
            ctx.restore();
          }

          ctx.save();
          ctx.translate(s.selectedPin.x, s.selectedPin.z);
          ctx.rotate(-cam.rotationRad);
          const pr = 11 * invZ;
          ctx.beginPath();
          ctx.arc(0, 0, pr * 0.95, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(234, 67, 53, 0.16)';
          ctx.fill();
          ctx.lineWidth = 1.4 * invZ;
          ctx.strokeStyle = 'rgba(234, 67, 53, 0.65)';
          ctx.stroke();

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

        // Step Preview Highlight Ring (from Turn-by-Turn list click)
        if (s.stepPreviewPin) {
          ctx.save();
          ctx.translate(s.stepPreviewPin.x, s.stepPreviewPin.z);
          const sr = 16 * invZ;
          ctx.beginPath();
          ctx.arc(0, 0, sr, 0, Math.PI * 2);
          ctx.fillStyle = isDark ? 'rgba(251, 191, 36, 0.22)' : 'rgba(245, 158, 11, 0.2)';
          ctx.fill();
          ctx.lineWidth = 2.2 * invZ;
          ctx.strokeStyle = '#F59E0B';
          ctx.stroke();
          ctx.restore();
        }

        // 11b. Destination Pin
        if (s.activeRoute) {
          const dest = s.activeRoute.destination;
          ctx.save();
          ctx.translate(dest.x, dest.z);
          ctx.rotate(-cam.rotationRad);
          const pr = 13 * invZ;
          ctx.beginPath();
          ctx.arc(0, 0, pr * 0.52, 0, Math.PI * 2);
          ctx.fillStyle = isDark ? 'rgba(52, 211, 153, 0.24)' : 'rgba(16, 185, 129, 0.24)';
          ctx.fill();
          ctx.lineWidth = 1.6 * invZ;
          ctx.strokeStyle = isDark ? '#34D399' : '#059669';
          ctx.stroke();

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

        // 11c. Remote Players & Rivals (2D)
        if (s.frame.players && s.frame.players.length > 0) {
          for (let pi = 0; pi < s.frame.players.length; pi++) {
            const rp = s.frame.players[pi];
            const scr = worldToScreen2D(rp.x, rp.z);
            if (scr.sx < -40 || scr.sx > width + 40 || scr.sy < -40 || scr.sy > height + 40) {
              continue;
            }
            hitCache.players.push({ player: rp, sx: scr.sx, sy: scr.sy });
            const paint = resolvePaintInfo(rp.paintColour, rp.paintPalette);
            const rColor = rp.crashing ? '#EF4444' : paint.hex;
            const pr = 9.5 * invZ;

            ctx.save();
            ctx.translate(rp.x, rp.z);

            if (rp.crashing) {
              ctx.beginPath();
              ctx.arc(0, 0, pr * 1.65, 0, Math.PI * 2);
              ctx.strokeStyle = 'rgba(239, 68, 68, 0.72)';
              ctx.lineWidth = 2.0 * invZ;
              ctx.stroke();
            }

            ctx.save();
            ctx.rotate((rp.headingDeg * Math.PI) / 180);
            ctx.beginPath();
            ctx.moveTo(0, -pr * 1.1);
            ctx.lineTo(pr * 0.76, pr * 0.8);
            ctx.lineTo(0, pr * 0.36);
            ctx.lineTo(-pr * 0.76, pr * 0.8);
            ctx.closePath();
            ctx.lineJoin = 'round';
            ctx.lineWidth = 2.0 * invZ;
            ctx.strokeStyle = isDark ? '#16181C' : '#FFFFFF';
            ctx.stroke();
            ctx.fillStyle = rColor;
            ctx.fill();
            ctx.restore();

            const tag =
              rp.name ||
              lookupVehicleById(rp.vehicleId)?.name ||
              `Rival ${rp.slot + 1}`;
            const halfW = Math.min(72, tag.length * 3.1 + 8);
            const labelY = scr.sy + pr * cam.zoom + 11;
            if (placedLabels.tryPlace(scr.sx - halfW, labelY - 7, scr.sx + halfW, labelY + 7)) {
              ctx.rotate(-cam.rotationRad);
              ctx.font = `600 ${10 * invZ}px "Plus Jakarta Sans", sans-serif`;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.lineWidth = 3 * invZ;
              ctx.strokeStyle = isDark ? 'rgba(22,24,28,0.95)' : 'rgba(255,255,255,0.95)';
              ctx.strokeText(tag, 0, pr + 11 * invZ);
              ctx.fillStyle = rp.crashing ? '#F87171' : isDark ? '#F3F4F6' : '#181A1F';
              ctx.fillText(tag, 0, pr + 11 * invZ);
            }

            ctx.restore();
          }
        }

        // 12. Real-Time GPS Marker
        const primaryFill = isDark ? '#8AB4F8' : '#1A73E8';
        const foldFill = isDark ? '#5A8FE8' : '#1557B0';
        const haloFill = isDark ? 'rgba(22, 24, 28, 0.94)' : 'rgba(255, 255, 255, 0.96)';
        const haloStroke = isDark ? 'rgba(138, 180, 248, 0.42)' : 'rgba(26, 115, 232, 0.26)';
        const chevronBorder = isDark ? '#16181C' : '#FFFFFF';
        const cr = 12 * invZ;

        ctx.save();
        ctx.translate(sc.x, sc.z);

        if (s.frame.inGame && !prefersReducedMotion) {
          const pulsePhase = (performance.now() % 1800) / 1800;
          const pulseR = cr * (1.45 + pulsePhase * 1.15);
          ctx.beginPath();
          ctx.arc(0, 0, pulseR, 0, Math.PI * 2);
          ctx.strokeStyle = isDark
            ? `rgba(138, 180, 248, ${(1 - pulsePhase) * 0.42})`
            : `rgba(26, 115, 232, ${(1 - pulsePhase) * 0.34})`;
          ctx.lineWidth = 1.6 * invZ;
          ctx.stroke();
        }

        const carShadowSprite = getRadialShadowSprite(
          isDark ? 'rgba(0, 0, 0, 0.42)' : 'rgba(15, 23, 42, 0.16)'
        );
        if (carShadowSprite) {
          const haloR = cr * 1.48;
          ctx.drawImage(
            carShadowSprite,
            -haloR * 1.45,
            -haloR * 1.45 + 2 * invZ,
            haloR * 2.9,
            haloR * 2.9
          );
        }
        ctx.beginPath();
        ctx.arc(0, 0, cr * 1.48, 0, Math.PI * 2);
        ctx.fillStyle = haloFill;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(0, 0, cr * 1.48, 0, Math.PI * 2);
        ctx.lineWidth = 1.4 * invZ;
        ctx.strokeStyle = haloStroke;
        ctx.stroke();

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

        ctx.beginPath();
        ctx.moveTo(0, -cr * 1.02);
        ctx.lineTo(cr * 0.78, cr * 0.78);
        ctx.lineTo(0, cr * 0.36);
        ctx.closePath();
        ctx.fillStyle = foldFill;
        ctx.fill();

        ctx.restore();
        ctx.restore();
      } else {
        // =========================================================================
        // 3D PERSPECTIVE VIEW (WebGL Hardware Z-Buffer + 2D Fallback Safety)
        // =========================================================================
        const horizonY =
          camProj.sinT > 0.08
            ? camProj.cyScreen - camProj.focalPx * (camProj.cosT / camProj.sinT)
            : -height;

        // Compute world bounding box from projected screen corners on camY plane
        const cornerPts = [
          unprojectGround(camProj, 0, Math.max(0, horizonY + 18)),
          unprojectGround(camProj, width, Math.max(0, horizonY + 18)),
          unprojectGround(camProj, 0, height),
          unprojectGround(camProj, width, height),
          unprojectGround(camProj, width * 0.5, height * 0.5),
        ];
        let vMinX = Infinity;
        let vMaxX = -Infinity;
        let vMinZ = Infinity;
        let vMaxZ = -Infinity;
        for (let i = 0; i < cornerPts.length; i++) {
          if (cornerPts[i].x < vMinX) vMinX = cornerPts[i].x;
          if (cornerPts[i].x > vMaxX) vMaxX = cornerPts[i].x;
          if (cornerPts[i].z < vMinZ) vMinZ = cornerPts[i].z;
          if (cornerPts[i].z > vMaxZ) vMaxZ = cornerPts[i].z;
        }
        const padM = cam.zoom < 0.16 ? 1200 : 480;
        vMinX = Math.max(-4750, vMinX - padM);
        vMaxX = Math.min(3900, vMaxX + padM);
        vMinZ = Math.max(-4750, vMinZ - padM);
        vMaxZ = Math.min(2250, vMaxZ + padM);

        if (!useWebGL3D) {
          // Software Canvas 2D Perspective Fallback (if WebGL is unavailable or lost)
          const skyStop = Math.max(0, Math.min(0.65, (horizonY + height * 0.08) / height));
          const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
          if (isDark) {
            bgGrad.addColorStop(0, '#091526');
            if (skyStop > 0.02) bgGrad.addColorStop(skyStop, '#17304F');
            bgGrad.addColorStop(1, '#0F2138');
          } else {
            bgGrad.addColorStop(0, '#CFE4FA');
            if (skyStop > 0.02) bgGrad.addColorStop(skyStop, '#B8D8FA');
            bgGrad.addColorStop(1, '#9CC7F7');
          }
          ctx.fillStyle = bgGrad;
          ctx.fillRect(0, 0, width, height);

        // 2. Mainland Polygon + 3D WORLDCOL Terrain Hillshade Relief
        const mainlandScr = clipAndProjectPolygon(camProj, MAINLAND_POINTS_3D);
        if (mainlandScr) {
          tracePoly(ctx, mainlandScr);
          ctx.fillStyle = isDark ? '#1E232B' : '#F4F5F6';
          ctx.fill();
          ctx.lineWidth = Math.max(2.5, Math.min(10, 4.5 * cam.zoom));
          ctx.strokeStyle = isDark ? '#1A3556' : '#7AB0EE';
          ctx.stroke();

          ctx.save();
          tracePoly(ctx, mainlandScr);
          ctx.clip();

          // Render sculpted 3D terrain relief grid from WORLDCOL.BIN TERRAIN_GRID_Y
          const { minX: tMinX, minZ: tMinZ, step: tStep, cols: tCols, rows: tRows } = TERRAIN_GRID_META;
          const cStart = Math.max(0, Math.floor((vMinX - tMinX) / tStep) - 1);
          const cEnd = Math.min(tCols - 2, Math.ceil((vMaxX - tMinX) / tStep));
          const rStart = Math.max(0, Math.floor((vMinZ - tMinZ) / tStep) - 1);
          const rEnd = Math.min(tRows - 2, Math.ceil((vMaxZ - tMinZ) / tStep));
          const spanCells = Math.max(1, cEnd - cStart) * Math.max(1, rEnd - rStart);
          const stride = spanCells > 1400 ? 2 : 1;

          for (let r = rStart; r <= rEnd - (stride - 1); r += stride) {
            const z0 = tMinZ + r * tStep;
            const z1 = z0 + tStep * stride;
            const r1 = Math.min(tRows - 1, r + stride);
            for (let c = cStart; c <= cEnd - (stride - 1); c += stride) {
              const c1 = Math.min(tCols - 1, c + stride);
              const y00 = TERRAIN_GRID_Y[r * tCols + c];
              const y10 = TERRAIN_GRID_Y[r * tCols + c1];
              const y01 = TERRAIN_GRID_Y[r1 * tCols + c];
              const y11 = TERRAIN_GRID_Y[r1 * tCols + c1];
              const avgY = (y00 + y10 + y01 + y11) * 0.25;
              const dxSlope = ((y10 - y00) + (y11 - y01)) * 0.5;
              const dzSlope = ((y01 - y00) + (y11 - y10)) * 0.5;
              if (avgY < 2.5 && Math.abs(dxSlope) < 1.8 && Math.abs(dzSlope) < 1.8) continue;

              const x0 = tMinX + c * tStep;
              const x1 = x0 + tStep * stride;
              const qScr = clipAndProjectQuad(
                camProj,
                x0, y00, z0,
                x1, y10, z0,
                x1, y11, z1,
                x0, y01, z1
              );
              if (!qScr) continue;

              // NW sunlight vector [-0.65, -0.55] on slope normal -> natural mountain relief shading
              const shadeRaw = (-dxSlope * 0.65 - dzSlope * 0.55) / (tStep * stride * 0.42);
              const shade = Math.max(-1, Math.min(1, shadeRaw));
              const altFrac = Math.max(0, Math.min(1, avgY / 440));

              if (isDark) {
                const base = 31 + altFrac * 24 + shade * 14;
                const rC = Math.round(Math.max(20, Math.min(90, base)));
                const gC = Math.round(Math.max(24, Math.min(100, base + 5)));
                const bC = Math.round(Math.max(32, Math.min(118, base + 14)));
                ctx.fillStyle = `rgb(${rC},${gC},${bC})`;
              } else {
                const lum = 238 - altFrac * 28 + shade * 16;
                const rC = Math.round(Math.max(175, Math.min(252, lum - 3)));
                const gC = Math.round(Math.max(180, Math.min(254, lum)));
                const bC = Math.round(Math.max(188, Math.min(255, lum + 5)));
                ctx.fillStyle = `rgb(${rC},${gC},${bC})`;
              }
              tracePoly(ctx, qScr);
              ctx.fill();
            }
          }

          // Green Parks draped over 3D terrain
          ctx.fillStyle = isDark ? '#1D362E' : '#BEE6C4';
          for (let gi = 0; gi < GREEN_ZONES_3D.length; gi++) {
            const pScr = clipAndProjectPolygon(camProj, GREEN_ZONES_3D[gi]);
            if (!pScr) continue;
            tracePoly(ctx, pScr);
            ctx.fill();
          }

          // Stepped 3D Quarry pit polygons
          for (let qi = 0; qi < QUARRY_3D.length; qi++) {
            const pScr = clipAndProjectPolygon(camProj, QUARRY_3D[qi]);
            if (!pScr) continue;
            ctx.fillStyle =
              qi === 0
                ? isDark
                  ? '#2C2720'
                  : '#EAE3D5'
                : isDark
                  ? '#221D18'
                  : '#DDD3BE';
            tracePoly(ctx, pScr);
            ctx.fill();
          }

          ctx.restore();
        }

        // 3. Elevated Lakes, River Channels & Islands
        ctx.fillStyle = isDark ? '#0F2138' : '#9CC7F7';
        ctx.strokeStyle = isDark ? '#1A3556' : '#7AB0EE';
        ctx.lineWidth = Math.max(1.2, 3.2 * cam.zoom);
        for (let wi = 0; wi < WATER_BODIES_3D.length; wi++) {
          const pScr = clipAndProjectPolygon(camProj, WATER_BODIES_3D[wi].pts3D);
          if (!pScr) continue;
          tracePoly(ctx, pScr);
          ctx.fill();
          ctx.stroke();
        }

        ctx.fillStyle = isDark ? '#1D362E' : '#BEE6C4';
        for (let ii = 0; ii < WATER_ISLANDS_3D.length; ii++) {
          const pScr = clipAndProjectPolygon(camProj, WATER_ISLANDS_3D[ii].pts3D);
          if (!pScr) continue;
          tracePoly(ctx, pScr);
          ctx.fill();
          ctx.stroke();
        }

        // 4. Railway Corridors draped onto 3D terrain
        if (cam.zoom >= 0.14) {
          ctx.save();
          ctx.lineCap = 'butt';
          ctx.strokeStyle = isDark ? '#3B4252' : '#B4BAC4';
          ctx.lineWidth = Math.max(1.4, 4.8 * cam.zoom);
          for (let li = 0; li < RAIL_LINES.length; li++) {
            const line = RAIL_LINES[li];
            for (let k = 0; k < line.length - 1; k++) {
              const [ax, az] = line[k];
              const [bx, bz] = line[k + 1];
              if (
                Math.max(ax, bx) < vMinX ||
                Math.min(ax, bx) > vMaxX ||
                Math.max(az, bz) < vMinZ ||
                Math.min(az, bz) > vMaxZ
              ) {
                continue;
              }
              const seg = clipAndProjectSeg(
                camProj,
                ax,
                sampleTerrainY(ax, az) + 0.1,
                az,
                bx,
                sampleTerrainY(bx, bz) + 0.1,
                bz
              );
              if (!seg) continue;
              ctx.beginPath();
              ctx.moveTo(seg.sx1, seg.sy1);
              ctx.lineTo(seg.sx2, seg.sy2);
              ctx.stroke();
            }
          }
          ctx.restore();
        }

        // 5. Gather Visible Road Quads from Spatial Index
        const qMinGX = Math.floor(vMinX / QUAD_CELL_SIZE) - 1;
        const qMaxGX = Math.floor(vMaxX / QUAD_CELL_SIZE) + 1;
        const qMinGZ = Math.floor(vMinZ / QUAD_CELL_SIZE) - 1;
        const qMaxGZ = Math.floor(vMaxZ / QUAD_CELL_SIZE) + 1;

        interface ProjectedQuad {
          idx: number;
          depth: number;
          avgY: number;
          groundY: number;
          clsIdx: number;
          cls: RoadClass;
          layer: number;
          seam: number;
          isBridge: boolean;
          poly: Array<{ sx: number; sy: number }>;
        }
        const tunnelQuads: ProjectedQuad[] = [];
        const layerBuckets: ProjectedQuad[][] = [[], [], [], []];

        for (let gx = qMinGX; gx <= qMaxGX; gx++) {
          for (let gz = qMinGZ; gz <= qMaxGZ; gz++) {
            const cellList = QUAD_GRID.get(packCanvasGridKey(gx, gz));
            if (!cellList) continue;
            for (let k = 0; k < cellList.length; k++) {
              const idx = cellList[k];
              const cx = QUAD_CX[idx];
              const cz = QUAD_CZ[idx];
              if (cx < vMinX || cx > vMaxX || cz < vMinZ || cz > vMaxZ) continue;

              const clsIdx = QUAD_CLS_IDX[idx];
              const cls = CLS_LIST[clsIdx] ?? 'street';
              if (cls === 'shortcut' && (!s.layers.shortcuts || cam.zoom < 0.13)) continue;
              if (cls === 'street' && cam.zoom < 0.08) continue;

              const o = idx * ROAD_SECTION_STRIDE;
              const cOff = idx * 5;
              const hasCorners = cOff + 3 < ROAD_CORNER_Y.length;
              const avgY = QUAD_AVG_Y[idx];
              const y0 = hasCorners ? ROAD_CORNER_Y[cOff] : avgY;
              const y1 = hasCorners ? ROAD_CORNER_Y[cOff + 1] : avgY;
              const y2 = hasCorners ? ROAD_CORNER_Y[cOff + 2] : avgY;
              const y3 = hasCorners ? ROAD_CORNER_Y[cOff + 3] : avgY;

              const poly = clipAndProjectQuad(
                camProj,
                ROAD_SECTION_DATA[o], y0, ROAD_SECTION_DATA[o + 1],
                ROAD_SECTION_DATA[o + 2], y1, ROAD_SECTION_DATA[o + 3],
                ROAD_SECTION_DATA[o + 4], y2, ROAD_SECTION_DATA[o + 5],
                ROAD_SECTION_DATA[o + 6], y3, ROAD_SECTION_DATA[o + 7]
              );
              if (!poly) continue;

              const centerP = toCamSpace(camProj, cx, avgY, cz);
              const qItem: ProjectedQuad = {
                idx,
                depth: centerP.depth,
                avgY,
                groundY: QUAD_GROUND_Y[idx],
                clsIdx,
                cls,
                layer: QUAD_LAYER[idx],
                seam: QUAD_SEAM[idx],
                isBridge: QUAD_IS_BRIDGE[idx] === 1,
                poly,
              };

              if (QUAD_TUNNEL[idx] === 1) {
                tunnelQuads.push(qItem);
              } else {
                layerBuckets[qItem.layer].push(qItem);
              }
            }
          }
        }

        const helperStrokeRoute3D = (
          arr: RouteRenderPt[],
          predicate: (a: RouteRenderPt, b: RouteRenderPt) => boolean,
          casingW: number,
          casingColor: string,
          fillW: number,
          fillColor: string,
          liftY: number,
          dashed?: number[]
        ) => {
          if (arr.length < 2) return;
          ctx.save();
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          if (dashed) ctx.setLineDash(dashed);

          const drawPass = (wBase: number, color: string) => {
            ctx.strokeStyle = color;
            for (let i = 0; i < arr.length - 1; i++) {
              const a = arr[i];
              const b = arr[i + 1];
              if (!predicate(a, b)) continue;
              const seg = clipAndProjectSeg(camProj, a.x, a.y + liftY, a.z, b.x, b.y + liftY, b.z);
              if (!seg) continue;
              const midP = projectPoint3D(camProj, (a.x + b.x) * 0.5, (a.y + b.y) * 0.5 + liftY, (a.z + b.z) * 0.5);
              const scaleRatio = midP ? Math.max(0.45, Math.min(1.6, midP.scale / cam.zoom)) : 1;
              ctx.lineWidth = Math.max(1.5, wBase * scaleRatio);
              ctx.beginPath();
              ctx.moveTo(seg.sx1, seg.sy1);
              ctx.lineTo(seg.sx2, seg.sy2);
              ctx.stroke();
            }
          };

          if (casingW > 0) drawPass(casingW, casingColor);
          drawPass(fillW, fillColor);
          ctx.setLineDash([]);
          ctx.restore();
        };

        // 5a. Underground Tunnels + Tunnel Route
        if (tunnelQuads.length > 0) {
          ctx.save();
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          for (let i = 0; i < tunnelQuads.length; i++) {
            const q = tunnelQuads[i];
            tracePoly(ctx, q.poly);
            ctx.fillStyle = isDark ? '#1B212A' : '#E2E6EB';
            ctx.fill();
            ctx.setLineDash([7, 6]);
            ctx.lineWidth = Math.max(1.2, 2.2 * cam.zoom);
            ctx.strokeStyle = isDark ? '#495464' : '#9AA0A6';
            for (let e = 0; e < 4; e++) {
              if ((q.seam & (1 << e)) === 0 && q.poly.length === 4) {
                const ne = (e + 1) & 3;
                ctx.beginPath();
                ctx.moveTo(q.poly[e].sx, q.poly[e].sy);
                ctx.lineTo(q.poly[ne].sx, q.poly[ne].sy);
                ctx.stroke();
              }
            }
            ctx.setLineDash([]);
          }
          ctx.restore();
        }

        if (traveledPts.length >= 2) {
          helperStrokeRoute3D(
            traveledPts,
            (a, b) => a.isTunnel || b.isTunnel,
            5.8,
            isDark ? 'rgba(71, 85, 105, 0.55)' : 'rgba(100, 116, 139, 0.42)',
            3.4,
            isDark ? 'rgba(148, 163, 184, 0.65)' : 'rgba(148, 163, 184, 0.78)',
            0.25
          );
        }
        if (remainingPts.length >= 2) {
          helperStrokeRoute3D(
            remainingPts,
            (a, b) => a.isTunnel || b.isTunnel,
            7.4,
            isDark ? '#0B3A75' : '#1557B0',
            4.5,
            isDark ? '#669DF6' : '#1A73E8',
            0.25
          );
        }

        // 5b. Ground-Projected Bridge Drop Shadows (clearly separates elevated viaducts from terrain)
        ctx.save();
        ctx.fillStyle = isDark ? 'rgba(0, 0, 0, 0.28)' : 'rgba(15, 23, 42, 0.14)';
        for (let L = 1; L < 4; L++) {
          const bList = layerBuckets[L];
          for (let i = 0; i < bList.length; i++) {
            const q = bList[i];
            if (!q.isBridge) continue;
            const o = q.idx * ROAD_SECTION_STRIDE;
            const gy = q.groundY + 0.15;
            const shPoly = clipAndProjectQuad(
              camProj,
              ROAD_SECTION_DATA[o], gy, ROAD_SECTION_DATA[o + 1],
              ROAD_SECTION_DATA[o + 2], gy, ROAD_SECTION_DATA[o + 3],
              ROAD_SECTION_DATA[o + 4], gy, ROAD_SECTION_DATA[o + 5],
              ROAD_SECTION_DATA[o + 6], gy, ROAD_SECTION_DATA[o + 7]
            );
            if (!shPoly) continue;
            tracePoly(ctx, shPoly);
            ctx.fill();
          }
        }
        ctx.restore();

        // 5c. 2.5D Extruded Urban Building Massing (subtle translucent architectural blocks)
        if (s.layers.buildings && cam.zoom >= 0.17 && tiltT > 0.08) {
          const uMinGX = Math.floor(vMinX / URBAN_CELL_SIZE) - 1;
          const uMaxGX = Math.floor(vMaxX / URBAN_CELL_SIZE) + 1;
          const uMinGZ = Math.floor(vMinZ / URBAN_CELL_SIZE) - 1;
          const uMaxGZ = Math.floor(vMaxZ / URBAN_CELL_SIZE) + 1;
          const visibleBldgs: Array<{ b: UrbanBuilding3D; depth: number }> = [];

          for (let gx = uMinGX; gx <= uMaxGX; gx++) {
            for (let gz = uMinGZ; gz <= uMaxGZ; gz++) {
              const list = URBAN_GRID.get(packCanvasGridKey(gx, gz));
              if (!list) continue;
              for (let k = 0; k < list.length; k++) {
                const b = list[k];
                if (b.cx < vMinX || b.cx > vMaxX || b.cz < vMinZ || b.cz > vMaxZ) continue;
                const cp = toCamSpace(camProj, b.cx, b.yBase + b.height * 0.4, b.cz);
                if (cp.depth < MIN_DEPTH_M + 10) continue;
                visibleBldgs.push({ b, depth: cp.depth });
              }
            }
          }

          visibleBldgs.sort((a, b) => b.depth - a.depth);
          const maxBldgs = Math.min(visibleBldgs.length, 280);
          const camDirX = camProj.sinR;
          const camDirZ = camProj.cosR;
          const wallNS = isDark ? 'rgba(34, 41, 54, 0.72)' : 'rgba(209, 216, 226, 0.74)';
          const wallEW = isDark ? 'rgba(42, 50, 65, 0.72)' : 'rgba(221, 227, 235, 0.74)';
          const roofFill = isDark ? 'rgba(49, 58, 75, 0.76)' : 'rgba(236, 240, 245, 0.78)';
          const roofEdge = isDark ? 'rgba(75, 86, 108, 0.48)' : 'rgba(182, 191, 204, 0.65)';

          ctx.save();
          ctx.lineJoin = 'round';
          ctx.lineWidth = Math.max(0.75, Math.min(1.4, cam.zoom * 2.2));
          for (let bi = 0; bi < maxBldgs; bi++) {
            const b = visibleBldgs[bi].b;
            const yb = b.yBase;
            const yt = yb + b.height * 0.72 * tiltT;
            const xA = b.bx;
            const xB = b.bx + b.bw;
            const zA = b.bz;
            const zB = b.bz + b.bh;

            const b0 = projectPoint3D(camProj, xA, yb, zA);
            const b1 = projectPoint3D(camProj, xB, yb, zA);
            const b2 = projectPoint3D(camProj, xB, yb, zB);
            const b3 = projectPoint3D(camProj, xA, yb, zB);
            const t0 = projectPoint3D(camProj, xA, yt, zA);
            const t1 = projectPoint3D(camProj, xB, yt, zA);
            const t2 = projectPoint3D(camProj, xB, yt, zB);
            const t3 = projectPoint3D(camProj, xA, yt, zB);
            if (!b0 || !b1 || !b2 || !b3 || !t0 || !t1 || !t2 || !t3) continue;

            // Only draw visible camera-facing walls
            if (-camDirZ > -0.04) {
              ctx.fillStyle = wallNS;
              tracePoly(ctx, [b0, b1, t1, t0]);
              ctx.fill();
            }
            if (camDirX > -0.04) {
              ctx.fillStyle = wallEW;
              tracePoly(ctx, [b1, b2, t2, t1]);
              ctx.fill();
            }
            if (camDirZ > -0.04) {
              ctx.fillStyle = wallNS;
              tracePoly(ctx, [b2, b3, t3, t2]);
              ctx.fill();
            }
            if (-camDirX > -0.04) {
              ctx.fillStyle = wallEW;
              tracePoly(ctx, [b3, b0, t0, t3]);
              ctx.fill();
            }

            ctx.fillStyle = roofFill;
            ctx.strokeStyle = roofEdge;
            tracePoly(ctx, [t0, t1, t2, t3]);
            ctx.fill();
            ctx.stroke();
          }
          ctx.restore();
        }

        // 5d. Layer-by-Layer 3D Road Decks + Side Thickness + Bridge Piers + Interleaved Active Route
        const pierFill = isDark ? '#323A48' : '#A9B2C0';
        const deckEdgeDark = isDark ? '#1A2029' : '#95A0B0';
        const baseCurbPx = Math.max(1.2, Math.min(3.6, 2.2 * cam.zoom));

        for (let L = 0; L < 4; L++) {
          const list = layerBuckets[L];
          // Sort back-to-front by camera depth, ties broken by elevation & road class priority
          list.sort(
            (a, b) =>
              b.depth - a.depth ||
              a.avgY - b.avgY ||
              CLS_ORDER_RANK[a.cls] - CLS_ORDER_RANK[b.cls]
          );

          ctx.save();
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';

          for (let i = 0; i < list.length; i++) {
            const q = list[i];
            const o = q.idx * ROAD_SECTION_STRIDE;
            const cOff = q.idx * 5;
            const hasCorners = cOff + 3 < ROAD_CORNER_Y.length;
            const colors = palette[q.cls];

            // Register elevated bridges (layers 1..3) for accurate 2.5D bridge tap-picking
            if (q.layer > 0 || q.isBridge) {
              hitCache.elevatedQuads.push({ idx: q.idx, avgY: q.avgY, poly: q.poly });
            }

            // Bridge piers & deck slab fascia edge on elevated overpasses
            if (q.isBridge) {
              if (cam.zoom >= 0.22 && q.idx % 3 === 0) {
                const topP = projectPoint3D(camProj, QUAD_CX[q.idx], q.avgY - 1.2, QUAD_CZ[q.idx]);
                const botP = projectPoint3D(camProj, QUAD_CX[q.idx], q.groundY, QUAD_CZ[q.idx]);
                if (topP && botP && botP.sy > topP.sy + 2) {
                  ctx.strokeStyle = pierFill;
                  ctx.lineWidth = Math.max(1.8, Math.min(6, 3.8 * topP.scale));
                  ctx.beginPath();
                  ctx.moveTo(topP.sx, topP.sy);
                  ctx.lineTo(botP.sx, botP.sy);
                  ctx.stroke();
                }
              }

              // Vertical deck slab edge along exterior non-portal sides
              if (cam.zoom >= 0.16 && q.poly.length === 4) {
                const deckThick = 2.3 * tiltT;
                const vy = hasCorners
                  ? [
                      ROAD_CORNER_Y[cOff],
                      ROAD_CORNER_Y[cOff + 1],
                      ROAD_CORNER_Y[cOff + 2],
                      ROAD_CORNER_Y[cOff + 3],
                    ]
                  : [q.avgY, q.avgY, q.avgY, q.avgY];
                for (let e = 0; e < 4; e++) {
                  if ((q.seam & (1 << e)) !== 0) continue;
                  const ne = (e + 1) & 3;
                  const ax = ROAD_SECTION_DATA[o + e * 2];
                  const az = ROAD_SECTION_DATA[o + e * 2 + 1];
                  const bx = ROAD_SECTION_DATA[o + ne * 2];
                  const bz = ROAD_SECTION_DATA[o + ne * 2 + 1];
                  const tA = q.poly[e];
                  const tB = q.poly[ne];
                  const bA = projectPoint3D(camProj, ax, vy[e] - deckThick, az);
                  const bB = projectPoint3D(camProj, bx, vy[ne] - deckThick, bz);
                  if (!bA || !bB) continue;
                  ctx.fillStyle = deckEdgeDark;
                  tracePoly(ctx, [tA, tB, bB, bA]);
                  ctx.fill();
                }
              }
            }

            // Road asphalt top surface
            tracePoly(ctx, q.poly);
            ctx.fillStyle = colors.fill;
            ctx.fill();
            // Micro hair-stroke avoids subpixel hairline gaps between adjacent road quads
            ctx.strokeStyle = colors.fill;
            ctx.lineWidth = 0.65;
            ctx.stroke();

            // Exterior curbs only along non-portal seams
            if (q.poly.length === 4) {
              ctx.strokeStyle = colors.curb;
              ctx.lineWidth = q.cls === 'highway' ? baseCurbPx * 1.35 : baseCurbPx;
              for (let e = 0; e < 4; e++) {
                if ((q.seam & (1 << e)) !== 0) continue;
                const ne = (e + 1) & 3;
                ctx.beginPath();
                ctx.moveTo(q.poly[e].sx, q.poly[e].sy);
                ctx.lineTo(q.poly[ne].sx, q.poly[ne].sy);
                ctx.stroke();
              }
            }
          }
          ctx.restore();

          // Interleaved Layer-L Route Ribbon (physically occluded by Layer > L overpasses!)
          if (traveledPts.length >= 2) {
            helperStrokeRoute3D(
              traveledPts,
              (a, b) => !(a.isTunnel || b.isTunnel) && Math.max(a.layer, b.layer) === L,
              5.6,
              isDark ? 'rgba(71, 85, 105, 0.55)' : 'rgba(100, 116, 139, 0.42)',
              3.2,
              isDark ? 'rgba(148, 163, 184, 0.65)' : 'rgba(148, 163, 184, 0.78)',
              0.38
            );
          }
          if (remainingPts.length >= 2) {
            helperStrokeRoute3D(
              remainingPts,
              (a, b) => !(a.isTunnel || b.isTunnel) && Math.max(a.layer, b.layer) === L,
              7.2,
              isDark ? '#0B3A75' : '#1557B0',
              4.4,
              isDark ? '#669DF6' : '#1A73E8',
              0.38
            );
          }
        }

        // 6. Traffic Directional Flow Arrows draped at terrain height in 2.5D
        if (s.layers.trafficLanes && cam.zoom >= 0.22) {
          ctx.save();
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          const showStdArrows = cam.zoom >= 0.28;

          const drawTrafficArrows3D = (wantWide: boolean, strokeColor: string) => {
            ctx.strokeStyle = strokeColor;
            for (let i = 0; i < TRAFFIC_ARROW_ANCHORS.length; i += 6) {
              const isWide = TRAFFIC_ARROW_ANCHORS[i + 4] === 1;
              if (isWide !== wantWide) continue;
              const ax = TRAFFIC_ARROW_ANCHORS[i];
              const az = TRAFFIC_ARROW_ANCHORS[i + 1];
              if (ax < vMinX || ax > vMaxX || az < vMinZ || az > vMaxZ) continue;
              const cosA = TRAFFIC_ARROW_ANCHORS[i + 2];
              const sinA = TRAFFIC_ARROW_ANCHORS[i + 3];
              const wy = TRAFFIC_ARROW_ANCHORS[i + 5];
              const cProj = projectPoint3D(camProj, ax, wy, az);
              if (!cProj) continue;
              const aLenWorld = wantWide ? 7.5 : 5.5;
              const aHalfWorld = aLenWorld * 0.58;
              const tip = projectPoint3D(camProj, ax + cosA * aLenWorld * 0.55, wy, az + sinA * aLenWorld * 0.55);
              const wLeft = projectPoint3D(
                camProj,
                ax - cosA * aLenWorld * 0.45 - sinA * aHalfWorld,
                wy,
                az - sinA * aLenWorld * 0.45 + cosA * aHalfWorld
              );
              const wRight = projectPoint3D(
                camProj,
                ax - cosA * aLenWorld * 0.45 + sinA * aHalfWorld,
                wy,
                az - sinA * aLenWorld * 0.45 - cosA * aHalfWorld
              );
              if (!tip || !wLeft || !wRight) continue;
              ctx.lineWidth = Math.max(0.85, Math.min(2.2, cProj.scale * 2.1));
              ctx.beginPath();
              ctx.moveTo(wLeft.sx, wLeft.sy);
              ctx.lineTo(tip.sx, tip.sy);
              ctx.lineTo(wRight.sx, wRight.sy);
              ctx.stroke();
            }
          };

          drawTrafficArrows3D(
            true,
            isDark ? 'rgba(253, 224, 71, 0.58)' : 'rgba(146, 64, 14, 0.52)'
          );
          if (showStdArrows) {
            drawTrafficArrows3D(
              false,
              isDark ? 'rgba(203, 213, 225, 0.4)' : 'rgba(71, 85, 105, 0.42)'
            );
          }
          ctx.restore();
        }

        // Covered under-pass ghost trace only needed in software Canvas fallback (Three.js draws route ribbon cleanly)
        if (s.activeRoute && remainingPts.length >= 2) {
          helperStrokeRoute3D(
            remainingPts,
            (a, b) => Math.max(a.layer, b.layer) < 2 || a.isTunnel || b.isTunnel,
            0,
            'transparent',
            2.4,
            isDark ? 'rgba(102, 157, 246, 0.42)' : 'rgba(26, 115, 232, 0.34)',
            0.42,
            [7, 6]
          );
        }
        } // end (!useWebGL3D) software fallback geometry block

        // 7. 3D Route Directional Chevrons & Turn Beacon (rendered sharply on HUD canvas over WebGL 3D & Fallback)
        if (s.activeRoute && remainingPts.length >= 2) {
          ctx.save();
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          const stepEvery = Math.max(24, 52 * invZ);
          let accum = stepEvery * 0.5;
          ctx.strokeStyle = isDark ? '#E8F0FE' : '#FFFFFF';
          for (let i = 0; i < remainingPts.length - 1; i++) {
            const a = remainingPts[i];
            const b = remainingPts[i + 1];
            const dx = b.x - a.x;
            const dz = b.z - a.z;
            const segLen = Math.hypot(dx, dz);
            if (segLen < 1) continue;
            const ux = dx / segLen;
            const uz = dz / segLen;
            let pos = accum;
            while (pos <= segLen) {
              const t = pos / segLen;
              const wx = a.x + dx * t;
              const wy = a.y + (b.y - a.y) * t + 0.65;
              const wz = a.z + dz * t;
              if (wx >= vMinX && wx <= vMaxX && wz >= vMinZ && wz <= vMaxZ) {
                const cPt = projectPoint3D(camProj, wx, wy, wz);
                if (cPt) {
                  const szM = Math.max(3.6, 4.4 / Math.max(0.15, cPt.scale));
                  const pTip = projectPoint3D(camProj, wx + ux * szM * 0.6, wy, wz + uz * szM * 0.6);
                  const pL = projectPoint3D(
                    camProj,
                    wx - ux * szM * 0.55 - uz * szM * 0.75,
                    wy,
                    wz - uz * szM * 0.55 + ux * szM * 0.75
                  );
                  const pR = projectPoint3D(
                    camProj,
                    wx - ux * szM * 0.55 + uz * szM * 0.75,
                    wy,
                    wz - uz * szM * 0.55 - ux * szM * 0.75
                  );
                  if (pTip && pL && pR) {
                    ctx.lineWidth = Math.max(1.3, Math.min(2.6, 2.8 * (cPt.scale / cam.zoom)));
                    ctx.beginPath();
                    ctx.moveTo(pL.sx, pL.sy);
                    ctx.lineTo(pTip.sx, pTip.sy);
                    ctx.lineTo(pR.sx, pR.sy);
                    ctx.stroke();
                  }
                }
              }
              pos += stepEvery;
            }
            accum = pos - segLen;
          }
          ctx.restore();
        }

        if (s.nextTurnStep) {
          const nt = s.nextTurnStep;
          const ntY = (nt.y ?? Math.max(0, sampleTerrainY(nt.x, nt.z))) + 0.8;
          const ntP = projectPoint3D(camProj, nt.x, ntY, nt.z);
          if (ntP) {
            // Draw 3D diverging unchosen branch rays onto intersection deck
            if (nt.branchAnglesRad && nt.branchAnglesRad.length > 0 && cam.zoom >= 0.2) {
              ctx.save();
              ctx.strokeStyle = isDark ? 'rgba(226, 232, 240, 0.56)' : 'rgba(51, 65, 85, 0.52)';
              ctx.lineWidth = 2.4;
              ctx.lineCap = 'round';
              const rInM = Math.max(8, 9 / Math.max(0.18, ntP.scale));
              const rOutM = rInM * 2.1;
              for (let b = 0; b < nt.branchAnglesRad.length; b++) {
                const ang = nt.branchAnglesRad[b];
                const bSeg = clipAndProjectSeg(
                  camProj,
                  nt.x + Math.cos(ang) * rInM, ntY, nt.z + Math.sin(ang) * rInM,
                  nt.x + Math.cos(ang) * rOutM, ntY, nt.z + Math.sin(ang) * rOutM
                );
                if (!bSeg) continue;
                ctx.beginPath();
                ctx.moveTo(bSeg.sx1, bSeg.sy1);
                ctx.lineTo(bSeg.sx2, bSeg.sy2);
                ctx.stroke();
              }
              ctx.restore();
            }

            const ntr = 9.5;
            ctx.save();
            ctx.beginPath();
            ctx.arc(ntP.sx, ntP.sy, ntr, 0, Math.PI * 2);
            ctx.fillStyle = '#F59E0B';
            ctx.fill();
            ctx.lineWidth = 2.2;
            ctx.strokeStyle = '#FFFFFF';
            ctx.stroke();

            if (nt.outgoingAngleRad !== undefined) {
              const outTip = projectPoint3D(
                camProj,
                nt.x + Math.cos(nt.outgoingAngleRad) * 14,
                ntY,
                nt.z + Math.sin(nt.outgoingAngleRad) * 14
              );
              const rotScreen = outTip
                ? Math.atan2(outTip.sy - ntP.sy, outTip.sx - ntP.sx)
                : nt.outgoingAngleRad + cam.rotationRad;
              ctx.translate(ntP.sx, ntP.sy);
              ctx.rotate(rotScreen);
              const ar = ntr * 0.52;
              ctx.beginPath();
              ctx.moveTo(-ar * 0.75, 0);
              ctx.lineTo(ar * 0.7, 0);
              ctx.moveTo(ar * 0.15, -ar * 0.55);
              ctx.lineTo(ar * 0.78, 0);
              ctx.lineTo(ar * 0.15, ar * 0.55);
              ctx.strokeStyle = '#FFFFFF';
              ctx.lineWidth = 2.1;
              ctx.lineCap = 'round';
              ctx.lineJoin = 'round';
              ctx.stroke();
            }
            ctx.restore();
          }
        }

        // 8. 3D Collectibles (Smash Gates, Billboards & Super Jumps projected at exact world Y)
        if ((s.layers.smashGates || s.layers.billboards || s.layers.superJumps) && cam.zoom >= 0.08) {
          ctx.save();
          ctx.strokeStyle = isDark ? '#111827' : '#FFFFFF';
          ctx.lineWidth = 1.2;
          const sr = 4.5;

          if (s.layers.smashGates && cam.zoom >= 0.11) {
            ctx.fillStyle = isDark ? '#FBBF24' : '#F59E0B';
            ctx.beginPath();
            for (let i = 0; i < SMASH_GATE_COORDS.length; i += 3) {
              const sxW = SMASH_GATE_COORDS[i];
              const syW = SMASH_GATE_COORDS[i + 1] + 1.2;
              const szW = SMASH_GATE_COORDS[i + 2];
              if (sxW < vMinX || sxW > vMaxX || szW < vMinZ || szW > vMaxZ) continue;
              const pt = projectPoint3D(camProj, sxW, syW, szW);
              if (!pt) continue;
              hitCache.collectibles.push({
                x: sxW,
                y: SMASH_GATE_COORDS[i + 1],
                z: szW,
                sx: pt.sx,
                sy: pt.sy,
                label: `Smash Gate #${i / 3 + 1}`,
              });
              ctx.moveTo(pt.sx, pt.sy - sr);
              ctx.lineTo(pt.sx + sr, pt.sy);
              ctx.lineTo(pt.sx, pt.sy + sr);
              ctx.lineTo(pt.sx - sr, pt.sy);
              ctx.closePath();
            }
            ctx.fill();
            ctx.stroke();
          }

          if (s.layers.billboards && cam.zoom >= 0.11) {
            const br = sr * 0.9;
            ctx.fillStyle = isDark ? '#F87171' : '#DC2626';
            ctx.beginPath();
            for (let i = 0; i < BILLBOARD_COORDS.length; i += 3) {
              const bxW = BILLBOARD_COORDS[i];
              const byW = BILLBOARD_COORDS[i + 1] + 2.5;
              const bzW = BILLBOARD_COORDS[i + 2];
              if (bxW < vMinX || bxW > vMaxX || bzW < vMinZ || bzW > vMaxZ) continue;
              const pt = projectPoint3D(camProj, bxW, byW, bzW);
              if (!pt) continue;
              hitCache.collectibles.push({
                x: bxW,
                y: BILLBOARD_COORDS[i + 1],
                z: bzW,
                sx: pt.sx,
                sy: pt.sy,
                label: `Burnout Billboard #${i / 3 + 1}`,
              });
              ctx.rect(pt.sx - br, pt.sy - br, br * 2, br * 2);
            }
            ctx.fill();
            ctx.stroke();
          }

          if (s.layers.superJumps) {
            const jr = 5.8;
            ctx.fillStyle = isDark ? '#22D3EE' : '#0891B2';
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            for (let i = 0; i < SUPER_JUMP_COORDS.length; i += 3) {
              const jxW = SUPER_JUMP_COORDS[i];
              const jyW = SUPER_JUMP_COORDS[i + 1] + 2.2;
              const jzW = SUPER_JUMP_COORDS[i + 2];
              if (jxW < vMinX || jxW > vMaxX || jzW < vMinZ || jzW > vMaxZ) continue;
              const pt = projectPoint3D(camProj, jxW, jyW, jzW);
              if (!pt) continue;
              const idx = i / 3;
              hitCache.collectibles.push({
                x: jxW,
                y: SUPER_JUMP_COORDS[i + 1],
                z: jzW,
                sx: pt.sx,
                sy: pt.sy,
                label: `Super Jump #${idx + 1} · ${SUPER_JUMP_NAMES[idx]}`,
              });
              ctx.moveTo(pt.sx, pt.sy - jr * 1.15);
              ctx.lineTo(pt.sx + jr, pt.sy + jr * 0.78);
              ctx.lineTo(pt.sx - jr, pt.sy + jr * 0.78);
              ctx.closePath();
            }
            ctx.fill();
            ctx.stroke();
          }
          ctx.restore();
        }

        // 9. Highway Shields, Overlap-Culled Street Names & District Labels (Projected 3D)
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        for (const sh of HIGHWAY_SHIELDS) {
          if (sh.x < vMinX || sh.x > vMaxX || sh.z < vMinZ || sh.z > vMaxZ) continue;
          const pt = projectPoint3D(camProj, sh.x, sh.y, sh.z);
          if (!pt || pt.sy < 12 || pt.sy > height - 12) continue;
          if (!placedLabels.tryPlace(pt.sx - 20, pt.sy - 10, pt.sx + 20, pt.sy + 10)) continue;

          const sw = 36;
          const shH = 17;
          ctx.beginPath();
          ctx.roundRect(pt.sx - sw / 2, pt.sy - shH / 2, sw, shH, 3);
          ctx.fillStyle = isDark ? '#28303D' : '#FFFFFF';
          ctx.fill();
          ctx.lineWidth = 1.4;
          ctx.strokeStyle = isDark ? '#D99B43' : '#E37400';
          ctx.stroke();
          ctx.font = '700 9.5px "Plus Jakarta Sans", sans-serif';
          ctx.fillStyle = isDark ? '#FCD34D' : '#B06000';
          ctx.fillText(sh.label, pt.sx, pt.sy + 0.5);
        }

        if (s.layers.streetLabels && cam.zoom >= 0.19) {
          ctx.font = '500 11px "Plus Jakarta Sans", sans-serif';
          for (const anchor of ROAD_LABEL_ANCHORS_3D) {
            if (!anchor.art && cam.zoom < 0.27) continue;
            if (anchor.x < vMinX || anchor.x > vMaxX || anchor.z < vMinZ || anchor.z > vMaxZ) continue;
            const pt = projectPoint3D(camProj, anchor.x, anchor.y, anchor.z);
            if (!pt || pt.sy < 12 || pt.sy > height - 12) continue;
            const halfW = anchor.name.length * 3.4 + 10;
            if (!placedLabels.tryPlace(pt.sx - halfW, pt.sy - 9, pt.sx + halfW, pt.sy + 9)) continue;

            ctx.lineWidth = 3;
            ctx.strokeStyle = isDark ? 'rgba(30,35,43,0.94)' : 'rgba(244,245,246,0.95)';
            ctx.strokeText(anchor.name, pt.sx, pt.sy);
            ctx.fillStyle = isDark ? '#D5DAE0' : '#3C4043';
            ctx.fillText(anchor.name, pt.sx, pt.sy);
          }
        }

        if (cam.zoom < 0.38) {
          const distAlpha = cam.zoom <= 0.24 ? 1 : Math.max(0, (0.38 - cam.zoom) / 0.14);
          ctx.save();
          ctx.globalAlpha = distAlpha;
          ctx.font = '700 12px "Plus Jakarta Sans", sans-serif';
          for (const d of DISTRICTS) {
            if (d.labelX < vMinX || d.labelX > vMaxX || d.labelZ < vMinZ || d.labelZ > vMaxZ) continue;
            const pt = projectPoint3D(
              camProj,
              d.labelX,
              Math.max(5, sampleTerrainY(d.labelX, d.labelZ) + 12),
              d.labelZ
            );
            if (!pt) continue;
            const halfW = d.name.length * 3.8 + 8;
            if (!placedLabels.tryPlace(pt.sx - halfW, pt.sy - 9, pt.sx + halfW, pt.sy + 9)) continue;

            ctx.lineWidth = 3;
            ctx.strokeStyle = isDark ? 'rgba(30,35,43,0.92)' : 'rgba(244,245,246,0.95)';
            ctx.strokeText(d.name.toUpperCase(), pt.sx, pt.sy);
            ctx.fillStyle = isDark ? '#9AA0A6' : '#5F6368';
            ctx.fillText(d.name.toUpperCase(), pt.sx, pt.sy);
          }
          ctx.restore();
        }
        ctx.restore();

        // 10. 3D Elevated POIs with vertical anchor stems
        if (s.layers.pois) {
          const isFarOverview = cam.zoom < 0.14;
          const baseR = isFarOverview ? 6.5 : 8.5;
          const sortedPois = SORTED_3D_POIS_BUF;
          sortedPois.length = 0;

          for (const poi of PARADISE_POIS) {
            if (!s.layers.poiCategories[poi.type]) continue;
            if (poi.x < vMinX || poi.x > vMaxX || poi.z < vMinZ || poi.z > vMaxZ) continue;
            const py = poi.y ?? sampleTerrainY(poi.x, poi.z);
            const basePt = projectPoint3D(camProj, poi.x, py, poi.z);
            const headPt = projectPoint3D(camProj, poi.x, py + 7.5, poi.z);
            if (!basePt || !headPt) continue;
            sortedPois.push({ poi, basePt, headPt });
          }

          sortedPois.sort((a, b) => b.basePt.depth - a.basePt.depth);

          for (let pi = 0; pi < sortedPois.length; pi++) {
            const { poi, basePt, headPt } = sortedPois[pi];
            const meta = POI_CATEGORY_META[poi.type];
            const color = isDark ? meta.colorDark : meta.colorLight;
            const iconY = Math.min(headPt.sy, basePt.sy - 6);
            hitCache.pois.push({ poi, sx: headPt.sx, sy: iconY });

            // Crisp anchor stem & base shadow dot onto road deck / terrain
            ctx.save();
            ctx.beginPath();
            ctx.arc(basePt.sx, basePt.sy, 2.2, 0, Math.PI * 2);
            ctx.fillStyle = isDark ? 'rgba(0,0,0,0.45)' : 'rgba(15,23,42,0.28)';
            ctx.fill();

            ctx.beginPath();
            ctx.moveTo(basePt.sx, basePt.sy);
            ctx.lineTo(headPt.sx, iconY);
            ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.42)' : 'rgba(15,23,42,0.36)';
            ctx.lineWidth = 1.4;
            ctx.stroke();

            ctx.beginPath();
            if (poi.type === 'car_park') {
              const w = baseR * 1.48;
              ctx.roundRect(headPt.sx - w / 2, iconY - w / 2, w, w, baseR * 0.25);
            } else if (poi.type === 'junkyard') {
              for (let k = 0; k < 6; k++) {
                const px = headPt.sx + HEX_COS[k] * baseR;
                const py = iconY + HEX_SIN[k] * baseR;
                if (k === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
              }
              ctx.closePath();
            } else {
              ctx.arc(headPt.sx, iconY, baseR, 0, Math.PI * 2);
            }
            ctx.fillStyle = color;
            ctx.fill();
            ctx.lineWidth = 1.6;
            ctx.strokeStyle = isDark ? '#16181C' : '#FFFFFF';
            ctx.stroke();

            const glyph =
              poi.type === 'landmark' && poi.isRaceFinish ? '⚑' : POI_GLYPH[poi.type];
            ctx.fillStyle = isDark ? '#16181C' : '#FFFFFF';
            ctx.font = `700 ${baseR}px "Plus Jakarta Sans", sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(glyph, headPt.sx, iconY + 0.5);

            const wantsLabel =
              (poi.type === 'landmark' && (poi.isRaceFinish || cam.zoom >= 0.16)) ||
              (poi.type !== 'landmark' && cam.zoom >= 0.34);

            if (wantsLabel) {
              const halfW = poi.name.length * 3.2 + 8;
              const labelY = iconY - baseR - 9;
              if (placedLabels.tryPlace(headPt.sx - halfW, labelY - 8, headPt.sx + halfW, labelY + 8)) {
                ctx.font = '600 10.5px "Plus Jakarta Sans", sans-serif';
                ctx.lineWidth = 3;
                ctx.strokeStyle = isDark ? 'rgba(30,35,43,0.95)' : 'rgba(244,245,246,0.95)';
                ctx.strokeText(poi.name, headPt.sx, labelY);
                ctx.fillStyle = isDark ? '#ECEFF4' : '#181A1F';
                ctx.fillText(poi.name, headPt.sx, labelY);
              }
            }

            ctx.restore();
          }
        }

        // 11. Selected Inspection Pin, Crow-Flies Bearing Line & Step Preview in 3D
        const sameAsDest =
          s.selectedPin &&
          s.activeRoute &&
          Math.hypot(
            s.selectedPin.x - s.activeRoute.destination.x,
            s.selectedPin.z - s.activeRoute.destination.z
          ) < 4;

        if (s.selectedPin && !sameAsDest) {
          const pinY = s.selectedPin.y ?? Math.max(0, sampleTerrainY(s.selectedPin.x, s.selectedPin.z));
          const pinDistM = Math.hypot(s.selectedPin.x - sc.x, s.selectedPin.z - sc.z);
          if (pinDistM > 28) {
            const bSeg = clipAndProjectSeg(
              camProj,
              sc.x,
              sc.y + 0.7,
              sc.z,
              s.selectedPin.x,
              pinY + 0.7,
              s.selectedPin.z
            );
            if (bSeg) {
              ctx.save();
              ctx.setLineDash([7, 6]);
              ctx.lineWidth = 1.8;
              ctx.strokeStyle = isDark ? 'rgba(248, 113, 113, 0.58)' : 'rgba(220, 38, 38, 0.5)';
              ctx.beginPath();
              ctx.moveTo(bSeg.sx1, bSeg.sy1);
              ctx.lineTo(bSeg.sx2, bSeg.sy2);
              ctx.stroke();
              ctx.setLineDash([]);

              if (Math.hypot(bSeg.sx2 - bSeg.sx1, bSeg.sy2 - bSeg.sy1) >= 70) {
                const mx = (bSeg.sx1 + bSeg.sx2) * 0.5;
                const my = (bSeg.sy1 + bSeg.sy2) * 0.5;
                const dLabel = formatMapDistance(pinDistM, s.unit);
                ctx.font = '600 9.5px "JetBrains Mono", monospace';
                const tw = dLabel.length * 6.2 + 12;
                const th = 16;
                ctx.beginPath();
                ctx.roundRect(mx - tw * 0.5, my - th * 0.5, tw, th, 4);
                ctx.fillStyle = isDark ? 'rgba(22, 24, 28, 0.9)' : 'rgba(255, 255, 255, 0.92)';
                ctx.fill();
                ctx.lineWidth = 1;
                ctx.strokeStyle = isDark ? 'rgba(248, 113, 113, 0.5)' : 'rgba(220, 38, 38, 0.42)';
                ctx.stroke();
                ctx.fillStyle = isDark ? '#FCA5A5' : '#B91C1C';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText(dLabel, mx, my + 0.5);
              }
              ctx.restore();
            }
          }

          const groundY = Math.max(0, sampleTerrainY(s.selectedPin.x, s.selectedPin.z));
          const pPt = projectPoint3D(camProj, s.selectedPin.x, pinY, s.selectedPin.z);
          if (pPt) {
            if (pinY - groundY > 3.5) {
              const gPt = projectPoint3D(camProj, s.selectedPin.x, groundY, s.selectedPin.z);
              if (gPt) {
                ctx.save();
                ctx.setLineDash([3, 3]);
                ctx.strokeStyle = 'rgba(234, 67, 53, 0.6)';
                ctx.lineWidth = 1.4;
                ctx.beginPath();
                ctx.moveTo(pPt.sx, pPt.sy);
                ctx.lineTo(gPt.sx, gPt.sy);
                ctx.stroke();
                ctx.restore();
              }
            }

            ctx.save();
            ctx.translate(pPt.sx, pPt.sy);
            const pr = 12;
            ctx.beginPath();
            ctx.ellipse(0, 0, pr * 0.72, pr * 0.36, 0, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(234, 67, 53, 0.18)';
            ctx.fill();
            ctx.lineWidth = 1.4;
            ctx.strokeStyle = 'rgba(234, 67, 53, 0.65)';
            ctx.stroke();

            ctx.beginPath();
            ctx.arc(0, -pr * 1.25, pr * 0.72, Math.PI * 0.85, Math.PI * 2.15);
            ctx.lineTo(0, 0);
            ctx.closePath();
            ctx.fillStyle = '#EA4335';
            ctx.fill();
            ctx.lineWidth = 2;
            ctx.strokeStyle = '#FFFFFF';
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(0, -pr * 1.25, pr * 0.28, 0, Math.PI * 2);
            ctx.fillStyle = '#FFFFFF';
            ctx.fill();
            ctx.restore();
          }
        }

        if (s.stepPreviewPin) {
          const spY = s.stepPreviewPin.y ?? Math.max(0, sampleTerrainY(s.stepPreviewPin.x, s.stepPreviewPin.z));
          const spPt = projectPoint3D(camProj, s.stepPreviewPin.x, spY + 0.8, s.stepPreviewPin.z);
          if (spPt) {
            ctx.save();
            ctx.beginPath();
            ctx.ellipse(spPt.sx, spPt.sy, 17, 10, 0, 0, Math.PI * 2);
            ctx.fillStyle = isDark ? 'rgba(251, 191, 36, 0.24)' : 'rgba(245, 158, 11, 0.2)';
            ctx.fill();
            ctx.lineWidth = 2.2;
            ctx.strokeStyle = '#F59E0B';
            ctx.stroke();
            ctx.restore();
          }
        }

        if (s.activeRoute) {
          const dest = s.activeRoute.destination;
          const destY = dest.y ?? Math.max(0, sampleTerrainY(dest.x, dest.z));
          const dPt = projectPoint3D(camProj, dest.x, destY, dest.z);
          if (dPt) {
            ctx.save();
            ctx.translate(dPt.sx, dPt.sy);
            const pr = 13.5;

            ctx.beginPath();
            ctx.ellipse(0, 0, pr * 0.72, pr * 0.36, 0, 0, Math.PI * 2);
            ctx.fillStyle = isDark ? 'rgba(52, 211, 153, 0.28)' : 'rgba(16, 185, 129, 0.26)';
            ctx.fill();
            ctx.lineWidth = 1.6;
            ctx.strokeStyle = isDark ? '#34D399' : '#059669';
            ctx.stroke();

            ctx.beginPath();
            ctx.arc(0, -pr * 1.3, pr * 0.76, Math.PI * 0.85, Math.PI * 2.15);
            ctx.lineTo(0, 0);
            ctx.closePath();
            ctx.fillStyle = isDark ? '#10B981' : '#059669';
            ctx.fill();
            ctx.lineWidth = 2.1;
            ctx.strokeStyle = '#FFFFFF';
            ctx.stroke();

            ctx.beginPath();
            ctx.arc(0, -pr * 1.3, pr * 0.28, 0, Math.PI * 2);
            ctx.fillStyle = '#FFFFFF';
            ctx.fill();
            ctx.restore();
          }
        }

        // 11c. Remote Players & Rivals (3D Perspective)
        if (s.frame.players && s.frame.players.length > 0) {
          const pitchSquashY = Math.max(0.58, Math.cos(camProj.pitchRad * 0.65));
          for (let pi = 0; pi < s.frame.players.length; pi++) {
            const rp = s.frame.players[pi];
            const rpPt = projectPoint3D(camProj, rp.x, rp.y + 0.55, rp.z);
            if (!rpPt) continue;
            hitCache.players.push({ player: rp, sx: rpPt.sx, sy: rpPt.sy });

            const rHeadRad = (rp.headingDeg * Math.PI) / 180;
            const rFwd = projectPoint3D(
              camProj,
              rp.x + Math.sin(rHeadRad) * 16,
              rp.y + 0.55,
              rp.z - Math.cos(rHeadRad) * 16
            );
            const rScreenHeading = rFwd
              ? Math.atan2(rFwd.sy - rpPt.sy, rFwd.sx - rpPt.sx) + Math.PI * 0.5
              : rHeadRad + cam.rotationRad;

            const paint = resolvePaintInfo(rp.paintColour, rp.paintPalette);
            const rColor = rp.crashing ? '#EF4444' : paint.hex;
            const pr = 10;

            ctx.save();
            ctx.translate(rpPt.sx, rpPt.sy);

            if (rp.crashing) {
              ctx.beginPath();
              ctx.ellipse(0, 0, pr * 1.65, pr * 1.65 * pitchSquashY, 0, 0, Math.PI * 2);
              ctx.strokeStyle = 'rgba(239, 68, 68, 0.78)';
              ctx.lineWidth = 2;
              ctx.stroke();
            }

            ctx.save();
            ctx.scale(1, Math.max(0.72, pitchSquashY));
            ctx.rotate(rScreenHeading);
            ctx.beginPath();
            ctx.moveTo(0, -pr * 1.1);
            ctx.lineTo(pr * 0.78, pr * 0.8);
            ctx.lineTo(0, pr * 0.36);
            ctx.lineTo(-pr * 0.78, pr * 0.8);
            ctx.closePath();
            ctx.lineJoin = 'round';
            ctx.lineWidth = 2.0;
            ctx.strokeStyle = isDark ? '#16181C' : '#FFFFFF';
            ctx.stroke();
            ctx.fillStyle = rColor;
            ctx.fill();
            ctx.restore();

            const tag =
              rp.name ||
              lookupVehicleById(rp.vehicleId)?.name ||
              `Rival ${rp.slot + 1}`;
            const halfW = Math.min(72, tag.length * 3.1 + 8);
            const labelY = rpPt.sy - 17;
            if (placedLabels.tryPlace(rpPt.sx - halfW, labelY - 7, rpPt.sx + halfW, labelY + 7)) {
              ctx.font = '600 10px "Plus Jakarta Sans", sans-serif';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.lineWidth = 3;
              ctx.strokeStyle = isDark ? 'rgba(22,24,28,0.95)' : 'rgba(255,255,255,0.95)';
              ctx.strokeText(tag, 0, -17);
              ctx.fillStyle = rp.crashing ? '#F87171' : isDark ? '#F3F4F6' : '#181A1F';
              ctx.fillText(tag, 0, -17);
            }

            ctx.restore();
          }
        }

        // 12. 3D Perspective Car Puck & Foreshortened Chevron
        const carPt = projectPoint3D(camProj, sc.x, sc.y + 0.55, sc.z);
        if (carPt) {
          const headRad = (sc.headingDeg * Math.PI) / 180;
          const fx = Math.sin(headRad);
          const fz = -Math.cos(headRad);
          const fwdPt = projectPoint3D(camProj, sc.x + fx * 18, sc.y + 0.55, sc.z + fz * 18);
          const screenHeading = fwdPt
            ? Math.atan2(fwdPt.sy - carPt.sy, fwdPt.sx - carPt.sx) + Math.PI * 0.5
            : headRad + cam.rotationRad;

          const primaryFill = isDark ? '#8AB4F8' : '#1A73E8';
          const foldFill = isDark ? '#5A8FE8' : '#1557B0';
          const haloFill = isDark ? 'rgba(22, 24, 28, 0.94)' : 'rgba(255, 255, 255, 0.96)';
          const haloStroke = isDark ? 'rgba(138, 180, 248, 0.42)' : 'rgba(26, 115, 232, 0.26)';
          const chevronBorder = isDark ? '#16181C' : '#FFFFFF';
          const cr = 12.5;
          const pitchSquashY = Math.max(0.58, Math.cos(camProj.pitchRad * 0.65));

          ctx.save();
          ctx.translate(carPt.sx, carPt.sy);

          if (s.frame.inGame && !prefersReducedMotion) {
            const pulsePhase = (performance.now() % 1800) / 1800;
            const pulseR = cr * (1.45 + pulsePhase * 1.15);
            ctx.beginPath();
            ctx.ellipse(0, 0, pulseR, pulseR * pitchSquashY, 0, 0, Math.PI * 2);
            ctx.strokeStyle = isDark
              ? `rgba(138, 180, 248, ${(1 - pulsePhase) * 0.42})`
              : `rgba(26, 115, 232, ${(1 - pulsePhase) * 0.34})`;
            ctx.lineWidth = 1.6;
            ctx.stroke();
          }

          ctx.save();
          ctx.scale(1, pitchSquashY);
          const carShadow3D = getRadialShadowSprite(
            isDark ? 'rgba(0, 0, 0, 0.44)' : 'rgba(15, 23, 42, 0.18)'
          );
          if (carShadow3D) {
            const haloR = cr * 1.48;
            ctx.drawImage(
              carShadow3D,
              -haloR * 1.45,
              -haloR * 1.45 + 3,
              haloR * 2.9,
              haloR * 2.9
            );
          }
          ctx.beginPath();
          ctx.arc(0, 0, cr * 1.48, 0, Math.PI * 2);
          ctx.fillStyle = haloFill;
          ctx.fill();
          ctx.restore();

          ctx.save();
          ctx.scale(1, pitchSquashY);
          ctx.beginPath();
          ctx.arc(0, 0, cr * 1.48, 0, Math.PI * 2);
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = haloStroke;
          ctx.stroke();
          ctx.restore();

          // Slightly foreshortened directional chevron
          ctx.save();
          ctx.scale(1, Math.max(0.72, pitchSquashY));
          ctx.rotate(screenHeading);
          ctx.beginPath();
          ctx.moveTo(0, -cr * 1.06);
          ctx.lineTo(cr * 0.8, cr * 0.78);
          ctx.lineTo(0, cr * 0.36);
          ctx.lineTo(-cr * 0.8, cr * 0.78);
          ctx.closePath();
          ctx.lineJoin = 'round';
          ctx.lineWidth = 2.0;
          ctx.strokeStyle = chevronBorder;
          ctx.stroke();
          ctx.fillStyle = primaryFill;
          ctx.fill();

          ctx.beginPath();
          ctx.moveTo(0, -cr * 1.06);
          ctx.lineTo(cr * 0.8, cr * 0.78);
          ctx.lineTo(0, cr * 0.36);
          ctx.closePath();
          ctx.fillStyle = foldFill;
          ctx.fill();
          ctx.restore();

          ctx.restore();
        }
      }

      // 12b. Off-Screen Directional Edge Beacons (Car GPS when panned away & Destination)
      const projectWorldEdgeScreen = (wx: number, wy: number, wz: number) => {
        if (!is25DActive) {
          const centerYOffset =
            s.followCar && s.headingUp
              ? s.activeRoute
                ? height * 0.64
                : height * 0.59
              : height * 0.5;
          const cosR = Math.cos(cam.rotationRad);
          const sinR = Math.sin(cam.rotationRad);
          const dx = (wx - cam.x) * cam.zoom;
          const dz = (wz - cam.z) * cam.zoom;
          return {
            sx: width * 0.5 + dx * cosR - dz * sinR,
            sy: centerYOffset + dx * sinR + dz * cosR,
            behind: false,
            dirX: dx * cosR - dz * sinR,
            dirY: dx * sinR + dz * cosR,
          };
        }
        const cs = toCamSpace(camProj, wx, wy, wz);
        if (cs.depth >= MIN_DEPTH_M) {
          const scale = camProj.focalPx / cs.depth;
          const sx = camProj.cxScreen + cs.rx * scale;
          const sy = camProj.cyScreen + cs.yw * scale;
          return {
            sx,
            sy,
            behind: false,
            dirX: sx - camProj.cxScreen,
            dirY: sy - camProj.cyScreen,
          };
        }
        return {
          sx: -9999,
          sy: -9999,
          behind: true,
          dirX: cs.rx,
          dirY: cs.yw,
        };
      };

      const drawEdgeBeacon = (
        wx: number,
        wy: number,
        wz: number,
        distM: number,
        fillHex: string,
        strokeHex: string
      ): { sx: number; sy: number } | null => {
        const p = projectWorldEdgeScreen(wx, wy, wz);
        const marginX = 48;
        const marginTop = 76;
        const marginBottom = width < 640 ? 96 : 64;
        if (
          !p.behind &&
          p.sx >= marginX &&
          p.sx <= width - marginX &&
          p.sy >= marginTop &&
          p.sy <= height - marginBottom
        ) {
          return null;
        }
        const len = Math.hypot(p.dirX, p.dirY);
        if (len < 1e-3) return null;
        const ux = p.dirX / len;
        const uy = p.dirY / len;
        const cx = width * 0.5;
        const cy = height * 0.5;
        const halfW = Math.max(40, width * 0.5 - marginX);
        const maxUp = Math.max(40, cy - marginTop);
        const maxDown = Math.max(40, height - marginBottom - cy);
        const tx = ux !== 0 ? halfW / Math.abs(ux) : Infinity;
        const ty = uy < 0 ? maxUp / Math.abs(uy) : uy > 0 ? maxDown / uy : Infinity;
        const t = Math.min(tx, ty);
        const ex = cx + ux * t;
        const ey = cy + uy * t;

        const ang = Math.atan2(uy, ux);
        const label = formatMapDistance(distM, s.unit);
        ctx.save();
        ctx.translate(ex, ey);

        const beaconShadow = getRadialShadowSprite('rgba(0, 0, 0, 0.30)');
        if (beaconShadow) {
          ctx.drawImage(beaconShadow, -22, -20, 44, 44);
        }
        ctx.beginPath();
        ctx.arc(0, 0, 15, 0, Math.PI * 2);
        ctx.fillStyle = fillHex;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(0, 0, 15, 0, Math.PI * 2);
        ctx.lineWidth = 2;
        ctx.strokeStyle = strokeHex;
        ctx.stroke();

        ctx.save();
        ctx.rotate(ang);
        ctx.beginPath();
        ctx.moveTo(6.5, 0);
        ctx.lineTo(-4.5, -5);
        ctx.lineTo(-2.2, 0);
        ctx.lineTo(-4.5, 5);
        ctx.closePath();
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.restore();

        ctx.font = '700 9.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const tw = label.length * 6 + 10;
        const labelOffY = ey > height - 115 ? -24 : 24;
        ctx.beginPath();
        ctx.roundRect(-tw * 0.5, labelOffY - 7.5, tw, 15, 4);
        ctx.fillStyle = isDark ? 'rgba(22, 24, 28, 0.92)' : 'rgba(255, 255, 255, 0.94)';
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.16)' : 'rgba(15,23,42,0.14)';
        ctx.stroke();
        ctx.fillStyle = isDark ? '#ECEFF4' : '#181A1F';
        ctx.fillText(label, 0, labelOffY + 0.5);
        ctx.restore();
        return { sx: ex, sy: ey };
      };

      const nextCarEdgeHit = !s.followCar
        ? drawEdgeBeacon(
            sc.x,
            sc.y + 0.55,
            sc.z,
            Math.hypot(sc.x - cam.x, sc.z - cam.z),
            '#1A73E8',
            '#FFFFFF'
          )
        : null;

      if (s.activeRoute) {
        const dest = s.activeRoute.destination;
        const destDistM = Math.hypot(dest.x - sc.x, dest.z - sc.z);
        drawEdgeBeacon(
          dest.x,
          dest.y ?? sampleTerrainY(dest.x, dest.z),
          dest.z,
          destDistM,
          isDark ? '#10B981' : '#059669',
          '#FFFFFF'
        );
      }

      carEdgeHitRef.current = nextCarEdgeHit;

      // 12c. Resolve Desktop Hover Target + Draw Highlight & Callout Tooltip
      const isHeadingMode = s.followCar && s.headingUp;
      const { x: compassX, y: compassY } = getCompassPosition(width);
      const compassR = 20;

      const hPtr = pointerHoverScreenRef.current;
      hoveredTargetRef.current =
        hPtr && gestureRef.current.activePointers.size === 0
          ? resolveHoveredMapTarget(
              hPtr.sx,
              hPtr.sy,
              width,
              cam.rotationRad,
              sc.x,
              sc.z,
              s.unit,
              s.followCar,
              s.headingUp,
              s.layers.pois,
              Boolean(s.layers.smashGates || s.layers.billboards || s.layers.superJumps),
              nextCarEdgeHit,
              hitCache
            )
          : null;

      if (gestureRef.current.activePointers.size === 0) {
        canvas.style.cursor = hoveredTargetRef.current ? 'pointer' : 'grab';
      }

      const hovered = hoveredTargetRef.current;
      if (hovered && (hovered.kind === 'player' || hovered.kind === 'poi' || hovered.kind === 'collectible')) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(hovered.markerSx, hovered.markerSy, hovered.kind === 'collectible' ? 9 : 13, 0, Math.PI * 2);
        ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.85)' : 'rgba(24, 26, 31, 0.72)';
        ctx.lineWidth = 1.8;
        ctx.stroke();

        const title = hovered.label;
        const sub = hovered.sub || '';
        ctx.font = '600 11px "Plus Jakarta Sans", sans-serif';
        const titleW = ctx.measureText(title).width;
        ctx.font = '500 10px "Plus Jakarta Sans", sans-serif';
        const subW = sub ? ctx.measureText(sub).width : 0;
        const boxW = Math.max(titleW, subW) + 18;
        const boxH = sub ? 34 : 22;
        const bx = Math.max(12 + boxW * 0.5, Math.min(width - 12 - boxW * 0.5, hovered.markerSx));
        const by = hovered.markerSy < 76 ? hovered.markerSy + 22 + boxH * 0.5 : hovered.markerSy - 18 - boxH * 0.5;

        // Soft layered elevation shadow (avoids slow CPU shadowBlur)
        ctx.beginPath();
        ctx.roundRect(bx - boxW * 0.5 - 1, by - boxH * 0.5 + 2, boxW + 2, boxH + 2, 9);
        ctx.fillStyle = isDark ? 'rgba(0,0,0,0.30)' : 'rgba(15,23,42,0.11)';
        ctx.fill();

        ctx.beginPath();
        ctx.roundRect(bx - boxW * 0.5, by - boxH * 0.5, boxW, boxH, 8);
        ctx.fillStyle = isDark ? 'rgba(22, 24, 28, 0.96)' : 'rgba(255, 255, 255, 0.97)';
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.12)';
        ctx.stroke();

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '600 11px "Plus Jakarta Sans", sans-serif';
        ctx.fillStyle = isDark ? '#ECEFF4' : '#181A1F';
        ctx.fillText(title, bx, sub ? by - 6.5 : by);
        if (sub) {
          ctx.font = '500 10px "Plus Jakarta Sans", sans-serif';
          ctx.fillStyle = isDark ? '#9AA1AD' : '#5A606B';
          ctx.fillText(sub, bx, by + 7.5);
        }
        ctx.restore();
      }

      // 13. Compass Bezel (shared overlay)
      const isCompassHovered = hovered?.kind === 'compass';

      ctx.save();
      ctx.translate(compassX, compassY);
      ctx.globalAlpha = isHeadingMode || isCompassHovered ? 0.96 : 0.8;

      const compassShadow = getRadialShadowSprite(
        isDark ? 'rgba(0, 0, 0, 0.36)' : 'rgba(15, 23, 42, 0.13)'
      );
      if (compassShadow) {
        ctx.drawImage(compassShadow, -compassR * 1.45, -compassR * 1.45 + 2, compassR * 2.9, compassR * 2.9);
      }
      ctx.beginPath();
      ctx.arc(0, 0, compassR, 0, Math.PI * 2);
      ctx.fillStyle = isDark ? 'rgba(22, 24, 29, 0.86)' : 'rgba(255, 255, 255, 0.92)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(0, 0, compassR, 0, Math.PI * 2);
      ctx.lineWidth = isHeadingMode || isCompassHovered ? 1.5 : 1;
      ctx.strokeStyle = isHeadingMode || isCompassHovered
        ? isDark
          ? 'rgba(138, 180, 248, 0.78)'
          : 'rgba(26, 115, 232, 0.65)'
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

      if (!disposed && stillMoving) {
        if (
          useWebGL3D &&
          glScene?.isSoftwareRenderer() &&
          gestureRef.current.activePointers.size === 0
        ) {
          if (softwareTimerId === 0) {
            softwareTimerId = window.setTimeout(() => {
              softwareTimerId = 0;
              scheduleRender();
            }, 34);
          }
        } else {
          scheduleRender();
        }
      }
    };

    scheduleRender();
    return () => {
      disposed = true;
      scheduleRenderRef.current = () => {};
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
      if (softwareTimerId !== 0) window.clearTimeout(softwareTimerId);
      window.removeEventListener('resize', onResize);
      resizeObserver?.disconnect();
    };
  }, []);

  const getCurrentProj = (rect: DOMRect) => {
    const s = stateRef.current;
    return createCameraProj(
      rect.width,
      rect.height,
      camRef.current,
      tiltFactorRef.current,
      smoothCamYRef.current,
      s.followCar,
      s.headingUp,
      Boolean(s.activeRoute)
    );
  };

  const screenToWorld = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, z: 0 };
    const rect = canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const proj = getCurrentProj(rect);
    return unprojectGround(proj, sx, sy);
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
      const projBefore = getCurrentProj(rect);
      const wBefore = unprojectGround(projBefore, sx, sy);
      cam.zoom = clamped;
      const projAfter = getCurrentProj(rect);
      const wAfter = unprojectGround(projAfter, sx, sy);
      cam.x += wBefore.x - wAfter.x;
      cam.z += wBefore.z - wAfter.z;
    } else {
      cam.zoom = clamped;
    }
    scheduleRenderRef.current();
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    (e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId);
    const g = gestureRef.current;
    panVelRef.current.vx = 0;
    panVelRef.current.vz = 0;
    rotTargetRef.current = null;
    g.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    g.lastMoveTime = performance.now();
    if (g.activePointers.size === 1) {
      g.dragStartScreen = { x: e.clientX, y: e.clientY };
      g.dragMoved = false;
      g.isRightDrag = e.button === 2 || (e.buttons & 2) !== 0;
      g.lastPinchDist = null;
      g.lastPinchMid = null;
      g.lastPinchAngle = null;
      g.pinchRotAccum = 0;
      g.pinchRotUnlocked = false;
      e.currentTarget.style.cursor = 'grabbing';
    } else if (g.activePointers.size === 2) {
      const pts = Array.from(g.activePointers.values());
      g.lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      g.lastPinchMid = {
        x: (pts[0].x + pts[1].x) * 0.5,
        y: (pts[0].y + pts[1].y) * 0.5,
      };
      g.lastPinchAngle = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
      g.pinchRotAccum = 0;
      g.pinchRotUnlocked = false;
      g.isRightDrag = false;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const g = gestureRef.current;
    const prev = g.activePointers.get(e.pointerId);

    if (!prev) {
      if (e.pointerType === 'mouse' && g.activePointers.size === 0) {
        const vp = viewportRef.current;
        const sx = e.clientX - vp.left;
        const sy = e.clientY - vp.top;
        pointerHoverScreenRef.current = { sx, sy };

        const s = stateRef.current;
        const cam = camRef.current;
        const sc = smoothCarRef.current;
        const nextHover = resolveHoveredMapTarget(
          sx,
          sy,
          vp.w || window.innerWidth,
          cam.rotationRad,
          sc.x,
          sc.z,
          s.unit,
          s.followCar,
          s.headingUp,
          s.layers.pois,
          Boolean(s.layers.smashGates || s.layers.billboards || s.layers.superJumps),
          carEdgeHitRef.current,
          interactiveHitCacheRef.current
        );
        const prevHover = hoveredTargetRef.current;
        const changed =
          (prevHover === null) !== (nextHover === null) ||
          (prevHover !== null &&
            nextHover !== null &&
            (prevHover.kind !== nextHover.kind || prevHover.label !== nextHover.label));
        e.currentTarget.style.cursor = nextHover ? 'pointer' : 'grab';
        if (changed) {
          hoveredTargetRef.current = nextHover;
          scheduleRenderRef.current();
        }
      }
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    viewportRef.current.left = rect.left;
    viewportRef.current.top = rect.top;
    pointerHoverScreenRef.current = null;
    g.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (g.activePointers.size === 2) {
      flyTargetRef.current = null;
      followZoomTargetRef.current = null;
      zoomAnimRef.current = null;
      const pts = Array.from(g.activePointers.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const mid = {
        x: (pts[0].x + pts[1].x) * 0.5,
        y: (pts[0].y + pts[1].y) * 0.5,
      };
      const angle = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);

      if (g.lastPinchAngle !== null) {
        let dAng = angle - g.lastPinchAngle;
        while (dAng > Math.PI) dAng -= Math.PI * 2;
        while (dAng < -Math.PI) dAng += Math.PI * 2;
        g.pinchRotAccum += Math.abs(dAng);
        if (!g.pinchRotUnlocked && g.pinchRotAccum > 0.055) {
          g.pinchRotUnlocked = true;
        }
        if (g.pinchRotUnlocked) {
          if (stateRef.current.followCar) onBreakFollow();
          camRef.current.rotationRad += dAng;
        }
      }

      if (g.lastPinchMid) {
        const mdx = mid.x - g.lastPinchMid.x;
        const mdy = mid.y - g.lastPinchMid.y;
        if (Math.hypot(mdx, mdy) > 1.5) {
          if (stateRef.current.followCar) onBreakFollow();
          const proj = getCurrentProj(rect);
          const wPrev = unprojectGround(proj, g.lastPinchMid.x - rect.left, g.lastPinchMid.y - rect.top);
          const wCurr = unprojectGround(proj, mid.x - rect.left, mid.y - rect.top);
          camRef.current.x += wPrev.x - wCurr.x;
          camRef.current.z += wPrev.z - wCurr.z;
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
      g.lastPinchAngle = angle;
      g.dragMoved = true;
      scheduleRenderRef.current();
      return;
    }

    if (g.activePointers.size === 1 && g.dragStartScreen) {
      const totalMoved = Math.hypot(
        e.clientX - g.dragStartScreen.x,
        e.clientY - g.dragStartScreen.y
      );
      if (totalMoved > 6) {
        flyTargetRef.current = null;
        zoomAnimRef.current = null;
        g.dragMoved = true;
        if (stateRef.current.followCar) onBreakFollow();

        if (g.isRightDrag || e.shiftKey) {
          const dxPx = e.clientX - prev.x;
          camRef.current.rotationRad += dxPx * 0.0065;
          panVelRef.current.vx = 0;
          panVelRef.current.vz = 0;
        } else {
          const proj = getCurrentProj(rect);
          const wPrev = unprojectGround(proj, prev.x - rect.left, prev.y - rect.top);
          const wCurr = unprojectGround(proj, e.clientX - rect.left, e.clientY - rect.top);
          const dwx = wPrev.x - wCurr.x;
          const dwz = wPrev.z - wCurr.z;
          camRef.current.x += dwx;
          camRef.current.z += dwz;

          const now = performance.now();
          const dt = Math.max(8, now - g.lastMoveTime);
          const scale16 = Math.min(1.5, 16 / dt);
          panVelRef.current.vx = panVelRef.current.vx * 0.45 + dwx * scale16 * 0.55;
          panVelRef.current.vz = panVelRef.current.vz * 0.45 + dwz * scale16 * 0.55;
          g.lastMoveTime = now;
        }
        scheduleRenderRef.current();
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const g = gestureRef.current;
    const wasMoved = g.dragMoved;
    const wasSingle = g.activePointers.size === 1;
    const wasRightDrag = g.isRightDrag;
    g.activePointers.delete(e.pointerId);
    if (g.activePointers.size < 2) {
      g.lastPinchDist = null;
      g.lastPinchMid = null;
      g.lastPinchAngle = null;
      g.pinchRotAccum = 0;
      g.pinchRotUnlocked = false;
    }
    if (g.activePointers.size === 0) {
      g.isRightDrag = false;
      e.currentTarget.style.cursor = 'grab';
      if (wasMoved && performance.now() - g.lastMoveTime > 70) {
        panVelRef.current.vx = 0;
        panVelRef.current.vz = 0;
      } else if (wasMoved) {
        scheduleRenderRef.current();
      }
    }

    if (wasSingle && !wasMoved && !wasRightDrag) {
      panVelRef.current.vx = 0;
      panVelRef.current.vz = 0;
      const rect = e.currentTarget.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const { x: compassX, y: compassY } = getCompassPosition(rect.width);
      if (Math.hypot(sx - compassX, sy - compassY) <= 26) {
        g.lastTap = null;
        if (!stateRef.current.followCar && Math.abs(camRef.current.rotationRad) > 0.03) {
          rotTargetRef.current = 0;
          scheduleRenderRef.current();
        } else {
          stateRef.current.onToggleHeadingUp();
        }
        return;
      }

      if (
        carEdgeHitRef.current &&
        Math.hypot(sx - carEdgeHitRef.current.sx, sy - carEdgeHitRef.current.sy) <= 26
      ) {
        g.lastTap = null;
        stateRef.current.onRecenterCar();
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
        let world = screenToWorld(e.clientX, e.clientY);
        if (tiltFactorRef.current > 0.1 && glSceneRef.current && !glSceneRef.current.isContextLost()) {
          const hit = glSceneRef.current.raycastPoint(sx, sy, rect.width, rect.height);
          if (hit) world = { x: hit.x, z: hit.z };
        }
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
            zoomAnimRef.current = {
              targetZoom: nextZoom,
              clientX: sx,
              clientY: sy,
              useAnchor: false,
            };
          }
        } else {
          flyTargetRef.current = { x: world.x, z: world.z, zoom: nextZoom };
        }
        scheduleRenderRef.current();
        return;
      }
      g.lastTap = { time: now, x: e.clientX, y: e.clientY };

      const s = stateRef.current;
      const hitCache = interactiveHitCacheRef.current;

      // 0. Screen-space remote/rival player picking
      if (hitCache.players.length > 0 && s.onSelectPlayer) {
        let closestPlayer: RemotePlayerTelemetry | null = null;
        let closestPx = 24;
        for (let i = 0; i < hitCache.players.length; i++) {
          const entry = hitCache.players[i];
          const d = Math.hypot(entry.sx - sx, entry.sy - sy);
          if (d < closestPx) {
            closestPx = d;
            closestPlayer = entry.player;
          }
        }
        if (closestPlayer) {
          s.onSelectPlayer(closestPlayer);
          return;
        }
      }

      // 1. Screen-space POI picking (exact even for elevated 2.5D icons & pins)
      if (s.layers.pois) {
        let closestPoi: MapPOI | null = null;
        let closestPx = 22;
        for (let i = 0; i < hitCache.pois.length; i++) {
          const entry = hitCache.pois[i];
          const d = Math.hypot(entry.sx - sx, entry.sy - sy);
          if (d < closestPx) {
            closestPx = d;
            closestPoi = entry.poi;
          }
        }
        if (closestPoi) {
          const lookup = lookupRoadAt(closestPoi.x, closestPoi.z, closestPoi.y);
          onSelectPoint(closestPoi.x, closestPoi.z, lookup, closestPoi);
          return;
        }
      }

      // 2. Screen-space collectible picking
      if (s.layers.smashGates || s.layers.billboards || s.layers.superJumps) {
        let bestCollectible: { x: number; y: number; z: number; label: string } | null = null;
        let closestPx = 18;
        for (let i = 0; i < hitCache.collectibles.length; i++) {
          const entry = hitCache.collectibles[i];
          const d = Math.hypot(entry.sx - sx, entry.sy - sy);
          if (d < closestPx) {
            closestPx = d;
            bestCollectible = entry;
          }
        }
        if (bestCollectible) {
          const lookup = lookupRoadAt(bestCollectible.x, bestCollectible.z, bestCollectible.y);
          onSelectPoint(
            bestCollectible.x,
            bestCollectible.z,
            lookup,
            undefined,
            bestCollectible.label
          );
          return;
        }
      }

      // 3. Hardware Three.js 3D Raycast first when Vector 3D mode is active
      if (tiltFactorRef.current > 0.1 && glSceneRef.current && !glSceneRef.current.isContextLost()) {
        const hit = glSceneRef.current.raycastPoint(sx, sy, rect.width, rect.height);
        if (hit) {
          const lookup = lookupRoadAt(hit.x, hit.z, hit.y);
          onSelectPoint(hit.x, hit.z, lookup);
          return;
        }
      }

      // 4. Fallback elevated quad screen-space hit check (Canvas 2.5D fallback)
      if (tiltFactorRef.current > 0.1) {
        for (let i = hitCache.elevatedQuads.length - 1; i >= 0; i--) {
          const eq = hitCache.elevatedQuads[i];
          if (pointInScreenPoly(sx, sy, eq.poly)) {
            const proj = getCurrentProj(rect);
            const v = (sy - proj.cyScreen) / proj.focalPx;
            const denom = Math.max(0.18, proj.cosT + v * proj.sinT);
            const dyPlane = eq.avgY - proj.camY;
            const rz = (v * (proj.camDist - dyPlane * proj.cosT) + dyPlane * proj.sinT) / denom;
            const depth = Math.max(24, proj.camDist - (rz * proj.sinT + dyPlane * proj.cosT));
            const rx = ((sx - proj.cxScreen) / proj.focalPx) * depth;
            const wx = proj.camX + rx * proj.cosR + rz * proj.sinR;
            const wz = proj.camZ - rx * proj.sinR + rz * proj.cosR;
            const lookup = lookupRoadAt(wx, wz, eq.avgY);
            onSelectPoint(wx, wz, lookup);
            return;
          }
        }
      }

      const world = screenToWorld(e.clientX, e.clientY);
      const lookup = lookupRoadAt(world.x, world.z);
      onSelectPoint(world.x, world.z, lookup);
    }
  };

  const handlePointerLeave = () => {
    const hadHover = hoveredTargetRef.current !== null;
    pointerHoverScreenRef.current = null;
    hoveredTargetRef.current = null;
    if (canvasRef.current && gestureRef.current.activePointers.size === 0) {
      canvasRef.current.style.cursor = 'grab';
    }
    if (hadHover) {
      scheduleRenderRef.current();
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    flyTargetRef.current = null;
    followZoomTargetRef.current = null;
    panVelRef.current.vx = 0;
    panVelRef.current.vz = 0;
    if (stateRef.current.followCar && stateRef.current.headingUp) {
      manualDriveZoomRef.current = true;
    }
    const vp = viewportRef.current;
    const sx = e.clientX - vp.left;
    const sy = e.clientY - vp.top;
    const baseZoom = zoomAnimRef.current?.targetZoom ?? camRef.current.zoom;
    const rawDy =
      e.deltaMode === 1 ? e.deltaY * 32 : e.deltaMode === 2 ? e.deltaY * 320 : e.deltaY;
    const clampedDy = Math.max(-220, Math.min(220, rawDy));
    if (Math.abs(clampedDy) < 0.01) return;
    const factor = Math.exp(-clampedDy * 0.0022);
    const nextZoom = Math.max(0.05, Math.min(2.8, baseZoom * factor));

    if (prefersReducedMotionRef.current) {
      zoomAnimRef.current = null;
      zoomAtScreenPoint(e.clientX, e.clientY, nextZoom);
    } else {
      zoomAnimRef.current = {
        targetZoom: nextZoom,
        clientX: sx,
        clientY: sy,
        useAnchor: true,
      };
      scheduleRenderRef.current();
    }
  };

  return (
    <div className="relative w-full h-full overflow-hidden">
      <canvas
        ref={glCanvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 block w-full h-full"
      />
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={handlePointerLeave}
        onContextMenu={(e) => e.preventDefault()}
        onWheel={handleWheel}
        className="relative z-10 block w-full h-full touch-none cursor-grab active:cursor-grabbing"
        aria-label="Interactive Paradise City Vector Map"
      />
    </div>
  );
};
