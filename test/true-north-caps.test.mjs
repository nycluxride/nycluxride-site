import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { readInput, readSettings, resolveTrip, checkTrip, priceTrip, northCap, hamptonsTrip, nycToUtc } from "../api/_trip.mjs";
import * as RATES from "../api/_rates.mjs";
import { localById } from "../api/_places.mjs";
import { routeKey, freeKey, signRoute } from "../api/_ticket.mjs";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const NOW = new Date("2026-11-30T16:00:00.000Z");
const ON = readSettings({ PAYMENTS_ENABLED: "true" });
const BEFORE = "2026-12-09";
const AFTER = "2026-12-10";
const ALL_IN = ["sedan", "suv", "premium", "first"];
const START = { sedan: 135, suv: 155, premium: 185, first: 235 };
const NEAR = { sedan: 2.5, suv: 3, premium: 3.25, first: 4.5 };
const FAR = { sedan: 4.5, suv: 4.75, premium: 5.5, first: 6.5 };
const OWNER_BOSTON = { suv: 87037, premium: 100061, first: 124045, sedan: 78000 };
const LONG = JSON.parse(readFileSync(join(ROOT, "test/fixtures/true-north-long.json"), "utf8"));
const SHORT = JSON.parse(readFileSync(join(ROOT, "test/fixtures/true-north-rows.json"), "utf8"));
const TIMES_SQUARE = "1535 Broadway, New York, NY 10036";
const BOSTON = "1 Beacon St, Boston, MA 02108";

const tn = (cls, tenths, states) => {
  const at = Math.max(tenths, 20) / 10;
  const home = states.some((s) => ["NY", "NJ", "CT"].includes(s));
  const near = home ? Math.min(at, 40) - 2 : 0;
  const far = home ? Math.max(at - 40, 0) : at - 2;
  return Math.round(100 * START[cls] + (100 * NEAR[cls] * near * 10 + 100 * FAR[cls] * far * 10) / 10) + (states.includes("NY") && states.includes("NJ") ? 2000 : 0);
};
const less = (date) => (date >= AFTER ? 500 : 1000);
const hamptons = (total) => Math.round((total * Math.round(RATES.ALL_IN_HAMPTONS_FACTOR * 100000)) / 100000);

const PLACES = {
  "30th Street Station": "2955 Market St, Philadelphia, PA 19104",
  "Atlantic Aviation TEB": { id: "teb-atlantic" },
  "Barclays Center": "620 Atlantic Ave, Brooklyn, NY 11217",
  "Borough Hall": "209 Joralemon St, Brooklyn, NY 11201",
  "Bradley International Airport (BDL)": "Bradley International Airport (BDL), Schoephoester Rd, Windsor Locks, CT 06096",
  Bridgehampton: "2400 Montauk Hwy, Bridgehampton, NY 11932",
  "Brooklyn Borough Hall": "209 Joralemon St, Brooklyn, NY 11201",
  "Brooklyn Heights": "100 Montague St, Brooklyn, NY 11201",
  "Brooklyn Heights Promenade": "Brooklyn Heights Promenade, Brooklyn, NY 11201",
  "Brooklyn Heights Promenade area": "Brooklyn Heights Promenade, Brooklyn, NY 11201",
  "Brooklyn Marriott": "333 Adams St, Brooklyn, NY 11201",
  "Center City": "1500 Market St, Philadelphia, PA 19102",
  DUMBO: "55 Water St, Brooklyn, NY 11201",
  "Downtown Brooklyn": "1 MetroTech Center, Brooklyn, NY 11201",
  "Downtown Brooklyn, Barclays Center": "620 Atlantic Ave, Brooklyn, NY 11217",
  EWR: { id: "ewr" },
  "EWR Terminal A": { id: "ewr-ta" },
  "EWR Terminal B": { id: "ewr-tb" },
  "EWR Terminal C": { id: "ewr-tc" },
  "East Hampton village": "55 Main St, East Hampton, NY 11937",
  "Exchange Place, Jersey City": "30 Hudson St, Jersey City, NJ 07302",
  "Grand Central": "89 E 42nd St, New York, NY 10017",
  "Grand Central, Midtown": "89 E 42nd St, New York, NY 10017",
  "Greenwich station": "1 Railroad Ave, Greenwich, CT 06830",
  "Greenwich, Connecticut": "10 Elm St, Greenwich, CT 06830",
  HPN: { id: "hpn" },
  "Herald Square": "151 W 34th St, New York, NY 10001",
  "Hoboken Terminal": "1 Hudson Pl, Hoboken, NJ 07030",
  JFK: { id: "jfk" },
  "JFK Terminal 4": { id: "jfk-t4" },
  "King of Prussia Mall": "160 N Gulph Rd, King of Prussia, PA 19406",
  LGA: { id: "lga" },
  "LGA Terminal B": { id: "lga-tb" },
  "LaGuardia Airport": { id: "lga" },
  "LaGuardia Terminal B": { id: "lga-tb" },
  "Lower Manhattan": "100 Broadway, New York, NY 10005",
  "Lower Manhattan, One World Trade Center": "285 Fulton St, New York, NY 10007",
  Montauk: "742 Montauk Hwy, Montauk, NY 11954",
  "Newark Liberty Airport": { id: "ewr" },
  "One World Trade Center": "285 Fulton St, New York, NY 10007",
  "One World Trade Center, Lower Manhattan": "285 Fulton St, New York, NY 10007",
  PHL: "Philadelphia International Airport (PHL), 8000 Essington Ave, Philadelphia, PA 19153",
  "Penn Station New York": "8th Ave and W 31st St, New York, NY 10001",
  "Pennsylvania Convention Center": "1101 Arch St, Philadelphia, PA 19107",
  "Sag Harbor": "45 Main St, Sag Harbor, NY 11963",
  Scarsdale: "2 Popham Rd, Scarsdale, NY 10583",
  "Signature TEB East": { id: "teb-sig-east" },
  "Southampton village": "23 Main St, Southampton, NY 11968",
  "Stamford Transportation Center": "30 Station Pl, Stamford, CT 06902",
  "Stamford, Connecticut": "888 Washington Blvd, Stamford, CT 06901",
  "Times Square": TIMES_SQUARE,
  "Upper East Side": "1000 5th Ave, New York, NY 10028",
  "Upper East Side, The Met": "1000 5th Ave, New York, NY 10028",
  "Upper East Side, The Met,": "1000 5th Ave, New York, NY 10028",
  "Wall Street": "11 Wall St, New York, NY 10005",
  "Westport station": "1 Railroad Pl, Westport, CT 06880",
  Williamsburg: "277 Bedford Ave, Brooklyn, NY 11211",
};
const AIRPORTS = ["jfk", "lga", "ewr", "teb"];
const endFields = (name, place) => {
  if (AIRPORTS.includes(place)) return { [`${name}_text`]: localById(place).label, [`${name}_id`]: place };
  if (typeof place === "string") return { [`${name}_text`]: place };
  return { [`${name}_text`]: localById(place.id).label, [`${name}_id`]: place.id };
};
const book = async (from, to, date, rides, extra = {}) => {
  const trip = await resolveTrip(readInput({ trip_type: "one", ...endFields("from", from), ...endFields("to", to), date, time: "10:00", passengers: "2", class: "sedan", tip: "0", action: "pay", ...extra }), { now: NOW });
  assert.deepEqual(checkTrip(trip, NOW, ON).kind, "price", JSON.stringify([from, to]));
  return { ...trip, legs: trip.legs.map((item, i) => ({ ...item, ride: rides[i] })) };
};
const ride = (tenths, extra = 0) => ({ tenths: tenths + extra, minutes: Math.round(tenths / 8), free: tenths, tolls: 0 });

process.env.GOOGLE_MOCK = "true";

let failures = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    console.error(`  FAIL ${name}\n       ${String(err.stack || err.message).split("\n").slice(0, 12).join("\n       ")}`);
  }
}

const milesOf = ({ states, miles, printed }) => {
  let tenths = miles === null ? 5000 : Math.round(miles * 10);
  while (ALL_IN.some((cls, i) => printed[i] !== null && tn(cls, tenths, states) > printed[i] * 100)) tenths--;
  return tenths;
};

await test("TRUE_NORTH_CAPS holds, for each long trip True North prints, its printed price where it prints the class and its own terms at its own miles where it does not: the miles it prints, or where it prints none the longest tenth of a mile inside every price it prints, never above any printed price", () => {
  assert.deepEqual(LONG.classes, ALL_IN);
  assert.equal(LONG.rows.length, 9);
  assert.deepEqual(Object.keys(RATES.TRUE_NORTH_CAPS), ["logan", "boston", "washington", "philadelphia-30th", "philadelphia", "philadelphia-newark", "atlantic-city", "king-of-prussia", "bradley"]);
  const want = {};
  for (const row of LONG.rows) {
    const tenths = milesOf(row);
    want[row.cap] = Object.fromEntries(ALL_IN.map((cls, i) => [cls, row.printed[i] === null ? tn(cls, tenths, row.states) : row.printed[i] * 100]));
    ALL_IN.forEach((cls, i) => row.printed[i] !== null && assert.ok(tn(cls, tenths, row.states) <= row.printed[i] * 100, `${row.route} ${cls}`));
  }
  assert.deepEqual(Object.fromEntries(Object.entries(RATES.TRUE_NORTH_CAPS).map(([name, cap]) => [name, cap.totals])), want);
  assert.deepEqual(Object.fromEntries(LONG.rows.map((row) => [row.cap, milesOf(row) / 10])), { boston: 211.5, logan: 215.1, washington: 226.5, "philadelphia-30th": 97.3, philadelphia: 95.5, "philadelphia-newark": 82.7, "atlantic-city": 127.9, "king-of-prussia": 106.3, bradley: 125.8 });
  for (const [name, cap] of Object.entries(RATES.TRUE_NORTH_CAPS)) assert.deepEqual(cap.from, name === "philadelphia-newark" ? ["ewr"] : ["manhattan"], name);
  assert.deepEqual(Object.values(RATES.TRUE_NORTH_CAPS).map((cap) => [cap.state, cap.towns, cap.zips]), [["MA", [], ["02128"]], ["MA", ["Boston"], []], ["DC", ["Washington"], []], ["PA", [], ["19104"]], ["PA", ["Philadelphia"], []], ["PA", ["Philadelphia"], []], ["NJ", ["Atlantic City"], ["08401"]], ["PA", ["King of Prussia"], ["19406"]], ["CT", [], ["06096"]]]);
});

await test("every long trip True North prints costs no more than its printed price minus $10 before December 10 and minus $5 from December 10, in each of the four all-in classes, both ways, at True North's miles, at 1%, 5% and 40 miles more, and at 10% fewer miles, where the price is True North's terms on the ride's own miles", async () => {
  let capped = 0;
  for (const row of LONG.rows) {
    const from = row.from;
    const to = row.to;
    const base = milesOf(row);
    for (const [a, b] of [[from, to], [to, from]]) {
      for (const tenths of [base, Math.round(base * 1.01), Math.round(base * 1.05), base + 400, Math.round(base * 0.9)]) {
        for (const date of [BEFORE, AFTER]) {
          const trip = await book(a, b, date, [ride(tenths, 35)]);
          for (const [i, cls] of ALL_IN.entries()) {
            const price = priceTrip({ ...trip, class: cls }, ON);
            const cap = RATES.TRUE_NORTH_CAPS[row.cap].totals[cls] - less(date);
            const own = row.cap === "boston" || row.cap === "logan" ? (tenths <= 2600 ? OWNER_BOSTON[cls] : null) : null;
            const route = tn(cls, tenths, row.states) - less(date);
            const want = Math.min(cap, own === null ? route : date >= AFTER ? Math.max(own, route) : Math.min(own, route));
            assert.equal(price.total, want, `${row.route} ${a === from ? "" : "reverse "}${cls} ${tenths} ${date}`);
            assert.ok(price.total <= cap, `${row.route} ${cls} ${tenths} ${date}`);
            if (row.printed[i] !== null) assert.ok(price.total <= row.printed[i] * 100 - less(date), `${row.route} ${cls} ${tenths} ${date}: ${price.total} against ${row.printed[i]} printed`);
            assert.deepEqual([price.fare + price.fee + price.tolls, price.tolls], [price.total, 0]);
            if (price.total === cap && route > cap) capped++;
          }
        }
      }
    }
  }
  assert.ok(capped >= 150, `${capped} prices held at the cap`);
});

await test("the Executive Sedan from Times Square to Boston is at most $998.00 from December 10, True North's printed $1,003 minus $5, also at 215 and 260 traffic-free miles, and the owner's $780.00 before December 10", async () => {
  for (const tenths of [2150, 2600]) {
    assert.equal(priceTrip(await book(TIMES_SQUARE, BOSTON, AFTER, [ride(tenths)]), ON).total, 99800, `${tenths}`);
    assert.equal(priceTrip(await book(TIMES_SQUARE, BOSTON, BEFORE, [ride(tenths)]), ON).total, 78000, `${tenths}`);
  }
  assert.equal(priceTrip(await book(TIMES_SQUARE, BOSTON, AFTER, [ride(2100)]), ON).total, tn("sedan", 2100, ["NY", "MA"]) - 500, "at 210 miles True North's terms minus $5, under the cap");
  assert.equal(priceTrip({ ...(await book(TIMES_SQUARE, BOSTON, AFTER, [ride(2150)])), class: "suv" }, ON).total, 107900, "the Business SUV at True North's printed $1,084 minus $5");
});

await test("a round trip prices each way by its own date: out on December 9 at the cap minus $10, back on December 10 at the cap minus $5, and with a stop the cap does not apply", async () => {
  const both = await book(TIMES_SQUARE, "50 Massachusetts Ave NE, Washington, DC 20002", BEFORE, [ride(2400), ride(2400)], { return: "1", return_date: AFTER, return_time: "18:00" });
  for (const cls of ALL_IN) {
    const cap = RATES.TRUE_NORTH_CAPS.washington.totals[cls];
    const price = priceTrip({ ...both, class: cls }, ON);
    assert.deepEqual(price.legs.map((leg) => leg.total), [cap - 1000, cap - 500], cls);
    assert.deepEqual([northCap(both, both.legs[0], cls), northCap(both, both.legs[1], cls)], [cap - 1000, cap - 500], cls);
  }
  const stopped = await book(TIMES_SQUARE, BOSTON, AFTER, [ride(2200)], { stop1_text: "200 Park Ave, New York, NY 10166" });
  assert.equal(northCap(stopped, stopped.legs[0], "sedan"), null);
  assert.equal(priceTrip(stopped, ON).total, tn("sedan", 2200, ["NY", "MA"]) - 500 + RATES.STOP_FEE_CENTS, "a trip with a stop pays the whole route and the stop fee");
});

await test("the caps hold only the four all-in classes and only from Manhattan, where True North's Times Square trips start (from Newark for Philadelphia): Electric Class and the Sprinters, Philadelphia to Boston, Newark to Boston, Jersey City to Washington, Brooklyn to Boston and JFK to Philadelphia keep their own prices", async () => {
  const boston = await book(TIMES_SQUARE, BOSTON, AFTER, [ride(2400)]);
  assert.equal(northCap(boston, boston.legs[0], "electric"), null);
  assert.equal(northCap(boston, boston.legs[0], "sprinter-executive"), null);
  for (const [from, to, states] of [["1500 Market St, Philadelphia, PA 19102", BOSTON, ["PA", "MA"]], ["ewr", BOSTON, ["NJ", "MA"]], ["30 Hudson St, Jersey City, NJ 07302", "50 Massachusetts Ave NE, Washington, DC 20002", ["NJ", "DC"]], ["jfk", "1500 Market St, Philadelphia, PA 19102", ["NY", "PA"]], ["277 Bedford Ave, Brooklyn, NY 11211", BOSTON, ["NY", "MA"]]]) {
    const tenths = to === BOSTON && from.includes("Brooklyn") ? 2300 : 2400;
    const trip = await book(from, to, AFTER, [ride(tenths)]);
    for (const cls of ALL_IN) {
      const want = from.includes("Brooklyn") ? Math.max(OWNER_BOSTON[cls], tn(cls, tenths, states) - 500) : tn(cls, tenths, states) - 500;
      assert.ok(want > (RATES.TRUE_NORTH_CAPS[to === BOSTON ? "boston" : to.includes("Philadelphia") ? "philadelphia" : "washington"].totals[cls] - 500), `${from} ${to} ${cls} is above the cap`);
      assert.equal(priceTrip({ ...trip, class: cls }, ON).total, want, `${from} ${to} ${cls}`);
    }
  }
  const newark = await book("ewr", "1500 Market St, Philadelphia, PA 19102", BEFORE, [ride(900)]);
  assert.equal(priceTrip(newark, ON).total, RATES.TRUE_NORTH_CAPS["philadelphia-newark"].totals.sedan - 1000, "Newark to Center City at the printed Center City to Newark price minus $10");
});

await test("an airport in a capped city keeps its own price unless True North prints it: Philadelphia airport from Times Square is True North's terms on its miles, Logan is held at True North's Logan price", async () => {
  const phl = await book(TIMES_SQUARE, "Philadelphia International Airport (PHL), 8000 Essington Ave, Philadelphia, PA 19153", AFTER, [ride(1040)]);
  const logan = await book(TIMES_SQUARE, "Boston Logan International Airport (BOS), East Boston, MA 02128", AFTER, [ride(2200)]);
  for (const cls of ALL_IN) {
    assert.deepEqual([northCap(phl, phl.legs[0], cls), priceTrip({ ...phl, class: cls }, ON).total], [null, tn(cls, 1040, ["NY", "PA"]) - 500], cls);
    assert.equal(priceTrip({ ...logan, class: cls }, ON).total, RATES.TRUE_NORTH_CAPS.logan.totals[cls] - 500, cls);
  }
});

await test("every printed short True North route, 74 routes and 296 prices, booked through the real code at True North's own miles on December 9 and December 10 costs True North's terms minus the discount in force or less, and within $1 of the printed whole-dollar price minus the discount, except the Hamptons rows, which keep the owner's Hamptons factor. True North's own price is its terms at its miles, printed to the dollar, so an owner's number may reach the printed price minus the discount", async () => {
  assert.equal(SHORT.rows.length, 74);
  let exact = 0;
  let lower = 0;
  let hamptonsRows = 0;
  for (const { route, from, to, miles, printed } of SHORT.rows) {
    const [a, b] = route.split(" to ");
    assert.ok(Object.hasOwn(PLACES, a) && Object.hasOwn(PLACES, b), route);
    const tenths = Math.round(miles * 10);
    for (const date of [BEFORE, AFTER]) {
      const trip = await book(PLACES[a], PLACES[b], date, [ride(tenths, 25)]);
      if (hamptonsTrip(trip)) hamptonsRows++;
      for (const [i, cls] of ALL_IN.entries()) {
        const price = priceTrip({ ...trip, class: cls }, ON);
        const terms = tn(cls, tenths, [from, to]) - less(date);
        if (hamptonsTrip(trip)) {
          assert.equal(price.total, hamptons(terms), `${route} ${cls} ${date}`);
          continue;
        }
        assert.ok(price.total <= Math.max(terms, printed[i] * 100 - less(date)), `${route} ${cls} ${date}: ${price.total} against ${terms}`);
        assert.ok(price.total <= printed[i] * 100 - less(date) + 100, `${route} ${cls} ${date}: ${price.total} against ${printed[i]} printed`);
        if (price.total === terms) exact++;
        else lower++;
      }
    }
  }
  assert.equal(hamptonsRows, 18, "9 Hamptons routes on 2 dates");
  assert.ok(exact >= 400 && lower >= 20, `${exact} at True North's terms, ${lower} lower`);
});

await test("the booking path from a route token: Times Square to Boston on December 10 at 215 traffic-free miles shows $998.00 in the Executive Sedan through resolveTrip and the signed route", async () => {
  {
    const route = signRoute([[routeKey({ address: TIMES_SQUARE }, { address: BOSTON }, nycToUtc(AFTER, "10:00").toISOString()), 2190, 240, 0], [freeKey([{ address: TIMES_SQUARE }, { address: BOSTON }]), 2150, 230]], NOW);
    const trip = await resolveTrip(readInput({ trip_type: "one", from_text: TIMES_SQUARE, to_text: BOSTON, date: AFTER, time: "10:00", passengers: "2", class: "sedan", tip: "0", action: "pay", route }), { now: NOW });
    assert.deepEqual([trip.legs[0].ride.tenths, trip.legs[0].ride.free], [2190, 2150]);
    assert.deepEqual(ALL_IN.map((cls) => priceTrip({ ...trip, class: cls }, ON).total), ALL_IN.map((cls) => RATES.TRUE_NORTH_CAPS.boston.totals[cls] - 500));
  }
});

if (failures) {
  console.error(`\n${failures} True North cap test(s) failed`);
  process.exit(1);
}
console.log("\nAll True North cap tests passed");
