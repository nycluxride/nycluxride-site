import assert from "node:assert/strict";
import { readInput, readSettings, resolveTrip, checkTrip, priceTrip, distanceFare, classReason, laterNotes, nycToUtc } from "../api/_trip.mjs";
import { sessionParams } from "../api/_stripe.mjs";
import { CANADA_PROVINCES, CANADA_SWAP_CLASSES, LONG_MILES, VEHICLES, FIRST_BUSY_HOURS, ALL_IN_RATES, ELECTRIC_RANGE_MILES } from "../api/_rates.mjs";
import { REASONS, CANADA_SWAP, FIRST_BUSY, SPRINTER_NOTES } from "../api/_copy.mjs";
import { bookingLetters } from "../api/_mail.mjs";
import { classifyText, textRegion, placeRegion, classifyPlace, placeFits } from "../api/_places.mjs";
import { routeKey, signRoute, verifyTicket, placeProof } from "../api/_ticket.mjs";
import { POST as BOOK, GET as BOOKED } from "../api/book.mjs";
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
const CARS = ["suv", "premium", "vip", "first", "sedan", "electric", "sprinter"];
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
const off = (body, cls) => cls === "electric" && body.ride && body.ride.miles >= ELECTRIC_RANGE_MILES;
const allPriced = (body) => body.classes.every((c) => (c.class === "vip" ? c.total_cents === null && c.reason === "no-airport" : off(body, c.class) ? c.total_cents === null && c.reason === "electric-range" : Number.isInteger(c.total_cents) && c.total_cents > 0 && c.reason === "")) && body.vehicles.every((v) => Number.isInteger(v.total_cents) && v.total_cents > 0 && !v.reason);
const lines = (body) => body.classes.map((c) => [c.class, c.busy || ""]);
const CANADA_LINES = CARS.map((cls) => [cls, CANADA_SWAP_CLASSES.includes(cls) ? CANADA_SWAP : ""]);
const FAR_LINES = CANADA_LINES.map(([cls, line]) => [cls, cls === "electric" ? "" : line]);
const TN = (key, tenths) => ALL_IN_RATES[key].start + Math.round((ALL_IN_RATES[key].near * (Math.min(Math.max(tenths, 20), 400) - 20) + ALL_IN_RATES[key].far * Math.max(tenths - 400, 0)) / 10);
const TN_CARDS = (tenths, sprinter) => CARS.map((cls) => [cls, cls === "sprinter" ? sprinter : cls === "electric" || cls === "vip" ? null : TN(cls, tenths)]);
const refused = async (fields) => {
  const body = await json({ ...fields, class: "electric" });
  assert.deepEqual([body.kind, body.reason, body.text], ["quote", "electric-range", REASONS["electric-range"].text], JSON.stringify(fields));
  assert.equal((await book({ ...fields, class: "electric", nonce: next() }, true)).headers.get("location"), "/book#q-electric-range");
  const vip = await json({ ...fields, class: "vip" });
  assert.deepEqual([vip.kind, vip.reason, vip.text, vip.hourly], ["quote", "no-airport", REASONS["no-airport"].text, true], JSON.stringify(fields));
  assert.equal((await book({ ...fields, class: "vip", nonce: next() }, true)).headers.get("location"), "/book#q-no-airport");
};
const SPRINTERS = Object.keys(VEHICLES).filter((key) => VEHICLES[key].cls === "sprinter");
const confirmed = async (location) => (await BOOKED(new Request(`${SITE}/api/book?${new URL(location, SITE).searchParams}`))).json();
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

await test("CANADA_PROVINCES holds Ontario and Quebec, and they are the only Canadian ends that are priced", () => {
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

await test("Midtown to the CN Tower, 491.3 miles and 526 minutes with $8.75 of tolls, typed or picked from the list, prices the four True North classes at True North minus $10 with the tolls inside and every Sprinter on the long-distance card, Electric Class is off past 400 miles, the VIP First Class SUV asks for a price, the price lines and the Stripe line items add up to the total in each, the Business SUV pays $2,402.68 online by JSON and by form post, and First Class and the Sprinters carry the Canada line", async () => {
  mocked();
  const typed = { ...BASE, from_text: MANHATTAN, to_text: TORONTO };
  const picked = await pick("mock-cn-tower", TOWER);
  assert.deepEqual([picked.kind, picked.zone, picked.area, picked.airport, verifyTicket(picked.ticket, TOWER, Date.now()).region], ["ok", "outside", "Outside New York City", false, "ON"]);
  const chosen = { ...BASE, from_text: MANHATTAN, to_text: TOWER, to_ticket: picked.ticket };
  for (const fields of [typed, chosen]) {
    const options = await json({ ...fields, action: "options" });
    assert.deepEqual([options.kind, options.reason, options.pay, options.ride], ["options", "", true, { kind: "ok", minutes: 526, miles: 491.3, attribution: "Google Maps" }]);
    assert.deepEqual(totals(options), [["suv", 240268], ["premium", 278065], ["vip", null], ["first", 332945], ["sedan", 225085], ["electric", null], ["sprinter", 538025]]);
    assert.deepEqual(totals(options), TN_CARDS(4913, 538025));
    assert.ok(allPriced(options), JSON.stringify(options.classes));
    assert.deepEqual(lines(options), FAR_LINES);
    assert.deepEqual(options.vehicles.map((v) => [v.vehicle, v.total_cents]), [["sprinter-luxury-jet", 660465], ["sprinter-limo-10", 660465], ["sprinter-presidential", 753002], ["sprinter-executive", 538025], ["sprinter-limo", 814498], ["sprinter-white-limo", 844951]]);
    const split = { fare: 214525, fee: 25743 };
    assert.deepEqual(options.price.lines, [{ label: "Fare", cents: split.fare }, { label: "Service fee", cents: split.fee }]);
    assert.equal(options.price.total_cents, 240268);
    assert.ok(decodeURIComponent(options.whatsapp).endsWith(`\nTotal shown: $${(240268 / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })}`), options.whatsapp);
    await refused({ ...fields, route: options.route });
    const paid = await json({ ...fields, route: options.route });
    assert.deepEqual([paid.kind, "url" in paid], ["pay", true]);
    assert.match((await book({ ...fields, route: options.route, nonce: next() }, true)).headers.get("location"), /^\/booking-confirmed\?session_id=cs_mock_/);
    for (const cls of CARS) {
      if (cls === "vip") {
        const trip = await resolveTrip(readInput({ ...fields, class: cls }), { now: Date.now() });
        assert.deepEqual([checkTrip(trip, Date.now(), ON).kind, classReason(trip, cls)], ["price", "no-airport"], cls);
        continue;
      }
      const { trip, price } = await priced(fields, cls);
      assert.deepEqual([trip.to, trip.ends.to.region, trip.legs.map((leg) => [leg.reason, leg.ride.tenths, leg.ride.minutes, leg.ride.tolls])], ["outside", "ON", [["", 4913, 526, 875]]], cls);
      assert.deepEqual([checkTrip(trip, Date.now(), ON).kind, classReason(trip, cls)], ["price", cls === "electric" ? "electric-range" : ""], cls);
      if (cls === "electric") continue;
      assert.ok(trip.legs[0].ride.tenths >= LONG_MILES * 10);
      if (cls === "sprinter") assert.equal(price.fare, distanceFare("sprinter-executive", 4913, 526), `${cls}: the long-distance card prices the fare`);
      else assert.deepEqual([price.total, price.fare + price.fee + price.tolls], [TN(cls, 4913), TN(cls, 4913)], `${cls}: True North minus $10 with the tolls inside`);
      const params = sessionParams(trip, price, "48213592", ON, Date.now(), SITE);
      assert.deepEqual([stripeSum(params), Number(params.get("metadata[total_cents]")), price.lines.reduce((sum, l) => sum + l.cents, 0), price.tolls], [price.total, price.total, price.total, cls === "sprinter" ? 875 : 0], cls);
      assert.equal(params.get("custom_text[submit][message]").includes(CANADA_SWAP), CANADA_SWAP_CLASSES.includes(cls), cls);
      const quote = await json({ ...fields, class: cls, route: options.route, action: "quote" });
      assert.deepEqual([quote.kind, quote.pay, quote.price.total_cents], ["options", true, options.classes.find((c) => c.class === cls).total_cents], cls);
      assert.equal((await json({ ...fields, class: cls, route: options.route })).kind, "pay", cls);
      assert.match((await book({ ...fields, class: cls, route: options.route, nonce: next() }, true)).headers.get("location"), /^\/booking-confirmed\?session_id=cs_mock_/, cls);
    }
  }
});

await test("CANADA_SWAP_CLASSES is First Class, Electric Class and the Sprinters: on a Canada trip each of them and each of the five Sprinters pays by JSON and form post with the Canada line in the Stripe submit text and first on the confirmation, the Executive Sedan, Business SUV and Business Premium SUV pay with no line, the VIP First Class SUV asks for a price, a stop in Ontario counts as Canada and a trip with no Canadian end has no line", async () => {
  mocked();
  assert.deepEqual(CANADA_SWAP_CLASSES, ["first", "electric", "sprinter"]);
  assert.equal(CANADA_SWAP, "On Canada trips, we may send a similar vehicle if this one isn't available.");
  assert.equal("canada-class" in REASONS, false);
  const fields = { ...BASE, from_text: MANHATTAN, to_text: TORONTO };
  const options = await json({ ...fields, action: "options" });
  await refused({ ...fields, route: options.route });
  for (const [cls, sprinter] of [...CARS.filter((cls) => cls !== "sprinter" && cls !== "electric" && cls !== "vip").map((cls) => [cls, ""]), ...SPRINTERS.map((key) => ["sprinter", key])]) {
    const pick = { ...fields, class: cls, ...(sprinter && { sprinter, passengers: "6" }), route: options.route };
    const paid = await json(pick);
    assert.equal(paid.kind, "pay", sprinter || cls);
    const notes = (await confirmed(paid.url)).notes;
    assert.equal(notes[0] === CANADA_SWAP, CANADA_SWAP_CLASSES.includes(cls), `${sprinter || cls}: ${notes[0]}`);
    assert.equal(notes.filter((n) => n === CANADA_SWAP).length, CANADA_SWAP_CLASSES.includes(cls) ? 1 : 0, sprinter || cls);
    const posted = (await book({ ...pick, nonce: next() }, true)).headers.get("location");
    assert.match(posted, /^\/booking-confirmed\?session_id=cs_mock_/, sprinter || cls);
    assert.equal((await confirmed(posted)).notes.includes(CANADA_SWAP), CANADA_SWAP_CLASSES.includes(cls), sprinter || cls);
  }
  const stop = await json({ ...BASE, from_text: MANHATTAN, stop1_text: TORONTO, to_text: "277 Bedford Ave, Brooklyn, NY 11211", action: "options" });
  assert.deepEqual(lines(stop), CANADA_LINES, "a stop in Ontario is a Canada trip");
  const montreal = await json({ ...BASE, from_text: MANHATTAN, to_text: MONTREAL, class: "electric" });
  assert.equal(montreal.kind, "pay", "Electric Class pays to Montreal, under 400 miles");
  assert.equal((await confirmed(montreal.url)).notes[0], CANADA_SWAP, "with the Canada line first on the confirmation");
  const home = await json({ ...BASE, from_text: MANHATTAN, to_text: "277 Bedford Ave, Brooklyn, NY 11211", class: "first", action: "options" });
  assert.deepEqual(lines(home), CARS.map((cls) => [cls, ""]), "a trip with no Canadian end has no Canada line");
  const usPaid = await json({ ...BASE, from_text: MANHATTAN, to_text: "Greenwich, CT 06830", class: "first" });
  assert.ok(!(await confirmed(usPaid.url)).notes.includes(CANADA_SWAP), "a US trip in First Class pays with no Canada line");
});

await test("the short-notice line wins over the Canada line: First Class from JFK to the CN Tower under FIRST_BUSY_HOURS shows only the Escalade line on its card, at checkout and on the confirmation, and two hours or more away it shows the Canada line, while Electric Class is off on this 512 mile trip with no line", async () => {
  mocked();
  assert.equal(FIRST_BUSY_HOURS, 2);
  const at = (ms) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(ms)).map(({ type, value }) => [type, value]));
    return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
  };
  const slot = (minutes) => at(Math.ceil((Date.now() + minutes * 60000) / 300000) * 300000);
  for (const [minutes, line] of [[110, FIRST_BUSY], [150, CANADA_SWAP]]) {
    const fields = { ...BASE, ...slot(minutes), class: "first", from_text: "John F. Kennedy (JFK), Terminal 4", from_id: "jfk-t4", to_text: TORONTO };
    const options = await json({ ...fields, action: "options" });
    assert.deepEqual([options.kind, options.pay, options.classes.find((c) => c.class === "first").busy], ["options", true, line], `${minutes} minutes`);
    assert.deepEqual(["reason", "busy"].map((k) => options.classes.find((c) => c.class === "electric")[k]), ["electric-range", undefined], `${minutes} minutes: Electric Class is off past 400 miles`);
    const { trip, price } = await priced(fields, "first");
    const submit = sessionParams(trip, price, "48213592", ON, Date.now(), SITE).get("custom_text[submit][message]");
    assert.deepEqual([submit.includes(line), submit.includes(line === FIRST_BUSY ? CANADA_SWAP : FIRST_BUSY)], [true, false], `${minutes} minutes: ${submit}`);
    const paid = await json({ ...fields, route: options.route });
    const notes = (await confirmed(paid.url)).notes;
    assert.deepEqual([notes[0], notes.includes(line === FIRST_BUSY ? CANADA_SWAP : FIRST_BUSY)], [line, false], `${minutes} minutes`);
  }
});

for (const [name, from, tenths, minutes, drive, tolls, normal, sprinters] of [
  ["JFK Terminal 4", { from_text: "John F. Kennedy (JFK), Terminal 4", from_id: "jfk-t4" }, 5121, 551, "9 h 11 min", 1925, [["suv", 250148], ["premium", 289505], ["vip", null], ["first", 346465], ["sedan", 234445], ["electric", null], ["sprinter", 561873]], [689511, 689511, 785977, 561873, 850081, 881825]],
  ["LaGuardia", { from_text: "LaGuardia (LGA)", from_id: "lga" }, 5007, 529, "8 h 49 min", 875, [["suv", 244733], ["premium", 283235], ["vip", null], ["first", 339055], ["sedan", 229315], ["electric", null], ["sprinter", 547101]], [671612, 671612, 765711, 547101, 828245, 859216]],
]) {
  await test(`${name} to the CN Tower, ${tenths / 10} miles and ${minutes} minutes, over the old 500 mile limit, typed or picked, is priced and payable in 9 cards, the four True North classes at True North minus $10 with the tolls inside and the Sprinters on the long-distance card, Electric Class off past 400 miles, the VIP First Class SUV asking for a price, with the Canada line on First Class and the five Sprinters and not on the Executive Sedan, Business SUV or Business Premium SUV`, async () => {
    mocked();
    const cars = normal;
    const picked = await pick("mock-cn-tower", TOWER);
    for (const to of [{ to_text: TORONTO }, { to_text: TOWER, to_ticket: picked.ticket }]) {
      const fields = { ...BASE, ...from, ...to };
      const options = await json({ ...fields, action: "options" });
      assert.deepEqual([options.kind, options.reason, options.pay, options.ride.miles, options.ride.minutes], ["options", "", true, tenths / 10, minutes], to.to_text);
      assert.deepEqual(totals(options), cars);
      assert.deepEqual(totals(options), TN_CARDS(tenths, sprinters[SPRINTERS.indexOf("sprinter-executive")]));
      assert.deepEqual(options.vehicles.map((v) => [v.vehicle, v.total_cents]), SPRINTERS.map((key, i) => [key, sprinters[i]]));
      assert.ok(allPriced(options));
      assert.deepEqual(lines(options), FAR_LINES);
      await refused({ ...fields, route: options.route });
      for (const [cls, sprinter] of [...CARS.filter((cls) => cls !== "sprinter" && cls !== "electric" && cls !== "vip").map((cls) => [cls, ""]), ...SPRINTERS.map((key) => ["sprinter", key])]) {
        const chosen = { ...fields, class: cls, ...(sprinter && { sprinter }) };
        const { trip, price } = await priced(chosen, cls);
        const key = sprinter || cls;
        assert.deepEqual([trip.legs.map((leg) => [leg.reason, leg.ride.tenths, leg.ride.minutes, leg.ride.tolls]), sprinter ? price.fare : price.fare + price.fee + price.tolls, price.tolls, price.total], [[["", tenths, minutes, tolls]], sprinter ? distanceFare(key, tenths, minutes) : price.total, sprinter ? tolls : 0, sprinter ? sprinters[SPRINTERS.indexOf(sprinter)] : cars.find(([c]) => c === cls)[1]], key);
        const params = sessionParams(trip, price, "48213592", ON, Date.now(), SITE);
        assert.deepEqual([stripeSum(params), Number(params.get("metadata[total_cents]")), params.get("metadata[miles]"), params.get("metadata[minutes]")], [price.total, price.total, (tenths / 10).toFixed(1), String(minutes)], key);
        assert.ok([...params].every(([k, v]) => !k.includes("metadata[") || [...v].length <= 500), key);
        const paid = await json({ ...chosen, route: options.route });
        assert.equal(paid.kind, "pay", key);
        const done = await confirmed(paid.url);
        assert.deepEqual([done.total_cents, done.notes.includes(CANADA_SWAP), done.summary.endsWith(`, ${(tenths / 10).toFixed(1)} miles and ${drive}.`)], [price.total, CANADA_SWAP_CLASSES.includes(cls), true], `${key}: ${done.summary}`);
        assert.match((await book({ ...chosen, route: options.route, nonce: next() }, true)).headers.get("location"), /^\/booking-confirmed\?session_id=cs_mock_/, key);
      }
    }
  });
}

await test("the CN Tower back to Midtown, 491.9 miles and 485 minutes with $25.54 of tolls, is priced in every class and pays, and the round trip prices both rides and pays", async () => {
  mocked();
  const back = await json({ ...BASE, from_text: TORONTO, to_text: MANHATTAN, action: "options" });
  assert.deepEqual([back.kind, back.reason, back.pay], ["options", "", true]);
  assert.deepEqual(totals(back), [["suv", 240553], ["premium", 278395], ["vip", null], ["first", 333335], ["sedan", 225355], ["electric", null], ["sprinter", 534193]]);
  assert.deepEqual(totals(back), TN_CARDS(4919, 534193));
  assert.ok(allPriced(back), JSON.stringify(back.classes));
  assert.deepEqual(lines(back), FAR_LINES);
  assert.deepEqual(back.price.lines.map((l) => l.label), ["Fare", "Service fee"], "the all-in Business SUV has the $25.54 of tolls inside");
  assert.equal((await json({ ...BASE, from_text: TORONTO, to_text: MANHATTAN, route: back.route })).kind, "pay");
  const round = { ...BASE, from_text: MANHATTAN, to_text: TORONTO, return: "1", return_date: LATER, return_time: "10:00" };
  const both = await json({ ...round, action: "options" });
  assert.deepEqual([both.kind, both.reason, both.pay, both.price.total_cents], ["options", "", true, 240268 + 240553]);
  assert.equal((await json({ ...round, route: both.route })).kind, "pay");
});

await test("Midtown and JFK to Place Ville Marie in Montreal, typed or picked from the list, and back are priced in every class but the VIP First Class SUV, which asks for a price, and pay online, the Quebec end keeps QC as its region and no New York sales tax", async () => {
  mocked();
  const picked = await pick("mock-ville-marie", VILLE_MARIE);
  assert.deepEqual([picked.zone, verifyTicket(picked.ticket, VILLE_MARIE, Date.now()).region], ["outside", "QC"]);
  const cases = [
    [{ from_text: MANHATTAN, to_text: MONTREAL }, 367.7, 359, 181558, 717],
    [{ from_text: MANHATTAN, to_text: VILLE_MARIE, to_ticket: picked.ticket }, 367.7, 359, 181558, 717],
    [{ from_text: MONTREAL, to_text: MANHATTAN }, 368.1, 364, 181748, 2396],
    [{ from_text: "John F. Kennedy (JFK)", from_id: "jfk", to_text: MONTREAL }, 386.3, 383, null, 717],
    [{ from_text: MONTREAL, to_text: "John F. Kennedy (JFK)", to_id: "jfk" }, 385.9, 378, null, 1836],
  ];
  for (const [ends, miles, minutes, suv, tolls] of cases) {
    const options = await json({ ...BASE, ...ends, action: "options" });
    assert.deepEqual([options.kind, options.reason, options.pay, options.ride.miles, options.ride.minutes], ["options", "", true, miles, minutes], JSON.stringify(ends));
    assert.ok(allPriced(options), JSON.stringify(totals(options)));
    assert.deepEqual(lines(options), CANADA_LINES);
    if (suv) assert.deepEqual([options.price.total_cents, TN("suv", Math.round(miles * 10))], [suv, suv]);
    assert.equal(options.price.lines.some((l) => l.label.startsWith("Tolls")), false, JSON.stringify(options.price.lines));
    assert.ok(!options.price.lines.some((l) => l.label === "NYC sales tax"));
    assert.equal((await json({ ...BASE, ...ends, route: options.route })).kind, "pay", JSON.stringify(ends));
    const { trip } = await priced({ ...BASE, ...ends }, "suv");
    assert.equal(trip.legs[0].ride.tolls, tolls, "the route's tolls are inside the all-in price");
    assert.deepEqual([trip.legs[0].salesTax, [trip.ends.from.region, trip.ends.to.region].includes("QC")], [{ area: "", percent: "0" }, true]);
  }
});

await test("Toronto Pearson picked from the list is another airport in Ontario: the trip to Midtown is priced by distance in every class but the VIP First Class SUV, which asks for a price, with no meet and greet and pays, and an airport typed in Ontario is another airport too while a hotel by it stays an address", async () => {
  mocked();
  const picked = await pick("mock-yyz", PEARSON);
  assert.deepEqual([picked.kind, picked.zone, picked.area, picked.airport, verifyTicket(picked.ticket, PEARSON, Date.now()).region], ["ok", "airport-other", "Other airport", true, "ON"]);
  const fields = { ...BASE, from_text: PEARSON, from_ticket: picked.ticket, to_text: MANHATTAN };
  const options = await json({ ...fields, action: "options" });
  assert.deepEqual([options.kind, options.reason, options.pay, options.ride.miles, options.ride.minutes, options.meet_offered ?? false], ["options", "", true, 491.6, 470, false]);
  assert.ok(allPriced(options), JSON.stringify(totals(options)));
  assert.equal((await json({ ...fields, route: options.route })).kind, "pay");
  assert.deepEqual(classifyText("Toronto Pearson International Airport, Mississauga, ON L5P 1B2, Canada"), { zone: "airport-other", id: "" });
  assert.deepEqual(classifyText("Sheraton Gateway Hotel, Toronto Pearson International Airport, Mississauga, ON L5P 1C4"), { zone: "outside", id: "" });
});

await test("the server checks fail closed for Canada: a route far over the old 500 miles and 720 minutes still prices and pays, a trip that starts and ends in Canada is outside-us with no route lookup, an hourly booking from a place in Ontario is outside-hourly, and a trip to British Columbia, a label from another province or a pin outside the province is never priced", async () => {
  mocked();
  const fields = { ...BASE, from_text: MANHATTAN, to_text: TORONTO };
  const key = routeKey({ address: MANHATTAN }, { address: TORONTO }, nycToUtc(SOON, "10:00").toISOString());
  for (const ride of [[5001, 526], [4913, 721], [9000, 1500]]) {
    const far = await json({ ...fields, route: signRoute([[key, ...ride]], Date.now()), action: "options" });
    assert.deepEqual([far.kind, far.reason, far.pay, far.ride.miles, far.ride.minutes], ["options", "", true, ride[0] / 10, ride[1]], JSON.stringify(ride));
    assert.ok(allPriced(far), JSON.stringify(totals(far)));
    assert.equal(far.price.total_cents, far.classes.find((c) => c.class === "suv").total_cents);
    const pay = await json({ ...fields, route: signRoute([[key, ...ride]], Date.now()) });
    assert.deepEqual([pay.kind, "url" in pay], ["pay", true], JSON.stringify(ride));
  }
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
  assert.deepEqual(options.price.lines.map((l) => [l.label, l.label === "Extra stop" ? l.cents : 0]), [["Fare", 0], ["Service fee", 0], ["Extra stop", 2000]], "the $12.75 of tolls are inside the all-in Business SUV price");
  assert.equal(options.price.lines.reduce((sum, l) => sum + l.cents, 0), options.price.total_cents);
  assert.equal((await json({ ...fields, route: options.route })).kind, "pay");
  const { trip } = await priced({ ...BASE, from_text: MANHATTAN, stop1_text: MONTREAL, to_text: "Greenwich, CT 06830" }, "suv");
  assert.ok(trip.route && trip.legs.every((leg) => !leg.reason && leg.ride), JSON.stringify(trip.legs));
});

await test("tolls come from the route where Google gives them: a route to Toronto whose toll estimate Google gives in Canadian dollars is still priced and paid, with no tolls line, the tolls charged after the ride in a Sprinter and inside the all-in Business SUV total, while the US dollar estimate is the Sprinter's Tolls line", async () => {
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
    assert.deepEqual(tollLine ? tollLine.cents : null, null, price.currencyCode);
    assert.deepEqual(options.price.notes, laterNotes("distance", "", false, true, true), price.currencyCode);
    assert.equal(options.price.total_cents, TN("suv", 4913), "the all-in total does not move with the tolls");
    assert.equal(options.price.lines.reduce((sum, l) => sum + l.cents, 0), options.price.total_cents);
    assert.equal((await json({ ...fields, route: options.route })).kind, "pay", price.currencyCode);
    const van = await json({ ...fields, class: "sprinter", passengers: "6", route: options.route, action: "options" });
    assert.deepEqual(van.price.notes, laterNotes("distance", "", false, tolls !== null), `${price.currencyCode} Sprinter`);
    assert.equal(van.price.lines.reduce((sum, l) => sum + l.cents, 0), van.price.total_cents);
    const vanLine = van.price.lines.find((l) => l.label.startsWith("Tolls"));
    assert.deepEqual(vanLine ? vanLine.cents : null, tolls, `${price.currencyCode} Sprinter tolls line`);
  }
});

await test("a Sprinter to the CN Tower shows one swap line, the Canada line, on the Stripe page, in the options answer, on the confirmation and in the customer email, with no Sprinter swap note beside it, while the same Sprinter to JFK keeps only its swap note", async () => {
  mocked();
  const fields = { ...BASE, from_text: MANHATTAN, to_text: TORONTO, class: "sprinter" };
  const options = await json({ ...fields, sprinter: "sprinter-executive", action: "options" });
  assert.equal(options.classes.find((c) => c.class === "sprinter").busy, CANADA_SWAP);
  for (const key of SPRINTERS) {
    const { trip, price } = await priced({ ...fields, sprinter: key }, "sprinter");
    const message = sessionParams(trip, price, "48213592", ON, Date.now(), SITE).get("custom_text[submit][message]");
    assert.deepEqual([message.split(CANADA_SWAP).length - 1, /SUVs/.test(message), message.endsWith(` ${CANADA_SWAP}`)], [1, false, true], `${key}: ${message}`);
    const paid = await json({ ...fields, sprinter: key, route: options.route });
    assert.equal(paid.kind, "pay", key);
    const done = await confirmed(paid.url);
    assert.deepEqual([done.notes[0], "sprinter_note" in done, JSON.stringify(done).includes("SUVs")], [CANADA_SWAP, false, false], key);
    const metadata = Object.fromEntries([...sessionParams(trip, price, "48213592", ON, Date.now(), SITE)].filter(([k]) => k.startsWith("metadata[")).map(([k, v]) => [k.slice(9, -1), v]));
    const session = { id: "cs_test_CanadaSprinter0001", object: "checkout.session", livemode: false, status: "complete", payment_status: "paid", amount_total: price.total, currency: "usd", client_reference_id: metadata.ref, payment_intent: null, created: Math.floor(Date.now() / 1000), customer_details: { email: ME.email, name: ME.name, phone: "+12125550100" }, custom_text: { submit: { message } }, metadata };
    const [customer] = bookingLetters(session, { owners: [], from: { name: "NYC LUX RIDE", address: "info@nycluxride.com" } });
    assert.equal(customer.kind, "customer", key);
    for (const body of [customer.text, customer.html]) assert.deepEqual([body.split(CANADA_SWAP.replace("'", "&#39;")).length - 1 + body.split(CANADA_SWAP).length - 1, /SUVs/.test(body)], [1, false], `${key} email`);
  }
  const home = { ...BASE, from_text: MANHATTAN, to_text: "John F. Kennedy (JFK)", to_id: "jfk", class: "sprinter", sprinter: "sprinter-white-limo" };
  const { trip, price } = await priced(home, "sprinter");
  const message = sessionParams(trip, price, "48213592", ON, Date.now(), SITE).get("custom_text[submit][message]");
  assert.deepEqual([message.includes(CANADA_SWAP), message.endsWith(` ${SPRINTER_NOTES[2]}`)], [false, true], message);
  const done = await confirmed((await json(home)).url);
  assert.deepEqual([done.sprinter_note, done.notes.includes(CANADA_SWAP)], [SPRINTER_NOTES[2], false]);
});

if (failures) {
  report(`\n${failures} Canada test(s) failed`);
  process.exit(1);
}
console.log("\nAll Canada tests passed");
process.exit(0);
