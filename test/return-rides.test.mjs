import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const KEY = ["rk", "test", "51NlrFakeKeyUsedOnlyInTests"].join("_");
Object.assign(process.env, { GOOGLE_MOCK: "true", PAYMENTS_ENABLED: "true", STRIPE_SECRET_KEY: KEY, BOOKING_REF_SECRET: "rides-ref-secret-0123456789abcdef", PLACE_TICKET_SECRET: "rides-ticket-secret-0123456789abcdef" });
for (const name of ["PRICES_LIVE", "DISCOUNT_CODES", "BOOK_MOCK", "CODES_MOCK", "SUPABASE_URL", "RIDE_BACK_LINK", "PAY_BLACKOUT_DATES"]) delete process.env[name];
const sent = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.startsWith("https://api.stripe.com/v1/checkout/sessions")) {
    const form = new URLSearchParams(init.body);
    let total = 0;
    for (let i = 0; form.has(`line_items[${i}][quantity]`); i++) total += Number(form.get(`line_items[${i}][quantity]`)) * Number(form.get(`line_items[${i}][price_data][unit_amount]`));
    sent.push({ form, total });
    return new Response(JSON.stringify({ id: "cs_test_r1I2d3E4s5R6e7T8u9R0", object: "checkout.session", url: "https://checkout.stripe.com/c/pay/cs_test_r1I2d3E4s5R6e7T8u9R0", amount_total: total }), { status: 200 });
  }
  throw new Error(`no network in this test: ${u}`);
};
const quiet = console.error;
console.error = (...args) => {
  if (!/^(route-tolls|prices-|book-route)/.test(String(args[0]))) quiet(...args);
};

const T = await import("../api/_trip.mjs");
const C = await import("../api/_copy.mjs");
const R = await import("../api/_rates.mjs");
const B = await import("../api/_book.mjs");
const P = await import("../api/_prices.mjs");
const S = await import("../api/_stripe.mjs");
const MAIL = await import("../api/_mail.mjs");
const BOOK = await import("../api/book.mjs");
const { localById } = await import("../api/_places.mjs");

let failures = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    quiet(`  FAIL ${name}\n       ${String(err.message).split("\n").slice(0, 14).join("\n       ")}`);
  }
}

const NOW = Date.parse("2026-12-20T17:00:00Z");
const ON = { paymentsEnabled: true, blackout: [], blackoutBad: false };
const MAN = "350 5th Ave, New York, NY 10118";
const JFK = "John F. Kennedy (JFK)";
const SEC = "Secaucus, NJ 07094";
const PHL = "1500 Market St, Philadelphia, PA 19102";
const GRE = "Greenwich, CT 06830";
const EWR_TEXT = "Newark Liberty International Airport, Newark, NJ 07114";
const RIV = "19 Coventry Ln, Riverside, CT 06878";
const BED = "277 Bedford Ave, Brooklyn, NY 11211";
const WAIN = "14 Wainscott Main St, Wainscott, NY 11975";
const OUT = { trip_type: "return", from_text: JFK, from_id: "jfk", to_text: MAN, date: "2026-12-28", time: "10:00", return_date: "2026-12-30", return_time: "18:00", passengers: "2", class: "suv", action: "pay", tip: "0" };
const EX2 = { ...OUT, return_from_text: SEC, return_to_text: JFK, return_to_id: "jfk" };
const tables = (fn) => B.withTables(B.FACTORY, fn);
const run = (fields) => tables(async () => {
  const trip = await T.resolveTrip(T.readInput(fields), { now: NOW });
  const check = T.checkTrip(trip, NOW, ON);
  return { trip, check, price: check.kind === "price" && !check.reason ? T.priceTrip(trip, ON) : null };
});
const priced = async (fields) => {
  const out = await run(fields);
  assert.deepEqual(out.check, { kind: "price", reason: "", hold: "" }, JSON.stringify(fields));
  return out;
};
const oneWay = (from, to, date, time, extra = {}) => priced({ ...extra, trip_type: "one", ...from, ...to, date, time, return: "", passengers: extra.passengers || "2", class: extra.class || "suv", action: "pay", tip: "0" });
const at = (text, id = "") => ({ text, id });
const ends = (from, to) => ({ from_text: from.text, from_id: from.id, to_text: to.text, to_id: to.id });
const legOf = (price, i) => ({ fare: price.legs[i].fare, fee: price.legs[i].fee, tolls: price.legs[i].tolls });
const bare = (price) => ({ fare: price.fare, fee: price.fee, tolls: price.tolls });

await test("R1: trip_type=return and trip_type=one with return=1 read as a one way trip with the return on, the six return end fields are kept only with the return on and cut like the other ends, by the hour drops them, and the return texts join the options reference only when typed", () => {
  const a = T.readInput({ ...OUT, return_from_text: SEC, return_from_id: "jfk", return_to_ticket: "v1.short.mac" });
  const b = T.readInput({ ...OUT, trip_type: "one", return: "1", return_from_text: SEC });
  assert.deepEqual([a.trip_type, a.return, b.trip_type, b.return], ["one", true, "one", true]);
  assert.deepEqual([a.return_from_text, a.return_from_id, a.return_to_ticket], [SEC, "jfk", ""]);
  const off = T.readInput({ ...OUT, trip_type: "one", return_from_text: SEC, return_to_text: JFK, return_to_id: "jfk" });
  assert.deepEqual([off.return, off.return_from_text, off.return_to_text, off.return_to_id], [false, "", "", ""]);
  const hourly = T.readInput({ ...OUT, trip_type: "hour", hours: "3", return_from_text: SEC, return: "1" });
  assert.deepEqual([hourly.trip_type, hourly.return, hourly.return_from_text, hourly.return_date], ["hour", false, "", ""]);
  assert.equal(T.readInput({ ...OUT, return_from_text: ` ${"B".repeat(250)} ` }).return_from_text, "B".repeat(200));
  assert.equal(T.readInput({ ...OUT, return_to_id: "JFK" }).return_to_id, "");
  const ref = (fields) => T.requestRef(T.readInput({ ...fields, action: "options", nonce: "nonce-rides-0000000001" }));
  assert.equal(ref(OUT), ref({ ...OUT, trip_type: "one", return: "1" }));
  assert.notEqual(ref(EX2), ref(OUT));
});

await test("R2 and R3: blank return ends and ends typed the same as the reversed ride out give return_own false and release 30's legs, prices and lines, so Example 1, JFK to 350 5th Ave and back in a Business SUV, is 18500 for each ride and 37000 in all", async () => {
  const linked = await priced(OUT);
  const typed = await priced({ ...OUT, return_from_text: MAN, return_to_text: JFK, return_to_id: "jfk" });
  const old = await priced({ ...OUT, trip_type: "one", return: "1" });
  for (const { trip, price } of [linked, typed]) {
    assert.equal(trip.return_own, false);
    assert.deepEqual(price.legs, old.price.legs);
    assert.deepEqual(price.lines, old.price.lines);
    assert.deepEqual(price.notes, old.price.notes);
  }
  assert.deepEqual([linked.price.legs.map((leg) => leg.total), linked.price.total], [[18500, 18500], 37000]);
  assert.equal(linked.trip.ends.return_from, linked.trip.ends.to);
  assert.equal(linked.trip.ends.return_to, linked.trip.ends.from);
});

await test("R4: an own route, the owner's Example 2 with the return from Secaucus to JFK, keeps the ride out at its one way price and prices the return as the one way ride from Secaucus to JFK at the return date and time, 18500 and 23400 in a Business SUV, 41900 in all", async () => {
  const { trip, price } = await priced(EX2);
  assert.equal(trip.return_own, true);
  const out = await oneWay({ from_text: JFK, from_id: "jfk" }, { to_text: MAN }, OUT.date, OUT.time);
  const back = await oneWay({ from_text: SEC }, { to_text: JFK, to_id: "jfk" }, OUT.return_date, OUT.return_time);
  assert.deepEqual(legOf(price, 0), bare(out.price));
  assert.deepEqual(legOf(price, 1), bare(back.price));
  assert.deepEqual([price.legs.map((leg) => leg.total), price.total], [[18500, 23400], 41900]);
  assert.deepEqual(trip.legs.map((leg) => [leg.from, leg.to, leg.back]), [["jfk", "manhattan", false], ["outside", "jfk", true]]);
  assert.deepEqual(T.legBasis(trip).map((item) => [item.back, item.basis, item.key]), [[false, ...T.legBasis({ ...out.trip }).map((item) => [item.basis, item.key])[0]], [true, ...T.legBasis({ ...back.trip }).map((item) => [item.basis, item.key])[0]]]);
});

const { vipCard } = await import("./vip-lib.mjs");
const SPRINTERS = Object.keys(R.VEHICLES).filter((key) => R.VEHICLES[key].cls === "sprinter");
const PICKS = [...Object.keys(R.CLASSES).filter((cls) => cls !== "sprinter").map((cls) => ({ class: cls })), ...SPRINTERS.map((vehicle) => ({ class: "sprinter", sprinter: vehicle }))];
const ROUTES = [
  [at(JFK, "jfk"), at(MAN), at(SEC), at(JFK, "jfk")],
  [at(MAN), at(PHL), at(GRE), at(MAN)],
  [at(MAN), at(GRE), at(PHL), at(MAN)],
  [at(EWR_TEXT), at(RIV), at(GRE), at(MAN)],
  [at(MAN), at(JFK, "jfk"), at(MAN), at("LaGuardia (LGA)", "lga")],
  [at(MAN), at(BED), at(WAIN), at(JFK, "jfk")],
];

await test("R4 and R5: in every class, each Sprinter and the VIP, over six own routes, the ride out equals its one way booking and the return equals the one way booking of its own route at the return time, with the VIP's flat price on the airport rides from New York City and its own card on a ride that is not one of them", async () => {
  let compared = 0;
  for (const pick of PICKS) for (const [a, b, c, d] of ROUTES) {
    const fields = { ...OUT, ...pick, ...ends(a, b), return_from_text: c.text, return_from_id: c.id, return_to_text: d.text, return_to_id: d.id };
    const both = await run(fields);
    const out = await run({ ...fields, trip_type: "one", return_from_text: "", return_to_text: "" });
    const back = await run({ ...fields, trip_type: "one", ...ends(c, d), date: OUT.return_date, time: OUT.return_time, return_from_text: "", return_to_text: "" });
    const label = `${JSON.stringify(pick)} ${[a, b, c, d].map((end) => end.text).join(" / ")}`;
    assert.equal(both.trip.return_own, true, label);
    if (out.check.kind !== "price" || out.check.reason) {
      assert.deepEqual(both.check, out.check.kind === "quote" ? out.check : { ...out.check, hold: "" }, label);
      continue;
    }
    if (back.check.kind !== "price" || back.check.reason) {
      if (back.check.kind === "quote") assert.equal(both.check.kind, "quote", label);
      else assert.deepEqual(both.check, { kind: "price", reason: back.check.reason, hold: "" }, label);
      continue;
    }
    assert.deepEqual(both.check, { kind: "price", reason: "", hold: "" }, label);
    assert.deepEqual(legOf(both.price, 0), bare(out.price), label);
    assert.deepEqual(legOf(both.price, 1), bare(back.price), label);
    assert.equal(both.price.fare + both.price.fee + both.price.tolls, out.price.total + back.price.total, label);
    compared += 1;
  }
  assert.ok(compared >= 50, `${compared} own routes compared`);
  const vip = await run({ ...EX2, class: "vip" });
  assert.deepEqual(vip.check, { kind: "price", reason: "", hold: "" });
  assert.deepEqual([vip.trip.return_own, vip.price.legs.map((leg) => leg.total)], [true, [35000, vipCard(250, ["NJ", "NY"])]]);
  const flat = await priced({ ...OUT, class: "vip", return_from_text: "1535 Broadway, New York, NY 10036", return_to_text: "LaGuardia (LGA)", return_to_id: "lga" });
  assert.deepEqual([flat.trip.return_own, flat.price.legs.map((leg) => leg.total)], [true, [35000, 35000]]);
});

await test("R6: after a ride out with two stops, a straight return on its own route equals that return priced one way, the ride out keeps its one way price with its stops, and the stops are charged on the ride out only", async () => {
  const fields = { ...OUT, class: "sedan", stop1_text: "200 Park Ave, New York, NY 10166", stop2_text: BED, to_text: MAN, return_from_text: MAN, return_to_text: EWR_TEXT };
  const { trip, price } = await priced(fields);
  const out = await priced({ ...fields, trip_type: "one", return_from_text: "", return_to_text: "" });
  const back = await oneWay({ from_text: MAN }, { to_text: EWR_TEXT }, OUT.return_date, OUT.return_time, { class: "sedan" });
  assert.equal(trip.return_own, true);
  assert.deepEqual(legOf(price, 0), bare(out.price));
  assert.deepEqual(legOf(price, 1), bare(back.price));
  assert.deepEqual([price.stops, price.stopCount], [out.price.stops, out.price.stopCount]);
  assert.ok(price.stops > 0);
});

await test("R7: a ride out from Manhattan to Brooklyn keeps its one way price beside a return from Wainscott to JFK, and only the return carries the Hamptons rate", async () => {
  const fields = { ...OUT, from_text: MAN, from_id: "", to_text: BED, return_from_text: WAIN, return_to_text: JFK, return_to_id: "jfk" };
  const { price } = await priced(fields);
  const out = await oneWay({ from_text: MAN }, { to_text: BED }, OUT.date, OUT.time);
  const back = await oneWay({ from_text: WAIN }, { to_text: JFK, to_id: "jfk" }, OUT.return_date, OUT.return_time);
  assert.deepEqual([legOf(price, 0), legOf(price, 1)], [bare(out.price), bare(back.price)]);
  const reversed = await priced({ ...fields, return_from_text: "", return_to_text: "" });
  assert.equal(reversed.price.legs[0].total, out.price.total);
  assert.deepEqual([T.hamptonsTrip(out.trip), T.hamptonsTrip(back.trip)], [false, true]);
});

await test("R8: on an own route, meet and greet is charged once for the ride out's airport pickup, each child seat once per ride, dogs once and stops on the ride out only, and the total is both rides plus the extras plus the tip", async () => {
  const fields = { ...EX2, passengers: "4", meet: "1", infant_seats: "1", booster_seats: "1", small_dogs: "1", large_dogs: "1", tip: "15" };
  const { price } = await priced(fields);
  const book = B.FACTORY.EXTRAS;
  assert.deepEqual([price.meet, price.seats, price.dogs, price.stops], [book.meet, 2 * 2 * book.seat, book["dog-small"] + book["dog-large"], 0]);
  assert.equal(price.seatLabel, `Child seats (2 x ${T.money(book.seat)}, both rides)`);
  assert.equal(price.tip, R.percentCents(price.fare, "15"));
  assert.equal(price.total, price.legs.reduce((sum, leg) => sum + leg.total, 0) + price.meet + price.seats + price.dogs + price.tip);
  assert.deepEqual(price.lines.map((item) => item.label), ["Fare", "Service fee", "Tolls and airport fees", "Meet and greet", `Child seats (2 x ${T.money(book.seat)}, both rides)`, ...price.dogLabels, "Tip for your driver (15%)"]);
  assert.equal(price.lines.reduce((sum, item) => sum + item.cents, 0), price.total);
});

const rule = (trips, kind = "percent") => ({ code: "RIDES10", kind, percent: 10, amount_cents: 2500, classes: T.CODE_CLASSES, trips, min_cents: null, version: 1 });

await test("R9 and R16: on an own route a code is worked out per ride: a 10% code for airport rides takes its saving from the airport ride alone, a code for city rides from the city ride alone, a code for both gives the reversed formula over both rides, the split follows fare plus service fee, and a code for neither is refused with trip", async () => {
  const city = { ...OUT, from_text: MAN, from_id: "", to_text: BED, return_from_text: BED, return_to_text: JFK, return_to_id: "jfk" };
  const { trip, price } = await priced(city);
  const airport = T.applyCode(price, trip, rule(["airport"]));
  const [out, back] = price.legs;
  const backSaving = Math.min(R.percentCents(back.fare + back.fee + back.tolls, "10"), Math.floor((back.fare + back.fee + back.tolls) / 2), back.fare + back.fee - R.CODE_FLOOR_CENTS);
  assert.equal(airport.cents, backSaving);
  assert.deepEqual(airport.price.legs[0], out);
  assert.equal(airport.price.legs[1].total, back.total - backSaving);
  assert.equal(airport.price.savingBack, backSaving);
  const town = T.applyCode(price, trip, rule(["city"]));
  assert.deepEqual(town.price.legs[1], back);
  assert.equal(town.price.legs[0].total, out.total - town.cents);
  assert.equal(town.price.savingBack, 0);
  const all = T.applyCode(price, trip, rule(["airport", "city"]));
  const ride = price.fare + price.fee + price.tolls;
  assert.equal(all.cents, Math.min(R.percentCents(ride, "10"), Math.floor(ride / 2), price.fare + price.fee - R.CODE_FLOOR_CENTS));
  assert.equal(all.price.savingBack, all.cents - Math.floor((all.cents * (out.fare + out.fee)) / (out.fare + out.fee + back.fare + back.fee)));
  assert.deepEqual(T.applyCode(price, trip, rule(["hourly"])), { reason: "trip" });
  const reversed = await priced(OUT);
  const code = T.applyCode(reversed.price, reversed.trip, rule(["airport"]));
  assert.deepEqual(code.price.legs.map((leg) => leg.total), [16650, 16650]);
  assert.equal(code.price.total, 33300);
});

await test("R10: one tip for both rides, a percent of both fares before any code or the custom amount, split by fare for the return, rounded to the cent with the ride out taking the rest, so the shares add up to the tip over a grid of fares, and Example 2 at 20% and with $50", async () => {
  const twenty = (await priced({ ...EX2, tip: "20" })).price;
  assert.equal(twenty.tip, R.percentCents(twenty.fare, "20"));
  assert.equal(twenty.tipBack, Math.round((twenty.tip * twenty.legs[1].fare) / twenty.fare));
  const fifty = (await priced({ ...EX2, tip: "custom", tip_amount: "50" })).price;
  assert.deepEqual([fifty.tip, fifty.tipBack], [5000, Math.round((5000 * fifty.legs[1].fare) / fifty.fare)]);
  for (let fare = 5000; fare < 60000; fare += 977) for (const back of [1, 999, 15379, 59999]) {
    const tip = R.percentCents(fare + back, "15");
    const share = Math.round((tip * back) / (fare + back));
    assert.ok(share >= 0 && share <= tip && tip - share >= 0, `${fare} ${back}`);
  }
  const plain = (await priced({ ...OUT, tip: "25" })).price;
  assert.equal(plain.tipBack, Math.round((plain.tip * plain.legs[1].fare) / plain.fare));
});

await test("R11: an own route return is held on a blackout return date, in the clock change hour, refused before the pickup, unplaced on return_from_text, asks for the return pickup's or the return drop-off's street address and answers return-quote beside a priced ride out", async () => {
  const blocked = await tables(async () => {
    const trip = await T.resolveTrip(T.readInput(EX2), { now: NOW });
    return T.checkTrip(trip, NOW, { ...ON, blackout: [EX2.return_date] });
  });
  assert.equal(blocked.hold, "paused");
  assert.equal((await run({ ...EX2, return_date: "2027-03-14", return_time: "02:30" })).check.hold, "clock-change");
  assert.deepEqual((await run({ ...EX2, return_date: OUT.date, return_time: "09:00" })).check, { kind: "invalid", code: "return-date" });
  assert.deepEqual((await run({ ...EX2, return_from_text: "Nowhere Plaza Hotel" })).check, { kind: "quote", reason: "unplaced", field: "return_from_text" });
  assert.deepEqual((await run({ ...EX2, return_from_text: "Brooklyn" })).check, { kind: "quote", reason: "return-pickup", field: "" });
  assert.deepEqual((await run({ ...EX2, return_from_text: MAN, return_to_text: "Brooklyn", return_to_id: "" })).check, { kind: "quote", reason: "return-dropoff", field: "" });
  delete process.env.GOOGLE_MOCK;
  try {
    assert.deepEqual((await run({ ...EX2, return_from_text: BED, return_to_text: "40-15 Main St, Flushing, NY 11354", return_to_id: "" })).check, { kind: "quote", reason: "return-quote", field: "" });
    assert.deepEqual((await run({ ...EX2, return_from_text: "Hoboken, NJ 07030" })).check, { kind: "quote", reason: "return-quote", field: "" });
  } finally {
    process.env.GOOGLE_MOCK = "true";
  }
  assert.equal(C.REASONS["return-quote"].text, "We can't price this return online. Choose One way to book the first ride now, or send us both rides.");
  assert.deepEqual([C.REASONS["return-pickup"].text, C.REASONS["return-dropoff"].text], ["Add the street address of the return pickup to see the price.", "Add the street address of the return drop-off to see the price."]);
});

await test("R12: the return flight is kept when a return end of an own route is an airport, dropped when neither is, refused when malformed, and a reversed return keeps release 30's rule of its pickup", async () => {
  assert.equal((await run({ ...EX2, return_flight: "DL 402" })).trip.return_flight, "DL 402");
  assert.equal((await run({ ...OUT, return_from_text: BED, return_to_text: MAN, return_flight: "DL 402" })).trip.return_flight, "");
  assert.deepEqual((await run({ ...EX2, return_flight: "DL#402" })).check, { kind: "invalid", code: "return_flight" });
  assert.equal((await run({ ...OUT, return_flight: "DL 402" })).trip.return_flight, "");
  assert.equal((await run({ ...OUT, from_text: MAN, from_id: "", to_text: JFK, to_id: "jfk", return_flight: "DL 402" })).trip.return_flight, "DL 402");
});

const LOCAL = "http://127.0.0.1:4173";
let nonce = 0;
async function ask(fields, action = "pay") {
  nonce += 1;
  const body = { name: "Pat Rider", email: "pat.rider@example.com", phone: "2125550123", ...fields, action, nonce: `nonce-rides-${String(nonce).padStart(10, "0")}` };
  const before = sent.length;
  const res = await BOOK.POST(new Request(`${LOCAL}/api/book`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json", origin: LOCAL, "x-real-ip": `10.9.${nonce >> 8}.${nonce & 255}` }, body: JSON.stringify(body) }));
  return { status: res.status, answer: await res.json(), call: sent.length > before ? sent[before] : null };
}
const metaOf = (call) => Object.fromEntries([...call.form].filter(([key]) => /^metadata\[/.test(key)).map(([key, value]) => [key.slice(9, -1), value]));
const days = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const LIVE = { date: days(12), return_date: days(14) };

await test("R13: the worst booking, an own route after two stops with both flights beside a direction, a Sprinter, seats, dogs, meet and greet, a code, another rider, notes and the return, writes at most 46 metadata keys, neither pickup_at nor return_at, every value at most 500 characters and return_ride line 1 of seven fields with the two route lines, and stays at most 49 with the three markers", async () => {
  Object.assign(process.env, { DISCOUNT_CODES: "on", BOOK_MOCK: "true", CODES_MOCK: JSON.stringify([{ code: "WORST10", kind: "percent", percent: 10 }]) });
  let params;
  try {
    const fields = { ...OUT, ...LIVE, from_text: "John F. Kennedy (JFK), Terminal 4", from_id: "jfk-t4", stop1_text: MAN, stop2_text: "40 Wall St, New York, NY 10005", to_text: "1535 Broadway, New York, NY 10036", return_from_text: "1 E 161st St, Bronx, NY 10451", return_to_text: "Newark Liberty (EWR)", return_to_id: "ewr", flight: "DL 401", return_flight: "UA 15", meet: "1", sign: "Ben Ortiz", class: "sprinter", sprinter: "sprinter-limo", passengers: "6", tip: "20", rider: "other", pname: "Ben Ortiz", pphone: "+44 20 7946 0958", reach: "whatsapp", notes: "Two strollers and a wheelchair", infant_seats: "1", booster_seats: "1", small_dogs: "1", large_dogs: "1", large_bags: "4", small_bags: "2", code: "WORST10" };
    const trip = await tables(() => T.resolveTrip(T.readInput(fields), { now: Date.now() }));
    params = await tables(() => {
      const plain = T.priceTrip(trip, ON);
      const done = T.applyCode(plain, trip, { ...rule(["airport", "city"]), code: "WORST10" });
      return S.sessionParams(trip, done.price, "48213590", ON, new Date(Date.now() + 3 * 86400000), LOCAL);
    });
  } finally {
    for (const name of ["DISCOUNT_CODES", "BOOK_MOCK", "CODES_MOCK"]) delete process.env[name];
  }
  const meta = Object.fromEntries([...params].filter(([key]) => /^metadata\[/.test(key)).map(([key, value]) => [key.slice(9, -1), value]));
  const keys = Object.keys(meta);
  assert.ok(keys.length <= 46, `${keys.length} keys: ${keys.join(" ")}`);
  assert.ok(keys.length + 3 <= 49);
  for (const key of ["pickup_at", "return_at"]) assert.ok(!keys.includes(key), key);
  for (const key of ["direction", "flight", "return_flight", "return_ride", "discount", "notes", "passenger_name", "seats", "dogs"]) assert.ok(keys.includes(key), key);
  for (const value of Object.values(meta)) assert.ok(Array.from(value).length <= 500);
  const lines = meta.return_ride.split("\n");
  assert.equal(lines.length, 3);
  assert.match(lines[0], /^\d+ \d+ \d+ \d+ \d+ \d+ [ftx]{2}$/);
  assert.ok(lines[0].length <= 64);
  assert.deepEqual(lines.slice(1), ["1 E 161st St, Bronx, NY 10451", "Newark Liberty (EWR)"]);
  assert.match(meta.zones, /, return_from bronx, return_to ewr$/);
  assert.match(meta.places, /return_to ewr/);
  assert.equal(meta.places.length <= 500, true);
});

await test("R13, the Stripe request of an own route: the Fare line reads the ride out at the flat airport rate and the return's miles and time, adds Return from Secaucus to JFK and each ride's price, the payment description names the return pickup and drop-off, and the options answer carries each ride's price and rides_cents on each class", async () => {
  const fields = { ...EX2, ...LIVE, tip: "20" };
  const options = await ask(fields, "options");
  assert.deepEqual(options.answer.price.rides, [{ cents: 18500, fare: 15379, fee: 1845, tolls: 1276 }, { cents: 23400, fare: 20893, fee: 2507, tolls: 0 }]);
  assert.deepEqual(options.answer.classes.find((item) => item.class === "suv").rides_cents, [18500, 23400]);
  assert.equal(options.answer.price.untipped_cents, 41900);
  const { call, answer } = await ask(fields);
  assert.equal(answer.kind, "pay");
  const meta = metaOf(call);
  const tip = Number(meta.tip_cents);
  assert.equal(meta.return_ride, `20893 2507 0 ${Math.round((tip * 20893) / 36272)} 0 45 ft\n${SEC}\n${JFK}`);
  const description = call.form.get("line_items[0][price_data][product_data][description]");
  assert.ok(description.startsWith("Business SUV, ride out at the flat airport rate, return 25.0 miles and 45 min. Reference "), description);
  assert.ok(description.includes("Return Wed, Dec 30, 2026, 6:00 PM. Return from Secaucus to JFK. Ride out $185.00. Return ride $234.00.") || description.includes(". Return from Secaucus to JFK. Ride out $185.00. Return ride $234.00."), description);
  assert.ok(call.form.get("payment_intent_data[description]").includes(`Return pickup "${SEC}"`), call.form.get("payment_intent_data[description]"));
  assert.equal(call.form.get("custom_text[submit][message]"), C.CHECKOUT.submitAirportTolled);
});

const MAIL_SETTINGS = { owners: ["owner@example.com"], from: { name: "NYC LUX RIDE", address: "info@nycluxride.com" } };
const sessionOf = (meta, total) => ({ id: "cs_test_ridesSessionCompare00001", object: "checkout.session", status: "complete", payment_status: "paid", amount_total: total, currency: "usd", livemode: false, created: 1796000000, payment_intent: "pi_test_ridescompare0001", client_reference_id: meta.ref, customer_details: { email: meta.email, name: meta.name, phone: null }, metadata: meta });

await test("R14: bookingData, returnRide, returnEnds and pickupAt read old and new bookings: an old round trip with pickup_at, return_at and no return_ride gives the reversed ride out, a new one gives the same ends with no time keys, and an own route gives its route lines, zones, places, direction and airport", async () => {
  const old = { service: "airport", direction: "from-airport", airport: "jfk", from_text: JFK, to_text: MAN, zones: "from jfk, to manhattan", places: "from jfk", date: "2026-12-28", time: "10:00", pickup_at: "2026-12-28T15:00:00.000Z", return_date: "2026-12-30", return_time: "18:00", return_at: "2026-12-30T23:00:00.000Z" };
  assert.deepEqual(T.returnEnds(old), { own: false, from: { text: MAN, zone: "manhattan", place: "", zip: "" }, to: { text: JFK, zone: "jfk", place: "jfk", zip: "" }, direction: "to-airport", airport: "jfk" });
  const { pickup_at, return_at, ...fresh } = old;
  assert.deepEqual([T.pickupAt(fresh), T.returnAt(fresh), T.pickupAt(old), T.returnAt(old)], [pickup_at, return_at, pickup_at, return_at]);
  assert.deepEqual(T.returnEnds(fresh), T.returnEnds(old));
  assert.equal(T.returnRide(old), null);
  assert.equal(T.pickupAt({ date: "2026-13-01", time: "10:00" }), "");
  assert.equal(T.returnAt({ date: "2026-12-28", time: "10:00" }), "");
  const own = { ...fresh, zones: "from jfk, to manhattan, return_from outside, return_to jfk", places: "from jfk, return_from ChIJsecaucus, return_from zip 07094, return_to jfk", return_ride: `20893 2507 0 7254 0 45 ft\n${SEC}\n${JFK}` };
  assert.deepEqual(T.returnRide(own), { fare: 20893, fee: 2507, tolls: 0, tip: 7254, saving: 0, minutes: 45, states: ["f", "t"], from: SEC, to: JFK });
  assert.deepEqual(T.returnEnds(own), { own: true, from: { text: SEC, zone: "outside", place: "ChIJsecaucus", zip: "07094" }, to: { text: JFK, zone: "jfk", place: "jfk", zip: "" }, direction: "to-airport", airport: "jfk" });
  const data = T.bookingData(own);
  assert.deepEqual([data.return_from_zone, data.return_from_place, data.return_from_zip, data.return_to_zone, data.return_to_place, data.from_zone, data.from_place], ["outside", "ChIJsecaucus", "07094", "jfk", "jfk", "jfk", "jfk"]);
  for (const bad of ["20893 2507 0 7254 0 45 fq", "20893 2507 0 7254 0 ft", `20893 2507 0 7254 0 45 ft\n${SEC}`, `20893 2507 0 7254 0 45 ft\n\n${JFK}`]) assert.equal(T.returnRide({ return_ride: bad }), null, bad);
  assert.equal(T.returnEnds({ ...fresh, service: "hourly" }), null);
  assert.equal(T.returnEnds({ ...fresh, return_date: "" }), null);
});

await test("R15: the toll state per ride on own routes, with the notes and the Stripe submit text of each row: f and x, x and f, t and x and x and t with an airport ride, t and x and x and t with none, and both known keeping release 30's text", async () => {
  const rows = [
    [{ ...EX2, class: "electric" }, ["f", "x"], [C.NOTES.outFlat, C.POLICY.later.outFlat], "submitOutFlat"],
    [{ ...OUT, class: "electric", from_text: MAN, from_id: "", to_text: GRE, return_from_text: MAN, return_to_text: JFK, return_to_id: "jfk" }, ["x", "f"], [C.NOTES.returnFlat, C.POLICY.later.returnFlat], "submitReturnFlat"],
    [{ ...OUT, class: "electric", from_text: EWR_TEXT, from_id: "", to_text: RIV, return_from_text: GRE, return_to_text: MAN }, ["t", "x"], [C.NOTES.outFlat, C.POLICY.later.outFlat], "submitOutFlat"],
    [{ ...OUT, class: "electric", from_text: MAN, from_id: "", to_text: GRE, return_from_text: JFK, return_from_id: "jfk", return_to_text: "Newark Liberty (EWR)", return_to_id: "ewr" }, ["x", "t"], [C.NOTES.returnFlat, C.POLICY.later.returnFlat], "submitReturnFlat"],
    [{ ...OUT, class: "electric", from_text: MAN, from_id: "", to_text: PHL, return_from_text: GRE, return_to_text: MAN }, ["t", "x"], [C.NOTES.outTolled, C.POLICY.later.outTolled], "submitOutTolled"],
    [{ ...OUT, class: "sprinter", sprinter: "sprinter-executive", from_text: MAN, from_id: "", to_text: GRE, return_from_text: PHL, return_to_text: MAN }, ["x", "t"], [C.NOTES.returnTolled, C.POLICY.later.returnTolled], "submitReturnTolled"],
    [{ ...OUT, class: "electric", from_text: MAN, from_id: "", to_text: PHL, return_from_text: MAN, return_to_text: GRE }, ["t", "x"], [C.NOTES.outTolled, C.POLICY.later.outTolled], "submitOutTolled"],
    [{ ...OUT, class: "electric", from_text: EWR_TEXT, from_id: "", to_text: RIV, return_from_text: RIV, return_to_text: EWR_TEXT, return_from_id: "x" }, ["t", "t"], null, null],
  ];
  for (const [fields, states, notes, submit] of rows) {
    const { trip, price } = await priced(fields);
    const own = T.ownTolls(trip);
    const label = JSON.stringify(fields);
    if (!notes) {
      const old = await priced({ ...fields, trip_type: "one", return: "1", return_from_text: "", return_to_text: "" });
      assert.equal(trip.return_own, false, label);
      assert.deepEqual(price.notes, old.price.notes, label);
      continue;
    }
    assert.deepEqual(own.states, states, label);
    assert.deepEqual(price.notes, notes, label);
    assert.equal(T.ownSubmit(own), submit, label);
    assert.equal(price.estimate, null, label);
    const params = await tables(() => S.sessionParams(trip, price, "48213590", ON, new Date(NOW), LOCAL));
    assert.equal(params.get("custom_text[submit][message]"), [C.CHECKOUT[submit], T.sprinterNote(trip.class, trip.vehicle)].filter(Boolean).join(" "), label);
    assert.ok(params.get("metadata[return_ride]").split("\n")[0].endsWith(` ${states.join("")}`), label);
  }
  for (const text of [C.NOTES.outTolled, C.NOTES.returnTolled, C.POLICY.later.outTolled, C.POLICY.later.returnTolled, C.CHECKOUT.submitOutTolled, C.CHECKOUT.submitReturnTolled]) assert.doesNotMatch(text, /[—–;]/, text);
});

await test("R17: receipt on own route metadata gives the ride out at the flat airport rate in the summary for the Business SUV and Electric Class, and the receipt notes equal the notes at booking time with and without a return toll estimate", async () => {
  for (const fields of [{ ...EX2, ...LIVE }, { ...EX2, ...LIVE, class: "electric" }, { ...OUT, ...LIVE, class: "electric", from_text: MAN, from_id: "", to_text: PHL, return_from_text: GRE, return_to_text: MAN }, { ...OUT, ...LIVE, class: "electric", from_text: MAN, from_id: "", to_text: PHL, return_from_text: PHL, return_to_text: GRE }]) {
    const { trip, price } = await priced(fields);
    const params = await tables(() => S.sessionParams(trip, price, "48213590", ON, new Date(NOW), LOCAL));
    const meta = Object.fromEntries([...params].filter(([key]) => /^metadata\[/.test(key)).map(([key, value]) => [key.slice(9, -1), value]));
    const shown = await tables(() => T.receipt(meta, ON));
    assert.deepEqual(shown.notes, price.notes, JSON.stringify(fields));
    assert.equal(shown.lines.reduce((sum, item) => sum + item.cents, 0), price.total);
    if (fields.from_id === "jfk") assert.match(shown.summary, /ride out at the flat airport rate, return 25\.0 miles and 45 min\.$/, shown.summary);
  }
});

await test("Mail on an own route: the confirmation's Return row is the return pickup, a Return drop-off row follows, the return's meeting text, reminder and calendar event follow its own route and airport, the subject reads the return route, and the return event lasts the return's own minutes", async () => {
  const { trip, price } = await priced({ ...EX2, ...LIVE, return_flight: "DL 402", name: "Pat Rider", email: "pat.rider@example.com", phone: "2125550123" });
  const params = await tables(() => S.sessionParams(trip, price, "48213590", ON, new Date(NOW), LOCAL));
  const meta = Object.fromEntries([...params].filter(([key]) => /^metadata\[/.test(key)).map(([key, value]) => [key.slice(9, -1), value]));
  const session = sessionOf(meta, price.total);
  const [customer, owner] = MAIL.bookingLetters(session, MAIL_SETTINGS, 1796000000000);
  assert.ok(customer.text.includes(`Return: ${T.formatDate(LIVE.return_date)}, 6:00 PM, New York time, from ${SEC}\nReturn drop-off: ${JFK}\n`), customer.text);
  assert.ok(owner.subject.includes(`JFK to 350 5th Ave, return Secaucus to JFK, `), owner.subject);
  const reminder = MAIL.reminderLetter(session, ["b"]);
  assert.ok(reminder.text.includes(`Pickup: ${SEC}\nDrop-off: ${JFK}\n`), reminder.text);
  assert.ok(reminder.text.includes(C.MAIL.where.returnAddress.replace("{place}", SEC)), reminder.text);
  const events = MAIL.bookingEvents(session);
  assert.equal(events.length, 2);
  assert.equal(events[1].location, SEC);
  assert.match(events[1].summary, /: Secaucus to JFK$/);
  assert.equal((Date.parse(events[1].end.dateTime) - Date.parse(events[1].start.dateTime)) / 60000, 45);
  assert.equal((Date.parse(events[0].end.dateTime) - Date.parse(events[0].start.dateTime)) / 60000, 60);
  const text = MAIL.bookingText(session);
  assert.ok(text.includes("JFK to 350 5th Ave, return Secaucus to JFK"), text);
  const changed = MAIL.changeLetter(session, ["b"], "changed.x");
  assert.ok(changed.text.includes(`Pickup: ${SEC}\nDrop-off: ${JFK}\n`), changed.text);
});

await test("R18: every class and every Sprinter of an options answer carries what each ride costs with its own extras: the ride out is what One way asks for the same car, with its stops, its dogs and its child seats, the return keeps its own child seats alone, the two add up to the card's total, a code comes off the ride it covers, and One way, By the hour and an unpriced car carry none", async () => {
  const cards = (answer) => Object.fromEntries([...answer.classes, ...answer.vehicles].map((item) => [item.vehicle || item.class, item]));
  const seat = B.FACTORY.EXTRAS.seat;
  let compared = 0;
  for (const base of [OUT, EX2]) for (const extra of [{}, { passengers: "3", toddler_seats: "1", infant_seats: "1" }, { small_dogs: "1", large_dogs: "1" }, { stop1_text: BED }, { meet: "1" }]) {
    const fields = { ...base, ...LIVE, ...extra };
    const seats = "toddler_seats" in extra ? 2 * seat : 0;
    const [both, one, back] = [(await ask(fields, "options")).answer, (await ask({ ...fields, trip_type: "one" }, "options")).answer, (await ask({ ...OUT, date: LIVE.return_date, time: OUT.return_time, trip_type: "one", from_text: base === OUT ? MAN : SEC, from_id: "", to_text: JFK, to_id: "jfk" }, "options")).answer].map(cards);
    assert.equal(Object.keys(both).length, 13);
    for (const [key, item] of Object.entries(both)) {
      const label = `${key} ${JSON.stringify(extra)}`;
      assert.equal(one[key].rides_cents, undefined, label);
      if (item.total_cents === null) {
        assert.deepEqual([one[key].total_cents, item.rides_cents], [null, undefined], label);
        continue;
      }
      assert.deepEqual(item.rides_cents, [one[key].total_cents, back[key].total_cents + seats], label);
      assert.equal(item.rides_cents[0] + item.rides_cents[1], item.total_cents, label);
      compared += 1;
    }
  }
  assert.equal(compared, 124);
  const hourly = cards((await ask({ ...OUT, ...LIVE, trip_type: "hour", hours: "4" }, "options")).answer);
  assert.ok(Object.values(hourly).every((item) => !("rides_cents" in item)));
  const small = cards((await ask({ ...OUT, ...LIVE, passengers: "5" }, "options")).answer);
  assert.deepEqual([small.sedan.total_cents, "rides_cents" in small.sedan, small.suv.rides_cents], [null, false, [18500, 18500]]);
  const CITY = { ...OUT, return_from_text: BED, return_to_text: MAN };
  Object.assign(process.env, { DISCOUNT_CODES: "on", BOOK_MOCK: "true", CODES_MOCK: JSON.stringify([{ code: "AIR10", kind: "percent", percent: 10, trips: ["airport"] }]) });
  try {
    const coded = cards((await ask({ ...CITY, ...LIVE, code: "AIR10" }, "options")).answer);
    const plain = cards((await ask({ ...CITY, ...LIVE }, "options")).answer);
    for (const key of ["suv", "sprinter-limo"]) {
      assert.equal(coded[key].rides_cents[0], plain[key].rides_cents[0] - Math.round(plain[key].rides_cents[0] / 10), key);
      assert.equal(coded[key].rides_cents[1], plain[key].rides_cents[1], key);
      assert.equal(coded[key].rides_cents[0] + coded[key].rides_cents[1], coded[key].total_cents, key);
    }
  } finally {
    for (const name of ["DISCOUNT_CODES", "BOOK_MOCK", "CODES_MOCK"]) delete process.env[name];
  }
});

console.error = quiet;
if (failures) {
  console.error(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log("\nAll return rides tests passed");
process.exit(0);
