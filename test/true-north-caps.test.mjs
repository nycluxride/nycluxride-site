import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { readInput, readSettings, resolveTrip, checkTrip, priceTrip, northCap, hamptonsTrip, nycToUtc, receipt } from "../api/_trip.mjs";
import { sessionParams, metadataFor } from "../api/_stripe.mjs";
import * as RATES from "../api/_rates.mjs";
import { localById } from "../api/_places.mjs";
import { routeKey, freeKey, signRoute, signTicket, verifyTicket, placeProof, TICKET } from "../api/_ticket.mjs";
import { POST as placesPost } from "../api/places.mjs";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const NOW = new Date("2026-11-30T16:00:00.000Z");
const ON = readSettings({ PAYMENTS_ENABLED: "true" });
const BEFORE = "2026-12-09";
const LATER = ["2026-12-10", "2026-12-23", "2026-12-31", "2027-06-01"];
const DATES = [BEFORE, ...LATER];
const ALL_IN = ["sedan", "suv", "premium", "first"];
const START = { sedan: 135, suv: 155, premium: 185, first: 235 };
const NEAR = { sedan: 2.5, suv: 3, premium: 3.25, first: 4.5 };
const FAR = { sedan: 4.5, suv: 4.75, premium: 5.5, first: 6.5 };
const OWNER_BOSTON = { suv: 87037, premium: 100061, first: 124045, sedan: 78000 };
const LONG = JSON.parse(readFileSync(join(ROOT, "test/fixtures/true-north-long.json"), "utf8"));
const SHORT = JSON.parse(readFileSync(join(ROOT, "test/fixtures/true-north-rows.json"), "utf8"));
const AREAS = JSON.parse(readFileSync(join(ROOT, "test/fixtures/true-north-areas.json"), "utf8"));
const TIMES_SQUARE = "1535 Broadway, New York, NY 10036";
const BOSTON = "1 Beacon St, Boston, MA 02108";

const tn = (cls, tenths, states) => {
  const at = Math.max(tenths, 20);
  const home = states.some((s) => ["NY", "NJ", "CT"].includes(s));
  const near = home ? Math.min(at, 400) - 20 : 0;
  const far = home ? Math.max(at - 400, 0) : at - 20;
  return 100 * START[cls] + Math.round((Math.round(100 * NEAR[cls]) * near + Math.round(100 * FAR[cls]) * far) / 10) + (states.includes("NY") && states.includes("NJ") ? 2000 : 0);
};
const LESS = 1000;
const WITHIN = { "philadelphia-30th": ["philadelphia"], "ewr-jersey-city-07305": ["ewr-jersey-city"], "ewr-jersey-city-07306": ["ewr-jersey-city"], "ewr-jersey-city-07310": ["ewr-jersey-city"] };
const capTotal = (name, cls) => Math.min(...[name, ...(WITHIN[name] || [])].map((each) => RATES.TRUE_NORTH_CAPS[each].totals[cls]));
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
const ownFlat = (trip, cls) => {
  const [airport, other] = trip.trip_type === "one" && trip.legs.length === 1 ? [trip.legs[0].from, trip.legs[0].to].sort() : [];
  return other === "manhattan" && Object.hasOwn(RATES.OWNER_FLATS, cls) && Object.hasOwn(RATES.OWNER_FLATS[cls], airport) ? RATES.OWNER_FLATS[cls][airport] : 0;
};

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

const cents = (dollars) => Math.round(dollars * 100);
const milesOf = ({ states, miles, printed }) => {
  let tenths = miles === null ? 5000 : Math.round(miles * 10);
  while (ALL_IN.some((cls, i) => printed[i] !== null && tn(cls, tenths, states) > cents(printed[i]))) tenths--;
  return tenths;
};

await test("TRUE_NORTH_CAPS holds, for each long trip True North prints, its printed price where it prints the class and its own terms at its own miles where it does not: the miles it prints, or where it prints none the longest tenth of a mile inside every price it prints, never above any printed price", () => {
  assert.deepEqual(LONG.classes, ALL_IN);
  assert.equal(LONG.rows.length, 9);
  assert.deepEqual(Object.keys(RATES.TRUE_NORTH_CAPS).slice(0, 9), ["logan", "boston", "washington", "philadelphia-30th", "philadelphia", "philadelphia-newark", "atlantic-city", "king-of-prussia", "bradley"]);
  const want = {};
  for (const row of LONG.rows) {
    const tenths = milesOf(row);
    want[row.cap] = Object.fromEntries(ALL_IN.map((cls, i) => [cls, row.printed[i] === null ? tn(cls, tenths, row.states) : row.printed[i] * 100]));
    ALL_IN.forEach((cls, i) => row.printed[i] !== null && assert.ok(tn(cls, tenths, row.states) <= row.printed[i] * 100, `${row.route} ${cls}`));
  }
  assert.deepEqual(Object.fromEntries(Object.entries(RATES.TRUE_NORTH_CAPS).slice(0, 9).map(([name, cap]) => [name, cap.totals])), want);
  assert.deepEqual(Object.fromEntries(LONG.rows.map((row) => [row.cap, milesOf(row) / 10])), { boston: 211.5, logan: 215.1, washington: 226.5, "philadelphia-30th": 97.3, philadelphia: 95.5, "philadelphia-newark": 82.7, "atlantic-city": 127.9, "king-of-prussia": 106.3, bradley: 125.8 });
  const long = Object.entries(RATES.TRUE_NORTH_CAPS).slice(0, 9);
  for (const [name, cap] of long) assert.equal(cap.from, name === "philadelphia-newark" ? "ewr" : "manhattan", name);
  assert.deepEqual([RATES.TRUE_NORTH_AREAS.manhattan, RATES.TRUE_NORTH_AREAS.ewr], [{ zones: ["manhattan"] }, { zones: ["ewr"] }]);
  assert.deepEqual(long.map(([, cap]) => [RATES.TRUE_NORTH_AREAS[cap.to].state, RATES.TRUE_NORTH_AREAS[cap.to].towns]), [["MA", []], ["MA", ["Boston"]], ["DC", ["Washington"]], ["PA", []], ["PA", ["Philadelphia"]], ["PA", ["Philadelphia"]], ["NJ", ["Atlantic City"]], ["PA", ["King of Prussia"]], ["CT", []]]);
  assert.deepEqual(long.filter(([name]) => !["boston", "washington", "philadelphia", "philadelphia-newark"].includes(name)).map(([, cap]) => RATES.TRUE_NORTH_AREAS[cap.to].zips), [["02128"], ["19104"], ["08401"], ["19406"], ["06096"]]);
  for (const [town, given, left] of [["boston", ["02108", "02111", "02116", "02215"], ["02128", "02138", "02139"]], ["washington", ["20001", "20002", "20004", "20024", "20037"], ["20601", "20814", "22202"]], ["philadelphia", ["19102", "19103", "19104", "19107", "19147", "19154"], ["19153", "19113", "19406", "08102"]]]) {
    for (const zip of given) assert.ok(RATES.TRUE_NORTH_AREAS[town].zips.includes(zip), `${town} ${zip}`);
    for (const zip of left) assert.ok(!RATES.TRUE_NORTH_AREAS[town].zips.includes(zip), `${town} leaves out ${zip}`);
  }
});

await test("every long trip True North prints costs no more than its printed price minus $10 on December 9, 10, 23 and 31 and on June 1, 2027, in each of the four all-in classes, both ways, at True North's miles, at 1%, 5% and 15 miles more, and at 10% fewer miles, where the price is True North's terms on the ride's own miles, and past its entry's mileage limit it keeps its own price", async () => {
  let capped = 0;
  let past = 0;
  for (const row of LONG.rows) {
    const from = row.from;
    const to = row.to;
    const base = milesOf(row);
    for (const [a, b] of [[from, to], [to, from]]) {
      const limit = RATES.TRUE_NORTH_CAPS[row.cap].miles * 10;
      for (const tenths of [base, Math.round(base * 1.01), Math.round(base * 1.05), base + 150, Math.round(base * 0.9), limit + 1]) {
        for (const date of DATES) {
          const trip = await book(a, b, date, [ride(tenths, 35)]);
          for (const [i, cls] of ALL_IN.entries()) {
            const price = priceTrip({ ...trip, class: cls }, ON);
            const own = row.cap === "boston" || row.cap === "logan" ? (tenths <= 2600 ? OWNER_BOSTON[cls] : null) : null;
            const route = tn(cls, tenths, row.states) - LESS;
            const kept = own === null ? route : Math.min(own, route);
            if (tenths > limit) {
              assert.deepEqual([northCap(trip, trip.legs[0], cls), price.total], [null, kept], `${row.route} ${cls} ${tenths} ${date} past the limit`);
              past++;
              continue;
            }
            const cap = capTotal(row.cap, cls) - LESS;
            const want = Math.min(cap, kept);
            assert.equal(price.total, want, `${row.route} ${a === from ? "" : "reverse "}${cls} ${tenths} ${date}`);
            assert.ok(price.total <= cap, `${row.route} ${cls} ${tenths} ${date}`);
            if (row.printed[i] !== null) assert.ok(price.total <= row.printed[i] * 100 - LESS, `${row.route} ${cls} ${tenths} ${date}: ${price.total} against ${row.printed[i]} printed`);
            assert.deepEqual([price.fare + price.fee + price.tolls, price.tolls], [price.total, 0]);
            if (price.total === cap && route > cap) capped++;
          }
        }
      }
    }
  }
  assert.ok(capped >= 150, `${capped} prices held at the cap`);
  assert.equal(past, 9 * 2 * DATES.length * 4);
});

await test("the Executive Sedan from Times Square to Boston is the owner's $780.00 on every date, at 210, 215 and 260 traffic-free miles, never True North's printed $1,003 minus $10, and the Business SUV the owner's $870.37", async () => {
  for (const date of DATES) {
    for (const tenths of [2100, 2150, 2600]) assert.equal(priceTrip(await book(TIMES_SQUARE, BOSTON, date, [ride(tenths)]), ON).total, 78000, `${tenths} ${date}`);
    assert.equal(priceTrip({ ...(await book(TIMES_SQUARE, BOSTON, date, [ride(2150)])), class: "suv" }, ON).total, 87037, `the Business SUV ${date}`);
  }
  assert.ok(tn("sedan", 2100, ["NY", "MA"]) - LESS > 78000, "at 210 miles True North's terms minus $10 are above the owner's $780");
});

await test("a round trip out on December 9 and back on December 10, 23 or 31 or in June 2027 pays the cap minus $10 both ways, and with a stop the cap does not apply", async () => {
  for (const back of LATER) {
    const both = await book(TIMES_SQUARE, "50 Massachusetts Ave NE, Washington, DC 20002", BEFORE, [ride(2400), ride(2400)], { return: "1", return_date: back, return_time: "18:00" });
    for (const cls of ALL_IN) {
      const cap = RATES.TRUE_NORTH_CAPS.washington.totals[cls];
      const price = priceTrip({ ...both, class: cls }, ON);
      assert.deepEqual(price.legs.map((leg) => leg.total), [cap - 1000, cap - 1000], `${cls} ${back}`);
      assert.deepEqual([northCap(both, both.legs[0], cls), northCap(both, both.legs[1], cls)], [cap - 1000, cap - 1000], `${cls} ${back}`);
    }
    const stopped = await book(TIMES_SQUARE, BOSTON, back, [ride(2200)], { stop1_text: "200 Park Ave, New York, NY 10166" });
    assert.equal(northCap(stopped, stopped.legs[0], "sedan"), null);
    assert.equal(priceTrip(stopped, ON).total, tn("sedan", 2200, ["NY", "MA"]) - 1000 + RATES.STOP_FEE_CENTS, `${back}: a trip with a stop pays the whole route and the stop fee`);
  }
});

await test("the caps hold only the four all-in classes and only from Manhattan, where True North's Times Square trips start (from Newark for Philadelphia): Electric Class and the Sprinters, Philadelphia to Boston, Newark to Boston, Jersey City to Washington, Brooklyn to Boston and JFK to Philadelphia keep their own prices", async () => {
  for (const date of DATES) {
    const boston = await book(TIMES_SQUARE, BOSTON, date, [ride(2400)]);
    assert.equal(northCap(boston, boston.legs[0], "electric"), null);
    assert.equal(northCap(boston, boston.legs[0], "sprinter-executive"), null);
    for (const [from, to, states] of [["1500 Market St, Philadelphia, PA 19102", BOSTON, ["PA", "MA"]], ["ewr", BOSTON, ["NJ", "MA"]], ["30 Hudson St, Jersey City, NJ 07302", "50 Massachusetts Ave NE, Washington, DC 20002", ["NJ", "DC"]], ["jfk", "1500 Market St, Philadelphia, PA 19102", ["NY", "PA"]], ["277 Bedford Ave, Brooklyn, NY 11211", BOSTON, ["NY", "MA"]]]) {
      const tenths = to === BOSTON && from.includes("Brooklyn") ? 2300 : 2400;
      const trip = await book(from, to, date, [ride(tenths)]);
      for (const cls of ALL_IN) {
        const cap = RATES.TRUE_NORTH_CAPS[to === BOSTON ? "boston" : to.includes("Philadelphia") ? "philadelphia" : "washington"].totals[cls] - 1000;
        assert.equal(northCap(trip, trip.legs[0], cls), null, `${from} ${to} ${cls} ${date}`);
        if (from.includes("Brooklyn")) assert.equal(priceTrip({ ...trip, class: cls }, ON).total, OWNER_BOSTON[cls], `${from} ${to} ${cls} ${date}: the owner's Boston price, not True North's`);
        else {
          assert.ok(tn(cls, tenths, states) - 1000 > cap, `${from} ${to} ${cls} is above the cap`);
          assert.equal(priceTrip({ ...trip, class: cls }, ON).total, tn(cls, tenths, states) - 1000, `${from} ${to} ${cls} ${date}`);
        }
      }
    }
    const newark = await book("ewr", "1500 Market St, Philadelphia, PA 19102", date, [ride(900)]);
    assert.equal(priceTrip(newark, ON).total, RATES.TRUE_NORTH_CAPS["philadelphia-newark"].totals.sedan - 1000, `${date}: Newark to Center City at the printed Center City to Newark price minus $10`);
  }
});

await test("an airport in a capped city keeps its own price unless True North prints it: Philadelphia airport from Times Square is True North's terms on its miles minus $10, Logan is held at True North's Logan price minus $10 and the owner's Boston price, on every date", async () => {
  for (const date of DATES) {
    const phl = await book(TIMES_SQUARE, "Philadelphia International Airport (PHL), 8000 Essington Ave, Philadelphia, PA 19153", date, [ride(1040)]);
    const logan = await book(TIMES_SQUARE, "Boston Logan International Airport (BOS), East Boston, MA 02128", date, [ride(2200)]);
    for (const cls of ALL_IN) {
      assert.deepEqual([northCap(phl, phl.legs[0], cls), priceTrip({ ...phl, class: cls }, ON).total], [null, tn(cls, 1040, ["NY", "PA"]) - 1000], `${cls} ${date}`);
      assert.deepEqual([northCap(logan, logan.legs[0], cls), priceTrip({ ...logan, class: cls }, ON).total], [RATES.TRUE_NORTH_CAPS.logan.totals[cls] - 1000, Math.min(OWNER_BOSTON[cls], RATES.TRUE_NORTH_CAPS.logan.totals[cls] - 1000)], `${cls} ${date}`);
    }
  }
});

await test("a place in Boston picked from Google gets the owner's Boston price by the ZIP code in its ticket, like the same place typed with Boston: Logan labelled East Boston, a hotel in East Boston and picks in Dorchester, Charlestown, Brighton, South Boston, Jamaica Plain and Roxbury, both ways and on every date, and a Dorchester street typed with its ZIP code, while picks in Cambridge, Brookline and Somerville keep their price", async () => {
  const ticket = (label, zone, zip) => signTicket(`ChIJboston${zone}${zip}`, zone, label, NOW, 0, "MA", zip, { lat: 42.3601, lng: -71.0589 });
  const boston = (trip) => ALL_IN.map((cls) => Math.min(OWNER_BOSTON[cls], northCap(trip, trip.legs[0], cls) ?? Infinity));
  for (const date of DATES) {
    for (const [label, zone, zip] of [
      ["Boston Logan International Airport (BOS), East Boston, MA, USA", "airport-other", "02128"],
      ["Logan Airport Hilton, East Boston, MA, USA", "outside", "02128"],
      ["100 Dorchester Avenue, Dorchester, MA, USA", "outside", "02125"],
      ["Charlestown Navy Yard, Charlestown, MA, USA", "outside", "02129"],
      ["1 Harvard St, Brighton, MA, USA", "outside", "02135"],
      ["Castle Island, South Boston, MA, USA", "outside", "02127"],
      ["Jamaica Pond, Jamaica Plain, MA, USA", "outside", "02130"],
      ["Dudley Square, Roxbury, MA, USA", "outside", "02119"],
    ]) {
      for (const trip of [await book(TIMES_SQUARE, label, date, [ride(2150)], { to_ticket: ticket(label, zone, zip) }), await book(label, TIMES_SQUARE, date, [ride(2150)], { from_ticket: ticket(label, zone, zip) })]) {
        assert.equal([trip.ends.from, trip.ends.to].find((end) => end.text === label).zip, zip, label);
        assert.deepEqual(ALL_IN.map((cls) => priceTrip({ ...trip, class: cls }, ON).total), boston(trip), `${label} ${date}`);
      }
    }
    const typed = await book(TIMES_SQUARE, "100 Dorchester Avenue, Dorchester, MA 02125", date, [ride(2150)]);
    assert.deepEqual(ALL_IN.map((cls) => priceTrip({ ...typed, class: cls }, ON).total), boston(typed), `typed Dorchester ${date}`);
    for (const [label, zip] of [["1 Main St, Cambridge, MA, USA", "02142"], ["1 Beacon St, Brookline, MA, USA", "02446"], ["Assembly Row, Somerville, MA, USA", "02145"]]) {
      const trip = await book(TIMES_SQUARE, label, date, [ride(2150)], { to_ticket: ticket(label, "outside", zip) });
      for (const cls of ALL_IN) assert.ok(priceTrip({ ...trip, class: cls }, ON).total > OWNER_BOSTON[cls], `${label} ${cls} ${date}`);
    }
  }
});

await test("a place in Jersey City or Westfield picked from Google with no town in its label gets the owner's route price by the ZIP code in its ticket: Liberty State Park, NJ from JFK and Mindowaskin Park, NJ from LaGuardia, both ways and on every date", async () => {
  const ticket = (label, zip) => signTicket(`ChIJnj${zip}`, "outside", label, NOW, 0, "NJ", zip, { lat: 40.7, lng: -74.1 });
  for (const date of DATES) {
    for (const [from, label, zip, route, tenths] of [[{ id: "jfk" }, "Liberty State Park, NJ, USA", "07305", "hudson", 256], [{ id: "lga" }, "Mindowaskin Park, NJ, USA", "07090", "westfield", 402]]) {
      for (const trip of [await book(from, label, date, [ride(tenths)], { to_ticket: ticket(label, zip) }), await book(label, from, date, [ride(tenths)], { from_ticket: ticket(label, zip) })]) {
        for (const cls of ALL_IN) assert.ok(priceTrip({ ...trip, class: cls }, ON).total <= RATES.ROUTE_CAPS[route].totals[cls], `${label} ${cls} ${date}`);
      }
    }
  }
});

await test("a place picked from Google in a Hamptons hamlet whose label names no Hamptons town is a Hamptons trip by the ZIP code in its ticket, at the price of the same place typed with its ZIP code: 45 Gerard Drive, Springs, NY, Noyac Road, Noyack, NY, Shinnecock Hills, NY and Montauk Point State Park, NY from Times Square, both ways and on every date, while a pick in East Quogue or Riverhead is not", async () => {
  const ticket = (label, zip) => signTicket(`ChIJhamlet${zip}`, "outside", label, NOW, 0, "4711", zip);
  for (const date of DATES) {
    for (const [label, zip] of [["45 Gerard Drive, Springs, NY", "11937"], ["Noyac Road, Noyack, NY", "11963"], ["Shinnecock Hills, NY", "11946"], ["Montauk Point State Park, NY", "11954"]]) {
      const typed = await book(TIMES_SQUARE, `${label} ${zip}`, date, [ride(1050)]);
      assert.ok(hamptonsTrip(typed), `${label} ${zip}`);
      for (const trip of [await book(TIMES_SQUARE, label, date, [ride(1050)], { to_ticket: ticket(label, zip) }), await book(label, TIMES_SQUARE, date, [ride(1050)], { from_ticket: ticket(label, zip) })]) {
        assert.ok(hamptonsTrip(trip), `${label} ${date}`);
        for (const cls of ALL_IN) assert.equal(priceTrip({ ...trip, class: cls }, ON).total, priceTrip({ ...typed, class: cls }, ON).total, `${label} ${cls} ${date}`);
      }
    }
    for (const [label, zip] of [["East Quogue, NY", "11942"], ["Riverhead, NY", "11901"]]) assert.equal(hamptonsTrip(await book(TIMES_SQUARE, label, date, [ride(800)], { to_ticket: ticket(label, zip) })), false, label);
  }
});

await test("every printed short True North route, 74 routes and 296 prices, booked through the real code at True North's own miles on December 9, 10, 23 and 31 and on June 1, 2027 costs no more than the printed price minus $10, outside the Hamptons, the owner's Executive Sedan $170 and First Class $310 between Manhattan and JFK and his Business SUV $190, Business Premium SUV $225 and Executive Sedan $175 between Manhattan and Newark, which stay the owner's own price: each is True North's terms minus $10 or less, and a Hamptons row is exactly the owner's Hamptons factor on that, with no cap", async () => {
  assert.equal(SHORT.rows.length, 74);
  const split = Object.fromEntries(DATES.map((date) => [date, [0, 0]]));
  let owners = 0;
  let hamptonsRows = 0;
  for (const { route, from, to, miles, printed } of SHORT.rows) {
    const [a, b] = route.split(" to ");
    assert.ok(Object.hasOwn(PLACES, a) && Object.hasOwn(PLACES, b), route);
    const tenths = Math.round(miles * 10);
    for (const date of DATES) {
      const trip = await book(PLACES[a], PLACES[b], date, [ride(tenths, 25)]);
      if (hamptonsTrip(trip)) hamptonsRows++;
      for (const [i, cls] of ALL_IN.entries()) {
        const price = priceTrip({ ...trip, class: cls }, ON);
        const terms = tn(cls, tenths, [from, to]) - LESS;
        if (hamptonsTrip(trip)) {
          assert.deepEqual([northCap(trip, trip.legs[0], cls), price.total], [null, hamptons(terms)], `${route} ${cls} ${date}`);
          continue;
        }
        if (ownFlat(trip, cls)) {
          assert.equal(price.total, ownFlat(trip, cls), `${route} ${cls} ${date}: the owner's own price`);
          owners++;
          continue;
        }
        assert.ok(price.total <= cents(printed[i]) - LESS, `${route} ${cls} ${date}: ${price.total} against ${printed[i]} printed`);
        assert.ok(price.total <= Math.max(terms, cents(printed[i]) - LESS), `${route} ${cls} ${date}: ${price.total} against ${terms}`);
        split[date][price.total === terms ? 0 : 1]++;
      }
    }
  }
  assert.equal(hamptonsRows, 9 * DATES.length, "9 Hamptons routes on every date");
  assert.equal(owners, 29 * DATES.length, "4 printed JFK and Manhattan routes in the Executive Sedan and First Class and 7 printed Newark and Manhattan routes in the Business SUV, Business Premium SUV and Executive Sedan, on every date");
  assert.deepEqual(split, Object.fromEntries(DATES.map((date) => [date, [82, 149]])), "at True North's terms and lower, the same on every date");
});

await test("the booking path from a route token: Times Square to Boston at 215 traffic-free miles shows the owner's $780.00 in the Executive Sedan and his Boston prices in the other all-in classes through resolveTrip and the signed route, on every date", async () => {
  for (const date of DATES) {
    const route = signRoute([[routeKey({ address: TIMES_SQUARE }, { address: BOSTON }, nycToUtc(date, "10:00").toISOString()), 2190, 240, 0], [freeKey([{ address: TIMES_SQUARE }, { address: BOSTON }]), 2150, 230]], NOW);
    const trip = await resolveTrip(readInput({ trip_type: "one", from_text: TIMES_SQUARE, to_text: BOSTON, date, time: "10:00", passengers: "2", class: "sedan", tip: "0", action: "pay", route }), { now: NOW });
    assert.deepEqual([trip.legs[0].ride.tenths, trip.legs[0].ride.free], [2190, 2150]);
    assert.deepEqual(ALL_IN.map((cls) => priceTrip({ ...trip, class: cls }, ON).total), ALL_IN.map((cls) => OWNER_BOSTON[cls]), date);
  }
});

const BROAD = ["ewr-jersey-city", "jfk-hudson", "lga-hudson", "queens-brooklyn-hudson"];
const OWNER_PAIR = RATES.AIRPORT_PAIRS["ewr-jfk"];
const OWNER_HUDSON = RATES.ROUTE_CAPS.hudson;
const OWNER_WESTFIELD = RATES.ROUTE_CAPS.westfield;
const SPRINTERS = Object.keys(RATES.VEHICLES).filter((key) => RATES.VEHICLES[key].cls === "sprinter");
const sources = (name) => AREAS.rows.filter((row) => row.cap === name || (row.also || []).includes(name));
const printedCents = (row) => ALL_IN.map((cls, i) => (row.printed[i] === null ? tn(cls, milesOf(row), row.states) : cents(row.printed[i])));
const areaTenths = (name, states) => milesOf({ states, miles: null, printed: ALL_IN.map((cls) => RATES.TRUE_NORTH_CAPS[name].totals[cls] / 100) });
const TRIPS = [...AREAS.rows.map((row) => ({ ...row, base: milesOf(row) })), ...AREAS.areas.map((area) => ({ ...area, printed: null, base: areaTenths(area.cap, area.states) }))];
const ownerOf = (trip, cap, cls, tenths, states) => {
  const terms = tn(cls, tenths, states) - LESS;
  const route = hamptonsTrip(trip) ? hamptons(terms) : terms;
  if (cap === "ewr-jfk") return OWNER_PAIR[cls];
  if (cap.endsWith("-hudson") && tenths <= OWNER_HUDSON.miles * 10) return Math.min(route, OWNER_HUDSON.totals[cls]);
  if (cap === "lga-westfield" && tenths <= OWNER_WESTFIELD.miles * 10) return Math.min(route, OWNER_WESTFIELD.totals[cls]);
  const airport = /^(jfk|ewr)-manhattan-/.exec(cap);
  if (ownFlat(trip, cls)) return ownFlat(trip, cls);
  if (cls === "suv" && airport) return RATES.AIRPORT_TOTALS.suv[airport[1]];
  return route;
};
const both = async (row, date) => [await book(row.from, row.to, date, [ride(row.base)]), await book(row.to, row.from, date, [ride(row.base)])];
const withoutCaps = async (fn) => {
  const keep = { ...RATES.TRUE_NORTH_CAPS };
  for (const name of Object.keys(keep)) delete RATES.TRUE_NORTH_CAPS[name];
  try {
    return await fn();
  } finally {
    Object.assign(RATES.TRUE_NORTH_CAPS, keep);
  }
};

await test("TRUE_NORTH_CAPS holds, for every area pair outside the Hamptons True North prints a short trip for, the lowest price it prints for a trip in that pair in either direction, per class: an airport is every terminal, a New York City address its ZIP code, a place in a town outside the city the whole town, its ZIP codes and the town typed with its state, and True North's own terms at its miles where it prints only the sedan. JFK, LaGuardia, Queens and Brooklyn take the whole Jersey City and Hoboken area at the Exchange Place row, Newark the rest of Jersey City at the 30 Hudson St row, these broad entries come last, and no area holds a Hamptons ZIP code or town", () => {
  assert.deepEqual(AREAS.classes, ALL_IN);
  assert.equal(AREAS.rows.length, 147 + 1);
  assert.deepEqual([AREAS.hamptons.length, AREAS.hamptonAreas.length], [13, 1]);
  for (const row of [...AREAS.hamptons, ...AREAS.hamptonAreas]) assert.ok(!Object.hasOwn(row, "cap") && [row.from, row.to].some((end) => typeof end === "string" && Object.hasOwn(RATES.HAMPTONS_ZIPS, end.slice(-5))), row.route);
  for (const [name, area] of Object.entries(RATES.TRUE_NORTH_AREAS)) {
    assert.ok(!(area.zips || []).some((zip) => Object.hasOwn(RATES.HAMPTONS_ZIPS, zip)) && !(area.towns || []).some((town) => Object.values(RATES.HAMPTONS_ZIPS).includes(town)), name);
    if ((area.zones || ["outside"]).some((zone) => ["outside", "airport-other"].includes(zone))) assert.match(area.state, /^[A-Z]{2}$/, name);
    if (area.zones) assert.ok(!area.zones.includes("outside"), `${name}: a place outside the city is a town area`);
  }
  const names = [...new Set(AREAS.rows.flatMap((row) => [row.cap, ...(row.also || [])]))];
  assert.deepEqual(Object.keys(RATES.TRUE_NORTH_CAPS).slice(9).sort(), [...names].sort());
  assert.deepEqual(Object.keys(RATES.TRUE_NORTH_CAPS).slice(-4), BROAD);
  assert.equal(Object.keys(RATES.TRUE_NORTH_CAPS).length, 9 + 86);
  for (const name of names) {
    const rows = sources(name).map(printedCents);
    assert.deepEqual(RATES.TRUE_NORTH_CAPS[name].totals, Object.fromEntries(ALL_IN.map((cls, i) => [cls, Math.min(...rows.map((row) => row[i]))])), name);
  }
  for (const row of AREAS.rows) ALL_IN.forEach((cls, i) => row.printed[i] !== null && assert.ok(RATES.TRUE_NORTH_CAPS[row.cap].totals[cls] <= cents(row.printed[i]), `${row.route} ${cls}`));
  assert.deepEqual(RATES.TRUE_NORTH_CAPS["ewr-jfk"], { from: "ewr", to: "jfk", miles: 49, totals: { sedan: 22854, suv: 26325, premium: 30060, first: 38736 } }, "Newark and JFK at the lower direction, JFK Terminal 1 to EWR Terminal B, $228.54, $263.25, $300.60 and $387.36");
  assert.deepEqual(RATES.TRUE_NORTH_CAPS["jfk-lga"].totals, { sedan: 15840, suv: 18308, premium: 21542, first: 27711 });
  assert.deepEqual(RATES.TRUE_NORTH_CAPS["ewr-lga"].totals, { sedan: 22900, suv: 26400, premium: 30200, first: 38800 });
  assert.deepEqual([RATES.TRUE_NORTH_CAPS["jfk-hudson"].totals, RATES.TRUE_NORTH_CAPS["queens-brooklyn-hudson"].totals], [{ sedan: 23100, suv: 26500, premium: 30300, first: 39100 }, { sedan: 23100, suv: 26500, premium: 30300, first: 39100 }]);
  assert.deepEqual(RATES.TRUE_NORTH_CAPS["lga-hudson"].totals, { sedan: 19000, suv: 21700, premium: 25100, first: 31800 });
  assert.deepEqual(RATES.TRUE_NORTH_CAPS["ewr-jersey-city"].totals, { sedan: 15900, suv: 18234, premium: 21462, first: 27601 }, "the 30 Hudson St row");
  assert.deepEqual([RATES.TRUE_NORTH_AREAS.hudson.towns, RATES.TRUE_NORTH_AREAS.hudson.zips], [OWNER_HUDSON.towns, OWNER_HUDSON.zips]);
  assert.deepEqual([RATES.TRUE_NORTH_AREAS["queens-brooklyn"], RATES.TRUE_NORTH_AREAS["jersey-city"].towns], [{ zones: ["queens", "brooklyn"] }, ["Jersey City"]]);
  for (const [name, cap] of Object.entries(RATES.TRUE_NORTH_CAPS)) assert.ok(Object.hasOwn(RATES.TRUE_NORTH_AREAS, cap.from) && Object.hasOwn(RATES.TRUE_NORTH_AREAS, cap.to), name);
});

await test("each printed trip and each address in a capped area that True North does not print, booked through resolveTrip in both directions on December 9, 10, 23 and 31 and on June 1, 2027, falls in its own TRUE_NORTH_CAPS entry and is held at the lowest entry it falls in, so 30th Street Station from Times Square pays at most the Center City price and Liberty Science Center, Journal Square and Newport Centre at most the 30 Hudson St row, in the four all-in classes only", async () => {
  let checked = 0;
  for (const row of TRIPS) {
    for (const date of DATES) {
      for (const trip of await both(row, date)) {
        for (const cls of ALL_IN) assert.equal(northCap(trip, trip.legs[0], cls), capTotal(row.cap, cls) - LESS, `${row.route} ${cls} ${date}`);
        for (const key of ["electric", ...SPRINTERS]) assert.equal(northCap(trip, trip.legs[0], key), null, `${row.route} ${key}`);
        checked++;
      }
    }
  }
  assert.equal(checked, 2 * DATES.length * (148 + 16));
});

await test("every printed short True North trip and every capped area, both ways, at True North's miles, 5 miles fewer and up to 15 miles more, on December 9, 10, 23 and 31 and on June 1, 2027, in the four all-in classes, costs no more than the printed price minus $10 and its cap minus $10, and is the lower of that cap and the price it had before: True North's terms on its own miles minus $10, the owner's Hamptons factor, the Newark and JFK pair, the Jersey City and Hoboken cap and the Business SUV airport flat as before, while the owner's Executive Sedan $170 and First Class $310 between Manhattan and JFK and his Business SUV $190, Business Premium SUV $225 and Executive Sedan $175 between Manhattan and Newark are never lowered by a cap and never raised", async () => {
  let capped = 0;
  let prices = 0;
  let owners = 0;
  for (const row of TRIPS) {
    for (const date of DATES) {
      for (const [n, trip] of (await both(row, date)).entries()) {
        for (const tenths of [-50, -25, 0, 25, 50, 100, 150].map((d) => Math.max(20, row.base + d))) {
          const at = { ...trip, legs: trip.legs.map((item) => ({ ...item, ride: ride(tenths, 30) })) };
          for (const [i, cls] of ALL_IN.entries()) {
            const price = priceTrip({ ...at, class: cls }, ON);
            const cap = capTotal(row.cap, cls) - LESS;
            const own = ownerOf(at, row.cap, cls, tenths, row.states);
            const label = `${row.route}${n ? " reverse" : ""} ${cls} ${tenths} ${date}`;
            assert.equal(price.total, Math.max(ownFlat(at, cls), Math.min(cap, own)), label);
            if (ownFlat(at, cls)) {
              assert.equal(price.total, ownFlat(at, cls), label);
              owners++;
            } else if (row.printed && row.printed[i] !== null) assert.ok(price.total <= cents(row.printed[i]) - LESS, `${label}: ${price.total} against ${row.printed[i]} printed`);
            assert.equal(price.fare + price.fee + price.tolls, price.total, label);
            if (own > cap) capped++;
            prices++;
          }
        }
      }
    }
  }
  assert.equal(prices, 164 * DATES.length * 2 * 7 * 4);
  assert.ok(capped >= 3000, `${capped} of ${prices} prices held at the cap`);
  assert.ok(owners >= 500, `${owners} owner prices between Manhattan and JFK or Newark`);
});

await test("the trips the Google check found: Newark Terminal C and JFK Terminal 4 at 35.9 traffic-free miles are $218.54, $250.00, $290.00 and $377.36 in either direction, and JFK Terminal 4 to 500 Communipaw Ave, Jersey City at 37.7 miles is the owner's $194.28 to $354.29, on December 9, 10, 23 and 31 and on June 1, 2027", async () => {
  for (const [from, to, tenths, want] of [
    [{ id: "ewr-tc" }, { id: "jfk-t4" }, 359, [21854, 25000, 29000, 37736]],
    [{ id: "jfk-t4" }, { id: "ewr-tc" }, 359, [21854, 25000, 29000, 37736]],
    [{ id: "jfk-t4" }, "500 Communipaw Ave, Jersey City, NJ 07304", 377, [19428, 21143, 25143, 35429]],
    ["30 Hudson St, Jersey City, NJ 07302", { id: "jfk-t4" }, 388, [19428, 21143, 25143, 35429]],
    [{ id: "ewr-tc" }, "30 Hudson St, Jersey City, NJ 07302", 114, [14850, 17234, 20462, 26601]],
  ]) {
    for (const date of DATES) {
      const trip = await book(from, to, date, [ride(tenths, 40)]);
      assert.deepEqual(ALL_IN.map((cls) => priceTrip({ ...trip, class: cls }, ON).total), want, `${JSON.stringify([from, to])} ${date}`);
    }
  }
});

await test("the owner's numbers stay where they are under the cap on every date: the Newark and JFK Business SUV $250 and Business Premium SUV $290, the Jersey City and Hoboken caps from JFK, Queens and Brooklyn, the Business SUV's $185 and $190 Manhattan airport flats and the owner's $225 and $175 from Newark; LaGuardia to Hoboken, where True North prints less, is held at True North's Exchange Place price minus $10", async () => {
  for (const date of DATES) {
    const pair = await book({ id: "ewr" }, { id: "jfk" }, date, [ride(359)]);
    assert.deepEqual(["suv", "premium", "electric", ...SPRINTERS].map((cls) => priceTrip({ ...pair, class: SPRINTERS.includes(cls) ? "sprinter" : cls, vehicle: SPRINTERS.includes(cls) ? cls : "" }, ON).total), ["suv", "premium", "electric", ...SPRINTERS].map((key) => OWNER_PAIR[key]));
    assert.deepEqual(["sedan", "first"].map((cls) => priceTrip({ ...pair, class: cls }, ON).total), [21854, 37736], "the sedan and First Class at True North's lower Newark and JFK price minus $10");
    const queens = await book("89-00 Sutphin Blvd, Jamaica, NY 11435", "500 Communipaw Ave, Jersey City, NJ 07304", date, [ride(300)]);
    assert.deepEqual(ALL_IN.map((cls) => priceTrip({ ...queens, class: cls }, ON).total), ALL_IN.map((cls) => OWNER_HUDSON.totals[cls]));
    for (const [airport, address, totals] of [["jfk", "1535 Broadway, New York, NY 10036", [["suv", 18500]]], ["ewr", "285 Fulton St, New York, NY 10007", [["suv", 19000], ["premium", 22500], ["sedan", 17500]]]]) {
      const flat = await book({ id: airport }, address, date, [ride(300)]);
      assert.deepEqual(totals.map(([cls]) => priceTrip({ ...flat, class: cls }, ON).total), totals.map(([, total]) => total), airport);
    }
    const hoboken = await book({ id: "lga-tb" }, "300 Garden St, Hoboken, NJ 07030", date, [ride(200)]);
    assert.deepEqual(ALL_IN.map((cls) => priceTrip({ ...hoboken, class: cls }, ON).total), [18000, 20700, 24100, 30800]);
  }
  assert.ok(ALL_IN.every((cls) => RATES.TRUE_NORTH_CAPS["lga-hudson"].totals[cls] - 1000 < OWNER_HUDSON.totals[cls]));
});

await test("Electric Class and the Sprinters price the same with every True North cap removed, on every printed trip and capped area, both ways, at True North's miles and 15 miles more, on December 9, 10, 23 and 31 and on June 1, 2027, and the four all-in classes never price higher with the caps than without", async () => {
  const keys = [["electric", "electric", ""], ...SPRINTERS.map((key) => [key, "sprinter", key])];
  const sample = [];
  for (const row of TRIPS) for (const date of DATES) for (const trip of await both(row, date)) for (const tenths of [row.base, row.base + 150]) sample.push({ ...trip, legs: trip.legs.map((item) => ({ ...item, ride: ride(tenths, 30) })) });
  const run = () => sample.map((trip) => [...ALL_IN.map((cls) => [cls, ""]), ...keys.map(([, cls, vehicle]) => [cls, vehicle])].map(([cls, vehicle]) => priceTrip({ ...trip, class: cls, vehicle }, ON).total));
  const capped = run();
  const open = await withoutCaps(async () => run());
  assert.equal(Object.keys(RATES.TRUE_NORTH_CAPS).length, 95);
  let lower = 0;
  for (const [i, prices] of capped.entries()) {
    assert.deepEqual(prices.slice(4), open[i].slice(4), `trip ${i}: Electric Class and the Sprinters`);
    for (let k = 0; k < 4; k++) {
      assert.ok(prices[k] <= open[i][k], `trip ${i} ${ALL_IN[k]}`);
      if (prices[k] < open[i][k]) lower++;
    }
  }
  assert.ok(lower >= 1000, `${lower} all-in prices lowered`);
});

await test("a round trip between Newark and JFK out on December 9 and back on December 10, 23 or 31 or in June 2027 pays the cap minus $10 and the owner's $250 both ways, and a stop takes the cap off", async () => {
  for (const back of LATER) {
    const trip = await book({ id: "ewr-tc" }, { id: "jfk-t4" }, BEFORE, [ride(359), ride(359)], { return: "1", return_date: back, return_time: "18:00" });
    assert.deepEqual(priceTrip({ ...trip, class: "first" }, ON).legs.map((leg) => leg.total), [38736 - 1000, 38736 - 1000], back);
    assert.deepEqual(priceTrip({ ...trip, class: "suv" }, ON).legs.map((leg) => leg.total), [25000, 25000], back);
    const stopped = await book({ id: "jfk-t4" }, "500 Communipaw Ave, Jersey City, NJ 07304", back, [ride(377)], { stop1_text: "200 Park Ave, New York, NY 10166" });
    assert.equal(northCap(stopped, stopped.legs[0], "suv"), null, back);
  }
});

await test("Stripe gets line items that add up to the capped total, Newark to JFK in First Class $377.36, JFK to 500 Communipaw Ave in the Business SUV the owner's $211.43, Times Square to Newark in the Executive Sedan the owner's $175.00 and LaGuardia to Newark in the Business Premium SUV $292.00, metadata[total_cents] equal to it, and the receipt rebuilt from the metadata adds up to the same, with a 20% gratuity on the capped fare, on December 9, 10, 23 and 31 and on June 1, 2027", async () => {
  for (const [from, to, tenths, cls, total] of [[{ id: "ewr-tc" }, { id: "jfk-t4" }, 359, "first", 37736], [{ id: "jfk-t4" }, "500 Communipaw Ave, Jersey City, NJ 07304", 377, "suv", 21143], ["1535 Broadway, New York, NY 10036", { id: "ewr-tb" }, 162, "sedan", 17500], [{ id: "lga-tb" }, { id: "ewr-ta" }, 330, "premium", 29200]]) {
    for (const date of DATES) {
      const trip = { ...(await book(from, to, date, [ride(tenths, 60)], { tip: "20", name: "Ana Lopez", email: "ana@example.com", phone: "+1 212 555 0100" })), class: cls };
      const price = priceTrip(trip, ON);
      const cap = northCap(trip, trip.legs[0], cls);
      assert.ok(Number.isInteger(cap) && price.total - price.tip <= cap, `${cls} ${date}: within the cap`);
      assert.equal(price.total - price.tip, total, `${cls} ${date}`);
      assert.equal(price.tip, RATES.percentCents(price.fare, "20"));
      const params = sessionParams(trip, price, "48213590", ON, NOW, "https://www.nycluxride.com");
      let sum = 0;
      for (let i = 0; params.has(`line_items[${i}][price_data][unit_amount]`); i++) sum += Number(params.get(`line_items[${i}][price_data][unit_amount]`)) * Number(params.get(`line_items[${i}][quantity]`));
      assert.deepEqual([sum, Number(params.get("metadata[total_cents]"))], [price.total, price.total], `${cls} ${date}`);
      const after = receipt(metadataFor(trip, price, "48213590"), ON);
      assert.equal(after.lines.reduce((total, item) => total + item.cents, 0), price.total, `${cls} ${date}`);
    }
  }
});

await test("a place picked from the list carries its ZIP code in its ticket, so a label with no ZIP code is held at its area's cap: 277 Bedford Avenue from JFK, 30 Station Place in Stamford from JFK Terminal 4 and 2 Popham Road in Scarsdale from JFK, on every date, the four classes, while on a ticket with no ZIP code the Brooklyn label keeps True North's terms and the two town labels are still held by their town", async () => {
  const session = "3f2b8c1e-4a5d-4e6f-9a7b-1c2d3e4f5a6b";
  const LOCAL = "http://127.0.0.1:3000";
  const pick = async (id, label) => (await (await placesPost(new Request(`${LOCAL}/api/places`, { method: "POST", headers: { "content-type": "application/json", origin: LOCAL }, body: JSON.stringify({ action: "pick", id, label, session, proof: placeProof(id, label) }) }))).json()).ticket;
  for (const [id, label, zone, region, zip, airport, cap, tenths, states] of [["mock-bedford", "277 Bedford Avenue, Brooklyn, NY", "brooklyn", "", "11211", "jfk", "jfk-brooklyn-11211", 250, ["NY", "NY"]], ["mock-stamford", "30 Station Place, Stamford, CT", "outside", "CT", "06902", "jfk-t4", "jfk-stamford", 450, ["NY", "CT"]], ["mock-scarsdale", "2 Popham Road, Scarsdale, NY", "outside", "5581", "10583", "jfk", "jfk-scarsdale", 330, ["NY", "NY"]]]) {
    const ticket = await pick(id, label);
    assert.equal(verifyTicket(ticket, label, Date.now()).zip, zip, label);
    const fresh = signTicket(id, zone, label, NOW, 0, region, zip);
    const bare = signTicket(id, zone, label, NOW, 0, region);
    for (const date of DATES) {
      const at = async (given) => {
        const trip = await resolveTrip(readInput({ trip_type: "one", from_text: localById(airport).label, from_id: airport, to_text: label, to_ticket: given, date, time: "10:00", passengers: "2", class: "sedan", tip: "0", action: "pay" }), { now: NOW });
        assert.deepEqual([checkTrip(trip, NOW, ON).kind, trip.ends.to.zone], ["price", zone], label);
        return { ...trip, legs: trip.legs.map((item) => ({ ...item, ride: ride(tenths, 30) })) };
      };
      const [picked, held, open] = [await at(ticket), await at(fresh), await at(bare)];
      for (const cls of ALL_IN) {
        const want = RATES.TRUE_NORTH_CAPS[cap].totals[cls] - LESS;
        assert.ok(tn(cls, tenths, states) - LESS > want, `${label} ${cls} ${date}: True North's terms are above the cap at these miles`);
        assert.equal(priceTrip({ ...held, class: cls }, ON).total, want, `${label} ${cls} ${date}`);
        assert.equal(priceTrip({ ...picked, class: cls }, ON).total, want, `${label} ${cls} ${date} as picked`);
        assert.equal(priceTrip({ ...open, class: cls }, ON).total, zone === "outside" ? want : tn(cls, tenths, states) - LESS, `${label} ${cls} ${date} with no ZIP code`);
      }
    }
  }
  const longest = signTicket(`Ei${"x".repeat(298)}`, "airport-other", "1 Main Street, Valley Cottage, NY", NOW, 0, "6511", "10989");
  assert.match(longest, TICKET);
  assert.equal(verifyTicket(longest, "1 Main Street, Valley Cottage, NY", NOW).zip, undefined, "a ticket too long for the ZIP code is signed without it");
  assert.equal(verifyTicket(signTicket("ChIJx", "outside", "x", NOW, 0, "NJ", "0730"), "x", NOW).zip, undefined, "only a five-digit ZIP code is signed");
});

await test("no cap holds a Hamptons trip: every Hamptons row True North prints and 200 Park Ave to East Hampton, both ways, typed and picked with the ZIP code in the ticket, at True North's miles, 5 miles fewer and 15 more, on December 9, 10, 23 and 31 and on June 1, 2027, are the owner's Hamptons factor on True North's terms in the four all-in classes, even where True North prints less, and The Plaza to Wainscott too", async () => {
  let above = 0;
  let checked = 0;
  for (const row of [...AREAS.hamptons, ...AREAS.hamptonAreas, { route: "The Plaza to Wainscott", from: "768 5th Ave, New York, NY 10019", to: "14 Wainscott Main St, Wainscott, NY 11975", states: ["NY", "NY"], miles: 103.5, printed: null }]) {
    const base = row.printed ? milesOf(row) : Math.round((row.miles || 100) * 10);
    for (const date of DATES) {
      for (const [from, to] of [[row.from, row.to], [row.to, row.from]]) {
        const trip = await book(from, to, date, [ride(base)]);
        assert.ok(hamptonsTrip(trip), row.route);
        for (const tenths of [base - 50, base, base + 150]) {
          const at = { ...trip, legs: trip.legs.map((item) => ({ ...item, ride: ride(tenths, 30) })) };
          for (const [i, cls] of ALL_IN.entries()) {
            const price = priceTrip({ ...at, class: cls }, ON).total;
            assert.deepEqual([northCap(at, at.legs[0], cls), price], [null, hamptons(tn(cls, tenths, row.states) - LESS)], `${row.route} ${cls} ${tenths} ${date}`);
            if (row.printed && row.printed[i] !== null && price > cents(row.printed[i]) - LESS) above++;
            checked++;
          }
        }
      }
    }
  }
  assert.equal(checked, 15 * DATES.length * 2 * 3 * 4);
  assert.ok(above >= 100, `${above} Hamptons prices above True North's printed price stay`);
  const label = "Southampton, NY";
  const ticket = signTicket("ChIJsouthampton", "outside", label, NOW, 0, "4711", "11968");
  for (const date of DATES) {
    const trip = await resolveTrip(readInput({ trip_type: "one", from_text: localById("jfk-t4").label, from_id: "jfk-t4", to_text: label, to_ticket: ticket, date, time: "10:00", passengers: "2", class: "sedan", tip: "0", action: "pay" }), { now: NOW });
    const at = { ...trip, legs: trip.legs.map((item) => ({ ...item, ride: ride(834, 30) })) };
    assert.equal(trip.ends.to.zip, "11968");
    for (const cls of ALL_IN) assert.deepEqual([northCap(at, at.legs[0], cls), priceTrip({ ...at, class: cls }, ON).total], [null, hamptons(tn(cls, 834, ["NY", "NY"]) - LESS)], `picked ${cls} ${date}`);
  }
});

await test("Westfield, New Jersey and LaGuardia are held at the owner's True North screenshot, $235.50, $271.60, $309.65 and $399.90 at 34.2 miles, both ways, for 07090, 07091 and Westfield, NJ typed and for a picked place: at 40.2 traffic-free miles $225.50, $241.20, $274.50 and $359.91 on December 9, 10, 23 and 31 and on June 1, 2027, the owner's numbers staying where lower (a bare 07091 is inside the owner's Westfield cap too), and past the 50 mile limit the cap is off", async () => {
  assert.deepEqual(RATES.TRUE_NORTH_CAPS["lga-westfield"], { from: "lga", to: "westfield", miles: 50, totals: { sedan: 23550, suv: 27160, premium: 30965, first: 39990 } });
  assert.deepEqual(RATES.TRUE_NORTH_AREAS.westfield, { state: "NJ", stateName: "New Jersey", towns: ["Westfield"], zips: ["07090", "07091"] });
  assert.equal(tn("sedan", 342, ["NJ", "NY"]), 23550);
  const label = "330 Windsor Avenue, Westfield, NJ";
  const picked = { [`to_text`]: label, to_ticket: signTicket("ChIJwestfield", "outside", label, NOW, 0, "NJ", "07090") };
  for (const place of ["338 Windsor Ave, Westfield, NJ 07090", "330 Windsor Ave, Westfield, NJ 07090", "1 Elm St, Westfield, NJ 07091", "Westfield, NJ", "Westfield, New Jersey", "100 Mountain Ave 07091", picked]) {
    for (const [date, want] of DATES.map((date) => [date, [22550, 24120, 27450, 35991]])) {
      const trips = typeof place === "string" ? [await book({ id: "lga" }, place, date, [ride(402)]), await book(place, { id: "lga-tb" }, date, [ride(402)])] : [{ ...(await resolveTrip(readInput({ trip_type: "one", from_text: localById("lga").label, from_id: "lga", ...place, date, time: "10:00", passengers: "2", class: "sedan", tip: "0", action: "pay" }), { now: NOW })) }];
      for (const trip of trips) {
        assert.equal(checkTrip(trip, NOW, ON).kind, "price", JSON.stringify(place));
        const at = { ...trip, legs: trip.legs.map((item) => ({ ...item, ride: ride(402, 30) })) };
        assert.deepEqual(ALL_IN.map((cls) => priceTrip({ ...at, class: cls }, ON).total), want, `${JSON.stringify(place)} ${date}`);
        const far = { ...trip, legs: trip.legs.map((item) => ({ ...item, ride: ride(501, 30) })) };
        assert.deepEqual(ALL_IN.map((cls) => northCap(far, far.legs[0], cls)), [null, null, null, null], `${JSON.stringify(place)} past the limit`);
        assert.equal(priceTrip(far, ON).total, RATES.ROUTE_CAPS.westfield.totals.sedan, `${JSON.stringify(place)} ${date} past the limit`);
      }
    }
  }
  for (const date of DATES) {
    const jfk = await book({ id: "jfk" }, "338 Windsor Ave, Westfield, NJ 07090", date, [ride(402)]);
    assert.equal(northCap(jfk, jfk.legs[0], "suv"), null, "only LaGuardia has a Westfield row");
    const other = await book({ id: "lga" }, "338 Windsor Ave, Westfield, NY 14787", date, [ride(402)]);
    assert.equal(northCap(other, other.legs[0], "suv"), null, "Westfield, New York is not the New Jersey town");
  }
});

await test("a cap holds only the trip it describes: every entry has a mileage limit of True North's miles for that pair plus a quarter, at least 15 miles, and past it the trip keeps its own price; a typed ZIP code with another state's name and a Jersey City ZIP code typed in Niagara Falls keep their own prices, and a far town typed with a Manhattan ZIP code gets the county request", async () => {
  const tenthsOf = {};
  for (const row of [...LONG.rows, ...AREAS.rows]) for (const name of [row.cap, ...(row.also || [])]) tenthsOf[name] = Math.max(tenthsOf[name] || 0, milesOf({ ...row, miles: null }), row.miles === null ? 0 : Math.round(row.miles * 10));
  assert.deepEqual(Object.keys(tenthsOf).sort(), Object.keys(RATES.TRUE_NORTH_CAPS).sort());
  for (const [name, cap] of Object.entries(RATES.TRUE_NORTH_CAPS)) {
    assert.equal(cap.miles, Math.ceil((tenthsOf[name] + Math.max(150, tenthsOf[name] * 0.25)) / 10), name);
    assert.ok(cap.miles * 10 >= tenthsOf[name] + 150, name);
  }
  assert.deepEqual(["ewr-jfk", "jfk-lga", "ewr-lga", "jfk-hudson", "lga-hudson", "jfk-stamford", "boston", "washington"].map((name) => RATES.TRUE_NORTH_CAPS[name].miles), [49, 27, 47, 47, 31, 59, 265, 284]);
  for (const date of DATES) {
    const at = async (from, to, tenths) => book(from, to, date, [ride(tenths, 30)]);
    const inside = await at({ id: "jfk-t4" }, "500 Communipaw Ave, Jersey City, NJ 07304", 470);
    const past = await at({ id: "jfk-t4" }, "500 Communipaw Ave, Jersey City, NJ 07304", 471);
    assert.deepEqual(ALL_IN.map((cls) => northCap(inside, inside.legs[0], cls)), ALL_IN.map((cls) => RATES.TRUE_NORTH_CAPS["jfk-hudson"].totals[cls] - LESS));
    assert.deepEqual(ALL_IN.map((cls) => northCap(past, past.legs[0], cls)), [null, null, null, null]);
    assert.deepEqual(ALL_IN.map((cls) => priceTrip({ ...past, class: cls }, ON).total), ALL_IN.map((cls) => Math.min(OWNER_HUDSON.totals[cls], tn(cls, 471, ["NY", "NJ"]) - 1000)));
    const ewr = await at({ id: "ewr-tc" }, { id: "jfk-t4" }, 491);
    assert.deepEqual(ALL_IN.map((cls) => priceTrip({ ...ewr, class: cls }, ON).total), ALL_IN.map((cls) => OWNER_PAIR[cls]), "Newark to JFK past 49 miles keeps the owner's pair");
    let unpriced = 0;
    for (const [from, to, tenths, zone] of [
      [{ id: "jfk" }, "1 Main St, Niagara Falls, NY 07305", 101, "outside"],
      [{ id: "ewr" }, "1 Main St, Niagara Falls, NY 07305", 101, "outside"],
      [{ id: "jfk" }, "100 Main St, Trenton, NJ 06902", 395, "outside"],
      [{ id: "lga" }, "1 Main St, Albany, NY 06830", 268, "outside"],
      [{ id: "jfk" }, "1 Main St, Niagara Falls, NY 10036", 4050, "outside"],
      [{ id: "lga" }, "1 Main St, Niagara Falls 10036", 4050, "outside"],
      ["Regional Airport, Columbus, OH 10604", { id: "jfk" }, 342, "airport-other"],
    ]) {
      const resolved = await resolveTrip(readInput({ trip_type: "one", ...endFields("from", from), ...endFields("to", to), date, time: "10:00", passengers: "2", class: "sedan", tip: "0", action: "pay" }), { now: NOW });
      assert.equal((typeof to === "string" ? resolved.ends.to : resolved.ends.from).zone, zone, JSON.stringify([from, to]));
      const checked = checkTrip(resolved, NOW, ON);
      if (checked.kind !== "price") {
        if (/ 10036$/.test(to)) assert.deepEqual([checked.kind, checked.reason], ["quote", "county"], to);
        unpriced++;
        continue;
      }
      const trip = { ...resolved, legs: resolved.legs.map((item) => ({ ...item, ride: ride(tenths, 30) })) };
      for (const cls of ALL_IN) {
        assert.equal(northCap(trip, trip.legs[0], cls), null, `${JSON.stringify([from, to])} ${cls}`);
        assert.equal(priceTrip({ ...trip, class: cls }, ON).total, await withoutCaps(async () => priceTrip({ ...trip, class: cls }, ON).total), `${JSON.stringify([from, to])} ${cls} ${date}`);
      }
    }
    assert.equal(unpriced, 6, "a New York address outside the city with another state's ZIP code, a town outside the city typed with a Manhattan ZIP code, and the Ohio airport, are not priced at all");
    const matched = await at({ id: "jfk" }, "222 Jersey City Blvd, Jersey City, NJ 07305", 320);
    assert.equal(northCap(matched, matched.legs[0], "sedan"), RATES.TRUE_NORTH_CAPS["jfk-hudson"].totals.sedan - LESS);
    const zipOnly = await at({ id: "ewr" }, "1 Main St 07305", 101);
    assert.equal(northCap(zipOnly, zipOnly.legs[0], "sedan"), RATES.TRUE_NORTH_CAPS["ewr-jersey-city-07305"].totals.sedan - LESS, "a ZIP code with no state is read in its own state");
  }
});

await test("a place True North prints in a town outside the city holds the whole town, its ZIP codes and the town typed with its state: JFK to Stamford, CT typed with no ZIP code, with 06901 or 06905 and picked is held at the Stamford Transportation Center price of $229 within 59 miles, and the same for Greenwich and its villages, Westport, Scarsdale, White Plains, Hoboken from Newark, Philadelphia from PHL and from Times Square and Boston by its ZIP code", async () => {
  assert.deepEqual(RATES.TRUE_NORTH_CAPS["jfk-stamford"], { from: "jfk", to: "stamford", miles: 59, totals: { sedan: 22900, suv: 26800, premium: 30700, first: 40400 } });
  for (const [from, to, cap, tenths, states] of [
    [{ id: "jfk" }, "Stamford, CT", "jfk-stamford", 431, ["NY", "CT"]],
    [{ id: "jfk-t4" }, "Stamford, Connecticut", "jfk-stamford", 431, ["NY", "CT"]],
    [{ id: "jfk" }, "888 Washington Blvd, Stamford, CT 06901", "jfk-stamford", 431, ["NY", "CT"]],
    [{ id: "jfk" }, "1 Main St, 06905", "jfk-stamford", 440, ["NY", "CT"]],
    [{ id: "jfk" }, "1 Station Pl, Stamford, CT 06902", "jfk-stamford", 395, ["NY", "CT"]],
    [{ id: "lga" }, "Cos Cob, CT", "lga-greenwich", 268, ["NY", "CT"]],
    [{ id: "lga" }, "1 Sound Beach Ave, Old Greenwich, CT 06870", "lga-greenwich", 268, ["NY", "CT"]],
    [{ id: "jfk" }, "Westport, CT", "jfk-westport", 500, ["NY", "CT"]],
    [{ id: "jfk" }, "1 Fox Meadow Rd, Scarsdale, NY 10583", "jfk-scarsdale", 288, ["NY", "NY"]],
    [{ id: "lga" }, "10 Bank St, White Plains, NY 10606", "lga-white-plains", 262, ["NY", "NY"]],
    [{ id: "ewr" }, "Hoboken, NJ", "ewr-hoboken", 127, ["NJ", "NJ"]],
    ["Philadelphia International Airport (PHL), 8000 Essington Ave, Philadelphia, PA 19153", "1 S Broad St, Philadelphia, PA 19107", "phl-philadelphia", 122, ["PA", "PA"]],
    [TIMES_SQUARE, "1 Main St, Philadelphia, PA 19147", "philadelphia", 955, ["NY", "PA"]],
    [TIMES_SQUARE, "700 Atlantic Ave 02111", "boston", 2115, ["NY", "MA"]],
  ]) {
    for (const date of DATES) {
      for (const [a, b] of [[from, to], [to, from]]) {
        const trip = await book(a, b, date, [ride(tenths, 30)]);
        for (const cls of ALL_IN) {
          const want = capTotal(cap, cls) - LESS;
          assert.equal(northCap(trip, trip.legs[0], cls), want, `${JSON.stringify([a, b])} ${cls} ${date}`);
          assert.ok(priceTrip({ ...trip, class: cls }, ON).total <= want, `${JSON.stringify([a, b])} ${cls} ${date}`);
        }
      }
    }
  }
  for (const date of DATES) {
    const stamford = await book({ id: "jfk" }, "Stamford, CT", date, [ride(431, 30)]);
    assert.deepEqual(ALL_IN.map((cls) => priceTrip({ ...stamford, class: cls }, ON).total), ALL_IN.map((cls) => RATES.TRUE_NORTH_CAPS["jfk-stamford"].totals[cls] - LESS), `JFK to Stamford, CT ${date}`);
    const label = "Stamford, CT";
    const trip = await resolveTrip(readInput({ trip_type: "one", from_text: localById("jfk").label, from_id: "jfk", to_text: label, to_ticket: signTicket("ChIJstamford", "outside", label, NOW, 0, "CT", "06901"), date, time: "10:00", passengers: "2", class: "sedan", tip: "0", action: "pay" }), { now: NOW });
    const at = { ...trip, legs: trip.legs.map((item) => ({ ...item, ride: ride(431, 30) })) };
    assert.equal(priceTrip(at, ON).total, 22900 - LESS, `picked Stamford, CT ${date}`);
    const far = { ...trip, legs: trip.legs.map((item) => ({ ...item, ride: ride(591, 30) })) };
    assert.equal(priceTrip(far, ON).total, tn("sedan", 591, ["NY", "CT"]) - LESS, `past 59 miles ${date}`);
  }
});

await test("a town typed with its state after a space instead of a comma, or as D.C., is held like the town with a comma: JFK to 1 Railroad Ave, Greenwich CT and to 500 Communipaw Ave, Jersey City NJ, LaGuardia to Old Greenwich CT, Times Square to Philadelphia PA, Atlantic City NJ, King of Prussia PA and Washington, D.C., both ways and on every date, while a street named for a town in another town or a town with a longer name is not", async () => {
  for (const [from, to, cap, tenths] of [
    [{ id: "jfk" }, "1 Railroad Ave, Greenwich CT", "jfk-greenwich", 380],
    [{ id: "jfk-t4" }, "500 Communipaw Ave, Jersey City NJ", "jfk-hudson", 388],
    [{ id: "lga" }, "1 Sound Beach Ave, Old Greenwich CT", "lga-greenwich", 268],
    [TIMES_SQUARE, "1500 Market St, Philadelphia PA", "philadelphia", 955],
    [TIMES_SQUARE, "Borgata, Atlantic City NJ", "atlantic-city", 1295],
    [TIMES_SQUARE, "160 N Gulph Rd, King of Prussia PA", "king-of-prussia", 1100],
    [TIMES_SQUARE, "50 Massachusetts Ave NE, Washington, D.C.", "washington", 2265],
  ]) {
    for (const date of DATES) {
      for (const [a, b] of [[from, to], [to, from]]) {
        const trip = await book(a, b, date, [ride(tenths, 30)]);
        for (const cls of ALL_IN) {
          const want = capTotal(cap, cls) - LESS;
          assert.equal(northCap(trip, trip.legs[0], cls), want, `${JSON.stringify([a, b])} ${cls} ${date}`);
          assert.ok(priceTrip({ ...trip, class: cls }, ON).total <= want, `${JSON.stringify([a, b])} ${cls} ${date}`);
        }
      }
    }
  }
  for (const [from, to, tenths] of [[{ id: "jfk" }, "10 Westport Ct, Norwalk, CT", 400], [{ id: "ewr" }, "Greenwich Ct, Fair Lawn, NJ", 200], [TIMES_SQUARE, "1 Main St, New Philadelphia, PA", 1000]]) {
    for (const date of DATES) {
      const trip = await book(from, to, date, [ride(tenths, 30)]);
      for (const cls of ALL_IN) assert.equal(northCap(trip, trip.legs[0], cls), null, `${to} ${cls} ${date}`);
    }
  }
});

if (failures) {
  console.error(`\n${failures} True North cap test(s) failed`);
  process.exit(1);
}
console.log("\nAll True North cap tests passed");
