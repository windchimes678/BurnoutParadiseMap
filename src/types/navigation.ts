export type DistrictId =
  | 'downtown'
  | 'harbor_town'
  | 'palm_bay'
  | 'silver_lake'
  | 'white_mountain';

export type RoadClass =
  | 'highway'
  | 'arterial'
  | 'street'
  | 'shortcut'
  | 'car_park'
  | 'offroad';

export type POICategory =
  | 'landmark'
  | 'repair_shop'
  | 'gas_station'
  | 'paint_shop'
  | 'junkyard'
  | 'car_park';

export type DriveTheme = 'light' | 'dark';
export type SpeedUnit = 'mph' | 'kmh';
export type GpsConnectionStatus = 'idle' | 'connecting' | 'connected' | 'disconnected';

export interface RemotePlayerTelemetry {
  slot: number;
  x: number;
  y: number;
  z: number;
  headingDeg: number;
  speedMps: number;
  vehicleId?: string;
  name?: string;
  paintColour?: number;
  paintPalette?: number;
  crashing?: boolean;
}

export interface TelemetryFrame {
  x: number;
  y: number;
  z: number;
  headingDeg: number; // 0 = North (-Z), 90 = East (+X), 180 = South (+Z), 270 = West (-X)
  speedMps: number;
  inGame: boolean;
  timestamp: number;
  vehicleId?: string;
  vehicleName?: string;
  vehicleMfg?: string;
  vehicleType?: number;
  boostType?: number;
  boostCurrent?: number;
  boostMax?: number;
  boostTime?: number;
  boostFull?: boolean;
  paintColour?: number;
  paintPalette?: number;
  livery?: number;
  crashing?: boolean;
  deformed?: boolean;
  touchingWall?: boolean;
  inAir?: boolean;
  streetId?: number;
  timeOfDay?: number;
  eventActive?: boolean;
  eventType?: number;
  eventOnline?: boolean;
  eventTimerSec?: number;
  eventScore?: number;
  eventTarget?: number;
  eventProgress?: number;
  raceActive?: boolean;
  raceFinishName?: string;
  raceFinishX?: number;
  raceFinishY?: number;
  raceFinishZ?: number;
  players?: RemotePlayerTelemetry[];
}

export interface DistrictRegion {
  id: DistrictId;
  name: string;
  labelX: number;
  labelZ: number;
  polygon: Array<[number, number]>;
}

export interface MapPOI {
  id: string;
  type: POICategory;
  name: string;
  district: DistrictId;
  streetName: string;
  x: number;
  y?: number;
  z: number;
  hint: string;
  isRaceFinish?: boolean;
}

export interface MapLayerVisibility {
  pois: boolean;
  poiCategories: Record<POICategory, boolean>;
  trafficLanes: boolean;
  shortcuts: boolean;
  streetLabels: boolean;
  buildings: boolean;
  smashGates: boolean;
  billboards: boolean;
  superJumps: boolean;
}

export interface RoadLookupResult {
  streetName: string;
  districtId: DistrictId;
  districtName: string;
  roadClass: RoadClass;
  elevationY: number;
  isTunnel: boolean;
  distanceM: number;
  stackLevel?: number;
  stackTotal?: number;
  bridgeClearanceM?: number;
}

export interface RouteDestination {
  x: number;
  y?: number;
  z: number;
  name: string;
  subtitle: string;
  poi?: MapPOI;
}

export type RouteManeuverType =
  | 'straight'
  | 'slight_left'
  | 'left'
  | 'sharp_left'
  | 'slight_right'
  | 'right'
  | 'sharp_right'
  | 'fork_left'
  | 'fork_right'
  | 'merge_left'
  | 'merge_right'
  | 'exit_left'
  | 'exit_right'
  | 'uturn'
  | 'arrive';

export interface RouteStep {
  type: RouteManeuverType;
  instruction: string;
  streetName: string;
  hint?: string;
  x: number;
  y?: number;
  z: number;
  distanceFromStartM: number;
  outgoingAngleRad?: number;
  incomingAngleRad?: number;
  branchAnglesRad?: number[];
  elevationDeltaM?: number;
  isTunnel?: boolean;
  isBridge?: boolean;
  isComplexJunction?: boolean;
}

export interface RouteOptions {
  allowShortcuts?: boolean;
  headingDeg?: number;
  speedMps?: number;
}

export interface ComputedRoute {
  points: Array<{ x: number; z: number; y: number; layer?: number; isTunnel?: boolean }>;
  totalDistanceM: number;
  estimatedSeconds: number;
  steps: RouteStep[];
  destination: RouteDestination;
  snappedStart: { x: number; z: number; y: number };
  snappedEnd: { x: number; z: number; y: number };
}

export interface RouteProgress {
  remainingDistanceM: number;
  traveledDistanceM: number;
  progressFraction: number;
  estimatedSeconds: number;
  distanceToNextStepM: number;
  nextStep: RouteStep;
  nextStepIndex: number;
  followingStep: RouteStep | null;
  distanceToRouteM: number;
  isOffRouteVertically: boolean;
  currentLayer: number;
  inTunnel: boolean;
  arrived: boolean;
}

