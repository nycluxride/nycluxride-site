import assert from "node:assert/strict";
import { readInput, readSettings, resolveTrip, checkTrip, priceTrip, distanceFare, classReason, laterNotes, nycToUtc } from "../api/_trip.mjs";
import { sessionParams } from "../api/_stripe.mjs";
import { CANADA_PROVINCES, CANADA_CLASSES, DISTANCE_LIMITS, LONG_MILES, VEHICLES } from "../api/_rates.mjs";
import { REASONS } from "../api/_copy.mjs";
import { classifyText, textRegion, placeRegion, classifyPlace, placeFits } from "../api/_places.mjs";
import { routeKey, signRoute, verifyTicket, placeProof } from "../api/_ticket.mjs";
import { POST as BOOK } from "../api/book.mjs";
import { POST as PLACES } from "../api/places.mjs";

const SITE = "https://www.nycluxride.com";
const SESSION = "3f2b8c1e-4a5d-4e6f-9a7b-1c2d3e4f5a6b";
const ON = readSettings({ PAYMENTS_ENABLED: "true" });
const MANHATTAN = "350 5th Ave, New York, NY 10118";
const TORONTO = "CN Tower, 290 Bremner Blvd, Toronto, ON M5V 3L9";
const MONTREAL = "1 Place Ville Marie, Montreal, QC H3B 2B6";
const TOWER = "CN Tower, Bremner Boulevard, Toronto, ON, Canada";
const VILLE_MARIE = "Place Ville Marie, Montreal, QC, Canada";
const PEARSON = "Toronto Pearson International Airport, Silver Dart Drive, Mississauga, ON, Canada";
const CARS = ["suv", "premium", "first", "sedan", "electric", "sprinter"];
const ME = { name: "Ana Lopez", email: "ana.lopez@example.com", phone: "+1 212 555 0100", rider: "me", reach: "phone" };
const ny = (ms) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(ms)).map(({ type, value }) => [type, value]));
  return `${p.year}-${p.month}-${p.day}`;
};
const SOON = ny(Date.now() + 6 * 86400000);
const LATER = ny(Date.now() + 8 * 86400000);
const BASE = { trip_type: "one", date: SOON, time: "10:00", passengers: "2", class: "suv", tip: "0", ...ME };
const ENV_KEYS = ["GOOGLE_MOCK", "BOOK_MOCK", "PAYMENTS_ENABLED", "GOOGLE_MAPS_SERVER_KEY", "GOOGLE_MAPS_BROWSER_KEY", "GOOGLE_MAPS_SIGNING_SECRET"];
const fetchBefore = globalThis.fetch;
const logs = [];
console.error = (...args) => logs.push(args.map(String).join(" "));
const report = (text) => process.stderr.write(`${text}\n`);

let failures = 0;
let nonce = 0;
async function test(name, fn) {
  const keep = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    report(`  FAIL ${name}\n       ${String(err.stack || err.message).split("\n").slice(0, 12).join("\n       ")}`);
  } finally {
    globalThis.fetch = fetchBefore;
    for (const [k, v] of Object.entries(keep)) v === undefined ? delete process.env[k] : (process.env[k] = v);
  }
}

const mocked = () => Object.assign(process.env, { GOOGLE_MOCK: "true", BOOK_MOCK: "true", PAYMENTS_ENABLED: "true" });
const next = () => `nonce-canada-${String(++nonce).padStart(6, "0")}`;
const book = (fields, form = false) =>
  BOOK(new Request(`${SITE}/api/book`, { method: "POST", headers: form ? { "content-type": "application/x-www-form-urlencoded", origin: SITE } : { "content-type": "application/json", accept: "application/json", origin: SITE }, body: form ? new URLSearchParams(fields).toString() : JSON.stringify(fields) }));
const json = async (fields) => (await book({ nonce: next(), ...fields })).json();
const places = async (body) => (await PLACES(new Request(`${SITE}/api/places`, { method: "POST", headers: { "content-type": "application/json", origin: SITE }, body: JSON.stringify(body) }))).json();
const pick = (id, label) => places({ action: "pick", id, label, session: SESSION, proof: placeProof(id, label) });
const stripeSum = (params) => {
  let sum = 0;
  for (let i = 0; params.has(`line_items[${i}][price_data][unit_amount]`); i++) sum += Number(params.get(`line_items[${i}][price_data][unit_amount]`)) * Number(params.get(`line_items[${i}][quantity]`));
  return sum;
};
const totals = (body) => body.classes.map((c) => [c.class, c.total_cents]);
const onlyThree = (body) => body.classes.every((c) => (CANADA_CLASSES.includes(c.class) ? Number.isInteger(c.total_cents) && c.total_cents > 0 && c.reason === "" : c.total_cents === null && c.reason === "canada-class"));
const priced = async (fields, cls) => {
  const trip = await resolveTrip(readInput({ ...fields, class: cls }), { now: Date.now() });
  return { trip, price: priceTrip(trip, ON) };
};
const encode = (points) => {
  let out = "";
  let last = [0, 0];
  for (const item of points) {
    const next = item.map((n) => Math.round(n * 1e5));
    for (let i = 0; i < 2; i++) {
      let value = next[i] - last[i];
      value = value < 0 ? ~(value << 1) : value << 1;
      while (value >= 0x20) {
        out += String.fromCharCode((0x20 | (value & 0x1f)) + 63);
        value >>= 5;
      }
      out += String.fromCharCode(value + 63);
    }
    last = next;
  }
  return out;
};

await test("CANADA_PROVINCES holds Ontario and Quebec, the provinces a car from New York City reaches within the distance limits, and they are the only Canadian ends that are priced", () => {
  assert.deepEqual(CANADA_PROVINCES, ["ON", "QC"]);
  assert.deepEqual(DISTANCE_LIMITS, { miles: 500, minutes: 720 });
  for (const [text, zone, region] of [[TORONTO, "outside", "ON"], [MONTREAL, "outside", "QC"], ["Ottawa, ON K1A 0A9, Canada", "outside", "ON"], ["Vancouver, BC V6B 1A1", "abroad", ""], ["Moncton, NB E1C 4M3", "abroad", ""], ["Mexico City, Mexico", "abroad", ""]]) {
    assert.deepEqual([classifyText(text).zone, textRegion(text)], [zone, region], text);
  }
  const place = (state, country) => ({ addressComponents: [{ longText: state, shortText: state, types: ["administrative_area_level_1", "political"] }, { longText: country, shortText: country, types: ["country", "political"] }], types: ["point_of_interest"] });
  assert.deepEqual([["ON", "CA"], ["QC", "CA"], ["BC", "CA"], ["NS", "CA"], ["ON", "MX"]].map(([s, c]) => [classifyPlace(place(s, c), ""), placeRegion(place(s, c))]), [["outside", "ON"], ["outside", "QC"], ["abroad", ""], ["abroad", ""], ["abroad", ""]]);
  assert.equal(placeFits("outside", { latitude: 43.642566, longitude: -79.387057 }, "ON"), true);
  assert.equal(placeFits("outside", { latitude: 45.501689, longitude: -73.568128 }, "QC"), true);
  assert.equal(placeFits("outside", { latitude: 45.501689, longitude: -73.568128 }, "ON"), false, "a Montreal pin for an Ontario address fails");
  assert.equal(placeFits("outside", { latitude: 40.748441, longitude: -73.985664 }, "QC"), false, "a Manhattan pin for a Quebec address fails");
});

await test("Midtown to the CN Tower, 491.3 miles and 526 minutes with $8.75 of tolls, typed or picked from the list, shows the Executive Sedan, Business SUV and Business Premium SUV priced on the long-distance card, the price lines and the Stripe line items add up to the total in those classes, the Business SUV pays $2,412.08 online by JSON and by form post, and First Class, Electric Class and every Sprinter are the canada-class request", async () => {
  mocked();
  const typed = { ...BASE, from_text: MANHATTAN, to_text: TORONTO };
  const picked = await pick("mock-cn-tower", TOWER);
  assert.deepEqual([picked.kind, picked.zone, picked.area, picked.airport, verifyTicket(picked.ticket, TOWER, Date.now()).region], ["ok", "outside", "Outside New York City", false, "ON"]);
  const chosen = { ...BASE, from_text: MANHATTAN, to_text: TOWER, to_ticket: picked.ticket };
  for (const fields of [typed, chosen]) {
    const options = await json({ ...fields, action: "options" });
    assert.deepEqual([options.kind, options.reason, options.pay, options.ride], ["options", "", true, { kind: "ok", minutes: 526, miles: 491.3, attribution: "Google Maps" }]);
    assert.deepEqual(totals(options), [["suv", 241208], ["premium", 277169], ["first", null], ["sedan", 216252], ["electric", null], ["sprinter", null]]);
    assert.ok(onlyThree(options), JSON.stringify(options.classes));
    assert.ok(options.vehicles.every((v) => v.total_cents === null), JSON.stringify(options.vehicles));
    assert.deepEqual(options.price.lines, [{ label: "Fare", cents: 214583 }, { label: "Service fee", cents: 25750 }, { label: "Tolls", cents: 875 }]);
    assert.equal(options.price.total_cents, 241208);
    assert.ok(decodeURIComponent(options.whatsapp).endsWith("\nTotal shown: $2,412.08"), options.whatsapp);
    const paid = await json({ ...fields, route: options.route });
    assert.deepEqual([paid.kind, "url" in paid], ["pay", true]);
    assert.match((await book({ ...fields, route: options.route, nonce: next() }, true)).headers.get("location"), /^\/booking-confirmed\?session_id=cs_mock_/);
    for (const cls of CARS) {
      const { trip, price } = await priced(fields, cls);
      assert.deepEqual([trip.to, trip.ends.to.region, trip.legs.map((leg) => [leg.reason, leg.ride.tenths, leg.ride.minutes, leg.ride.tolls])], ["outside", "ON", [["", 4913, 526, 875]]], cls);
      if (!CANADA_CLASSES.includes(cls)) {
        assert.deepEqual([checkTrip(trip, Date.now(), ON), classReason(trip, cls)], [{ kind: "price", reason: "canada-class", hold: "" }, "canada-class"], cls);
        const ask = await json({ ...fields, class: cls, route: options.route });
        assert.deepEqual([ask.kind, ask.reason, ask.text, "url" in ask], ["quote", "canada-class", REASONS["canada-class"].text, false], cls);
        assert.equal((await book({ ...fields, class: cls, route: options.route, nonce: next() }, true)).headers.get("location"), "/book#q-canada-class", cls);
        continue;
      }
      assert.deepEqual([checkTrip(trip, Date.now(), ON).kind, classReason(trip, cls)], ["price", ""], cls);
      assert.ok(trip.legs[0].ride.tenths >= LONG_MILES * 10);
      assert.equal(price.fare, distanceFare(cls, 4913, 526), `${cls}: the long-distance card prices the fare`);
      const params = sessionParams(trip, price, "48213592", ON, Date.now(), SITE);
      assert.deepEqual([stripeSum(params), Number(params.get("metadata[total_cents]")), price.lines.reduce((sum, l) => sum + l.cents, 0), price.tolls], [price.total, price.total, price.total, 875], cls);
    }
  }
});

await test("CANADA_CLASSES is the Executive Sedan, Business SUV and Business Premium SUV: each pays to the CN Tower by JSON and form post, a stop in Ontario counts as Canada, and every Sprinter, First Class and Electric Class get the canada-class request with its copy", async () => {
  mocked();
  assert.deepEqual(CANADA_CLASSES, ["sedan", "suv", "premium"]);
  assert.equal(REASONS["canada-class"].text, "For Canada, choose an Executive Sedan, Business SUV or Business Premium SUV, or send us the trip.");
  const fields = { ...BASE, from_text: MANHATTAN, to_text: TORONTO };
  const options = await json({ ...fields, action: "options" });
  for (const cls of CANADA_CLASSES) {
    const want = options.classes.find((c) => c.class === cls).total_cents;
    const quote = await json({ ...fields, class: cls, route: options.route, action: "quote" });
    assert.deepEqual([quote.kind, quote.pay, quote.price.total_cents], ["options", true, want], cls);
    assert.equal((await json({ ...fields, class: cls, route: options.route })).kind, "pay", cls);
    assert.match((await book({ ...fields, class: cls, route: options.route, nonce: next() }, true)).headers.get("location"), /^\/booking-confirmed\?session_id=cs_mock_/, cls);
  }
  for (const vehicle of Object.keys(VEHICLES).filter((key) => VEHICLES[key].cls === "sprinter")) {
    const ask = await json({ ...fields, class: "sprinter", sprinter: vehicle, passengers: "6", route: options.route });
    assert.deepEqual([ask.kind, ask.reason], ["quote", "canada-class"], vehicle);
  }
  const { trip } = await priced({ ...BASE, from_text: MANHATTAN, stop1_text: TORONTO, to_text: "277 Bedford Ave, Brooklyn, NY 11211" }, "first");
  assert.equal(classReason(trip, "first"), "canada-class");
  assert.equal(classReason(trip, "sedan"), "");
  const home = await priced({ ...BASE, from_text: MANHATTAN, to_text: "277 Bedford Ave, Brooklyn, NY 11211" }, "first");
  assert.deepEqual(CARS.map((cls) => classReason(home.trip, cls)), ["", "", "", "", "", ""], "a trip with no Canadian end keeps every class");
});

await test("the CN Tower back to Midtown, 491.9 miles and 485 minutes with $25.54 of tolls, is priced in the three Canada cars and pays, and the round trip prices both rides and pays", async () => {
  mocked();
  const back = await json({ ...BASE, from_text: TORONTO, to_text: MANHATTAN, action: "options" });
  assert.deepEqual([back.kind, back.reason, back.pay], ["options", "", true]);
  assert.deepEqual(totals(back), [["suv", 242014], ["premium", 277786], ["first", null], ["sedan", 217261], ["electric", null], ["sprinter", null]]);
  assert.ok(onlyThree(back), JSON.stringify(back.classes));
  assert.deepEqual(back.price.lines.at(-1), { label: "Tolls", cents: 2554 });
  assert.equal((await json({ ...BASE, from_text: TORONTO, to_text: MANHATTAN, route: back.route })).kind, "pay");
  const round = { ...BASE, from_text: MANHATTAN, to_text: TORONTO, return: "1", return_date: LATER, return_time: "10:00" };
  const both = await json({ ...round, action: "options" });
  assert.deepEqual([both.kind, both.reason, both.pay, both.price.total_cents], ["options", "", true, 241208 + 242014]);
  assert.equal((await json({ ...round, route: both.route })).kind, "pay");
});

await test("Midtown and JFK to Place Ville Marie in Montreal, typed or picked from the list, and back are priced in the three Canada cars and pay online, the Quebec end keeps QC as its region and no New York sales tax", async () => {
  mocked();
  const picked = await pick("mock-ville-marie", VILLE_MARIE);
  assert.deepEqual([picked.zone, verifyTicket(picked.ticket, VILLE_MARIE, Date.now()).region], ["outside", "QC"]);
  const cases = [
    [{ from_text: MANHATTAN, to_text: MONTREAL }, 367.7, 359, 179617, 717],
    [{ from_text: MANHATTAN, to_text: VILLE_MARIE, to_ticket: picked.ticket }, 367.7, 359, 179617, 717],
    [{ from_text: MONTREAL, to_text: MANHATTAN }, 368.1, 364, 181620, 2396],
    [{ from_text: "John F. Kennedy (JFK)", from_id: "jfk", to_text: MONTREAL }, 386.3, 383, null, 717],
    [{ from_text: MONTREAL, to_text: "John F. Kennedy (JFK)", to_id: "jfk" }, 385.9, 378, null, 1836],
  ];
  for (const [ends, miles, minutes, suv, tolls] of cases) {
    const options = await json({ ...BASE, ...ends, action: "options" });
    assert.deepEqual([options.kind, options.reason, options.pay, options.ride.miles, options.ride.minutes], ["options", "", true, miles, minutes], JSON.stringify(ends));
    assert.ok(onlyThree(options), JSON.stringify(totals(options)));
    if (suv) assert.equal(options.price.total_cents, suv);
    assert.equal(options.price.lines.find((l) => l.label.startsWith("Tolls")).cents, tolls, JSON.stringify(options.price.lines));
    assert.ok(!options.price.lines.some((l) => l.label === "NYC sales tax"));
    assert.equal((await json({ ...BASE, ...ends, route: options.route })).kind, "pay", JSON.stringify(ends));
    const { trip } = await priced({ ...BASE, ...ends }, "suv");
    assert.deepEqual([trip.legs[0].salesTax, [trip.ends.from.region, trip.ends.to.region].includes("QC")], [{ area: "", percent: "0" }, true]);
  }
});

await test("Toronto Pearson picked from the list is another airport in Ontario: the trip to Midtown is priced by distance in the three Canada cars with no meet and greet and pays, and an airport typed in Ontario is another airport too while a hotel by it stays an address", async () => {
  mocked();
  const picked = await pick("mock-yyz", PEARSON);
  assert.deepEqual([picked.kind, picked.zone, picked.area, picked.airport, verifyTicket(picked.ticket, PEARSON, Date.now()).region], ["ok", "airport-other", "Other airport", true, "ON"]);
  const fields = { ...BASE, from_text: PEARSON, from_ticket: picked.ticket, to_text: MANHATTAN };
  const options = await json({ ...fields, action: "options" });
  assert.deepEqual([options.kind, options.reason, options.pay, options.ride.miles, options.ride.minutes, options.meet_offered ?? false], ["options", "", true, 491.6, 470, false]);
  assert.ok(onlyThree(options), JSON.stringify(totals(options)));
  assert.equal((await json({ ...fields, route: options.route })).kind, "pay");
  assert.deepEqual(classifyText("Toronto Pearson International Airport, Mississauga, ON L5P 1B2, Canada"), { zone: "airport-other", id: "" });
  assert.deepEqual(classifyText("Sheraton Gateway Hotel, Toronto Pearson International Airport, Mississauga, ON L5P 1C4"), { zone: "outside", id: "" });
});

await test("the server checks fail closed for Canada: a route over DISTANCE_LIMITS is long-trip with no price, a trip that starts and ends in Canada is outside-us with no route lookup, an hourly booking from a place in Ontario is outside-hourly, and a trip to British Columbia, a label from another province or a pin outside the province is never priced", async () => {
  mocked();
  const fields = { ...BASE, from_text: MANHATTAN, to_text: TORONTO };
  const key = routeKey({ address: MANHATTAN }, { address: TORONTO }, nycToUtc(SOON, "10:00").toISOString());
  for (const ride of [[DISTANCE_LIMITS.miles * 10 + 1, 526], [4913, DISTANCE_LIMITS.minutes + 1]]) {
    const long = await json({ ...fields, route: signRoute([[key, ...ride]], Date.now()), action: "options" });
    assert.deepEqual([long.kind, long.reason, "price" in long, long.classes.every((c) => c.total_cents === null)], ["quote", "long-trip", false, true], JSON.stringify(ride));
    const pay = await json({ ...fields, route: signRoute([[key, ...ride]], Date.now()) });
    assert.deepEqual([pay.kind, pay.reason, "url" in pay], ["quote", "long-trip", false]);
  }
  assert.equal((await json({ ...fields, route: signRoute([[key, DISTANCE_LIMITS.miles * 10, DISTANCE_LIMITS.minutes]], Date.now()) })).kind, "pay", "500.0 miles and 720 minutes still pay");
  const tower = await pick("mock-cn-tower", TOWER);
  for (const ends of [{ from_text: TORONTO, to_text: MONTREAL }, { from_text: MONTREAL, to_text: TOWER, to_ticket: tower.ticket }, { from_text: TORONTO, to_text: MONTREAL, return: "1", return_date: LATER, return_time: "10:00" }]) {
    const { trip } = await priced({ ...BASE, ...ends }, "suv");
    assert.deepEqual([trip.route, trip.legs.every((leg) => leg.reason === "outside-us" && !leg.ride)], ["", true], JSON.stringify(ends));
    const body = await json({ ...BASE, ...ends, action: "options" });
    assert.deepEqual([body.kind, body.reason, body.text, "ride" in body], ["quote", "outside-us", REASONS["outside-us"].text, false]);
    assert.equal((await book({ ...BASE, ...ends, nonce: next() }, true)).headers.get("location"), "/book#q-outside-us");
  }
  const hourly = { trip_type: "hour", date: SOON, time: "10:00", passengers: "2", class: "suv", vehicle: "suv-suburban", hours: "4", tip: "0", ...ME };
  for (const start of [{ from_text: TOWER, from_ticket: tower.ticket }, { from_text: TORONTO }]) {
    const body = await json({ ...hourly, ...start, action: "options" });
    assert.deepEqual([body.kind, body.reason], ["quote", "outside-hourly"], start.from_text);
  }
  const west = await pick("mock-canada-place", "Canada Place, Canada Place, Vancouver, BC, Canada");
  assert.deepEqual([west.zone, west.area], ["abroad", "Outside the United States"]);
  const far = await json({ ...BASE, from_text: MANHATTAN, to_text: "Canada Place, Canada Place, Vancouver, BC, Canada", to_ticket: west.ticket, action: "options" });
  assert.deepEqual([far.kind, far.reason], ["quote", "outside-us"]);
  logs.length = 0;
  for (const label of ["CN Tower, Toronto, Canada", "CN Tower, Toronto, QC, Canada", "1 Main St, Greenwich, CT 06830"]) assert.deepEqual(await pick("mock-cn-tower", label), { kind: "error" }, label);
  assert.deepEqual(logs, Array(3).fill("places-pick label"));
  delete process.env.GOOGLE_MOCK;
  process.env.GOOGLE_MAPS_SERVER_KEY = "canada-test-key";
  const sent = [];
  const details = (lat, lng) => ({ id: "ChIJtower", formattedAddress: "290 Bremner Blvd, Toronto, ON M5V 3L9, Canada", addressComponents: [{ longText: "Ontario", shortText: "ON", types: ["administrative_area_level_1", "political"] }, { longText: "M5V 3L9", shortText: "M5V 3L9", types: ["postal_code"] }, { longText: "Canada", shortText: "CA", types: ["country", "political"] }], types: ["point_of_interest"], location: { latitude: lat, longitude: lng } });
  let at = [40.748441, -73.985664];
  globalThis.fetch = async (url) => (sent.push(String(url)), new Response(JSON.stringify(details(...at)), { status: 200, headers: { "content-type": "application/json" } }));
  assert.deepEqual(await pick("ChIJtower", TOWER), { kind: "error" }, "an Ontario place pinned in Manhattan is refused");
  at = [43.642566, -79.387057];
  assert.equal((await pick("ChIJtower", TOWER)).zone, "outside");
  globalThis.fetch = async (url) => (sent.push(String(url)), new Response(JSON.stringify({ ...details(...at), addressComponents: [{ longText: "New York", shortText: "NY", types: ["administrative_area_level_1", "political"] }, { longText: "United States", shortText: "US", types: ["country", "political"] }] }), { status: 200, headers: { "content-type": "application/json" } }));
  assert.deepEqual(await pick("ChIJtower", TOWER), { kind: "error" }, "a label in Ontario on a place in New York is refused");
  assert.equal(sent.length, 3);
  assert.deepEqual(logs.slice(3), ["places-pick spot", "places-pick label"]);
});

await test("a stop on the way to Canada is priced over the whole route like any stop: Midtown to the CN Tower with a stop at Niagara Falls, NY, 494.1 miles and 535 minutes with $12.75 of tolls, adds the stop fee, the price lines add up and it pays, and a stop in Ontario on a trip from New York City is priced too", async () => {
  mocked();
  const fields = { ...BASE, from_text: MANHATTAN, stop1_text: "Niagara Falls, NY 14303", to_text: TORONTO };
  const options = await json({ ...fields, action: "options" });
  assert.deepEqual([options.kind, options.reason, options.pay, options.ride.miles, options.ride.minutes], ["options", "", true, 494.1, 535]);
  assert.deepEqual(options.price.lines.slice(-2), [{ label: "Tolls", cents: 1275 }, { label: "Extra stop", cents: 2000 }]);
  assert.equal(options.price.lines.reduce((sum, l) => sum + l.cents, 0), options.price.total_cents);
  assert.equal((await json({ ...fields, route: options.route })).kind, "pay");
  const { trip } = await priced({ ...BASE, from_text: MANHATTAN, stop1_text: MONTREAL, to_text: "Greenwich, CT 06830" }, "suv");
  assert.ok(trip.route && trip.legs.every((leg) => !leg.reason && leg.ride), JSON.stringify(trip.legs));
});

await test("tolls come from the route where Google gives them: a route to Toronto whose toll estimate Google gives in Canadian dollars is still priced and paid, with no tolls line and the tolls charged after the ride, while the US dollar estimate is in the price", async () => {
  Object.assign(process.env, { BOOK_MOCK: "true", PAYMENTS_ENABLED: "true", GOOGLE_MAPS_SERVER_KEY: "canada-test-key" });
  delete process.env.GOOGLE_MOCK;
  const line = encode([[40.748441, -73.985664], [41.6, -75.6], [43.642566, -79.387057]]);
  const routes = (price) => ({
    routes: [
      {
        duration: "31560s",
        distanceMeters: 790670,
        polyline: { encodedPolyline: line },
        travelAdvisory: { tollInfo: { estimatedPrice: [price] } },
        legs: [{ startLocation: { latLng: { latitude: 40.748441, longitude: -73.985664 } }, endLocation: { latLng: { latitude: 43.642566, longitude: -79.387057 } }, travelAdvisory: { tollInfo: { estimatedPrice: [price] } } }],
      },
    ],
  });
  const sent = [];
  for (const [price, tolls] of [[{ currencyCode: "CAD", units: "12", nanos: 500000000 }, null], [{ currencyCode: "USD", units: "8", nanos: 750000000 }, 875]]) {
    sent.length = 0;
    globalThis.fetch = async (url, init) => (sent.push([String(url), init && init.body ? JSON.parse(init.body) : null]), new Response(JSON.stringify(routes(price)), { status: 200, headers: { "content-type": "application/json" } }));
    const fields = { ...BASE, from_text: MANHATTAN, to_text: TORONTO, time: tolls ? "11:00" : "12:00" };
    const options = await json({ ...fields, action: "options" });
    assert.deepEqual([options.kind, options.reason, options.pay, options.ride.miles, options.ride.minutes], ["options", "", true, 491.3, 526], price.currencyCode);
    assert.equal(sent[0][0], "https://routes.googleapis.com/directions/v2:computeRoutes");
    assert.deepEqual([sent[0][1].destination, sent[0][1].extraComputations], [{ address: TORONTO }, ["TOLLS"]]);
    const tollLine = options.price.lines.find((l) => l.label.startsWith("Tolls"));
    assert.deepEqual(tollLine ? tollLine.cents : null, tolls, price.currencyCode);
    assert.deepEqual(options.price.notes, laterNotes("distance", "", false, tolls !== null), price.currencyCode);
    assert.equal(options.price.lines.reduce((sum, l) => sum + l.cents, 0), options.price.total_cents);
    assert.equal((await json({ ...fields, route: options.route })).kind, "pay", price.currencyCode);
  }
});

if (failures) {
  report(`\n${failures} Canada test(s) failed`);
  process.exit(1);
}
console.log("\nAll Canada tests passed");
process.exit(0);
