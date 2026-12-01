import { DISTRICTS, DISTRICT_LABELS } from '../data/paradiseBasemap';
import {
  JUNCTION_STREETS,
  ROAD_SECTION_COUNT,
  ROAD_SECTION_DATA,
  ROAD_SECTION_STRIDE,
  STREET_NAMES,
} from '../data/paradiseRoadData';
import { DistrictId, RoadClass, RoadLookupResult } from '../types/navigation';

const CLS_LIST: RoadClass[] = ['street', 'arterial', 'highway', 'shortcut', 'car_park', 'offroad'];
const CELL_SIZE = 140;

interface SpatialSectionEntry {
  idx: number;
  cx: number;
  cz: number;
  y: number;
  cls: RoadClass;
  isTunnel: boolean;
  streetRef: number;
}

const spatialGrid = new Map<string, SpatialSectionEntry[]>();

(function buildSpatialIndex() {
  for (let i = 0; i < ROAD_SECTION_COUNT; i++) {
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
    const y = ROAD_SECTION_DATA[o + 8];
    const meta = ROAD_SECTION_DATA[o + 9];
    const cls = CLS_LIST[(meta >> 4) & 7] ?? 'street';
    const isTunnel = Boolean((meta >> 9) & 1);
    const streetRef = ROAD_SECTION_DATA[o + 10];

    const key = `${Math.floor(cx / CELL_SIZE)},${Math.floor(cz / CELL_SIZE)}`;
    let bucket = spatialGrid.get(key);
    if (!bucket) {
      bucket = [];
      spatialGrid.set(key, bucket);
    }
    bucket.push({ idx: i, cx, cz, y, cls, isTunnel, streetRef });
  }
})();

export function ptSegDistSq(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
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

export function distanceToRoadQuad(px: number, pz: number, quadIdx: number): number {
  const o = quadIdx * ROAD_SECTION_STRIDE;
  let pos = 0;
  let neg = 0;
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) & 3;
    const xi = ROAD_SECTION_DATA[o + i * 2];
    const zi = ROAD_SECTION_DATA[o + i * 2 + 1];
    const xj = ROAD_SECTION_DATA[o + j * 2];
    const zj = ROAD_SECTION_DATA[o + j * 2 + 1];
    const cross = (xj - xi) * (pz - zi) - (zj - zi) * (px - xi);
    if (cross > 0) pos++;
    else if (cross < 0) neg++;
  }
  if (pos === 0 || neg === 0) return 0;

  let minSq = Infinity;
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) & 3;
    const dSq = ptSegDistSq(
      px,
      pz,
      ROAD_SECTION_DATA[o + i * 2],
      ROAD_SECTION_DATA[o + i * 2 + 1],
      ROAD_SECTION_DATA[o + j * 2],
      ROAD_SECTION_DATA[o + j * 2 + 1]
    );
    if (dSq < minSq) minSq = dSq;
  }
  return Math.sqrt(minSq);
}

export function resolveDistrictAt(x: number, z: number): DistrictId {
  for (const d of DISTRICTS) {
    const poly = d.polygon;
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, zi] = poly[i];
      const [xj, zj] = poly[j];
      if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-9) + xi) {
        inside = !inside;
      }
    }
    if (inside) return d.id;
  }
  if (x > 1300 && z < -1250) return 'palm_bay';
  if (x > 700 && z < 350) return 'downtown';
  if (z >= 350 && x > -1750) return 'harbor_town';
  if (x > -1750 && z > -2200) return 'silver_lake';
  return 'white_mountain';
}

function resolveStreetName(
  streetRef: number,
  cls: RoadClass,
  isTunnel: boolean,
  x: number,
  z: number
): string {
  if (streetRef >= 0 && streetRef < STREET_NAMES.length) {
    return STREET_NAMES[streetRef];
  }
  if (streetRef >= 15000 && JUNCTION_STREETS[streetRef]) {
    return JUNCTION_STREETS[streetRef];
  }
  if (cls === 'car_park') return 'Multi-Level Car Park';
  if (cls === 'offroad') {
    if (x >= -2450 && x <= -1750 && z >= 380 && z <= 1080) return 'Lone Peaks Quarry';
    if (x >= -1250 && x <= -930 && z >= -1600 && z <= -1120) return 'Lone Peaks Stock Car Track';
    if (x >= -2720 && x <= -2220 && z >= 1660 && z <= 2140) return 'South Mountain Dirt Loop';
    if (x >= -2960 && x <= -2560 && z >= -260 && z <= 140) return 'The Airfield';
    return 'Off-Road Track';
  }
  if (isTunnel) return 'Underground Tunnel';
  if (cls === 'shortcut') return 'Shortcut / Rail Corridor';
  return 'Unlisted Paved Road';
}

function findBestInRadius(
  gx: number,
  gz: number,
  x: number,
  z: number,
  y: number | undefined,
  radius: number
): { entry: SpatialSectionEntry; dist2D: number } | null {
  let bestEntry: SpatialSectionEntry | null = null;
  let bestScore = Infinity;
  let bestDist2D = Infinity;

  for (let dx = -radius; dx <= radius; dx++) {
    for (let dz = -radius; dz <= radius; dz++) {
      const list = spatialGrid.get(`${gx + dx},${gz + dz}`);
      if (!list) continue;
      for (let k = 0; k < list.length; k++) {
        const entry = list[k];
        const quadDist = distanceToRoadQuad(x, z, entry.idx);
        const centroidDist = Math.hypot(entry.cx - x, entry.cz - z);
        const dy = typeof y === 'number' ? Math.abs(entry.y - y) * 9.0 : 0;
        const score = quadDist + dy + centroidDist * 0.04;
        if (score < bestScore) {
          bestScore = score;
          bestDist2D = quadDist;
          bestEntry = entry;
        }
      }
    }
  }

  return bestEntry ? { entry: bestEntry, dist2D: bestDist2D } : null;
}

export function lookupRoadAt(x: number, z: number, y?: number): RoadLookupResult {
  const gx = Math.floor(x / CELL_SIZE);
  const gz = Math.floor(z / CELL_SIZE);

  let match = findBestInRadius(gx, gz, x, z, y, 1);
  if (!match || match.dist2D >= 80) {
    const wide = findBestInRadius(gx, gz, x, z, y, 3);
    if (wide && (!match || wide.dist2D + 0.01 < match.dist2D)) {
      match = wide;
    }
  }

  const districtId = resolveDistrictAt(x, z);
  const districtName = DISTRICT_LABELS[districtId];

  if (!match) {
    return {
      streetName: districtName,
      districtId,
      districtName,
      roadClass: 'street',
      elevationY: y ?? 0,
      isTunnel: false,
      distanceM: 999,
    };
  }

  const { entry, dist2D } = match;
  return {
    streetName: resolveStreetName(entry.streetRef, entry.cls, entry.isTunnel, entry.cx, entry.cz),
    districtId,
    districtName,
    roadClass: entry.cls,
    elevationY: entry.y,
    isTunnel: entry.isTunnel,
    distanceM: dist2D,
  };
}

export function formatCardinalHeading(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const norm = ((deg % 360) + 360) % 360;
  return dirs[Math.round(norm / 45) % 8];
}
