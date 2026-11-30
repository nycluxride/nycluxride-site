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
  "suv-suburban": { cls: "suv", model: "Chevrolet Suburban or similar", hourly: 9500 },
  "suv-denali": { cls: "suv", model: "GMC Denali", hourly: 10000 },
  "suv-navigator": { cls: "suv", model: "Lincoln Navigator", hourly: 10000 },
  premium: { cls: "premium", model: "Cadillac Escalade ESV", hourly: 10500 },
  sedan: { cls: "sedan", model: "Mercedes-Benz E-Class or similar", hourly: 8500 },
  electric: { cls: "electric", model: "Cadillac Lyriq or similar", hourly: 12500 },
  first: { cls: "first", model: "", hourly: 13700 },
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
  suv: { jfk: 14575, lga: 12611, ewr: 15402, teb: 15200 },
  premium: { jfk: 18504, lga: 15825, ewr: 18527, teb: 18504 },
  first: { jfk: 26004, lga: 21004, ewr: 23528, teb: 24129 },
  sedan: { jfk: 10825, lga: 8682, ewr: 11563, teb: 14039 },
  electric: { jfk: 20111, lga: 16807, ewr: 20313, teb: 20914 },
  "sprinter-executive": { jfk: 37075, lga: 37075, ewr: 41295, teb: 41271 },
  "sprinter-luxury-jet": { jfk: 50200, lga: 47968, ewr: 52009, teb: 51986 },
  "sprinter-presidential": { jfk: 56896, lga: 54664, ewr: 59152, teb: 59129 },
  "sprinter-limo": { jfk: 61361, lga: 59129, ewr: 63616, teb: 63593 },
  "sprinter-white-limo": { jfk: 65825, lga: 61998, ewr: 68080, teb: 68057 },
};
export const AIRPORT_TOTALS = {
  suv: { jfk: 17600, lga: 15400, ewr: 19500, teb: 18300 },
  premium: { jfk: 22000, lga: 19000, ewr: 23000, teb: 22000 },
  first: { jfk: 30400, lga: 24800, ewr: 28600, teb: 28300 },
  sedan: { jfk: 13400, lga: 11000, ewr: 15200, teb: 17000 },
  electric: { jfk: 23800, lga: 20100, ewr: 25000, teb: 24700 },
  "sprinter-executive": { jfk: 42800, lga: 42800, ewr: 48500, teb: 47500 },
  "sprinter-luxury-jet": { jfk: 57500, lga: 55000, ewr: 60500, teb: 59500 },
  "sprinter-presidential": { jfk: 65000, lga: 62500, ewr: 68500, teb: 67500 },
  "sprinter-limo": { jfk: 70000, lga: 67500, ewr: 73500, teb: 72500 },
  "sprinter-white-limo": { jfk: 75000, lga: 70714, ewr: 78500, teb: 77500 },
};
export const AIRPORT_PAIRS = {
  "ewr-jfk": { sedan: 19600, suv: 22800, premium: 30300, first: 34600, electric: 26100, "sprinter-executive": 51300 },
  "ewr-lga": { sedan: 18000, suv: 22600, premium: 30100, first: 32800, electric: 25900, "sprinter-executive": 43600 },
  "jfk-lga": { sedan: 8400, suv: 10500, premium: 22000, first: 27100, electric: 14200, "sprinter-executive": 39200 },
};
export const FEE_PERCENT = "12";
export const SHORT_MILES = 50;
export const LONG_MILES = 75;
export const DISTANCE_RATES = {
  suv: { base: 8500, mile: 400, minute: 65, minimum: 8500 },
  premium: { base: 9500, mile: 454, minute: 65, minimum: 9500 },
  first: { base: 10500, mile: 504, minute: 90, minimum: 17000 },
  sedan: { base: 7500, mile: 273, minute: 42, minimum: 7500 },
  electric: { base: 10621, mile: 442, minute: 74, minimum: 10621 },
  "sprinter-executive": { base: 8000, mile: 900, minute: 145, minimum: 35000 },
  "sprinter-luxury-jet": { base: 9829, mile: 1106, minute: 178, minimum: 43000 },
  "sprinter-presidential": { base: 11200, mile: 1260, minute: 203, minimum: 49000 },
  "sprinter-limo": { base: 12114, mile: 1363, minute: 220, minimum: 53000 },
  "sprinter-white-limo": { base: 12571, mile: 1414, minute: 228, minimum: 55000 },
};
export const AIRPORT_DISTANCE_RATES = {
  suv: { base: 8467, mile: 206, minute: 65 },
  premium: { base: 5518, mile: 440, minute: 57 },
  first: { base: 9881, mile: 418, minute: 90 },
  sedan: { base: 6253, mile: 182, minute: 48 },
  electric: { base: 10144, mile: 234, minute: 72 },
  "sprinter-executive": { base: 7943, mile: 874, minute: 120 },
  "sprinter-luxury-jet": { base: 9829, mile: 1106, minute: 178 },
  "sprinter-presidential": { base: 11200, mile: 1260, minute: 203 },
  "sprinter-limo": { base: 12114, mile: 1363, minute: 220 },
  "sprinter-white-limo": { base: 12571, mile: 1414, minute: 228 },
};
export const LONG_RATES = {
  suv: { base: 0, mile: 410, minute: 25 },
  premium: { base: 0, mile: 460, minute: 16 },
  first: { base: 6091, mile: 504, minute: 17 },
  sedan: { base: 3583, mile: 330, minute: 3 },
  electric: { base: 1173, mile: 483, minute: 28 },
  "sprinter-executive": { base: 0, mile: 816, minute: 0 },
  "sprinter-luxury-jet": { base: 8969, mile: 1007, minute: 162 },
  "sprinter-presidential": { base: 10220, mile: 1148, minute: 185 },
  "sprinter-limo": { base: 11054, mile: 1242, minute: 200 },
  "sprinter-white-limo": { base: 11471, mile: 1289, minute: 207 },
};
export const TIME_CAP_PER_MILE = 2.5;
export const TIME_CAP_BASE = 10;
export const ROUTE_CAPS = {
  hudson: { from: ["jfk", "lga", "queens", "brooklyn"], state: "NJ", stateName: "New Jersey", towns: ["Jersey City", "Hoboken", "North Bergen", "Union City"], zips: ["07030", "07047", "07087", "07302", "07304", "07305", "07306", "07307", "07310", "07311"], miles: 74, totals: { suv: 20430, premium: 25143, first: 29162, sedan: 12780, electric: 27608 } },
  westfield: { from: ["lga"], state: "NJ", stateName: "New Jersey", towns: ["Westfield"], zips: ["07090"], miles: 60, totals: { suv: 24120, premium: 27450, first: 35991, sedan: 22950, electric: 31429 } },
  boston: { from: ["manhattan", "brooklyn", "queens", "bronx", "staten-island", "jfk", "lga"], state: "MA", stateName: "Massachusetts", towns: ["Boston"], zips: ["02128"], miles: 260, totals: { suv: 87037, premium: 100061, first: 116536, sedan: 75964, electric: 108403, "sprinter-executive": 174652, "sprinter-luxury-jet": 243532, "sprinter-presidential": 277695, "sprinter-limo": 300399, "sprinter-white-limo": 311644 } },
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
export const MIN_NOTICE_MINUTES = 90;
export const PAID_NOTICE_MINUTES = 60;
export const SPRINTER_NOTICE_HOURS = 3;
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
