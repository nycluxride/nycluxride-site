import { CLASSES, VEHICLES, AIRPORT_PLACES, HOURS, PRICE_LIMITS } from "./_rates.mjs";
import { FACTORY, withTables, deepFreeze } from "./_book.mjs";
import { readInput, placeTrip, priceTrip, priceLeg, hourlyPrice, fixPrice, validDate } from "./_trip.mjs";
import { localById } from "./_places.mjs";
import { portalSettings, rpc } from "./_portal.mjs";
import { SNAPSHOT } from "./_prices-snapshot.mjs";

export const FRESH_MS = 30000;
export const RETRY_MS = 10000;
export const CALL_MS = 800;
const LOG_MS = 60000;
export const TIMES_SQUARE = "1535 Broadway, New York, NY 10036";

export const CARS = ["suv", "premium", "first", "sedan"];
export const AIRPORTS = AIRPORT_PLACES;
export const SPRINTERS = Object.keys(VEHICLES).filter((key) => VEHICLES[key].cls === "sprinter");
export const CITY_KEYS = ["electric", ...SPRINTERS];

const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const nycDay = (at) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
export const pricingDay = (at = new Date()) => nycDay(at);

const tripCache = new Map();
async function airportTrip(airport, date) {
  const id = `${airport} ${date}`;
  if (!tripCache.has(id)) {
    const input = readInput({ trip_type: "one", from_text: TIMES_SQUARE, to_text: localById(airport).label, to_id: airport, date, time: "10:00", passengers: "2", class: "sedan", tip: "0", action: "options" });
    tripCache.set(id, placeTrip(input, {}));
  }
  return tripCache.get(id);
}

export async function timesSquare(table, date) {
  if (!validDate(date)) throw new Error("bad-date");
  const trips = Object.fromEntries(await Promise.all(AIRPORTS.map(async (airport) => [airport, await airportTrip(airport, date)])));
  return withTables(table, () => {
    const cell = (cls, vehicle, airport) => priceTrip({ ...trips[airport], class: cls, vehicle }).total;
    const air = Object.fromEntries(CARS.map((cls) => [cls, Object.fromEntries(AIRPORTS.map((airport) => [airport, cell(cls, "", airport)]))]));
    const nyc = Object.fromEntries(CITY_KEYS.map((key) => [key, Object.fromEntries(AIRPORTS.map((airport) => [airport, key === "electric" ? cell("electric", "", airport) : cell("sprinter", key, airport)]))]));
    const hour = Object.fromEntries(Object.keys(VEHICLES).map((vehicle) => {
      const hours = VEHICLES[vehicle].minHours || HOURS.min;
      const { fare, fee } = hourlyPrice(vehicle, hours);
      const own = table.VEHICLES[vehicle].hourly;
      const rate = has(table.TRUE_NORTH_HOURLY, vehicle) && fare !== own * hours ? table.TRUE_NORTH_HOURLY[vehicle] : own;
      return [vehicle, { rate, hours, fare, fee, total: fare + fee }];
    }));
    return { date, air, nyc, hour };
  });
}

const factoryAir = (cls, airport) => (has(FACTORY.OWNER_FLATS, cls) && has(FACTORY.OWNER_FLATS[cls], airport) ? FACTORY.OWNER_FLATS[cls][airport] : has(FACTORY.FLAT_KEEP, cls) && has(FACTORY.FLAT_KEEP[cls], airport) && FACTORY.FLAT_KEEP[cls][airport].includes("manhattan") ? FACTORY.AIRPORT_TOTALS[cls][airport] : null);
const FACTORY_FIGURES = await timesSquare(FACTORY, pricingDay());

function keyOf(key, group, extra, reference, absolute, nullable) {
  const [floor, ceiling] = absolute;
  return { key, group, ...extra, nullable, reference, absolute, min: Math.max(floor, Math.ceil(reference / 2)), max: Math.min(ceiling, reference * 2) };
}

export const KEYS = Object.freeze([
  ...CARS.flatMap((cls) => AIRPORTS.map((airport) => keyOf(`air.${cls}.${airport}`, "air", { cls, airport }, factoryAir(cls, airport) ?? FACTORY_FIGURES.air[cls][airport], PRICE_LIMITS.air, true))),
  ...CITY_KEYS.flatMap((key) => AIRPORTS.map((airport) => keyOf(`nyc.${key}.${airport}`, "nyc", { rate: key, airport }, FACTORY.AIRPORT_TOTALS[key][airport], key === "electric" ? PRICE_LIMITS.electric : PRICE_LIMITS.sprinter, false))),
  ...Object.keys(VEHICLES).map((vehicle) => keyOf(`hour.${vehicle}`, "hour", { vehicle }, FACTORY.VEHICLES[vehicle].hourly, VEHICLES[vehicle].cls === "sprinter" ? PRICE_LIMITS.van : PRICE_LIMITS.car, vehicle === "first")),
].map((spec) => Object.freeze(spec)));
export const KEY_NAMES = KEYS.map((spec) => spec.key);
const SPECS = new Map(KEYS.map((spec) => [spec.key, spec]));
export const keySpec = (key) => SPECS.get(key) || null;

export function factoryBook() {
  const book = {};
  for (const spec of KEYS) {
    if (spec.group === "air") book[spec.key] = factoryAir(spec.cls, spec.airport);
    else if (spec.group === "nyc") book[spec.key] = FACTORY.AIRPORT_TOTALS[spec.rate][spec.airport];
    else book[spec.key] = spec.vehicle === "first" ? null : FACTORY.VEHICLES[spec.vehicle].hourly;
  }
  return book;
}

const factoryTolls = (key, airport) => withTables(FACTORY, () => priceLeg(key, airport).tolls);

export function tablesOf(book) {
  const out = structuredClone(FACTORY);
  for (const spec of KEYS) {
    const value = book[spec.key];
    if (spec.group === "air") {
      const { cls, airport } = spec;
      const owned = (out.OWNER_FLATS[cls] ||= {});
      const keep = (out.FLAT_KEEP[cls] ||= {});
      if (value === null) {
        delete owned[airport];
        const left = (keep[airport] || []).filter((place) => place !== "manhattan");
        if (left.length) keep[airport] = left;
        else delete keep[airport];
      } else {
        owned[airport] = value;
        keep[airport] = [...new Set([...(keep[airport] || []), "manhattan"])];
      }
      if (!Object.keys(owned).length) delete out.OWNER_FLATS[cls];
      if (!Object.keys(keep).length) delete out.FLAT_KEEP[cls];
    } else if (spec.group === "nyc") {
      out.AIRPORT_TOTALS[spec.rate][spec.airport] = value;
      out.AIRPORT_FARES[spec.rate][spec.airport] = fixPrice({ tolls: factoryTolls(spec.rate, spec.airport) }, value).fare;
    } else {
      out.VEHICLES[spec.vehicle].hourly = value === null ? FACTORY.VEHICLES[spec.vehicle].hourly : value;
      if (spec.vehicle === "first" && value !== null) out.TRUE_NORTH_HOURLY.first = FACTORY.VEHICLES.first.hourly;
    }
  }
  return deepFreeze(out);
}

export function tableProblems(table) {
  return withTables(table, () => {
    const problems = [];
    for (const [cls, row] of Object.entries(table.OWNER_FLATS)) for (const [airport, total] of Object.entries(row)) if (!(fixPrice(priceLeg(cls, airport), total).fare > 0)) problems.push({ key: `air.${cls}.${airport}`, code: "split" });
    for (const key of CITY_KEYS) {
      for (const airport of AIRPORTS) {
        const leg = priceLeg(key, airport);
        if (!(leg.fare > 0)) problems.push({ key: `nyc.${key}.${airport}`, code: "split" });
        else if (leg.fee < 0 || leg.tolls < 0) problems.push({ key: `nyc.${key}.${airport}`, code: "tolls" });
      }
    }
    for (const vehicle of Object.keys(VEHICLES)) if (!(hourlyPrice(vehicle, VEHICLES[vehicle].minHours || HOURS.min).fare > 0)) problems.push({ key: `hour.${vehicle}`, code: "hourly" });
    return problems;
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
const ADDED_VEHICLES = ["sprinter-limo-10"];
export const ADDED_KEYS = Object.freeze(KEYS.filter((spec) => ADDED_VEHICLES.includes(spec.vehicle || spec.rate)).map((spec) => spec.key));
export function fillBook(book) {
  if (!book || typeof book !== "object" || Array.isArray(book) || ADDED_KEYS.some((key) => has(book, key))) return book;
  return { ...book, ...Object.fromEntries(ADDED_KEYS.map((key) => [key, FACTORY_BOOK[key]])) };
}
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
    drop() {
      if (cache) cache = Object.freeze({ ...cache, at: -Infinity });
    },
  };
}

const loader = priceLoader();
export const loadState = () => loader.load();
export const loadBook = async () => (await loader.load()).tables;
export const dropBook = () => loader.drop();
export const pricesLive = (env = process.env) => env.PRICES_LIVE === "on";

const AIRPORT_LABELS = { jfk: "JFK", lga: "LaGuardia", ewr: "Newark", teb: "Teterboro" };
const vehicleLabel = (vehicle) => VEHICLES[vehicle].name || (VEHICLES[vehicle].cls === "suv" ? VEHICLES[vehicle].model.replace(/ or similar$/, "") : CLASSES[VEHICLES[vehicle].cls].name);

export function keyLabel(key) {
  const spec = keySpec(key);
  if (!spec) return key;
  if (spec.group === "air") return `${CLASSES[spec.cls].name}, ${AIRPORT_LABELS[spec.airport]} and Manhattan`;
  if (spec.group === "nyc") return `${spec.rate === "electric" ? CLASSES.electric.name : VEHICLES[spec.rate].name}, ${AIRPORT_LABELS[spec.airport]} and New York City`;
  return `${vehicleLabel(spec.vehicle)} by the hour`;
}

export const valueText = (value) => (value === null ? "Automatic" : `$${(value / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const shortText = (cents) => valueText(cents).replace(/\.00$/, "");
export const hourRate = (figure) => Math.round(figure.fare / figure.hours);
export function autoText(key, figures) {
  const spec = keySpec(key);
  if (spec.group === "hour") return `Automatic, ${shortText(hourRate(figures.hour[spec.vehicle]))} an hour`;
  return `Automatic, ${shortText(spec.group === "air" ? figures.air[spec.cls][spec.airport] : figures.nyc[spec.rate][spec.airport])} from Times Square`;
}
export const shownValue = (key, value, figures) => (value === null ? autoText(key, figures) : valueText(value));
const AUTO_BOOK = Object.freeze(Object.fromEntries(KEYS.map((spec) => [spec.key, spec.nullable ? null : FACTORY_BOOK[spec.key]])));
export const autoFigures = (date = pricingDay()) => timesSquare(tablesOf(AUTO_BOOK), date);
export function changeLine(change, autos = null) {
  const text = (value) => (value === null && autos ? autoText(change.key, autos).replace(/^Automatic, (.*)$/, "Automatic ($1)") : valueText(value));
  return `${keyLabel(change.key)}, ${text(change.old)} to ${text(change.new)}.`;
}
export const boundsText = (spec) => `Use a price between ${valueText(spec.min).replace(/\.00$/, "")} and ${valueText(spec.max).replace(/\.00$/, "")}.`;
