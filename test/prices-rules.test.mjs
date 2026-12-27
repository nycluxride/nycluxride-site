import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { baseTree } from "./bases.mjs";

Object.assign(process.env, { GOOGLE_MOCK: "true", PLACE_TICKET_SECRET: "rules-ticket-secret-0123456789abcdef", BOOKING_REF_SECRET: "rules-ref-secret-0123456789abcdef" });
delete process.env.GOOGLE_MAPS_SERVER_KEY;
globalThis.fetch = async (url) => {
  throw new Error(`no network in this test: ${url}`);
};

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const T = await import("../api/_trip.mjs");
const R = await import("../api/_rates.mjs");
const K = await import("../api/_ticket.mjs");
const PL = await import("../api/_places.mjs");
const P = await import("../api/_prices.mjs");
const { FACTORY, withTables } = await import("../api/_book.mjs");

let failures = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    console.error(`  FAIL ${name}\n       ${String(err.message).split("\n").slice(0, 14).join("\n       ")}`);
  }
}

const NOW = new Date("2026-11-30T16:00:00.000Z");
const ON = T.readSettings({ PAYMENTS_ENABLED: "true" });
const DATES = ["2026-12-09", "2026-12-10", "2026-12-23", "2026-12-31", "2027-06-01"];
const STOP_FEE = R.STOP_FEE_CENTS;
const factory = () => P.factoryBook();
const AIRPORTS = ["jfk", "lga", "ewr", "teb", "hpn"];
const airport = (id) => ({ form: "airport", zone: id, text: PL.localById(id).label, id, point: { address: PL.localById(id).addr } });
const typed = (text, zone, form = "typed") => ({ form, zone, text, point: { address: text } });
const ticket = (id, label, area, zip) => ({ form: area ? "area" : "picked", zone: "manhattan", text: label, ticket: K.signTicket(id, "manhattan", label, NOW.getTime(), area, "8081", zip) });
const MANHATTAN = [typed("1535 Broadway, New York, NY 10036", "manhattan"), typed("768 5th Ave, New York, NY 10019", "manhattan"), typed("1 Battery Pl, New York, NY 10004", "manhattan"), ticket("mock-plaza", "The Plaza, 768 5th Ave, New York, NY", 0, "10019"), { ...ticket("mock-10016", "New York, NY 10016, USA", 2, "10016"), form: "zip" }, ticket("mock-manhattan", "Manhattan, New York, NY, USA", 1, "")];
const CITY = [typed("277 Bedford Ave, Brooklyn, NY 11211", "brooklyn"), typed("35-01 Ditmars Blvd, Queens, NY 11105", "queens"), typed("1 Fordham Plaza, Bronx, NY 10458", "bronx"), typed("1 Bay St, Staten Island, NY 10301", "staten-island")];
const OUTSIDE = [typed("10 Elm St, Greenwich, CT 06830", "outside"), typed("30 Hudson St, Jersey City, NJ 07302", "outside")];
const CARS = T.RATE_KEYS.map((key) => (R.VEHICLES[key] && R.VEHICLES[key].cls === "sprinter" ? { key, cls: "sprinter", vehicle: key } : { key, cls: key, vehicle: "" }));
const field = (name, end) => ({ [`${name}_text`]: end.text, ...(end.id && { [`${name}_id`]: end.id }), ...(end.ticket && { [`${name}_ticket`]: end.ticket }) });
const routeOf = (a, b, date, tenths) => K.signRoute([[K.routeKey(a.point, b.point, T.nycToUtc(date, "10:00").toISOString()), tenths, Math.round(tenths / 4), 1276]], NOW);

function trips({ airports = AIRPORTS, ends = [...MANHATTAN, ...CITY, ...OUTSIDE], dates = DATES, tenths = [0, 90, 179, 300], stops = [0], dirs = ["to", "from"] } = {}) {
  const out = [];
  for (const ap of airports) for (const end of ends) for (const date of dates) for (const dir of dirs) for (const miles of tenths) for (const stop of stops) {
    if ((miles && (!end.point || stop)) || (stop && miles)) continue;
    const a = airport(ap);
    const [f, t] = dir === "from" ? [a, end] : [end, a];
    const input = { trip_type: "one", ...field("from", f), ...field("to", t), date, time: "10:00", passengers: "2", class: "sedan", tip: "0", action: "pay", ...(stop >= 1 && { stop1_text: "350 5th Ave, New York, NY 10118" }), ...(stop >= 2 && { stop2_text: "89 E 42nd St, New York, NY 10017" }), ...(miles && { route: routeOf(f, t, date, miles) }) };
    out.push({ ap, form: end.form, zone: end.zone, text: end.text, date, dir, miles, stop, input });
  }
  return out;
}

async function priced(table, list, { cars = CARS, drive = false } = {}) {
  return withTables(table, async () => {
    const out = new Map();
    for (const row of list) {
      const resolved = drive || row.miles || row.stop ? await T.resolveTrip(T.readInput(row.input), { now: NOW }) : await T.placeTrip(T.readInput(row.input), { now: NOW });
      const check = T.checkTrip(resolved, NOW, ON);
      for (const car of cars) {
        const id = `${row.ap}|${row.text}|${row.date}|${row.dir}|${row.miles}|${row.stop}|${car.key}`;
        const reason = check.kind !== "price" ? `${check.kind}:${check.reason}` : T.classReason({ ...resolved, class: car.cls, vehicle: car.vehicle }, car.cls);
        const price = reason ? null : T.priceTrip({ ...resolved, class: car.cls, vehicle: car.vehicle }, ON);
        out.set(id, { row, car, total: price ? price.total : reason, price });
      }
    }
    return out;
  });
}

const HOURLY = Object.keys(R.VEHICLES);
function hourly(table, { hours = null } = {}) {
  return withTables(table, () => {
    const out = new Map();
    for (const vehicle of HOURLY) for (const date of DATES) for (let h = R.VEHICLES[vehicle].minHours || R.HOURS.min; h <= R.HOURS.max; h += hours || 1) {
      const p = T.hourlyPrice(vehicle, h);
      out.set(`${vehicle}|${date}|${h}`, { vehicle, date, h, total: p.fare + p.fee, fare: p.fare, fee: p.fee });
    }
    return out;
  });
}

const GRID = trips({ tenths: [0, 90, 300], stops: [0, 1] });
const BASE = await priced(FACTORY, GRID);
const BASE_HOURS = hourly(FACTORY, { hours: 3 });

function allowed(spec, entry) {
  const { row, car } = entry;
  if (spec.group === "air") return car.key === spec.cls && row.ap === spec.airport && R.OWNER_PLACES[spec.airport].includes(row.zone);
  if (spec.group === "nyc") return car.key === spec.rate && row.ap === spec.airport;
  return false;
}

const undated = (id) => id.replace(/\|\d{4}-\d{2}-\d{2}(?=\|)/, "");
function sameOnEveryDate(map, tag) {
  const seen = new Map();
  for (const [id, entry] of map) {
    const key = undated(id);
    if (!seen.has(key)) seen.set(key, [entry.total, new Set()]);
    assert.equal(entry.total, seen.get(key)[0], `${tag} ${id}`);
    seen.get(key)[1].add(entry.row ? entry.row.date : entry.date);
  }
  for (const [key, [, dates]] of seen) assert.equal(dates.size, DATES.length, `${tag} ${key}`);
  return seen.size;
}

function newValue(spec) {
  const current = factory()[spec.key];
  const from = current === null ? spec.reference : current;
  return Math.min(spec.max, Math.max(spec.min, Math.round((from * 0.9) / 100) * 100 + 37));
}

await test("P4: for each of the 57 prices, the 5 Westchester prices and the VIP First Class SUV's 6 airport prices and hourly rate, a new value inside the bounds changes only the prices of that key across the grid, does change some of them, and every price is the same on Dec 9, Dec 10, Dec 23, Dec 31 and 2027-06-01", async () => {
  assert.ok(BASE.size > 7500, String(BASE.size));
  assert.ok(sameOnEveryDate(BASE, "factory") > 1500);
  assert.ok(sameOnEveryDate(BASE_HOURS, "factory hourly") > 40);
  const original = P.KEYS.filter((k) => ["air", "nyc", "hour"].includes(k.group));
  assert.deepEqual(original.map((k) => k.key), [...P.KEY_NAMES.slice(0, 57), ...P.AIRPORT_KEYS, "nyc.vip.jfk", "nyc.vip.lga", "nyc.vip.ewr", "nyc.vip.teb", "nyc.vip.hpn", "hour.vip", "nyc.vip.mmu"]);
  const field = DATES.map((date) => ({ ap: "mmu", form: "typed", zone: "manhattan", text: MANHATTAN[0].text, date, dir: "to", miles: 1, stop: 0, input: { trip_type: "one", from_text: MANHATTAN[0].text, to_text: "1 Airport Rd, Morristown, NJ 07960", date, time: "10:00", passengers: "2", class: "sedan", tip: "0", action: "pay" } }));
  const byField = await priced(FACTORY, field, { cars: CARS.filter((car) => car.key === "vip"), drive: true });
  for (const spec of original) {
    const value = newValue(spec);
    const table = P.tablesOf({ ...factory(), [spec.key]: value });
    const morristown = await priced(table, field, { cars: CARS.filter((car) => car.key === "vip"), drive: true });
    for (const [id, entry] of morristown) assert.deepEqual([entry.total, byField.get(id).total], [spec.key === "nyc.vip.mmu" ? value : 40000, 40000], `${spec.key} ${id}`);
    if (spec.group === "hour") {
      const next = hourly(table, { hours: 3 });
      let moved = 0;
      for (const [id, entry] of next) {
        const same = entry.total === BASE_HOURS.get(id).total;
        if (entry.vehicle !== spec.vehicle) assert.ok(same, `${spec.key} moved ${id}`);
        else if (!same) moved++;
      }
      assert.ok(moved > 0, `${spec.key} moved nothing`);
      sameOnEveryDate(next, spec.key);
      continue;
    }
    const next = await priced(table, GRID);
    let moved = 0;
    const wrong = [];
    for (const [id, entry] of next) {
      const same = entry.total === BASE.get(id).total;
      if (!same && !allowed(spec, entry)) wrong.push(`${id} ${BASE.get(id).total} -> ${entry.total}`);
      if (!same) moved++;
    }
    assert.deepEqual(wrong.slice(0, 5), [], spec.key);
    if (spec.airport === "mmu") assert.equal(moved, 0, "the grid has no Morristown address, the rides above have");
    else assert.ok(moved > 0, `${spec.key} moved nothing`);
    sameOnEveryDate(next, spec.key);
  }
});

const AIR = P.KEYS.filter((k) => k.group === "air");
const MAN_GRID = trips({ ends: MANHATTAN, tenths: [0, 90, 179, 300] });
const MAN_BASE = await priced(FACTORY, MAN_GRID);
const BASE_PICKUP = (id) => MAN_BASE.get(id).total;
const OTHER_GRID = trips({ ends: CITY.slice(0, 2), tenths: [0, 90] });
const STOP_GRID = trips({ ends: MANHATTAN.slice(0, 3), tenths: [0], stops: [1, 2] });

await test("P5: an airport and Manhattan number is paid exactly by every Manhattan form, both directions, at 9, 17.9 and 30 miles and with no route, on Dec 9, Dec 10, Dec 23, Dec 31 and 2027-06-01", async () => {
  for (const spec of AIR) {
    for (const value of [spec.min, Math.min(spec.max, Math.max(spec.min, spec.reference - 1500)), spec.max]) {
      const got = await priced(P.tablesOf({ ...factory(), [spec.key]: value }), MAN_GRID);
      let checked = 0;
      const dates = new Set();
      for (const [id, entry] of got) {
        if (entry.car.key !== spec.cls || entry.row.ap !== spec.airport) continue;
        if (typeof entry.total !== "number") {
          assert.equal(entry.total, "quote:pickup-address", `${spec.key} ${id}`);
          assert.ok(["area", "zip"].includes(entry.row.form) && entry.row.dir === "to", `${spec.key} ${id}`);
          assert.equal(BASE_PICKUP(id), "quote:pickup-address", id);
          continue;
        }
        assert.equal(entry.total, value, `${spec.key} ${value} ${id}`);
        dates.add(entry.row.date);
        checked++;
      }
      assert.equal(checked, 28 * DATES.length, `${spec.key} checked`);
      assert.deepEqual([...dates].sort(), DATES);
    }
  }
});

await test("R4: on every date each rates page airport figure is the Times Square price with no route and the same as on Dec 9, a Manhattan number cell is its price at every distance up to the cap and on the mock route, and no cell is marked up to", async () => {
  const { rateModel } = await import("../api/_rates-page.mjs");
  const AIR_CARS = CARS.filter((car) => ["suv", "premium", "first", "sedan"].includes(car.key));
  const CAP = (ap) => R.TRUE_NORTH_CAPS[`${ap}-manhattan-10036`].miles * 10;
  const ROUTE = AIRPORTS.flatMap((ap) => trips({ airports: [ap], ends: [MANHATTAN[0]], dirs: ["to"], tenths: [0, 60, 90, 168, 250, CAP(ap)] }));
  const books = { factory: FACTORY, "the factory book saved": P.tablesOf(factory()), "every number at its lower bound": P.tablesOf(Object.fromEntries(P.KEYS.map((k) => [k.key, k.min]))), "every number at its upper bound": P.tablesOf(Object.fromEntries(P.KEYS.map((k) => [k.key, k.max]))), "every cell Automatic": P.tablesOf({ ...factory(), ...Object.fromEntries(AIR.map((k) => [k.key, null])) }) };
  let kept = 0;
  for (const [name, table] of Object.entries(books)) {
    const got = await priced(table, ROUTE, { cars: AIR_CARS });
    const mock = await priced(table, trips({ ends: [MANHATTAN[0]], dirs: ["to"], tenths: [0] }).map((row) => ({ ...row, miles: 1 })), { cars: AIR_CARS, drive: true });
    const first = await rateModel(table, DATES[0]);
    for (const date of DATES) {
      const model = await rateModel(table, date);
      assert.deepEqual([model.air, model.nyc, model.hour], [first.air, first.nyc, first.hour], `${name} ${date}`);
      assert.equal(Object.hasOwn(model, "top") || Object.hasOwn(model, "peak") || Object.hasOwn(model, "ceiling"), false, `${name} ${date}`);
      for (const car of AIR_CARS) for (const ap of AIRPORTS) {
        const figure = model.air[car.key][ap];
        const own = Object.hasOwn(table.OWNER_FLATS[car.key] || {}, ap) ? table.OWNER_FLATS[car.key][ap] : table.AIRPORT_TOTALS[car.key][ap];
        const flat = ((table.FLAT_KEEP[car.key] || {})[ap] || []).includes("manhattan");
        const totals = [...got.values()].filter((e) => e.car.key === car.key && e.row.ap === ap && e.row.date === date);
        assert.equal(totals.length, 6);
        assert.equal(Math.max(...totals.map((e) => e.row.miles)), CAP(ap));
        const at = (miles) => totals.find((e) => e.row.miles === miles).total;
        const tag = `${name} ${date} ${car.key} ${ap}`;
        assert.equal(at(0), figure, `${tag} no route`);
        assert.equal(model.flat(car.key, ap), flat, tag);
        if (flat) {
          kept++;
          assert.equal(figure, own, tag);
          for (const e of totals) assert.equal(e.total, figure, `${tag} ${e.row.miles}`);
          const driven = [...mock.values()].find((e) => e.car.key === car.key && e.row.ap === ap && e.row.date === date).total;
          assert.equal(driven, figure, `${tag} the mock route`);
        }
      }
    }
  }
  assert.ok(kept >= 100, `kept ${kept}`);
});

await test("P5: with one and two stops a Manhattan trip pays the higher of the number plus $20 a stop and the route plus $20 a stop, and other boroughs keep their prices, apart from Westchester, whose number every borough pays", async () => {
  for (const spec of AIR) {
    const low = await priced(P.tablesOf({ ...factory(), [spec.key]: spec.min }), STOP_GRID);
    for (const value of [spec.reference, Math.min(spec.max, spec.reference + 4000)]) {
      const got = await priced(P.tablesOf({ ...factory(), [spec.key]: value }), STOP_GRID);
      for (const [id, entry] of got) {
        if (entry.car.key !== spec.cls || entry.row.ap !== spec.airport || typeof entry.total !== "number") continue;
        const fees = entry.row.stop * STOP_FEE;
        const route = low.get(id).total;
        assert.ok(route >= spec.min + fees, `${spec.key} ${id}`);
        assert.equal(entry.total, Math.max(value + fees, route), `${spec.key} ${value} ${id}`);
      }
    }
    const raised = Math.min(spec.max, spec.reference + 2000);
    const others = await priced(P.tablesOf({ ...factory(), [spec.key]: raised }), OTHER_GRID);
    const base = await priced(FACTORY, OTHER_GRID);
    for (const [id, entry] of others) assert.equal(entry.total, allowed(spec, entry) ? raised : base.get(id).total, `${spec.key} ${id}`);
  }
});

await test("P5: round trips out on Dec 9 and back on Dec 10, Dec 23, Dec 31 or 2027-06-01 are priced leg by leg, and each leg pays exactly the airport and Manhattan number", async () => {
  for (const spec of AIR) {
    for (const back of DATES.slice(1)) {
      const value = Math.min(spec.max, Math.max(spec.min, spec.reference - 2000));
      const table = P.tablesOf({ ...factory(), [spec.key]: value });
      const car = CARS.find((c) => c.key === spec.cls);
      const one = async (from, to, date) => withTables(table, async () => T.priceTrip({ ...(await T.placeTrip(T.readInput({ trip_type: "one", ...field("from", from), ...field("to", to), date, time: "10:00", passengers: "2", class: car.cls, tip: "0", action: "pay" }), { now: NOW })), class: car.cls }).total);
      const a = airport(spec.airport);
      const ts = MANHATTAN[0];
      const round = await withTables(table, async () => T.priceTrip({ ...(await T.placeTrip(T.readInput({ trip_type: "one", ...field("from", ts), ...field("to", a), date: "2026-12-09", time: "10:00", return: "1", return_date: back, return_time: "18:00", passengers: "2", class: car.cls, tip: "0", action: "pay" }), { now: NOW })), class: car.cls }).total);
      assert.equal(round, (await one(ts, a, "2026-12-09")) + (await one(a, ts, back)), `${spec.key} ${back}`);
      assert.equal(await one(ts, a, "2026-12-09"), value);
      assert.equal(await one(a, ts, back), value, `${spec.key} ${back}`);
      assert.equal(round, 2 * value, `${spec.key} ${back}`);
    }
  }
});

const ORACLES = mkdtempSync(join(tmpdir(), "nlr-oracle-"));
process.on("exit", () => rmSync(ORACLES, { recursive: true, force: true }));
async function oracle(cls, ap) {
  const dir = join(ORACLES, `${cls}-${ap}`, "api");
  cpSync(`${baseTree("288e3c8")}/api`, dir, { recursive: true });
  const file = join(dir, "_rates.mjs");
  const source = readFileSync(file, "utf8");
  const keep = /export const FLAT_KEEP = (\{[^\n]*\});/.exec(source);
  const own = /export const OWNER_FLATS = (\{[^\n]*\});/.exec(source);
  const parse = (text) => Function(`return (${text})`)();
  const flat = parse(keep[1]);
  const owned = parse(own[1]);
  delete flat[cls][ap];
  if (owned[cls]) delete owned[cls][ap];
  for (const table of [flat, owned]) for (const key of Object.keys(table)) if (!Object.keys(table[key]).length) delete table[key];
  writeFileSync(file, source.replace(keep[0], `export const FLAT_KEEP = ${JSON.stringify(flat)};`).replace(own[0], `export const OWNER_FLATS = ${JSON.stringify(owned)};`));
  return { T: await import(pathToFileURL(join(dir, "_trip.mjs")).href) };
}

await test("P6: Automatic on each of today's six numbered cells equals an oracle built from today's code with that cell removed from FLAT_KEEP and OWNER_FLATS, on every date, and leaves the VIP First Class SUV's answers as they are", async () => {
  const cells = AIR.filter((spec) => factory()[spec.key] !== null && !P.AIRPORT_KEYS.includes(spec.key));
  assert.equal(cells.length, 6);
  const grid = trips({ airports: R.FLOOR_AIRPORTS, ends: [...MANHATTAN, CITY[0], OUTSIDE[1]], tenths: [0, 90, 179, 300], stops: [0, 1] });
  const VIP = CARS.filter((car) => car.key === "vip");
  const vip = await priced(FACTORY, grid, { cars: VIP, drive: true });
  assert.ok([...vip.values()].filter((entry) => entry.total === 35000).length > 100 && [...vip.values()].filter((entry) => typeof entry.total === "number" && entry.total !== 35000).length > 100 && [...vip.values()].every((entry) => entry.total !== "no-airport"));
  for (const spec of cells) {
    const old = await oracle(spec.cls, spec.airport);
    const mine = await priced(P.tablesOf({ ...factory(), [spec.key]: null }), grid, { drive: true });
    let n = 0;
    for (const row of grid) {
      const resolved = await old.T.resolveTrip(old.T.readInput(row.input), { now: NOW });
      const check = old.T.checkTrip(resolved, NOW, ON);
      for (const car of CARS.filter((item) => T.DRIVEN_KEYS.includes(item.key))) {
        const id = `${row.ap}|${row.text}|${row.date}|${row.dir}|${row.miles}|${row.stop}|${car.key}`;
        const vehicle = car.vehicle === "sprinter-limo-10" ? "sprinter-luxury-jet" : car.vehicle;
        const reason = check.kind !== "price" ? `${check.kind}:${check.reason}` : old.T.classReason({ ...resolved, class: car.cls, vehicle }, car.cls);
        const total = reason ? reason : old.T.priceTrip({ ...resolved, class: car.cls, vehicle }, ON).total;
        assert.equal(mine.get(id).total, total, `${spec.key} ${id}`);
        n++;
      }
    }
    assert.ok(n > 1000, `${spec.key} ${n}`);
    for (const [id, entry] of vip) assert.equal(mine.get(id).total, entry.total, `${spec.key} ${id}`);
  }
});

await test("P7: an Electric Class or Sprinter number is paid by every New York City address on every date with today's tolls line, and routed trips that touch the airport keep its new fare as their floor, while a VIP First Class SUV number is paid by every New York City address too and is the lowest total of a routed trip from outside", async () => {
  const grid = trips({ ends: [...MANHATTAN.slice(0, 3), ...CITY], tenths: [0, 90, 300] });
  const outside = trips({ ends: [OUTSIDE[1]], tenths: [30], airports: ["ewr"] });
  for (const spec of P.KEYS.filter((k) => k.group === "nyc" && k.airport !== "mmu")) {
    const value = Math.min(spec.max, Math.max(spec.min, spec.reference + 3100));
    const table = P.tablesOf({ ...factory(), [spec.key]: value });
    const car = CARS.find((c) => c.key === spec.rate);
    const tolls = withTables(FACTORY, () => T.priceLeg(spec.rate, spec.airport).tolls);
    const got = await priced(table, grid.filter((row) => row.ap === spec.airport), { cars: [car] });
    for (const [id, entry] of got) {
      if (spec.rate === "vip") assert.notEqual(entry.total, "no-airport", `${spec.key} ${id}`);
      if (typeof entry.total !== "number") continue;
      assert.equal(entry.total, value, `${spec.key} ${id}`);
      assert.equal(entry.price.tolls, tolls, `${spec.key} ${id}`);
    }
    if (spec.airport === "ewr") {
      const far = await priced(table, outside, { cars: [car] });
      if (spec.rate === "vip") {
        assert.ok(far.size >= DATES.length);
        for (const [id, entry] of far) assert.deepEqual([entry.total, entry.price.tolls], [value, 0], `${spec.key} ${id}`);
        continue;
      }
      for (const [id, entry] of far) {
        if (typeof entry.total !== "number") continue;
        assert.equal(entry.price.fare, table.AIRPORT_FARES[spec.rate].ewr, `${spec.key} ${id}`);
      }
    }
  }
});

const hourTrip = (vehicle, hours, date) => {
  const cls = R.VEHICLES[vehicle].cls;
  return T.readInput({ trip_type: "hour", from_text: "1535 Broadway, New York, NY 10036", date, time: "10:00", hours: String(hours), passengers: "2", class: cls, vehicle: cls === vehicle ? "" : vehicle, tip: "0", action: "pay" });
};

await test("P8: every vehicle by the hour from its minimum to 12 hours is rate times hours plus 12% on Dec 9, Dec 10, Dec 23, Dec 31 and 2027-06-01, for every owner rate and for First Class with a number, and a booking pays the same", async () => {
  let booked = 0;
  for (const spec of P.KEYS.filter((k) => k.group === "hour")) {
    for (const rate of [spec.min, spec.reference === 16071 ? 17000 : spec.reference, spec.max]) {
      const table = P.tablesOf({ ...factory(), [spec.key]: rate });
      const got = hourly(table);
      const want = (h) => rate * h + Math.round((rate * h * 12) / 100);
      for (const entry of got.values()) {
        if (entry.vehicle !== spec.vehicle) continue;
        assert.equal(entry.total, want(entry.h), `${spec.key} ${rate} ${entry.h} ${entry.date}`);
        assert.equal(entry.fare + entry.fee, entry.total);
      }
      sameOnEveryDate(got, spec.key);
      for (const date of DATES) for (const h of [R.VEHICLES[spec.vehicle].minHours || R.HOURS.min, R.HOURS.max]) {
        const total = await withTables(table, async () => T.priceTrip(await T.placeTrip(hourTrip(spec.vehicle, h, date), { now: NOW }), ON).total);
        assert.equal(total, want(h), `${spec.key} ${rate} booked ${h} hours on ${date}`);
        booked++;
      }
    }
  }
  assert.equal(booked, 14 * 3 * DATES.length * 2);
  const auto = hourly(P.tablesOf({ ...factory(), "hour.first": null }));
  const base = hourly(FACTORY);
  for (const [id, entry] of auto) if (entry.vehicle === "first") assert.equal(entry.total, base.get(id).total, `Automatic First Class keeps its own rule ${id}`);
});

if (failures) {
  console.error(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log("\nAll prices-rules tests passed");
process.exit(0);
