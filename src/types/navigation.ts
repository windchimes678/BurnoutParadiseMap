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

export interface TelemetryFrame {
  x: number;
  y: number;
  z: number;
  headingDeg: number; // 0 = North (-Z), 90 = East (+X), 180 = South (+Z), 270 = West (-X)
  speedMps: number;
  inGame: boolean;
  timestamp: number;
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
  z: number;
  hint: string;
  isRaceFinish?: boolean;
}

export interface MapLayerVisibility {
  pois: boolean;
  trafficLanes: boolean;
  shortcuts: boolean;
  streetLabels: boolean;
  collectibles: boolean;
}

export interface RoadLookupResult {
  streetName: string;
  districtId: DistrictId;
  districtName: string;
  roadClass: RoadClass;
  elevationY: number;
  isTunnel: boolean;
  distanceM: number;
}
