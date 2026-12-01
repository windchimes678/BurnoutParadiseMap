import {
  JUNCTION_STREETS,
  ROAD_SECTION_COUNT,
  ROAD_SECTION_DATA,
  ROAD_SECTION_STRIDE,
  STREET_NAMES,
} from '../data/paradiseRoadData';
import {
  ComputedRoute,
  RoadClass,
  RouteDestination,
  RouteManeuverType,
  RouteProgress,
  RouteStep,
  SpeedUnit,
} from '../types/navigation';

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
  streetRef: Int32Array;
  inMainComp: Uint8Array;
  adj: GraphEdge[][];
  snapGrid: Map<string, number[]>;
}

const SNAP_CELL_SIZE = 140;
let cachedGraph: RoadGraph | null = null;

function ptSegDistSq(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  if (len2 < 1e-6) {
    const ex = px - ax;
    const ez = pz - az;
    return ex * ex + ez * ez;
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2));
  const rx = px - (ax + t * dx);
  const rz = pz - (az + t * dz);
  return rx * rx + rz * rz;
}

function segSegDist(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  dx: number,
  dz: number
): number {
  const d2 = Math.min(
    ptSegDistSq(ax, az, cx, cz, dx, dz),
    ptSegDistSq(bx, bz, cx, cz, dx, dz),
    ptSegDistSq(cx, cz, ax, az, bx, bz),
    ptSegDistSq(dx, dz, ax, az, bx, bz)
  );
  return Math.sqrt(d2);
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
  const streetRef = new Int32Array(ROAD_SECTION_COUNT);
  const adj: GraphEdge[][] = Array.from({ length: ROAD_SECTION_COUNT }, () => []);
  const snapGrid = new Map<string, number[]>();

  interface PortalEntry {
    i: number;
    ax: number;
    az: number;
    bx: number;
    bz: number;
    mx: number;
    mz: number;
    y: number;
  }

  const portalGrid = new Map<string, PortalEntry[]>();
  const PORTAL_CELL = 40;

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

    const seam = meta & 0x0f;
    const roadCls = CLS_LIST[(meta >> 4) & 7] ?? 'street';

    cx[i] = (x0 + x1 + x2 + x3) * 0.25;
    cy[i] = y;
    cz[i] = (z0 + z1 + z2 + z3) * 0.25;
    cls[i] = roadCls;
    streetRef[i] = ROAD_SECTION_DATA[o + 10];

    const sx = Math.floor(cx[i] / SNAP_CELL_SIZE);
    const sz = Math.floor(cz[i] / SNAP_CELL_SIZE);
    const sKey = `${sx},${sz}`;
    let sBucket = snapGrid.get(sKey);
    if (!sBucket) {
      sBucket = [];
      snapGrid.set(sKey, sBucket);
    }
    sBucket.push(i);

    const vx = [x0, x1, x2, x3];
    const vz = [z0, z1, z2, z3];

    for (let k = 0; k < 4; k++) {
      if ((seam & (1 << k)) === 0) continue;
      const nk = (k + 1) & 3;
      const ax = vx[k];
      const az = vz[k];
      const bx = vx[nk];
      const bz = vz[nk];
      const mx = (ax + bx) * 0.5;
      const mz = (az + bz) * 0.5;

      const gx = Math.floor(mx / PORTAL_CELL);
      const gz = Math.floor(mz / PORTAL_CELL);

      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          const list = portalGrid.get(`${gx + dx},${gz + dz}`);
          if (!list) continue;
          for (let p = 0; p < list.length; p++) {
            const other = list[p];
            if (other.i === i) continue;
            if (Math.abs(other.y - y) > 15) continue;
            if (segSegDist(ax, az, bx, bz, other.ax, other.az, other.bx, other.bz) < 3.0) {
              const j = other.i;
              // Avoid duplicate edges between same pair
              if (adj[i].some((e) => e.to === j)) continue;

              const emx = (mx + other.mx) * 0.5;
              const emz = (mz + other.mz) * 0.5;
              const distM =
                Math.hypot(emx - cx[i], emz - cz[i]) + Math.hypot(cx[j] - emx, cz[j] - emz);

              const fA = CLASS_COST_FACTOR[roadCls];
              const fB = CLASS_COST_FACTOR[cls[j]];
              const avgFactor = (fA + fB) * 0.5;
              const avgSpeed = (CLASS_SPEED_MPS[roadCls] + CLASS_SPEED_MPS[cls[j]]) * 0.5;

              const cost = distM * avgFactor;
              const timeSec = distM / avgSpeed;

              adj[i].push({ to: j, mx: emx, mz: emz, distM, cost, timeSec });
              adj[j].push({ to: i, mx: emx, mz: emz, distM, cost, timeSec });
            }
          }
        }
      }

      const pKey = `${gx},${gz}`;
      let pBucket = portalGrid.get(pKey);
      if (!pBucket) {
        pBucket = [];
        portalGrid.set(pKey, pBucket);
      }
      pBucket.push({ i, ax, az, bx, bz, mx, mz, y });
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

  cachedGraph = { cx, cy, cz, cls, streetRef, inMainComp, adj, snapGrid };
  return cachedGraph;
}

function snapToRoadNode(
  graph: RoadGraph,
  x: number,
  z: number,
  y?: number,
  requireMainComp = true
): number {
  const gx = Math.floor(x / SNAP_CELL_SIZE);
  const gz = Math.floor(z / SNAP_CELL_SIZE);

  let bestNode = -1;
  let bestScore = Infinity;

  for (const radius of [2, 5, 10]) {
    for (let dx = -radius; dx <= radius; dx++) {
      for (let dz = -radius; dz <= radius; dz++) {
        const bucket = graph.snapGrid.get(`${gx + dx},${gz + dz}`);
        if (!bucket) continue;
        for (let k = 0; k < bucket.length; k++) {
          const idx = bucket[k];
          if (requireMainComp && !graph.inMainComp[idx]) continue;
          const d2d = Math.hypot(graph.cx[idx] - x, graph.cz[idx] - z);
          const dy = typeof y === 'number' ? Math.abs(graph.cy[idx] - y) * 2.2 : 0;
          const score = d2d + dy;
          if (score < bestScore) {
            bestScore = score;
            bestNode = idx;
          }
        }
      }
    }
    if (bestNode !== -1 && bestScore < radius * SNAP_CELL_SIZE) break;
  }

  if (bestNode !== -1) return bestNode;

  // Global fallback scan
  for (let i = 0; i < ROAD_SECTION_COUNT; i++) {
    if (requireMainComp && !graph.inMainComp[i]) continue;
    const d2d = Math.hypot(graph.cx[i] - x, graph.cz[i] - z);
    const dy = typeof y === 'number' ? Math.abs(graph.cy[i] - y) * 2.2 : 0;
    const score = d2d + dy;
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

function simplifyPolyline(
  pts: Array<{ x: number; z: number; nodeIdx: number }>,
  toleranceM: number
): Array<{ x: number; z: number; nodeIdx: number }> {
  if (pts.length <= 2) return pts;
  const out: Array<{ x: number; z: number; nodeIdx: number }> = [pts[0]];
  let anchor = pts[0];

  for (let i = 1; i < pts.length - 1; i++) {
    const curr = pts[i];
    const next = pts[i + 1];
    const d2 = ptSegDistSq(curr.x, curr.z, anchor.x, anchor.z, next.x, next.z);
    if (d2 > toleranceM * toleranceM) {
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

function formatManeuverVerb(type: RouteManeuverType, street: string): string {
  const hasNamedStreet = street && street !== 'Road';
  const onto = hasNamedStreet ? ` onto ${street}` : '';
  const on = hasNamedStreet ? ` on ${street}` : '';
  switch (type) {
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
  pts: Array<{ x: number; z: number; nodeIdx: number }>,
  destination: RouteDestination
): RouteStep[] {
  const steps: RouteStep[] = [];
  const cumDist: number[] = [0];
  for (let i = 1; i < pts.length; i++) {
    cumDist.push(cumDist[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
  }

  let lastStepDist = -100;
  let lastStreet = '';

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
    if (len1 < 6 || len2 < 6) continue;

    // Cross and dot in XZ plane (screen-space clockwise = right turn)
    const cross = (v1x * v2z - v1z * v2x) / (len1 * len2);
    const dot = (v1x * v2x + v1z * v2z) / (len1 * len2);
    const angleDeg = (Math.atan2(cross, dot) * 180) / Math.PI;
    const type = classifyTurn(angleDeg);

    const lookIdx = Math.min(i + 1, pts.length - 1);
    const refNode = pts[lookIdx].nodeIdx >= 0 ? pts[lookIdx].nodeIdx : curr.nodeIdx;
    const street =
      refNode >= 0
        ? resolveSectionStreetName(graph.streetRef[refNode], graph.cls[refNode])
        : 'Road';

    const dist = cumDist[i];
    const streetChanged = street !== 'Road' && street !== lastStreet;
    const isHighwayChange =
      refNode >= 0 && graph.cls[refNode] === 'highway' && streetChanged && street.startsWith('I-88');

    const isMajorTurn =
      type === 'left' ||
      type === 'right' ||
      type === 'sharp_left' ||
      type === 'sharp_right' ||
      type === 'uturn';
    const isSlightAtJunction =
      (type === 'slight_left' || type === 'slight_right') && streetChanged;

    if (isMajorTurn || isSlightAtJunction || isHighwayChange) {
      if (dist - lastStepDist < 42 && !isMajorTurn) continue;
      if (dist - lastStepDist < 28 && steps.length > 0) continue;

      const labelType = type === 'straight' ? 'straight' : type;
      steps.push({
        type: labelType,
        instruction: formatManeuverVerb(labelType, street),
        streetName: street === 'Road' ? 'Local Road' : street,
        x: curr.x,
        z: curr.z,
        distanceFromStartM: dist,
      });
      lastStepDist = dist;
      lastStreet = street;
    }
  }

  const totalDist = cumDist[cumDist.length - 1] ?? 0;
  steps.push({
    type: 'arrive',
    instruction: `Arrive at ${destination.name}`,
    streetName: destination.name,
    x: destination.x,
    z: destination.z,
    distanceFromStartM: totalDist,
  });

  return steps;
}

export function findFastestRoute(
  startX: number,
  startZ: number,
  startY: number | undefined,
  destination: RouteDestination
): ComputedRoute | null {
  const graph = getRoadGraph();
  const startNode = snapToRoadNode(graph, startX, startZ, startY, true);
  const goalNode = snapToRoadNode(graph, destination.x, destination.z, destination.y, true);

  if (startNode === -1 || goalNode === -1) return null;

  const gScore = new Float64Array(ROAD_SECTION_COUNT).fill(Infinity);
  const cameFrom = new Int32Array(ROAD_SECTION_COUNT).fill(-1);
  const closed = new Uint8Array(ROAD_SECTION_COUNT);

  const goalX = graph.cx[goalNode];
  const goalZ = graph.cz[goalNode];

  gScore[startNode] = 0;
  const open = new MinHeap();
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
      const tentativeG = currG + e.cost;
      if (tentativeG < gScore[e.to]) {
        cameFrom[e.to] = curr;
        gScore[e.to] = tentativeG;
        const h = Math.hypot(goalX - graph.cx[e.to], goalZ - graph.cz[e.to]);
        open.push(e.to, tentativeG + h);
      }
    }
  }

  if (!found) return null;

  // Reconstruct node chain
  const nodeChain: number[] = [];
  let trace = goalNode;
  while (trace !== -1) {
    nodeChain.push(trace);
    if (trace === startNode) break;
    trace = cameFrom[trace];
  }
  nodeChain.reverse();

  const rawPoints: Array<{ x: number; z: number; nodeIdx: number }> = [];
  const startSnapX = graph.cx[startNode];
  const startSnapZ = graph.cz[startNode];
  const endSnapX = graph.cx[goalNode];
  const endSnapZ = graph.cz[goalNode];

  // If the car is already within 30m of the start quad, start directly from car position
  if (Math.hypot(startX - startSnapX, startZ - startSnapZ) < 60) {
    rawPoints.push({ x: startX, z: startZ, nodeIdx: startNode });
  } else {
    rawPoints.push({ x: startX, z: startZ, nodeIdx: startNode });
    rawPoints.push({ x: startSnapX, z: startSnapZ, nodeIdx: startNode });
  }

  let estTimeSec = 0;
  for (let i = 0; i < nodeChain.length - 1; i++) {
    const u = nodeChain[i];
    const v = nodeChain[i + 1];
    const edge = graph.adj[u].find((e) => e.to === v);
    if (edge) {
      rawPoints.push({ x: edge.mx, z: edge.mz, nodeIdx: v });
      estTimeSec += edge.timeSec;
    } else {
      rawPoints.push({ x: graph.cx[v], z: graph.cz[v], nodeIdx: v });
    }
  }

  if (Math.hypot(destination.x - endSnapX, destination.z - endSnapZ) > 12) {
    rawPoints.push({ x: endSnapX, z: endSnapZ, nodeIdx: goalNode });
  }
  rawPoints.push({ x: destination.x, z: destination.z, nodeIdx: goalNode });

  const simplified = simplifyPolyline(rawPoints, 2.2);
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
    points: simplified.map(({ x, z }) => ({ x, z })),
    totalDistanceM,
    estimatedSeconds: Math.max(1, Math.round(estTimeSec)),
    steps,
    destination,
    snappedStart: { x: startSnapX, z: startSnapZ },
    snappedEnd: { x: endSnapX, z: endSnapZ },
  };
}

export function computeRouteProgress(
  route: ComputedRoute,
  carX: number,
  carZ: number,
  speedMps: number
): RouteProgress {
  const pts = route.points;
  const distToDest = Math.hypot(route.destination.x - carX, route.destination.z - carZ);
  const arrived = distToDest <= 38;

  if (pts.length < 2) {
    const lastStep = route.steps[route.steps.length - 1];
    return {
      remainingDistanceM: distToDest,
      estimatedSeconds: Math.round(distToDest / Math.max(speedMps, 42)),
      distanceToNextStepM: distToDest,
      nextStep: lastStep,
      distanceToRouteM: distToDest,
      arrived,
    };
  }

  // Project car position onto closest route segment
  let bestDistSq = Infinity;
  let traveledM = 0;
  let runningM = 0;

  for (let i = 0; i < pts.length - 1; i++) {
    const ax = pts[i].x;
    const az = pts[i].z;
    const bx = pts[i + 1].x;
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
    const dSq = (carX - px) * (carX - px) + (carZ - pz) * (carZ - pz);
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      traveledM = runningM + t * segLen;
    }
    runningM += segLen;
  }

  const remainingDistanceM = Math.max(0, route.totalDistanceM - traveledM);
  const ratio = route.totalDistanceM > 1 ? remainingDistanceM / route.totalDistanceM : 0;
  const paceMps = speedMps > 12 ? speedMps * 0.8 + 42 * 0.2 : 42;
  const estimatedSeconds = arrived
    ? 0
    : Math.max(1, Math.round(Math.min(route.estimatedSeconds * ratio * 1.15, remainingDistanceM / paceMps)));

  let nextStep = route.steps[route.steps.length - 1];
  for (let i = 0; i < route.steps.length; i++) {
    if (route.steps[i].distanceFromStartM > traveledM + 14) {
      nextStep = route.steps[i];
      break;
    }
  }

  const distanceToNextStepM = arrived
    ? 0
    : Math.max(0, nextStep.distanceFromStartM - traveledM);

  return {
    remainingDistanceM,
    estimatedSeconds,
    distanceToNextStepM,
    nextStep,
    distanceToRouteM: Math.sqrt(bestDistSq),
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
