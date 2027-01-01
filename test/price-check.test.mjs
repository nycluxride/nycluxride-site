import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

Object.assign(process.env, { GOOGLE_MOCK: "true", PLACE_TICKET_SECRET: "check-ticket-secret-0123456789abcdef" });
delete process.env.PRICES_LIVE;
globalThis.fetch = async (url) => {
  throw new Error(`no network in this test: ${url}`);
};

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

async function suite(api, named) {
  const R = await import(new URL("_rates.mjs", api));
  const P = await import(new URL("_prices.mjs", api));
  const T = await import(new URL("_trip.mjs", api));
  const { FACTORY, withTables } = await import(new URL("_book.mjs", api));
  const OWNER = JSON.parse(readFileSync(new URL("./fixtures/owner-book.json", import.meta.url), "utf8"));

  const MAN = "1535 Broadway, New York, NY 10036";
  const day = (n) => P.pricingDay(new Date(Date.now() + n * 86400000));
  const DATES = [...new Set([day(3), day(40), ...(R.PEAK_START_DATE && R.PEAK_START_DATE > day(1) ? [R.PEAK_START_DATE] : [])])];
  const peakOn = (date) => R.PEAK_START_DATE !== null && date >= R.PEAK_START_DATE && (R.PEAK_END_DATE === null || date <= R.PEAK_END_DATE);
  const SPRINTERS = Object.keys(R.VEHICLES).filter((key) => R.VEHICLES[key].cls === "sprinter");
  const carOf = (key) => (SPRINTERS.includes(key) ? ["sprinter", key] : [key, ""]);
  const { localById } = await import(new URL("_places.mjs", api));
  const label = (id) => localById(id).label;
  const input = (date, fields) => T.readInput({ trip_type: "one", date, time: "10:00", passengers: "2", class: "suv", tip: "0", action: "options", ...fields });
  const airportEnd = (end, id) => ({ [`${end}_text`]: label(id), [`${end}_id`]: id });

  const ROUTED = [
    ["Times Square to JFK", { from_text: MAN, ...airportEnd("to", "jfk") }],
    ["Times Square to LaGuardia", { from_text: MAN, ...airportEnd("to", "lga") }],
    ["Times Square to Newark", { from_text: MAN, ...airportEnd("to", "ewr") }],
    ["Times Square to Teterboro", { from_text: MAN, ...airportEnd("to", "teb") }],
    ["Times Square to Westchester", { from_text: MAN, ...airportEnd("to", "hpn") }],
    ["Westchester to Times Square with meet and greet", { ...airportEnd("from", "hpn"), to_text: MAN, meet: "1" }],
    ["Brooklyn to Westchester", { from_text: "100 Court St, Brooklyn, NY 11201", ...airportEnd("to", "hpn") }],
    ["Westchester to Greenwich", { ...airportEnd("from", "hpn"), to_text: "10 Elm St, Greenwich, CT 06830" }],
    ["Ardsley to Atlantic Aviation at Westchester", { from_text: "Ardsley, NY 10502", ...airportEnd("to", "hpn-atlantic") }],
    ["Atlantic Aviation at Westchester to Ardsley with a stop", { ...airportEnd("from", "hpn-atlantic"), stop1_text: "Scarsdale, NY 10583", to_text: "Ardsley, NY 10502" }],
    ["round trip Ardsley to Westchester", { from_text: "Ardsley, NY 10502", ...airportEnd("to", "hpn"), return: "1", return_time: "18:00" }],
    ["JFK to Times Square with meet and greet, seats and dogs", { ...airportEnd("from", "jfk"), to_text: MAN, meet: "1", infant_seats: "1", small_dogs: "1", large_dogs: "1", passengers: "3" }],
    ["Brooklyn to JFK", { from_text: "100 Court St, Brooklyn, NY 11201", ...airportEnd("to", "jfk") }],
    ["Queens to LaGuardia", { from_text: "30-30 Steinway St, Astoria, NY 11103", ...airportEnd("to", "lga") }],
    ["The Bronx to Newark", { from_text: "1 E 161st St, Bronx, NY 10451", ...airportEnd("to", "ewr") }],
    ["Staten Island to Newark", { from_text: "10 Richmond Terrace, Staten Island, NY 10301", ...airportEnd("to", "ewr") }],
    ["Newark to JFK", { ...airportEnd("from", "ewr"), ...airportEnd("to", "jfk") }],
    ["JFK to LaGuardia", { ...airportEnd("from", "jfk"), ...airportEnd("to", "lga") }],
    ["JFK to Jersey City", { ...airportEnd("from", "jfk"), to_text: "30 Hudson St, Jersey City, NJ 07302" }],
    ["LaGuardia to Westfield", { ...airportEnd("from", "lga"), to_text: "100 Elm St, Westfield, NJ 07090" }],
    ["ISP to Times Square", { ...airportEnd("from", "isp"), to_text: MAN }],
    ["Times Square to Philadelphia", { from_text: MAN, to_text: "Philadelphia, PA 19103" }],
    ["Times Square to Albany", { from_text: MAN, to_text: "Albany, NY 12207" }],
    ["Times Square to East Hampton", { from_text: MAN, to_text: "East Hampton, NY 11937" }],
    ["Times Square to Greenwich", { from_text: MAN, to_text: "10 Elm St, Greenwich, CT 06830" }],
    ["Times Square to Boston", { from_text: MAN, to_text: "Boston, MA 02116" }],
    ["Times Square to Jersey City", { from_text: MAN, to_text: "30 Hudson St, Jersey City, NJ 07302" }],
    ["one stop to Teterboro", { from_text: MAN, stop1_text: "350 5th Ave, New York, NY 10118", ...airportEnd("to", "teb") }],
    ["two stops to JFK", { from_text: MAN, stop1_text: "350 5th Ave, New York, NY 10118", stop2_text: "200 Park Ave, New York, NY 10166", ...airportEnd("to", "jfk") }],
    ["round trip to LaGuardia", { from_text: MAN, ...airportEnd("to", "lga"), return: "1", return_time: "18:00" }],
    ["round trip Brooklyn to Philadelphia", { from_text: "100 Court St, Brooklyn, NY 11201", to_text: "Philadelphia, PA 19103", return: "1", return_time: "18:00" }],
  ];
  const DRIVEN = [
    ["Times Square to Philadelphia, 95 miles", MAN, "Philadelphia, PA 19103", 95, 115],
    ["Times Square to Boston, 215 miles", MAN, "Boston, MA 02116", 215, 270],
    ["Times Square to East Hampton, 105 miles", MAN, "East Hampton, NY 11937", 105, 150],
    ["Times Square to Greenwich, 35 miles", MAN, "10 Elm St, Greenwich, CT 06830", 35, 60],
    ["Brooklyn to JFK, 17 miles", "100 Court St, Brooklyn, NY 11201", label("jfk"), 17, 35],
    ["JFK to Jersey City, 22 miles", label("jfk"), "30 Hudson St, Jersey City, NJ 07302", 22, 45],
    ["LaGuardia to Westfield, 30 miles", label("lga"), "100 Elm St, Westfield, NJ 07090", 30, 50],
    ["Times Square to JFK, 1 mile", MAN, label("jfk"), 1, 5],
    ["Newark to JFK, 49 miles", label("ewr"), label("jfk"), 49, 60],
    ["Times Square to Westchester, 33 miles", MAN, label("hpn"), 33, 50],
    ["Brooklyn to Westchester, 42 miles", "100 Court St, Brooklyn, NY 11201", label("hpn"), 42, 65],
    ["Westchester to Greenwich, 9 miles", label("hpn"), "10 Elm St, Greenwich, CT 06830", 9, 18],
    ["Ardsley to Westchester, 15.7 miles", "Ardsley, NY 10502", label("hpn"), 15.7, 25],
  ];

  async function fixtures(date) {
    const out = [];
    for (const [name, fields] of ROUTED) {
      out.push([`${name} on ${date}`, await T.resolveTrip(input(date, { ...fields, ...(fields.return && { return_date: date }) }), { now: Date.now() })]);
      out.push([`${name} on ${date} with no route`, await T.placeTrip(input(date, { ...fields, ...(fields.return && { return_date: date }) }), {})]);
    }
    for (const [name, from, to, miles, minutes] of DRIVEN) {
      const ids = Object.fromEntries([["from", from], ["to", to]].flatMap(([end, text]) => (["jfk", "lga", "ewr", "hpn"].find((id) => label(id) === text) ? [[`${end}_id`, ["jfk", "lga", "ewr", "hpn"].find((id) => label(id) === text)]] : [])));
      const placed = await T.placeTrip(input(date, { from_text: from, to_text: to, ...ids }), {});
      out.push([`${name} on ${date}`, { ...placed, legs: placed.legs.map((item) => ({ ...item, reason: "", ride: { tenths: miles * 10, minutes, tolls: 0 } })) }]);
    }
    for (const hours of [3, 4, 12]) out.push([`${hours} hours from Times Square on ${date}`, await T.resolveTrip(T.readInput({ trip_type: "hour", from_text: MAN, date, time: "10:00", hours: String(hours), passengers: "2", class: "suv", tip: "0", action: "options" }), { now: Date.now() })]);
    return out;
  }

  const owner = P.fillBook(Object.fromEntries(P.SAVED_SHAPES[0].map((key) => [key, OWNER.book[key]])));
  const later = { ...P.FACTORY_BOOK, ...Object.fromEntries(P.BOROUGH_KEYS.map((key, i) => [key, 19000 + (i % 5) * 1500])), ...Object.fromEntries(P.LOWEST_KEYS.map((key) => [key, key === "rule.nynj" ? 3500 : key === "low.electric" ? 15000 : 45000])) };
  const floors = { ...P.FACTORY_BOOK, "hpn.outside": 1, "airlow.sedan": 20000, "airlow.suv": 24000, "airlow.premium": 26000, "airlow.first": 33000 };
  const BOOKS = [["the starting prices", null, FACTORY], ["the full factory book", P.FACTORY_BOOK, P.tablesOf(P.FACTORY_BOOK)], ["the owner's book", owner, P.tablesOf(owner)], ["a book with every borough price and lowest fare set", later, P.tablesOf(later)], ["a book with Westchester prices outside NYC on and every lowest airport price set", floors, P.tablesOf(floors)]];
  const cars = (trip) => (trip.trip_type === "hour" ? Object.keys(R.VEHICLES).map((vehicle) => [R.VEHICLES[vehicle].cls, vehicle]) : T.RATE_KEYS.map(carOf));
  const priced = (table, trip, cls, vehicle) => withTables(table, () => {
    const car = { ...trip, class: cls, vehicle };
    if (T.classReason(car, cls)) return null;
    return { car, price: T.priceTrip(car), basis: T.legBasis(car, T.rateKey(cls, vehicle)) };
  });
  const ALL = [];
  for (const date of DATES) ALL.push(...(await fixtures(date)).filter(([, made]) => T.checkTrip(made, Date.now(), { paymentsEnabled: true, blackout: [], blackoutBad: false }).kind === "price"));
  const seen = { basis: new Set(), how: new Set(), offers: new Set(), held: new Set() };

  await test(named("for every leg of every fixture trip, every car and every book, legBasis gives the total legPrice charges, names a key the Prices screen has, and never falls back"), async () => {
    let legs = 0;
    for (const [name, , table] of BOOKS) {
      for (const [trip, made] of ALL) {
        for (const [cls, vehicle] of cars(made)) {
          const found = priced(table, made, cls, vehicle);
          if (!found) continue;
          const { price, basis } = found;
          assert.equal(basis.length, made.trip_type === "hour" ? 1 : price.legs.length, `${name} ${trip} ${cls} ${vehicle}`);
          basis.forEach((item, i) => {
            const at = `${name} ${trip} ${cls} ${vehicle} leg ${i}`;
            legs += 1;
            assert.notEqual(item.basis, "other", at);
            assert.equal(item.total, made.trip_type === "hour" ? price.fare + price.fee : price.legs[i].total, at);
            for (const key of [item.key, ...(item.held ? [item.held.key] : []), ...item.how.map((step) => step.key), ...item.offers.map((offer) => offer.key)]) if (key !== null) assert.ok(P.keySpec(key), `${at} ${key}`);
            seen.basis.add(item.basis);
            for (const step of item.how) seen.how.add(step.kind);
            for (const offer of item.offers) seen.offers.add(offer.kind);
            if (item.held) seen.held.add(item.held.basis);
          });
        }
      }
    }
    assert.ok(legs > 3000, `${legs} legs`);
    assert.deepEqual([...seen.basis].sort(), ["airport-floor", "airport-lowest", "borough-airport", "city-airport", "distance", "hourly", "lowest-fare", "no-route", "north", "own-airport", "pair", "route", "westchester"]);
    assert.deepEqual([...seen.how].sort(), ["credit", "hamptons", "nynj", ...(DATES.some(peakOn) ? ["peak"] : []), "shortest", "stops", "westchester"]);
    assert.deepEqual([...seen.offers].sort(), ["borough", "lowest", "manhattan", "other-airport", "westchester"]);
    assert.deepEqual([...seen.held].sort(), [...(DATES.some(peakOn) ? ["borough-airport"] : []), "distance", "no-route", ...(DATES.some(peakOn) ? ["own-airport"] : []), "pair", "route"]);
  });

  const moved = (spec, value) => {
    const from = value === null ? spec.reference : value;
    const up = Math.min(spec.max, Math.round(from * 1.1));
    return up !== from ? up : Math.max(spec.min, Math.round(from * 0.9));
  };

  await test(named("raising the reported key 10 percent inside its range moves that leg, and when True North holds a price, raising the held price does not move it unless it is your own airport price, and then the leg costs at least the raised price, and turning off Stay under True North does"), async () => {
    let raised = 0;
    let held = 0;
    for (const [name, book] of BOOKS.filter(([, entry]) => entry)) {
      const tables = new Map();
      const tableOf = (changes) => {
        const id = JSON.stringify(changes);
        if (!tables.has(id)) tables.set(id, P.tablesOf({ ...book, ...changes }));
        return tables.get(id);
      };
      for (const [trip, made] of ALL.filter(([, entry], i) => i % 2 === 0 || entry.trip_type === "hour")) {
        for (const [cls, vehicle] of cars(made)) {
          const found = priced(tableOf({}), made, cls, vehicle);
          if (!found) continue;
          found.basis.forEach((item, i) => {
            const at = `${name} ${trip} ${cls} ${vehicle} leg ${i} ${item.key}`;
            const legTotal = (changes) => {
              const again = priced(tableOf(changes), made, cls, vehicle);
              return made.trip_type === "hour" ? again.price.fare + again.price.fee : again.price.legs[i].total;
            };
            if (item.key !== null) {
              assert.notEqual(legTotal({ [item.key]: moved(P.keySpec(item.key), book[item.key]) }), item.total, at);
              raised += 1;
            }
            if (item.basis === "north") {
              const peak = peakOn(item.back ? made.return_date : made.date);
              assert.deepEqual([item.key, item.north_total - item.total], peak ? [null, R.PEAK_LESS_CENTS] : ["rule.north-less", book["rule.north-less"]], `${at} north`);
              if (peak) assert.equal(legTotal({ "rule.north-less": moved(P.keySpec("rule.north-less"), book["rule.north-less"]) }), item.total, `${at} peak dollars`);
            }
            if (item.basis === "north" && item.held.key) {
              const up = Math.min(P.keySpec(item.held.key).max, Math.round(book[item.held.key] * 1.1));
              assert.equal(legTotal({ [item.held.key]: up }), ["own-airport", "borough-airport"].includes(item.held.basis) ? Math.max(item.total, up) : item.total, `${at} held ${item.held.key}`);
              assert.ok(legTotal({ "rule.north": 0 }) > item.total, `${at} north off`);
              held += 1;
            }
          });
        }
      }
    }
    assert.ok(raised > 1000 && held > 40, `${raised} raised, ${held} held`);
  });

  await test(named("lineKeys names a key for the fare and each extra from the price fields in the order the website shows the lines, notes the fee inside fixed prices and prices by distance and the toll tables, and the lines add up to the total"), async () => {
    let checked = 0;
    for (const [, , table] of BOOKS) {
      for (const [trip, made] of ALL) {
        for (const [cls, vehicle] of cars(made)) {
          const found = priced(table, made, cls, vehicle);
          if (!found) continue;
          const { price, basis } = found;
          const lines = P.lineKeys(price, basis);
          const at = `${trip} ${cls} ${vehicle}`;
          assert.deepEqual(lines.map((line) => [line.label, line.cents]), T.shownLines(price.lines).map((line) => [line.label, line.cents]), at);
          assert.equal(lines.reduce((sum, line) => sum + line.cents, 0), price.total, at);
          assert.equal(lines[0].key, basis.every((item) => item.key === basis[0].key) ? basis[0].key : null, at);
          assert.deepEqual([lines[1].key, lines[1].note || ""], ["rule.fee", !basis.every((item) => item.fixed) ? "" : basis.some((item) => item.basis === "distance") ? "Inside this price" : "Inside your fixed price"], at);
          const rest = lines.slice(2).map((line) => [line.key, line.note || ""]);
          const expected = [
            ...((price.service === "airport" && cls !== "vip") || price.tolls ? [[null, "From the toll tables"]] : []),
            ...(price.meet ? [[cls === "sprinter" ? "extra.meet-sprinter" : "extra.meet", ""]] : []),
            ...(price.stops ? [["extra.stop", ""]] : []),
            ...(price.seats ? [["extra.seat", ""]] : []),
            ...R.DOG_SIZES.filter((size) => price.dogCents[size]).map((size) => [`extra.dog-${size}`, ""]),
          ];
          assert.deepEqual(rest, expected, at);
          if (cls === "vip") assert.equal(price.tolls, 0, at);
          checked += 1;
        }
      }
    }
    assert.ok(checked > 1000, `${checked}`);
  });

  await test(named("the fee note follows what the fee moves: changing the service fee moves a fixed leg by at most a cent of rounding and moves every leg priced by distance or by the hour"), async () => {
    const fee = P.tablesOf({ ...P.FACTORY_BOOK, "rule.fee": 1500 });
    const base = P.tablesOf(P.FACTORY_BOOK);
    for (const [trip, made] of ALL.filter(([, entry], i) => i % 3 === 0)) {
      for (const [cls, vehicle] of cars(made)) {
        const found = priced(base, made, cls, vehicle);
        if (!found) continue;
        const after = priced(fee, made, cls, vehicle);
        found.basis.forEach((item, i) => {
          const was = made.trip_type === "hour" ? found.price.fare + found.price.fee : found.price.legs[i].total;
          const now = made.trip_type === "hour" ? after.price.fare + after.price.fee : after.price.legs[i].total;
          if (item.fixed) assert.ok(Math.abs(now - was) <= 1, `${trip} ${cls} ${vehicle} ${item.basis} ${was} ${now}`);
          else assert.ok(now > was + 1, `${trip} ${cls} ${vehicle} ${item.basis} ${was} ${now}`);
        });
      }
    }
  });

  await test(named("with the starting prices Times Square to JFK in an Executive Sedan is your own price, and Times Square to LaGuardia offers a Manhattan price"), async () => {
    const [, jfk] = ALL.find(([name]) => name === `Times Square to JFK on ${DATES[0]}`);
    const [, lga] = ALL.find(([name]) => name === `Times Square to LaGuardia on ${DATES[0]}`);
    const own = withTables(FACTORY, () => T.legBasis({ ...jfk, class: "sedan", vehicle: "" }, "sedan"));
    assert.deepEqual(own.map((item) => [item.basis, item.key, item.total, item.offers]), [["own-airport", "air.sedan.jfk", 17000, []]]);
    const open = withTables(FACTORY, () => T.legBasis({ ...lga, class: "sedan", vehicle: "" }, "sedan"));
    assert.deepEqual(open[0].offers, [{ kind: "manhattan", key: "air.sedan.lga", airport: "lga" }]);
  });

  await test(named("with the starting prices Times Square and Brooklyn to Westchester are your own prices for the five car classes, a Sprinter at Westchester is priced by distance, and with the Westchester price cleared both offer it again"), async () => {
    const at = (name) => ALL.find(([trip]) => trip === `${name} on ${DATES[0]}`)[1];
    const table = P.tablesOf(P.FACTORY_BOOK);
    for (const name of ["Times Square to Westchester", "Brooklyn to Westchester"]) {
      const made = at(name);
      const own = ["sedan", "suv", "premium", "first"].map((cls) => withTables(table, () => T.legBasis({ ...made, class: cls, vehicle: "" }, cls)).map((item) => [item.basis, item.key, item.total]));
      assert.deepEqual(own, [[["own-airport", "air.sedan.hpn", 25000]], [["own-airport", "air.suv.hpn", 29000]], [["own-airport", "air.premium.hpn", 32500]], [["own-airport", "air.first.hpn", 42000]]], name);
      assert.deepEqual(withTables(table, () => T.legBasis({ ...made, class: "electric", vehicle: "" }, "electric")).map((item) => [item.basis, item.key, item.total]), [["city-airport", "nyc.electric.hpn", 35000]], name);
      for (const vehicle of SPRINTERS) {
        const floored = made.legs[0].ride && withTables(table, () => T.distanceParts(vehicle, made.legs[0].ride.tenths, made.legs[0].ride.minutes).floor);
        assert.deepEqual(withTables(table, () => T.legBasis({ ...made, class: "sprinter", vehicle }, vehicle)).map((item) => [item.basis, item.key]), [[floored ? "lowest-fare" : "distance", `long.${vehicle}`]], `${name} ${vehicle}`);
      }
      const cleared = withTables(P.tablesOf({ ...P.FACTORY_BOOK, "air.sedan.hpn": null }), () => T.legBasis({ ...made, class: "sedan", vehicle: "" }, "sedan"));
      assert.deepEqual(cleared[0].offers, [{ kind: "manhattan", key: "air.sedan.hpn", airport: "hpn" }], name);
    }
  });
}

const { pricingDay } = await import("../api/_prices.mjs");
const peakDay = pricingDay(new Date(Date.now() + 40 * 86400000));
await suite(new URL("../api/", import.meta.url), (name) => name);
const dir = mkdtempSync(join(tmpdir(), "nlr-price-check-peak-"));
try {
  const api = fileURLToPath(new URL("../api/", import.meta.url));
  for (const name of readdirSync(api).filter((file) => file.endsWith(".mjs"))) cpSync(join(api, name), join(dir, name));
  const rates = readFileSync(join(dir, "_rates.mjs"), "utf8");
  const set = rates.replace("export const PEAK_START_DATE = null;", `export const PEAK_START_DATE = ${JSON.stringify(peakDay)};`).replace("export const PEAK_END_DATE = null;", `export const PEAK_END_DATE = ${JSON.stringify(peakDay)};`);
  assert.ok(set.includes(`export const PEAK_START_DATE = ${JSON.stringify(peakDay)};`) && set.includes(`export const PEAK_END_DATE = ${JSON.stringify(peakDay)};`), "the copy has the peak date");
  writeFileSync(join(dir, "_rates.mjs"), set);
  await suite(pathToFileURL(`${dir}/`), (name) => `${name}, on a copy of api/ with ${peakDay} as a peak date`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}

if (failures) {
  console.error(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log("\nAll price-check tests passed");
process.exit(0);
