import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

Object.assign(process.env, { GOOGLE_MOCK: "true", PLACE_TICKET_SECRET: "hpn-ticket-secret-0123456789abcdef0", BOOKING_REF_SECRET: "hpn-ref-secret-0123456789abcdef0" });
delete process.env.GOOGLE_MAPS_SERVER_KEY;
globalThis.fetch = async (url) => {
  throw new Error(`no network in this test: ${url}`);
};

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const T = await import("../api/_trip.mjs");
const R = await import("../api/_rates.mjs");
const PL = await import("../api/_places.mjs");
const P = await import("../api/_prices.mjs");
const K = await import("../api/_ticket.mjs");
const E = await import("../api/_edits.mjs");
const S = await import("../api/_stripe.mjs");
const M = await import("../api/_mail.mjs");
const C = await import("../api/_copy.mjs");
const LIVE = JSON.parse(readFileSync(join(ROOT, "test", "fixtures", "live-book-113.json"), "utf8"));
const { POST: placesPost } = await import("../api/places.mjs");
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
const SITE = "https://www.nycluxride.com";
const ME = { name: "Ana Lopez", email: "ana.lopez@example.com", phone: "+1 212 555 0100", rider: "me", reach: "phone" };
const HPN = { sedan: 25000, suv: 29000, premium: 32500, electric: 35000, first: 42000 };
const CARS = Object.keys(HPN);
const SPRINTERS = Object.keys(R.VEHICLES).filter((key) => R.VEHICLES[key].cls === "sprinter");
const CITY = [["manhattan", "350 5th Ave, New York, NY 10118"], ["brooklyn", "277 Bedford Ave, Brooklyn, NY 11211"], ["queens", "35-01 Ditmars Blvd, Queens, NY 11105"], ["bronx", "1 Fordham Plaza, Bronx, NY 10458"], ["staten-island", "1 Bay St, Staten Island, NY 10301"]];
const ENDS = ["hpn", "hpn-million", "hpn-atlantic", "hpn-signature"].map((id) => ({ text: PL.localById(id).label, id }));
const MANHATTAN = { text: CITY[0][1] };
const GREENWICH = { text: "10 Elm St, Greenwich, CT 06830" };
const JFK = { text: PL.localById("jfk").label, id: "jfk" };
const fieldsOf = (from, to, extra = {}) => ({ trip_type: "one", from_text: from.text, ...(from.id && { from_id: from.id }), to_text: to.text, ...(to.id && { to_id: to.id }), date: "2026-12-20", time: "10:00", passengers: "2", class: "sedan", tip: "0", action: "pay", ...extra });
const withGoogle = async (on, fn) => {
  const keep = process.env.GOOGLE_MOCK;
  if (on) process.env.GOOGLE_MOCK = "true";
  else delete process.env.GOOGLE_MOCK;
  try {
    return await fn();
  } finally {
    process.env.GOOGLE_MOCK = keep;
  }
};
const priced = (fields, table = FACTORY) =>
  withTables(table, async () => {
    const trip = await T.resolveTrip(T.readInput(fields), { now: NOW });
    const check = T.checkTrip(trip, NOW, ON);
    const price = (cls, vehicle = "") => T.classReason({ ...trip, class: cls, vehicle }, cls) || T.priceTrip({ ...trip, class: cls, vehicle }, ON);
    return { trip, check, prices: Object.fromEntries([...CARS.map((cls) => [cls, price(cls)]), ["vip", price("vip")], ...SPRINTERS.map((key) => [key, price("sprinter", key)])]) };
  });

await test("Westchester (HPN) and each of its three FBOs to and from every borough pays the owner's price in Executive Sedan $250, Business SUV $290, Business Premium SUV $325, Electric Class $350 and First Class $420, with a route and without, as an all-in total with $12.76 of tolls and airport fees, and the VIP First Class SUV $400 to and from all five", async () => {
  assert.deepEqual(R.AIRPORT_PLACES, ["jfk", "lga", "ewr", "teb", "hpn"]);
  assert.deepEqual(ENDS.map((end) => PL.localById(end.id).zone), ["hpn", "hpn", "hpn", "hpn"]);
  for (const google of [true, false]) {
    await withGoogle(google, async () => {
      for (const end of ENDS) {
        for (const [zone, text] of CITY) {
          for (const [from, to] of [[end, { text }], [{ text }, end]]) {
            const { trip, check, prices } = await priced(fieldsOf(from, to));
            assert.deepEqual(check, { kind: "price", reason: "", hold: "" }, `${from.text} to ${to.text}`);
            assert.deepEqual(trip.legs.map((leg) => [leg.from, leg.to].sort().join(" ")), [["hpn", zone].sort().join(" ")]);
            for (const cls of CARS) {
              const price = prices[cls];
              assert.deepEqual([price.total, price.fare + price.fee + price.tolls, price.tolls, price.service, price.lines.map((line) => line.label)], [HPN[cls], HPN[cls], 1276, "airport", [C.LABELS.fare, C.LABELS.fee, C.LABELS.tolls]], `${cls} ${from.text} to ${to.text} google ${google}`);
              assert.equal(price.fee, T.feeOf(price.fare), cls);
            }
            assert.deepEqual([prices.vip.total, prices.vip.fare, prices.vip.fee, prices.vip.tolls, prices.vip.service, prices.vip.lines.map((line) => line.label), prices.vip.notes], [40000, 35714, 4286, 0, "airport", [C.LABELS.fare, C.LABELS.fee], [C.NOTES.flatTolled, C.POLICY.later.airport]], `vip ${from.text} to ${to.text} google ${google}`);
          }
        }
      }
    });
  }
});

await test("a round trip, a stop and a gratuity at Westchester follow the other airports: each ride pays the owner's price, a stop pays the higher of the price plus $20 and the whole route plus $20, and the gratuity is a share of the Fare line", async () => {
  const back = await priced(fieldsOf(ENDS[0], { text: CITY[1][1] }, { return: "1", return_date: "2026-12-22", return_time: "18:00" }));
  for (const cls of CARS) assert.deepEqual([back.prices[cls].total, back.prices[cls].legs.map((leg) => leg.total)], [2 * HPN[cls], [HPN[cls], HPN[cls]]], cls);
  const stop = await priced(fieldsOf(ENDS[0], MANHATTAN, { stop1_text: CITY[4][1] }));
  for (const cls of CARS) {
    const price = stop.prices[cls];
    assert.ok(price.total >= HPN[cls] + R.STOP_FEE_CENTS && price.stopCount === 1, `${cls} ${price.total}`);
  }
  const tip = await priced(fieldsOf(ENDS[1], MANHATTAN, { tip: "20" }));
  for (const cls of CARS) assert.deepEqual([tip.prices[cls].tip, tip.prices[cls].total], [R.percentCents(tip.prices[cls].fare, "20"), HPN[cls] + R.percentCents(tip.prices[cls].fare, "20")], cls);
});

await test("Westchester County Airport typed or picked from Google is Westchester with the Westchester sales tax area 5581, and an ordinary 10604 street address stays outside New York City", async () => {
  assert.deepEqual(PL.classifyText("Westchester County Airport"), { zone: "hpn", id: "hpn" });
  assert.deepEqual(PL.classifyText("HPN"), { zone: "hpn", id: "hpn" });
  assert.equal(PL.classifyText("11 New King St, White Plains, NY 10604").zone, "outside");
  const label = "Westchester County Airport, White Plains, NY";
  const res = await placesPost(new Request(`${SITE}/api/places`, { method: "POST", headers: { "content-type": "application/json", origin: SITE }, body: JSON.stringify({ action: "pick", id: "mock-hpn", label, session: "3f2b8c1e-4a5d-4e6f-9a7b-1c2d3e4f5a6b", proof: K.placeProof("mock-hpn", label) }) }));
  const body = await res.json();
  assert.deepEqual([body.zone, body.area, body.airport], ["hpn", "Westchester (HPN)", true]);
  assert.deepEqual(K.verifyTicket(body.ticket, label, Date.now()), { id: "mock-hpn", zone: "hpn", expired: false, region: "5581", zip: "10604", at: { lat: 41.06696, lng: -73.70758 } });
  const picked = await priced({ ...fieldsOf({ text: label }, MANHATTAN), from_ticket: body.ticket });
  assert.deepEqual([picked.trip.ends.from.zone, picked.trip.ends.from.region, picked.prices.suv.total], ["hpn", "5581", HPN.suv]);
  const listed = await priced(fieldsOf(ENDS[0], MANHATTAN));
  assert.deepEqual([listed.trip.ends.from.region, T.legTax([listed.trip.ends.from, listed.trip.ends.to])], ["5581", { area: "5581", percent: "8.375" }]);
  assert.equal(PL.zoneRegion("hpn"), "");
  assert.deepEqual(["jfk", "lga", "ewr", "teb"].map(PL.zoneRegion), [R.NYC_TAX_AREA, R.NYC_TAX_AREA, "NJ", "NJ"]);
});

await test("every Sprinter at Westchester keeps its price by distance and time from the route, one way, both ways and with a stop, no Westchester floor, and with no route it asks to send a price", async () => {
  assert.ok(SPRINTERS.every((key) => !Object.hasOwn(R.AIRPORT_TOTALS[key], "hpn") && !Object.hasOwn(R.AIRPORT_FARES[key], "hpn")));
  for (const [from, to] of [[ENDS[0], MANHATTAN], [MANHATTAN, ENDS[2]], [ENDS[1], { text: CITY[2][1] }]]) {
    const { trip, prices } = await priced(fieldsOf(from, to, { return: "1", return_date: "2026-12-22", return_time: "18:00" }));
    assert.ok(trip.legs.length === 2 && trip.legs.every((leg) => leg.ride && !leg.flat), JSON.stringify(trip.legs));
    for (const key of SPRINTERS) {
      const price = prices[key];
      const want = trip.legs.map((leg) => T.priceRide(key, leg.ride, ["airport-other", leg.to]).total);
      assert.deepEqual([price.legs.map((leg) => leg.total), price.service], [want, "distance"], `${key} ${from.text} to ${to.text}`);
    }
  }
  const stop = await priced(fieldsOf(ENDS[0], MANHATTAN, { stop1_text: CITY[1][1] }));
  const leg = stop.trip.legs[0];
  assert.ok(leg.plain && leg.plain.ride, "the direct route is asked for, as it was for Westchester before");
  for (const key of SPRINTERS) assert.equal(stop.prices[key].total, Math.max(T.priceRide(key, leg.plain.ride, []).total + R.STOP_FEE_CENTS, T.priceRide(key, leg.ride, []).total), key);
  await withGoogle(false, async () => {
    const { check, prices } = await priced(fieldsOf(ENDS[0], MANHATTAN));
    assert.deepEqual(check, { kind: "price", reason: "", hold: "" });
    for (const key of SPRINTERS) assert.equal(prices[key], "no-airport", key);
    for (const cls of CARS) assert.equal(prices[cls].total, HPN[cls], cls);
  });
});

await test("Westchester to a place outside New York City or to another airport keeps its price by distance: no Westchester floor on Electric Class, the True North cap to Greenwich still holds the all-in classes, and JFK's own floor still applies", async () => {
  for (const [from, to] of [[ENDS[0], GREENWICH], [GREENWICH, ENDS[3]]]) {
    const { trip, prices } = await priced(fieldsOf(from, to));
    assert.equal(trip.legs[0].reason, "");
    assert.equal(prices.electric.fare, T.priceRide("electric", trip.legs[0].ride, []).fare, "no floor at the Westchester fare");
    assert.ok(prices.electric.total < HPN.electric);
    for (const cls of ["sedan", "suv", "premium", "first"]) {
      const cap = T.northCap(trip, trip.legs[0], cls);
      assert.equal(cap, R.TRUE_NORTH_CAPS["hpn-greenwich"].totals[cls] - R.TRUE_NORTH_LESS_CENTS, cls);
      assert.ok(prices[cls].total <= cap && prices[cls].service === "distance", cls);
    }
  }
  const { prices } = await priced(fieldsOf(ENDS[0], JFK));
  assert.ok(prices.electric.total >= R.AIRPORT_TOTALS.electric.jfk && prices.electric.total < HPN.electric, String(prices.electric.total));
  for (const cls of ["sedan", "suv", "premium", "first"]) assert.equal(prices[cls].service, "distance", cls);
});

await test("meet and greet, flights and codes work at Westchester as at the other fixed-price airports: offered on a pickup there and from its FBOs, never on a drop-off, the flight kept, and a code counts it an airport trip", async () => {
  for (const end of ENDS) {
    const { trip } = await priced(fieldsOf(end, MANHATTAN, { meet: "1", flight: "DL 401" }));
    assert.deepEqual([trip.meetOffered, trip.meet, trip.flight, T.codeTrip(trip)], [true, true, "DL 401", "airport"], end.id);
  }
  const { trip } = await priced(fieldsOf(MANHATTAN, ENDS[0], { meet: "1" }));
  assert.deepEqual([trip.meetOffered, trip.meet, T.codeTrip(trip)], [false, false, "airport"]);
  const isp = await priced(fieldsOf({ text: PL.localById("isp").label, id: "isp" }, MANHATTAN, { meet: "1" }));
  assert.deepEqual([isp.trip.meetOffered, T.codeTrip(isp.trip)], [false, "city"]);
});

await test("a price book with no Westchester keys, like the live 113 key book, is filled with the owner's numbers, a book with only some of them is refused, and the five keys are new at the end of the book", async () => {
  assert.deepEqual(P.AIRPORT_KEYS, ["air.suv.hpn", "air.premium.hpn", "air.first.hpn", "air.sedan.hpn", "nyc.electric.hpn"]);
  assert.deepEqual(P.KEY_NAMES.slice(113, 118), P.AIRPORT_KEYS);
  assert.deepEqual(P.AIRPORT_KEYS.map((key) => P.FACTORY_BOOK[key]), [HPN.suv, HPN.premium, HPN.first, HPN.sedan, HPN.electric]);
  assert.deepEqual(P.AIRPORT_KEYS.map((key) => [P.keySpec(key).min, P.keySpec(key).max, P.keySpec(key).nullable]), [[9000, 100000, true], [9000, 100000, true], [9000, 100000, true], [9000, 100000, true], [9000, 100000, false]]);
  const live = LIVE.book;
  assert.equal(P.AIRPORT_KEYS.some((key) => Object.hasOwn(live, key)), false);
  const filled = P.fillBook(live);
  assert.deepEqual([P.checkBook(filled), P.AIRPORT_KEYS.map((key) => filled[key]), Object.keys(live).every((key) => filled[key] === live[key])], [[], P.AIRPORT_KEYS.map((key) => P.FACTORY_BOOK[key]), true]);
  assert.deepEqual(P.checkBook(P.fillBook({ ...live, "air.suv.hpn": 30000 })).map((p) => `${p.key} ${p.code}`), [...P.AIRPORT_KEYS.slice(1), ...P.KEY_NAMES.slice(118)].map((key) => `${key} missing`));
  assert.deepEqual(P.checkBook({ ...filled, "nyc.sprinter-executive.hpn": 45000 }).map((p) => `${p.key} ${p.code}`), ["nyc.sprinter-executive.hpn unknown"]);
  const loader = P.priceLoader({ env: () => ({}), snapshot: LIVE });
  assert.equal((await loader.load()).source, "defaults");
  const table = P.tablesOf(filled);
  for (const [zone, text] of CITY) {
    const { prices } = await priced(fieldsOf({ text }, ENDS[0]), table);
    for (const cls of CARS) assert.equal(prices[cls].total, HPN[cls], `${cls} ${zone}`);
  }
  const jfk = await priced(fieldsOf(JFK, MANHATTAN), table);
  assert.equal(jfk.prices.sedan.total, live["air.sedan.jfk"], "the owner's other prices stay");
});

await test("a saved book with new Westchester numbers is what every borough pays both ways, other airports keep their prices, and Automatic prices Westchester by distance as before, capped at True North", async () => {
  const book = { ...P.fillBook(LIVE.book), "air.sedan.hpn": 26000, "air.first.hpn": 43500, "nyc.electric.hpn": 36000 };
  assert.deepEqual(P.checkBook(book), []);
  const table = P.tablesOf(book);
  assert.deepEqual(table.FLAT_KEEP.sedan.hpn, R.OWNER_PLACES.hpn);
  for (const [zone, text] of CITY) {
    for (const [from, to] of [[ENDS[0], { text }], [{ text }, ENDS[2]]]) {
      const { prices } = await priced(fieldsOf(from, to), table);
      assert.deepEqual([prices.sedan.total, prices.first.total, prices.electric.total, prices.suv.total], [26000, 43500, 36000, HPN.suv], zone);
    }
  }
  const automatic = P.tablesOf({ ...book, "air.sedan.hpn": null });
  assert.equal(Object.hasOwn(automatic.FLAT_KEEP.sedan, "hpn"), false);
  for (const [zone, text] of CITY) {
    const { trip, prices } = await priced(fieldsOf(ENDS[0], { text }), automatic);
    const leg = trip.legs[0];
    const tn = withTables(automatic, () => T.allInTotal("sedan", T.pricedTenths(leg.ride), ["NY", "NY"]));
    const cap = withTables(automatic, () => T.northCap(trip, leg, "sedan"));
    assert.deepEqual([prices.sedan.total, prices.sedan.service, prices.suv.total], [cap === null ? tn : Math.min(tn, cap), "distance", HPN.suv], zone);
  }
  const figures = await P.timesSquare(table, "2026-12-20");
  assert.deepEqual([figures.air.sedan.hpn, figures.nyc.electric.hpn, Object.hasOwn(figures.nyc[SPRINTERS[0]], "hpn")], [26000, 36000, false]);
  assert.equal(P.autoText("air.sedan.hpn", await P.timesSquare(automatic, "2026-12-20")), "Automatic, $206 from Times Square");
});

await test("the portal names the Westchester prices for New York City, with their own card under the Airport section and no Sprinter row, and its typed hint knows the Westchester zone", () => {
  assert.deepEqual(P.AIRPORT_KEYS.map(P.keyLabel), ["Business SUV, Westchester and New York City", "Business Premium SUV, Westchester and New York City", "First Class, Westchester and New York City", "Executive Sedan, Westchester and New York City", "Electric Class, Westchester and New York City"]);
  assert.equal(P.keyLabel("air.sedan.jfk"), "Executive Sedan, JFK and Manhattan");
  assert.deepEqual(P.AIRPORT_KEYS.map((key) => P.keySpec(key).section), Array(5).fill("airport"));
  const portal = readFileSync(join(ROOT, "portal", "portal.js"), "utf8");
  assert.ok(portal.includes('const placeOf = (row) => (/ and Manhattan$/.test(row.label) ? "Manhattan" : "Any New York City address");'));
  assert.ok(portal.includes('`${rows.some((row) => row.group === "air") ? "Sprinters" : "Other cars"} to and from ${name} are priced by distance.`'));
  assert.ok(P.AIRPORT_KEYS.every((key) => / and New York City$/.test(P.keyLabel(key))), "every Westchester row reads Any New York City address");
  assert.ok(portal.includes('const AIRPORT_ZONES = ["jfk", "lga", "ewr", "teb", "hpn", "airport-other"];'));
});

await test("Edit ride puts a Westchester trip with New York City on its flat price for the cars and by distance for a Sprinter or a place outside the city, and a ride booked before keeps its stored zones", () => {
  const at = Date.parse("2026-12-08T12:00:00Z");
  const booking = { id: "b1", state: "confirmed", service: "airport", direction: "from-airport", airport: "jfk", pickup_at: "2026-12-14T19:30:00+00:00", booked_at: "2026-12-01T15:00:00+00:00", return_at: null, from_text: "JFK Terminal 4", to_text: CITY[0][1], car_class: "suv", vehicle: null, vehicle_name: "Business SUV", passengers: 2, legs: [{ leg: 1, status: null }], ends: null, rider_name: "Ana Lopez" };
  const hpn = { from: { text: PL.localById("hpn-million").label, id: "hpn-million" } };
  assert.deepEqual(["service", "airport", "direction"].map((key) => E.planEdit(booking, { fields: hpn }, at).next[key]), ["airport", "hpn", "from-airport"]);
  assert.equal(E.planEdit({ ...booking, car_class: "electric", vehicle_name: "Electric Class" }, { fields: hpn }, at).next.service, "airport");
  assert.equal(E.planEdit({ ...booking, car_class: "sprinter", vehicle: "sprinter-executive", vehicle_name: "Executive Luxury Sprinter" }, { fields: hpn }, at).next.service, "distance");
  assert.equal(E.planEdit({ ...booking, to_text: "1 Main St, Greenwich, CT 06830", ends: { to: { zone: "outside", place: "" } } }, { fields: hpn }, at).next.service, "distance");
  const old = { ...booking, service: "distance", airport: "airport-other", from_text: PL.localById("hpn").label, ends: { from: { zone: "airport-other", place: "hpn" } } };
  assert.equal(E.planEdit(old, { fields: { to: { text: CITY[1][1], ticket: K.signTicket("ChIJbedford", "brooklyn", CITY[1][1], at) } } }, at).next.service, "distance");
  assert.equal(E.planEdit({ ...old, ends: null }, { fields: { to: { text: CITY[1][1], ticket: K.signTicket("ChIJbedford", "brooklyn", CITY[1][1], at) } } }, at).next.service, "distance");
});

await test("Checkout, the descriptor and the emails treat Westchester like the other fixed-price airports: HPN on the card statement for a flat ride, the FBO lobby for meet and greet at a Westchester FBO, the terminal at the airport itself", async () => {
  const build = async (fields) => {
    const trip = await T.resolveTrip(T.readInput({ ...fields, ...ME }), { now: NOW });
    const price = T.priceTrip(trip, ON);
    const params = S.sessionParams(trip, price, "25208695", ON, NOW, SITE);
    const metadata = Object.fromEntries([...params].filter(([key]) => key.startsWith("metadata[")).map(([key, value]) => [key.slice(9, -1), value]));
    const meet = [...Array(12).keys()].map((i) => params.get(`line_items[${i}][price_data][product_data][name]`) === C.LABELS.meet && params.get(`line_items[${i}][price_data][product_data][description]`)).find(Boolean) || null;
    return { params, metadata, meet, price };
  };
  const fbo = await build(fieldsOf(ENDS[1], MANHATTAN, { class: "suv", meet: "1" }));
  assert.deepEqual([fbo.price.total, fbo.meet, fbo.params.get("payment_intent_data[statement_descriptor_suffix]"), fbo.metadata.airport], [HPN.suv + R.MEET_AND_GREET, C.LABELS.meetFbo, "HPN DEC20", "hpn"]);
  const main = await build(fieldsOf(ENDS[0], MANHATTAN, { class: "suv", meet: "1" }));
  assert.equal(main.meet, C.LABELS.meetDescription);
  const session = (metadata) => ({ id: "cs_test_hpnprices00000000000000001", livemode: false, status: "complete", payment_status: "paid", amount_total: Number(metadata.total_cents), currency: "usd", client_reference_id: metadata.ref, customer_details: { email: ME.email, name: ME.name, phone: ME.phone }, payment_intent: "pi_test_hpnprices0001", metadata });
  const letters = M.bookingLetters(session(fbo.metadata), { owners: ["owner@example.com"], from: { name: "NYC LUX RIDE", address: "info@nycluxride.com" } }, NOW.getTime());
  assert.ok(letters.every((letter) => letter.text.includes(C.MAIL.where.lobbySign)), "the FBO lobby with a name sign");
  const sprinter = await build(fieldsOf(ENDS[0], MANHATTAN, { class: "sprinter", sprinter: "sprinter-executive" }));
  assert.equal(sprinter.params.get("payment_intent_data[statement_descriptor_suffix]"), "RIDE DEC20");
});

await test("the booking pages list Westchester and its FBOs in the Westchester zone, and the booking and confirmation scripts treat it as a fixed-price airport with meet and greet", () => {
  const pages = ["book.html", "index.html"].map((file) => readFileSync(join(ROOT, file), "utf8"));
  for (const html of pages) for (const id of ["hpn", "hpn-million", "hpn-atlantic", "hpn-signature"]) assert.ok(html.includes(`data-id="${id}" data-zone="hpn"`), id);
  const script = (name) => readFileSync(join(ROOT, "assets", readdirSync(join(ROOT, "assets")).find((file) => new RegExp(`^${name}\\..*\\.js$`).test(file))), "utf8");
  assert.ok(script("pay").includes("AZ=/^(jfk|lga|ewr|teb|hpn|airport-other)$/,PZ=/^(jfk|lga|ewr|teb|hpn)$/"));
  assert.ok(script("pay").includes('tc(N("meet-bc"),PJ()?"Your driver waits in the FBO lobby'));
  assert.ok(script("done").includes("az=(i,z)=>/^(jfk|lga|ewr|teb|hpn)(-|$)/.test(i)||/^(jfk|lga|ewr|teb|hpn|airport-other)$/.test(z)"));
});

await test("Westchester typed as an airport in White Plains 10604 is Westchester: the owner's price to every borough both ways, a Sprinter priced along the typed address as before, and the True North cap to Greenwich as before, and typed with its code but no ZIP code it still asks for the ZIP code", async () => {
  const typed = ["Westchester County Airport (HPN), White Plains, NY 10604", "HPN Airport, White Plains, NY 10604", "Westchester County Airport, 240 Airport Rd, White Plains, NY 10604"];
  for (const text of typed) assert.deepEqual(PL.classifyText(text), { zone: "hpn", id: text.startsWith("Westchester County Airport,") ? "hpn" : "" }, text);
  for (const text of ["Westchester County Airport (HPN)", "Westchester County Airport HPN"]) {
    assert.deepEqual(PL.classifyText(text), { zone: "airport-other", id: "" }, text);
    for (const [, city] of [...CITY, ["", GREENWICH.text]]) {
      for (const [from, to, field] of [[{ text }, { text: city }, "from_text"], [{ text: city }, { text }, "to_text"]]) {
        assert.deepEqual((await priced(fieldsOf(from, to))).check, { kind: "quote", reason: "unplaced", field }, `${from.text} to ${to.text}`);
      }
    }
  }
  for (const [from, to] of [[{ text: typed[0] }, MANHATTAN], [MANHATTAN, { text: typed[0] }]]) {
    const coded = await priced(fieldsOf(from, to));
    const plain = await priced(fieldsOf(from.text === typed[0] ? { text: typed[1] } : from, to.text === typed[0] ? { text: typed[1] } : to));
    const end = from.text === typed[0] ? coded.trip.ends.from : coded.trip.ends.to;
    assert.deepEqual([end.zone, end.place, end.id], ["hpn", "", ""], `${from.text} to ${to.text}`);
    for (const key of SPRINTERS) assert.equal(coded.prices[key].total, plain.prices[key].total, `${key} ${from.text} to ${to.text}`);
  }
  assert.deepEqual(PL.classifyText("LaGuardia Airport (LGA)"), { zone: "lga", id: "lga" });
  assert.deepEqual(PL.classifyText("Teterboro Airport (TEB)"), { zone: "teb", id: "teb" });
  assert.equal(PL.classifyText("Westchester County Airport Hilton, White Plains, NY 10604").zone, "outside");
  assert.deepEqual(PL.classifyText("240 Airport Road, White Plains, NY 10604"), { zone: "hpn", id: "hpn" });
  assert.equal(PL.classifyText("10 Airport Road, White Plains, NY 10604").zone, "outside");
  assert.equal(PL.classifyText("Republic Airport, Farmingdale, NY 11735").zone, "airport-other");
  assert.deepEqual(PL.classifyText("Regional Airport, Columbus, OH 10604"), { zone: "airport-other", id: "" });
  for (const text of typed) {
    for (const [zone, city] of CITY) {
      for (const [from, to] of [[{ text }, { text: city }], [{ text: city }, { text }]]) {
        const { check, prices } = await priced(fieldsOf(from, to));
        assert.equal(check.kind, "price", `${from.text} to ${to.text}`);
        for (const cls of CARS) assert.equal(prices[cls].total, HPN[cls], `${cls} ${from.text} to ${to.text} ${zone}`);
      }
    }
  }
  const ride = { tenths: 90, minutes: 18, tolls: 0 };
  const greenwich = async (fields) => {
    const placed = await T.placeTrip(T.readInput({ ...fieldsOf({ text: "" }, { text: "" }), ...fields }), {});
    const trip = { ...placed, legs: placed.legs.map((leg) => ({ ...leg, reason: "", ride })) };
    return Object.fromEntries(["sedan", "suv", "premium", "first"].map((cls) => [cls, T.priceTrip({ ...trip, class: cls, vehicle: "" }).total]));
  };
  const base = { sedan: 13900, suv: 16200, premium: 19300, first: 24900 };
  assert.deepEqual(Object.fromEntries(Object.entries(R.TRUE_NORTH_CAPS["hpn-greenwich"].totals).map(([cls, total]) => [cls, total - R.TRUE_NORTH_LESS_CENTS])), base);
  for (const text of ["HPN Airport, White Plains, NY 10604", "Westchester County Airport (HPN), White Plains, NY 10604"]) {
    assert.deepEqual(await greenwich({ from_text: text, to_text: GREENWICH.text }), base, text);
    assert.deepEqual(await greenwich({ from_text: GREENWICH.text, to_text: text }), base, text);
  }
  const label = "Westchester County Airport, White Plains, NY";
  const old = K.signTicket("mock-hpn", "airport-other", label, Date.now(), 0, "5581", "10604");
  assert.deepEqual(await greenwich({ from_text: label, from_ticket: old, to_text: GREENWICH.text }), base, "a place ticket from before the change");
});

await test("a Google pick of a Westchester FBO is Westchester even when Google does not tag it an airport, like the Teterboro FBOs, and other places in 10604 stay outside", () => {
  const part = (types, longText, shortText = longText) => ({ types, longText, shortText });
  const place = (zip, address, types = ["point_of_interest", "establishment"]) => ({ types, formattedAddress: address, addressComponents: [part(["administrative_area_level_1"], "New York", "NY"), part(["administrative_area_level_2"], "Westchester County"), part(["postal_code"], zip), part(["country"], "United States", "US")] });
  for (const name of ["Signature Flight Support HPN", "Million Air White Plains", "Atlantic Aviation HPN", "Signature Aviation"]) assert.equal(PL.classifyPlace(place("10604", "Tower Rd, White Plains, NY 10604, USA"), name), "hpn", name);
  assert.equal(PL.classifyPlace(place("10604", "240 Airport Rd, White Plains, NY 10604, USA", ["airport"]), "Westchester County Airport"), "hpn");
  assert.equal(PL.classifyPlace(place("10604", "80 W Red Oak Ln, White Plains, NY 10604, USA", ["lodging"]), "Renaissance Westchester Hotel"), "outside");
  assert.equal(PL.classifyPlace(place("11735", "Farmingdale, NY 11735, USA"), "Atlantic Aviation FRG"), "outside");
});

await test("Edit ride moves a Westchester ride between its flat price and distance when only the car changes, and a class change elsewhere or on a ride booked before leaves the service alone", () => {
  const at = Date.parse("2026-12-08T12:00:00Z");
  const ride = { id: "b1", state: "confirmed", direction: "from-airport", airport: "hpn", pickup_at: "2026-12-14T19:30:00+00:00", booked_at: "2026-12-01T15:00:00+00:00", return_at: null, from_text: PL.localById("hpn").label, to_text: CITY[0][1], passengers: 2, legs: [{ leg: 1, status: null }], ends: null, rider_name: "Ana Lopez" };
  const suv = { ...ride, service: "airport", car_class: "suv", vehicle: null, vehicle_name: "Business SUV" };
  const sprinter = { ...ride, service: "distance", car_class: "sprinter", vehicle: "sprinter-executive", vehicle_name: "Executive Luxury Sprinter" };
  const toSprinter = E.planEdit(suv, { fields: { class: "sprinter", vehicle: "sprinter-executive" } }, at);
  assert.deepEqual([toSprinter.next.service, toSprinter.fields.service], ["distance", "distance"]);
  const toSuv = E.planEdit(sprinter, { fields: { class: "suv" } }, at);
  assert.deepEqual([toSuv.next.service, toSuv.fields.service, toSuv.next.airport, toSuv.next.direction], ["airport", "airport", "hpn", "from-airport"]);
  assert.equal(E.planEdit(suv, { fields: { class: "first" } }, at).fields.service, undefined);
  const jfk = { ...suv, airport: "jfk", from_text: PL.localById("jfk").label };
  assert.equal(E.planEdit(jfk, { fields: { class: "sprinter", vehicle: "sprinter-executive" } }, at).fields.service, undefined);
  const old = { ...suv, service: "distance", airport: "airport-other", ends: { from: { zone: "airport-other", place: "hpn" } } };
  assert.equal(E.planEdit(old, { fields: { class: "sprinter", vehicle: "sprinter-executive" } }, at).fields.service, undefined);
});

await test("a Westchester ride booked before the change keeps its stored price and zone, and the website price a dispatcher's edit is checked against is today's Westchester price", async () => {
  const now = Date.parse("2026-12-10T12:00:00Z");
  const metadata = { ref: "NLR-OLD001", service: "distance", direction: "from-airport", airport: "airport-other", class: "suv", from_text: PL.localById("hpn").label, to_text: CITY[0][1], zones: "from airport-other, to manhattan", places: "from hpn", date: "2026-12-20", time: "10:00", pickup_at: "2026-12-20T15:00:00.000Z", passengers: "2", meet: "0", tip_percent: "0", legs: "1", fare_cents: "22589", tax_cents: "2711", tolls_cents: "0", tip_cents: "0", total_cents: "25300", name: ME.name, email: ME.email, phone: ME.phone, rider: "me" };
  const row = { service: "distance", direction: "from-airport", airport: "airport-other", car_class: "suv", from_text: metadata.from_text, to_text: metadata.to_text, pickup_at: "2026-12-20T15:30:00.000Z", passengers: 2, rider_name: ME.name, rider_email: ME.email, ends: null, ref: metadata.ref };
  const view = E.overlay({ id: "cs_test_hpnold", livemode: false, metadata, customer_details: {} }, row);
  assert.deepEqual([view.metadata.service, view.metadata.airport, view.metadata.zones, view.metadata.total_cents], ["distance", "airport-other", "from airport-other, to manhattan", "25300"]);
  const website = await E.websitePrice(view, { now });
  assert.deepEqual([website.cents, website.lines.reduce((sum, line) => sum + line.cents, 0), website.lines.at(-1).cents], [HPN.suv, HPN.suv, 1276]);
  const booked = { id: "b1", state: "confirmed", service: "distance", direction: "from-airport", airport: "airport-other", pickup_at: "2026-12-20T15:00:00+00:00", booked_at: "2026-12-09T15:00:00+00:00", return_at: null, from_text: metadata.from_text, to_text: metadata.to_text, car_class: "suv", vehicle: null, vehicle_name: "Business SUV", passengers: 2, legs: [{ leg: 1, status: null }], ends: { from: { zone: "airport-other", place: "hpn" }, to: { zone: "manhattan" } }, rider_name: ME.name };
  const moved = E.planEdit(booked, { fields: { time: "10:30" } }, now);
  assert.deepEqual([moved.next.service, moved.next.airport, Object.keys(moved.fields)], ["distance", "airport-other", ["pickup_at"]]);
});

await test("Westchester has FBOs and no terminals: no terminal picker on the booking page, and no terminal or Terminal not set line on the staff screen, the driver link or the trip sheet", () => {
  assert.deepEqual(Object.keys(PL.TERMINALS), ["jfk", "lga", "ewr"]);
  const pay = readFileSync(join(ROOT, "assets", readdirSync(join(ROOT, "assets")).find((file) => /^pay\..*\.js$/.test(file))), "utf8");
  assert.ok(pay.includes('TMZ={jfk:"1 4 5 6 8",lga:"B C",ewr:"A B C"}'));
  for (const id of ["hpn", "hpn-million", "hpn-atlantic", "hpn-signature"]) {
    const text = PL.localById(id).label;
    for (const [b, end] of [[{ from_text: text, to_text: CITY[0][1], direction: "from-airport", airport: "hpn", ends: { from: { zone: "hpn", place: id } } }, "from"], [{ from_text: CITY[0][1], to_text: `${text}, Terminal 1`, direction: "to-airport", airport: "hpn", ends: null }, "to"]]) {
      assert.deepEqual(E.terminalsOf(b, true), {}, `${id} ${end}`);
      assert.deepEqual(E.terminalsOf(b), {}, `${id} ${end}`);
    }
  }
  assert.deepEqual(Object.keys(E.terminalsOf({ from_text: PL.localById("jfk").label, to_text: CITY[0][1], direction: "from-airport", airport: "jfk" }, true)), ["from"]);
});

if (failures) {
  console.error(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log("\nAll hpn-prices tests passed");
process.exit(0);
