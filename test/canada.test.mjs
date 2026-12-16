import assert from "node:assert/strict";
import { readInput, readSettings, resolveTrip, checkTrip, priceTrip, distanceFare, classReason, laterNotes, nycToUtc, sessionNote, canadaEnd } from "../api/_trip.mjs";
import { sessionParams } from "../api/_stripe.mjs";
import { CANADA_PROVINCES, CANADA_SWAP_CLASSES, LONG_MILES, VEHICLES, ALL_IN_RATES, ELECTRIC_RANGE_MILES } from "../api/_rates.mjs";
import { REASONS, ERRORS, CANADA_OFF, CANADA_SWAP, SPRINTER_NOTES } from "../api/_copy.mjs";
import { bookingLetters } from "../api/_mail.mjs";
import { classifyText, textRegion, placeRegion, classifyPlace, placeFits } from "../api/_places.mjs";
import { routeKey, signRoute, verifyTicket, placeProof } from "../api/_ticket.mjs";
import { POST as BOOK, GET as BOOKED } from "../api/book.mjs";
import { POST as PLACES } from "../api/places.mjs";

const SITE = "https://www.nycluxride.com";
const SESSION = "3f2b8c1e-4a5d-4e6f-9a7b-1c2d3e4f5a6b";
const ON = readSettings({ PAYMENTS_ENABLED: "true" });
const KEY = ["rk", "test", "51NlrFakeKeyUsedOnlyInTests"].join("_");
const CHECKOUT = "https://checkout.stripe.com/c/pay/cs_test_CanadaUsTrip0001";
const MANHATTAN = "350 5th Ave, New York, NY 10118";
const BROOKLYN = "277 Bedford Ave, Brooklyn, NY 11211";
const GREENWICH = "Greenwich, CT 06830";
const TORONTO = "CN Tower, 290 Bremner Blvd, Toronto, ON M5V 3L9";
const MONTREAL = "1 Place Ville Marie, Montreal, QC H3B 2B6";
const TOWER = "CN Tower, Bremner Boulevard, Toronto, ON, Canada";
const VILLE_MARIE = "Place Ville Marie, Montreal, QC, Canada";
const PEARSON = "Toronto Pearson International Airport, Silver Dart Drive, Mississauga, ON, Canada";
const VANCOUVER = "Canada Place, Canada Place, Vancouver, BC, Canada";
const CARS = ["suv", "premium", "first", "sedan", "electric", "sprinter"];
const ME = { name: "Ana Lopez", email: "ana.lopez@example.com", phone: "+1 212 555 0100", rider: "me", reach: "phone" };
const ny = (ms) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(ms)).map(({ type, value }) => [type, value]));
  return `${p.year}-${p.month}-${p.day}`;
};
const SOON = ny(Date.now() + 6 * 86400000);
const LATER = ny(Date.now() + 8 * 86400000);
const BASE = { trip_type: "one", date: SOON, time: "10:00", passengers: "2", class: "suv", tip: "0", ...ME };
const HOURLY = { trip_type: "hour", date: SOON, time: "10:00", passengers: "2", class: "suv", vehicle: "suv-suburban", hours: "4", tip: "0", ...ME };
const ENV_KEYS = ["GOOGLE_MOCK", "BOOK_MOCK", "PAYMENTS_ENABLED", "STRIPE_SECRET_KEY", "GOOGLE_MAPS_SERVER_KEY", "GOOGLE_MAPS_BROWSER_KEY", "GOOGLE_MAPS_SIGNING_SECRET"];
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
const formSum = (body) => stripeSum(new URLSearchParams(body));
const TN = (key, tenths) => ALL_IN_RATES[key].start + Math.round((ALL_IN_RATES[key].near * (Math.min(Math.max(tenths, 20), 400) - 20) + ALL_IN_RATES[key].far * Math.max(tenths - 400, 0)) / 10);
const TN_CARDS = (tenths, sprinter) => CARS.map((cls) => [cls, cls === "sprinter" ? sprinter : cls === "electric" ? null : TN(cls, tenths)]);
const SPRINTERS = Object.keys(VEHICLES).filter((key) => VEHICLES[key].cls === "sprinter");
const confirmed = async (location) => (await BOOKED(new Request(`${SITE}/api/book?${new URL(location, SITE).searchParams}`))).json();
const priced = async (fields, cls) => {
  const trip = await resolveTrip(readInput({ ...fields, class: cls }), { now: Date.now() });
  return { trip, price: priceTrip(trip, ON) };
};
const cards = async (fields) => {
  const out = [];
  for (const cls of CARS) {
    const { trip, price } = await priced(fields, cls);
    out.push([cls, classReason(trip, cls) ? null : price.total]);
  }
  return out;
};
const refusal = (code) => ({ kind: "invalid", code, field: ERRORS[code].field, text: CANADA_OFF });
const refused = async (fields, code, label) => {
  for (const action of ["options", "quote", "pay"]) {
    const res = await book({ ...fields, action, nonce: next() });
    assert.equal(res.status, 422, `${label} ${action}`);
    assert.deepEqual(await res.json(), refusal(code), `${label} ${action}`);
  }
  const posted = await book({ ...fields, nonce: next() }, true);
  assert.deepEqual([posted.status, posted.headers.get("location")], [303, `/book#e-${code}`], `${label} form post`);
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
const routeReply = (from, to, meters, seconds, price) => ({
  routes: [
    {
      duration: `${seconds}s`,
      distanceMeters: meters,
      polyline: { encodedPolyline: encode([from, [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2], to]) },
      ...(price && { travelAdvisory: { tollInfo: { estimatedPrice: [price] } } }),
      legs: [{ startLocation: { latLng: { latitude: from[0], longitude: from[1] } }, endLocation: { latLng: { latitude: to[0], longitude: to[1] } }, ...(price && { travelAdvisory: { tollInfo: { estimatedPrice: [price] } } }) }],
    },
  ],
});

await test("CANADA_PROVINCES holds Ontario and Quebec, and the place readers keep reading Canada as before: Ontario and Quebec are outside New York City with their province as the region, the rest of Canada and Mexico are abroad, and a pin outside its province fails", () => {
  assert.deepEqual(CANADA_PROVINCES, ["ON", "QC"]);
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

await test("the booking page refuses every trip with an end in Canada with one line, CANADA_OFF, on the field of its first end in Canada: no price, no class and no payment, as options, quote and pay by JSON and as a form post to that field's message, in every class and every Sprinter, typed or picked from the list, one way, round trip, with a stop or by the hour, in Ontario, Quebec, the rest of Canada and Canada typed with no province, and no Stripe call, while a US trip still pays on the same settings", async () => {
  assert.equal(CANADA_OFF, "Trips to and from Canada are not available right now.");
  assert.deepEqual(["canada-from", "canada-stop1", "canada-stop2", "canada-to"].map((code) => ERRORS[code]), ["from_text", "stop1_text", "stop2_text", "to_text"].map((field) => ({ field, text: CANADA_OFF })));
  assert.deepEqual(Object.keys(ERRORS).filter((code) => ERRORS[code].text === CANADA_OFF), ["canada-from", "canada-stop1", "canada-stop2", "canada-to"]);
  Object.assign(process.env, { GOOGLE_MOCK: "true", PAYMENTS_ENABLED: "true", STRIPE_SECRET_KEY: KEY });
  const listed = [["mock-cn-tower", TOWER], ["mock-ville-marie", VILLE_MARIE], ["mock-yyz", PEARSON], ["mock-canada-place", VANCOUVER]];
  const [tower, ville, pearson, west] = await Promise.all(listed.map(([id, label]) => pick(id, label)));
  assert.deepEqual([tower, ville, pearson, west].map((p, i) => [p.kind, p.zone, verifyTicket(p.ticket, listed[i][1], Date.now()).region]), [["ok", "outside", "ON"], ["ok", "outside", "QC"], ["ok", "airport-other", "ON"], ["ok", "abroad", undefined]], "the list still gives tickets in Canada");
  const sent = [];
  globalThis.fetch = async (url, init = {}) => {
    sent.push(String(url));
    return new Response(JSON.stringify({ id: "cs_test_CanadaUsTrip0001", object: "checkout.session", url: CHECKOUT, amount_total: formSum(init.body) }), { status: 200, headers: { "request-id": "req_canada0001" } });
  };
  const at = (minutes) => {
    const ms = Math.ceil((Date.now() + minutes * 60000) / 300000) * 300000;
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(ms)).map(({ type, value }) => [type, value]));
    return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
  };
  const cases = [
    [{ from_text: MANHATTAN, to_text: TORONTO }, "canada-to"],
    [{ from_text: MANHATTAN, to_text: TOWER, to_ticket: tower.ticket }, "canada-to"],
    [{ from_text: TORONTO, to_text: MANHATTAN }, "canada-from"],
    [{ from_text: TOWER, from_ticket: tower.ticket, to_text: MANHATTAN }, "canada-from"],
    [{ from_text: "John F. Kennedy (JFK), Terminal 4", from_id: "jfk-t4", to_text: TORONTO }, "canada-to"],
    [{ from_text: "John F. Kennedy (JFK), Terminal 4", from_id: "jfk-t4", to_text: TORONTO, class: "first", ...at(110) }, "canada-to"],
    [{ from_text: "LaGuardia (LGA)", from_id: "lga", to_text: TOWER, to_ticket: tower.ticket }, "canada-to"],
    [{ from_text: PEARSON, from_ticket: pearson.ticket, to_text: MANHATTAN }, "canada-from"],
    [{ from_text: MANHATTAN, to_text: MONTREAL }, "canada-to"],
    [{ from_text: MANHATTAN, to_text: VILLE_MARIE, to_ticket: ville.ticket }, "canada-to"],
    [{ from_text: MONTREAL, to_text: "John F. Kennedy (JFK)", to_id: "jfk" }, "canada-from"],
    [{ from_text: "Ottawa, ON K1A 0A9, Canada", to_text: MANHATTAN }, "canada-from"],
    [{ from_text: MANHATTAN, to_text: "Vancouver, BC V6B 1A1" }, "canada-to"],
    [{ from_text: MANHATTAN, to_text: "Moncton, NB E1C 4M3" }, "canada-to"],
    [{ from_text: MANHATTAN, to_text: VANCOUVER, to_ticket: west.ticket }, "canada-to"],
    [{ from_text: MANHATTAN, to_text: "Toronto, Canada" }, "canada-to"],
    [{ from_text: "Ottawa, Canada", to_text: MANHATTAN }, "canada-from"],
    [{ from_text: TORONTO, to_text: MONTREAL }, "canada-from"],
    [{ from_text: MANHATTAN, to_text: TORONTO, return: "1", return_date: LATER, return_time: "10:00" }, "canada-to"],
    [{ from_text: MANHATTAN, stop1_text: TORONTO, to_text: BROOKLYN }, "canada-stop1"],
    [{ from_text: MANHATTAN, stop1_text: "Niagara Falls, NY 14303", stop2_text: MONTREAL, to_text: GREENWICH }, "canada-stop2"],
    [{ from_text: MANHATTAN, stop1_text: "Niagara Falls, NY 14303", to_text: TORONTO }, "canada-to"],
  ];
  for (const [ends, code] of cases) await refused({ ...BASE, ...ends }, code, JSON.stringify(ends));
  for (const start of [{ from_text: TOWER, from_ticket: tower.ticket }, { from_text: TORONTO }, { from_text: MONTREAL }]) await refused({ ...HOURLY, ...start }, "canada-from", `by the hour from ${start.from_text}`);
  for (const [cls, sprinter] of [...CARS.filter((cls) => cls !== "sprinter").map((cls) => [cls, ""]), ...SPRINTERS.map((key) => ["sprinter", key])]) {
    await refused({ ...BASE, from_text: MANHATTAN, to_text: TORONTO, class: cls, ...(sprinter && { sprinter, passengers: "6" }) }, "canada-to", sprinter || cls);
    await refused({ ...BASE, from_text: TOWER, from_ticket: tower.ticket, to_text: "John F. Kennedy (JFK)", to_id: "jfk", class: cls, ...(sprinter && { sprinter, passengers: "6" }) }, "canada-from", `${sprinter || cls} back`);
  }
  assert.deepEqual(sent, [], "no Stripe call for a trip with an end in Canada");
  const us = await json({ ...BASE, from_text: MANHATTAN, to_text: GREENWICH, class: "first" });
  assert.deepEqual([us.kind, us.url], ["pay", CHECKOUT], "a US trip still pays on the same settings");
  assert.deepEqual(sent, ["https://api.stripe.com/v1/checkout/sessions"]);
});

await test("a trip with an end in Canada is refused before any route lookup: with Google on, no route or place request goes out for a typed or picked end in Canada, while a US trip asks Google for its route", async () => {
  mocked();
  const tower = await pick("mock-cn-tower", TOWER);
  delete process.env.GOOGLE_MOCK;
  process.env.GOOGLE_MAPS_SERVER_KEY = "canada-test-key";
  const sent = [];
  globalThis.fetch = async (url) => (sent.push(String(url)), new Response(JSON.stringify(routeReply([40.748441, -73.985664], [41.026, -73.628], 50534, 3120)), { status: 200, headers: { "content-type": "application/json" } }));
  for (const [fields, code] of [[{ ...BASE, from_text: MANHATTAN, to_text: TORONTO }, "canada-to"], [{ ...BASE, from_text: MANHATTAN, to_text: TOWER, to_ticket: tower.ticket }, "canada-to"], [{ ...BASE, from_text: TORONTO, to_text: MONTREAL }, "canada-from"], [{ ...HOURLY, from_text: TOWER, from_ticket: tower.ticket }, "canada-from"]]) {
    await refused(fields, code, fields.to_text || fields.from_text);
  }
  assert.deepEqual(sent, [], "no Google request for a trip with an end in Canada");
  const trip = await resolveTrip(readInput({ ...BASE, from_text: MANHATTAN, to_text: TORONTO }), { now: Date.now(), canada: false });
  assert.deepEqual([canadaEnd(trip), trip.route, trip.legs.length, trip.legs.every((leg) => !leg.ride)], ["to", "", 1, true], "resolveTrip with canada: false stops before the route");
  const usFields = { ...BASE, from_text: MANHATTAN, to_text: GREENWICH, action: "options" };
  const us = await json(usFields);
  assert.equal(us.kind, "options");
  assert.ok(sent.length > 0 && sent.every((url) => url === "https://routes.googleapis.com/directions/v2:computeRoutes"), sent.join(" "));
  assert.equal(canadaEnd(await resolveTrip(readInput(usFields), { now: Date.now() })), "");
});

await test("the staff portal still prices Canada trips as before through the shared pricing: Midtown to the CN Tower, 491.3 miles and 526 minutes with $8.75 of tolls, prices the four True North classes at True North minus $10 with the tolls inside and every Sprinter on the long-distance card, Electric Class off past 400 miles, the price lines and the Stripe line items add up to the total in each, and the Business SUV is $2,402.68", async () => {
  mocked();
  const picked = await pick("mock-cn-tower", TOWER);
  for (const fields of [{ ...BASE, from_text: MANHATTAN, to_text: TORONTO }, { ...BASE, from_text: MANHATTAN, to_text: TOWER, to_ticket: picked.ticket }]) {
    assert.deepEqual(await cards(fields), [["suv", 240268], ["premium", 278065], ["first", 332945], ["sedan", 225085], ["electric", null], ["sprinter", 538025]]);
    assert.deepEqual(await cards(fields), TN_CARDS(4913, 538025));
    const sprinters = [];
    for (const key of SPRINTERS) sprinters.push([key, (await priced({ ...fields, sprinter: key }, "sprinter")).price.total]);
    assert.deepEqual(sprinters, [["sprinter-luxury-jet", 660465], ["sprinter-limo-10", 660465], ["sprinter-presidential", 753002], ["sprinter-executive", 538025], ["sprinter-limo", 814498], ["sprinter-white-limo", 844951]]);
    for (const cls of CARS) {
      const { trip, price } = await priced(fields, cls);
      assert.deepEqual([canadaEnd(trip), trip.to, trip.ends.to.region, trip.legs.map((leg) => [leg.reason, leg.ride.tenths, leg.ride.minutes, leg.ride.tolls])], ["to", "outside", "ON", [["", 4913, 526, 875]]], cls);
      assert.deepEqual([checkTrip(trip, Date.now(), ON).kind, classReason(trip, cls)], ["price", cls === "electric" ? "electric-range" : ""], cls);
      if (cls === "electric") continue;
      assert.ok(trip.legs[0].ride.tenths >= LONG_MILES * 10);
      if (cls === "sprinter") assert.equal(price.fare, distanceFare("sprinter-executive", 4913, 526), `${cls}: the long-distance card prices the fare`);
      else assert.deepEqual([price.total, price.fare + price.fee + price.tolls], [TN(cls, 4913), TN(cls, 4913)], `${cls}: True North minus $10 with the tolls inside`);
      const params = sessionParams(trip, price, "48213592", ON, Date.now(), SITE);
      assert.deepEqual([stripeSum(params), Number(params.get("metadata[total_cents]")), price.lines.reduce((sum, l) => sum + l.cents, 0), price.tolls], [price.total, price.total, price.total, cls === "sprinter" ? 875 : 0], cls);
      assert.equal(params.get("custom_text[submit][message]").includes(CANADA_SWAP), false, `${cls}: no new Stripe page carries the Canada line`);
    }
    const { price } = await priced(fields, "suv");
    assert.deepEqual([price.lines, price.total], [[{ label: "Fare", cents: 214525 }, { label: "Service fee", cents: 25743 }], 240268]);
  }
});

for (const [name, from, tenths, minutes, tolls, normal, sprinters] of [
  ["JFK Terminal 4", { from_text: "John F. Kennedy (JFK), Terminal 4", from_id: "jfk-t4" }, 5121, 551, 1925, [["suv", 250148], ["premium", 289505], ["first", 346465], ["sedan", 234445], ["electric", null], ["sprinter", 561873]], [689511, 689511, 785977, 561873, 850081, 881825]],
  ["LaGuardia", { from_text: "LaGuardia (LGA)", from_id: "lga" }, 5007, 529, 875, [["suv", 244733], ["premium", 283235], ["first", 339055], ["sedan", 229315], ["electric", null], ["sprinter", 547101]], [671612, 671612, 765711, 547101, 828245, 859216]],
]) {
  await test(`the staff portal still prices ${name} to the CN Tower, ${tenths / 10} miles and ${minutes} minutes, typed or picked, in 9 cards as before: the four True North classes at True North minus $10 with the tolls inside, the Sprinters on the long-distance card and Electric Class off past 400 miles`, async () => {
    mocked();
    const picked = await pick("mock-cn-tower", TOWER);
    for (const to of [{ to_text: TORONTO }, { to_text: TOWER, to_ticket: picked.ticket }]) {
      const fields = { ...BASE, ...from, ...to };
      assert.deepEqual(await cards(fields), normal, to.to_text);
      assert.deepEqual(await cards(fields), TN_CARDS(tenths, sprinters[SPRINTERS.indexOf("sprinter-executive")]));
      for (const [i, key] of SPRINTERS.entries()) {
        const { trip, price } = await priced({ ...fields, sprinter: key }, "sprinter");
        assert.deepEqual([trip.legs.map((leg) => [leg.reason, leg.ride.tenths, leg.ride.minutes, leg.ride.tolls]), price.fare, price.tolls, price.total], [[["", tenths, minutes, tolls]], distanceFare(key, tenths, minutes), tolls, sprinters[i]], key);
      }
    }
  });
}

await test("the staff portal still prices the CN Tower back to Midtown, 491.9 miles with $25.54 of tolls inside the all-in Business SUV, the round trip as both rides, Montreal and Place Ville Marie with QC as the region and no New York sales tax, and Toronto Pearson to Midtown by distance with no meet and greet", async () => {
  mocked();
  assert.deepEqual(await cards({ ...BASE, from_text: TORONTO, to_text: MANHATTAN }), [["suv", 240553], ["premium", 278395], ["first", 333335], ["sedan", 225355], ["electric", null], ["sprinter", 534193]]);
  assert.deepEqual(await cards({ ...BASE, from_text: TORONTO, to_text: MANHATTAN }), TN_CARDS(4919, 534193));
  assert.deepEqual((await priced({ ...BASE, from_text: TORONTO, to_text: MANHATTAN }, "suv")).price.lines.map((l) => l.label), ["Fare", "Service fee"]);
  assert.equal((await priced({ ...BASE, from_text: MANHATTAN, to_text: TORONTO, return: "1", return_date: LATER, return_time: "10:00" }, "suv")).price.total, 240268 + 240553);
  const ville = await pick("mock-ville-marie", VILLE_MARIE);
  for (const [ends, miles, minutes, suv, tolls] of [
    [{ from_text: MANHATTAN, to_text: MONTREAL }, 367.7, 359, 181558, 717],
    [{ from_text: MANHATTAN, to_text: VILLE_MARIE, to_ticket: ville.ticket }, 367.7, 359, 181558, 717],
    [{ from_text: MONTREAL, to_text: MANHATTAN }, 368.1, 364, 181748, 2396],
  ]) {
    const { trip, price } = await priced({ ...BASE, ...ends }, "suv");
    assert.deepEqual([trip.legs[0].ride.tenths, trip.legs[0].ride.minutes, trip.legs[0].ride.tolls, price.total, TN("suv", Math.round(miles * 10))], [Math.round(miles * 10), minutes, tolls, suv, suv], JSON.stringify(ends));
    assert.deepEqual([trip.legs[0].salesTax, [trip.ends.from.region, trip.ends.to.region].includes("QC"), price.lines.some((l) => l.label === "NYC sales tax" || l.label.startsWith("Tolls"))], [{ area: "", percent: "0" }, true, false]);
  }
  const yyz = await pick("mock-yyz", PEARSON);
  const { trip } = await priced({ ...BASE, from_text: PEARSON, from_ticket: yyz.ticket, to_text: MANHATTAN }, "suv");
  assert.deepEqual([trip.from, trip.ends.from.region, trip.legs[0].ride.tenths, trip.legs[0].ride.minutes, trip.meetOffered, checkTrip(trip, Date.now(), ON).kind], ["airport-other", "ON", 4916, 470, false, "price"]);
  assert.ok((await cards({ ...BASE, from_text: PEARSON, from_ticket: yyz.ticket, to_text: MANHATTAN })).every(([cls, total]) => (cls === "electric" ? total === null : Number.isInteger(total) && total > 0)));
});

await test("the staff portal keeps the old Canada answers of the shared checks: a trip with both ends in Canada is outside-us with no route lookup, Canada typed with no province is canada-province with its text, an hourly pickup in Ontario is outside-hourly, a route far over the old 500 miles and 720 minutes still prices, and a stop in Ontario on a trip from New York City is priced over the route", async () => {
  mocked();
  assert.deepEqual(REASONS["canada-province"], { group: "price", text: "Add the province after a comma to see the price, like this: Toronto, ON.", google: "Add the province after a comma, like Toronto, ON, or pick the place from the list, to see the price." });
  const tower = await pick("mock-cn-tower", TOWER);
  for (const ends of [{ from_text: TORONTO, to_text: MONTREAL }, { from_text: MONTREAL, to_text: TOWER, to_ticket: tower.ticket }, { from_text: TORONTO, to_text: MONTREAL, return: "1", return_date: LATER, return_time: "10:00" }]) {
    const { trip } = await priced({ ...BASE, ...ends }, "suv");
    assert.deepEqual([trip.route, trip.legs.every((leg) => leg.reason === "outside-us" && !leg.ride), checkTrip(trip, Date.now(), ON).reason], ["", true, "outside-us"], JSON.stringify(ends));
  }
  for (const text of ["Toronto, Canada", "Ottawa, Canada"]) {
    const { trip } = await priced({ ...BASE, from_text: MANHATTAN, to_text: text }, "suv");
    assert.deepEqual([trip.to, checkTrip(trip, Date.now(), ON).reason, canadaEnd(trip)], ["abroad", "canada-province", "to"], text);
  }
  for (const start of [{ from_text: TOWER, from_ticket: tower.ticket }, { from_text: TORONTO }]) {
    const { trip } = await priced({ ...HOURLY, ...start }, "suv");
    assert.deepEqual([checkTrip(trip, Date.now(), ON).reason, canadaEnd(trip)], ["outside-hourly", "from"], start.from_text);
  }
  const key = routeKey({ address: MANHATTAN }, { address: TORONTO }, nycToUtc(SOON, "10:00").toISOString());
  for (const ride of [[5001, 526], [4913, 721], [9000, 1500]]) {
    const { trip, price } = await priced({ ...BASE, from_text: MANHATTAN, to_text: TORONTO, route: signRoute([[key, ...ride]], Date.now()) }, "suv");
    assert.deepEqual([trip.legs[0].ride.tenths, trip.legs[0].ride.minutes, checkTrip(trip, Date.now(), ON).kind, price.total], [ride[0], ride[1], "price", TN("suv", ride[0])], JSON.stringify(ride));
  }
  const { trip } = await priced({ ...BASE, from_text: MANHATTAN, stop1_text: MONTREAL, to_text: GREENWICH }, "suv");
  assert.ok(trip.route && trip.legs.every((leg) => !leg.reason && leg.ride), JSON.stringify(trip.legs));
  const stop = await priced({ ...BASE, from_text: MANHATTAN, stop1_text: "Niagara Falls, NY 14303", to_text: TORONTO }, "suv");
  assert.deepEqual([stop.trip.legs[0].ride.tenths, stop.trip.legs[0].ride.minutes, stop.price.lines.map((l) => [l.label, l.label === "Extra stop" ? l.cents : 0])], [4941, 535, [["Fare", 0], ["Service fee", 0], ["Extra stop", 2000]]]);
  assert.equal(stop.price.lines.reduce((sum, l) => sum + l.cents, 0), stop.price.total);
});

await test("the place checks still fail closed for Canada: a label from another province, Canada with no province on the CN Tower or a US label on it get no ticket, an Ontario place pinned in Manhattan or a label in Ontario on a place in New York is refused, and Google's own Ontario place is outside New York City", async () => {
  mocked();
  const west = await pick("mock-canada-place", VANCOUVER);
  assert.deepEqual([west.zone, west.area], ["abroad", "Outside the United States"]);
  logs.length = 0;
  for (const label of ["CN Tower, Toronto, Canada", "CN Tower, Toronto, QC, Canada", "1 Main St, Greenwich, CT 06830"]) assert.deepEqual(await pick("mock-cn-tower", label), { kind: "error" }, label);
  assert.deepEqual(logs, Array(3).fill("places-pick label"));
  delete process.env.GOOGLE_MOCK;
  process.env.GOOGLE_MAPS_SERVER_KEY = "canada-test-key";
  const sent = [];
  const details = (lat, lng) => ({ id: "ChIJtower", formattedAddress: "290 Bremner Blvd, Toronto, ON M5V 3L9, Canada", addressComponents: [{ longText: "Ontario", shortText: "ON", types: ["administrative_area_level_1", "political"] }, { longText: "M5V 3L9", shortText: "M5V 3L9", types: ["postal_code"] }, { longText: "Canada", shortText: "CA", types: ["country", "political"] }], types: ["point_of_interest"], location: { latitude: lat, longitude: lng } });
  let spot = [40.748441, -73.985664];
  globalThis.fetch = async (url) => (sent.push(String(url)), new Response(JSON.stringify(details(...spot)), { status: 200, headers: { "content-type": "application/json" } }));
  assert.deepEqual(await pick("ChIJtower", TOWER), { kind: "error" }, "an Ontario place pinned in Manhattan is refused");
  spot = [43.642566, -79.387057];
  assert.equal((await pick("ChIJtower", TOWER)).zone, "outside");
  globalThis.fetch = async (url) => (sent.push(String(url)), new Response(JSON.stringify({ ...details(...spot), addressComponents: [{ longText: "New York", shortText: "NY", types: ["administrative_area_level_1", "political"] }, { longText: "United States", shortText: "US", types: ["country", "political"] }] }), { status: 200, headers: { "content-type": "application/json" } }));
  assert.deepEqual(await pick("ChIJtower", TOWER), { kind: "error" }, "a label in Ontario on a place in New York is refused");
  assert.equal(sent.length, 3);
  assert.deepEqual(logs.slice(3), ["places-pick spot", "places-pick label"]);
});

await test("tolls still come from the route for the staff pricing: a route to Toronto whose toll estimate Google gives in Canadian dollars is priced with no tolls line, the tolls charged after the ride in a Sprinter and inside the all-in Business SUV total, while the US dollar estimate is the Sprinter's Tolls line", async () => {
  Object.assign(process.env, { PAYMENTS_ENABLED: "true", GOOGLE_MAPS_SERVER_KEY: "canada-test-key" });
  delete process.env.GOOGLE_MOCK;
  const sent = [];
  for (const [price, tolls] of [[{ currencyCode: "CAD", units: "12", nanos: 500000000 }, null], [{ currencyCode: "USD", units: "8", nanos: 750000000 }, 875]]) {
    sent.length = 0;
    globalThis.fetch = async (url, init) => (sent.push([String(url), init && init.body ? JSON.parse(init.body) : null]), new Response(JSON.stringify(routeReply([40.748441, -73.985664], [43.642566, -79.387057], 790670, 31560, price)), { status: 200, headers: { "content-type": "application/json" } }));
    const fields = { ...BASE, from_text: MANHATTAN, to_text: TORONTO, time: tolls ? "11:00" : "12:00" };
    const { trip, price: suv } = await priced(fields, "suv");
    assert.deepEqual([trip.legs[0].ride.tenths, trip.legs[0].ride.minutes], [4913, 526], price.currencyCode);
    assert.equal(sent[0][0], "https://routes.googleapis.com/directions/v2:computeRoutes");
    assert.deepEqual([sent[0][1].destination, sent[0][1].extraComputations], [{ address: TORONTO }, ["TOLLS"]]);
    const tollLine = suv.lines.find((l) => l.label.startsWith("Tolls"));
    assert.deepEqual(tollLine ? tollLine.cents : null, null, price.currencyCode);
    assert.deepEqual(suv.notes, laterNotes("distance", "", false, true, true), price.currencyCode);
    assert.equal(suv.total, TN("suv", 4913), "the all-in total does not move with the tolls");
    assert.equal(suv.lines.reduce((sum, l) => sum + l.cents, 0), suv.total);
    const van = priceTrip(await resolveTrip(readInput({ ...fields, class: "sprinter", passengers: "6", route: trip.route }), { now: Date.now() }), ON);
    assert.deepEqual(van.notes, laterNotes("distance", "", false, tolls !== null), `${price.currencyCode} Sprinter`);
    assert.equal(van.lines.reduce((sum, l) => sum + l.cents, 0), van.total);
    const vanLine = van.lines.find((l) => l.label.startsWith("Tolls"));
    assert.deepEqual(vanLine ? vanLine.cents : null, tolls, `${price.currencyCode} Sprinter tolls line`);
  }
});

await test("a Canada booking paid before Canada came off keeps its Canada line: the confirmation note and both booking emails of a First Class, Electric Class or Sprinter session whose Stripe page carried CANADA_SWAP show it once with no Sprinter swap note, a Business SUV session shows none, and a new Stripe page for a US Sprinter trip keeps only its swap note", async () => {
  mocked();
  assert.deepEqual(CANADA_SWAP_CLASSES, ["first", "electric", "sprinter"]);
  assert.equal(CANADA_SWAP, "On Canada trips, we may send a similar vehicle if this one isn't available.");
  const fields = { ...BASE, from_text: MANHATTAN, to_text: TORONTO };
  for (const [cls, sprinter] of [["suv", ""], ["premium", ""], ["sedan", ""], ["first", ""], ["electric", ""], ...SPRINTERS.map((key) => ["sprinter", key])]) {
    const { trip, price } = await priced({ ...fields, ...(sprinter && { sprinter, passengers: "6" }) }, cls);
    const params = sessionParams(trip, price, "48213592", ON, Date.now(), SITE);
    const current = params.get("custom_text[submit][message]");
    const swapNote = Object.values(SPRINTER_NOTES).find((note) => current.endsWith(` ${note}`));
    const has = CANADA_SWAP_CLASSES.includes(cls);
    const message = has ? `${swapNote ? current.slice(0, -swapNote.length - 1) : current} ${CANADA_SWAP}` : current;
    assert.equal(current.includes(CANADA_SWAP), false, `${sprinter || cls}: a new Stripe page never carries the Canada line`);
    const metadata = Object.fromEntries([...params].filter(([k]) => k.startsWith("metadata[")).map(([k, v]) => [k.slice(9, -1), v]));
    const session = { id: "cs_test_CanadaPaid000001", object: "checkout.session", livemode: false, status: "complete", payment_status: "paid", amount_total: price.total, currency: "usd", client_reference_id: metadata.ref, payment_intent: null, created: Math.floor(Date.now() / 1000), customer_details: { email: ME.email, name: ME.name, phone: "+12125550100" }, custom_text: { submit: { message } }, metadata };
    assert.equal(sessionNote(session, cls, metadata.pickup_at), has ? CANADA_SWAP : "", sprinter || cls);
    for (const letter of bookingLetters(session, { owners: ["owner@example.com"], from: { name: "NYC LUX RIDE", address: "info@nycluxride.com" } })) {
      for (const body of [letter.text, letter.html]) assert.equal(body.split(CANADA_SWAP.replace("'", "&#39;")).length - 1 + body.split(CANADA_SWAP).length - 1, has ? 1 : 0, `${sprinter || cls} ${letter.kind}`);
    }
  }
  const home = { ...BASE, from_text: MANHATTAN, to_text: "John F. Kennedy (JFK)", to_id: "jfk", class: "sprinter", sprinter: "sprinter-white-limo" };
  const { trip, price } = await priced(home, "sprinter");
  const message = sessionParams(trip, price, "48213592", ON, Date.now(), SITE).get("custom_text[submit][message]");
  assert.deepEqual([message.includes(CANADA_SWAP), message.endsWith(` ${SPRINTER_NOTES[2]}`)], [false, true], message);
  const done = await confirmed((await json(home)).url);
  assert.deepEqual([done.sprinter_note, done.notes.includes(CANADA_SWAP)], [SPRINTER_NOTES[2], false]);
});

await test("trips near Canada stay as they were: Secaucus to Niagara Falls, New York is priced in every card but Electric Class and pays, Midtown to Greenwich in First Class pays with no Canada line, and a trip to Mexico keeps the outside-us request with its text and redirect", async () => {
  mocked();
  const niagara = { ...BASE, from_text: "806 6th Street, Secaucus, NJ", to_text: "Niagara Falls, NY 14303" };
  const options = await json({ ...niagara, action: "options" });
  assert.deepEqual([options.kind, options.reason, options.pay, options.ride.miles, options.ride.minutes], ["options", "", true, 400, 420]);
  assert.ok(options.classes.every((c) => (c.class === "electric" ? c.total_cents === null && c.reason === "electric-range" : Number.isInteger(c.total_cents) && c.total_cents > 0 && !c.busy)), JSON.stringify(options.classes));
  assert.equal((await json({ ...niagara, route: options.route })).kind, "pay");
  const usPaid = await json({ ...BASE, from_text: MANHATTAN, to_text: GREENWICH, class: "first" });
  assert.ok(!(await confirmed(usPaid.url)).notes.includes(CANADA_SWAP), "a US trip in First Class pays with no Canada line");
  const mexico = { ...BASE, from_text: MANHATTAN, to_text: "Mexico City, Mexico" };
  const body = await json({ ...mexico, action: "options" });
  assert.deepEqual([body.kind, body.reason, body.text, "price" in body, body.classes.every((c) => c.total_cents === null && c.reason === "outside-us")], ["quote", "outside-us", REASONS["outside-us"].text, false, true]);
  assert.equal((await book({ ...mexico, nonce: next() }, true)).headers.get("location"), "/book#q-outside-us");
});

if (failures) {
  report(`\n${failures} Canada test(s) failed`);
  process.exit(1);
}
console.log("\nAll Canada tests passed");
process.exit(0);
