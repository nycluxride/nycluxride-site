export { PUB_718, ZIP_SOURCE, TAX_AREAS, NYC_TAX_AREA, COUNTY_AREAS, CITY_AREAS, CITY_ZIPS, ZIP_AREAS } from "./_salestax.mjs";
const SEDAN_LUGGAGE = [{ large: 2, medium: 0, small: 1 }, { large: 1, medium: 1, small: 1 }, { large: 0, medium: 2, small: 2 }, { large: 0, medium: 0, small: 4 }];
const SUV_LUGGAGE = [{ large: 3, medium: 0, small: 2 }, { large: 2, medium: 1, small: 2 }, { large: 2, medium: 2, small: 0 }, { large: 1, medium: 3, small: 1 }, { large: 0, medium: 4, small: 2 }, { large: 0, medium: 0, small: 6 }];
export const LUGGAGE_FITS = {
  suv: SUV_LUGGAGE,
  premium: SUV_LUGGAGE,
  vip: SUV_LUGGAGE,
  first: SEDAN_LUGGAGE,
  sedan: SEDAN_LUGGAGE,
  electric: SEDAN_LUGGAGE,
  sprinter: [{ large: 10, medium: 0, small: 2 }],
};
const bagRoom = ([{ large, small }]) => `${large} large plus ${small} small bag${small === 1 ? "" : "s"}`;
export const CLASSES = {
  suv: { name: "Business SUV", seats: 6, bags: bagRoom(LUGGAGE_FITS.suv) },
  premium: { name: "Business Premium SUV", seats: 6, bags: bagRoom(LUGGAGE_FITS.premium) },
  vip: { name: "VIP First Class SUV", seats: 6, bags: bagRoom(LUGGAGE_FITS.vip) },
  first: { name: "First Class", seats: 3, bags: bagRoom(LUGGAGE_FITS.first) },
  sedan: { name: "Executive Sedan", seats: 3, bags: bagRoom(LUGGAGE_FITS.sedan) },
  electric: { name: "Electric Class", seats: 3, bags: bagRoom(LUGGAGE_FITS.electric) },
  sprinter: { name: "Luxury Sprinter", seats: 14, bags: bagRoom(LUGGAGE_FITS.sprinter) },
};
export const VEHICLES = {
  "suv-suburban": { cls: "suv", model: "Chevrolet Suburban or similar", hourly: 9500 },
  "suv-denali": { cls: "suv", model: "GMC Denali", hourly: 10000 },
  "suv-navigator": { cls: "suv", model: "Lincoln Navigator", hourly: 10000 },
  premium: { cls: "premium", model: "Cadillac Escalade ESV", hourly: 10500 },
  vip: { cls: "vip", model: "2026 or 2027 Cadillac Escalade ESV", hourly: 15000 },
  sedan: { cls: "sedan", model: "Mercedes-Benz E-Class or similar", hourly: 8500 },
  electric: { cls: "electric", model: "Cadillac Lyriq or similar", hourly: 12500 },
  first: { cls: "first", model: "", hourly: 16071 },
  "sprinter-luxury-jet": { cls: "sprinter", name: "Jet Sprinter", hourly: 21500, seats: 8, minHours: 4 },
  "sprinter-limo-10": { cls: "sprinter", name: "Limo Sprinter, 10 passengers", hourly: 21500, seats: 10, minHours: 4 },
  "sprinter-presidential": { cls: "sprinter", name: "Presidential Sprinter", hourly: 24500, seats: 14, minHours: 4 },
  "sprinter-executive": { cls: "sprinter", name: "Executive Luxury Sprinter", hourly: 17500, seats: 14, minHours: 4 },
  "sprinter-limo": { cls: "sprinter", name: "Limo Sprinter, 14 passengers", hourly: 26500, seats: 14, minHours: 4 },
  "sprinter-white-limo": { cls: "sprinter", name: "White Limo Sprinter", hourly: 27500, seats: 10, minHours: 4 },
};
const SPRINTER_BAGS = { "sprinter-luxury-jet": 3, "sprinter-limo-10": 4, "sprinter-limo": 4, "sprinter-white-limo": 4 };
for (const [key, van] of Object.entries(VEHICLES)) if (van.cls === "sprinter") LUGGAGE_FITS[key] = SPRINTER_BAGS[key] ? [{ large: SPRINTER_BAGS[key], medium: 0, small: 0 }] : [...LUGGAGE_FITS.sprinter, { large: 0, medium: 0, small: van.seats }];
export const RETIRED_VEHICLES = { "sprinter-shuttle": { cls: "sprinter", name: "Shuttle Sprinter" }, "sprinter-jet": { cls: "sprinter", name: "Jet Sprinter" } };
export const CLASS_DEFAULT_VEHICLE = { suv: "suv-suburban", premium: "premium", vip: "vip", first: "first", sedan: "sedan", electric: "electric", sprinter: "sprinter-executive" };
export const PLACES = {
  manhattan: "Manhattan",
  brooklyn: "Brooklyn",
  queens: "Queens",
  bronx: "The Bronx",
  "staten-island": "Staten Island",
  outside: "Outside New York City",
  jfk: "JFK",
  lga: "LaGuardia (LGA)",
  ewr: "Newark Liberty (EWR)",
  teb: "Teterboro (TEB)",
  hpn: "Westchester (HPN)",
};
export const ADDRESS_PLACES = ["manhattan", "brooklyn", "queens", "bronx", "staten-island", "outside"];
export const AIRPORT_PLACES = ["jfk", "lga", "ewr", "teb", "hpn"];
export const AIRPORT_STATES = { jfk: "NY", lga: "NY", ewr: "NJ", teb: "NJ", hpn: "NY" };
export const FLOOR_AIRPORTS = ["jfk", "lga", "ewr", "teb"];
export const OWNER_PLACES = { jfk: ["manhattan"], lga: ["manhattan"], ewr: ["manhattan"], teb: ["manhattan"], hpn: ["manhattan", "brooklyn", "queens", "bronx", "staten-island"] };
export const AIRPORT_FARES = {
  suv: { jfk: 15379, lga: 13771, ewr: 15402, teb: 16450, hpn: 20352 },
  premium: { jfk: 19218, lga: 16539, ewr: 19688, teb: 19396, hpn: 23743 },
  vip: { jfk: 31250, lga: 31250, ewr: 31250, teb: 31250, hpn: 35714 },
  first: { jfk: 25557, lga: 21807, ewr: 25760, teb: 25021, hpn: 31767 },
  sedan: { jfk: 13682, lga: 11629, ewr: 14242, teb: 14218, hpn: 17254 },
  electric: { jfk: 21182, lga: 18057, ewr: 20313, teb: 21182, hpn: 30111 },
  "sprinter-luxury-jet": { jfk: 50200, lga: 47968, ewr: 52009, teb: 51986 },
  "sprinter-limo-10": { jfk: 50200, lga: 47968, ewr: 52009, teb: 51986 },
  "sprinter-presidential": { jfk: 56896, lga: 54664, ewr: 59152, teb: 59129 },
  "sprinter-executive": { jfk: 39039, lga: 39039, ewr: 41295, teb: 41271 },
  "sprinter-limo": { jfk: 61361, lga: 59129, ewr: 63616, teb: 63593 },
  "sprinter-white-limo": { jfk: 65825, lga: 61998, ewr: 68080, teb: 68057 },
};
export const AIRPORT_TOTALS = {
  suv: { jfk: 18500, lga: 16700, ewr: 19500, teb: 19700, hpn: 24070 },
  premium: { jfk: 22800, lga: 19800, ewr: 24300, teb: 23000, hpn: 27868 },
  vip: { jfk: 35000, lga: 35000, ewr: 35000, teb: 35000, hpn: 40000 },
  first: { jfk: 29900, lga: 25700, ewr: 31100, teb: 29300, hpn: 36855 },
  sedan: { jfk: 16600, lga: 14300, ewr: 18200, teb: 17200, hpn: 20600 },
  electric: { jfk: 25000, lga: 21500, ewr: 25000, teb: 25000, hpn: 35000 },
  "sprinter-luxury-jet": { jfk: 57500, lga: 55000, ewr: 60500, teb: 59500 },
  "sprinter-limo-10": { jfk: 57500, lga: 55000, ewr: 60500, teb: 59500 },
  "sprinter-presidential": { jfk: 65000, lga: 62500, ewr: 68500, teb: 67500 },
  "sprinter-executive": { jfk: 45000, lga: 45000, ewr: 48500, teb: 47500 },
  "sprinter-limo": { jfk: 70000, lga: 67500, ewr: 73500, teb: 72500 },
  "sprinter-white-limo": { jfk: 75000, lga: 70714, ewr: 78500, teb: 77500 },
};
export const AIRPORT_PAIRS = {
  "ewr-jfk": { sedan: 22400, suv: 25000, premium: 29000, vip: 45700, first: 38700, electric: 28600, "sprinter-luxury-jet": 54000, "sprinter-limo-10": 54000, "sprinter-presidential": 61300, "sprinter-executive": 44300, "sprinter-limo": 66200, "sprinter-white-limo": 68600 },
};
export const ALL_IN_RATES = {
  sedan: { start: 12500, near: 250, far: 450 },
  suv: { start: 14500, near: 300, far: 475 },
  premium: { start: 17500, near: 325, far: 550 },
  first: { start: 22500, near: 450, far: 650 },
};
export const CARD_RATES = { vip: { start: 27600, near: 512, far: 867 } };
export const ALL_IN_MILES = { included: 2, tier: 40 };
export const ALL_IN_STATES = ["NY", "NJ", "CT"];
export const NY_NJ_CENTS = 2000;
export const ALL_IN_HAMPTONS_FACTOR = 1.15297;
export const FLAT_KEEP = { suv: { jfk: ["manhattan"], ewr: ["manhattan"], hpn: OWNER_PLACES.hpn }, premium: { ewr: ["manhattan"], hpn: OWNER_PLACES.hpn }, sedan: { jfk: ["manhattan"], ewr: ["manhattan"], hpn: OWNER_PLACES.hpn }, first: { jfk: ["manhattan"], hpn: OWNER_PLACES.hpn } };
export const OWNER_FLATS = { suv: { ewr: 19000, hpn: 29000 }, premium: { ewr: 22500, hpn: 32500 }, sedan: { jfk: 17000, ewr: 17500, hpn: 25000 }, first: { jfk: 31000, hpn: 42000 } };
export const TRUE_NORTH_LESS_CENTS = 1000;
export const HOURLY_CREDIT_CENTS = TRUE_NORTH_LESS_CENTS;
export const TRUE_NORTH_HOURLY = { "suv-suburban": 11607, "suv-denali": 11607, "suv-navigator": 11607, premium: 13393, sedan: 9821 };
export const PEAK_START_DATE = null;
export const PEAK_END_DATE = null;
export const PEAK_LESS_CENTS = 500;
export const TRUE_NORTH_AIRPORTS = {
  suv: { jfk: 20400, lga: 17700, ewr: 21900, teb: 20700, hpn: 25070 },
  premium: { jfk: 23800, lga: 20800, ewr: 25300, teb: 24000, hpn: 28868 },
  first: { jfk: 30900, lga: 26700, ewr: 32100, teb: 30300, hpn: 37855 },
  sedan: { jfk: 17600, lga: 15300, ewr: 19200, teb: 18200, hpn: 21600 },
};
export const ELECTRIC_RANGE_MILES = 400;
export const SERVICE_MILES = 120;
export const MIDTOWN = { lat: 40.7549, lng: -73.984 };
export const FEE_PERCENT = "12";
export const SHORT_MILES = 50;
export const LONG_MILES = 75;
export const DISTANCE_RATES = {
  suv: { base: 8500, mile: 400, minute: 65, minimum: 8500 },
  premium: { base: 9500, mile: 475, minute: 80, minimum: 9500 },
  first: { base: 10500, mile: 525, minute: 90, minimum: 17000 },
  sedan: { base: 7500, mile: 300, minute: 50, minimum: 7500 },
  electric: { base: 10621, mile: 442, minute: 74, minimum: 10621 },
  "sprinter-luxury-jet": { base: 9829, mile: 1106, minute: 178, minimum: 43000 },
  "sprinter-limo-10": { base: 9829, mile: 1106, minute: 178, minimum: 43000 },
  "sprinter-presidential": { base: 11200, mile: 1260, minute: 203, minimum: 49000 },
  "sprinter-executive": { base: 8000, mile: 900, minute: 145, minimum: 35000 },
  "sprinter-limo": { base: 12114, mile: 1363, minute: 220, minimum: 53000 },
  "sprinter-white-limo": { base: 12571, mile: 1414, minute: 228, minimum: 55000 },
};
export const LONG_RATES = {
  suv: { base: 0, mile: 410, minute: 25 },
  premium: { base: 0, mile: 470, minute: 30 },
  first: { base: 0, mile: 585, minute: 35 },
  sedan: { base: 0, mile: 370, minute: 20 },
  electric: { base: 0, mile: 514, minute: 28 },
  "sprinter-luxury-jet": { base: 8969, mile: 1007, minute: 162 },
  "sprinter-limo-10": { base: 8969, mile: 1007, minute: 162 },
  "sprinter-presidential": { base: 10220, mile: 1148, minute: 185 },
  "sprinter-executive": { base: 7300, mile: 820, minute: 132 },
  "sprinter-limo": { base: 11054, mile: 1242, minute: 200 },
  "sprinter-white-limo": { base: 11471, mile: 1289, minute: 207 },
};
export const TIME_CAP_PER_MILE = 2.5;
export const TIME_CAP_BASE = 10;
const HUDSON_TOWNS = ["Jersey City", "Hoboken", "Bayonne", "North Bergen", "Union City"];
const JERSEY_CITY_ZIPS = ["07302", "07304", "07305", "07306", "07307", "07310", "07311"];
const HUDSON_ZIPS = ["07002", "07030", "07047", "07087", ...JERSEY_CITY_ZIPS];
const zipRun = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => String(from + i).padStart(5, "0"));
const BOSTON_ZIPS = [...zipRun(2108, 2111), ...zipRun(2113, 2116), ...zipRun(2118, 2122), ...zipRun(2124, 2127), ...zipRun(2129, 2132), ...zipRun(2134, 2136), "02163", "02199", "02210", "02215"];
export const ROUTE_CAPS = {
  hudson: { from: ["jfk", "lga", "queens", "brooklyn"], state: "NJ", stateName: "New Jersey", towns: HUDSON_TOWNS, zips: HUDSON_ZIPS, miles: 74, totals: { suv: 21143, premium: 25143, vip: 39600, first: 35429, sedan: 19428, electric: 28572 } },
  westfield: { from: ["lga"], state: "NJ", stateName: "New Jersey", towns: ["Westfield"], zips: ["07090", "07091"], miles: 60, totals: { suv: 24120, premium: 27450, vip: 43300, first: 35991, sedan: 22950, electric: 31429 } },
  boston: { from: ["manhattan", "brooklyn", "queens", "bronx", "staten-island", "jfk", "lga"], state: "MA", stateName: "Massachusetts", towns: ["Boston"], zips: ["02128", ...BOSTON_ZIPS], miles: 260, totals: { suv: 87037, premium: 100061, vip: 157800, first: 124045, sedan: 78000, electric: 108403, "sprinter-luxury-jet": 243532, "sprinter-limo-10": 243532, "sprinter-presidential": 277695, "sprinter-executive": 198323, "sprinter-limo": 300399, "sprinter-white-limo": 311644 } },
};
export const FLAT_TOWNS = { vip: { state: "NJ", stateName: "New Jersey", towns: ["Hoboken", "Jersey City", "Bayonne"], zips: ["07002", "07030", ...JERSEY_CITY_ZIPS] } };
export const AIRFIELDS = { mmu: { state: "NJ", stateName: "New Jersey", towns: [], zips: ["07960"] } };
export const FIELD_TOTALS = { vip: { mmu: 40000 } };
export const TRUE_NORTH_AREAS = {
  manhattan: { zones: ["manhattan"] },
  ewr: { zones: ["ewr"] },
  jfk: { zones: ["jfk"] },
  lga: { zones: ["lga"] },
  teb: { zones: ["teb"] },
  hpn: { zones: ["hpn", "airport-other"], state: "NY", zips: ["10604"] },
  isp: { zones: ["airport-other"], state: "NY", zips: ["11779"] },
  phl: { zones: ["airport-other"], state: "PA", zips: ["19153"] },
  "atlantic-city": { state: "NJ", stateName: "New Jersey", towns: ["Atlantic City"], zips: ["08401"] },
  boston: { state: "MA", stateName: "Massachusetts", towns: ["Boston"], zips: BOSTON_ZIPS },
  bradley: { state: "CT", stateName: "Connecticut", towns: [], zips: ["06096"] },
  "king-of-prussia": { state: "PA", stateName: "Pennsylvania", towns: ["King of Prussia"], zips: ["19406"] },
  logan: { state: "MA", stateName: "Massachusetts", towns: [], zips: ["02128"] },
  philadelphia: { state: "PA", stateName: "Pennsylvania", towns: ["Philadelphia"], zips: [...zipRun(19102, 19104), "19106", "19107", "19111", "19112", ...zipRun(19114, 19116), ...zipRun(19118, 19152), "19154"] },
  "philadelphia-30th": { state: "PA", stateName: "Pennsylvania", towns: [], zips: ["19104"] },
  washington: { state: "DC", stateName: "District of Columbia", towns: ["Washington"], zips: [...zipRun(20001, 20012), ...zipRun(20015, 20020), "20024", "20032", "20036", "20037"] },
  "brooklyn-11201": { zones: ["brooklyn"], zips: ["11201"] },
  "brooklyn-11211": { zones: ["brooklyn"], zips: ["11211"] },
  "brooklyn-11217": { zones: ["brooklyn"], zips: ["11217"] },
  "brooklyn-11238": { zones: ["brooklyn"], zips: ["11238"] },
  "brooklyn-11249": { zones: ["brooklyn"], zips: ["11249"] },
  "manhattan-10001": { zones: ["manhattan"], zips: ["10001"] },
  "manhattan-10005": { zones: ["manhattan"], zips: ["10005"] },
  "manhattan-10007": { zones: ["manhattan"], zips: ["10007"] },
  "manhattan-10017": { zones: ["manhattan"], zips: ["10017"] },
  "manhattan-10019": { zones: ["manhattan"], zips: ["10019"] },
  "manhattan-10021": { zones: ["manhattan"], zips: ["10021"] },
  "manhattan-10023": { zones: ["manhattan"], zips: ["10023"] },
  "manhattan-10024": { zones: ["manhattan"], zips: ["10024"] },
  "manhattan-10028": { zones: ["manhattan"], zips: ["10028"] },
  "manhattan-10036": { zones: ["manhattan"], zips: ["10036"] },
  "manhattan-10065": { zones: ["manhattan"], zips: ["10065"] },
  "manhattan-10112": { zones: ["manhattan"], zips: ["10020", "10111", "10112"] },
  "manhattan-10128": { zones: ["manhattan"], zips: ["10128"] },
  "queens-11101": { zones: ["queens"], zips: ["11101"] },
  "queens-brooklyn": { zones: ["queens", "brooklyn"] },
  "staten-island-10305": { zones: ["staten-island"], zips: ["10305"] },
  "staten-island-10314": { zones: ["staten-island"], zips: ["10314"] },
  greenwich: { state: "CT", stateName: "Connecticut", towns: ["Greenwich", "Cos Cob", "Old Greenwich", "Riverside"], zips: ["06807", "06830", "06831", "06836", "06870", "06878"] },
  hoboken: { state: "NJ", stateName: "New Jersey", towns: ["Hoboken"], zips: ["07030"] },
  hudson: { state: "NJ", stateName: "New Jersey", towns: HUDSON_TOWNS, zips: HUDSON_ZIPS },
  "jersey-city": { state: "NJ", stateName: "New Jersey", towns: ["Jersey City"], zips: JERSEY_CITY_ZIPS },
  "jersey-city-07305": { state: "NJ", stateName: "New Jersey", towns: [], zips: ["07305"] },
  "jersey-city-07306": { state: "NJ", stateName: "New Jersey", towns: [], zips: ["07306"] },
  "jersey-city-07310": { state: "NJ", stateName: "New Jersey", towns: [], zips: ["07310"] },
  scarsdale: { state: "NY", stateName: "New York", towns: ["Scarsdale"], zips: ["10583"] },
  stamford: { state: "CT", stateName: "Connecticut", towns: ["Stamford"], zips: zipRun(6901, 6907) },
  westfield: { state: "NJ", stateName: "New Jersey", towns: ["Westfield"], zips: ["07090", "07091"] },
  westport: { state: "CT", stateName: "Connecticut", towns: ["Westport"], zips: ["06880", "06881"] },
  "white-plains": { state: "NY", stateName: "New York", towns: ["White Plains"], zips: ["10601", "10602", "10603", "10605", "10606", "10607"] },
};
export const TRUE_NORTH_CAPS = {
  logan: { from: "manhattan", to: "logan", miles: 269, totals: { sedan: 101800, suv: 110073, premium: 127155, first: 154415 } },
  boston: { from: "manhattan", to: "boston", miles: 265, totals: { sedan: 100300, suv: 108400, premium: 125175, first: 152075 } },
  washington: { from: "manhattan", to: "washington", miles: 284, totals: { sedan: 107000, suv: 115488, premium: 133425, first: 161825 } },
  "philadelphia-30th": { from: "manhattan", to: "philadelphia-30th", miles: 122, totals: { sedan: 48800, suv: 54118, premium: 62365, first: 77845 } },
  philadelphia: { from: "manhattan", to: "philadelphia", miles: 120, totals: { sedan: 48100, suv: 53300, premium: 61400, first: 76800 } },
  "philadelphia-newark": { from: "ewr", to: "philadelphia", miles: 104, totals: { sedan: 42300, suv: 47200, premium: 54400, first: 68400 } },
  "atlantic-city": { from: "manhattan", to: "atlantic-city", miles: 161, totals: { sedan: 64700, suv: 70653, premium: 81195, first: 99735 } },
  "king-of-prussia": { from: "manhattan", to: "king-of-prussia", miles: 133, totals: { sedan: 52900, suv: 58400, premium: 67400, first: 83800 } },
  bradley: { from: "manhattan", to: "bradley", miles: 158, totals: { sedan: 61700, suv: 67700, premium: 78100, first: 96500 } },
  "ewr-jfk": { from: "ewr", to: "jfk", miles: 49, totals: { sedan: 22854, suv: 26325, premium: 30060, first: 38736 } },
  "ewr-lga": { from: "ewr", to: "lga", miles: 47, totals: { sedan: 22900, suv: 26400, premium: 30200, first: 38800 } },
  "ewr-manhattan-10001": { from: "ewr", to: "manhattan-10001", miles: 32, totals: { sedan: 18797, suv: 21456, premium: 24786, first: 31435 } },
  "ewr-manhattan-10007": { from: "ewr", to: "manhattan-10007", miles: 31, totals: { sedan: 18400, suv: 21000, premium: 24300, first: 30700 } },
  "ewr-manhattan-10017": { from: "ewr", to: "manhattan-10017", miles: 33, totals: { sedan: 18900, suv: 21500, premium: 24900, first: 31500 } },
  "ewr-manhattan-10023": { from: "ewr", to: "manhattan-10023", miles: 33, totals: { sedan: 19317, suv: 22060, premium: 25440, first: 32340 } },
  "ewr-manhattan-10028": { from: "ewr", to: "manhattan-10028", miles: 34, totals: { sedan: 19750, suv: 22600, premium: 26025, first: 33150 } },
  "ewr-manhattan-10036": { from: "ewr", to: "manhattan-10036", miles: 32, totals: { sedan: 18807, suv: 21468, premium: 24799, first: 31452 } },
  "ewr-manhattan-10112": { from: "ewr", to: "manhattan-10112", miles: 31, totals: { sedan: 18984, suv: 21681, premium: 25030, first: 31772 } },
  "ewr-brooklyn-11201": { from: "ewr", to: "brooklyn-11201", miles: 32, totals: { sedan: 18900, suv: 21500, premium: 24800, first: 31500 } },
  "ewr-brooklyn-11211": { from: "ewr", to: "brooklyn-11211", miles: 34, totals: { sedan: 19700, suv: 22500, premium: 25900, first: 32900 } },
  "ewr-brooklyn-11217": { from: "ewr", to: "brooklyn-11217", miles: 33, totals: { sedan: 19100, suv: 21800, premium: 25100, first: 31900 } },
  "ewr-staten-island-10314": { from: "ewr", to: "staten-island-10314", miles: 28, totals: { sedan: 18155, suv: 20680, premium: 23945, first: 30270 } },
  "ewr-greenwich": { from: "ewr", to: "greenwich", miles: 66, totals: { sedan: 26700, suv: 30700, premium: 35300, first: 45900 } },
  "ewr-hoboken": { from: "ewr", to: "hoboken", miles: 28, totals: { sedan: 16200, suv: 18800, premium: 22100, first: 28400 } },
  "ewr-jersey-city-07305": { from: "ewr", to: "jersey-city-07305", miles: 26, totals: { sedan: 15532, suv: 17938, premium: 21141, first: 27157 } },
  "ewr-jersey-city-07306": { from: "ewr", to: "jersey-city-07306", miles: 26, totals: { sedan: 15592, suv: 18010, premium: 21300, first: 27265 } },
  "ewr-jersey-city-07310": { from: "ewr", to: "jersey-city-07310", miles: 27, totals: { sedan: 15893, suv: 18371, premium: 21610, first: 27806 } },
  "ewr-stamford": { from: "ewr", to: "stamford", miles: 71, totals: { sedan: 28900, suv: 33100, premium: 38000, first: 49100 } },
  "ewr-white-plains": { from: "ewr", to: "white-plains", miles: 60, totals: { sedan: 27000, suv: 30895, premium: 35160, first: 45330 } },
  "jfk-lga": { from: "jfk", to: "lga", miles: 27, totals: { sedan: 15840, suv: 18308, premium: 21542, first: 27711 } },
  "jfk-manhattan-10001": { from: "jfk", to: "manhattan-10001", miles: 33, totals: { sedan: 17400, suv: 20200, premium: 23600, first: 30500 } },
  "jfk-manhattan-10005": { from: "jfk", to: "manhattan-10005", miles: 38, totals: { sedan: 18700, suv: 21700, premium: 25200, first: 32700 } },
  "jfk-manhattan-10007": { from: "jfk", to: "manhattan-10007", miles: 35, totals: { sedan: 17951, suv: 20841, premium: 24286, first: 31512 } },
  "jfk-manhattan-10017": { from: "jfk", to: "manhattan-10017", miles: 33, totals: { sedan: 17252, suv: 20003, premium: 23378, first: 30254 } },
  "jfk-manhattan-10019": { from: "jfk", to: "manhattan-10019", miles: 33, totals: { sedan: 17471, suv: 20265, premium: 23662, first: 30648 } },
  "jfk-manhattan-10021": { from: "jfk", to: "manhattan-10021", miles: 34, totals: { sedan: 17689, suv: 20527, premium: 23945, first: 31039 } },
  "jfk-manhattan-10023": { from: "jfk", to: "manhattan-10023", miles: 35, totals: { sedan: 17643, suv: 20471, premium: 23886, first: 30957 } },
  "jfk-manhattan-10028": { from: "jfk", to: "manhattan-10028", miles: 36, totals: { sedan: 17917, suv: 20801, premium: 24243, first: 31451 } },
  "jfk-manhattan-10036": { from: "jfk", to: "manhattan-10036", miles: 34, totals: { sedan: 17578, suv: 20393, premium: 23800, first: 30900 } },
  "jfk-manhattan-10065": { from: "jfk", to: "manhattan-10065", miles: 33, totals: { sedan: 17379, suv: 20154, premium: 23542, first: 30481 } },
  "jfk-manhattan-10112": { from: "jfk", to: "manhattan-10112", miles: 33, totals: { sedan: 17441, suv: 20229, premium: 23623, first: 30593 } },
  "jfk-manhattan-10128": { from: "jfk", to: "manhattan-10128", miles: 34, totals: { sedan: 17523, suv: 20328, premium: 23730, first: 30741 } },
  "jfk-brooklyn-11201": { from: "jfk", to: "brooklyn-11201", miles: 36, totals: { sedan: 17600, suv: 20400, premium: 23800, first: 30900 } },
  "jfk-brooklyn-11211": { from: "jfk", to: "brooklyn-11211", miles: 32, totals: { sedan: 17000, suv: 19700, premium: 23000, first: 29700 } },
  "jfk-brooklyn-11238": { from: "jfk", to: "brooklyn-11238", miles: 27, totals: { sedan: 15964, suv: 18456, premium: 21702, first: 27934 } },
  "jfk-staten-island-10305": { from: "jfk", to: "staten-island-10305", miles: 41, totals: { sedan: 19437, suv: 22610, premium: 26203, first: 34165 } },
  "jfk-greenwich": { from: "jfk", to: "greenwich", miles: 51, totals: { sedan: 21600, suv: 25200, premium: 29000, first: 38100 } },
  "jfk-scarsdale": { from: "jfk", to: "scarsdale", miles: 44, totals: { sedan: 20300, suv: 23600, premium: 27300, first: 35600 } },
  "jfk-stamford": { from: "jfk", to: "stamford", miles: 59, totals: { sedan: 22900, suv: 26800, premium: 30700, first: 40400 } },
  "jfk-westport": { from: "jfk", to: "westport", miles: 65, totals: { sedan: 27600, suv: 31700, premium: 36400, first: 47200 } },
  "jfk-white-plains": { from: "jfk", to: "white-plains", miles: 49, totals: { sedan: 21500, suv: 24980, premium: 28770, first: 37720 } },
  "lga-manhattan-10001": { from: "lga", to: "manhattan-10001", miles: 26, totals: { sedan: 15526, suv: 17931, premium: 21134, first: 27147 } },
  "lga-manhattan-10007": { from: "lga", to: "manhattan-10007", miles: 31, totals: { sedan: 16166, suv: 18700, premium: 21966, first: 28299 } },
  "lga-manhattan-10017": { from: "lga", to: "manhattan-10017", miles: 25, totals: { sedan: 15392, suv: 17770, premium: 20959, first: 26905 } },
  "lga-manhattan-10019": { from: "lga", to: "manhattan-10019", miles: 27, totals: { sedan: 15839, suv: 18306, premium: 21540, first: 27709 } },
  "lga-manhattan-10023": { from: "lga", to: "manhattan-10023", miles: 27, totals: { sedan: 15851, suv: 18321, premium: 21556, first: 27732 } },
  "lga-manhattan-10024": { from: "lga", to: "manhattan-10024", miles: 25, totals: { sedan: 15499, suv: 17870, premium: 21068, first: 27055 } },
  "lga-manhattan-10028": { from: "lga", to: "manhattan-10028", miles: 24, totals: { sedan: 15262, suv: 17614, premium: 20791, first: 26671 } },
  "lga-manhattan-10036": { from: "lga", to: "manhattan-10036", miles: 26, totals: { sedan: 15300, suv: 17700, premium: 20800, first: 26700 } },
  "lga-manhattan-10065": { from: "lga", to: "manhattan-10065", miles: 24, totals: { sedan: 15212, suv: 17554, premium: 20725, first: 26581 } },
  "lga-manhattan-10112": { from: "lga", to: "manhattan-10112", miles: 26, totals: { sedan: 15545, suv: 17954, premium: 21158, first: 27180 } },
  "lga-manhattan-10128": { from: "lga", to: "manhattan-10128", miles: 24, totals: { sedan: 15171, suv: 17505, premium: 20672, first: 26507 } },
  "lga-brooklyn-11201": { from: "lga", to: "brooklyn-11201", miles: 26, totals: { sedan: 15700, suv: 18200, premium: 21400, first: 27500 } },
  "lga-brooklyn-11211": { from: "lga", to: "brooklyn-11211", miles: 26, totals: { sedan: 15700, suv: 18100, premium: 21400, first: 27400 } },
  "lga-brooklyn-11217": { from: "lga", to: "brooklyn-11217", miles: 26, totals: { sedan: 15600, suv: 18000, premium: 21200, first: 27200 } },
  "lga-brooklyn-11249": { from: "lga", to: "brooklyn-11249", miles: 23, totals: { sedan: 14855, suv: 17120, premium: 20255, first: 25930 } },
  "lga-greenwich": { from: "lga", to: "greenwich", miles: 42, totals: { sedan: 19700, suv: 22900, premium: 26600, first: 34600 } },
  "lga-queens-11101": { from: "lga", to: "queens-11101", miles: 21, totals: { sedan: 14314, suv: 16460, premium: 19540, first: 24940 } },
  "lga-scarsdale": { from: "lga", to: "scarsdale", miles: 36, totals: { sedan: 18100, suv: 21000, premium: 24400, first: 31700 } },
  "lga-stamford": { from: "lga", to: "stamford", miles: 47, totals: { sedan: 21000, suv: 24500, premium: 28200, first: 36900 } },
  "lga-white-plains": { from: "lga", to: "white-plains", miles: 42, totals: { sedan: 19600, suv: 22760, premium: 26365, first: 34390 } },
  "teb-manhattan-10007": { from: "teb", to: "manhattan-10007", miles: 31, totals: { sedan: 18900, suv: 21600, premium: 24900, first: 31600 } },
  "teb-manhattan-10017": { from: "teb", to: "manhattan-10017", miles: 29, totals: { sedan: 18400, suv: 20900, premium: 24200, first: 30600 } },
  "teb-manhattan-10028": { from: "teb", to: "manhattan-10028", miles: 31, totals: { sedan: 18900, suv: 21600, premium: 24900, first: 31500 } },
  "teb-manhattan-10036": { from: "teb", to: "manhattan-10036", miles: 28, totals: { sedan: 18200, suv: 20700, premium: 24000, first: 30300 } },
  "hpn-manhattan-10017": { from: "hpn", to: "manhattan-10017", miles: 49, totals: { sedan: 21500, suv: 25040, premium: 28835, first: 37810 } },
  "hpn-manhattan-10036": { from: "hpn", to: "manhattan-10036", miles: 50, totals: { sedan: 21600, suv: 25070, premium: 28868, first: 37855 } },
  "hpn-greenwich": { from: "hpn", to: "greenwich", miles: 23, totals: { sedan: 14900, suv: 17200, premium: 20300, first: 25900 } },
  "isp-manhattan-10036": { from: "isp", to: "manhattan-10036", miles: 68, totals: { sedan: 28700, suv: 32800, premium: 37700, first: 48700 } },
  "phl-king-of-prussia": { from: "phl", to: "king-of-prussia", miles: 42, totals: { sedan: 24600, suv: 27200, premium: 32100, first: 39600 } },
  "phl-philadelphia": { from: "phl", to: "philadelphia", miles: 28, totals: { sedan: 16800, suv: 19000, premium: 22500, first: 28300 } },
  "manhattan-10005-brooklyn-11201": { from: "manhattan-10005", to: "brooklyn-11201", miles: 19, totals: { sedan: 13900, suv: 16000, premium: 19000, first: 24200 } },
  "manhattan-10017-greenwich": { from: "manhattan-10017", to: "greenwich", miles: 46, totals: { sedan: 20700, suv: 24200, premium: 27900, first: 36500 } },
  "manhattan-10017-stamford": { from: "manhattan-10017", to: "stamford", miles: 51, totals: { sedan: 22000, suv: 25700, premium: 29600, first: 38700 } },
  "manhattan-10036-brooklyn-11201": { from: "manhattan-10036", to: "brooklyn-11201", miles: 23, totals: { sedan: 15000, suv: 17200, premium: 20400, first: 26000 } },
  "manhattan-10036-brooklyn-11211": { from: "manhattan-10036", to: "brooklyn-11211", miles: 22, totals: { sedan: 14700, suv: 17000, premium: 20100, first: 25700 } },
  "manhattan-10036-white-plains": { from: "manhattan-10036", to: "white-plains", miles: 42, totals: { sedan: 19600, suv: 22760, premium: 26365, first: 34390 } },
  "manhattan-10112-greenwich": { from: "manhattan-10112", to: "greenwich", miles: 47, totals: { sedan: 20900, suv: 24300, premium: 28000, first: 36700 } },
  "manhattan-10112-jersey-city": { from: "manhattan-10112", to: "jersey-city", miles: 22, totals: { sedan: 16700, suv: 18900, premium: 22100, first: 27600 } },
  "manhattan-10112-stamford": { from: "manhattan-10112", to: "stamford", miles: 51, totals: { sedan: 22100, suv: 25700, premium: 29600, first: 38900 } },
  "lga-westfield": { from: "lga", to: "westfield", miles: 50, totals: { sedan: 23550, suv: 27160, premium: 30965, first: 39990 } },
  "ewr-jersey-city": { from: "ewr", to: "jersey-city", miles: 27, totals: { sedan: 15900, suv: 18234, premium: 21462, first: 27601 } },
  "jfk-hudson": { from: "jfk", to: "hudson", miles: 47, totals: { sedan: 23100, suv: 26500, premium: 30300, first: 39100 } },
  "lga-hudson": { from: "lga", to: "hudson", miles: 31, totals: { sedan: 19000, suv: 21700, premium: 25100, first: 31800 } },
  "queens-brooklyn-hudson": { from: "queens-brooklyn", to: "hudson", miles: 47, totals: { sedan: 23100, suv: 26500, premium: 30300, first: 39100 } },
};
export const HAMPTONS_ZIPS = { 11968: "Southampton", 11976: "Water Mill", 11932: "Bridgehampton", 11962: "Sagaponack", 11975: "Wainscott", 11937: "East Hampton", 11930: "Amagansett", 11954: "Montauk", 11963: "Sag Harbor", 11978: "Westhampton Beach", 11959: "Quogue", 11946: "Hampton Bays" };
export const HAMPTONS_FACTOR = 1.25998;
export const CANADA_PROVINCES = ["ON", "QC"];
export const DRIVE_HOURS_FROM = 120;
export const CANADA_SWAP_CLASSES = ["first", "electric", "sprinter"];
export const DISTANCE_SKIP_ZIPS = ["11430", "11371", "07114", "07608"];
export const TIP_PERCENTS = [0, 10, 15, 20, 25];
export const TIP_DEFAULT = 0;
export const STRIPE_MAX_CENTS = 99999999;
export const TIP_CUSTOM = { min: 100, max: STRIPE_MAX_CENTS };
export const CODE_FLOOR_CENTS = 100;
export const CODE_AMOUNT = { min: 100, max: 50000 };
export const CODE_MINIMUM = { min: 0, max: 10000000 };
export const PRICE_LIMITS = { air: [9000, 100000], electric: [9000, 100000], sprinter: [25000, 300000], car: [5000, 50000], van: [10000, 80000] };
export const LONG_LIMITS = [20000, 1000000];
export const TRIP_LIMITS = [20000, 500000];
export const ROUTE_LIMITS = [9000, 1000000];
export const EXTRA_LIMITS = [500, 20000];
export const NORTH_LESS_LIMITS = [0, 5000];
export const HAMPTONS_LIMITS = [100000, 160000];
export const FEE_LIMITS = [500, 2000];
export const SWITCH_LIMITS = [0, 1];
export const LOW_LIMITS = { electric: [5000, 100000], sprinter: [10000, 300000] };
export const NY_NJ_LIMITS = [0, 5000];
export const WAIT_LIMITS = [50, 1000];
export const MAX_STOPS = 2;
export const percentCents = (cents, percent) => Math.round((cents * Math.round(Number(percent) * 10000)) / 1000000);
export const MEET_AND_GREET = 2500;
export const MEET_AND_GREET_SPRINTER = 8000;
export const meetCents = (cls) => (cls === "sprinter" ? MEET_AND_GREET_SPRINTER : MEET_AND_GREET);
export const CHILD_SEAT_CENTS = 2000;
export const SMALL_DOG_CENTS = 2000;
export const LARGE_DOG_CENTS = 4500;
export const STOP_FEE_CENTS = 2000;
export const CHILD_SEATS = ["toddler", "infant", "booster"];
export const SEATS_BY_PASSENGERS = { 1: 3, 2: 3, 3: 3, 4: 3, 5: 3, 6: 0 };
export const CHILD_SEAT_LIMITS = { suv: { seats: 3, adults: 1, oneAdult: 2, byPassengers: SEATS_BY_PASSENGERS }, premium: { seats: 3, adults: 1, oneAdult: 2, byPassengers: SEATS_BY_PASSENGERS }, vip: { seats: 3, adults: 1, oneAdult: 2, byPassengers: SEATS_BY_PASSENGERS }, first: { seats: 1, adults: 1 }, sedan: { seats: 1, adults: 1 }, electric: { seats: 1, adults: 1 }, sprinter: { seats: 14, adults: 1 } };
export const DOG_SIZES = ["small", "large"];
export const MAX_DOGS = 3;
export const BAG_SIZES = ["large", "medium", "small"];
export const MAX_BAGS = 14;
export const BAG_INCHES = { large: [30, 20, 12], medium: [26, 18, 10], small: [22, 14, 9] };
export const HOURS = { min: 3, max: 12 };
export const MIN_HOURS_LIMITS = [HOURS.min, 8];
export const LONG_EXAMPLE = { id: "philadelphia", to: "Philadelphia, PA 19103", miles: 95, minutes: 115 };
export const LONG_PREVIEWS = [
  { id: "albany", to: "Albany, NY 12207", miles: 150, minutes: 165 },
  { id: "boston", to: "Boston, MA 02116", miles: 215, minutes: 270 },
  { id: "washington", to: "Washington, DC 20001", miles: 225, minutes: 290 },
];
export const TRIP_AIRPORT_PREVIEW = { id: "brooklyn-jfk", from: "Brooklyn, NY 11201", to: "JFK", miles: 17, minutes: 35 };
export const HAMPTONS_EXAMPLE = { id: "east-hampton", to: "East Hampton, NY 11937", miles: 105, minutes: 150 };
export const PAIR_EXAMPLE = { id: "ewr-jfk", from: "EWR", to: "JFK", miles: 49, minutes: 60 };
export const BOROUGH_FROM = { brooklyn: TRIP_AIRPORT_PREVIEW.from, queens: "Long Island City, NY 11101", bronx: "Bronx, NY 10451", "staten-island": "Staten Island, NY 10301" };
const BOROUGH_DRIVES = {
  brooklyn: { lga: [12, 30], ewr: [17, 40], teb: [19, 45], hpn: [38, 60] },
  queens: { jfk: [14, 30], lga: [6, 15], ewr: [18, 40], teb: [15, 35], hpn: [30, 45] },
  bronx: { jfk: [17, 30], lga: [7, 17], ewr: [22, 40], teb: [11, 25], hpn: [25, 35] },
  "staten-island": { jfk: [25, 40], lga: [24, 45], ewr: [14, 25], teb: [27, 45], hpn: [45, 70] },
};
export const BOROUGH_EXAMPLES = Object.keys(BOROUGH_FROM).flatMap((zone) => AIRPORT_PLACES.map((airport) => (zone === "brooklyn" && airport === "jfk" ? { ...TRIP_AIRPORT_PREVIEW, zone, airport } : { id: `${zone}-${airport}`, zone, airport, from: BOROUGH_FROM[zone], to: airport.toUpperCase(), miles: BOROUGH_DRIVES[zone][airport][0], minutes: BOROUGH_DRIVES[zone][airport][1] })));
export const HPN_EXAMPLE = { id: "ardsley-hpn", from: "Ardsley, NY 10502", to: "hpn-atlantic", miles: 15.7, minutes: 25 };
export const PASSENGERS = { min: 1, max: 14 };
export const FREE_WAIT_MINUTES = { local: 15, domestic: 45, international: 60 };
export const WAIT_CENTS_PER_MINUTE = { sedan: 120, electric: 120, suv: 150, premium: 180, vip: 180, first: 280, sprinter: 400 };
export const CANCEL_TIERS = [{ hours: 24, percent: 0 }, { hours: 12, percent: 25 }, { hours: 2, percent: 50 }, { hours: 0, percent: 100 }];
export const SPRINTER_NOTICE_HOURS = 3;
export const SPRINTER_SWAP_SUVS = [{ seats: 10, suvs: 2 }, { seats: 14, suvs: 3 }];
export const NOTICE_MINUTES = { suv: 30, premium: 30, vip: 30, first: 90, sedan: 30, electric: 30, sprinter: SPRINTER_NOTICE_HOURS * 60 };
export const MIN_NOTICE_MINUTES = Math.min(...Object.values(NOTICE_MINUTES));
export const PAID_NOTICE_MINUTES = 60;
export const FIRST_BUSY_HOURS = 2;
export const AUTO_LEAD_MINUTES = 5;
export const AUTO_GUARD_MINUTES = 2;
export const MAX_ADVANCE_DAYS = 365;
export const DESCRIPTOR_CODES = { jfk: "JFK", lga: "LGA", ewr: "EWR", teb: "TEB", hpn: "HPN", hourly: "HOUR", distance: "RIDE" };
export const TOLL_CLASS = { suv: "1", premium: "1", vip: "1", first: "1", sedan: "1", electric: "1", sprinter: "1" };
export const PA_TOLLS = { 1: { offPeak: 1479, peak: 1679 }, 2: { offPeak: 4334, peak: 4534 }, "8A": { offPeak: 1680, peak: 2100 } };
export const PA_PEAK = { weekday: [[360, 600], [960, 1200]], weekend: [[660, 1260]] };
export const NJTP_TOLLS = {
  1: {
    13: { "13A": 141, 14: 229, "18E": 750, "18W": 750 },
    "13A": { 13: 141, 14: 141, "18E": 750, "18W": 750 },
    14: { 13: 229, "13A": 141, "18E": 571, "18W": 571 },
    "18E": { 13: 750, "13A": 750, 14: 571 },
    "18W": { 13: 750, "13A": 750, 14: 571 },
  },
};
export const TOLL_TABLE_UNTIL = "2028-01-01T00:00:00-05:00";
export const TLC_BASE_LICENSE = "";
export const CONTACT = { phone: "+1 (646) 775-0556", tel: "tel:+16467750556", whatsapp: "https://wa.me/16467750556", email: "info@nycluxride.com" };
export const SITE_ORIGIN = "https://www.nycluxride.com";
export const STRIPE_VERSION = "2026-09-30.endive";
export const CHECKOUT_ORIGINS = ["https://checkout.stripe.com"];
export const CONSENT_TERMS_LIVE = true;
