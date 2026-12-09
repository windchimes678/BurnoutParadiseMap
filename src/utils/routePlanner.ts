import { ROAD_CORNER_Y } from '../data/paradiseElevationData';
import {
  JUNCTION_STREETS,
  ROAD_SECTION_COUNT,
  ROAD_SECTION_DATA,
  ROAD_SECTION_STRIDE,
  STREET_NAMES,
} from '../data/paradiseRoadData';
import { TRAFFIC_LANE_DATA } from '../data/paradiseTrafficLanes';
import {
  ComputedRoute,
  RoadClass,
  RouteDestination,
  RouteManeuverType,
  RouteOptions,
  RouteProgress,
  RouteStep,
  SpeedUnit,
} from '../types/navigation';
import { distanceToRoadQuad, interpolateRoadQuadY, ptSegDistSq } from './mapLookup';

const CLS_LIST: RoadClass[] = ['street', 'arterial', 'highway', 'shortcut', 'car_park', 'offroad'];

// Cost multipliers per road class for fastest-route A* (highway = 1.0 baseline so Euclidean heuristic is admissible)
const CLASS_COST_FACTOR: Record<RoadClass, number> = {
  highway: 1.0,
  arterial: 1.22,
  shortcut: 1.32,
  street: 1.42,
  offroad: 2.1,
  car_park: 2.3,
};

// Average Burnout Paradise pace in m/s per road class for realistic ETA estimation
const CLASS_SPEED_MPS: Record<RoadClass, number> = {
  highway: 58, // ~130 mph
  arterial: 46, // ~103 mph
  shortcut: 40, // ~90 mph
  street: 36, // ~80 mph
  offroad: 26, // ~58 mph
  car_park: 18, // ~40 mph
};

interface GraphEdge {
  to: number;
  mx: number;
  my: number;
  mz: number;
  distM: number;
  cost: number;
  timeSec: number;
}

interface RoadGraph {
  cx: Float32Array;
  cy: Float32Array;
  cz: Float32Array;
  cls: RoadClass[];
  layer: Uint8Array;
  isTunnel: Uint8Array;
  streetRef: Int32Array;
  inMainComp: Uint8Array;
  flowMap: Array<LaneFlowInfo | null>;
  adj: GraphEdge[][];
  snapGrid: Map<number, number[]>;
}

const packRouteGridKey = (gx: number, gz: number) => ((gx + 2048) << 12) | (gz + 2048);
const SNAP_CELL_SIZE = 140;
const PORTAL_MATCH_TOL = 0.45;
const PORTAL_SUB_MAX_DY = 5.5;
let cachedGraph: RoadGraph | null = null;

interface PortalEntry {
  i: number;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  mx: number;
  mz: number;
  y: number;
  cls: RoadClass;
  layer: number;
}

function matchPortals(a: PortalEntry, b: PortalEntry): 'exact' | 'sub' | null {
  const f1 =
    Math.hypot(a.ax - b.ax, a.az - b.az) <= PORTAL_MATCH_TOL &&
    Math.hypot(a.bx - b.bx, a.bz - b.bz) <= PORTAL_MATCH_TOL;
  const f2 =
    Math.hypot(a.ax - b.bx, a.az - b.bz) <= PORTAL_MATCH_TOL &&
    Math.hypot(a.bx - b.ax, a.bz - b.az) <= PORTAL_MATCH_TOL;
  if (f1 || f2) return 'exact';

  if (Math.abs(a.y - b.y) > PORTAL_SUB_MAX_DY) return null;
  const tolSq = PORTAL_MATCH_TOL * PORTAL_MATCH_TOL;
  const aOnB =
    ptSegDistSq(a.ax, a.az, b.ax, b.az, b.bx, b.bz) <= tolSq &&
    ptSegDistSq(a.bx, a.bz, b.ax, b.az, b.bx, b.bz) <= tolSq;
  const bOnA =
    ptSegDistSq(b.ax, b.az, a.ax, a.az, a.bx, a.bz) <= tolSq &&
    ptSegDistSq(b.bx, b.bz, a.ax, a.az, a.bx, a.bz) <= tolSq;
  if (aOnB || bOnA) return 'sub';

  return null;
}

function pointInQuadIdx(px: number, pz: number, quadIdx: number): boolean {
  const o = quadIdx * ROAD_SECTION_STRIDE;
  let pos = 0;
  let neg = 0;
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) & 3;
    const xi = ROAD_SECTION_DATA[o + i * 2];
    const zi = ROAD_SECTION_DATA[o + i * 2 + 1];
    const xj = ROAD_SECTION_DATA[o + j * 2];
    const zj = ROAD_SECTION_DATA[o + j * 2 + 1];
    const c = (xj - xi) * (pz - zi) - (zj - zi) * (px - xi);
    if (c > 0) pos++;
    else if (c < 0) neg++;
    if (pos > 0 && neg > 0) return false;
  }
  return true;
}

interface LaneFlowInfo {
  ux: number;
  uz: number;
  strength: number; // 1.0 = highway 1-way, 0.45 = arterial 1-way
}

function buildOneWayFlowMap(cls: RoadClass[]): Array<LaneFlowInfo | null> {
  const LANE_CELL = 80;
  const laneGrid = new Map<number, Array<{ mx: number; mz: number; ux: number; uz: number }>>();

  let ptr = 0;
  const len = TRAFFIC_LANE_DATA.length;
  while (ptr < len) {
    ptr++; // isWide
    const count = TRAFFIC_LANE_DATA[ptr++];
    for (let k = 0; k < count - 1; k++) {
      const ax = TRAFFIC_LANE_DATA[ptr + k * 2];
      const az = TRAFFIC_LANE_DATA[ptr + k * 2 + 1];
      const bx = TRAFFIC_LANE_DATA[ptr + k * 2 + 2];
      const bz = TRAFFIC_LANE_DATA[ptr + k * 2 + 3];
      const segLen = Math.hypot(bx - ax, bz - az);
      if (segLen < 0.5) continue;
      const mx = (ax + bx) * 0.5;
      const mz = (az + bz) * 0.5;
      const key = packRouteGridKey(Math.floor(mx / LANE_CELL), Math.floor(mz / LANE_CELL));
      let bucket = laneGrid.get(key);
      if (!bucket) {
        bucket = [];
        laneGrid.set(key, bucket);
      }
      bucket.push({ mx, mz, ux: (bx - ax) / segLen, uz: (bz - az) / segLen });
    }
    ptr += count * 2;
  }

  const flowMap: Array<LaneFlowInfo | null> = new Array(ROAD_SECTION_COUNT).fill(null);
  for (let i = 0; i < ROAD_SECTION_COUNT; i++) {
    const roadCls = cls[i];
    if (roadCls !== 'highway' && roadCls !== 'arterial') continue;

    const o = i * ROAD_SECTION_STRIDE;
    const cx =
      (ROAD_SECTION_DATA[o] +
        ROAD_SECTION_DATA[o + 2] +
        ROAD_SECTION_DATA[o + 4] +
        ROAD_SECTION_DATA[o + 6]) *
      0.25;
    const cz =
      (ROAD_SECTION_DATA[o + 1] +
        ROAD_SECTION_DATA[o + 3] +
        ROAD_SECTION_DATA[o + 5] +
        ROAD_SECTION_DATA[o + 7]) *
      0.25;

    const gx = Math.floor(cx / LANE_CELL);
    const gz = Math.floor(cz / LANE_CELL);
    const dirs: Array<{ ux: number; uz: number }> = [];

    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const list = laneGrid.get(packRouteGridKey(gx + dx, gz + dz));
        if (!list) continue;
        for (let k = 0; k < list.length; k++) {
          const seg = list[k];
          if (pointInQuadIdx(seg.mx, seg.mz, i)) {
            dirs.push(seg);
          }
        }
      }
    }

    if (dirs.length === 0) continue;
    let hasOpposing = false;
    let sumX = dirs[0].ux;
    let sumZ = dirs[0].uz;
    for (let k = 1; k < dirs.length; k++) {
      if (dirs[0].ux * dirs[k].ux + dirs[0].uz * dirs[k].uz < -0.5) {
        hasOpposing = true;
        break;
      }
      sumX += dirs[k].ux;
      sumZ += dirs[k].uz;
    }
    if (hasOpposing) continue;

    const mag = Math.hypot(sumX, sumZ);
    if (mag > 0.25) {
      flowMap[i] = {
        ux: sumX / mag,
        uz: sumZ / mag,
        strength: roadCls === 'highway' ? 1.0 : 0.45,
      };
    }
  }

  return flowMap;
}

function resolveSectionStreetName(streetRef: number, cls: RoadClass): string {
  if (streetRef >= 0 && streetRef < STREET_NAMES.length) {
    return STREET_NAMES[streetRef];
  }
  if (streetRef >= 15000 && JUNCTION_STREETS[streetRef]) {
    return JUNCTION_STREETS[streetRef];
  }
  if (cls === 'car_park') return 'Car Park';
  if (cls === 'offroad') return 'Off-Road Track';
  if (cls === 'shortcut') return 'Shortcut';
  return 'Road';
}

function getRoadGraph(): RoadGraph {
  if (cachedGraph) return cachedGraph;

  const cx = new Float32Array(ROAD_SECTION_COUNT);
  const cy = new Float32Array(ROAD_SECTION_COUNT);
  const cz = new Float32Array(ROAD_SECTION_COUNT);
  const cls: RoadClass[] = new Array(ROAD_SECTION_COUNT);
  const layer = new Uint8Array(ROAD_SECTION_COUNT);
  const isTunnel = new Uint8Array(ROAD_SECTION_COUNT);
  const streetRef = new Int32Array(ROAD_SECTION_COUNT);
  const adj: GraphEdge[][] = Array.from({ length: ROAD_SECTION_COUNT }, () => []);
  const snapGrid = new Map<number, number[]>();

  // Pass 1: Decode quad metadata & snap grid first so Pass 2 flow-map knows classes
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
    const y = ROAD_SECTION_DATA[o + 8];
    const meta = ROAD_SECTION_DATA[o + 9];

    const roadCls = CLS_LIST[(meta >> 4) & 7] ?? 'street';
    const roadLayer = (meta >> 7) & 3;
    const roadTunnel = (meta >> 9) & 1;

    const cOff = i * 5;
    const hasCorners = cOff + 3 < ROAD_CORNER_Y.length;
    const avgCornerY = hasCorners
      ? (ROAD_CORNER_Y[cOff] +
          ROAD_CORNER_Y[cOff + 1] +
          ROAD_CORNER_Y[cOff + 2] +
          ROAD_CORNER_Y[cOff + 3]) *
        0.25
      : y;

    cx[i] = (x0 + x1 + x2 + x3) * 0.25;
    cy[i] = avgCornerY;
    cz[i] = (z0 + z1 + z2 + z3) * 0.25;
    cls[i] = roadCls;
    layer[i] = roadLayer;
    isTunnel[i] = roadTunnel;
    streetRef[i] = ROAD_SECTION_DATA[o + 10];

    const sx = Math.floor(cx[i] / SNAP_CELL_SIZE);
    const sz = Math.floor(cz[i] / SNAP_CELL_SIZE);
    const sKey = packRouteGridKey(sx, sz);
    let sBucket = snapGrid.get(sKey);
    if (!sBucket) {
      sBucket = [];
      snapGrid.set(sKey, sBucket);
    }
    sBucket.push(i);
  }

  const flowMap = buildOneWayFlowMap(cls);

  // Pass 2: Connect ONLY true physical portal seams (never jumping bridge boundaries / guardrails)
  const portalGrid = new Map<number, PortalEntry[]>();
  const PORTAL_CELL = 40;

  for (let i = 0; i < ROAD_SECTION_COUNT; i++) {
    const o = i * ROAD_SECTION_STRIDE;
    const vx = [
      ROAD_SECTION_DATA[o],
      ROAD_SECTION_DATA[o + 2],
      ROAD_SECTION_DATA[o + 4],
      ROAD_SECTION_DATA[o + 6],
    ];
    const vz = [
      ROAD_SECTION_DATA[o + 1],
      ROAD_SECTION_DATA[o + 3],
      ROAD_SECTION_DATA[o + 5],
      ROAD_SECTION_DATA[o + 7],
    ];
    const cOff = i * 5;
    const hasCorners = cOff + 3 < ROAD_CORNER_Y.length;
    const vy = hasCorners
      ? [
          ROAD_CORNER_Y[cOff],
          ROAD_CORNER_Y[cOff + 1],
          ROAD_CORNER_Y[cOff + 2],
          ROAD_CORNER_Y[cOff + 3],
        ]
      : [cy[i], cy[i], cy[i], cy[i]];
    const seam = ROAD_SECTION_DATA[o + 9] & 0x0f;
    const roadCls = cls[i];
    const roadLayer = layer[i];

    for (let k = 0; k < 4; k++) {
      if ((seam & (1 << k)) === 0) continue;
      const nk = (k + 1) & 3;
      const ax = vx[k];
      const az = vz[k];
      const bx = vx[nk];
      const bz = vz[nk];
      const mx = (ax + bx) * 0.5;
      const mz = (az + bz) * 0.5;
      const edgeY = (vy[k] + vy[nk]) * 0.5;

      const gx = Math.floor(mx / PORTAL_CELL);
      const gz = Math.floor(mz / PORTAL_CELL);
      const pA: PortalEntry = { i, ax, az, bx, bz, mx, mz, y: edgeY, cls: roadCls, layer: roadLayer };

      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          const list = portalGrid.get(packRouteGridKey(gx + dx, gz + dz));
          if (!list) continue;
          for (let p = 0; p < list.length; p++) {
            const pB = list[p];
            if (pB.i === i) continue;
            const matchType = matchPortals(pA, pB);
            if (!matchType) continue;

            const j = pB.i;
            if (adj[i].some((e) => e.to === j)) continue;

            const emx = (mx + pB.mx) * 0.5;
            const emy = (edgeY + pB.y) * 0.5;
            const emz = (mz + pB.mz) * 0.5;
            const distM =
              Math.hypot(emx - cx[i], emz - cz[i]) + Math.hypot(cx[j] - emx, cz[j] - emz);

            const fA = CLASS_COST_FACTOR[roadCls];
            const fB = CLASS_COST_FACTOR[cls[j]];
            const avgFactor = (fA + fB) * 0.5;
            const avgSpeed = (CLASS_SPEED_MPS[roadCls] + CLASS_SPEED_MPS[cls[j]]) * 0.5;
            const baseCost = distM * avgFactor;
            const timeSec = distM / avgSpeed;

            // Compute directional traffic-lane penalty so A* respects 1-way carriageways & ramps
            const dirDx = cx[j] - cx[i];
            const dirDz = cz[j] - cz[i];
            const dirLen = Math.hypot(dirDx, dirDz) || 1;
            const ux = dirDx / dirLen;
            const uz = dirDz / dirLen;

            let fwdMult = 1.0;
            let revMult = 1.0;

            const flowI = flowMap[i];
            if (flowI) {
              const dot = ux * flowI.ux + uz * flowI.uz;
              if (dot < -0.45) {
                fwdMult = Math.max(fwdMult, flowI.strength >= 0.9 ? 2.8 : 1.45);
              } else if (dot > 0.45) {
                revMult = Math.max(revMult, flowI.strength >= 0.9 ? 2.8 : 1.45);
              }
            }

            const flowJ = flowMap[j];
            if (flowJ) {
              const dot = ux * flowJ.ux + uz * flowJ.uz;
              if (dot < -0.45) {
                fwdMult = Math.max(fwdMult, flowJ.strength >= 0.9 ? 2.8 : 1.45);
              } else if (dot > 0.45) {
                revMult = Math.max(revMult, flowJ.strength >= 0.9 ? 2.8 : 1.45);
              }
            }

            adj[i].push({
              to: j,
              mx: emx,
              my: emy,
              mz: emz,
              distM,
              cost: baseCost * fwdMult,
              timeSec,
            });
            adj[j].push({
              to: i,
              mx: emx,
              my: emy,
              mz: emz,
              distM,
              cost: baseCost * revMult,
              timeSec,
            });
          }
        }
      }

      const pKey = packRouteGridKey(gx, gz);
      let pBucket = portalGrid.get(pKey);
      if (!pBucket) {
        pBucket = [];
        portalGrid.set(pKey, pBucket);
      }
      pBucket.push(pA);
    }
  }

  // Mark the largest connected component so start/end snapping always lands on reachable roads
  const visited = new Uint8Array(ROAD_SECTION_COUNT);
  let bestComp: number[] = [];
  for (let i = 0; i < ROAD_SECTION_COUNT; i++) {
    if (visited[i]) continue;
    const q = [i];
    visited[i] = 1;
    let h = 0;
    while (h < q.length) {
      const u = q[h++];
      const edges = adj[u];
      for (let e = 0; e < edges.length; e++) {
        const v = edges[e].to;
        if (!visited[v]) {
          visited[v] = 1;
          q.push(v);
        }
      }
    }
    if (q.length > bestComp.length) {
      bestComp = q;
    }
  }

  const inMainComp = new Uint8Array(ROAD_SECTION_COUNT);
  for (let k = 0; k < bestComp.length; k++) {
    inMainComp[bestComp[k]] = 1;
  }

  cachedGraph = { cx, cy, cz, cls, layer, isTunnel, streetRef, inMainComp, flowMap, adj, snapGrid };
  return cachedGraph;
}

function snapToRoadNode(
  graph: RoadGraph,
  x: number,
  z: number,
  y?: number,
  requireMainComp = true,
  headingDeg?: number,
  speedMps?: number
): number {
  const gx = Math.floor(x / SNAP_CELL_SIZE);
  const gz = Math.floor(z / SNAP_CELL_SIZE);
  const useHeading = typeof headingDeg === 'number' && (speedMps ?? 0) > 5;
  const hRad = useHeading ? (headingDeg! * Math.PI) / 180 : 0;
  const hx = useHeading ? Math.sin(hRad) : 0;
  const hz = useHeading ? -Math.cos(hRad) : 0;

  const scoreCandidate = (idx: number): { score: number; quadDist: number } => {
    const quadDist = distanceToRoadQuad(x, z, idx);
    const centroidDist = Math.hypot(graph.cx[idx] - x, graph.cz[idx] - z);
    const quadY = quadDist <= 42 ? interpolateRoadQuadY(idx, x, z) : graph.cy[idx];
    const dy = typeof y === 'number' ? Math.abs(quadY - y) * 9.0 : 0;
    let headingBias = 0;
    if (useHeading) {
      const flow = graph.flowMap[idx];
      if (flow) {
        const dot = hx * flow.ux + hz * flow.uz;
        if (dot < -0.35) headingBias = 75 * flow.strength;
        else if (dot > 0.45) headingBias = -6;
      }
    }
    return {
      quadDist,
      score: Math.max(0, quadDist + dy + centroidDist * 0.04 + headingBias),
    };
  };

  let bestNode = -1;
  let bestScore = Infinity;

  for (const radius of [2, 5, 10]) {
    for (let dx = -radius; dx <= radius; dx++) {
      for (let dz = -radius; dz <= radius; dz++) {
        const bucket = graph.snapGrid.get(packRouteGridKey(gx + dx, gz + dz));
        if (!bucket) continue;
        for (let k = 0; k < bucket.length; k++) {
          const idx = bucket[k];
          if (requireMainComp && !graph.inMainComp[idx]) continue;
          const { score } = scoreCandidate(idx);
          if (score < bestScore) {
            bestScore = score;
            bestNode = idx;
          }
        }
      }
    }
    if (bestNode !== -1 && bestScore < radius * SNAP_CELL_SIZE * 0.7) break;
  }

  if (bestNode !== -1) return bestNode;

  // Global fallback scan
  for (let i = 0; i < ROAD_SECTION_COUNT; i++) {
    if (requireMainComp && !graph.inMainComp[i]) continue;
    const { score } = scoreCandidate(i);
    if (score < bestScore) {
      bestScore = score;
      bestNode = i;
    }
  }
  return bestNode;
}

class MinHeap {
  private nodes: number[] = [];
  private scores: number[] = [];

  get size() {
    return this.nodes.length;
  }

  clear() {
    this.nodes.length = 0;
    this.scores.length = 0;
  }

  push(node: number, fScore: number) {
    this.nodes.push(node);
    this.scores.push(fScore);
    let idx = this.nodes.length - 1;
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (this.scores[parent] <= this.scores[idx]) break;
      this.swap(idx, parent);
      idx = parent;
    }
  }

  pop(): number {
    const top = this.nodes[0];
    const lastNode = this.nodes.pop()!;
    const lastScore = this.scores.pop()!;
    if (this.nodes.length > 0) {
      this.nodes[0] = lastNode;
      this.scores[0] = lastScore;
      let idx = 0;
      const len = this.nodes.length;
      while (true) {
        const left = idx * 2 + 1;
        const right = left + 1;
        let smallest = idx;
        if (left < len && this.scores[left] < this.scores[smallest]) smallest = left;
        if (right < len && this.scores[right] < this.scores[smallest]) smallest = right;
        if (smallest === idx) break;
        this.swap(idx, smallest);
        idx = smallest;
      }
    }
    return top;
  }

  private swap(a: number, b: number) {
    const tn = this.nodes[a];
    this.nodes[a] = this.nodes[b];
    this.nodes[b] = tn;
    const ts = this.scores[a];
    this.scores[a] = this.scores[b];
    this.scores[b] = ts;
  }
}

const astarGScore = new Float64Array(ROAD_SECTION_COUNT);
const astarCameFrom = new Int32Array(ROAD_SECTION_COUNT);
const astarClosed = new Uint8Array(ROAD_SECTION_COUNT);
const astarHeap = new MinHeap();

interface RawRoutePoint {
  x: number;
  y: number;
  z: number;
  nodeIdx: number;
  prevNodeIdx: number;
  layer: number;
  isTunnel: boolean;
  keep: boolean;
}

function simplifyPolyline(pts: RawRoutePoint[], toleranceM: number): RawRoutePoint[] {
  if (pts.length <= 2) return pts;
  const out: RawRoutePoint[] = [pts[0]];
  let anchor = pts[0];

  for (let i = 1; i < pts.length - 1; i++) {
    const curr = pts[i];
    const next = pts[i + 1];
    const d2 = ptSegDistSq(curr.x, curr.z, anchor.x, anchor.z, next.x, next.z);
    if (curr.keep || d2 > toleranceM * toleranceM) {
      out.push(curr);
      anchor = curr;
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

function classifyTurn(angleDeg: number): RouteManeuverType {
  const abs = Math.abs(angleDeg);
  if (abs < 24) return 'straight';
  if (abs > 142) return 'uturn';
  if (angleDeg < 0) {
    if (abs < 52) return 'slight_left';
    if (abs > 118) return 'sharp_left';
    return 'left';
  }
  if (abs < 52) return 'slight_right';
  if (abs > 118) return 'sharp_right';
  return 'right';
}

function compassDirectionWord(dx: number, dz: number): string {
  // 0 deg = North (-Z), 90 deg = East (+X), 180 deg = South (+Z), 270 deg = West (-X)
  const deg = (((Math.atan2(dx, -dz) * 180) / Math.PI) + 360) % 360;
  const words = [
    'Northbound',
    'Northeast',
    'Eastbound',
    'Southeast',
    'Southbound',
    'Southwest',
    'Westbound',
    'Northwest',
  ];
  return words[Math.round(deg / 45) % 8];
}

function extractConnectingRoadName(
  graph: RoadGraph,
  pts: RawRoutePoint[],
  startIndex: number,
  targetCls: RoadClass
): string {
  // Look ahead up to 5 vertices past a junction quad so intersections resolve cleanly to the departing road
  let fallback = 'Road';
  const limit = Math.min(pts.length - 1, startIndex + 5);
  for (let idx = startIndex; idx <= limit; idx++) {
    const node = pts[idx].nodeIdx;
    if (node < 0) continue;
    const raw = resolveSectionStreetName(graph.streetRef[node], graph.cls[node]);
    if (fallback === 'Road' && raw !== 'Road') fallback = raw;

    if (raw.includes(' & ')) {
      const parts = raw.split(' & ').map((p) => p.trim());
      if (targetCls === 'highway') {
        const hw = parts.find((p) => p.startsWith('I-88') || p.includes('Expy'));
        if (hw) return hw;
      } else {
        const local = parts.find((p) => !p.startsWith('I-88'));
        if (local) return local;
      }
    }

    if (graph.cls[node] === targetCls && raw !== 'Road' && !raw.includes(' & ')) {
      return raw;
    }
  }
  if (fallback === 'Road') {
    const node = pts[startIndex]?.nodeIdx ?? -1;
    if (node >= 0) {
      if (graph.isTunnel[node]) return 'Underground Tunnel';
      if (graph.cls[node] === 'car_park') return 'Multi-Level Car Park';
      if (graph.cls[node] === 'offroad') return 'Off-Road Track';
      if (graph.cls[node] === 'shortcut') return 'Shortcut';
    }
  }
  return fallback;
}

function measureRunMeters(
  graph: RoadGraph,
  pts: RawRoutePoint[],
  cumDist: number[],
  startIndex: number,
  predicate: (cls: RoadClass) => boolean
): { distM: number; quads: number } {
  const startD = cumDist[startIndex];
  let endD = startD;
  let quads = 0;
  let lastNode = -1;
  for (let k = startIndex; k < pts.length; k++) {
    const n = pts[k].nodeIdx;
    if (n < 0 || !predicate(graph.cls[n])) break;
    endD = cumDist[k];
    if (n !== lastNode) {
      quads++;
      lastNode = n;
    }
  }
  // Include distance into the next quad if run started mid-segment
  const nextIdx = Math.min(pts.length - 1, startIndex + quads);
  const spanD = Math.max(endD - startD, cumDist[nextIdx] - startD);
  return { distM: spanD, quads };
}

function detectHighwayForkSide(
  graph: RoadGraph,
  currNode: number,
  prevNode: number,
  nextNode: number,
  v1x: number,
  v1z: number,
  v2x: number,
  v2z: number,
  turnAngleDeg: number
): 'fork_left' | 'fork_right' | null {
  if (currNode < 0 || nextNode < 0 || currNode === nextNode) return null;
  const edges = graph.adj[currNode];
  if (!edges || edges.length < 3) return null;

  const len1 = Math.hypot(v1x, v1z);
  const len2 = Math.hypot(v2x, v2z);
  if (len1 < 1 || len2 < 1) return null;

  let bestAltScore = -Infinity;
  let altDx = 0;
  let altDz = 0;
  let altIsHighway = false;

  for (let i = 0; i < edges.length; i++) {
    const to = edges[i].to;
    if (to === prevNode || to === nextNode) continue;
    const dx = graph.cx[to] - graph.cx[currNode];
    const dz = graph.cz[to] - graph.cz[currNode];
    const dLen = Math.hypot(dx, dz);
    if (dLen < 1) continue;
    const ux = dx / dLen;
    const uz = dz / dLen;

    // Ignore incoming 1-way on-ramps flowing INTO currNode (not a diverging fork exit)
    const altFlow = graph.flowMap[to];
    if (altFlow && altFlow.ux * ux + altFlow.uz * uz < -0.38) continue;

    const forwardDot = (v1x * ux + v1z * uz) / len1;
    // Must be an actual diverging forward branch (not a reverse edge or 90-degree cross street)
    if (forwardDot > 0.35 && forwardDot > bestAltScore) {
      bestAltScore = forwardDot;
      altDx = ux;
      altDz = uz;
      altIsHighway = graph.cls[to] === 'highway';
    }
  }

  if (bestAltScore <= 0.35) return null;
  if (!altIsHighway && Math.abs(turnAngleDeg) < 18) return null;

  const c2x = v2x / len2;
  const c2z = v2z / len2;
  const cross = altDx * c2z - altDz * c2x;
  if (Math.abs(cross) < 0.1) return null;
  return cross < 0 ? 'fork_left' : 'fork_right';
}

function collectDivergingBranchAngles(
  graph: RoadGraph,
  currNode: number,
  fromNode: number,
  nextNode: number,
  incomingAngleRad: number,
  outgoingAngleRad: number
): number[] | undefined {
  if (currNode < 0) return undefined;
  const edges = graph.adj[currNode];
  if (!edges || edges.length < 3) return undefined;

  const angles: number[] = [];
  for (let i = 0; i < edges.length; i++) {
    const to = edges[i].to;
    if (to === fromNode || to === nextNode) continue;
    const dx = graph.cx[to] - graph.cx[currNode];
    const dz = graph.cz[to] - graph.cz[currNode];
    if (Math.hypot(dx, dz) < 1) continue;
    const ang = Math.atan2(dz, dx);
    // Avoid duplicating nearly identical angle to incoming back-track or outgoing branch
    const diffOut = Math.abs(Math.atan2(Math.sin(ang - outgoingAngleRad), Math.cos(ang - outgoingAngleRad)));
    const diffBack = Math.abs(
      Math.atan2(Math.sin(ang - (incomingAngleRad + Math.PI)), Math.cos(ang - (incomingAngleRad + Math.PI)))
    );
    if (diffOut < 0.22 || diffBack < 0.25) continue;
    angles.push(ang);
  }
  return angles.length > 0 ? angles : undefined;
}

function formatManeuverVerb(
  type: RouteManeuverType,
  street: string,
  headingLabel: string
): string {
  const hasNamedStreet = street && street !== 'Road';
  const onto = hasNamedStreet ? ` onto ${street}` : '';
  const on = hasNamedStreet ? ` on ${street}` : '';

  switch (type) {
    case 'exit_left':
      return `Take exit left${onto}`;
    case 'exit_right':
      return `Take exit right${onto}`;
    case 'merge_left':
      return hasNamedStreet
        ? `Merge left onto ${street}${street.startsWith('I-88') ? ` ${headingLabel}` : ''}`
        : `Merge left onto highway`;
    case 'merge_right':
      return hasNamedStreet
        ? `Merge right onto ${street}${street.startsWith('I-88') ? ` ${headingLabel}` : ''}`
        : `Merge right onto highway`;
    case 'fork_left':
      return hasNamedStreet
        ? `Keep left at fork onto ${street}${street.startsWith('I-88') ? ` ${headingLabel}` : ''}`
        : 'Keep left at fork';
    case 'fork_right':
      return hasNamedStreet
        ? `Keep right at fork onto ${street}${street.startsWith('I-88') ? ` ${headingLabel}` : ''}`
        : 'Keep right at fork';
    case 'slight_left':
      return `Keep left${onto}`;
    case 'left':
      return `Turn left${onto}`;
    case 'sharp_left':
      return `Sharp left${onto}`;
    case 'slight_right':
      return `Keep right${onto}`;
    case 'right':
      return `Turn right${onto}`;
    case 'sharp_right':
      return `Sharp right${onto}`;
    case 'uturn':
      return `Make a U-turn${onto}`;
    case 'arrive':
      return `Arrive at ${street}`;
    default:
      return `Continue${on}`;
  }
}

function buildRouteSteps(
  graph: RoadGraph,
  pts: RawRoutePoint[],
  destination: RouteDestination
): RouteStep[] {
  const steps: RouteStep[] = [];
  const cumDist: number[] = [0];
  for (let i = 1; i < pts.length; i++) {
    cumDist.push(cumDist[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
  }

  let lastStepDist = -250;
  let lastShortcutDist = -999;
  let lastForkSection = '';
  let lastForkDist = -999;
  let lastStreet = '';
  let lastInstruction = '';
  let inVerifiedHighway =
    pts[0]?.nodeIdx >= 0 && graph.cls[pts[0].nodeIdx] === 'highway';

  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const next = pts[i + 1];

    const v1x = curr.x - prev.x;
    const v1z = curr.z - prev.z;
    const v2x = next.x - curr.x;
    const v2z = next.z - curr.z;
    const len1 = Math.hypot(v1x, v1z);
    const len2 = Math.hypot(v2x, v2z);
    if (len1 < 4 || len2 < 4) continue;

    // Cross and dot in XZ plane (screen-space clockwise = right turn)
    const cross = (v1x * v2z - v1z * v2x) / (len1 * len2);
    const dot = (v1x * v2x + v1z * v2z) / (len1 * len2);
    const angleDeg = (Math.atan2(cross, dot) * 180) / Math.PI;
    let type = classifyTurn(angleDeg);

    const prevNode = prev.nodeIdx >= 0 ? prev.nodeIdx : curr.nodeIdx;
    const currNode = curr.nodeIdx >= 0 ? curr.nodeIdx : next.nodeIdx;
    const nextNode = next.nodeIdx >= 0 ? next.nodeIdx : currNode;

    const fromNode = curr.prevNodeIdx >= 0 ? curr.prevNodeIdx : prevNode;
    const fromCls: RoadClass = fromNode >= 0 ? graph.cls[fromNode] : 'street';
    const currCls: RoadClass = currNode >= 0 ? graph.cls[currNode] : 'street';
    const nextCls: RoadClass = nextNode >= 0 ? graph.cls[nextNode] : 'street';

    const street = extractConnectingRoadName(graph, pts, i + 1, nextCls);
    const headingLabel = compassDirectionWord(v2x, v2z);
    const dist = cumDist[i];
    const streetChanged = street !== 'Road' && street !== lastStreet;
    const junctionDegree = currNode >= 0 ? graph.adj[currNode].length : 2;
    const isRealJunction = junctionDegree >= 3;

    // Only treat highway enter/exit as real if sustained beyond single intersection quad (>= 85m or >= 3 quads)
    let enteringHighway = false;
    let exitingHighway = false;

    if (!inVerifiedHighway && nextCls === 'highway') {
      const hwRun = measureRunMeters(graph, pts, cumDist, i + 1, (c) => c === 'highway');
      if (hwRun.distM >= 85 || hwRun.quads >= 3) {
        enteringHighway = true;
        inVerifiedHighway = true;
      }
    } else if (inVerifiedHighway && nextCls !== 'highway') {
      const nonHwRun = measureRunMeters(graph, pts, cumDist, i + 1, (c) => c !== 'highway');
      if (nonHwRun.distM >= 55 || nonHwRun.quads >= 2 || i >= pts.length - 3) {
        exitingHighway = true;
        inVerifiedHighway = false;
      }
    }

    const enteringShortcut =
      currCls !== 'shortcut' &&
      nextCls === 'shortcut' &&
      measureRunMeters(graph, pts, cumDist, i + 1, (c) => c === 'shortcut').distM >= 45;
    const onHighway = inVerifiedHighway && currCls === 'highway' && nextCls === 'highway';

    let hint: string | undefined;

    if (exitingHighway) {
      type = angleDeg < 0 ? 'exit_left' : 'exit_right';
      hint = nextCls === 'shortcut' ? 'Shortcut Exit' : 'Exit Ramp';
    } else if (enteringHighway) {
      type = angleDeg < 0 ? 'merge_left' : 'merge_right';
      hint = 'Highway Merge';
    } else if (onHighway) {
      const forkSide = detectHighwayForkSide(
        graph,
        currNode,
        fromNode,
        nextNode,
        v1x,
        v1z,
        v2x,
        v2z,
        angleDeg
      );
      if (forkSide) {
        if (street === lastForkSection && dist - lastForkDist < 140) {
          continue;
        }
        type = forkSide;
        hint = 'Highway Fork';
        lastForkSection = street;
        lastForkDist = dist;
      } else if (streetChanged && street.startsWith('I-88') && Math.abs(angleDeg) >= 24) {
        type = angleDeg < 0 ? 'fork_left' : 'fork_right';
        hint = 'Interchange';
        lastForkSection = street;
        lastForkDist = dist;
      }
    } else if (enteringShortcut) {
      hint = 'Shortcut';
    }

    const layerChange =
      currNode >= 0 && fromNode >= 0 && graph.layer[currNode] !== graph.layer[fromNode];
    const isStepTunnel = Boolean(
      (currNode >= 0 && graph.isTunnel[currNode]) || (nextNode >= 0 && graph.isTunnel[nextNode])
    );
    const isStepBridge = Boolean(
      (currNode >= 0 && graph.layer[currNode] > 0) || (nextNode >= 0 && graph.layer[nextNode] > 0)
    );

    const prevElev = pts[Math.max(0, i - 2)].y;
    const aheadElev = pts[Math.min(pts.length - 1, i + 3)].y;
    const elevDelta = aheadElev - prevElev;
    const elevationDeltaM = Math.abs(elevDelta) >= 5 ? Math.round(elevDelta) : undefined;

    if (!hint) {
      if (isStepTunnel) hint = 'Tunnel';
      else if (layerChange) {
        if (elevDelta > 3.5) hint = 'Bridge Ramp';
        else if (elevDelta < -3.5) hint = 'Descent Ramp';
        else if (currNode >= 0 && graph.layer[currNode] > 0) hint = 'Overpass';
      } else if (nextCls === 'car_park') {
        hint = 'Car Park Ramp';
      }
    }

    const isHighwayManeuver =
      type === 'exit_left' ||
      type === 'exit_right' ||
      type === 'merge_left' ||
      type === 'merge_right' ||
      type === 'fork_left' ||
      type === 'fork_right';

    const isMajorTurn =
      type === 'left' ||
      type === 'right' ||
      type === 'sharp_left' ||
      type === 'sharp_right' ||
      type === 'uturn';

    const isSlightAtJunction =
      (type === 'slight_left' || type === 'slight_right') && (streetChanged || enteringShortcut);

    if (isHighwayManeuver || isMajorTurn || isSlightAtJunction || enteringShortcut) {
      const sameRoadWindingCurve = !isRealJunction && !streetChanged && fromCls === nextCls && !layerChange;

      // Suppress switchback chatter on winding mountain passes unless it is a true tight hairpin (>92 deg)
      if (!isHighwayManeuver && !enteringShortcut && sameRoadWindingCurve) {
        if (Math.abs(angleDeg) < 92 || dist - lastStepDist < 140) continue;
      }

      // Suppress gentle/repeated curve steps on the exact same named street
      if (!isHighwayManeuver && !enteringShortcut && !streetChanged && Math.abs(angleDeg) < 62) {
        continue;
      }

      // Suppress repeated "Take shortcut ahead" after passing a tiny cross-street quad
      if (enteringShortcut && !exitingHighway && type === 'straight' && dist - lastShortcutDist < 750) {
        continue;
      }

      const minSpacing = isHighwayManeuver ? 45 : isMajorTurn ? 40 : 60;
      if (dist - lastStepDist < minSpacing && steps.length > 0 && !isHighwayManeuver) continue;

      let instruction: string;
      if (sameRoadWindingCurve && Math.abs(angleDeg) >= 112) {
        const hasNamed = street && street !== 'Road';
        instruction = `Hairpin ${angleDeg < 0 ? 'left' : 'right'}${hasNamed ? ` on ${street}` : ''}`;
      } else if (enteringShortcut && !exitingHighway) {
        instruction =
          type === 'straight'
            ? 'Take shortcut ahead'
            : `Take shortcut ${angleDeg < 0 ? 'left' : 'right'}`;
      } else {
        instruction = formatManeuverVerb(type, street, headingLabel);
      }

      if (instruction === lastInstruction && dist - lastStepDist < 220) continue;

      const incomingAngleRad = Math.atan2(v1z, v1x);
      const outgoingAngleRad = Math.atan2(v2z, v2x);
      const branchAnglesRad = collectDivergingBranchAngles(
        graph,
        currNode,
        fromNode,
        nextNode,
        incomingAngleRad,
        outgoingAngleRad
      );

      steps.push({
        type,
        instruction,
        streetName: street === 'Road' ? 'Local Road' : street,
        hint,
        x: curr.x,
        y: curr.y,
        z: curr.z,
        distanceFromStartM: dist,
        outgoingAngleRad,
        incomingAngleRad,
        branchAnglesRad,
        elevationDeltaM,
        isTunnel: isStepTunnel,
        isBridge: isStepBridge,
        isComplexJunction: Boolean(
          isHighwayManeuver || (branchAnglesRad && branchAnglesRad.length >= 2) || layerChange
        ),
      });

      lastStepDist = dist;
      if (enteringShortcut) lastShortcutDist = dist;
      if (street !== 'Road') lastStreet = street;
      lastInstruction = instruction;
    }
  }

  const totalDist = cumDist[cumDist.length - 1] ?? 0;
  const lastPt = pts.length >= 2 ? pts[pts.length - 2] : pts[0];
  const arriveAng = lastPt ? Math.atan2(destination.z - lastPt.z, destination.x - lastPt.x) : 0;
  steps.push({
    type: 'arrive',
    instruction: `Arrive at ${destination.name}`,
    streetName: destination.name,
    x: destination.x,
    y: destination.y,
    z: destination.z,
    distanceFromStartM: totalDist,
    outgoingAngleRad: arriveAng,
    incomingAngleRad: arriveAng,
  });

  return steps;
}

export function findFastestRoute(
  startX: number,
  startZ: number,
  startY: number | undefined,
  destination: RouteDestination,
  options?: RouteOptions
): ComputedRoute | null {
  const graph = getRoadGraph();
  const allowShortcuts = options?.allowShortcuts !== false;
  const startNode = snapToRoadNode(
    graph,
    startX,
    startZ,
    startY,
    true,
    options?.headingDeg,
    options?.speedMps
  );
  const goalNode = snapToRoadNode(graph, destination.x, destination.z, destination.y, true);

  if (startNode === -1 || goalNode === -1) return null;

  const gScore = astarGScore;
  const cameFrom = astarCameFrom;
  const closed = astarClosed;
  gScore.fill(Infinity);
  cameFrom.fill(-1);
  closed.fill(0);

  const goalX = graph.cx[goalNode];
  const goalZ = graph.cz[goalNode];

  const hasMovingHeading =
    typeof options?.headingDeg === 'number' && (options?.speedMps ?? 0) > 8;
  const moveRad = hasMovingHeading ? (options!.headingDeg! * Math.PI) / 180 : 0;
  const moveUx = hasMovingHeading ? Math.sin(moveRad) : 0;
  const moveUz = hasMovingHeading ? -Math.cos(moveRad) : 0;

  gScore[startNode] = 0;
  const open = astarHeap;
  open.clear();
  open.push(startNode, Math.hypot(goalX - graph.cx[startNode], goalZ - graph.cz[startNode]));

  let found = false;
  while (open.size > 0) {
    const curr = open.pop();
    if (curr === goalNode) {
      found = true;
      break;
    }
    if (closed[curr]) continue;
    closed[curr] = 1;

    const edges = graph.adj[curr];
    const currG = gScore[curr];
    for (let i = 0; i < edges.length; i++) {
      const e = edges[i];
      if (closed[e.to]) continue;
      const shortcutPenalty =
        !allowShortcuts && (graph.cls[curr] === 'shortcut' || graph.cls[e.to] === 'shortcut')
          ? 4.5
          : 1.0;

      // Discourage immediate U-turn against live high-speed travel vector at startNode
      let startReversePenalty = 0;
      if (curr === startNode && hasMovingHeading) {
        const edx = graph.cx[e.to] - graph.cx[startNode];
        const edz = graph.cz[e.to] - graph.cz[startNode];
        const eLen = Math.hypot(edx, edz);
        if (eLen > 1 && (edx * moveUx + edz * moveUz) / eLen < -0.35) {
          startReversePenalty = 65;
        }
      }

      const tentativeG = currG + e.cost * shortcutPenalty + startReversePenalty;
      if (tentativeG < gScore[e.to]) {
        cameFrom[e.to] = curr;
        gScore[e.to] = tentativeG;
        const h = Math.hypot(goalX - graph.cx[e.to], goalZ - graph.cz[e.to]);
        open.push(e.to, tentativeG + h);
      }
    }
  }

  if (!found) return null;

  const nodeChain: number[] = [];
  let trace = goalNode;
  while (trace !== -1) {
    nodeChain.push(trace);
    if (trace === startNode) break;
    trace = cameFrom[trace];
  }
  nodeChain.reverse();

  const rawPoints: RawRoutePoint[] = [];
  const startSnapX = graph.cx[startNode];
  const startSnapY = graph.cy[startNode];
  const startSnapZ = graph.cz[startNode];
  const endSnapX = graph.cx[goalNode];
  const endSnapY = graph.cy[goalNode];
  const endSnapZ = graph.cz[goalNode];

  const startElev = typeof startY === 'number' ? startY : startSnapY;
  rawPoints.push({
    x: startX,
    y: startElev,
    z: startZ,
    nodeIdx: startNode,
    prevNodeIdx: -1,
    layer: graph.layer[startNode],
    isTunnel: Boolean(graph.isTunnel[startNode]),
    keep: true,
  });

  if (Math.hypot(startX - startSnapX, startZ - startSnapZ) >= 60) {
    rawPoints.push({
      x: startSnapX,
      y: startSnapY,
      z: startSnapZ,
      nodeIdx: startNode,
      prevNodeIdx: -1,
      layer: graph.layer[startNode],
      isTunnel: Boolean(graph.isTunnel[startNode]),
      keep: true,
    });
  }

  let estTimeSec = 0;
  for (let i = 0; i < nodeChain.length - 1; i++) {
    const u = nodeChain[i];
    const v = nodeChain[i + 1];
    const edge = graph.adj[u].find((e) => e.to === v);
    const streetChanged = graph.streetRef[u] !== graph.streetRef[v] || graph.cls[u] !== graph.cls[v];
    const isForkNode = graph.adj[u].length >= 3 || graph.adj[v].length >= 3;
    const isLayerTransition = graph.layer[u] !== graph.layer[v] || graph.isTunnel[u] !== graph.isTunnel[v];
    const keep = streetChanged || isForkNode || isLayerTransition;

    if (edge) {
      rawPoints.push({
        x: edge.mx,
        y: edge.my,
        z: edge.mz,
        nodeIdx: v,
        prevNodeIdx: u,
        layer: Math.max(graph.layer[u], graph.layer[v]),
        isTunnel: Boolean(graph.isTunnel[u] && graph.isTunnel[v]),
        keep,
      });
      estTimeSec += edge.timeSec;
    } else {
      rawPoints.push({
        x: graph.cx[v],
        y: graph.cy[v],
        z: graph.cz[v],
        nodeIdx: v,
        prevNodeIdx: u,
        layer: graph.layer[v],
        isTunnel: Boolean(graph.isTunnel[v]),
        keep,
      });
    }
  }

  if (Math.hypot(destination.x - endSnapX, destination.z - endSnapZ) > 12) {
    rawPoints.push({
      x: endSnapX,
      y: endSnapY,
      z: endSnapZ,
      nodeIdx: goalNode,
      prevNodeIdx: nodeChain.length >= 2 ? nodeChain[nodeChain.length - 2] : -1,
      layer: graph.layer[goalNode],
      isTunnel: Boolean(graph.isTunnel[goalNode]),
      keep: true,
    });
  }

  const destElev = typeof destination.y === 'number' ? destination.y : endSnapY;
  rawPoints.push({
    x: destination.x,
    y: destElev,
    z: destination.z,
    nodeIdx: goalNode,
    prevNodeIdx: -1,
    layer: graph.layer[goalNode],
    isTunnel: Boolean(graph.isTunnel[goalNode]),
    keep: true,
  });

  const simplified = simplifyPolyline(rawPoints, 2.0);
  let totalDistanceM = 0;
  for (let i = 1; i < simplified.length; i++) {
    totalDistanceM += Math.hypot(
      simplified[i].x - simplified[i - 1].x,
      simplified[i].z - simplified[i - 1].z
    );
  }

  if (estTimeSec <= 0) {
    estTimeSec = totalDistanceM / 42;
  }

  const steps = buildRouteSteps(graph, simplified, destination);

  return {
    points: simplified.map(({ x, y, z, layer: l, isTunnel: t }) => ({
      x,
      y,
      z,
      layer: l,
      isTunnel: t,
    })),
    totalDistanceM,
    estimatedSeconds: Math.max(1, Math.round(estTimeSec)),
    steps,
    destination,
    snappedStart: { x: startSnapX, y: startSnapY, z: startSnapZ },
    snappedEnd: { x: endSnapX, y: endSnapY, z: endSnapZ },
  };
}

export function computeRouteProgress(
  route: ComputedRoute,
  carX: number,
  carZ: number,
  speedMps: number,
  carY?: number
): RouteProgress {
  const pts = route.points;
  const distToDestXZ = Math.hypot(route.destination.x - carX, route.destination.z - carZ);
  const destVerticalDiff =
    typeof carY === 'number' && typeof route.destination.y === 'number'
      ? Math.abs(carY - route.destination.y)
      : 0;
  const arrived = distToDestXZ <= 38 && destVerticalDiff <= 14;

  if (pts.length < 2) {
    const lastStepIndex = Math.max(0, route.steps.length - 1);
    const lastStep = route.steps[lastStepIndex];
    const isOffVert = destVerticalDiff > 6.5;
    return {
      remainingDistanceM: distToDestXZ,
      traveledDistanceM: 0,
      progressFraction: arrived ? 1 : 0,
      estimatedSeconds: Math.round(distToDestXZ / Math.max(speedMps, 42)),
      distanceToNextStepM: distToDestXZ,
      nextStep: lastStep,
      nextStepIndex: lastStepIndex,
      followingStep: null,
      distanceToRouteM: isOffVert ? Math.max(distToDestXZ, destVerticalDiff * 12) : distToDestXZ,
      isOffRouteVertically: isOffVert,
      currentLayer: pts[0]?.layer ?? 0,
      inTunnel: Boolean(pts[0]?.isTunnel),
      arrived,
    };
  }

  // Project car position onto closest 3D-disambiguated route segment
  let bestScoreSq = Infinity;
  let bestDXZSq = Infinity;
  let bestDy = 0;
  let bestLayer = 0;
  let bestTunnel = false;
  let traveledM = 0;
  let runningM = 0;

  for (let i = 0; i < pts.length - 1; i++) {
    const ax = pts[i].x;
    const ay = pts[i].y;
    const az = pts[i].z;
    const bx = pts[i + 1].x;
    const by = pts[i + 1].y;
    const bz = pts[i + 1].z;
    const dx = bx - ax;
    const dz = bz - az;
    const segLenSq = dx * dx + dz * dz;
    const segLen = Math.sqrt(segLenSq);
    const t =
      segLenSq > 1e-6
        ? Math.max(0, Math.min(1, ((carX - ax) * dx + (carZ - az) * dz) / segLenSq))
        : 0;
    const px = ax + t * dx;
    const pz = az + t * dz;
    const py = ay + t * (by - ay);
    const dXZSq = (carX - px) * (carX - px) + (carZ - pz) * (carZ - pz);
    const dy = typeof carY === 'number' ? Math.abs(carY - py) : 0;

    // Heavily penalize mismatched vertical decks so driving under a bridge never snaps onto it
    const scoreSq = dXZSq + (dy > 5.5 ? dy * dy * 144 : dy * dy * 4);
    if (scoreSq < bestScoreSq) {
      bestScoreSq = scoreSq;
      bestDXZSq = dXZSq;
      bestDy = dy;
      bestLayer = t > 0.5 ? (pts[i + 1].layer ?? 0) : (pts[i].layer ?? 0);
      bestTunnel = Boolean(t > 0.5 ? pts[i + 1].isTunnel : pts[i].isTunnel);
      traveledM = runningM + t * segLen;
    }
    runningM += segLen;
  }

  const bestDistXZ = Math.sqrt(bestDXZSq);

  // Vertical separation > 6.5m means the car dropped off or drove under an elevated route deck
  const isOffRouteVertically = bestDy > 6.5;
  const distanceToRouteM = isOffRouteVertically
    ? Math.max(bestDistXZ, bestDy * 12)
    : bestDistXZ;

  const remainingDistanceM = Math.max(0, route.totalDistanceM - traveledM);
  const progressFraction =
    arrived ? 1 : route.totalDistanceM > 1 ? Math.min(1, Math.max(0, traveledM / route.totalDistanceM)) : 0;
  const ratio = route.totalDistanceM > 1 ? remainingDistanceM / route.totalDistanceM : 0;
  const paceMps = speedMps > 12 ? speedMps * 0.8 + 42 * 0.2 : 42;
  const estimatedSeconds = arrived
    ? 0
    : Math.max(
        1,
        Math.round(Math.min(route.estimatedSeconds * ratio * 1.15, remainingDistanceM / paceMps))
      );

  let nextStepIndex = Math.max(0, route.steps.length - 1);
  let nextStep = route.steps[nextStepIndex];
  for (let i = 0; i < route.steps.length; i++) {
    if (route.steps[i].distanceFromStartM > traveledM + 14) {
      nextStep = route.steps[i];
      nextStepIndex = i;
      break;
    }
  }

  const followingStep =
    nextStepIndex + 1 < route.steps.length ? route.steps[nextStepIndex + 1] : null;

  const distanceToNextStepM = arrived
    ? 0
    : Math.max(0, nextStep.distanceFromStartM - traveledM);

  return {
    remainingDistanceM,
    traveledDistanceM: traveledM,
    progressFraction,
    estimatedSeconds,
    distanceToNextStepM,
    nextStep,
    nextStepIndex,
    followingStep,
    distanceToRouteM,
    isOffRouteVertically,
    currentLayer: bestLayer,
    inTunnel: bestTunnel,
    arrived,
  };
}

export function formatRouteDistance(meters: number, unit: SpeedUnit): string {
  if (unit === 'mph') {
    const feet = meters * 3.28084;
    if (feet < 950) {
      return `${Math.max(10, Math.round(feet / 25) * 25)} ft`;
    }
    const miles = meters / 1609.344;
    return miles >= 10 ? `${miles.toFixed(1)} mi` : `${miles.toFixed(2)} mi`;
  }
  if (meters < 950) {
    return `${Math.max(10, Math.round(meters / 10) * 10)} m`;
  }
  return `${(meters / 1000).toFixed(2)} km`;
}

export function formatEta(seconds: number): string {
  if (seconds <= 0) return 'Arrived';
  if (seconds < 60) return `${seconds} sec`;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (mins >= 5 || secs < 15) return `${mins} min`;
  return `${mins} min ${secs} s`;
}
