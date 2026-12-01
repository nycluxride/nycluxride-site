export { PUB_718, ZIP_SOURCE, TAX_AREAS, NYC_TAX_AREA, COUNTY_AREAS, CITY_AREAS, CITY_ZIPS, ZIP_AREAS } from "./_salestax.mjs";
const SEDAN_LUGGAGE = [{ large: 2, medium: 0, small: 1 }, { large: 1, medium: 1, small: 1 }, { large: 0, medium: 2, small: 2 }, { large: 0, medium: 0, small: 4 }];
const SUV_LUGGAGE = [{ large: 3, medium: 0, small: 2 }, { large: 2, medium: 1, small: 2 }, { large: 2, medium: 2, small: 0 }, { large: 1, medium: 3, small: 1 }, { large: 0, medium: 4, small: 2 }, { large: 0, medium: 0, small: 6 }];
export const LUGGAGE_FITS = {
  suv: SUV_LUGGAGE,
  premium: SUV_LUGGAGE,
  first: SEDAN_LUGGAGE,
  sedan: SEDAN_LUGGAGE,
  electric: SEDAN_LUGGAGE,
  sprinter: [{ large: 10, medium: 0, small: 2 }],
};
const bagRoom = ([{ large, small }]) => `${large} large plus ${small} small bag${small === 1 ? "" : "s"}`;
export const CLASSES = {
  suv: { name: "Business SUV", seats: 6, bags: bagRoom(LUGGAGE_FITS.suv) },
  premium: { name: "Business Premium SUV", seats: 6, bags: bagRoom(LUGGAGE_FITS.premium) },
  first: { name: "First Class", seats: 3, bags: bagRoom(LUGGAGE_FITS.first) },
  sedan: { name: "Executive Sedan", seats: 3, bags: bagRoom(LUGGAGE_FITS.sedan) },
  electric: { name: "Electric Class", seats: 3, bags: bagRoom(LUGGAGE_FITS.electric) },
  sprinter: { name: "Luxury Sprinter", seats: 14, bags: bagRoom(LUGGAGE_FITS.sprinter) },
};
export const VEHICLES = {
  "suv-suburban": { cls: "suv", model: "Chevrolet Suburban or similar", hourly: 11607 },
  "suv-denali": { cls: "suv", model: "GMC Denali", hourly: 11607 },
  "suv-navigator": { cls: "suv", model: "Lincoln Navigator", hourly: 11607 },
  premium: { cls: "premium", model: "Cadillac Escalade ESV", hourly: 13393 },
  sedan: { cls: "sedan", model: "Mercedes-Benz E-Class or similar", hourly: 9821 },
  electric: { cls: "electric", model: "Cadillac Lyriq or similar", hourly: 12500 },
  first: { cls: "first", model: "", hourly: 16071 },
  "sprinter-executive": { cls: "sprinter", name: "Executive Sprinter", hourly: 17500, seats: 14, minHours: 4 },
  "sprinter-luxury-jet": { cls: "sprinter", name: "Luxury Jet Sprinter", hourly: 21500, seats: 8, minHours: 4 },
  "sprinter-presidential": { cls: "sprinter", name: "Presidential Sprinter", hourly: 24500, seats: 12, minHours: 4 },
  "sprinter-limo": { cls: "sprinter", name: "Limo Sprinter", hourly: 26500, seats: 14, minHours: 4 },
  "sprinter-white-limo": { cls: "sprinter", name: "White Luxury Limo Sprinter", hourly: 27500, seats: 10, minHours: 4 },
};
export const RETIRED_VEHICLES = { "sprinter-shuttle": { cls: "sprinter", name: "Shuttle Sprinter" }, "sprinter-jet": { cls: "sprinter", name: "Jet Sprinter" } };
export const CLASS_DEFAULT_VEHICLE = { suv: "suv-suburban", premium: "premium", first: "first", sedan: "sedan", electric: "electric", sprinter: "sprinter-executive" };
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
};
export const ADDRESS_PLACES = ["manhattan", "brooklyn", "queens", "bronx", "staten-island", "outside"];
export const AIRPORT_PLACES = ["jfk", "lga", "ewr", "teb"];
export const AIRPORT_STATES = { jfk: "NY", lga: "NY", ewr: "NJ", teb: "NJ" };
export const AIRPORT_FARES = {
  suv: { jfk: 15379, lga: 13771, ewr: 15402, teb: 16450 },
  premium: { jfk: 19218, lga: 16539, ewr: 19688, teb: 19396 },
  first: { jfk: 25557, lga: 21807, ewr: 25760, teb: 25021 },
  sedan: { jfk: 13682, lga: 11629, ewr: 14242, teb: 14218 },
  electric: { jfk: 21182, lga: 18057, ewr: 20313, teb: 21182 },
  "sprinter-executive": { jfk: 39039, lga: 39039, ewr: 41295, teb: 41271 },
  "sprinter-luxury-jet": { jfk: 50200, lga: 47968, ewr: 52009, teb: 51986 },
  "sprinter-presidential": { jfk: 56896, lga: 54664, ewr: 59152, teb: 59129 },
  "sprinter-limo": { jfk: 61361, lga: 59129, ewr: 63616, teb: 63593 },
  "sprinter-white-limo": { jfk: 65825, lga: 61998, ewr: 68080, teb: 68057 },
};
export const AIRPORT_TOTALS = {
  suv: { jfk: 18500, lga: 16700, ewr: 19500, teb: 19700 },
  premium: { jfk: 22800, lga: 19800, ewr: 24300, teb: 23000 },
  first: { jfk: 29900, lga: 25700, ewr: 31100, teb: 29300 },
  sedan: { jfk: 16600, lga: 14300, ewr: 18200, teb: 17200 },
  electric: { jfk: 25000, lga: 21500, ewr: 25000, teb: 25000 },
  "sprinter-executive": { jfk: 45000, lga: 45000, ewr: 48500, teb: 47500 },
  "sprinter-luxury-jet": { jfk: 57500, lga: 55000, ewr: 60500, teb: 59500 },
  "sprinter-presidential": { jfk: 65000, lga: 62500, ewr: 68500, teb: 67500 },
  "sprinter-limo": { jfk: 70000, lga: 67500, ewr: 73500, teb: 72500 },
  "sprinter-white-limo": { jfk: 75000, lga: 70714, ewr: 78500, teb: 77500 },
};
export const AIRPORT_PAIRS = {
  "ewr-jfk": { sedan: 22400, suv: 25000, premium: 29000, first: 38700, electric: 28600, "sprinter-executive": 44300, "sprinter-luxury-jet": 54000, "sprinter-presidential": 61300, "sprinter-limo": 66200, "sprinter-white-limo": 68600 },
};
export const ALL_IN_RATES = {
  sedan: { start: 12500, near: 250, far: 450 },
  suv: { start: 14500, near: 300, far: 475 },
  premium: { start: 17500, near: 325, far: 550 },
  first: { start: 22500, near: 450, far: 650 },
};
export const ALL_IN_MILES = { included: 2, tier: 40 };
export const ALL_IN_STATES = ["NY", "NJ", "CT"];
export const NY_NJ_CENTS = 2000;
export const ALL_IN_HAMPTONS_FACTOR = 1.15297;
export const FLAT_KEEP = { suv: { jfk: ["manhattan"], ewr: ["manhattan"] } };
export const TRUE_NORTH_LESS_CENTS = 1000;
export const HOURLY_CREDIT_CENTS = TRUE_NORTH_LESS_CENTS;
export const PEAK_START_DATE = "2026-12-10";
export const PEAK_END_DATE = null;
export const PEAK_LESS_CENTS = 500;
export const TRUE_NORTH_AIRPORTS = {
  suv: { jfk: 20400, lga: 17700, ewr: 21900, teb: 20700 },
  premium: { jfk: 23800, lga: 20800, ewr: 25300, teb: 24000 },
  first: { jfk: 30900, lga: 26700, ewr: 32100, teb: 30300 },
  sedan: { jfk: 17600, lga: 15300, ewr: 19200, teb: 18200 },
};
export const ELECTRIC_RANGE_MILES = 400;
export const FEE_PERCENT = "12";
export const SHORT_MILES = 50;
export const LONG_MILES = 75;
export const DISTANCE_RATES = {
  suv: { base: 8500, mile: 400, minute: 65, minimum: 8500 },
  premium: { base: 9500, mile: 475, minute: 80, minimum: 9500 },
  first: { base: 10500, mile: 525, minute: 90, minimum: 17000 },
  sedan: { base: 7500, mile: 300, minute: 50, minimum: 7500 },
  electric: { base: 10621, mile: 442, minute: 74, minimum: 10621 },
  "sprinter-executive": { base: 8000, mile: 900, minute: 145, minimum: 35000 },
  "sprinter-luxury-jet": { base: 9829, mile: 1106, minute: 178, minimum: 43000 },
  "sprinter-presidential": { base: 11200, mile: 1260, minute: 203, minimum: 49000 },
  "sprinter-limo": { base: 12114, mile: 1363, minute: 220, minimum: 53000 },
  "sprinter-white-limo": { base: 12571, mile: 1414, minute: 228, minimum: 55000 },
};
export const LONG_RATES = {
  suv: { base: 0, mile: 410, minute: 25 },
  premium: { base: 0, mile: 470, minute: 30 },
  first: { base: 0, mile: 585, minute: 35 },
  sedan: { base: 0, mile: 370, minute: 20 },
  electric: { base: 0, mile: 514, minute: 28 },
  "sprinter-executive": { base: 7300, mile: 820, minute: 132 },
  "sprinter-luxury-jet": { base: 8969, mile: 1007, minute: 162 },
  "sprinter-presidential": { base: 10220, mile: 1148, minute: 185 },
  "sprinter-limo": { base: 11054, mile: 1242, minute: 200 },
  "sprinter-white-limo": { base: 11471, mile: 1289, minute: 207 },
};
export const TIME_CAP_PER_MILE = 2.5;
export const TIME_CAP_BASE = 10;
export const ROUTE_CAPS = {
  hudson: { from: ["jfk", "lga", "queens", "brooklyn"], state: "NJ", stateName: "New Jersey", towns: ["Jersey City", "Hoboken", "Bayonne", "North Bergen", "Union City"], zips: ["07002", "07030", "07047", "07087", "07302", "07304", "07305", "07306", "07307", "07310", "07311"], miles: 74, totals: { suv: 21143, premium: 25143, first: 35429, sedan: 19428, electric: 28572 } },
  westfield: { from: ["lga"], state: "NJ", stateName: "New Jersey", towns: ["Westfield"], zips: ["07090"], miles: 60, totals: { suv: 24120, premium: 27450, first: 35991, sedan: 22950, electric: 31429 } },
  boston: { from: ["manhattan", "brooklyn", "queens", "bronx", "staten-island", "jfk", "lga"], state: "MA", stateName: "Massachusetts", towns: ["Boston"], zips: ["02128"], miles: 260, totals: { suv: 87037, premium: 100061, first: 124045, sedan: 78000, electric: 108403, "sprinter-executive": 198323, "sprinter-luxury-jet": 243532, "sprinter-presidential": 277695, "sprinter-limo": 300399, "sprinter-white-limo": 311644 } },
};
const TRUE_NORTH_FROM = ["manhattan"];
export const TRUE_NORTH_CAPS = {
  logan: { from: TRUE_NORTH_FROM, state: "MA", stateName: "Massachusetts", towns: [], zips: ["02128"], totals: { sedan: 101800, suv: 110073, premium: 127155, first: 154415 } },
  boston: { from: TRUE_NORTH_FROM, state: "MA", stateName: "Massachusetts", towns: ["Boston"], zips: [], totals: { sedan: 100300, suv: 108400, premium: 125175, first: 152075 } },
  washington: { from: TRUE_NORTH_FROM, state: "DC", stateName: "District of Columbia", towns: ["Washington"], zips: [], totals: { sedan: 107000, suv: 115488, premium: 133425, first: 161825 } },
  "philadelphia-30th": { from: TRUE_NORTH_FROM, state: "PA", stateName: "Pennsylvania", towns: [], zips: ["19104"], totals: { sedan: 48800, suv: 54118, premium: 62365, first: 77845 } },
  philadelphia: { from: TRUE_NORTH_FROM, state: "PA", stateName: "Pennsylvania", towns: ["Philadelphia"], zips: [], totals: { sedan: 48100, suv: 53300, premium: 61400, first: 76800 } },
  "philadelphia-newark": { from: ["ewr"], state: "PA", stateName: "Pennsylvania", towns: ["Philadelphia"], zips: [], totals: { sedan: 42300, suv: 47200, premium: 54400, first: 68400 } },
  "atlantic-city": { from: TRUE_NORTH_FROM, state: "NJ", stateName: "New Jersey", towns: ["Atlantic City"], zips: ["08401"], totals: { sedan: 64700, suv: 70653, premium: 81195, first: 99735 } },
  "king-of-prussia": { from: TRUE_NORTH_FROM, state: "PA", stateName: "Pennsylvania", towns: ["King of Prussia"], zips: ["19406"], totals: { sedan: 52900, suv: 58400, premium: 67400, first: 83800 } },
  bradley: { from: TRUE_NORTH_FROM, state: "CT", stateName: "Connecticut", towns: [], zips: ["06096"], totals: { sedan: 61700, suv: 67700, premium: 78100, first: 96500 } },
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
export const MAX_STOPS = 2;
export const percentCents = (cents, percent) => Math.round((cents * Math.round(Number(percent) * 10000)) / 1000000);
export const MEET_AND_GREET = 2500;
export const CHILD_SEAT_CENTS = 2000;
export const SMALL_DOG_CENTS = 2000;
export const LARGE_DOG_CENTS = 4500;
export const STOP_FEE_CENTS = 2000;
export const CHILD_SEATS = ["toddler", "infant", "booster"];
export const SEATS_BY_PASSENGERS = { 1: 3, 2: 3, 3: 3, 4: 2, 5: 1, 6: 0 };
export const CHILD_SEAT_LIMITS = { suv: { seats: 3, adults: 1, oneAdult: 2, byPassengers: SEATS_BY_PASSENGERS }, premium: { seats: 3, adults: 1, oneAdult: 2, byPassengers: SEATS_BY_PASSENGERS }, first: { seats: 1 }, sedan: { seats: 1 }, electric: { seats: 1 } };
export const DOG_SIZES = ["small", "large"];
export const MAX_DOGS = 3;
export const BAG_SIZES = ["large", "medium", "small"];
export const MAX_BAGS = 14;
export const BAG_INCHES = { large: [30, 20, 12], medium: [26, 18, 10], small: [22, 14, 9] };
export const HOURS = { min: 3, max: 12 };
export const PASSENGERS = { min: 1, max: 14 };
export const FREE_WAIT_MINUTES = { local: 15, domestic: 45, international: 60 };
export const WAIT_CENTS_PER_MINUTE = { sedan: 120, electric: 120, suv: 150, premium: 180, first: 280, sprinter: 400 };
export const CANCEL_TIERS = [{ hours: 24, percent: 0 }, { hours: 12, percent: 25 }, { hours: 2, percent: 50 }, { hours: 0, percent: 100 }];
export const SPRINTER_NOTICE_HOURS = 3;
export const NOTICE_MINUTES = { suv: 30, premium: 30, first: 90, sedan: 30, electric: 30, sprinter: SPRINTER_NOTICE_HOURS * 60 };
export const MIN_NOTICE_MINUTES = Math.min(...Object.values(NOTICE_MINUTES));
export const PAID_NOTICE_MINUTES = 60;
export const SPRINTER_BUSY_HOURS = 24;
export const FIRST_BUSY_HOURS = 2;
export const AUTO_LEAD_MINUTES = 5;
export const AUTO_GUARD_MINUTES = 2;
export const MAX_ADVANCE_DAYS = 365;
export const DESCRIPTOR_CODES = { jfk: "JFK", lga: "LGA", ewr: "EWR", teb: "TEB", hourly: "HOUR", distance: "RIDE" };
export const TOLL_CLASS = { suv: "1", premium: "1", first: "1", sedan: "1", electric: "1", sprinter: "1" };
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
