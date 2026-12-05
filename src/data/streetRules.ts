// Official 64 Burnout Paradise streets indexed by live streetId (HudMgr + 0x424E4)
export interface StreetCatalogEntry {
  id: number;
  name: string;
}

const OFFICIAL_STREETS: readonly string[] = [
  'Angus Wharf', 'Watt St', '4th St', '3rd St', '2nd St', 'Patterson Ave', 'Glancey Ave', 'Riverside Ave',
  '1st St', '5th St', 'Fry Ave', 'Paradise Ave', 'Gabriel Ave', 'Sheperd Ave', 'Warren Ave', 'Young Ave',
  'King Ave', 'Franke Ave', 'Hamilton Ave', 'Read Lane', 'Baer Pass', 'North Rouse Dr', 'Nelson Way', 'Uphill Dr',
  'Chubb Lane', 'Pine Rd', 'North Mountain Dr', 'Rack Way', 'Schembri Pass', 'South Mountain Dr', 'Hans Way', 'Lucas Way',
  'South Rouse Dr', 'Newton Dr', 'Hall Ave', '7th Street South', '9th St', 'Nakamura Ave', 'Sullivan Ave', 'Hawley Ave',
  'West Crawford Dr', 'Moore Ave', 'Hudson Ave', 'Lambert Memorial Pkwy', 'Parr Ave', 'Manners Ave North', 'Webster Ave', 'South Bay Expy',
  'I-88 Section 3', 'I-88 Section 2', 'Harber St', 'Manners Ave South', 'I-88 Section 1', 'East Crawford Dr', 'I-88 Section 4', 'Andersen St',
  'Evans Blvd', 'Root Ave', 'Cannon Pass', 'Lawrence Rd', 'Casey Pass', 'Geldard Dr', 'West Lake Dr', 'East Lake Dr',
];

export function lookupStreetById(streetId?: number | null): StreetCatalogEntry | null {
  if (streetId === undefined || streetId === null || streetId < 0 || streetId >= OFFICIAL_STREETS.length) {
    return null;
  }
  const name = OFFICIAL_STREETS[streetId];
  return name ? { id: streetId, name } : null;
}
