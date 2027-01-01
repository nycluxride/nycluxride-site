import {
  CLASSES, VEHICLES, AIRPORT_PLACES, OWNER_PLACES, CARD_RATES, AIRFIELDS, DOG_SIZES, HOURS, PRICE_LIMITS, LONG_LIMITS, TRIP_LIMITS, ROUTE_LIMITS, EXTRA_LIMITS, MIN_HOURS_LIMITS, NORTH_LESS_LIMITS, HAMPTONS_LIMITS, FEE_LIMITS, SWITCH_LIMITS, LOW_LIMITS, NY_NJ_LIMITS, WAIT_LIMITS,
  LONG_EXAMPLE, LONG_PREVIEWS, TRIP_AIRPORT_PREVIEW, HAMPTONS_EXAMPLE, PAIR_EXAMPLE, BOROUGH_EXAMPLES, BOROUGH_FROM, HPN_EXAMPLE,
} from "./_rates.mjs";
import { FACTORY, withTables, deepFreeze } from "./_book.mjs";
import { readInput, placeTrip, priceTrip, priceLeg, hourlyPrice, fixPrice, validDate, distanceFare, automaticLowest, allInTotal, endState, minHoursOf, routeCap, northCap, rateKey, tollsAt, shownLines, RATE_KEYS } from "./_trip.mjs";
import { localById } from "./_places.mjs";
import { portalSettings, rpc } from "./_portal.mjs";
import { SNAPSHOT } from "./_prices-snapshot.mjs";

export const FRESH_MS = 30000;
export const RETRY_MS = 10000;
export const BOOK_MS = 5000;
export const CALL_MS = 800;
const LOG_MS = 60000;
export const TIMES_SQUARE = "1535 Broadway, New York, NY 10036";

export const CARS = ["suv", "premium", "first", "sedan"];
export const AIRPORTS = AIRPORT_PLACES;
export const SPRINTERS = Object.keys(VEHICLES).filter((key) => VEHICLES[key].cls === "sprinter");
export const CITY_KEYS = ["electric", ...SPRINTERS];
export const CARD_KEYS = Object.keys(CARD_RATES);
export const LADDER = ["sedan", "suv", "premium", "first"];
export const HPN_RATES = [...LADDER, "electric"];
export const LONG_KEYS = CITY_KEYS.filter((key) => RATE_KEYS.includes(key) && Object.hasOwn(FACTORY.DISTANCE_RATES, key));
export const TRIP_KEYS = LADDER.filter((cls) => Object.hasOwn(FACTORY.ALL_IN_RATES, cls));
const RATE_ORDER = [...LADDER, ...CITY_KEYS];
const inOrder = (keys) => RATE_ORDER.filter((key) => keys.includes(key));
export const EXTRA_NAMES = ["seat", "dog-small", "dog-large", "stop", "meet", "meet-sprinter"];
export const RULE_NAMES = ["north", "north-less", "hamptons", "hamptons-long", "fee"];
export const SECTIONS = Object.freeze([
  { id: "airport", title: "Airport", line: "One-way price to or from the airport, with tolls and fees." },
  { id: "hourly", title: "By the hour", line: "Price per hour. The {fee} service fee is added at booking." },
  { id: "long", title: "Long trips", line: "Electric Class and Sprinters, trips by distance. Set the fare for one trip. Every trip for that car goes up or down by the same percent." },
  { id: "trips", title: "Sedan and SUV trips", line: "Executive Sedan, Business SUV, Business Premium SUV, VIP First Class SUV and First Class, trips by distance. Tolls and fees are in the price. Set the price for one trip. Every trip for that car goes up or down by the same percent.", more: "This also moves airport rides priced by distance. Your own airport prices stay." },
  { id: "pairs", title: "Airport to airport", line: "No stops, either way. Tolls and fees are in the price." },
  { id: "routes", title: "Fixed routes", line: "A trip with no stops on these routes never costs more than this. If the trip costs less, customers pay less." },
  { id: "extras", title: "Extras", line: "Added at booking. Child seats, dogs and stops are priced each." },
  { id: "rules", title: "Rules", line: "" },
].map((item) => Object.freeze(item)));
const SECTION_OF = { air: "airport", nyc: "airport", boro: "airport", hpn: "airport", airlow: "airport", hour: "hourly", hours: "hourly", long: "long", low: "long", trip: "trips", pair: "pairs", route: "routes", extra: "extras", wait: "extras", rule: "rules" };
const UNIT_OF = { air: "money", nyc: "money", boro: "money", hpn: "switch", airlow: "money", hour: "money", pair: "money", route: "money", extra: "money", wait: "money", long: "fare", low: "fare", trip: "total", hours: "hours" };
const RULE_UNITS = { north: "switch", "north-less": "money", hamptons: "factor", "hamptons-long": "factor", fee: "fee", nynj: "money" };
export const BOROUGH_ZONES = Object.keys(BOROUGH_FROM);
export const WAIT_CLASSES = Object.keys(FACTORY.WAIT).filter((cls) => !CARD_KEYS.includes(cls));
const PAGE_KEYS = ["extra.seat", "extra.dog-small", "extra.dog-large", "extra.meet", "extra.meet-sprinter", "hours.car", "hours.sprinter"];

const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const nycDay = (at) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
export const pricingDay = (at = new Date()) => nycDay(at);

const tripCache = new Map();
function cached(id, make) {
  if (!tripCache.has(id)) tripCache.set(id, make());
  return tripCache.get(id);
}
const tripInput = (from, to, date, extra = {}) => readInput({ trip_type: "one", from_text: from, to_text: to, date, time: "10:00", passengers: "2", class: "sedan", tip: "0", action: "options", ...extra });
async function airportTrip(airport, date) {
  return cached(`${airport} ${date}`, () => placeTrip(tripInput(TIMES_SQUARE, localById(airport).label, date, { to_id: airport }), {}));
}
async function drivenTrip(example, date) {
  return cached(`${example.id} ${date}`, async () => {
    const from = example.from ? localById(example.from.toLowerCase()) : null;
    const to = localById(example.to.toLowerCase());
    const trip = await placeTrip(tripInput(from ? from.label : example.from || TIMES_SQUARE, to ? to.label : example.to, date, { ...(from && { from_id: from.id }), ...(to && { to_id: to.id }) }), {});
    return { ...trip, legs: trip.legs.map((item) => ({ ...item, reason: "", ride: { tenths: example.miles * 10, minutes: example.minutes, tolls: 0 } })) };
  });
}

export const EXAMPLE_TRIPS = Object.freeze([LONG_EXAMPLE, ...LONG_PREVIEWS, TRIP_AIRPORT_PREVIEW, PAIR_EXAMPLE, HAMPTONS_EXAMPLE]);
const vehicleOf = (key) => (has(VEHICLES, key) && VEHICLES[key].cls === "sprinter" ? ["sprinter", key] : [key, ""]);

export async function timesSquare(table, date) {
  if (!validDate(date)) throw new Error("bad-date");
  const trips = Object.fromEntries(await Promise.all(AIRPORTS.map(async (airport) => [airport, await airportTrip(airport, date)])));
  return withTables(table, () => {
    const cell = (cls, vehicle, airport) => priceTrip({ ...trips[airport], class: cls, vehicle }).total;
    const air = Object.fromEntries(CARS.map((cls) => [cls, Object.fromEntries(AIRPORTS.map((airport) => [airport, cell(cls, "", airport)]))]));
    const nyc = Object.fromEntries([...CITY_KEYS, ...CARD_KEYS].map((key) => [key, { ...Object.fromEntries(AIRPORTS.filter((airport) => has(table.AIRPORT_TOTALS[key], airport)).map((airport) => [airport, has(CLASSES, key) ? cell(key, "", airport) : cell("sprinter", key, airport)])), ...table.FIELD_TOTALS[key] }]));
    const hour = Object.fromEntries(Object.keys(VEHICLES).map((vehicle) => {
      const hours = minHoursOf(vehicle);
      const { fare, fee } = hourlyPrice(vehicle, hours);
      const own = table.VEHICLES[vehicle].hourly;
      const rate = has(table.TRUE_NORTH_HOURLY, vehicle) && fare !== own * hours ? table.TRUE_NORTH_HOURLY[vehicle] : own;
      return [vehicle, { rate, hours, fare, fee, total: fare + fee }];
    }));
    const low = Object.fromEntries(CITY_KEYS.map((key) => [key, automaticLowest(key)]));
    return { date, air, nyc, hour, low };
  });
}

export async function boroughFigures(table, date) {
  if (!validDate(date)) throw new Error("bad-date");
  const driven = Object.fromEntries(await Promise.all(BOROUGH_EXAMPLES.map(async (example) => [example.id, await drivenTrip(example, date)])));
  return withTables(table, () => Object.fromEntries(CARS.map((cls) => [cls, Object.fromEntries(AIRPORTS.map((airport) => [airport, Object.fromEntries(BOROUGH_EXAMPLES.filter((example) => example.airport === airport).map((example) => [example.zone, priceTrip({ ...driven[example.id], class: cls, vehicle: "" }).total]))]))])));
}

export async function hpnFigures(table, date) {
  if (!validDate(date)) throw new Error("bad-date");
  const trip = await drivenTrip(HPN_EXAMPLE, date);
  return withTables(table, () => Object.fromEntries(HPN_RATES.map((key) => [key, priceTrip({ ...trip, class: key, vehicle: "" }).total])));
}

export async function exampleFigures(table, date, ids = null) {
  if (!validDate(date)) throw new Error("bad-date");
  const shown = EXAMPLE_TRIPS.filter((example) => !ids || ids.includes(example.id));
  const driven = Object.fromEntries(await Promise.all(shown.map(async (example) => [example.id, await drivenTrip(example, date)])));
  return withTables(table, () => Object.fromEntries(shown.map((example) => [example.id, Object.fromEntries(RATE_KEYS.map((key) => {
    const [cls, vehicle] = vehicleOf(key);
    const priced = { ...driven[example.id], class: cls, vehicle };
    const price = priceTrip(priced);
    const item = priced.legs[0];
    const near = (cap) => cap !== null && price.total <= cap && price.total >= cap - 1;
    return [key, { fare: price.fare, total: price.total, held: near(routeCap(priced, item, key)) ? "route" : near(northCap(priced, item, key)) ? "north" : "" }];
  }))])));
}

const factoryAir = (cls, airport) => (has(FACTORY.OWNER_FLATS, cls) && has(FACTORY.OWNER_FLATS[cls], airport) ? FACTORY.OWNER_FLATS[cls][airport] : has(FACTORY.FLAT_KEEP, cls) && has(FACTORY.FLAT_KEEP[cls], airport) && FACTORY.FLAT_KEEP[cls][airport].includes("manhattan") ? FACTORY.AIRPORT_TOTALS[cls][airport] : null);
const FACTORY_FIGURES = await timesSquare(FACTORY, pricingDay());
const exampleStates = async (example) => {
  const trip = await drivenTrip(example, pricingDay());
  return [trip.ends.from, trip.ends.to].map(endState);
};
const LONG_STATES = await exampleStates(LONG_EXAMPLE);
const longFactory = (key) => distanceFare(key, LONG_EXAMPLE.miles * 10, LONG_EXAMPLE.minutes);
const tripFactory = (cls) => allInTotal(cls, LONG_EXAMPLE.miles * 10, LONG_STATES);
const RULE_FACTORY = { north: 1, "north-less": FACTORY.NORTH.less, hamptons: Math.round(FACTORY.HAMPTONS.allIn * 100000), "hamptons-long": Math.round(FACTORY.HAMPTONS.long * 100000), fee: Math.round(Number(FACTORY.FEE_PERCENT) * 100), nynj: FACTORY.NY_NJ };
const RULE_LIMITS = { north: SWITCH_LIMITS, "north-less": NORTH_LESS_LIMITS, hamptons: HAMPTONS_LIMITS, "hamptons-long": HAMPTONS_LIMITS, fee: FEE_LIMITS, nynj: NY_NJ_LIMITS };
const SPRINTER_HOURS = FACTORY.VEHICLES[SPRINTERS[0]].minHours;
const pairLimits = (key) => (has(VEHICLES, key) && VEHICLES[key].cls === "sprinter" ? PRICE_LIMITS.sprinter : PRICE_LIMITS.air);

function keyOf(key, group, extra, reference, absolute, nullable) {
  const [min, max] = absolute;
  const unit = group === "rule" ? RULE_UNITS[extra.rule] : UNIT_OF[group];
  return { key, group, section: SECTION_OF[group], unit, ...extra, nullable, reference, absolute, min, max };
}

const ADDED_AIRPORTS = ["hpn"];
const hourKey = (vehicle) => keyOf(`hour.${vehicle}`, "hour", { vehicle }, FACTORY.VEHICLES[vehicle].hourly, VEHICLES[vehicle].cls === "sprinter" ? PRICE_LIMITS.van : PRICE_LIMITS.car, vehicle === "first");
const cardVehicle = (vehicle) => CARD_KEYS.includes(VEHICLES[vehicle].cls);
const airportKeys = (airports) => [
  ...CARS.flatMap((cls) => airports.map((airport) => keyOf(`air.${cls}.${airport}`, "air", { cls, airport }, factoryAir(cls, airport) ?? FACTORY_FIGURES.air[cls][airport], PRICE_LIMITS.air, true))),
  ...CITY_KEYS.flatMap((key) => airports.filter((airport) => has(FACTORY.AIRPORT_TOTALS[key], airport)).map((airport) => keyOf(`nyc.${key}.${airport}`, "nyc", { rate: key, airport }, FACTORY.AIRPORT_TOTALS[key][airport], key === "electric" ? PRICE_LIMITS.electric : PRICE_LIMITS.sprinter, false))),
];

export const KEYS = Object.freeze([
  ...airportKeys(AIRPORTS.filter((airport) => !ADDED_AIRPORTS.includes(airport))),
  ...Object.keys(VEHICLES).filter((vehicle) => !cardVehicle(vehicle)).map(hourKey),
  ...LONG_KEYS.map((key) => keyOf(`long.${key}`, "long", { rate: key }, longFactory(key), LONG_LIMITS, false)),
  ...TRIP_KEYS.map((cls) => keyOf(`trip.${cls}`, "trip", { cls }, tripFactory(cls), TRIP_LIMITS, false)),
  ...Object.keys(FACTORY.AIRPORT_PAIRS).flatMap((pair) => inOrder(Object.keys(FACTORY.AIRPORT_PAIRS[pair])).map((key) => keyOf(`pair.${pair}.${key}`, "pair", { pair, rate: key }, FACTORY.AIRPORT_PAIRS[pair][key], pairLimits(key), false))),
  ...Object.keys(FACTORY.ROUTE_CAPS).flatMap((route) => inOrder(Object.keys(FACTORY.ROUTE_CAPS[route].totals)).map((key) => keyOf(`route.${route}.${key}`, "route", { route, rate: key }, FACTORY.ROUTE_CAPS[route].totals[key], ROUTE_LIMITS, false))),
  ...EXTRA_NAMES.map((extra) => keyOf(`extra.${extra}`, "extra", { extra }, FACTORY.EXTRAS[extra], EXTRA_LIMITS, false)),
  keyOf("hours.car", "hours", { kind: "car" }, HOURS.min, MIN_HOURS_LIMITS, false),
  keyOf("hours.sprinter", "hours", { kind: "sprinter" }, SPRINTER_HOURS, MIN_HOURS_LIMITS, false),
  ...RULE_NAMES.map((rule) => keyOf(`rule.${rule}`, "rule", { rule }, RULE_FACTORY[rule], RULE_LIMITS[rule], false)),
  ...airportKeys(ADDED_AIRPORTS),
  ...CARS.flatMap((cls) => AIRPORTS.flatMap((airport) => BOROUGH_ZONES.map((zone) => keyOf(`boro.${cls}.${airport}.${zone}`, "boro", { cls, airport, zone }, null, PRICE_LIMITS.air, true)))),
  ...CITY_KEYS.map((key) => keyOf(`low.${key}`, "low", { rate: key }, FACTORY.DISTANCE_RATES[key].minimum, key === "electric" ? LOW_LIMITS.electric : LOW_LIMITS.sprinter, true)),
  keyOf("rule.nynj", "rule", { rule: "nynj" }, RULE_FACTORY.nynj, RULE_LIMITS.nynj, false),
  ...WAIT_CLASSES.map((cls) => keyOf(`wait.${cls}`, "wait", { cls }, FACTORY.WAIT[cls], WAIT_LIMITS, false)),
  keyOf("hpn.outside", "hpn", {}, 0, SWITCH_LIMITS, false),
  ...LADDER.map((cls) => keyOf(`airlow.${cls}`, "airlow", { cls }, null, PRICE_LIMITS.air, true)),
  ...CARD_KEYS.flatMap((key) => [
    ...AIRPORTS.map((airport) => keyOf(`nyc.${key}.${airport}`, "nyc", { rate: key, airport }, FACTORY.AIRPORT_TOTALS[key][airport], PRICE_LIMITS.air, false)),
    ...Object.keys(VEHICLES).filter((vehicle) => VEHICLES[vehicle].cls === key).map(hourKey),
    keyOf(`wait.${key}`, "wait", { cls: key }, FACTORY.WAIT[key], WAIT_LIMITS, false),
  ]),
  ...CARD_KEYS.flatMap((key) => [
    ...Object.keys(AIRFIELDS).map((airport) => keyOf(`nyc.${key}.${airport}`, "nyc", { rate: key, airport }, FACTORY.FIELD_TOTALS[key][airport], PRICE_LIMITS.air, false)),
    keyOf(`trip.${key}`, "trip", { cls: key }, tripFactory(key), TRIP_LIMITS, false),
    ...Object.keys(FACTORY.AIRPORT_PAIRS).map((pair) => keyOf(`pair.${pair}.${key}`, "pair", { pair, rate: key }, FACTORY.AIRPORT_PAIRS[pair][key], pairLimits(key), false)),
    ...Object.keys(FACTORY.ROUTE_CAPS).map((route) => keyOf(`route.${route}.${key}`, "route", { route, rate: key }, FACTORY.ROUTE_CAPS[route].totals[key], ROUTE_LIMITS, false)),
  ]),
].map((spec) => Object.freeze({ ...spec, ...(PAGE_KEYS.includes(spec.key) && { pages: true }) })));
export const KEY_NAMES = KEYS.map((spec) => spec.key);
const SPECS = new Map(KEYS.map((spec) => [spec.key, spec]));
export const keySpec = (key) => SPECS.get(key) || null;
export const sectionKeys = (section) => KEYS.filter((spec) => spec.section === section).map((spec) => spec.key);

export function factoryBook() {
  const book = {};
  for (const spec of KEYS) {
    if (spec.group === "air") book[spec.key] = factoryAir(spec.cls, spec.airport);
    else if (spec.group === "hour") book[spec.key] = spec.vehicle === "first" ? null : FACTORY.VEHICLES[spec.vehicle].hourly;
    else if (spec.group === "boro" || spec.group === "low" || spec.group === "airlow") book[spec.key] = null;
    else book[spec.key] = spec.reference;
  }
  return book;
}

const SAVED_GROUPS = ["air", "nyc", "hour"];
const ADDED_VEHICLES = ["sprinter-limo-10"];
const cardSpec = (spec) => CARD_KEYS.includes(spec.group === "hour" ? VEHICLES[spec.vehicle].cls : spec.rate || spec.cls);
export const VIP_ADDED_KEYS = Object.freeze(KEYS.filter((spec) => cardSpec(spec) && (has(AIRFIELDS, spec.airport) || ["trip", "pair", "route"].includes(spec.group))).map((spec) => spec.key));
export const VIP_KEYS = Object.freeze(KEYS.filter((spec) => cardSpec(spec) && !VIP_ADDED_KEYS.includes(spec.key)).map((spec) => spec.key));
const LINEUP_KEYS = KEYS.filter((spec) => SAVED_GROUPS.includes(spec.group) && !ADDED_AIRPORTS.includes(spec.airport) && !cardSpec(spec)).map((spec) => spec.key);
export const ADDED_KEYS = Object.freeze(LINEUP_KEYS.filter((key) => ADDED_VEHICLES.includes(keySpec(key).vehicle || keySpec(key).rate)));
export const AIRPORT_KEYS = Object.freeze(KEYS.filter((spec) => SAVED_GROUPS.includes(spec.group) && ADDED_AIRPORTS.includes(spec.airport) && !cardSpec(spec)).map((spec) => spec.key));
export const SAVED_SHAPES = Object.freeze([Object.freeze(LINEUP_KEYS.filter((key) => !ADDED_KEYS.includes(key))), Object.freeze(LINEUP_KEYS)]);
export const BOROUGH_KEYS = Object.freeze(KEYS.filter((spec) => spec.group === "boro").map((spec) => spec.key));
export const LOWEST_KEYS = Object.freeze(KEYS.filter((spec) => spec.group === "low" || spec.key === "rule.nynj").map((spec) => spec.key));
export const WAIT_KEYS = Object.freeze(KEYS.filter((spec) => spec.group === "wait" && !cardSpec(spec)).map((spec) => spec.key));
export const FLOOR_KEYS = Object.freeze(KEYS.filter((spec) => spec.group === "hpn" || spec.group === "airlow").map((spec) => spec.key));
const LATER_GROUPS = ["boro.", "low.", "wait."];
const later = (key) => !SPECS.has(key) && (key === "rule.nynj" || LATER_GROUPS.some((group) => key.startsWith(group)));
export function fillBook(saved) {
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return saved;
  const book = Object.keys(saved).some(later) ? Object.fromEntries(Object.entries(saved).filter(([key]) => !later(key))) : saved;
  const missing = KEY_NAMES.filter((key) => !has(book, key));
  const partial = (keys) => keys.some((key) => has(book, key)) && keys.some((key) => !has(book, key));
  if (!missing.length || SAVED_SHAPES[0].some((key) => !has(book, key)) || partial(ADDED_KEYS) || partial(AIRPORT_KEYS) || [BOROUGH_KEYS, LOWEST_KEYS, WAIT_KEYS, FLOOR_KEYS, VIP_KEYS, VIP_ADDED_KEYS].some(partial)) return book;
  const filled = { ...book };
  for (const key of missing) filled[key] = FACTORY_BOOK[key];
  return filled;
}

export function tablesOf(book) {
  const out = structuredClone(FACTORY);
  const value = (key) => book[key];
  const fee = value("rule.fee");
  if (fee !== RULE_FACTORY.fee) out.FEE_PERCENT = String(fee / 100);
  withTables(out, () => {
    for (const spec of KEYS) {
      const value = book[spec.key];
      if (spec.group === "air") {
        const { cls, airport } = spec;
        const owned = (out.OWNER_FLATS[cls] ||= {});
        const keep = (out.FLAT_KEEP[cls] ||= {});
        if (value === null) {
          delete owned[airport];
          const left = (keep[airport] || []).filter((place) => !OWNER_PLACES[airport].includes(place));
          if (left.length) keep[airport] = left;
          else delete keep[airport];
        } else {
          owned[airport] = value;
          keep[airport] = [...new Set([...(keep[airport] || []), ...OWNER_PLACES[airport]])];
        }
        if (!Object.keys(owned).length) delete out.OWNER_FLATS[cls];
        if (!Object.keys(keep).length) delete out.FLAT_KEEP[cls];
      } else if (spec.group === "nyc" && has(AIRFIELDS, spec.airport)) out.FIELD_TOTALS[spec.rate][spec.airport] = value;
      else if (spec.group === "nyc") {
        out.AIRPORT_TOTALS[spec.rate][spec.airport] = value;
        out.AIRPORT_FARES[spec.rate][spec.airport] = fixPrice({ tolls: tollsAt(spec.rate, spec.airport) }, value).fare;
      } else if (spec.group === "hour") {
        out.VEHICLES[spec.vehicle].hourly = value === null ? FACTORY.VEHICLES[spec.vehicle].hourly : value;
        if (spec.vehicle === "first" && value !== null) out.TRUE_NORTH_HOURLY.first = FACTORY.VEHICLES.first.hourly;
      } else if (spec.group === "long" || spec.group === "trip") {
        const scale = spec.group === "long" ? out.DISTANCE_SCALE : out.ALL_IN_SCALE;
        if (value !== spec.reference) scale[spec.rate || spec.cls] = [value, spec.reference];
      } else if (spec.group === "pair") out.AIRPORT_PAIRS[spec.pair][spec.rate] = value;
      else if (spec.group === "route") out.ROUTE_CAPS[spec.route].totals[spec.rate] = value;
      else if (spec.group === "extra") out.EXTRAS[spec.extra] = value;
      else if (spec.group === "hours") {
        for (const vehicle of Object.keys(VEHICLES)) {
          if ((VEHICLES[vehicle].cls === "sprinter") === (spec.kind === "sprinter") && (spec.kind === "sprinter" || value !== spec.reference)) out.VEHICLES[vehicle].minHours = value;
        }
      } else if (spec.group === "boro") {
        if (value !== null) {
          const { cls, airport, zone } = spec;
          ((out.ZONE_FLATS[cls] ||= {})[airport] ||= {})[zone] = value;
          const keep = (out.FLAT_KEEP[cls] ||= {});
          keep[airport] = [...new Set([...(keep[airport] || []), zone])];
        }
      } else if (spec.group === "low") {
        if (value !== null) out.LOW_FARES[spec.rate] = value;
      } else if (spec.group === "wait") out.WAIT[spec.cls] = value;
      else if (spec.group === "hpn") out.HPN_OUT = value === 1;
      else if (spec.group === "airlow") {
        if (value !== null) out.AIR_LOW[spec.cls] = value;
      }
      else if (spec.rule === "nynj") out.NY_NJ = value;
      else if (spec.rule === "north") out.NORTH.on = value === 1;
      else if (spec.rule === "north-less") out.NORTH.less = value;
      else if ((spec.rule === "hamptons" || spec.rule === "hamptons-long") && value !== spec.reference) out.HAMPTONS[spec.rule === "hamptons" ? "allIn" : "long"] = value / 100000;
    }
    if (!out.NORTH.on || out.NORTH.less !== FACTORY.NORTH.less) out.NORTH.credit = out.NORTH.on ? out.NORTH.less : 0;
    if (fee !== RULE_FACTORY.fee) {
      for (const key of RATE_KEYS) for (const airport of AIRPORTS) if (!CITY_KEYS.includes(key)) out.AIRPORT_FARES[key][airport] = fixPrice({ tolls: tollsAt(key, airport) }, out.AIRPORT_TOTALS[key][airport]).fare;
    }
  });
  return deepFreeze(out);
}

export function tableProblems(table) {
  return withTables(table, () => {
    const problems = [];
    for (const [cls, row] of Object.entries(table.OWNER_FLATS)) for (const [airport, total] of Object.entries(row)) if (!(fixPrice(priceLeg(cls, airport), total).fare > 0)) problems.push({ key: `air.${cls}.${airport}`, code: "split" });
    for (const [cls, row] of Object.entries(table.ZONE_FLATS)) for (const [airport, zones] of Object.entries(row)) for (const [zone, total] of Object.entries(zones)) if (!(fixPrice(priceLeg(cls, airport), total).fare > 0)) problems.push({ key: `boro.${cls}.${airport}.${zone}`, code: "split" });
    for (const key of RATE_KEYS) {
      for (const airport of AIRPORTS.filter((airport) => has(table.AIRPORT_TOTALS[key], airport))) {
        const leg = priceLeg(key, airport);
        const name = CITY_KEYS.includes(key) || CARD_KEYS.includes(key) ? `nyc.${key}.${airport}` : "rule.fee";
        if (!(leg.fare > 0)) problems.push({ key: name, code: "split" });
        else if (leg.fee < 0 || leg.tolls < 0) problems.push({ key: name, code: "tolls" });
      }
    }
    for (const [key, totals] of Object.entries(table.FIELD_TOTALS)) for (const [airport, total] of Object.entries(totals)) if (!(fixPrice({ tolls: 0 }, total).fare > 0)) problems.push({ key: `nyc.${key}.${airport}`, code: "split" });
    for (const vehicle of Object.keys(VEHICLES)) if (!(hourlyPrice(vehicle, minHoursOf(vehicle)).fare > 0)) problems.push({ key: `hour.${vehicle}`, code: "hourly" });
    for (const [pair, totals] of Object.entries(table.AIRPORT_PAIRS)) for (const [key, total] of Object.entries(totals)) if (!(fixPrice({ tolls: 0 }, total).fare > 0)) problems.push({ key: `pair.${pair}.${key}`, code: "split" });
    for (const [route, rule] of Object.entries(table.ROUTE_CAPS)) for (const [key, total] of Object.entries(rule.totals)) if (!(fixPrice({ tolls: 0 }, total).fare > 0)) problems.push({ key: `route.${route}.${key}`, code: "split" });
    return [...new Map(problems.map((problem) => [`${problem.key} ${problem.code}`, problem])).values()];
  });
}

export function checkBook(book) {
  if (!book || typeof book !== "object" || Array.isArray(book)) return [{ key: "", code: "shape" }];
  const problems = Object.keys(book).filter((key) => !SPECS.has(key)).map((key) => ({ key, code: "unknown" }));
  for (const spec of KEYS) {
    if (!has(book, spec.key)) {
      problems.push({ key: spec.key, code: "missing" });
      continue;
    }
    const value = book[spec.key];
    if (value === null) {
      if (!spec.nullable) problems.push({ key: spec.key, code: "type" });
    } else if (!Number.isInteger(value)) problems.push({ key: spec.key, code: "type" });
    else if (value < spec.min || value > spec.max) problems.push({ key: spec.key, code: "bounds", min: spec.min, max: spec.max });
  }
  return problems.length ? problems : tableProblems(tablesOf(book));
}

export const diffBooks = (a, b) => KEY_NAMES.filter((key) => a[key] !== b[key]).map((key) => ({ key, old: a[key], new: b[key] }));

export const FACTORY_BOOK = Object.freeze(factoryBook());
export const FACTORY_EXAMPLES = await exampleFigures(FACTORY, pricingDay());
const FACTORY_STATE = Object.freeze({ version: 0, source: "defaults", book: FACTORY_BOOK, tables: FACTORY });

function readSnapshot(data) {
  try {
    const book = data && data.version === 0 && data.book === null ? FACTORY_BOOK : fillBook(data && data.book);
    if (!data || typeof data !== "object" || !Number.isInteger(data.version) || data.version < 0 || checkBook(book).length) return null;
    return Object.freeze({ version: data.version, source: "snapshot", book, tables: data.version === 0 ? FACTORY : tablesOf(book) });
  } catch {
    return null;
  }
}

export function snapshotVersion(data = SNAPSHOT) {
  const found = readSnapshot(data);
  return found ? found.version : -1;
}

export function priceLoader({ env = () => process.env, clock = () => Date.now(), snapshot = SNAPSHOT } = {}) {
  let cache = null;
  let pending = null;
  let failedAt = -Infinity;
  let fallback;
  const logged = new Map();
  const log = (line, ...rest) => {
    const now = clock();
    if (now - (logged.get(line) ?? -Infinity) < LOG_MS) return;
    logged.set(line, now);
    console.error(line, ...rest);
  };

  function stale() {
    if (cache) {
      log("prices-stale", cache.version);
      return { ...cache, source: "stale" };
    }
    if (fallback === undefined) fallback = readSnapshot(snapshot);
    if (fallback) {
      log("prices-fallback snapshot", fallback.version);
      return fallback;
    }
    log("prices-fallback defaults");
    return FACTORY_STATE;
  }

  async function refresh(settings) {
    const result = await rpc(settings, "price_book", {}, null, CALL_MS);
    const body = result.ok ? result.body : null;
    const version = body && body.version;
    const book = version === 0 && body.book === null ? FACTORY_BOOK : fillBook(body && body.book);
    if (!body || !Number.isInteger(version) || version < 0) {
      if (body) log("prices-invalid", version);
      failedAt = clock();
      return stale();
    }
    if (checkBook(book).length) {
      log("prices-invalid", version);
      failedAt = clock();
      return stale();
    }
    const kept = cache && cache.version === version ? cache : null;
    cache = Object.freeze(kept ? { ...kept, at: clock() } : { version, source: "database", book, tables: version === 0 ? FACTORY : tablesOf(book), at: clock() });
    return cache;
  }

  return {
    async load() {
      const vars = env();
      if (vars.PRICES_LIVE !== "on") return FACTORY_STATE;
      const settings = portalSettings(vars);
      if (settings.off || settings.bad) return FACTORY_STATE;
      if (cache && clock() - cache.at < FRESH_MS) return cache;
      if (clock() - failedAt < RETRY_MS) return stale();
      if (!pending) pending = refresh(settings).finally(() => (pending = null));
      return pending;
    },
    drop(age = 0) {
      if (cache && (age <= 0 || clock() - cache.at >= age)) cache = Object.freeze({ ...cache, at: -Infinity });
    },
  };
}

const loader = priceLoader();
export const loadState = () => loader.load();
export const loadBook = async () => (await loader.load()).tables;
export const dropBook = (age) => loader.drop(age);
export const pricesLive = (env = process.env) => env.PRICES_LIVE === "on";

export const AIRPORT_LABELS = { jfk: "JFK", lga: "LaGuardia", ewr: "Newark", teb: "Teterboro", hpn: "Westchester", mmu: "Morristown" };
const vehicleLabel = (vehicle) => VEHICLES[vehicle].name || (VEHICLES[vehicle].cls === "suv" ? VEHICLES[vehicle].model.replace(/ or similar$/, "") : CLASSES[VEHICLES[vehicle].cls].name);
export const rateName = (key) => (has(CLASSES, key) ? CLASSES[key].name : VEHICLES[key].name);
const ROUTE_NAMES = { hudson: "Hudson County, NJ", westfield: "Westfield, NJ", boston: "Boston" };
const FROM_NAMES = { jfk: "JFK", lga: "LaGuardia", ewr: "Newark", teb: "Teterboro", hpn: "Westchester", manhattan: "Manhattan", brooklyn: "Brooklyn", queens: "Queens", bronx: "The Bronx", "staten-island": "Staten Island" };
const BOROUGH_LIST = ["manhattan", "brooklyn", "queens", "bronx", "staten-island"];
const EXTRA_LABELS = { seat: "Child seat", "dog-small": "Small dog", "dog-large": "Large dog", stop: "Extra stop", meet: "Meet and greet, inside pickup with a name sign", "meet-sprinter": "Meet and greet in a Sprinter" };
export const HPN_LABEL = "Westchester prices outside NYC";
export const NO_LOW = "No lowest price";
const RULE_LABELS = { north: "Stay under True North", "north-less": "Dollars under True North", hamptons: "Hamptons trips, sedans and SUVs", "hamptons-long": "Hamptons trips, Electric Class and Sprinters", fee: "Service fee", nynj: "New York and New Jersey trips" };
export const BOROUGH_TOWNS = Object.fromEntries(BOROUGH_ZONES.map((zone) => [zone, BOROUGH_FROM[zone].split(",")[0]]));
const waitName = (cls) => (cls === "sprinter" ? "Sprinters" : CLASSES[cls].name);
const HOURS_LABELS = { car: "Cars", sprinter: "Sprinters" };
const EXAMPLE_NAMES = { "ardsley-hpn": "Ardsley to Westchester", philadelphia: "Times Square to Philadelphia", albany: "Times Square to Albany", boston: "Times Square to Boston", washington: "Times Square to Washington DC", "brooklyn-jfk": "Brooklyn to JFK", "ewr-jfk": "Newark to JFK", "east-hampton": "Times Square to East Hampton" };
const orList = (items) => (items.length > 1 ? `${items.slice(0, -1).join(", ")} or ${items.at(-1)}` : items.join(""));
export const routeName = (route) => ROUTE_NAMES[route] || `${FACTORY.ROUTE_CAPS[route].towns[0]}, ${FACTORY.ROUTE_CAPS[route].state}`;
export function routeNote(route) {
  const rule = FACTORY.ROUTE_CAPS[route];
  const city = BOROUGH_LIST.every((zone) => rule.from.includes(zone));
  const from = [...(city ? ["New York City"] : []), ...rule.from.filter((zone) => !(city && BOROUGH_LIST.includes(zone))).map((zone) => FROM_NAMES[zone])];
  return `${orList(from)} and ${orList(rule.towns)}`;
}
export const pairName = (pair) => pair.split("-").map((airport) => AIRPORT_LABELS[airport]).sort((a, b) => (a === "Newark" ? -1 : b === "Newark" ? 1 : a.localeCompare(b))).join(" and ");
export const exampleName = (id) => EXAMPLE_NAMES[id] || `Times Square to ${EXAMPLE_TRIPS.find((example) => example.id === id).to.split(",")[0]}`;
export const exampleCard = () => `Times Square to ${LONG_EXAMPLE.to.split(",")[0]}, about ${LONG_EXAMPLE.miles} miles`;

export function rowName(spec) {
  if (spec.group === "air" || spec.group === "trip") return CLASSES[spec.cls].name;
  if (spec.group === "boro") return FROM_NAMES[spec.zone];
  if (spec.group === "wait") return waitName(spec.cls);
  if (spec.group === "airlow") return CLASSES[spec.cls].name;
  if (spec.group === "hpn") return HPN_LABEL;
  if (["nyc", "long", "low", "pair", "route"].includes(spec.group)) return rateName(spec.rate);
  if (spec.group === "hour") return vehicleLabel(spec.vehicle);
  if (spec.group === "extra") return EXTRA_LABELS[spec.extra];
  if (spec.group === "hours") return HOURS_LABELS[spec.kind];
  return RULE_LABELS[spec.rule];
}

export function keyLabel(key) {
  const spec = keySpec(key);
  if (!spec) return key;
  if (spec.group === "air") return `${CLASSES[spec.cls].name}, ${AIRPORT_LABELS[spec.airport]} and ${OWNER_PLACES[spec.airport].length > 1 ? "New York City" : "Manhattan"}`;
  if (spec.group === "nyc") return `${rateName(spec.rate)}, ${AIRPORT_LABELS[spec.airport]} and New York City`;
  if (spec.group === "boro") return `${CLASSES[spec.cls].name}, ${AIRPORT_LABELS[spec.airport]} and ${FROM_NAMES[spec.zone]}`;
  if (spec.group === "low") return `${rowName(spec)}, lowest fare`;
  if (spec.group === "wait") return `${rowName(spec)}, extra waiting`;
  if (spec.group === "airlow") return `${rowName(spec)}, lowest airport price`;
  if (spec.group === "hour") return `${vehicleLabel(spec.vehicle)} by the hour`;
  if (spec.group === "long") return `${rowName(spec)}, long trips`;
  if (spec.group === "trip") return `${rowName(spec)}, trips by distance`;
  if (spec.group === "pair") return `${rowName(spec)}, ${pairName(spec.pair)}`;
  if (spec.group === "route") return `${rowName(spec)}, ${routeName(spec.route)}`;
  if (spec.group === "hours") return `Shortest booking, ${spec.kind === "car" ? "cars" : "Sprinters"}`;
  return rowName(spec);
}

const money = (value) => `$${(value / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const trimmed = (text) => text.replace(/\.00$/, "");
export const percentOf = (value) => String(Number(((value - 100000) / 1000).toFixed(3)));
export function valueText(value, key = null) {
  const spec = key ? keySpec(key) : null;
  if (value === null) return spec && spec.group === "airlow" ? NO_LOW : "Automatic";
  if (spec && spec.group === "wait") return `${money(value)} a minute`;
  if (!spec || ["money", "fare", "total"].includes(spec.unit)) return money(value);
  if (spec.unit === "hours") return `${value} hours`;
  if (spec.unit === "switch") return value === 1 ? "On" : "Off";
  if (spec.unit === "factor") return `${percentOf(value)}% more`;
  return `${value / 100}%`;
}
const shortText = (cents) => trimmed(valueText(cents));

export const hourRate = (figure) => Math.round(figure.fare / figure.hours);
export function autoText(key, figures) {
  const spec = keySpec(key);
  if (spec.group === "hour") return `Automatic, ${shortText(hourRate(figures.hour[spec.vehicle]))} an hour`;
  if (spec.group === "low") return `Automatic, ${shortText(figures.low[spec.rate])}`;
  if (spec.group === "airlow") return NO_LOW;
  if (spec.group === "boro") return figures.boro ? `Automatic, ${shortText(figures.boro[spec.cls][spec.airport][spec.zone])} from ${BOROUGH_TOWNS[spec.zone]}` : "Automatic";
  return `Automatic, ${shortText(spec.group === "air" ? figures.air[spec.cls][spec.airport] : figures.nyc[spec.rate][spec.airport])} from Times Square`;
}
export const shownValue = (key, value, figures) => (value === null ? autoText(key, figures) : valueText(value, key));
export async function autoFigures(book, date = pricingDay()) {
  const table = tablesOf(book);
  const [figures, boro] = await Promise.all([timesSquare(table, date), boroughFigures(table, date)]);
  return { ...figures, boro };
}
export function changeLine(change, before = null, after = before) {
  const text = (value, figures) => (value === null && figures ? autoText(change.key, figures).replace(/^Automatic, (.*)$/, "Automatic ($1)") : valueText(value, change.key));
  return `${keyLabel(change.key)}, ${text(change.old, before)} to ${text(change.new, after)}.`;
}
export function boundsText(spec) {
  if (spec.unit === "hours") return `Use ${spec.min} to ${spec.max} hours.`;
  if (spec.unit === "factor") return `Use ${percentOf(spec.min)} to ${percentOf(spec.max)} percent.`;
  if (spec.unit === "fee") return `Use ${spec.min / 100} to ${spec.max / 100} percent.`;
  if (spec.unit === "switch") return "Use On or Off.";
  return `Use a price between ${trimmed(valueText(spec.min))} and ${trimmed(valueText(spec.max))}.`;
}
export function lineKeys(price, basis) {
  const [first] = basis;
  const sprinter = Object.hasOwn(VEHICLES, first.rate) && VEHICLES[first.rate].cls === "sprinter";
  const keys = [
    { key: basis.every((item) => item.key === first.key) ? first.key : null },
    { key: "rule.fee", ...(basis.every((item) => item.fixed) && { note: basis.some((item) => item.basis === "distance") ? "Inside this price" : "Inside your fixed price" }) },
    ...(price.lines.some((item) => item.label.startsWith("Tolls")) ? [{ key: null, note: "From the toll tables" }] : []),
    ...(price.meet ? [{ key: sprinter ? "extra.meet-sprinter" : "extra.meet" }] : []),
    ...(price.stops ? [{ key: "extra.stop" }] : []),
    ...(price.seats ? [{ key: "extra.seat" }] : []),
    ...DOG_SIZES.filter((size) => price.dogCents[size]).map((size) => ({ key: `extra.dog-${size}` })),
  ];
  return shownLines(price.lines).slice(0, keys.length).map((line, i) => ({ label: line.label, cents: line.cents, key: keys[i].key, ...(keys[i].note && { note: keys[i].note }) }));
}

export const PAGES_TEXT = "Other website pages show this after the next website update.";
export const PAGES_SOON = "Other website pages show this within a few minutes.";
