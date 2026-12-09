import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  GREEN_ZONES,
  MAINLAND_POLYGON,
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
  ROAD_SECTION_COUNT,
  ROAD_SECTION_DATA,
  ROAD_SECTION_STRIDE,
} from '../data/paradiseRoadData';
import { ComputedRoute, DriveTheme, RoadClass } from '../types/navigation';

const CLS_LIST: RoadClass[] = ['street', 'arterial', 'highway', 'shortcut', 'car_park', 'offroad'];
const DRAW_ORDER: RoadClass[] = ['offroad', 'shortcut', 'car_park', 'street', 'arterial', 'highway'];
const CLS_BASE_OFFSET: Record<RoadClass, number> = {
  offroad: -1,
  shortcut: -2,
  car_park: -3,
  street: -4,
  arterial: -5.5,
  highway: -7,
};
const SUB_BUCKET_COUNT = 4;
const SECTOR_GRID = 4;
const SECTOR_COUNT = SECTOR_GRID * SECTOR_GRID;

function getSectorIdx(cx: number, cz: number): number {
  const sx = Math.max(0, Math.min(SECTOR_GRID - 1, Math.floor(((cx + 4800) / 8800) * SECTOR_GRID)));
  const sz = Math.max(0, Math.min(SECTOR_GRID - 1, Math.floor(((cz + 4800) / 7200) * SECTOR_GRID)));
  return sx * SECTOR_GRID + sz;
}

const QUARRY_3D_HEIGHTS = [24, 14, 3, -6];

const PALETTE_3D = {
  light: {
    sky: 0xcbe2fb,
    ocean: 0x9cc7f7,
    coastline: 0x7ab0ee,
    landBase: 0xf0f2f5,
    park: 0xbbe5c1,
    quarryOuter: 0xe6decb,
    quarryInner: 0xd6cab1,
    water: 0x89bcf5,
    dam: 0xcfd5de,
    rail: 0x9ca4b0,
    tunnelFill: 0xdce1e8,
    tunnelCurb: 0x8d96a3,
    pier: 0xa4aebc,
    bridgeEdge: 0x8f9aa9,
    buildingBase: 0xd4dbe4,
    buildingEdge: 0xaab4c2,
    arrowWide: 0xb45309,
    arrowStd: 0x475569,
    routeFill: 0x1a73e8,
    routeCasing: 0x1557b0,
    routeTraveledFill: 0x94a3b8,
    routeTraveledCasing: 0x64748b,
    routeGhost: 0x3b82f6,
    roads: {
      street: { fill: 0xffffff, curb: 0xc1c8d2 },
      arterial: { fill: 0xffffff, curb: 0xadb6c2 },
      highway: { fill: 0xfce088, curb: 0xdf941c },
      shortcut: { fill: 0xe9ecef, curb: 0xb4bbc4 },
      car_park: { fill: 0xe4ebf5, curb: 0x95adcf },
      offroad: { fill: 0xe5dcc4, curb: 0xc0b294 },
    },
  },
  dark: {
    sky: 0x0f2138,
    ocean: 0x0c1b30,
    coastline: 0x1e3f66,
    landBase: 0x1d222b,
    park: 0x1b372e,
    quarryOuter: 0x2d2720,
    quarryInner: 0x211c17,
    water: 0x112743,
    dam: 0x374151,
    rail: 0x434c5e,
    tunnelFill: 0x1a2029,
    tunnelCurb: 0x4d596b,
    pier: 0x323a48,
    bridgeEdge: 0x181e27,
    buildingBase: 0x2e3746,
    buildingEdge: 0x475569,
    arrowWide: 0xfde047,
    arrowStd: 0xcbd5e1,
    routeFill: 0x669df6,
    routeCasing: 0x0b3a75,
    routeTraveledFill: 0x94a3b8,
    routeTraveledCasing: 0x475569,
    routeGhost: 0x60a5fa,
    roads: {
      street: { fill: 0x333c4a, curb: 0x14181e },
      arterial: { fill: 0x414d60, curb: 0x11151b },
      highway: { fill: 0xbd893b, curb: 0x68481a },
      shortcut: { fill: 0x28303b, curb: 0x181d24 },
      car_park: { fill: 0x2e3a4d, curb: 0x17202e },
      offroad: { fill: 0x3b3328, curb: 0x252018 },
    },
  },
} as const;

function pointInPoly2D(x: number, z: number, poly: Array<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-9) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function buildPolygonGeometryXZ(
  polygons: Array<Array<[number, number]>>,
  getY: (x: number, z: number, polyIdx: number) => number
): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  let vertOffset = 0;

  for (let pi = 0; pi < polygons.length; pi++) {
    const poly = polygons[pi];
    if (poly.length < 3) continue;
    const contour = poly.map(([x, z]) => new THREE.Vector2(x, -z));
    const tris = THREE.ShapeUtils.triangulateShape(contour, []);
    if (tris.length === 0) continue;

    for (let i = 0; i < poly.length; i++) {
      const [x, z] = poly[i];
      positions.push(x, getY(x, z, pi), z);
    }
    for (let t = 0; t < tris.length; t++) {
      const [a, b, c] = tris[t];
      // Force +Y upward triangle winding
      const ax = poly[a][0], az = poly[a][1];
      const bx = poly[b][0], bz = poly[b][1];
      const cx = poly[c][0], cz = poly[c][1];
      const crossY = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
      if (crossY <= 0) {
        indices.push(vertOffset + a, vertOffset + b, vertOffset + c);
      } else {
        indices.push(vertOffset + a, vertOffset + c, vertOffset + b);
      }
    }
    vertOffset += poly.length;
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  geom.computeBoundingSphere();
  return geom;
}

interface TerrainMeshData {
  geometry: THREE.BufferGeometry;
  altT: Float32Array;
  parkWeight: Float32Array;
}

function computeTerrainData(): TerrainMeshData {
  const { minX, minZ, step, cols, rows } = TERRAIN_GRID_META;
  const vertCount = cols * rows;
  const insideMask = new Uint8Array(vertCount);
  const roadClampY = new Float32Array(vertCount);
  roadClampY.fill(1e6);

  // 1. Pre-carve terrain grid vertices around every non-tunnel surface / cut road
  // so no 50m terrain triangle ever slices up through canyon or hillside roads.
  for (let i = 0; i < ROAD_SECTION_COUNT; i++) {
    const o = i * ROAD_SECTION_STRIDE;
    const meta = ROAD_SECTION_DATA[o + 9];
    const isTunnel = ((meta >> 9) & 1) === 1;
    if (isTunnel) continue;

    const x0 = ROAD_SECTION_DATA[o];
    const z0 = ROAD_SECTION_DATA[o + 1];
    const x1 = ROAD_SECTION_DATA[o + 2];
    const z1 = ROAD_SECTION_DATA[o + 3];
    const x2 = ROAD_SECTION_DATA[o + 4];
    const z2 = ROAD_SECTION_DATA[o + 5];
    const x3 = ROAD_SECTION_DATA[o + 6];
    const z3 = ROAD_SECTION_DATA[o + 7];
    const flatY = ROAD_SECTION_DATA[o + 8];

    const cOff = i * 5;
    const hasC = cOff + 4 < ROAD_CORNER_Y.length;
    const y0 = hasC ? ROAD_CORNER_Y[cOff] : flatY;
    const y1 = hasC ? ROAD_CORNER_Y[cOff + 1] : flatY;
    const y2 = hasC ? ROAD_CORNER_Y[cOff + 2] : flatY;
    const y3 = hasC ? ROAD_CORNER_Y[cOff + 3] : flatY;
    const minY = Math.min(y0, y1, y2, y3);
    const avgY = (y0 + y1 + y2 + y3) * 0.25;

    const cx = (x0 + x1 + x2 + x3) * 0.25;
    const cz = (z0 + z1 + z2 + z3) * 0.25;
    const rawTerrainCenter = sampleTerrainY(cx, cz);

    // High elevated bridges fly well above terrain valleys -> keep terrain untouched under them.
    if (avgY > rawTerrainCenter + 4.5) continue;

    const pad = 4.0;
    const qMinX = Math.min(x0, x1, x2, x3) - pad;
    const qMaxX = Math.max(x0, x1, x2, x3) + pad;
    const qMinZ = Math.min(z0, z1, z2, z3) - pad;
    const qMaxZ = Math.max(z0, z1, z2, z3) + pad;

    const cStart = Math.max(0, Math.floor((qMinX - minX) / step));
    const cEnd = Math.min(cols - 1, Math.floor((qMaxX - minX) / step) + 1);
    const rStart = Math.max(0, Math.floor((qMinZ - minZ) / step));
    const rEnd = Math.min(rows - 1, Math.floor((qMaxZ - minZ) / step) + 1);

    const targetMaxY = minY - 0.9;
    for (let r = rStart; r <= rEnd; r++) {
      const rowBase = r * cols;
      for (let c = cStart; c <= cEnd; c++) {
        const idx = rowBase + c;
        if (targetMaxY < roadClampY[idx]) {
          roadClampY[idx] = targetMaxY;
        }
      }
    }
  }

  // 2. Clamp terrain beneath all lakes & harbor water bodies so water basins never Z-fight
  const waterAABBs = WATER_BODIES.map((wb) => {
    let wMinX = Infinity, wMaxX = -Infinity, wMinZ = Infinity, wMaxZ = -Infinity;
    let sx = 0, sz = 0;
    for (let k = 0; k < wb.polygon.length; k++) {
      const [px, pz] = wb.polygon[k];
      sx += px;
      sz += pz;
      if (px < wMinX) wMinX = px;
      if (px > wMaxX) wMaxX = px;
      if (pz < wMinZ) wMinZ = pz;
      if (pz > wMaxZ) wMaxZ = pz;
    }
    const wcx = sx / Math.max(1, wb.polygon.length);
    const wcz = sz / Math.max(1, wb.polygon.length);
    const isHarbor = wb.name === 'Harbor Bay' || (wcz > 1050 && wcx > -1000);
    const lakeY = isHarbor ? -0.35 : Math.max(-0.35, sampleTerrainY(wcx, wcz) - 0.45);
    return { poly: wb.polygon, minX: wMinX - 24, maxX: wMaxX + 24, minZ: wMinZ - 24, maxZ: wMaxZ + 24, lakeY };
  });

  // 3. Precompute bounding boxes for green parks so park shading drapes conformally on terrain vertices
  const greenAABBs = GREEN_ZONES.map((poly) => {
    let gMinX = Infinity, gMaxX = -Infinity, gMinZ = Infinity, gMaxZ = -Infinity;
    for (let k = 0; k < poly.length; k++) {
      const [px, pz] = poly[k];
      if (px < gMinX) gMinX = px;
      if (px > gMaxX) gMaxX = px;
      if (pz < gMinZ) gMinZ = pz;
      if (pz > gMaxZ) gMaxZ = pz;
    }
    return { poly, minX: gMinX - 18, maxX: gMaxX + 18, minZ: gMinZ - 18, maxZ: gMaxZ + 18 };
  });

  let mMinX = Infinity, mMaxX = -Infinity, mMinZ = Infinity, mMaxZ = -Infinity;
  for (let k = 0; k < MAINLAND_POLYGON.length; k++) {
    const [px, pz] = MAINLAND_POLYGON[k];
    if (px < mMinX) mMinX = px;
    if (px > mMaxX) mMaxX = px;
    if (pz < mMinZ) mMinZ = pz;
    if (pz > mMaxZ) mMaxZ = pz;
  }

  const positions = new Float32Array(vertCount * 3);
  const colors = new Float32Array(vertCount * 3);
  const altT = new Float32Array(vertCount);
  const parkWeight = new Float32Array(vertCount);

  for (let r = 0; r < rows; r++) {
    const z = minZ + r * step;
    const zInMain = z >= mMinZ && z <= mMaxZ;
    for (let c = 0; c < cols; c++) {
      const x = minX + c * step;
      const idx = r * cols + c;
      const inside = zInMain && x >= mMinX && x <= mMaxX && pointInPoly2D(x, z, MAINLAND_POLYGON);
      insideMask[idx] = inside ? 1 : 0;

      let y = inside ? TERRAIN_GRID_Y[idx] : -2.2;
      if (inside && roadClampY[idx] < y) {
        y = roadClampY[idx];
      }

      if (inside) {
        for (let wi = 0; wi < waterAABBs.length; wi++) {
          const wb = waterAABBs[wi];
          if (x >= wb.minX && x <= wb.maxX && z >= wb.minZ && z <= wb.maxZ) {
            if (pointInPoly2D(x, z, wb.poly)) {
              y = Math.min(y, wb.lakeY - 1.35);
            }
          }
        }
      }

      positions[idx * 3] = x;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = z;
      altT[idx] = Math.max(0, Math.min(1, y / 420));

      // Multi-sample park weight so even narrower city parks drape cleanly onto terrain
      let pw = 0;
      if (inside) {
        for (let gi = 0; gi < greenAABBs.length; gi++) {
          const gb = greenAABBs[gi];
          if (x < gb.minX || x > gb.maxX || z < gb.minZ || z > gb.maxZ) continue;
          if (pointInPoly2D(x, z, gb.poly)) {
            pw = 1;
            break;
          }
          if (
            pointInPoly2D(x + 16, z, gb.poly) ||
            pointInPoly2D(x - 16, z, gb.poly) ||
            pointInPoly2D(x, z + 16, gb.poly) ||
            pointInPoly2D(x, z - 16, gb.poly)
          ) {
            pw = Math.max(pw, 0.55);
          }
        }
      }
      parkWeight[idx] = pw;
    }
  }

  const indices: number[] = [];
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const i00 = r * cols + c;
      const i10 = i00 + 1;
      const i01 = (r + 1) * cols + c;
      const i11 = i01 + 1;
      if (insideMask[i00] + insideMask[i10] + insideMask[i01] + insideMask[i11] === 0) continue;
      // Right-handed +Y upward triangles (i00 -> i01 -> i11, i00 -> i11 -> i10)
      indices.push(i00, i01, i11, i00, i11, i10);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();

  return { geometry, altT, parkWeight };
}

function updateTerrainVertexColors(data: TerrainMeshData, theme: DriveTheme) {
  const p = PALETTE_3D[theme];
  const landCol = new THREE.Color(p.landBase);
  const parkCol = new THREE.Color(p.park);
  const colAttr = data.geometry.getAttribute('color') as THREE.BufferAttribute;
  const arr = colAttr.array as Float32Array;
  const count = data.altT.length;

  for (let i = 0; i < count; i++) {
    const shade = 1.0 - data.altT[i] * (theme === 'dark' ? 0.14 : 0.18);
    const pw = data.parkWeight[i];
    const r = (landCol.r * (1 - pw) + parkCol.r * pw) * shade * 0.99;
    const g = (landCol.g * (1 - pw) + parkCol.g * pw) * shade * 1.0;
    const b = (landCol.b * (1 - pw) + parkCol.b * pw) * shade * 1.01;
    arr[i * 3] = r;
    arr[i * 3 + 1] = g;
    arr[i * 3 + 2] = b;
  }
  colAttr.needsUpdate = true;
}

/**
 * Push a quad split cleanly along whichever diagonal avoids flipped concave winding,
 * enforcing strict +Y upward face orientation so THREE.FrontSide renders crisply without Z-fighting.
 */
function pushQuadUpwardTriangles(
  pos: number[],
  x0: number, y0: number, z0: number,
  x1: number, y1: number, z1: number,
  x2: number, y2: number, z2: number,
  x3: number, y3: number, z3: number
) {
  const pushTriUp = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number
  ) => {
    const crossY = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
    if (crossY <= 0) {
      pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    } else {
      pos.push(ax, ay, az, cx, cy, cz, bx, by, bz);
    }
  };

  // Diagonal 0-2 produces (0,1,2) & (0,2,3); diagonal 1-3 produces (0,1,3) & (1,2,3).
  // Pick diagonal where both triangles share the same winding sign in XZ.
  const c02a = (x1 - x0) * (z2 - z0) - (z1 - z0) * (x2 - x0);
  const c02b = (x2 - x0) * (z3 - z0) - (z2 - z0) * (x3 - x0);
  if (c02a * c02b >= 0) {
    pushTriUp(x0, y0, z0, x1, y1, z1, x2, y2, z2);
    pushTriUp(x0, y0, z0, x2, y2, z2, x3, y3, z3);
  } else {
    pushTriUp(x0, y0, z0, x1, y1, z1, x3, y3, z3);
    pushTriUp(x1, y1, z1, x2, y2, z2, x3, y3, z3);
  }
}

export interface Vector3DCameraInput {
  width: number;
  height: number;
  camX: number;
  camY: number;
  camZ: number;
  zoom: number;
  rotationRad: number;
  tiltT: number;
  followCar: boolean;
  headingUp: boolean;
  hasActiveRoute: boolean;
}

export interface Vector3DRoadHit {
  x: number;
  y: number;
  z: number;
  quadIdx?: number;
}

export class Vector3DScene {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private fog: THREE.Fog;
  private hemiLight: THREE.HemisphereLight;
  private sunLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private raycaster = new THREE.Raycaster();
  private ndcVec = new THREE.Vector2();
  private contextLost = false;
  private currentTheme: DriveTheme;
  private isSoftwareGl: boolean;
  private lastW = 0;
  private lastH = 0;

  private terrainData!: TerrainMeshData;

  // Materials swapped on theme changes
  private oceanMat!: THREE.MeshStandardMaterial;
  private coastMat!: THREE.LineBasicMaterial;
  private landMat!: THREE.MeshStandardMaterial;
  private terrainMat!: THREE.MeshStandardMaterial;
  private parkMat!: THREE.MeshStandardMaterial;
  private quarryOuterMat!: THREE.MeshStandardMaterial;
  private quarryInnerMat!: THREE.MeshStandardMaterial;
  private waterMat!: THREE.MeshStandardMaterial;
  private damMat!: THREE.MeshStandardMaterial;
  private railMat!: THREE.LineBasicMaterial;
  private tunnelFillMat!: THREE.MeshStandardMaterial;
  private tunnelCurbMat!: THREE.LineDashedMaterial;
  private pierMat!: THREE.MeshStandardMaterial;
  private bridgeEdgeMat!: THREE.MeshStandardMaterial;
  private buildingMat!: THREE.MeshStandardMaterial;
  private buildingEdgeMat!: THREE.LineBasicMaterial;
  private arrowWideMat!: THREE.LineBasicMaterial;
  private arrowStdMat!: THREE.LineBasicMaterial;
  private roadFillMats: Record<RoadClass, THREE.MeshStandardMaterial[]>;
  private roadCurbMats: Record<RoadClass, THREE.LineBasicMaterial>;
  private routeTraveledCasingMat!: THREE.MeshBasicMaterial;
  private routeTraveledFillMat!: THREE.MeshBasicMaterial;
  private routeRemainingCasingMat!: THREE.MeshBasicMaterial;
  private routeRemainingFillMat!: THREE.MeshBasicMaterial;
  private routeGhostMat!: THREE.LineDashedMaterial;

  // Scene groups / interactive pick targets
  private roadPickMeshes: THREE.Mesh[] = [];
  private terrainPickMesh!: THREE.Mesh;
  private railLine!: THREE.LineSegments;
  private shortcutMeshes: THREE.Mesh[] = [];
  private shortcutCurbs: THREE.LineSegments[] = [];
  private streetMeshes: THREE.Mesh[] = [];
  private streetCurbs: THREE.LineSegments[] = [];
  private buildingsGroup = new THREE.Group();
  private buildingMeshes: THREE.InstancedMesh[] = [];
  private bridgePierMesh!: THREE.InstancedMesh;
  private arrowWideGroup = new THREE.Group();
  private arrowStdGroup = new THREE.Group();
  private routeGroup = new THREE.Group();
  private lastRouteRef: ComputedRoute | null = null;
  private lastRouteBucket = -1;
  private sceneDirty = true;
  private lastShowShortcuts: boolean | null = null;
  private lastShowTrafficLanes: boolean | null = null;
  private lastShowBuildings: boolean | null = null;
  private lastCamSig = {
    width: -1,
    height: -1,
    camX: NaN,
    camY: NaN,
    camZ: NaN,
    zoom: NaN,
    rotationRad: NaN,
    tiltT: NaN,
    followCar: false,
    headingUp: false,
    hasActiveRoute: false,
  };

  private constructor(
    renderer: THREE.WebGLRenderer,
    initialTheme: DriveTheme,
    trafficArrows: Float32Array,
    isSoftwareGl: boolean
  ) {
    this.renderer = renderer;
    this.currentTheme = initialTheme;
    this.isSoftwareGl = isSoftwareGl;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(45, 1, 20, 20000);

    const p = PALETTE_3D[initialTheme];
    this.scene.background = new THREE.Color(p.sky);
    this.fog = new THREE.Fog(p.sky, 4500, 14000);
    this.scene.fog = this.fog;

    // Studio IBL environment for subtle water & building roof reflectance (skip on software WebGL)
    if (!this.isSoftwareGl) {
      try {
        const pmrem = new THREE.PMREMGenerator(this.renderer);
        const envScene = new RoomEnvironment();
        this.envRT = pmrem.fromScene(envScene, 0.04);
        this.scene.environment = this.envRT.texture;
        envScene.dispose();
        pmrem.dispose();
      } catch {
        this.envRT = null;
      }
    }

    this.hemiLight = new THREE.HemisphereLight(
      initialTheme === 'dark' ? 0x3b5882 : 0xe9f3ff,
      initialTheme === 'dark' ? 0x181d26 : 0xd5dce5,
      initialTheme === 'dark' ? 0.72 : 0.95
    );
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(
      initialTheme === 'dark' ? 0x90b4e8 : 0xfff7ea,
      initialTheme === 'dark' ? 0.92 : 1.28
    );
    this.sunLight.position.set(-3400, 4200, -2600);
    this.scene.add(this.sunLight);

    this.rimLight = new THREE.DirectionalLight(
      initialTheme === 'dark' ? 0x3f608e : 0xdceafc,
      0.38
    );
    this.rimLight.position.set(2800, 1800, 2900);
    this.scene.add(this.rimLight);

    this.roadFillMats = {} as Record<RoadClass, THREE.MeshStandardMaterial[]>;
    this.roadCurbMats = {} as Record<RoadClass, THREE.LineBasicMaterial>;

    this.initMaterials(initialTheme);
    this.buildEnvironmentMeshes();
    this.buildRoadNetworkMeshes();
    this.buildIslandBuildingsAndStructures();
    this.buildTrafficArrows(trafficArrows);
    this.scene.add(this.routeGroup);

    if (!this.isSoftwareGl) {
      try {
        this.renderer.compile(this.scene, this.camera);
      } catch {
        // Ignore shader pre-warm failure
      }
    }
  }

  static create(
    canvas: HTMLCanvasElement,
    initialTheme: DriveTheme,
    trafficArrows: Float32Array
  ): Vector3DScene | null {
    try {
      const glProbe =
        canvas.getContext('webgl2', { antialias: true, powerPreference: 'high-performance' }) ||
        canvas.getContext('webgl', { antialias: true, powerPreference: 'high-performance' });
      if (!glProbe) return null;

      let rendererStr = '';
      try {
        const dbg = glProbe.getExtension('WEBGL_debug_renderer_info');
        const raw = dbg
          ? String(glProbe.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '')
          : String(glProbe.getParameter(glProbe.RENDERER) || '');
        rendererStr = raw;
      } catch {
        rendererStr = '';
      }
      const isSoftwareGl = /swiftshader|llvmpipe|softpipe|mesa|software/i.test(rendererStr);

      const renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        alpha: false,
      });
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.0;

      const instance = new Vector3DScene(renderer, initialTheme, trafficArrows, isSoftwareGl);
      canvas.addEventListener('webglcontextlost', instance.onContextLost);
      canvas.addEventListener('webglcontextrestored', instance.onContextRestored);
      return instance;
    } catch {
      return null;
    }
  }

  private onContextLost = (e: Event) => {
    e.preventDefault();
    this.contextLost = true;
  };

  private onContextRestored = () => {
    this.contextLost = false;
    this.sceneDirty = true;
  };

  isContextLost(): boolean {
    return this.contextLost;
  }

  isSoftwareRenderer(): boolean {
    return this.isSoftwareGl;
  }

  private initMaterials(theme: DriveTheme) {
    const p = PALETTE_3D[theme];

    this.oceanMat = new THREE.MeshStandardMaterial({
      color: p.ocean,
      roughness: 0.45,
      metalness: 0.1,
    });
    this.coastMat = new THREE.LineBasicMaterial({ color: p.coastline });
    this.landMat = new THREE.MeshStandardMaterial({
      color: p.landBase,
      roughness: 0.94,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: 8,
      polygonOffsetUnits: 16,
    });
    // White multiplier lets vertexColors carry exact landBase + green park tint per theme
    this.terrainMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: 6,
      polygonOffsetUnits: 12,
    });
    this.parkMat = new THREE.MeshStandardMaterial({
      color: p.park,
      roughness: 0.9,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    this.quarryOuterMat = new THREE.MeshStandardMaterial({
      color: p.quarryOuter,
      roughness: 0.95,
      metalness: 0.0,
    });
    this.quarryInnerMat = new THREE.MeshStandardMaterial({
      color: p.quarryInner,
      roughness: 0.95,
      metalness: 0.0,
    });
    this.waterMat = new THREE.MeshStandardMaterial({
      color: p.water,
      roughness: 0.22,
      metalness: 0.16,
    });
    this.damMat = new THREE.MeshStandardMaterial({
      color: p.dam,
      roughness: 0.8,
      metalness: 0.05,
    });
    this.railMat = new THREE.LineBasicMaterial({ color: p.rail });
    this.tunnelFillMat = new THREE.MeshStandardMaterial({
      color: p.tunnelFill,
      roughness: 0.85,
      metalness: 0.04,
      side: THREE.FrontSide,
      polygonOffset: true,
      polygonOffsetFactor: 2,
      polygonOffsetUnits: 4,
    });
    this.tunnelCurbMat = new THREE.LineDashedMaterial({
      color: p.tunnelCurb,
      dashSize: 12,
      gapSize: 10,
    });
    this.pierMat = new THREE.MeshStandardMaterial({
      color: p.pier,
      roughness: 0.85,
      metalness: 0.05,
    });
    this.bridgeEdgeMat = new THREE.MeshStandardMaterial({
      color: p.bridgeEdge,
      roughness: 0.88,
      metalness: 0.05,
      side: THREE.DoubleSide,
    });
    this.buildingMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.78,
      metalness: 0.06,
    });
    this.buildingEdgeMat = new THREE.LineBasicMaterial({
      color: p.buildingEdge,
      transparent: true,
      opacity: 0.65,
    });
    this.arrowWideMat = new THREE.LineBasicMaterial({
      color: p.arrowWide,
      transparent: true,
      opacity: 0.66,
    });
    this.arrowStdMat = new THREE.LineBasicMaterial({
      color: p.arrowStd,
      transparent: true,
      opacity: 0.5,
    });

    for (const cls of CLS_LIST) {
      const c = p.roads[cls];
      const baseOff = CLS_BASE_OFFSET[cls];
      const subMats: THREE.MeshStandardMaterial[] = [];
      for (let sb = 0; sb < SUB_BUCKET_COUNT; sb++) {
        subMats.push(
          new THREE.MeshStandardMaterial({
            color: c.fill,
            roughness: cls === 'offroad' ? 0.94 : 0.72,
            metalness: 0.04,
            side: THREE.FrontSide,
            polygonOffset: true,
            polygonOffsetFactor: baseOff - sb * 1.4,
            polygonOffsetUnits: baseOff * 2 - sb * 5,
          })
        );
      }
      this.roadFillMats[cls] = subMats;
      this.roadCurbMats[cls] = new THREE.LineBasicMaterial({
        color: c.curb,
        polygonOffset: true,
        polygonOffsetFactor: -12,
        polygonOffsetUnits: -24,
      });
    }

    this.routeTraveledCasingMat = new THREE.MeshBasicMaterial({
      color: p.routeTraveledCasing,
      transparent: true,
      opacity: 0.62,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -14,
      polygonOffsetUnits: -28,
    });
    this.routeTraveledFillMat = new THREE.MeshBasicMaterial({
      color: p.routeTraveledFill,
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -15,
      polygonOffsetUnits: -30,
    });
    this.routeRemainingCasingMat = new THREE.MeshBasicMaterial({
      color: p.routeCasing,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -16,
      polygonOffsetUnits: -32,
    });
    this.routeRemainingFillMat = new THREE.MeshBasicMaterial({
      color: p.routeFill,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -17,
      polygonOffsetUnits: -34,
    });
    this.routeGhostMat = new THREE.LineDashedMaterial({
      color: p.routeGhost,
      transparent: true,
      opacity: 0.55,
      dashSize: 18,
      gapSize: 14,
      depthTest: false,
    });
  }

  setTheme(theme: DriveTheme) {
    if (this.currentTheme === theme) return;
    this.currentTheme = theme;
    const p = PALETTE_3D[theme];

    (this.scene.background as THREE.Color).setHex(p.sky);
    this.fog.color.setHex(p.sky);
    this.hemiLight.color.setHex(theme === 'dark' ? 0x3b5882 : 0xe9f3ff);
    this.hemiLight.groundColor.setHex(theme === 'dark' ? 0x181d26 : 0xd5dce5);
    this.hemiLight.intensity = theme === 'dark' ? 0.72 : 0.95;
    this.sunLight.color.setHex(theme === 'dark' ? 0x90b4e8 : 0xfff7ea);
    this.sunLight.intensity = theme === 'dark' ? 0.92 : 1.28;
    this.rimLight.color.setHex(theme === 'dark' ? 0x3f608e : 0xdceafc);

    this.oceanMat.color.setHex(p.ocean);
    this.coastMat.color.setHex(p.coastline);
    this.landMat.color.setHex(p.landBase);
    updateTerrainVertexColors(this.terrainData, theme);
    this.parkMat.color.setHex(p.park);
    this.quarryOuterMat.color.setHex(p.quarryOuter);
    this.quarryInnerMat.color.setHex(p.quarryInner);
    this.waterMat.color.setHex(p.water);
    this.damMat.color.setHex(p.dam);
    this.railMat.color.setHex(p.rail);
    this.tunnelFillMat.color.setHex(p.tunnelFill);
    this.tunnelCurbMat.color.setHex(p.tunnelCurb);
    this.pierMat.color.setHex(p.pier);
    this.bridgeEdgeMat.color.setHex(p.bridgeEdge);
    this.buildingEdgeMat.color.setHex(p.buildingEdge);
    this.arrowWideMat.color.setHex(p.arrowWide);
    this.arrowStdMat.color.setHex(p.arrowStd);

    for (const cls of CLS_LIST) {
      for (const m of this.roadFillMats[cls]) {
        m.color.setHex(p.roads[cls].fill);
      }
      this.roadCurbMats[cls].color.setHex(p.roads[cls].curb);
    }

    this.routeTraveledCasingMat.color.setHex(p.routeTraveledCasing);
    this.routeTraveledFillMat.color.setHex(p.routeTraveledFill);
    this.routeRemainingCasingMat.color.setHex(p.routeCasing);
    this.routeRemainingFillMat.color.setHex(p.routeFill);
    this.routeGhostMat.color.setHex(p.routeGhost);

    const col = new THREE.Color();
    const base = new THREE.Color(p.buildingBase);
    for (let bi = 0; bi < this.buildingMeshes.length; bi++) {
      const bldgMesh = this.buildingMeshes[bi];
      if (!bldgMesh.instanceColor) continue;
      for (let i = 0; i < bldgMesh.count; i++) {
        const shade = 0.92 + ((i * 37) % 17) * 0.01;
        col.copy(base).multiplyScalar(shade);
        bldgMesh.setColorAt(i, col);
      }
      bldgMesh.instanceColor.needsUpdate = true;
    }
    this.sceneDirty = true;
  }

  private buildEnvironmentMeshes() {
    // 1. Expansive Ocean backdrop (prevents horizon cut-off at overview zoom)
    const oceanGeom = new THREE.PlaneGeometry(80000, 80000);
    oceanGeom.rotateX(-Math.PI / 2);
    const oceanMesh = new THREE.Mesh(oceanGeom, this.oceanMat);
    oceanMesh.position.set(-400, -1.8, -1200);
    this.scene.add(oceanMesh);

    // 2. Flat mainland coastal skirt & shoreline rim
    const landGeom = buildPolygonGeometryXZ([MAINLAND_POLYGON], () => -0.55);
    this.scene.add(new THREE.Mesh(landGeom, this.landMat));

    const coastPts: number[] = [];
    for (let i = 0; i < MAINLAND_POLYGON.length; i++) {
      const [x, z] = MAINLAND_POLYGON[i];
      coastPts.push(x, 0.05, z);
    }
    const coastGeom = new THREE.BufferGeometry();
    coastGeom.setAttribute('position', new THREE.Float32BufferAttribute(coastPts, 3));
    this.scene.add(new THREE.LineLoop(coastGeom, this.coastMat));

    // 3. Sculpted 50m Terrain Grid (road-carved, water-carved, & conformal park-shaded)
    this.terrainData = computeTerrainData();
    updateTerrainVertexColors(this.terrainData, this.currentTheme);
    this.terrainPickMesh = new THREE.Mesh(this.terrainData.geometry, this.terrainMat);
    this.terrainPickMesh.renderOrder = 1;
    this.scene.add(this.terrainPickMesh);

    // 4. Stepped Quarry terraces
    if (QUARRY_POLYGONS.length > 0) {
      const qOuter = buildPolygonGeometryXZ([QUARRY_POLYGONS[0]], () => QUARRY_3D_HEIGHTS[0]);
      this.scene.add(new THREE.Mesh(qOuter, this.quarryOuterMat));
      if (QUARRY_POLYGONS.length > 1) {
        const qInner = buildPolygonGeometryXZ(
          QUARRY_POLYGONS.slice(1),
          (_, __, pi) => QUARRY_3D_HEIGHTS[pi + 1] ?? 0
        );
        this.scene.add(new THREE.Mesh(qInner, this.quarryInnerMat));
      }
    }

    // 5. Elevated Water Basins & Islands
    const waterGeoms = WATER_BODIES.map((wb) => {
      let sx = 0;
      let sz = 0;
      for (let i = 0; i < wb.polygon.length; i++) {
        sx += wb.polygon[i][0];
        sz += wb.polygon[i][1];
      }
      const cx = sx / Math.max(1, wb.polygon.length);
      const cz = sz / Math.max(1, wb.polygon.length);
      const isHarbor = wb.name === 'Harbor Bay' || (cz > 1050 && cx > -1000);
      const lakeY = isHarbor ? -0.35 : Math.max(-0.35, sampleTerrainY(cx, cz) - 0.45);
      return { poly: wb.polygon, lakeY };
    });
    const wGeom = buildPolygonGeometryXZ(
      waterGeoms.map((w) => w.poly),
      (_, __, pi) => waterGeoms[pi].lakeY
    );
    const waterMesh = new THREE.Mesh(wGeom, this.waterMat);
    waterMesh.renderOrder = 2;
    this.scene.add(waterMesh);

    const islGeom = buildPolygonGeometryXZ(
      WATER_ISLANDS.map((isl) => isl.polygon),
      (x, z) => Math.max(0.25, sampleTerrainY(x, z) + 0.4)
    );
    const islMesh = new THREE.Mesh(islGeom, this.parkMat);
    islMesh.renderOrder = 3;
    this.scene.add(islMesh);

    // Silver Lake Dam composite landmark (retaining wall + spillway buttresses + crest roadway)
    const damGroup = new THREE.Group();
    damGroup.position.set(-1420, 82, 595);
    damGroup.rotation.y = 0.18;
    const damWall = new THREE.Mesh(new THREE.BoxGeometry(420, 48, 28), this.damMat);
    const damCrest = new THREE.Mesh(new THREE.BoxGeometry(426, 4, 34), this.pierMat);
    damCrest.position.y = 25;
    damGroup.add(damWall, damCrest);
    for (let bx = -165; bx <= 165; bx += 66) {
      const buttress = new THREE.Mesh(new THREE.BoxGeometry(12, 46, 38), this.pierMat);
      buttress.position.set(bx, -1, 4);
      damGroup.add(buttress);
    }
    this.scene.add(damGroup);

    // Mountain Observatory composite landmark (rotunda drum + stepped collar + shuttered dome)
    const obsBaseY = sampleTerrainY(-1742, -3520);
    const obsGroup = new THREE.Group();
    obsGroup.position.set(-1742, obsBaseY, -3520);
    const obsBase = new THREE.Mesh(new THREE.CylinderGeometry(23, 25, 14, 16), this.pierMat);
    obsBase.position.y = 6;
    const obsCollar = new THREE.Mesh(new THREE.CylinderGeometry(24, 24, 3, 16), this.damMat);
    obsCollar.position.y = 14;
    const obsDome = new THREE.Mesh(
      new THREE.SphereGeometry(22, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
      this.damMat
    );
    obsDome.position.y = 14.5;
    obsGroup.add(obsBase, obsCollar, obsDome);
    this.scene.add(obsGroup);

    // 5b. Iconic 3D Landmarks: Airfield Runway, Stadiums, Stock Car Track & Harbor Vessels
    const airfieldY = Math.max(0.4, sampleTerrainY(-2820, -20)) + 0.6;
    const airfieldMesh = new THREE.Mesh(new THREE.BoxGeometry(250, 0.8, 88), this.quarryOuterMat);
    airfieldMesh.position.set(-2820, airfieldY, -20);
    airfieldMesh.rotation.y = 0.18;
    this.scene.add(airfieldMesh);

    const ovalY = Math.max(0.4, sampleTerrainY(-1100, -1435)) + 0.5;
    const ovalMesh = new THREE.Mesh(new THREE.RingGeometry(82, 136, 32), this.quarryInnerMat);
    ovalMesh.rotation.x = -Math.PI / 2;
    ovalMesh.rotation.z = -0.08;
    ovalMesh.scale.set(1.0, 1.48, 1.0);
    ovalMesh.position.set(-1100, ovalY, -1435);
    this.scene.add(ovalMesh);

    const stadiumDefs: Array<{ x: number; z: number; rx: number; rz: number; rot: number }> = [
      { x: -2672, z: -1158, rx: 146, rz: 116, rot: 0.18 },
      { x: 3033, z: 87, rx: 118, rz: 100, rot: 0 },
    ];
    for (const st of stadiumDefs) {
      const sy = Math.max(0.4, sampleTerrainY(st.x, st.z)) + 0.6;
      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(1, 1.06, 9, 28), this.damMat);
      bowl.scale.set(st.rx, 1, st.rz);
      bowl.rotation.y = st.rot;
      bowl.position.set(st.x, sy + 3.2, st.z);
      const turf = new THREE.Mesh(new THREE.CylinderGeometry(0.86, 0.86, 1.4, 24), this.parkMat);
      turf.scale.set(st.rx, 1, st.rz);
      turf.rotation.y = st.rot;
      turf.position.set(st.x, sy + 1.2, st.z);
      this.scene.add(bowl, turf);
    }

    // Harbor Ships, Docks & Cylindrical Storage Tanks
    for (const [hx, hz, len, wid, ang, hTall] of [
      [-525, 1455, 175, 38, -1.24, 14],
      [-145, 1265, 200, 48, -0.78, 16],
      [45, 1500, 195, 32, -0.14, 7],
      [-48, 1525, 295, 62, -1.36, 8],
      [255, 1475, 280, 62, -0.88, 8],
    ] as const) {
      const vessel = new THREE.Mesh(new THREE.BoxGeometry(len, hTall, wid), this.pierMat);
      vessel.position.set(hx, hTall * 0.42, hz);
      vessel.rotation.y = ang;
      this.scene.add(vessel);
    }
    const tankGeom = new THREE.CylinderGeometry(17, 17, 16, 16);
    for (const [tx, tz] of [
      [555, 1447],
      [613, 1404],
      [652, 1381],
      [690, 1362],
      [727, 1337],
    ] as const) {
      const ty = Math.max(0.2, sampleTerrainY(tx, tz));
      const tank = new THREE.Mesh(tankGeom, this.damMat);
      tank.position.set(tx, ty + 8, tz);
      this.scene.add(tank);
    }

    // 6. Railway Corridors draped cleanly over terrain/road height
    const railPos: number[] = [];
    for (let li = 0; li < RAIL_LINES.length; li++) {
      const line = RAIL_LINES[li];
      for (let k = 0; k < line.length - 1; k++) {
        const [ax, az] = line[k];
        const [bx, bz] = line[k + 1];
        const ay = Math.max(0, sampleTerrainY(ax, az)) + 0.35;
        const by = Math.max(0, sampleTerrainY(bx, bz)) + 0.35;
        railPos.push(ax, ay, az, bx, by, bz);
      }
    }
    const railGeom = new THREE.BufferGeometry();
    railGeom.setAttribute('position', new THREE.Float32BufferAttribute(railPos, 3));
    this.railLine = new THREE.LineSegments(railGeom, this.railMat);
    this.scene.add(this.railLine);
  }

  private buildRoadNetworkMeshes() {
    interface QuadRec {
      i: number;
      cls: RoadClass;
      layer: number;
      isTunnel: boolean;
      isBridge: boolean;
      seamMask: number;
      x0: number; z0: number; y0: number;
      x1: number; z1: number; y1: number;
      x2: number; z2: number; y2: number;
      x3: number; z3: number; y3: number;
      avgY: number;
      groundY: number;
      cx: number;
      cz: number;
      minX: number;
      maxX: number;
      minZ: number;
      maxZ: number;
      subBucket: number;
    }

    const quads: QuadRec[] = [];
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

      const cOff = i * 5;
      const hasC = cOff + 4 < ROAD_CORNER_Y.length;
      const y0 = hasC ? ROAD_CORNER_Y[cOff] : flatY;
      const y1 = hasC ? ROAD_CORNER_Y[cOff + 1] : flatY;
      const y2 = hasC ? ROAD_CORNER_Y[cOff + 2] : flatY;
      const y3 = hasC ? ROAD_CORNER_Y[cOff + 3] : flatY;
      const avgY = (y0 + y1 + y2 + y3) * 0.25;
      const rawGroundY = hasC ? ROAD_CORNER_Y[cOff + 4] : flatY;
      const cx = (x0 + x1 + x2 + x3) * 0.25;
      const cz = (z0 + z1 + z2 + z3) * 0.25;
      const groundY = rawGroundY > -12.5 ? rawGroundY : sampleTerrainY(cx, cz);
      const clearance = avgY - groundY;
      const isBridge = !isTunnel && (clearance > 3.5 || (layer > 0 && clearance > 1.8));

      quads.push({
        i,
        cls,
        layer,
        isTunnel,
        isBridge,
        seamMask,
        x0, z0, y0,
        x1, z1, y1,
        x2, z2, y2,
        x3, z3, y3,
        avgY,
        groundY,
        cx,
        cz,
        minX: Math.min(x0, x1, x2, x3),
        maxX: Math.max(x0, x1, x2, x3),
        minZ: Math.min(z0, z1, z2, z3),
        maxZ: Math.max(z0, z1, z2, z3),
        subBucket: 0,
      });
    }

    // Partition same-class overlapping coplanar quads into SUB_BUCKET_COUNT (4) buckets
    // using a spatial hash so intersecting ramps & junctions never Z-fight.
    const CELL = 40;
    const grid = new Map<number, number[]>();
    const keyOf = (gx: number, gz: number) => ((gx + 512) << 12) | (gz + 512);

    for (let qi = 0; qi < quads.length; qi++) {
      const q = quads[qi];
      if (q.isTunnel) continue;
      const gx0 = Math.floor(q.minX / CELL);
      const gx1 = Math.floor(q.maxX / CELL);
      const gz0 = Math.floor(q.minZ / CELL);
      const gz1 = Math.floor(q.maxZ / CELL);

      let usedMask = 0;
      for (let gx = gx0; gx <= gx1; gx++) {
        for (let gz = gz0; gz <= gz1; gz++) {
          const list = grid.get(keyOf(gx, gz));
          if (!list) continue;
          for (let li = 0; li < list.length; li++) {
            const oi = list[li];
            const o = quads[oi];
            if (o.cls !== q.cls) continue;
            if (Math.abs(o.avgY - q.avgY) > 0.9) continue;
            if (o.maxX <= q.minX + 0.15 || o.minX >= q.maxX - 0.15) continue;
            if (o.maxZ <= q.minZ + 0.15 || o.minZ >= q.maxZ - 0.15) continue;
            usedMask |= 1 << o.subBucket;
          }
        }
      }

      let chosen = 0;
      while (chosen < SUB_BUCKET_COUNT - 1 && (usedMask & (1 << chosen)) !== 0) {
        chosen++;
      }
      q.subBucket = chosen;

      for (let gx = gx0; gx <= gx1; gx++) {
        for (let gz = gz0; gz <= gz1; gz++) {
          const k = keyOf(gx, gz);
          let list = grid.get(k);
          if (!list) {
            list = [];
            grid.set(k, list);
          }
          list.push(qi);
        }
      }
    }

    interface SubBucketData {
      pos: number[];
      triQuadMap: number[];
    }
    const mkSectorSubs = (): SubBucketData[] =>
      Array.from({ length: SECTOR_COUNT }, () => ({ pos: [], triQuadMap: [] }));

    const buckets: Record<RoadClass, { subs: SubBucketData[][]; curbs: number[][] }> = {
      street: {
        subs: Array.from({ length: SUB_BUCKET_COUNT }, mkSectorSubs),
        curbs: Array.from({ length: SECTOR_COUNT }, () => []),
      },
      arterial: {
        subs: Array.from({ length: SUB_BUCKET_COUNT }, mkSectorSubs),
        curbs: Array.from({ length: SECTOR_COUNT }, () => []),
      },
      highway: {
        subs: Array.from({ length: SUB_BUCKET_COUNT }, mkSectorSubs),
        curbs: Array.from({ length: SECTOR_COUNT }, () => []),
      },
      shortcut: {
        subs: Array.from({ length: SUB_BUCKET_COUNT }, mkSectorSubs),
        curbs: Array.from({ length: SECTOR_COUNT }, () => []),
      },
      car_park: {
        subs: Array.from({ length: SUB_BUCKET_COUNT }, mkSectorSubs),
        curbs: Array.from({ length: SECTOR_COUNT }, () => []),
      },
      offroad: {
        subs: Array.from({ length: SUB_BUCKET_COUNT }, mkSectorSubs),
        curbs: Array.from({ length: SECTOR_COUNT }, () => []),
      },
    };
    const tunnelSectors: Array<{ pos: number[]; curb: number[]; triQuadMap: number[] }> =
      Array.from({ length: SECTOR_COUNT }, () => ({ pos: [], curb: [], triQuadMap: [] }));
    const bridgeEdgeSectors: number[][] = Array.from({ length: SECTOR_COUNT }, () => []);
    const pierTransforms: Array<{ x: number; yBot: number; yTop: number; z: number }> = [];

    for (let qi = 0; qi < quads.length; qi++) {
      const q = quads[qi];
      const sec = getSectorIdx(q.cx, q.cz);
      const yLift = q.isTunnel ? -0.25 : 0.18 + q.layer * 0.04 + q.subBucket * 0.012;

      if (q.isTunnel) {
        const ts = tunnelSectors[sec];
        pushQuadUpwardTriangles(
          ts.pos,
          q.x0, q.y0 + yLift, q.z0,
          q.x1, q.y1 + yLift, q.z1,
          q.x2, q.y2 + yLift, q.z2,
          q.x3, q.y3 + yLift, q.z3
        );
        ts.triQuadMap.push(q.i, q.i);
      } else {
        const sub = buckets[q.cls].subs[q.subBucket][sec];
        pushQuadUpwardTriangles(
          sub.pos,
          q.x0, q.y0 + yLift, q.z0,
          q.x1, q.y1 + yLift, q.z1,
          q.x2, q.y2 + yLift, q.z2,
          q.x3, q.y3 + yLift, q.z3
        );
        sub.triQuadMap.push(q.i, q.i);
      }

      const vx = [q.x0, q.x1, q.x2, q.x3];
      const vy = [q.y0, q.y1, q.y2, q.y3];
      const vz = [q.z0, q.z1, q.z2, q.z3];
      const curbTarget = q.isTunnel ? tunnelSectors[sec].curb : buckets[q.cls].curbs[sec];
      const curbLift = yLift + 0.14;

      for (let e = 0; e < 4; e++) {
        if ((q.seamMask & (1 << e)) !== 0) continue;
        const ne = (e + 1) & 3;
        curbTarget.push(
          vx[e], vy[e] + curbLift, vz[e],
          vx[ne], vy[ne] + curbLift, vz[ne]
        );

        if (q.isBridge) {
          const deckThick = 2.4;
          const ax = vx[e], ayT = vy[e] + yLift, az = vz[e];
          const bx = vx[ne], byT = vy[ne] + yLift, bz = vz[ne];
          const ayB = ayT - deckThick;
          const byB = byT - deckThick;
          bridgeEdgeSectors[sec].push(
            ax, ayT, az, bx, byT, bz, ax, ayB, az,
            bx, byT, bz, bx, byB, bz, ax, ayB, az
          );
        }
      }

      const clearance = q.avgY - q.groundY;
      if (q.isBridge && q.i % 3 === 0 && clearance > 3.2) {
        pierTransforms.push({ x: q.cx, yBot: q.groundY - 2.0, yTop: q.avgY - 1.6, z: q.cz });
      }
    }

    // Tunnel sector meshes + dashed curbs
    for (let sec = 0; sec < SECTOR_COUNT; sec++) {
      const ts = tunnelSectors[sec];
      if (ts.pos.length > 0) {
        const tg = new THREE.BufferGeometry();
        tg.setAttribute('position', new THREE.Float32BufferAttribute(ts.pos, 3));
        tg.computeVertexNormals();
        tg.computeBoundingSphere();
        const tm = new THREE.Mesh(tg, this.tunnelFillMat);
        tm.renderOrder = 4;
        tm.userData.triQuadMap = new Int32Array(ts.triQuadMap);
        this.scene.add(tm);
        this.roadPickMeshes.push(tm);
      }
      if (ts.curb.length > 0) {
        const tcg = new THREE.BufferGeometry();
        tcg.setAttribute('position', new THREE.Float32BufferAttribute(ts.curb, 3));
        tcg.computeBoundingSphere();
        const tCurb = new THREE.LineSegments(tcg, this.tunnelCurbMat);
        tCurb.computeLineDistances();
        tCurb.renderOrder = 5;
        this.scene.add(tCurb);
      }
    }

    // Surface road sector meshes by class + coplanar sub-bucket
    for (let ci = 0; ci < DRAW_ORDER.length; ci++) {
      const cls = DRAW_ORDER[ci];
      const b = buckets[cls];
      const classMeshes: THREE.Mesh[] = [];
      const classCurbs: THREE.LineSegments[] = [];

      for (let sb = 0; sb < SUB_BUCKET_COUNT; sb++) {
        for (let sec = 0; sec < SECTOR_COUNT; sec++) {
          const sub = b.subs[sb][sec];
          if (sub.pos.length === 0) continue;
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.Float32BufferAttribute(sub.pos, 3));
          g.computeVertexNormals();
          g.computeBoundingSphere();
          const m = new THREE.Mesh(g, this.roadFillMats[cls][sb]);
          m.renderOrder = 10 + ci * SUB_BUCKET_COUNT + sb;
          m.userData.triQuadMap = new Int32Array(sub.triQuadMap);
          this.scene.add(m);
          this.roadPickMeshes.push(m);
          classMeshes.push(m);
        }
      }

      for (let sec = 0; sec < SECTOR_COUNT; sec++) {
        const curbArr = b.curbs[sec];
        if (curbArr.length === 0) continue;
        const cg = new THREE.BufferGeometry();
        cg.setAttribute('position', new THREE.Float32BufferAttribute(curbArr, 3));
        cg.computeBoundingSphere();
        const curbLines = new THREE.LineSegments(cg, this.roadCurbMats[cls]);
        curbLines.renderOrder = 40 + ci;
        this.scene.add(curbLines);
        classCurbs.push(curbLines);
      }

      if (cls === 'shortcut') {
        this.shortcutMeshes = classMeshes;
        this.shortcutCurbs = classCurbs;
      } else if (cls === 'street') {
        this.streetMeshes = classMeshes;
        this.streetCurbs = classCurbs;
      }
    }

    // Bridge side fascia walls (sector-chunked for frustum culling)
    for (let sec = 0; sec < SECTOR_COUNT; sec++) {
      const bPos = bridgeEdgeSectors[sec];
      if (bPos.length === 0) continue;
      const bg = new THREE.BufferGeometry();
      bg.setAttribute('position', new THREE.Float32BufferAttribute(bPos, 3));
      bg.computeVertexNormals();
      bg.computeBoundingSphere();
      const fasciaMesh = new THREE.Mesh(bg, this.bridgeEdgeMat);
      fasciaMesh.renderOrder = 8;
      this.scene.add(fasciaMesh);
    }

    // Instanced cylindrical bridge piers
    if (pierTransforms.length > 0) {
      const cyl = new THREE.CylinderGeometry(1.75, 2.25, 1, 8);
      this.bridgePierMesh = new THREE.InstancedMesh(cyl, this.pierMat, pierTransforms.length);
      const mat = new THREE.Matrix4();
      const pos = new THREE.Vector3();
      const quat = new THREE.Quaternion();
      const scl = new THREE.Vector3();
      for (let i = 0; i < pierTransforms.length; i++) {
        const pt = pierTransforms[i];
        const h = Math.max(1.5, pt.yTop - pt.yBot);
        pos.set(pt.x, pt.yBot + h * 0.5, pt.z);
        scl.set(1, h, 1);
        mat.compose(pos, quat, scl);
        this.bridgePierMesh.setMatrixAt(i, mat);
      }
      this.bridgePierMesh.instanceMatrix.needsUpdate = true;
      this.bridgePierMesh.computeBoundingSphere();
      this.scene.add(this.bridgePierMesh);
    }
  }

  private buildIslandBuildingsAndStructures() {
    // Spatial hash of non-tunnel surface road centers to ensure procedural URBAN_BLOCKS
    // never straddle or clip active surface streets.
    const ROAD_CELL = 50;
    const roadGrid = new Map<number, Array<{ x: number; z: number; y: number }>>();
    const rKey = (gx: number, gz: number) => ((gx + 512) << 12) | (gz + 512);
    for (let i = 0; i < ROAD_SECTION_COUNT; i++) {
      const o = i * ROAD_SECTION_STRIDE;
      const meta = ROAD_SECTION_DATA[o + 9];
      if (((meta >> 9) & 1) === 1) continue;
      const cx = (ROAD_SECTION_DATA[o] + ROAD_SECTION_DATA[o + 2] + ROAD_SECTION_DATA[o + 4] + ROAD_SECTION_DATA[o + 6]) * 0.25;
      const cz = (ROAD_SECTION_DATA[o + 1] + ROAD_SECTION_DATA[o + 3] + ROAD_SECTION_DATA[o + 5] + ROAD_SECTION_DATA[o + 7]) * 0.25;
      const cOff = i * 5;
      const y = cOff + 3 < ROAD_CORNER_Y.length ? ROAD_CORNER_Y[cOff] : ROAD_SECTION_DATA[o + 8];
      const gx = Math.floor(cx / ROAD_CELL);
      const gz = Math.floor(cz / ROAD_CELL);
      const k = rKey(gx, gz);
      let bucket = roadGrid.get(k);
      if (!bucket) {
        bucket = [];
        roadGrid.set(k, bucket);
      }
      bucket.push({ x: cx, z: cz, y });
    }

    const overlapsRoadCore = (minX: number, maxX: number, minZ: number, maxZ: number, yBase: number) => {
      const gx0 = Math.floor(minX / ROAD_CELL);
      const gx1 = Math.floor(maxX / ROAD_CELL);
      const gz0 = Math.floor(minZ / ROAD_CELL);
      const gz1 = Math.floor(maxZ / ROAD_CELL);
      for (let gx = gx0; gx <= gx1; gx++) {
        for (let gz = gz0; gz <= gz1; gz++) {
          const bucket = roadGrid.get(rKey(gx, gz));
          if (!bucket) continue;
          for (let i = 0; i < bucket.length; i++) {
            const pt = bucket[i];
            if (pt.x >= minX && pt.x <= maxX && pt.z >= minZ && pt.z <= maxZ && Math.abs(pt.y - yBase) < 12) {
              return true;
            }
          }
        }
      }
      return false;
    };

    interface BldgBox {
      cx: number;
      cz: number;
      w: number;
      d: number;
      yBase: number;
      h: number;
    }
    const allBldgs: BldgBox[] = [];

    // 1. Downtown & Inner Urban Blocks (`URBAN_BLOCKS`, 1-to-1 with cleaned `URBAN_BLOCK_HEIGHTS`)
    for (let i = 0; i < URBAN_BLOCKS.length; i++) {
      const [bx, bz, bw, bh] = URBAN_BLOCKS[i];
      const h = i < URBAN_BLOCK_HEIGHTS.length ? URBAN_BLOCK_HEIGHTS[i] : 0;
      if (h < 3.0) continue;
      const cx = bx + bw * 0.5;
      const cz = bz + bh * 0.5;
      const yBase = Math.max(-1.0, sampleTerrainY(cx, cz));
      if (overlapsRoadCore(bx + 2, bx + bw - 2, bz + 2, bz + bh - 2, yBase)) continue;
      allBldgs.push({ cx, cz, w: bw, d: bh, yBase, h: Math.min(95, h) * 0.75 });
    }

    // 2. Island-Wide WORLDCOL Structures covering White Mountain, Silver Lake, Harbor Town, Palm Bay
    for (let i = 0; i + 5 < ISLAND_STRUCTURES.length; i += 6) {
      const cx = ISLAND_STRUCTURES[i];
      const cz = ISLAND_STRUCTURES[i + 1];
      const w = ISLAND_STRUCTURES[i + 2];
      const d = ISLAND_STRUCTURES[i + 3];
      const yBase = ISLAND_STRUCTURES[i + 4];
      const h = ISLAND_STRUCTURES[i + 5];
      if (h < 4.5) continue;
      allBldgs.push({ cx, cz, w, d, yBase, h: Math.min(85, h) * 0.72 });
    }

    if (allBldgs.length === 0) return;

    const sectorBldgs: BldgBox[][] = Array.from({ length: SECTOR_COUNT }, () => []);
    for (let i = 0; i < allBldgs.length; i++) {
      const b = allBldgs[i];
      sectorBldgs[getSectorIdx(b.cx, b.cz)].push(b);
    }

    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const col = new THREE.Color();
    const baseCol = new THREE.Color(PALETTE_3D[this.currentTheme].buildingBase);

    for (let sec = 0; sec < SECTOR_COUNT; sec++) {
      const list = sectorBldgs[sec];
      if (list.length === 0) continue;

      const mesh = new THREE.InstancedMesh(unitBox, this.buildingMat, list.length);
      const roofEdgePos: number[] = [];

      for (let i = 0; i < list.length; i++) {
        const b = list[i];
        const skirt = 2.4;
        const totalH = b.h + skirt;
        pos.set(b.cx, b.yBase - skirt + totalH * 0.5, b.cz);
        scl.set(b.w, totalH, b.d);
        mat.compose(pos, quat, scl);
        mesh.setMatrixAt(i, mat);

        const shade = 0.92 + ((i * 37) % 17) * 0.01;
        col.copy(baseCol).multiplyScalar(shade);
        mesh.setColorAt(i, col);

        const yTop = b.yBase + b.h + 0.08;
        const hx = b.w * 0.5;
        const hz = b.d * 0.5;
        const x0 = b.cx - hx;
        const x1 = b.cx + hx;
        const z0 = b.cz - hz;
        const z1 = b.cz + hz;
        roofEdgePos.push(
          x0, yTop, z0, x1, yTop, z0,
          x1, yTop, z0, x1, yTop, z1,
          x1, yTop, z1, x0, yTop, z1,
          x0, yTop, z1, x0, yTop, z0
        );
      }

      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      this.buildingMeshes.push(mesh);

      const edgeGeom = new THREE.BufferGeometry();
      edgeGeom.setAttribute('position', new THREE.Float32BufferAttribute(roofEdgePos, 3));
      edgeGeom.computeBoundingSphere();
      const edgeLines = new THREE.LineSegments(edgeGeom, this.buildingEdgeMat);

      this.buildingsGroup.add(mesh, edgeLines);
    }
    this.scene.add(this.buildingsGroup);
  }

  private buildTrafficArrows(trafficArrows: Float32Array) {
    const wideSectors: number[][] = Array.from({ length: SECTOR_COUNT }, () => []);
    const stdSectors: number[][] = Array.from({ length: SECTOR_COUNT }, () => []);

    for (let i = 0; i + 5 < trafficArrows.length; i += 6) {
      const ax = trafficArrows[i];
      const az = trafficArrows[i + 1];
      const cosA = trafficArrows[i + 2];
      const sinA = trafficArrows[i + 3];
      const isWide = trafficArrows[i + 4] === 1;
      const wy = trafficArrows[i + 5] + 0.08;

      const aLen = isWide ? 7.2 : 5.4;
      const aHalf = aLen * 0.56;
      const tx = ax + cosA * aLen * 0.55;
      const tz = az + sinA * aLen * 0.55;
      const lx = ax - cosA * aLen * 0.45 - sinA * aHalf;
      const lz = az - sinA * aLen * 0.45 + cosA * aHalf;
      const rx = ax - cosA * aLen * 0.45 + sinA * aHalf;
      const rz = az - sinA * aLen * 0.45 - cosA * aHalf;

      const sec = getSectorIdx(ax, az);
      const dst = isWide ? wideSectors[sec] : stdSectors[sec];
      dst.push(lx, wy, lz, tx, wy, tz, tx, wy, tz, rx, wy, rz);
    }

    for (let sec = 0; sec < SECTOR_COUNT; sec++) {
      if (wideSectors[sec].length > 0) {
        const wg = new THREE.BufferGeometry();
        wg.setAttribute('position', new THREE.Float32BufferAttribute(wideSectors[sec], 3));
        wg.computeBoundingSphere();
        const wl = new THREE.LineSegments(wg, this.arrowWideMat);
        wl.renderOrder = 48;
        this.arrowWideGroup.add(wl);
      }
      if (stdSectors[sec].length > 0) {
        const sg = new THREE.BufferGeometry();
        sg.setAttribute('position', new THREE.Float32BufferAttribute(stdSectors[sec], 3));
        sg.computeBoundingSphere();
        const sl = new THREE.LineSegments(sg, this.arrowStdMat);
        sl.renderOrder = 48;
        this.arrowStdGroup.add(sl);
      }
    }
    this.scene.add(this.arrowWideGroup, this.arrowStdGroup);
  }

  private buildRibbonGeometry<T extends { x: number; y: number; z: number }>(
    pts: T[],
    halfWidthM: number,
    yLiftM: number,
    filter: (a: T, b: T) => boolean
  ): THREE.BufferGeometry | null {
    const pos: number[] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      if (!filter(a, b)) continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 0.25) continue;
      const px = (-dz / len) * halfWidthM;
      const pz = (dx / len) * halfWidthM;
      const ay = a.y + yLiftM;
      const by = b.y + yLiftM;
      pushQuadUpwardTriangles(
        pos,
        a.x - px, ay, a.z - pz,
        b.x - px, by, b.z - pz,
        b.x + px, by, b.z + pz,
        a.x + px, ay, a.z + pz
      );
    }
    if (pos.length === 0) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    return g;
  }

  private syncActiveRoute(activeRoute: ComputedRoute | null, traveledDistanceM: number) {
    const bucket = Math.floor(Math.max(0, traveledDistanceM) / 4);
    if (activeRoute === this.lastRouteRef && bucket === this.lastRouteBucket) {
      return;
    }
    this.lastRouteRef = activeRoute;
    this.lastRouteBucket = bucket;
    this.sceneDirty = true;

    for (let i = this.routeGroup.children.length - 1; i >= 0; i--) {
      const obj = this.routeGroup.children[i] as THREE.Mesh | THREE.LineSegments;
      obj.geometry.dispose();
    }
    this.routeGroup.clear();

    if (!activeRoute || activeRoute.points.length < 2) return;

    interface Pt3 {
      x: number;
      y: number;
      z: number;
      layer: number;
      isTunnel: boolean;
    }
    const pts = activeRoute.points;
    const traveled: Pt3[] = [];
    const remaining: Pt3[] = [];
    const splitAt = Math.max(0, traveledDistanceM);

    if (splitAt <= 0.5) {
      for (let i = 0; i < pts.length; i++) {
        remaining.push({
          x: pts[i].x,
          y: pts[i].y,
          z: pts[i].z,
          layer: pts[i].layer ?? 0,
          isTunnel: Boolean(pts[i].isTunnel),
        });
      }
    } else {
      let accum = 0;
      let done = false;
      traveled.push({
        x: pts[0].x,
        y: pts[0].y,
        z: pts[0].z,
        layer: pts[0].layer ?? 0,
        isTunnel: Boolean(pts[0].isTunnel),
      });
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const segLen = Math.hypot(b.x - a.x, b.z - a.z);
        const bPt: Pt3 = {
          x: b.x,
          y: b.y,
          z: b.z,
          layer: b.layer ?? 0,
          isTunnel: Boolean(b.isTunnel),
        };
        if (!done) {
          if (accum + segLen >= splitAt && segLen > 1e-4) {
            const t = Math.max(0, Math.min(1, (splitAt - accum) / segLen));
            const mid: Pt3 = {
              x: a.x + (b.x - a.x) * t,
              y: a.y + (b.y - a.y) * t,
              z: a.z + (b.z - a.z) * t,
              layer: t > 0.5 ? b.layer ?? 0 : a.layer ?? 0,
              isTunnel: Boolean(t > 0.5 ? b.isTunnel : a.isTunnel),
            };
            traveled.push(mid);
            remaining.push(mid, bPt);
            done = true;
          } else {
            traveled.push(bPt);
          }
        } else {
          remaining.push(bPt);
        }
        accum += segLen;
      }
    }

    const addRibbon = (
      arr: Pt3[],
      w: number,
      yLift: number,
      mat: THREE.Material,
      order: number,
      filter: (a: Pt3, b: Pt3) => boolean
    ) => {
      const g = this.buildRibbonGeometry(arr, w, yLift, filter);
      if (g) {
        const mesh = new THREE.Mesh(g, mat);
        mesh.renderOrder = order;
        this.routeGroup.add(mesh);
      }
    };

    addRibbon(traveled, 4.4, 0.4, this.routeTraveledCasingMat, 50, () => true);
    addRibbon(traveled, 2.7, 0.46, this.routeTraveledFillMat, 51, () => true);
    addRibbon(remaining, 5.2, 0.54, this.routeRemainingCasingMat, 52, () => true);
    addRibbon(remaining, 3.2, 0.62, this.routeRemainingFillMat, 53, () => true);

    const ghostPos: number[] = [];
    for (let i = 0; i < remaining.length - 1; i++) {
      const a = remaining[i];
      const b = remaining[i + 1];
      if (a.isTunnel || b.isTunnel || Math.max(a.layer, b.layer) < 2) {
        ghostPos.push(a.x, a.y + 0.62, a.z, b.x, b.y + 0.62, b.z);
      }
    }
    if (ghostPos.length > 0) {
      const gg = new THREE.BufferGeometry();
      gg.setAttribute('position', new THREE.Float32BufferAttribute(ghostPos, 3));
      const ghostLine = new THREE.LineSegments(gg, this.routeGhostMat);
      ghostLine.computeLineDistances();
      ghostLine.renderOrder = 54;
      this.routeGroup.add(ghostLine);
    }
  }

  syncCamera(input: Vector3DCameraInput) {
    const {
      width,
      height,
      camX,
      camY,
      camZ,
      zoom,
      rotationRad,
      tiltT,
      followCar,
      headingUp,
      hasActiveRoute,
    } = input;

    if (width <= 0 || height <= 0) return;

    const zoomBlend = Math.max(0, Math.min(1, (zoom - 0.11) / 0.22));
    const targetPitchRad = 0.66 + zoomBlend * (0.955 - 0.66);
    const pitchRad = tiltT * targetPitchRad;
    const focalPx = Math.max(600, Math.min(1150, height * 1.06));
    const camDist = focalPx / Math.max(0.04, zoom);

    // Dynamic horizon fog keeps close/mid roads sharp while smoothing distant ocean horizon
    this.fog.near = Math.max(1400, camDist * 1.55);
    this.fog.far = Math.max(5200, camDist * 4.2);

    const cosR = Math.cos(rotationRad);
    const sinR = Math.sin(rotationRad);
    const cosT = Math.cos(pitchRad);
    const sinT = Math.sin(pitchRad);

    this.camera.fov = (2 * Math.atan((height * 0.5) / focalPx) * 180) / Math.PI;
    this.camera.aspect = width / height;
    this.camera.near = Math.max(20, Math.min(120, camDist * 0.12));
    this.camera.far = Math.max(22000, camDist + 18000);
    this.camera.updateProjectionMatrix();

    const cyScreen =
      followCar && headingUp ? (hasActiveRoute ? height * 0.64 : height * 0.59) : height * 0.5;
    this.camera.projectionMatrix.elements[9] = (2 * cyScreen) / height - 1;
    this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();

    this.camera.position.set(
      camX + camDist * sinT * sinR,
      camY + camDist * cosT,
      camZ + camDist * sinT * cosR
    );
    this.camera.up.set(-cosT * sinR, sinT, -cosT * cosR);
    this.camera.lookAt(camX, camY, camZ);
    this.camera.updateMatrixWorld(true);
  }

  render(opts: {
    theme: DriveTheme;
    camInput: Vector3DCameraInput;
    showShortcuts: boolean;
    showTrafficLanes: boolean;
    showBuildings: boolean;
    activeRoute: ComputedRoute | null;
    traveledDistanceM: number;
  }) {
    if (this.contextLost) return;
    const { width, height, zoom } = opts.camInput;
    if (width <= 0 || height <= 0) return;

    this.setTheme(opts.theme);
    this.syncActiveRoute(opts.activeRoute, opts.traveledDistanceM);

    const c = opts.camInput;
    const lc = this.lastCamSig;
    const camChanged =
      c.width !== lc.width ||
      c.height !== lc.height ||
      c.camX !== lc.camX ||
      c.camY !== lc.camY ||
      c.camZ !== lc.camZ ||
      c.zoom !== lc.zoom ||
      c.rotationRad !== lc.rotationRad ||
      c.tiltT !== lc.tiltT ||
      c.followCar !== lc.followCar ||
      c.headingUp !== lc.headingUp ||
      c.hasActiveRoute !== lc.hasActiveRoute;

    if (
      !this.sceneDirty &&
      !camChanged &&
      opts.showShortcuts === this.lastShowShortcuts &&
      opts.showTrafficLanes === this.lastShowTrafficLanes &&
      opts.showBuildings === this.lastShowBuildings
    ) {
      return;
    }

    if (width !== this.lastW || height !== this.lastH) {
      this.lastW = width;
      this.lastH = height;
      this.renderer.setSize(width, height, false);
    }

    if (camChanged) {
      this.syncCamera(opts.camInput);
      lc.width = c.width;
      lc.height = c.height;
      lc.camX = c.camX;
      lc.camY = c.camY;
      lc.camZ = c.camZ;
      lc.zoom = c.zoom;
      lc.rotationRad = c.rotationRad;
      lc.tiltT = c.tiltT;
      lc.followCar = c.followCar;
      lc.headingUp = c.headingUp;
      lc.hasActiveRoute = c.hasActiveRoute;
    }

    // Layer & zoom LOD visibility
    const showShortcuts = opts.showShortcuts && zoom >= 0.13;
    for (let i = 0; i < this.shortcutMeshes.length; i++) {
      this.shortcutMeshes[i].visible = showShortcuts;
    }
    for (let i = 0; i < this.shortcutCurbs.length; i++) {
      this.shortcutCurbs[i].visible = showShortcuts;
    }

    const showStreets = zoom >= 0.08;
    for (let i = 0; i < this.streetMeshes.length; i++) {
      this.streetMeshes[i].visible = showStreets;
    }
    for (let i = 0; i < this.streetCurbs.length; i++) {
      this.streetCurbs[i].visible = showStreets;
    }

    this.railLine.visible = zoom >= 0.14;
    this.buildingsGroup.visible = opts.showBuildings && zoom >= 0.09;
    this.arrowWideGroup.visible = opts.showTrafficLanes && zoom >= 0.22;
    this.arrowStdGroup.visible = opts.showTrafficLanes && zoom >= 0.28;

    this.lastShowShortcuts = opts.showShortcuts;
    this.lastShowTrafficLanes = opts.showTrafficLanes;
    this.lastShowBuildings = opts.showBuildings;
    this.sceneDirty = false;

    this.renderer.render(this.scene, this.camera);
  }

  raycastPoint(sx: number, sy: number, width: number, height: number): Vector3DRoadHit | null {
    if (width <= 0 || height <= 0) return null;
    this.ndcVec.set((sx / width) * 2 - 1, -((sy / height) * 2 - 1));
    this.raycaster.setFromCamera(this.ndcVec, this.camera);

    const roadHits = this.raycaster.intersectObjects(this.roadPickMeshes, false);
    if (roadHits.length > 0) {
      const hit = roadHits[0];
      const triMap = hit.object.userData.triQuadMap as Int32Array | undefined;
      const quadIdx =
        triMap && typeof hit.faceIndex === 'number' && hit.faceIndex < triMap.length
          ? triMap[hit.faceIndex]
          : undefined;
      return {
        x: hit.point.x,
        y: hit.point.y,
        z: hit.point.z,
        quadIdx,
      };
    }

    const terrainHits = this.raycaster.intersectObject(this.terrainPickMesh, false);
    if (terrainHits.length > 0) {
      const p = terrainHits[0].point;
      return { x: p.x, y: p.y, z: p.z };
    }
    return null;
  }

  dispose() {
    const canvas = this.renderer.domElement;
    canvas.removeEventListener('webglcontextlost', this.onContextLost);
    canvas.removeEventListener('webglcontextrestored', this.onContextRestored);

    this.scene.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      if (Array.isArray(m.material)) {
        m.material.forEach((mat) => mat.dispose());
      } else if (m.material) {
        m.material.dispose();
      }
    });
    if (this.envRT) {
      this.envRT.dispose();
      this.envRT = null;
    }
    this.renderer.dispose();
  }
}
