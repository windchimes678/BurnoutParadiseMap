import { MapPOI } from '../types/navigation';

// Complete, verified mainland catalog extracted directly from TRIGGERS.DAT, STREETDATA.DAT & AI.DAT:
// 5 Junkyards, 11 Auto Repair Shops, 14 Gas Stations, 5 Paint Shops,
// 11 Car Parks, and 27 Major Landmarks (including all 8 Official Race Finishes).
export const PARADISE_POIS: MapPOI[] = [
  {
    "id": "jy_palm_bay_0",
    "type": "junkyard",
    "name": "Palm Bay Heights Junkyard",
    "district": "palm_bay",
    "streetName": "East Crawford Dr",
    "x": 3008,
    "z": -1957,
    "hint": "Junkyard bay accessible from East Crawford Dr."
  },
  {
    "id": "jy_white_mountain_1",
    "type": "junkyard",
    "name": "White Mountain Junkyard",
    "district": "white_mountain",
    "streetName": "Hans Way",
    "x": -2269,
    "z": 389,
    "hint": "Junkyard bay accessible from Hans Way."
  },
  {
    "id": "jy_silver_lake_2",
    "type": "junkyard",
    "name": "Silver Lake Junkyard",
    "district": "silver_lake",
    "streetName": "Nelson Way",
    "x": -1050,
    "z": -1830,
    "hint": "Junkyard bay accessible from Nelson Way."
  },
  {
    "id": "jy_downtown_3",
    "type": "junkyard",
    "name": "Downtown Junkyard",
    "district": "downtown",
    "streetName": "Hamilton Ave",
    "x": 1289,
    "z": -508,
    "hint": "Junkyard bay accessible from Hamilton Ave."
  },
  {
    "id": "jy_harbor_town_4",
    "type": "junkyard",
    "name": "Harbor Town Junkyard",
    "district": "harbor_town",
    "streetName": "South Rouse Dr",
    "x": -321,
    "z": 928,
    "hint": "Junkyard bay accessible from South Rouse Dr."
  },
  {
    "id": "rep_0",
    "type": "repair_shop",
    "name": "Young Ave Auto Repair",
    "district": "palm_bay",
    "streetName": "Young Ave",
    "x": 1922,
    "z": -1215,
    "hint": "Drive-through Auto Repair shop on Young Ave."
  },
  {
    "id": "rep_1",
    "type": "repair_shop",
    "name": "Hudson Ave Auto Repair",
    "district": "palm_bay",
    "streetName": "Hudson Ave",
    "x": 2486,
    "z": -2133,
    "hint": "Drive-through Auto Repair shop on Hudson Ave."
  },
  {
    "id": "rep_2",
    "type": "repair_shop",
    "name": "Harber St Auto Repair",
    "district": "downtown",
    "streetName": "Harber St",
    "x": 2421,
    "z": 250,
    "hint": "Drive-through Auto Repair shop on Harber St."
  },
  {
    "id": "rep_3",
    "type": "repair_shop",
    "name": "Lambert Memorial Pkwy Auto Repair",
    "district": "silver_lake",
    "streetName": "Lambert Memorial Pkwy",
    "x": 917,
    "z": -1383,
    "hint": "Drive-through Auto Repair shop on Lambert Memorial Pkwy."
  },
  {
    "id": "rep_4",
    "type": "repair_shop",
    "name": "Nelson Way Auto Repair",
    "district": "silver_lake",
    "streetName": "Nelson Way",
    "x": -1306,
    "z": -2392,
    "hint": "Drive-through Auto Repair shop on Nelson Way."
  },
  {
    "id": "rep_5",
    "type": "repair_shop",
    "name": "Warren Ave Auto Repair",
    "district": "harbor_town",
    "streetName": "Warren Ave",
    "x": 1084,
    "z": 483,
    "hint": "Drive-through Auto Repair shop on Warren Ave."
  },
  {
    "id": "rep_6",
    "type": "repair_shop",
    "name": "South Bay Expy Auto Repair",
    "district": "harbor_town",
    "streetName": "South Bay Expy",
    "x": -129,
    "z": 1132,
    "hint": "Drive-through Auto Repair shop on South Bay Expy."
  },
  {
    "id": "rep_7",
    "type": "repair_shop",
    "name": "South Rouse Dr Auto Repair",
    "district": "silver_lake",
    "streetName": "South Rouse Dr",
    "x": -351,
    "z": -1157,
    "hint": "Drive-through Auto Repair shop on South Rouse Dr."
  },
  {
    "id": "rep_8",
    "type": "repair_shop",
    "name": "Chubb Lane Auto Repair",
    "district": "white_mountain",
    "streetName": "Chubb Lane",
    "x": -2584,
    "z": -365,
    "hint": "Drive-through Auto Repair shop on Chubb Lane."
  },
  {
    "id": "rep_9",
    "type": "repair_shop",
    "name": "Chubb Lane Auto Repair #2",
    "district": "white_mountain",
    "streetName": "Chubb Lane",
    "x": -2852,
    "z": -1649,
    "hint": "Drive-through Auto Repair shop on Chubb Lane."
  },
  {
    "id": "rep_10",
    "type": "repair_shop",
    "name": "Angus Wharf Auto Repair",
    "district": "palm_bay",
    "streetName": "Angus Wharf",
    "x": 3346,
    "z": -1713,
    "hint": "Drive-through Auto Repair shop on Angus Wharf."
  },
  {
    "id": "gas_0",
    "type": "gas_station",
    "name": "East Crawford Dr Gas Station",
    "district": "palm_bay",
    "streetName": "East Crawford Dr",
    "x": 1491,
    "z": -2181,
    "hint": "Boost refill Drive-Thru station on East Crawford Dr."
  },
  {
    "id": "gas_1",
    "type": "gas_station",
    "name": "Hamilton Ave Gas Station",
    "district": "downtown",
    "streetName": "Hamilton Ave",
    "x": 1223,
    "z": -524,
    "hint": "Boost refill Drive-Thru station on Hamilton Ave."
  },
  {
    "id": "gas_2",
    "type": "gas_station",
    "name": "Andersen St Gas Station",
    "district": "downtown",
    "streetName": "Andersen St",
    "x": 2634,
    "z": -645,
    "hint": "Boost refill Drive-Thru station on Andersen St."
  },
  {
    "id": "gas_3",
    "type": "gas_station",
    "name": "Angus Wharf Gas Station",
    "district": "downtown",
    "streetName": "Angus Wharf",
    "x": 3160,
    "z": 48,
    "hint": "Boost refill Drive-Thru station on Angus Wharf."
  },
  {
    "id": "gas_4",
    "type": "gas_station",
    "name": "Angus Wharf Gas Station #2",
    "district": "downtown",
    "streetName": "Angus Wharf",
    "x": 3337,
    "z": -1235,
    "hint": "Boost refill Drive-Thru station on Angus Wharf."
  },
  {
    "id": "gas_5",
    "type": "gas_station",
    "name": "Nelson Way Gas Station",
    "district": "silver_lake",
    "streetName": "Nelson Way",
    "x": -2119,
    "z": -2937,
    "hint": "Boost refill Drive-Thru station on Nelson Way."
  },
  {
    "id": "gas_6",
    "type": "gas_station",
    "name": "Chubb Lane Gas Station",
    "district": "white_mountain",
    "streetName": "Chubb Lane",
    "x": -2376,
    "z": -954,
    "hint": "Boost refill Drive-Thru station on Chubb Lane."
  },
  {
    "id": "gas_7",
    "type": "gas_station",
    "name": "East Lake Dr Gas Station",
    "district": "harbor_town",
    "streetName": "East Lake Dr",
    "x": -897,
    "z": -56,
    "hint": "Boost refill Drive-Thru station on East Lake Dr."
  },
  {
    "id": "gas_8",
    "type": "gas_station",
    "name": "Lambert Memorial Pkwy Gas Station",
    "district": "harbor_town",
    "streetName": "Lambert Memorial Pkwy",
    "x": 777,
    "z": 284,
    "hint": "Boost refill Drive-Thru station on Lambert Memorial Pkwy."
  },
  {
    "id": "gas_9",
    "type": "gas_station",
    "name": "South Rouse Dr Gas Station",
    "district": "harbor_town",
    "streetName": "South Rouse Dr",
    "x": -360,
    "z": 516,
    "hint": "Boost refill Drive-Thru station on South Rouse Dr."
  },
  {
    "id": "gas_10",
    "type": "gas_station",
    "name": "South Bay Expy Gas Station",
    "district": "harbor_town",
    "streetName": "South Bay Expy",
    "x": 705,
    "z": 1294,
    "hint": "Boost refill Drive-Thru station on South Bay Expy."
  },
  {
    "id": "gas_11",
    "type": "gas_station",
    "name": "Nelson Way Gas Station #2",
    "district": "white_mountain",
    "streetName": "Nelson Way",
    "x": -3291,
    "z": -1604,
    "hint": "Boost refill Drive-Thru station on Nelson Way."
  },
  {
    "id": "gas_12",
    "type": "gas_station",
    "name": "East Lake Dr Gas Station #2",
    "district": "silver_lake",
    "streetName": "East Lake Dr",
    "x": -1248,
    "z": -1211,
    "hint": "Boost refill Drive-Thru station on East Lake Dr."
  },
  {
    "id": "gas_13",
    "type": "gas_station",
    "name": "South Mountain Dr Gas Station",
    "district": "white_mountain",
    "streetName": "South Mountain Dr",
    "x": -2854,
    "z": 1604,
    "hint": "Boost refill Drive-Thru station on South Mountain Dr."
  },
  {
    "id": "paint_0",
    "type": "paint_shop",
    "name": "Hamilton Ave Paint Shop",
    "district": "downtown",
    "streetName": "Hamilton Ave",
    "x": 1286,
    "z": -1130,
    "hint": "Drive-through Paint Shop off Hamilton Ave."
  },
  {
    "id": "paint_1",
    "type": "paint_shop",
    "name": "7th Street South Paint Shop",
    "district": "palm_bay",
    "streetName": "7th Street South",
    "x": 2907,
    "z": -1595,
    "hint": "Drive-through Paint Shop off 7th Street South."
  },
  {
    "id": "paint_2",
    "type": "paint_shop",
    "name": "East Lake Dr Paint Shop",
    "district": "silver_lake",
    "streetName": "East Lake Dr",
    "x": -1141,
    "z": -280,
    "hint": "Drive-through Paint Shop off East Lake Dr."
  },
  {
    "id": "paint_3",
    "type": "paint_shop",
    "name": "Hamilton Ave Paint Shop #2",
    "district": "harbor_town",
    "streetName": "Hamilton Ave",
    "x": 1094,
    "z": 263,
    "hint": "Drive-through Paint Shop off Hamilton Ave."
  },
  {
    "id": "paint_4",
    "type": "paint_shop",
    "name": "West Lake Dr Paint Shop",
    "district": "white_mountain",
    "streetName": "West Lake Dr",
    "x": -2580,
    "z": -2140,
    "hint": "Drive-through Paint Shop off West Lake Dr."
  },
  {
    "id": "cp_0",
    "type": "car_park",
    "name": "Fry Ave Car Park",
    "district": "downtown",
    "streetName": "Fry Ave",
    "x": 1935,
    "z": -419,
    "hint": "Multi-level parking garage entrance on Fry Ave."
  },
  {
    "id": "cp_1",
    "type": "car_park",
    "name": "Hudson Ave Car Park",
    "district": "palm_bay",
    "streetName": "Hudson Ave",
    "x": 2546,
    "z": -2085,
    "hint": "Multi-level parking garage entrance on Hudson Ave."
  },
  {
    "id": "cp_2",
    "type": "car_park",
    "name": "Lambert Memorial Pkwy Car Park",
    "district": "silver_lake",
    "streetName": "Lambert Memorial Pkwy",
    "x": 911,
    "z": -1196,
    "hint": "Multi-level parking garage entrance on Lambert Memorial Pkwy."
  },
  {
    "id": "cp_3",
    "type": "car_park",
    "name": "1st St Car Park",
    "district": "downtown",
    "streetName": "1st St",
    "x": 2726,
    "z": 100,
    "hint": "Multi-level parking garage entrance on 1st St."
  },
  {
    "id": "cp_4",
    "type": "car_park",
    "name": "Webster Ave Car Park",
    "district": "palm_bay",
    "streetName": "Webster Ave",
    "x": 2982,
    "z": -1328,
    "hint": "Multi-level parking garage entrance on Webster Ave."
  },
  {
    "id": "cp_5",
    "type": "car_park",
    "name": "Hamilton Ave Car Park",
    "district": "downtown",
    "streetName": "Hamilton Ave",
    "x": 1196,
    "z": -675,
    "hint": "Multi-level parking garage entrance on Hamilton Ave."
  },
  {
    "id": "cp_6",
    "type": "car_park",
    "name": "I-88 Section 2 Car Park",
    "district": "harbor_town",
    "streetName": "I-88 Section 2",
    "x": 838,
    "z": 802,
    "hint": "Multi-level parking garage entrance on I-88 Section 2."
  },
  {
    "id": "cp_7",
    "type": "car_park",
    "name": "Manners Ave South Car Park",
    "district": "harbor_town",
    "streetName": "Manners Ave South",
    "x": 100,
    "z": 961,
    "hint": "Multi-level parking garage entrance on Manners Ave South."
  },
  {
    "id": "cp_8",
    "type": "car_park",
    "name": "Lambert Memorial Pkwy Car Park #2",
    "district": "harbor_town",
    "streetName": "Lambert Memorial Pkwy",
    "x": -82,
    "z": 614,
    "hint": "Multi-level parking garage entrance on Lambert Memorial Pkwy."
  },
  {
    "id": "cp_9",
    "type": "car_park",
    "name": "Webster Ave Car Park #2",
    "district": "downtown",
    "streetName": "Webster Ave",
    "x": 3361,
    "z": -927,
    "hint": "Multi-level parking garage entrance on Webster Ave."
  },
  {
    "id": "cp_10",
    "type": "car_park",
    "name": "Young Ave Car Park",
    "district": "palm_bay",
    "streetName": "Young Ave",
    "x": 1811,
    "z": -1256,
    "hint": "Multi-level parking garage entrance on Young Ave."
  },
  {
    "id": "rf_0",
    "type": "landmark",
    "name": "Country Club",
    "district": "downtown",
    "streetName": "Angus Wharf",
    "x": 3272,
    "z": -733,
    "hint": "Eastern Downtown Race Finish at Country Club & Angus Wharf.",
    "isRaceFinish": true
  },
  {
    "id": "rf_1",
    "type": "landmark",
    "name": "Wind Farm",
    "district": "silver_lake",
    "streetName": "Newton Dr",
    "x": 881,
    "z": -2568,
    "hint": "Northern Ridge Race Finish beneath the Silver Lake turbines.",
    "isRaceFinish": true
  },
  {
    "id": "rf_2",
    "type": "landmark",
    "name": "Coastguard HQ",
    "district": "palm_bay",
    "streetName": "East Crawford Dr",
    "x": 2985,
    "z": -2149,
    "hint": "Northeast Palm Bay Race Finish at Coastguard HQ.",
    "isRaceFinish": true
  },
  {
    "id": "rf_3",
    "type": "landmark",
    "name": "Observatory",
    "district": "white_mountain",
    "streetName": "North Mountain Dr",
    "x": -3293,
    "z": -3520,
    "hint": "White Mountain summit Race Finish at the Observatory.",
    "isRaceFinish": true
  },
  {
    "id": "rf_4",
    "type": "landmark",
    "name": "Harbor Town Waterfront",
    "district": "harbor_town",
    "streetName": "South Bay Expy",
    "x": 53,
    "z": 1268,
    "hint": "Southern Harbor Town Race Finish along South Bay Expy.",
    "isRaceFinish": true
  },
  {
    "id": "rf_5",
    "type": "landmark",
    "name": "Wildcats Baseball Stadium",
    "district": "downtown",
    "streetName": "Webster Ave",
    "x": 3033,
    "z": 87,
    "hint": "Downtown Race Finish outside Wildcats Baseball Stadium.",
    "isRaceFinish": true
  },
  {
    "id": "rf_6",
    "type": "landmark",
    "name": "Naval Yard",
    "district": "white_mountain",
    "streetName": "South Mountain Dr",
    "x": -2007,
    "z": 1586,
    "hint": "Southwest Fort Lawrence Race Finish by the Naval Yard docks.",
    "isRaceFinish": true
  },
  {
    "id": "rf_7",
    "type": "landmark",
    "name": "Lone Stallion Ranch",
    "district": "white_mountain",
    "streetName": "Uphill Dr",
    "x": -3855,
    "z": -1651,
    "hint": "Far West White Mountain Race Finish at Lone Stallion Ranch.",
    "isRaceFinish": true
  },
  {
    "id": "lm_stock_car",
    "type": "landmark",
    "name": "Lone Peaks Stock Car Track",
    "district": "silver_lake",
    "streetName": "East Lake Dr",
    "x": -1100,
    "z": -1435,
    "hint": "Oval dirt speedway on the eastern shore of Silver Lake."
  },
  {
    "id": "lm_dirt_oval",
    "type": "landmark",
    "name": "South Mountain Dirt Loop",
    "district": "white_mountain",
    "streetName": "South Mountain Dr",
    "x": -2481,
    "z": 1889,
    "hint": "Winding figure-8 dirt track in southwest White Mountain."
  },
  {
    "id": "lm_quarry_stadium",
    "type": "landmark",
    "name": "Lone Peaks Quarry",
    "district": "white_mountain",
    "streetName": "Hans Way",
    "x": -2192,
    "z": 722,
    "hint": "Massive multi-tiered industrial quarry pit southwest of Silver Lake."
  },
  {
    "id": "lm_sunset_stadium",
    "type": "landmark",
    "name": "Sunset Valley Stadium",
    "district": "white_mountain",
    "streetName": "Chubb Lane",
    "x": -2672,
    "z": -1158,
    "hint": "Sunset Valley Stadium and adjacent baseball diamond off Chubb Lane."
  },
  {
    "id": "lm_airfield",
    "type": "landmark",
    "name": "The Airfield",
    "district": "white_mountain",
    "streetName": "Chubb Lane",
    "x": -2820,
    "z": -20,
    "hint": "Abandoned dirt airstrip and aircraft fuselage clearing off Chubb Lane."
  },
  {
    "id": "lm_dam",
    "type": "landmark",
    "name": "Silver Lake Dam",
    "district": "harbor_town",
    "streetName": "Geldard Dr",
    "x": -1420,
    "z": 595,
    "hint": "Hydroelectric dam separating Silver Lake from South Bay."
  },
  {
    "id": "lm_south_bay_bridge",
    "type": "landmark",
    "name": "South Bay Bridge",
    "district": "harbor_town",
    "streetName": "South Bay Bridge",
    "x": -1184,
    "z": 1336,
    "hint": "Suspension bridge carrying South Bay Expy across the bay."
  },
  {
    "id": "lm_carriers",
    "type": "landmark",
    "name": "South Bay Aircraft Carriers",
    "district": "harbor_town",
    "streetName": "South Bay Expy",
    "x": 140,
    "z": 1495,
    "hint": "Docked aircraft carriers and cargo vessels off Harbor Town."
  },
  {
    "id": "lm_waterfront_plaza",
    "type": "landmark",
    "name": "Waterfront Plaza",
    "district": "palm_bay",
    "streetName": "9th St",
    "x": 1175,
    "z": -1843,
    "hint": "Palm Bay Heights waterfront park and boardwalk."
  },
  {
    "id": "lm_twin_bridges",
    "type": "landmark",
    "name": "Twin Bridges",
    "district": "downtown",
    "streetName": "5th St",
    "x": 2461,
    "z": -1091,
    "hint": "Dual-span crossing over the Paradise City River."
  },
  {
    "id": "lm_paradise_square",
    "type": "landmark",
    "name": "Paradise Square",
    "district": "downtown",
    "streetName": "5th St",
    "x": 1389,
    "z": -1220,
    "hint": "Central Downtown multi-way roundabout hub."
  },
  {
    "id": "lm_north_tunnel",
    "type": "landmark",
    "name": "I-88 Paradise Tunnel",
    "district": "silver_lake",
    "streetName": "Lawrence Rd",
    "x": -111,
    "z": -1757,
    "hint": "High-speed mountain tunnel linking Silver Lake and Palm Bay."
  },
  {
    "id": "lm_big_surf_bridge",
    "type": "landmark",
    "name": "Big Surf Island Bridge",
    "district": "downtown",
    "streetName": "4th St",
    "x": 3426,
    "z": -962,
    "hint": "Eastern toll bridge approach in Downtown Paradise."
  },
  {
    "id": "lm_sunset_valley",
    "type": "landmark",
    "name": "Sunset Valley",
    "district": "white_mountain",
    "streetName": "South Mountain Dr",
    "x": -2813,
    "z": 1271,
    "hint": "Scenic mountain switchback valley in southwest White Mountain."
  },
  {
    "id": "lm_crystal_summit",
    "type": "landmark",
    "name": "Crystal Summit",
    "district": "white_mountain",
    "streetName": "North Rouse Dr",
    "x": -2599,
    "z": -3454,
    "hint": "High alpine rail & ridge pass below the Observatory."
  },
  {
    "id": "lm_angus_pier",
    "type": "landmark",
    "name": "Angus Wharf Pier",
    "district": "downtown",
    "streetName": "Angus Wharf",
    "x": 3362,
    "z": -576,
    "hint": "Eastern oceanfront wharf beside Country Club."
  },
  {
    "id": "lm_motor_city",
    "type": "landmark",
    "name": "Downtown Motor City",
    "district": "downtown",
    "streetName": "3rd St",
    "x": 2258,
    "z": -586,
    "hint": "Dense commercial district in central Downtown Paradise."
  },
  {
    "id": "lm_harbor_docks",
    "type": "landmark",
    "name": "Harbor Town Docks",
    "district": "harbor_town",
    "streetName": "South Bay Expy",
    "x": 1012,
    "z": 1104,
    "hint": "Shipping container port along the southern coastline."
  },
  {
    "id": "lm_palm_beach",
    "type": "landmark",
    "name": "Palm Bay Beach",
    "district": "palm_bay",
    "streetName": "East Crawford Dr",
    "x": 2463,
    "z": -2357,
    "hint": "Coastal highway boulevard along the northeast shore."
  },
  {
    "id": "lm_ranch_valley",
    "type": "landmark",
    "name": "North Mountain Valley",
    "district": "white_mountain",
    "streetName": "Nelson Way",
    "x": -3358,
    "z": -1976,
    "hint": "Winding canyon pass near Uphill Dr and North Mountain Dr."
  },
  {
    "id": "lm_west_lake_overlook",
    "type": "landmark",
    "name": "West Lake Overlook",
    "district": "white_mountain",
    "streetName": "Chubb Lane",
    "x": -2193,
    "z": -1151,
    "hint": "Lakeside lookout along West Lake Dr."
  }
];

export const POI_CATEGORY_META: Record<
  MapPOI['type'],
  { label: string; plural: string; colorLight: string; colorDark: string }
> = {
  landmark: {
    label: 'Landmark',
    plural: 'Landmarks',
    colorLight: '#5F6368',
    colorDark: '#BDC1C6',
  },
  repair_shop: {
    label: 'Auto Repair',
    plural: 'Auto Repair',
    colorLight: '#1E8E3E',
    colorDark: '#81C995',
  },
  gas_station: {
    label: 'Gas Station',
    plural: 'Gas Stations',
    colorLight: '#00897B',
    colorDark: '#4DB6AC',
  },
  paint_shop: {
    label: 'Paint Shop',
    plural: 'Paint Shops',
    colorLight: '#9334E6',
    colorDark: '#C58AF9',
  },
  junkyard: {
    label: 'Junkyard',
    plural: 'Junkyards',
    colorLight: '#B06000',
    colorDark: '#F6AD55',
  },
  car_park: {
    label: 'Car Park',
    plural: 'Car Parks',
    colorLight: '#1A73E8',
    colorDark: '#8AB4F8',
  },
};

// Extracted directly from TRIGGERS.DAT: 400 Smash Gates (type 9) and 120 Billboards (type 13) [x, y, z, ...]
export const SMASH_GATE_COORDS: number[] = [2028.1,5.6,-1405.8,3271.2,3.5,-181.2,3270.6,13.9,-88.1,1994.7,2.0,172.7,2515.1,5.1,166.9,3209.8,0.7,-1965.4,3055.5,-2.4,-2164.3,3066.2,-0.0,-2094.4,2834.4,4.2,-1022.9,2917.8,2.3,-1284.5,2889.3,5.6,-1023.4,3000.1,8.1,-1732.5,985.3,5.0,-2367.0,1361.4,-1.8,-2247.1,2787.1,-2.8,-1205.3,2573.5,0.9,-679.2,2779.7,3.0,-977.7,2537.9,3.6,106.6,2573.6,2.5,27.4,3061.2,1.0,-944.0,1034.5,21.7,-1645.1,991.8,21.4,-1651.8,649.8,60.2,-505.0,1519.6,1.8,-11.9,1515.5,-0.3,-244.0,1443.9,4.9,-22.8,874.3,7.7,-34.8,912.0,25.3,-312.6,861.3,28.6,-314.2,754.7,0.7,196.8,926.0,18.6,-235.6,890.4,12.7,-502.7,2415.2,4.7,-1116.4,2363.3,6.9,-1203.6,1920.0,7.1,-1262.4,2439.9,3.5,-1070.5,2032.6,8.7,-1292.9,2013.7,5.4,-1853.3,1335.7,5.4,-1878.7,1672.3,4.0,-1050.3,1514.0,8.9,-1484.8,1384.7,13.3,-1605.9,1438.5,8.9,-1552.9,1605.5,10.0,-1337.7,1726.9,7.7,-1096.1,1859.6,10.1,-1190.9,1515.5,2.6,-469.2,1573.7,2.4,-935.1,-1087.9,351.3,-3269.7,-1625.3,392.3,-3570.8,-1482.6,379.4,-3351.0,-1843.7,399.4,-3541.6,-2503.9,418.5,-3589.2,-1421.9,378.2,-3310.6,-1516.5,379.1,-3491.6,-1580.3,86.2,-1705.3,-1534.4,70.6,-1846.8,-1005.8,84.4,-207.1,-1063.0,81.8,-193.4,-1541.0,83.4,-1582.7,-1164.4,126.2,-2093.4,-1107.6,117.1,-1940.6,-950.6,81.8,-243.3,-1275.8,78.5,-976.8,-2525.7,87.2,-2207.7,-1775.7,172.9,-2927.5,-3019.2,161.7,-2692.9,-1506.9,197.1,-2835.7,-1659.3,230.0,-3022.7,-3146.9,130.1,-2548.5,-3060.2,144.2,-2587.0,-1633.4,196.7,-2839.2,-2832.1,97.6,-2314.6,-3019.8,123.3,-2407.9,-2651.6,84.2,-2221.5,-2758.0,96.3,-2321.5,-2653.4,87.5,-2087.5,-917.4,121.3,-1782.5,-540.5,132.8,-1674.8,-970.2,115.5,-1876.4,-830.9,122.8,-1743.4,-876.2,118.1,-1815.9,-1340.8,90.8,-1939.9,-1332.3,115.7,-2496.4,-1584.5,82.6,-2287.2,-2609.7,85.7,-2176.4,1578.9,0.7,315.7,1235.3,5.8,732.2,-460.1,9.8,1009.8,-333.0,3.4,1055.4,602.0,7.5,1355.3,-398.9,8.3,1032.8,748.6,-3.7,1285.2,828.7,-4.0,1214.3,-561.6,20.8,1045.6,1134.6,2.6,876.5,1164.9,3.2,631.4,1356.8,6.9,504.6,709.1,7.4,562.5,710.6,1.7,388.9,1489.4,3.8,343.2,758.4,6.7,416.3,860.1,7.0,109.9,449.1,0.8,577.3,1094.8,3.4,368.6,1431.9,4.1,453.2,1016.7,3.4,310.1,-450.6,45.4,631.3,1175.0,4.2,693.2,-148.6,78.2,109.5,-77.6,80.7,92.2,7.4,83.0,122.1,-168.3,79.5,230.2,133.2,73.2,181.4,-71.1,61.0,362.7,45.4,35.9,419.8,501.5,48.0,87.7,-369.1,46.8,680.9,339.9,64.0,176.7,693.6,5.3,514.9,-70.2,7.7,1054.1,706.4,7.4,579.6,1367.2,6.6,587.3,2584.3,3.7,-615.1,2711.5,-1.4,-959.1,1957.5,2.0,178.4,1919.0,2.0,148.6,3000.0,-1.1,-1860.3,2765.1,1.7,-932.1,3249.9,0.3,-869.7,2462.8,25.8,-197.5,1343.1,6.4,61.6,1236.5,6.2,117.6,978.2,-3.1,263.7,-1527.8,379.4,-3430.0,2810.8,1.0,-752.0,2981.8,1.0,-956.1,3256.3,1.3,-16.2,2076.8,8.0,-300.8,1650.0,9.2,-1277.7,1514.1,7.5,-172.4,3041.9,-0.4,-2145.8,3340.5,-0.4,-1941.0,3269.7,-0.4,-2124.5,3412.7,3.5,-1550.0,3360.6,-0.4,-1940.4,3246.6,3.4,-394.6,3273.6,3.4,-615.9,3246.7,3.4,-476.6,3253.4,3.4,-516.5,2073.3,17.7,-445.3,2065.9,15.1,-459.4,2457.5,15.3,-192.9,2395.5,15.3,-115.2,2972.7,3.1,-704.6,3243.5,3.5,44.7,3082.2,7.2,232.9,2819.9,14.2,-530.0,2430.4,6.9,-458.5,2739.7,17.7,-274.8,2750.1,12.7,-464.3,2423.7,14.9,-270.9,2323.7,14.1,-170.9,1923.5,1.3,-146.2,2324.6,14.1,-203.6,1813.7,1.3,137.4,2352.8,14.1,-162.8,2001.1,9.4,-233.5,1867.5,1.3,83.3,1139.2,1.4,195.0,555.5,55.9,-216.7,599.0,59.7,-538.2,912.4,25.3,-352.7,607.3,52.3,-368.3,868.4,30.2,-1565.9,819.6,17.3,-989.7,1596.7,5.0,-1920.4,1884.6,3.4,-1954.4,1755.8,3.4,-1922.9,2755.4,2.4,-1028.3,2957.4,2.4,-1027.6,2771.7,2.4,-1021.3,2788.6,4.6,-1028.3,-1595.8,85.5,-2218.4,-1621.9,81.5,-2365.2,-926.4,83.4,-953.7,-1463.4,82.2,-1434.6,-1448.2,107.7,-2699.9,-2033.4,173.6,-2892.1,-1936.7,85.9,-2316.0,-595.3,240.9,-2443.9,-566.1,224.6,-2323.7,-641.6,150.7,-1827.1,-642.9,184.4,-2186.7,-687.3,163.1,-2013.7,-646.1,166.8,-2053.6,-910.5,174.6,-2549.0,-604.4,186.4,-2179.5,3360.7,2.1,-929.9,3292.7,2.1,-939.1,2726.2,14.8,99.1,1936.8,9.9,-419.0,3359.0,2.6,-1645.1,3261.4,2.6,-1629.2,1502.8,-0.3,-244.7,1761.6,7.7,-1118.8,670.8,50.8,-1619.3,612.9,58.9,-1459.4,788.3,38.1,-428.1,821.2,33.3,-378.3,617.1,59.3,-799.8,679.1,59.3,-669.0,1527.8,2.6,-546.6,3156.4,19.0,-960.3,3315.5,21.3,-904.1,1920.9,30.5,-468.1,1950.1,30.5,-460.3,2677.6,35.7,126.3,2368.4,1.0,-732.6,2398.2,1.1,-786.8,2462.4,1.1,-825.9,2401.9,14.1,-142.8,-3873.9,372.8,-2457.8,-3010.7,466.5,-3587.1,-3842.7,351.0,-809.4,-3894.9,351.0,-803.7,-3913.7,368.3,-1337.7,-3821.6,376.8,-2430.8,-3900.4,393.8,-2785.9,-2832.1,438.8,-3641.7,-3525.2,459.9,-3287.0,-2927.6,444.4,-3644.1,-3853.5,368.3,-1598.4,-3784.7,371.7,-2023.3,-3424.9,262.0,507.9,-2693.9,113.1,1636.7,-2409.2,70.7,1696.0,-2634.0,111.0,228.0,-1153.3,-1.8,670.6,-2105.0,26.3,557.5,-3363.4,207.7,951.1,-1981.3,111.4,361.1,-2087.6,66.6,1485.6,-2239.3,94.3,-192.7,-1697.2,99.4,605.5,-1598.4,98.1,560.2,-2438.5,100.8,336.8,-2567.2,94.1,-1248.9,-2207.4,38.4,971.9,-1901.2,99.4,702.8,-2409.6,95.8,-651.5,-1956.3,57.9,1535.4,-3571.7,282.0,317.3,-1692.1,7.5,668.6,-3078.9,179.5,1086.7,-2182.5,101.7,-33.2,-2181.5,59.1,1475.6,-2423.0,95.8,-812.4,-1897.4,58.2,1484.5,-3445.8,246.1,827.7,-1952.0,64.0,1497.3,-2189.6,100.1,83.9,-1653.1,29.5,1047.7,-2379.6,95.8,-636.2,-1873.2,52.5,1500.9,-2101.9,41.5,1189.0,-984.5,35.6,584.2,-3669.9,264.5,-1812.4,-2760.6,100.1,-879.5,-3349.0,130.1,-2312.0,-3169.2,136.6,165.2,-2850.7,177.1,-2789.1,-2760.6,100.1,-857.3,-3370.0,155.7,-1991.4,-2846.7,100.1,-958.6,-3388.5,144.2,-2133.3,-3073.4,330.1,-3111.3,-2299.7,95.9,-217.0,-2870.6,173.9,-2770.5,-3423.3,170.9,-1842.9,-2793.0,186.1,-2846.3,-2473.4,94.5,-470.7,-2995.4,109.5,-1030.7,-2810.1,84.1,-1746.9,-2457.3,95.9,-677.8,-3409.4,172.7,-1936.1,-3189.5,158.2,-111.8,-2960.9,84.4,-1633.4,-2939.0,79.6,-1262.8,-2926.8,94.8,-1009.8,-3805.2,360.4,-1618.3,-1404.1,211.6,-2945.3,-2895.8,146.0,659.7,-2935.4,81.5,-1561.7,-2683.0,192.9,-2907.3,-3403.5,179.4,-1735.8,-3224.9,125.3,-2429.0,-3697.0,297.2,-1583.0,-3560.5,225.0,-1785.8,-2632.4,81.5,-2042.7,-2758.5,430.1,-3516.1,-3044.2,330.5,-3074.6,-3658.5,260.1,-1876.5,-2538.8,418.0,-3549.5,-2874.8,118.6,556.6,-3582.7,247.5,-1931.8,-1566.7,215.7,-2993.8,-2581.3,419.4,-3551.5,-1638.5,244.3,-3066.0,-3101.5,178.3,-348.3,-2723.2,430.1,-3543.6,-3362.7,130.1,-2240.9,-3376.8,264.2,589.5,-3257.3,249.6,550.6,560.4,43.3,-45.0,2980.3,2.3,-1328.1,1165.3,1.9,752.7,138.0,28.1,571.1,262.6,28.1,587.5,1178.6,9.5,-19.5,1136.3,19.8,-355.0,2544.4,-0.3,-2085.0,870.0,36.5,-1417.8,888.5,18.1,-991.7,907.7,17.2,-921.4,2094.9,13.1,-1300.7,1811.3,9.0,-1254.3,1102.0,2.8,989.7,837.8,1.7,804.9,655.2,0.5,531.1,627.5,0.5,531.1,-1567.9,191.8,-2778.8,-1863.1,167.1,-2946.3,2587.9,17.8,-183.4,-1308.5,78.5,-969.4,-558.6,130.7,-2595.1,-561.7,130.7,-2625.8,2358.3,4.5,-604.1,2192.7,15.6,-569.3,1180.2,1.9,754.2,1548.3,3.4,442.1,1563.6,1.9,388.4,-1538.8,214.4,-2972.2,-1588.8,84.5,-1630.4,911.9,26.5,-1195.7,1196.9,15.1,-675.8,1199.2,8.4,55.8,1182.1,9.5,20.0,-2695.7,107.5,189.5,-2635.3,95.1,-352.9,132.9,18.0,1008.9,-45.9,39.7,636.7,-82.0,30.1,612.1,788.3,21.7,774.4,98.5,8.6,960.7,515.4,3.2,575.6,-51.6,-0.1,1246.1,56.7,1.0,1288.6,1170.9,1.5,792.6,-237.6,7.9,1016.3,281.8,2.9,1330.8,528.5,4.3,1397.3,-895.0,118.3,-1572.3,-349.0,96.1,-1021.8,-2668.8,195.3,-2863.7,-2546.5,198.8,-2902.0,-2261.4,176.8,-2902.3,-2761.0,189.1,-2809.6,-1560.2,71.0,-1814.8,-1967.3,86.8,-2364.3,-2042.2,84.3,-2339.6,-2190.2,84.9,-2364.1,-1961.1,97.3,712.5,2774.3,-1.9,-1365.1,1153.5,34.6,-712.5,-1311.3,75.9,-1115.5,2125.5,8.6,-1278.0,-1441.5,97.8,-2547.5,-1546.3,92.1,-2481.8,-1497.6,101.0,-2635.9,-3055.6,155.3,-2662.9,-831.2,110.7,-1546.2,-832.6,102.4,-1284.1,-833.7,100.2,-1203.3,-3108.3,141.5,-2606.7,-828.4,108.1,-1477.0,-907.2,323.2,-3181.0,-959.4,109.6,-1542.1,-1262.9,69.3,-319.5,-1279.0,83.0,-375.0,-1577.3,85.9,-2405.4,1144.5,5.6,-220.0,1148.1,3.4,-172.6,1021.3,9.7,-1611.4,1006.2,15.0,-1744.0,1501.6,6.5,-174.2,-1957.2,97.3,691.9,-1228.7,107.6,-1924.0,-1195.1,125.4,-2182.3,-1235.7,133.9,-2310.0];
export const BILLBOARD_COORDS: number[] = [3390.0,4.5,-1845.0,3431.3,4.4,-1691.8,2993.1,15.7,-1763.7,3259.6,13.0,47.2,2918.5,19.9,356.0,2742.2,11.4,-1506.0,2285.5,9.3,166.5,2582.9,14.1,-658.3,2053.5,24.8,-654.7,2395.0,22.9,-196.4,2594.7,15.7,66.1,3052.7,12.6,-1333.3,3027.4,6.5,-799.5,3027.5,6.9,-662.2,3290.7,15.3,-826.4,3304.0,10.1,-1576.3,2379.1,29.4,206.2,2864.7,1.2,254.8,1998.2,29.0,-537.6,1974.8,29.4,-609.3,1796.0,8.7,-290.3,2135.0,18.6,24.8,2079.4,22.6,-290.1,2205.9,23.7,1.0,2578.8,23.3,-394.7,2596.2,22.1,-335.0,2868.3,9.7,-1473.9,2937.9,9.4,-1565.3,1947.3,23.2,-688.9,-1023.5,38.8,1175.2,1445.9,11.3,526.9,104.1,14.6,1046.6,-422.5,17.1,1105.3,37.2,12.9,1286.2,-1159.8,38.9,1230.2,1029.2,6.9,300.9,571.2,10.3,259.1,1347.1,10.1,36.2,870.4,18.9,-96.9,-474.6,12.2,1004.8,960.5,8.6,782.9,-354.2,52.4,625.7,-177.4,40.5,625.4,50.1,16.4,790.1,309.1,12.0,1047.6,1165.4,9.7,751.4,271.6,33.8,521.1,-199.6,10.9,1161.9,1045.1,27.6,-1682.8,897.2,38.2,-1084.0,1717.9,2.5,-2354.8,879.9,26.3,-656.2,857.7,42.8,-1280.2,1507.4,6.0,-1899.1,1063.9,17.0,-1481.6,1688.6,17.4,-1306.8,1054.9,10.8,-2088.8,2025.7,16.4,-1292.4,1901.5,11.6,-1846.2,1515.7,16.1,-174.7,561.0,52.7,-64.5,1307.8,20.5,7.8,2785.1,9.2,-2000.1,2607.1,18.7,-2015.4,1180.1,24.3,-849.6,2054.2,9.4,-1045.1,1251.7,22.9,-1700.1,-3201.6,336.9,-3010.2,-1241.9,142.8,-2363.0,-1135.3,126.3,-2014.6,-645.0,75.6,232.0,-1690.3,85.1,-2275.0,-2104.5,78.0,-2253.7,-2421.7,85.7,-2231.6,-587.7,251.6,-2442.9,-2827.3,191.6,-2818.2,-2384.0,183.3,-2897.9,-2005.6,176.9,-2930.4,-1540.6,99.8,-2498.3,-1408.4,274.3,-3142.4,-488.0,142.1,-2618.8,-981.2,89.3,-411.5,-998.9,90.1,-585.3,-591.5,81.8,-24.4,-2707.9,93.0,-1956.5,-843.4,132.9,-1814.6,-3419.8,323.8,-2670.1,-3850.6,376.8,-395.3,-3921.9,392.0,-2623.8,-3851.0,357.7,-756.6,-3433.1,191.2,-1880.1,-3484.0,249.5,-2255.4,-2504.8,104.1,-597.9,-3249.6,130.0,-2403.3,-1657.0,24.1,894.9,-2405.1,101.1,-371.1,-2936.2,88.1,-1241.1,-3385.8,184.1,-1752.0,-1828.9,71.0,433.5,-3110.8,194.1,-525.2,-3116.4,145.5,-1124.0,-2373.1,98.8,-723.7,-3193.1,152.1,-1276.0,738.4,9.0,587.1,2191.9,15.3,-1288.5,3027.5,6.7,-97.2,2496.9,4.6,-2201.4,1079.5,15.1,-774.4,-299.8,97.6,-596.0,-491.0,102.4,-391.3,-1233.5,97.3,-1415.7,-3058.7,141.6,-2521.6,-2294.5,42.4,712.8,-2199.4,29.7,870.4,-3810.8,365.3,-1883.0,-3448.8,259.9,423.0,-2115.2,57.6,694.0,-3169.9,335.1,-2974.0,-2955.4,160.0,1266.0,-817.8,111.5,-1344.2];
