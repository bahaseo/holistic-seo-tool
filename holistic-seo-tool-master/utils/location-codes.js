// DataForSEO location_code mapping
// Keys are lowercase location names, values are numeric location codes
const LOCATION_CODES = {
  // Country
  'united states': 2840,

  // States
  'alabama': 21133,
  'alaska': 21132,
  'arizona': 21136,
  'arkansas': 21135,
  'california': 21137,
  'colorado': 21138,
  'connecticut': 21139,
  'delaware': 21141,
  'florida': 21142,
  'georgia': 21143,
  'hawaii': 21144,
  'idaho': 21146,
  'illinois': 21147,
  'indiana': 21148,
  'iowa': 21145,
  'kansas': 21150,
  'kentucky': 21151,
  'louisiana': 21152,
  'maine': 21155,
  'maryland': 21154,
  'massachusetts': 21153,
  'michigan': 21156,
  'minnesota': 21157,
  'mississippi': 21160,
  'missouri': 21158,
  'montana': 21159,
  'nebraska': 21162,
  'nevada': 21166,
  'new hampshire': 21163,
  'new jersey': 21164,
  'new mexico': 21165,
  'new york': 21167,
  'north carolina': 21161,
  'north dakota': 21168,
  'ohio': 21170,
  'oklahoma': 21171,
  'oregon': 21172,
  'pennsylvania': 21175,
  'rhode island': 21176,
  'south carolina': 21177,
  'south dakota': 21178,
  'tennessee': 21179,
  'texas': 21180,
  'utah': 21181,
  'vermont': 21183,
  'virginia': 21182,
  'washington': 21184,
  'west virginia': 21186,
  'wisconsin': 21185,
  'wyoming': 21187,

  // Major cities
  'new york city': 1023191,
  'los angeles': 1013962,
  'chicago': 1016367,
  'houston': 1026339,
  'phoenix': 1023461,
  'philadelphia': 1025197,
  'san antonio': 1025323,
  'san diego': 1025335,
  'dallas': 1026339,
  'san jose': 1025370,
  'austin': 1026135,
  'jacksonville': 1015150,
  'san francisco': 1025359,
  'seattle': 1027744,
  'denver': 1014395,
  'washington dc': 1014670,
  'nashville': 1025288,
  'miami': 1015116,
  'atlanta': 1015254,
  'boston': 1018127,
  'las vegas': 1017394,
  'portland': 1027500,
  'detroit': 1020846,
  'minneapolis': 1021111,
};

function getLocationCode(locationName) {
  if (!locationName) return 2840; // Default: United States

  const key = locationName.trim().toLowerCase();

  // Direct match
  if (LOCATION_CODES[key]) return LOCATION_CODES[key];

  // If the input is already a numeric code, use it directly
  if (/^\d+$/.test(locationName.trim())) return parseInt(locationName.trim(), 10);

  // Fallback: United States
  return 2840;
}

module.exports = { LOCATION_CODES, getLocationCode };
