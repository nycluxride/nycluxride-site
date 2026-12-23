import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { JSDOM } from "jsdom";
import { readInput, readSettings, resolveTrip, checkTrip, priceTrip, receipt, shownLines, serviceLabel, composeMessage, classTotal, ownerSubject, bookingData, nycToUtc, rateKey } from "../api/_trip.mjs";
import { sessionParams, metadataFor } from "../api/_stripe.mjs";
import { bookingLetters, bookingText, bookingEvents, reminderLetter } from "../api/_mail.mjs";
import { POST as bookPost, GET as bookGet } from "../api/book.mjs";
import { routeKey, signRoute } from "../api/_ticket.mjs";
import { ERRORS, REASONS, LABELS, MAIL, POLICY, HEADINGS, SPRINTER_AHEAD, SPRINTER_NOTES, waitPrice } from "../api/_copy.mjs";
const SPRINTER_SWAP = "If no Sprinter is free, we send two SUVs.";
const SPRINTER_BUSY = "Due to high demand, if no Sprinter is free, we send two SUVs.";
import { VEHICLES, RETIRED_VEHICLES, CLASSES, CLASS_DEFAULT_VEHICLE, AIRPORT_TOTALS, AIRPORT_FARES, DISTANCE_RATES, LONG_RATES, HOURS, PASSENGERS, FEE_PERCENT, HOURLY_CREDIT_CENTS, TRUE_NORTH_HOURLY, percentCents, SPRINTER_NOTICE_HOURS, MIN_NOTICE_MINUTES, NOTICE_MINUTES } from "../api/_rates.mjs";

const NOW = new Date("2026-10-01T16:00:00.000Z");
const ON = readSettings({ PAYMENTS_ENABLED: "true" });
const SITE = "https://www.nycluxride.com";
const REF = "48213590";
const MANHATTAN = "350 5th Ave, New York, NY 10118";
const BROOKLYN = "277 Bedford Ave, Brooklyn, NY 11211";
const ME = { name: "Ana Lopez", email: "ana.lopez@example.com", phone: "+1 212 555 0100", rider: "me", reach: "phone" };
const HOURLY = { trip_type: "hour", from_text: MANHATTAN, date: "2026-10-14", time: "18:00", passengers: "8", hours: "4", class: "sprinter", tip: "0", action: "pay", ...ME };
const AIRPORT = { trip_type: "one", from_text: MANHATTAN, to_text: "John F. Kennedy (JFK)", to_id: "jfk", date: "2026-10-14", time: "07:30", passengers: "8", class: "sprinter", tip: "0", action: "pay", ...ME };
const AIRPORTS = [["jfk", "John F. Kennedy (JFK)", "JFK"], ["lga", "LaGuardia (LGA)", "LaGuardia (LGA)"], ["ewr", "Newark Liberty (EWR)", "Newark Liberty (EWR)"], ["teb", "Teterboro (TEB)", "Teterboro (TEB)"]];
const PLACES_SHOWN = { jfk: "JFK", lga: "LaGuardia (LGA)", ewr: "Newark Liberty (EWR)", teb: "Teterboro (TEB)" };
const UNRATED = ["sprinter-luxury-jet", "sprinter-limo-10", "sprinter-presidential", "sprinter-limo", "sprinter-white-limo"];
const BACK = { return: "1", return_date: "2026-10-18", return_time: "18:00" };
const SPRINTERS = Object.keys(VEHICLES).filter((key) => VEHICLES[key].cls === "sprinter");
const ENV_KEYS = ["GOOGLE_MOCK", "GOOGLE_MAPS_SERVER_KEY", "PLACE_TICKET_SECRET", "PAYMENTS_ENABLED", "BOOK_MOCK", "STRIPE_SECRET_KEY", "VERCEL_ENV"];
const realFetch = globalThis.fetch;
const logged = [];
console.error = (...args) => logged.push(args.map(String).join(" "));

let failures = 0;
async function test(name, fn) {
  for (const key of ENV_KEYS) delete process.env[key];
  globalThis.fetch = realFetch;
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    process.stderr.write(`  FAIL ${name}\n       ${String(err.stack || err.message).split("\n").slice(0, 14).join("\n       ")}\n`);
  } finally {
    for (const key of ENV_KEYS) delete process.env[key];
    globalThis.fetch = realFetch;
  }
}

const pairs = (lines) => lines.map(({ label, cents }) => [label, cents]);
async function run(fields, now = NOW) {
  const trip = await resolveTrip(readInput(fields), { now });
  const check = checkTrip(trip, now, ON);
  return { trip, check, price: check.kind === "price" && !check.reason ? priceTrip(trip, ON) : null };
}
async function priced(fields) {
  const out = await run(fields);
  assert.deepEqual(out.check, { kind: "price", reason: "", hold: "" }, JSON.stringify(fields));
  return out;
}
const invalid = async (fields, code) => assert.deepEqual((await run(fields)).check, { kind: "invalid", code }, JSON.stringify(fields));
function built(trip, price) {
  const params = sessionParams(trip, price, REF, ON, NOW, SITE);
  const metadata = Object.fromEntries([...params].filter(([key]) => key.startsWith("metadata[")).map(([key, value]) => [key.slice(9, -1), value]));
  const items = [];
  for (let i = 0; params.has(`line_items[${i}][quantity]`); i++) items.push([params.get(`line_items[${i}][price_data][product_data][name]`), Number(params.get(`line_items[${i}][price_data][unit_amount]`)), params.get(`line_items[${i}][price_data][product_data][description]`)]);
  return { params, metadata, items, description: params.get("payment_intent_data[description]"), intentMetadata: Object.fromEntries([...params].filter(([key]) => key.startsWith("payment_intent_data[metadata][")).map(([key, value]) => [key.slice(30, -1), value])) };
}
const session = (metadata) => ({ id: "cs_test_sprinter000000000000000001", livemode: false, status: "complete", payment_status: "paid", amount_total: Number(metadata.total_cents), currency: "usd", client_reference_id: metadata.ref, customer_details: { email: ME.email, name: ME.name, phone: "+12125550100" }, metadata });
const expected = (key, hours, tip = 0) => {
  const rate = VEHICLES[key].hourly;
  const allIn = VEHICLES[key].cls !== "sprinter" && VEHICLES[key].cls !== "electric" && !(key in TRUE_NORTH_HOURLY);
  const whole = (rate + percentCents(rate, FEE_PERCENT)) * hours - HOURLY_CREDIT_CENTS;
  let fare = allIn ? Math.floor(whole / 1.12) + 2 : rate * hours;
  while (allIn && fare + percentCents(fare, FEE_PERCENT) > whole) fare--;
  const fee = allIn ? whole - fare : percentCents(fare, FEE_PERCENT);
  const gratuity = tip ? percentCents(fare, String(tip)) : 0;
  return { fare, fee, tip: gratuity, total: fare + fee + gratuity };
};
const nyDate = (days) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + days * 864e5));
const post = (fields, { form = false } = {}) =>
  bookPost(
    new Request(`${SITE}/api/book`, {
      method: "POST",
      headers: form ? { "content-type": "application/x-www-form-urlencoded", origin: SITE, "sec-fetch-site": "same-origin" } : { "content-type": "application/json", accept: "application/json", origin: SITE, "sec-fetch-site": "same-origin" },
      body: form ? new URLSearchParams(fields).toString() : JSON.stringify(fields),
    }),
  );
const mockEnv = () => Object.assign(process.env, { BOOK_MOCK: "true", PAYMENTS_ENABLED: "true" });
const soon = { date: nyDate(5), time: "18:00" };
const letters = (s) => bookingLetters(s, { owners: ["info@nycluxride.com"], from: { name: "NYC LUX RIDE", address: "info@nycluxride.com" } }, NOW.getTime());
const OLD = {"executiveEvent": {"metadata": {"ref": "48213590", "service": "hourly", "class": "sprinter", "vehicle": "sprinter-executive", "event": "1", "hours": "5", "from_text": "350 5th Ave, New York, NY 10118", "zones": "from manhattan", "date": "2026-10-14", "time": "18:00", "pickup_at": "2026-10-14T22:00:00.000Z", "passengers": "10", "meet": "0", "tip_percent": "20", "legs": "0", "fare_cents": "117500", "tax_cents": "10428", "bcf_cents": "2644", "tolls_cents": "0", "meet_cents": "0", "tip_cents": "23500", "total_cents": "154072", "rider": "me", "name": "Ana Lopez", "email": "ana.lopez@example.com", "phone": "+1 212 555 0100", "reach": "phone"}, "summary": "Wed, Oct 14, 2026, 6:00 PM. By the hour, Executive Luxury Sprinter for a wedding, prom or event, 5 hours.", "lines": [["Fare, 5 hours", 117500], ["NYC sales tax", 10428], ["Black Car Fund", 2644], ["Tip for your driver (20%)", 23500]], "subject": "[TEST] New booking 48213590: Wed Oct 14, 6:00 PM, Executive Luxury Sprinter for a wedding, prom or event, 5 hours from 350 5th Ave", "rows": ["Vehicle: Executive Luxury Sprinter", "Occasion: Wedding, prom or event"], "text": ["Executive Luxury Sprinter for a wedding, prom or event"], "events": [["[TEST] 48213590 Executive Luxury Sprinter for a wedding, prom or event: 5 hours from 350 5th Ave", ["Vehicle: Executive Luxury Sprinter", "Occasion: Wedding, prom or event"]]], "reminder": ["Vehicle: Executive Luxury Sprinter"]}, "limoEvent": {"metadata": {"ref": "48213590", "service": "hourly", "class": "sprinter", "vehicle": "sprinter-limo", "event": "1", "hours": "4", "from_text": "350 5th Ave, New York, NY 10118", "zones": "from manhattan", "date": "2026-10-14", "time": "18:00", "pickup_at": "2026-10-14T22:00:00.000Z", "passengers": "10", "meet": "0", "tip_percent": "0", "legs": "0", "fare_cents": "104000", "tax_cents": "9230", "bcf_cents": "2340", "tolls_cents": "0", "meet_cents": "0", "tip_cents": "0", "total_cents": "115570", "rider": "me", "name": "Ana Lopez", "email": "ana.lopez@example.com", "phone": "+1 212 555 0100", "reach": "phone"}, "summary": "Wed, Oct 14, 2026, 6:00 PM. By the hour, Limo Sprinter, 14 passengers for a wedding, prom or event, 4 hours.", "lines": [["Fare, 4 hours", 104000], ["NYC sales tax", 9230], ["Black Car Fund", 2340]], "subject": "[TEST] New booking 48213590: Wed Oct 14, 6:00 PM, Limo Sprinter, 14 passengers for a wedding, prom or event, 4 hours from 350 5th Ave", "rows": ["Vehicle: Limo Sprinter, 14 passengers", "Occasion: Wedding, prom or event"], "text": ["Limo Sprinter, 14 passengers for a wedding, prom or event"], "events": [["[TEST] 48213590 Limo Sprinter, 14 passengers for a wedding, prom or event: 4 hours from 350 5th Ave", ["Vehicle: Limo Sprinter, 14 passengers", "Occasion: Wedding, prom or event"]]], "reminder": ["Vehicle: Limo Sprinter, 14 passengers"]}, "shuttle": {"metadata": {"ref": "48213590", "service": "hourly", "class": "sprinter", "vehicle": "sprinter-shuttle", "hours": "4", "from_text": "350 5th Ave, New York, NY 10118", "zones": "from manhattan", "date": "2026-10-14", "time": "18:00", "pickup_at": "2026-10-14T22:00:00.000Z", "passengers": "10", "meet": "0", "tip_percent": "0", "legs": "0", "fare_cents": "54000", "tax_cents": "4793", "bcf_cents": "1215", "tolls_cents": "0", "meet_cents": "0", "tip_cents": "0", "total_cents": "60008", "rider": "me", "name": "Ana Lopez", "email": "ana.lopez@example.com", "phone": "+1 212 555 0100", "reach": "phone"}, "summary": "Wed, Oct 14, 2026, 6:00 PM. By the hour, Shuttle Sprinter, 4 hours.", "lines": [["Fare, 4 hours", 54000], ["NYC sales tax", 4793], ["Black Car Fund", 1215]], "subject": "[TEST] New booking 48213590: Wed Oct 14, 6:00 PM, Shuttle Sprinter, 4 hours from 350 5th Ave", "rows": ["Vehicle: Shuttle Sprinter"], "text": ["Shuttle Sprinter"], "events": [["[TEST] 48213590 Shuttle Sprinter: 4 hours from 350 5th Ave", ["Vehicle: Shuttle Sprinter"]]], "reminder": ["Vehicle: Shuttle Sprinter"]}, "jetRound": {"metadata": {"ref": "48213590", "service": "airport", "direction": "to-airport", "airport": "jfk", "class": "sprinter", "vehicle": "sprinter-jet", "from_text": "350 5th Ave, New York, NY 10118", "to_text": "John F. Kennedy (JFK)", "zones": "from manhattan, to jfk", "places": "to jfk", "date": "2026-10-14", "time": "07:30", "pickup_at": "2026-10-14T11:30:00.000Z", "return_date": "2026-10-18", "return_time": "18:00", "return_at": "2026-10-18T22:00:00.000Z", "passengers": "12", "meet": "0", "tip_percent": "0", "legs": "2", "fare_cents": "87694", "tax_cents": "7782", "bcf_cents": "1974", "tolls_cents": "2550", "meet_cents": "0", "tip_cents": "0", "total_cents": "100000", "rider": "me", "name": "Ana Lopez", "email": "ana.lopez@example.com", "phone": "+1 212 555 0100", "reach": "phone"}, "summary": "Wed, Oct 14, 2026, 7:30 AM. Return Sun, Oct 18, 2026, 6:00 PM. Jet Sprinter, 2 airport transfers.", "lines": [["Fare", 87694], ["NYC sales tax", 7782], ["Black Car Fund", 1974], ["Tolls and airport fees", 2550]], "subject": "[TEST] New booking 48213590: Wed Oct 14, 7:30 AM, Jet Sprinter, 350 5th Ave to JFK, return Sun Oct 18, 6:00 PM", "rows": ["Vehicle: Jet Sprinter"], "text": ["Jet Sprinter"], "events": [["[TEST] 48213590 Jet Sprinter: 350 5th Ave to JFK", ["Vehicle: Jet Sprinter"]], ["[TEST] Return: 48213590 Jet Sprinter: JFK to 350 5th Ave", ["Vehicle: Jet Sprinter"]]], "reminder": ["Vehicle: Jet Sprinter"]}};


await test("the owner's Sprinter fleet: Executive $175, Luxury Jet $215, Presidential $245, Limo $265 and White Luxury Limo $275 an hour, for 14, 8, 12, 14 and 10 passengers, each with a 4-hour minimum, no event rate and no hourly-only Sprinter", () => {
  assert.deepEqual(SPRINTERS, ["sprinter-luxury-jet", "sprinter-limo-10", "sprinter-presidential", "sprinter-executive", "sprinter-limo", "sprinter-white-limo"]);
  assert.deepEqual(SPRINTERS.map((key) => [VEHICLES[key].name, VEHICLES[key].hourly, VEHICLES[key].seats, VEHICLES[key].minHours]), [
    ["Jet Sprinter", 21500, 8, 4],
    ["Limo Sprinter, 10 passengers", 21500, 10, 4],
    ["Presidential Sprinter", 24500, 14, 4],
    ["Executive Luxury Sprinter", 17500, 14, 4],
    ["Limo Sprinter, 14 passengers", 26500, 14, 4],
    ["White Limo Sprinter", 27500, 10, 4],
  ]);
  assert.ok(Object.values(VEHICLES).every((v) => v.event === undefined && v.hourlyOnly === undefined));
  assert.deepEqual([CLASSES.sprinter.name, CLASSES.sprinter.seats, CLASSES.sprinter.bags, CLASS_DEFAULT_VEHICLE.sprinter, PASSENGERS.max, HOURS.min, HOURS.max], ["Luxury Sprinter", 14, "10 large plus 2 small bags", "sprinter-executive", 14, 3, 12]);
  assert.equal("sprinter" in VEHICLES, false);
  assert.ok(Object.values(VEHICLES).filter((v) => v.cls !== "sprinter").every((v) => v.minHours === undefined));
  assert.deepEqual(RETIRED_VEHICLES, { "sprinter-shuttle": { cls: "sprinter", name: "Shuttle Sprinter" }, "sprinter-jet": { cls: "sprinter", name: "Jet Sprinter" } });
  assert.ok(Object.keys(RETIRED_VEHICLES).every((key) => !(key in VEHICLES) && !(key in AIRPORT_TOTALS) && !(key in DISTANCE_RATES)));
});

await test("4 hours of each Sprinter: the fare, the 12% service fee and the total, written out", async () => {
  const WANT = {
    "sprinter-executive": [70000, 8400, 78400],
    "sprinter-luxury-jet": [86000, 10320, 96320],
    "sprinter-limo-10": [86000, 10320, 96320],
    "sprinter-presidential": [98000, 11760, 109760],
    "sprinter-limo": [106000, 12720, 118720],
    "sprinter-white-limo": [110000, 13200, 123200],
  };
  for (const key of SPRINTERS) {
    const { price } = await priced({ ...HOURLY, sprinter: key });
    assert.deepEqual([price.fare, price.fee, price.total], WANT[key], key);
    assert.deepEqual(pairs(price.lines), [["Fare, 4 hours", WANT[key][0]], ["Service fee", WANT[key][1]]], key);
    assert.deepEqual(pairs(shownLines(price.lines)), [["Fare, 4 hours", WANT[key][0]], ["Service fee", WANT[key][1]]], key);
    assert.deepEqual([price.service, price.notes, price.tolls], ["hourly", [POLICY.later.hourly], 0], key);
  }
});

await test("every Sprinter for 4, 5 and 12 hours, with no gratuity, 20% and a typed $40: fare, service fee and gratuity from api/_rates.mjs", async () => {
  for (const key of SPRINTERS) {
    for (const hours of [4, 5, 12]) {
      for (const [tip, extra] of [["", {}], ["20", {}], ["custom", { tip_amount: "40" }]]) {
        const { price } = await priced({ ...HOURLY, sprinter: key, hours: String(hours), tip, ...extra });
        const want = expected(key, hours, tip === "20" ? 20 : 0);
        const gratuity = tip === "custom" ? 4000 : want.tip;
        assert.deepEqual([price.fare, price.fee, price.tip, price.total], [want.fare, want.fee, gratuity, want.fare + want.fee + gratuity], `${key} ${hours} ${tip}`);
        assert.equal(price.lines[0].label, `Fare, ${hours} hours`);
        if (tip) assert.deepEqual(pairs(price.lines).at(-1), [tip === "custom" ? LABELS.gratuityAmount : "Tip for your driver (20%)", gratuity], key);
      }
    }
  }
  assert.equal((await priced({ ...HOURLY, sprinter: "sprinter-white-limo", hours: "12", tip: "20" })).price.total, 330000 + 39600 + 66000);
});

await test("the 4-hour minimum is the server's: 3 hours of any Sprinter is refused with its own message, 2 hours too, and 13 hours goes to dispatch like every class", async () => {
  for (const key of SPRINTERS) {
    for (const hours of ["3", "2", "0", "1"]) await invalid({ ...HOURLY, sprinter: key, hours }, "sprinter-hours");
    assert.equal((await priced({ ...HOURLY, sprinter: key, hours: "4" })).price.fare, VEHICLES[key].hourly * 4);
    assert.deepEqual((await run({ ...HOURLY, sprinter: key, hours: "13" })).check, { kind: "quote", reason: "hours-range", field: "" });
  }
  assert.deepEqual(ERRORS["sprinter-hours"], { field: "hours", text: "A Sprinter is booked for 4 hours or more." });
  for (const cls of ["suv", "premium", "first", "sedan"]) assert.equal((await priced({ ...HOURLY, class: cls, passengers: "1", hours: "3" })).price.lines[0].label, "Fare, 3 hours", cls);
  for (const extra of [{ minHours: "3" }, { min_hours: "3" }, { hours_min: "3" }, { minimum: "3" }, { vehicle: "sprinter-executive", hours: "3" }, { sprinter: "sprinter-shuttle", hours: "3" }]) await invalid({ ...HOURLY, hours: "3", ...extra }, "sprinter-hours");
});

await test("the class cards of a 3-hour booking show the Sprinter as 4 hours minimum, with no price, and a 4-hour booking prices every class with the Sprinter chosen", async () => {
  const three = (await priced({ ...HOURLY, class: "suv", passengers: "2", hours: "3" })).trip;
  assert.equal(classTotal(three, "sprinter"), null);
  for (const key of SPRINTERS) {
    const four = (await priced({ ...HOURLY, class: "suv", passengers: "2", hours: "4", sprinter: key })).trip;
    assert.equal(classTotal(four, "sprinter"), expected(key, 4).total, key);
    assert.equal(classTotal(four, "suv"), expected("suv-suburban", 4).total, key);
  }
});

await test("every Sprinter is booked for airport transfers at its own total: to and from JFK, LaGuardia, Newark and Teterboro, and round trip, by its key in the sprinter or the vehicle field", async () => {
  for (const key of SPRINTERS) {
    for (const [airport, id, text] of AIRPORTS) {
      if (!(airport in AIRPORT_TOTALS[key])) continue;
      for (const fields of [{ ...AIRPORT, to_text: text, to_id: id }, { ...AIRPORT, from_text: text, from_id: id, to_text: MANHATTAN, to_id: "" }]) {
        for (const pick of [{ sprinter: key }, { vehicle: key }]) {
          const { trip, price } = await priced({ ...fields, ...pick });
          assert.deepEqual([trip.vehicle, price.total, price.service], [key, AIRPORT_TOTALS[key][airport], "airport"], `${key} ${airport} ${JSON.stringify(pick)}`);
          assert.equal(price.fare, AIRPORT_FARES[key][airport], `${key} ${airport}`);
        }
      }
      const { trip } = await priced({ ...AIRPORT, to_text: text, to_id: id, sprinter: key });
      assert.equal(serviceLabel(trip), `To ${PLACES_SHOWN[airport]}, ${VEHICLES[key].name}`);
    }
    assert.equal((await priced({ ...AIRPORT, ...BACK, sprinter: key })).price.total, 2 * AIRPORT_TOTALS[key].jfk, key);
  }
  assert.deepEqual(SPRINTERS.map((key) => [AIRPORT_TOTALS[key].jfk, AIRPORT_TOTALS[key].ewr, AIRPORT_TOTALS[key].teb, AIRPORT_TOTALS[key].lga]), [
    [57500, 60500, 59500, 55000],
    [57500, 60500, 59500, 55000],
    [65000, 68500, 67500, 62500],
    [45000, 48500, 47500, 45000],
    [70000, 73500, 72500, 67500],
    [75000, 78500, 77500, 70714],
  ]);
  assert.equal((await priced({ ...AIRPORT, class: "suv", passengers: "2", sprinter: "sprinter-white-limo" })).price.total, AIRPORT_TOTALS.suv.jfk);
});

await test("the White Limo Sprinter to or from LaGuardia is $707.14, the Executive Luxury Sprinter's $450 there scaled by their hourly rates, split into its fare, the 12% service fee and the same $12.76 of tolls and airport fees, one way, from the airport and round trip, and the other Sprinters keep their LaGuardia totals", async () => {
  const LGA = { ...AIRPORT, to_text: "LaGuardia (LGA)", to_id: "lga" };
  assert.equal(AIRPORT_TOTALS["sprinter-white-limo"].lga, Math.round((AIRPORT_TOTALS["sprinter-executive"].lga * VEHICLES["sprinter-white-limo"].hourly) / VEHICLES["sprinter-executive"].hourly));
  for (const [fields, legs] of [[LGA, 1], [{ ...AIRPORT, from_text: "LaGuardia (LGA)", from_id: "lga", to_text: MANHATTAN, to_id: "" }, 1], [{ ...LGA, ...BACK }, 2], [{ ...AIRPORT, from_text: "LaGuardia (LGA)", from_id: "lga", to_text: MANHATTAN, to_id: "", ...BACK }, 2]]) {
    const { trip, price } = await priced({ ...fields, sprinter: "sprinter-white-limo" });
    assert.deepEqual(pairs(price.lines), [["Fare", 61998 * legs], ["Service fee", 7440 * legs], ["Tolls and airport fees", 1276 * legs]], JSON.stringify(fields));
    assert.deepEqual([price.total, classTotal(trip, "sprinter"), price.service], [70714 * legs, 70714 * legs, "airport"]);
    for (const key of SPRINTERS.filter((k) => k !== "sprinter-white-limo")) assert.equal((await priced({ ...fields, sprinter: key })).price.total, AIRPORT_TOTALS[key].lga * legs, key);
  }
  const suv = await run({ ...LGA, class: "suv", passengers: "2", sprinter: "sprinter-white-limo" });
  assert.deepEqual([suv.check.reason, classTotal(suv.trip, "sprinter")], ["", 70714]);
  assert.equal(classTotal((await run({ ...LGA, class: "suv", passengers: "2", sprinter: "sprinter-limo" })).trip, "sprinter"), AIRPORT_TOTALS["sprinter-limo"].lga);
  assert.equal("sprinter-price" in REASONS, false);
});

await test("trips priced by distance and time: the Executive Luxury Sprinter keeps today's Sprinter distance rates and prices, and the Luxury Jet, Presidential, Limo and White Limo Sprinters pay the Executive Luxury Sprinter's short and long cards and minimum scaled by their hourly rates, one way, with stops, to an airport outside the city and on a round trip with a ride priced by distance", async () => {
  process.env.GOOGLE_MOCK = "true";
  assert.deepEqual(DISTANCE_RATES["sprinter-executive"], { base: 8000, mile: 900, minute: 145, minimum: 35000 });
  assert.equal(rateKey("sprinter", "sprinter-executive"), "sprinter-executive");
  for (const key of UNRATED) {
    const scale = (card) => Object.fromEntries(Object.entries(card).map(([part, cents]) => [part, Math.round((cents * VEHICLES[key].hourly) / VEHICLES["sprinter-executive"].hourly)]));
    assert.deepEqual([DISTANCE_RATES[key], LONG_RATES[key]], [scale(DISTANCE_RATES["sprinter-executive"]), scale(LONG_RATES["sprinter-executive"])], key);
  }
  const TRIPS = [
    ["one way by distance", { ...AIRPORT, to_text: BROOKLYN, to_id: "" }, [48160, 48160, 54880, 39200, 59360, 61600]],
    ["one way by distance, round trip", { ...AIRPORT, to_text: BROOKLYN, to_id: "", ...BACK }, [96320, 96320, 109760, 78400, 118720, 123200]],
    ["a stop", { ...AIRPORT, from_text: "LaGuardia (LGA)", from_id: "lga", stop1_text: "26 Ann St, New York, NY 10038", to_text: "55 Church St, New York, NY 10007", to_id: "" }, [57000, 57000, 64500, 47000, 69500, 72714]],
    ["New Jersey to JFK", { ...AIRPORT, from_text: "Secaucus, NJ 07094", to_text: "John F. Kennedy (JFK)", to_id: "jfk" }, [56224, 56224, 63724, 43724, 68724, 73724]],
    ["JFK to Connecticut", { ...AIRPORT, from_text: "John F. Kennedy (JFK), Terminal 4", from_id: "jfk-t4", to_text: "1 Greenwich Ave, Greenwich, CT 06830", to_id: "" }, null],
  ];
  for (const [name, fields, totals] of TRIPS) {
    const executive = await run({ ...fields, sprinter: "sprinter-executive" });
    for (const [i, key] of SPRINTERS.entries()) {
      const { trip, check, price } = await run({ ...fields, sprinter: key });
      assert.deepEqual(check, { kind: "price", reason: "", hold: "" }, `${name} ${key}`);
      if (totals) assert.deepEqual([price.total, classTotal(trip, "sprinter")], [totals[i], totals[i]], `${name} ${key}`);
      assert.ok(price.total >= executive.price.total, `${name} ${key}: never below the Executive Luxury Sprinter`);
      assert.equal(classTotal(trip, "suv"), classTotal(executive.trip, "suv"), `${name} ${key}: the other classes keep their prices`);
    }
  }
  const ride = await priced({ ...AIRPORT, to_text: BROOKLYN, to_id: "", sprinter: "sprinter-executive" });
  assert.deepEqual(pairs(ride.price.lines), [["Fare", 35000], ["Service fee", 4200]]);
  assert.equal(ride.price.fare, DISTANCE_RATES["sprinter-executive"].minimum, "a short ride in the Executive Luxury Sprinter costs the $350 minimum fare before the service fee");
  assert.deepEqual([ride.price.service, serviceLabel(ride.trip)], ["distance", "Executive Luxury Sprinter, 4.6 miles and 27 min"]);
  assert.equal((await priced({ ...AIRPORT, to_text: BROOKLYN, to_id: "" })).price.total, 39200, "the class default is the Executive Luxury Sprinter");
  assert.deepEqual(pairs((await priced({ ...AIRPORT, to_text: BROOKLYN, to_id: "", sprinter: "sprinter-luxury-jet" })).price.lines), [["Fare", DISTANCE_RATES["sprinter-luxury-jet"].minimum], ["Service fee", 5160]], "a short ride in the Jet Sprinter costs its scaled $430 minimum fare before the service fee");
});

await test("the wedding, prom or event question is gone: any answer, or none, never refuses or changes the price of any Sprinter, car class or transfer, and the server never reads it", async () => {
  for (const value of [undefined, "", "0", "1", "yes"]) {
    const answer = value === undefined ? {} : { event: value };
    for (const key of SPRINTERS) {
      assert.equal((await priced({ ...HOURLY, sprinter: key, ...answer })).price.fare, VEHICLES[key].hourly * 4, `${key} ${value}`);
      assert.equal((await priced({ ...AIRPORT, sprinter: key, ...answer })).price.total, AIRPORT_TOTALS[key].jfk, `${key} ${value}`);
    }
    for (const cls of ["suv", "premium", "first", "sedan"]) assert.equal((await run({ ...HOURLY, class: cls, passengers: "1", ...answer })).check.kind, "price", `${cls} ${value}`);
  }
  assert.equal("event" in readInput({ ...HOURLY, event: "1" }), false);
  assert.equal(ERRORS.event, undefined);
  assert.equal(ERRORS.sprinter, undefined);
});

await test("the booking handler books every Sprinter by the hour with no event answer, as JSON and without JavaScript, and an event answer changes nothing", async () => {
  mockEnv();
  for (const key of SPRINTERS) {
    const pay = await (await post({ ...HOURLY, ...soon, sprinter: key, nonce: `nonce-sprinter-pay-${key.slice(9, 20)}` })).json();
    assert.equal(pay.kind, "pay", key);
    const id = new URL(pay.url, SITE).searchParams.get("session_id");
    const page = await (await bookGet(new Request(`${SITE}/api/book?session_id=${id}`))).json();
    assert.equal(page.total_cents, expected(key, 4).total, key);
    const form = await post({ ...HOURLY, ...soon, sprinter: key }, { form: true });
    assert.equal(form.status, 303, key);
    assert.match(form.headers.get("location"), /^\/booking-confirmed\?session_id=cs_mock_/, key);
  }
  const yes = await (await post({ ...HOURLY, ...soon, sprinter: "sprinter-limo", event: "1", action: "options", nonce: "nonce-sprinter-event-yes1" })).json();
  assert.deepEqual([yes.kind, yes.price.total_cents, "event" in yes.selected], ["options", expected("sprinter-limo", 4).total, false]);
});

await test("passengers follow the vehicle: up to 14 in the Presidential, the Executive Luxury and the 14 passenger Limo, 10 in the 10 passenger Limo and the White Limo, 8 in the Jet, by the hour and on transfers, and 15 is refused for every class", async () => {
  for (const [key, seats] of [["sprinter-luxury-jet", 8], ["sprinter-limo-10", 10], ["sprinter-presidential", 14], ["sprinter-executive", 14], ["sprinter-limo", 14], ["sprinter-white-limo", 10]]) {
    for (const fields of [HOURLY, AIRPORT]) {
      assert.equal((await run({ ...fields, sprinter: key, passengers: String(seats) })).check.reason, "", `${key} ${seats}`);
      if (seats < 14) assert.deepEqual((await run({ ...fields, sprinter: key, passengers: String(seats + 1) })).check, { kind: "price", reason: "seats", hold: "" }, `${key} ${seats + 1}`);
    }
  }
  await invalid({ ...AIRPORT, passengers: "15" }, "passengers");
  await invalid({ ...HOURLY, passengers: "15" }, "passengers");
  assert.deepEqual((await run({ ...AIRPORT, class: "suv", passengers: "13" })).check, { kind: "price", reason: "seats", hold: "" });
  const nine = (await run({ ...AIRPORT, class: "suv", passengers: "9", sprinter: "sprinter-luxury-jet" })).trip;
  assert.equal(classTotal(nine, "sprinter"), null);
});

await test("tampering: an unknown or retired vehicle key, an SUV key sent for a Sprinter, a price, rate, seat count or total from the browser and a changed signed route are ignored or refused, never priced lower", async () => {
  process.env.GOOGLE_MOCK = "true";
  for (const sprinter of ["", "sprinter", "sprinter-bus", "sprinter-shuttle", "sprinter-jet", "suv-denali", "premium", "constructor", "__proto__", "sprinter-executive ", "SPRINTER-LIMO", "toString"]) {
    const { trip, price } = await priced({ ...HOURLY, sprinter, vehicle: "" });
    assert.deepEqual([trip.vehicle, price.fare], ["sprinter-executive", 70000], sprinter);
    const one = await priced({ ...AIRPORT, sprinter, vehicle: "" });
    assert.deepEqual([one.trip.vehicle, one.price.total], ["sprinter-executive", 45000], sprinter);
  }
  const loud = { fare: "100", fare_cents: "100", total_cents: "100", hourly: "1", rate: "1", event_rate: "1", event: "1", price: "1", tax_cents: "0", minHours: "1", seats: "20", airport_total: "100" };
  const { trip, price } = await priced({ ...HOURLY, sprinter: "sprinter-white-limo", ...loud });
  assert.equal(price.total, expected("sprinter-white-limo", 4).total);
  assert.equal(built(trip, price).metadata.total_cents, String(expected("sprinter-white-limo", 4).total));
  assert.deepEqual((await run({ ...HOURLY, sprinter: "sprinter-luxury-jet", passengers: "9", ...loud })).check.reason, "seats");
  const suv = await priced({ ...HOURLY, class: "suv", passengers: "2", vehicle: "sprinter-limo", sprinter: "sprinter-limo" });
  assert.deepEqual([suv.trip.vehicle, suv.price.fare, suv.price.total], ["suv-suburban", expected("suv-suburban", 4).fare, 42560]);
  const at = nycToUtc(AIRPORT.date, AIRPORT.time).toISOString();
  const route = signRoute([[routeKey({ address: "350 5th Ave, New York, NY 10118" }, { address: BROOKLYN }, at), 46, 27]], NOW);
  const executive = await priced({ ...AIRPORT, to_text: BROOKLYN, to_id: "", route });
  assert.deepEqual(await Promise.all(UNRATED.map(async (key) => (await priced({ ...AIRPORT, to_text: BROOKLYN, to_id: "", route, sprinter: key })).price.total)), [48160, 48160, 54880, 59360, 61600]);
  await invalid({ ...HOURLY, route, hours: "3" }, "sprinter-hours");
  assert.equal((await priced({ ...AIRPORT, to_text: BROOKLYN, to_id: "", route: route.slice(0, -2) + (route.endsWith("A") ? "BB" : "AA"), sprinter: "sprinter-executive" })).price.total, executive.price.total);
  assert.equal((await priced({ ...AIRPORT, to_text: "LaGuardia (LGA)", to_id: "lga", sprinter: "sprinter-white-limo", ...loud })).price.total, AIRPORT_TOTALS["sprinter-white-limo"].lga);
});

await test("Stripe: the line items, the Checkout description in the owner's subject format, the line item description and the metadata name the Sprinter, with no event key", async () => {
  const { trip, price } = await priced({ ...HOURLY, sprinter: "sprinter-presidential", tip: "20", hours: "5" });
  const b = built(trip, price);
  const want = expected("sprinter-presidential", 5, 20);
  assert.deepEqual(b.items.map(([name, cents]) => [name, cents]), [["Fare, 5 hours", want.fare], ["Service fee", want.fee], ["Tip for your driver (20%)", want.tip]]);
  assert.equal(b.items.reduce((sum, [, cents]) => sum + cents, 0), want.total);
  assert.equal(b.items[0][2].split(". ")[0], "By the hour, Presidential Sprinter, 5 hours");
  assert.ok(b.description.startsWith(`New booking ${REF}: Wed Oct 14, 6:00 PM, Presidential Sprinter, 5 hours from 350 5th Ave. Customer Ana Lopez.`), b.description);
  assert.deepEqual([b.metadata.service, b.metadata.class, b.metadata.vehicle, b.metadata.event, b.metadata.hours, b.metadata.fare_cents, b.metadata.total_cents], ["hourly", "sprinter", "sprinter-presidential", undefined, "5", String(want.fare), String(want.total)]);
  assert.deepEqual(b.intentMetadata, b.metadata);
  for (const key of SPRINTERS) {
    const transfer = await priced({ ...AIRPORT, to_text: "Newark Liberty (EWR)", to_id: "ewr", sprinter: key });
    const t = built(transfer.trip, transfer.price);
    assert.deepEqual([t.metadata.vehicle, t.metadata.event, t.items[0][2].split(". ")[0], t.metadata.total_cents], [key, undefined, `To Newark Liberty (EWR), ${VEHICLES[key].name}`, String(AIRPORT_TOTALS[key].ewr)], key);
    assert.ok(t.items[0][2].endsWith(` ${POLICY.waitRate.replace("{price}", waitPrice("sprinter"))}`), `${key}: ${t.items[0][2]}`);
    assert.equal(t.items[0][2].split("Extra waiting").length, 2, key);
    assert.ok(t.description.startsWith(`New booking ${REF}: Wed Oct 14, 7:30 AM, ${VEHICLES[key].name}, 350 5th Ave to Newark Liberty (EWR).`), t.description);
  }
  const suv = await priced({ ...AIRPORT, class: "suv", passengers: "2" });
  assert.equal(built(suv.trip, suv.price).metadata.vehicle, undefined);
});

await test("metadata stays within budget: the worst Sprinter shapes, hourly with every extra and a round trip with stops, at most 48 keys, every value at most 500 characters, with no event key", async () => {
  process.env.GOOGLE_MOCK = "true";
  const extras = { meet: "1", sign: "Ortiz family", tip: "custom", tip_amount: "40", rider: "other", pname: "Ben Ortiz", pphone: "+44 20 7946 0958", pphone_cc: "GB", notes: "A".repeat(500), infant_seats: "3", toddler_seats: "3", booster_seats: "3", small_dogs: "3", large_dogs: "3", flight: "DL 401", event: "1", passengers: "10" };
  for (const fields of [
    { ...HOURLY, from_text: "John F. Kennedy (JFK), Terminal 4", from_id: "jfk-t4", sprinter: "sprinter-white-limo", hours: "12", ...extras },
    { ...AIRPORT, from_text: "John F. Kennedy (JFK), Terminal 4", from_id: "jfk-t4", stop1_text: MANHATTAN, stop2_text: BROOKLYN, to_text: "1 Old Country Rd, Mineola, NY 11501", to_id: "", ...BACK, return_flight: "DL 402", sprinter: "sprinter-executive", ...extras },
  ]) {
    const { trip, price } = await priced(fields);
    const b = built(trip, price);
    assert.ok(Object.keys(b.metadata).length <= 48, `${Object.keys(b.metadata).length}: ${Object.keys(b.metadata).join(" ")}`);
    assert.ok(Object.values(b.metadata).every((v) => v.length <= 500));
    assert.equal(b.metadata.vehicle, trip.vehicle);
    assert.equal("event" in b.metadata, false);
  }
});

await test("the receipt and the confirmation page rebuild the same lines, total and summary from the metadata, and a changed vehicle in the metadata never changes the amount", async () => {
  for (const [fields, summary] of [
    [{ ...HOURLY, sprinter: "sprinter-white-limo", tip: "20" }, "Wed, Oct 14, 2026, 6:00 PM. By the hour, White Limo Sprinter, 4 hours."],
    [{ ...HOURLY, sprinter: "sprinter-luxury-jet", tip: "20" }, "Wed, Oct 14, 2026, 6:00 PM. By the hour, Jet Sprinter, 4 hours."],
    [{ ...AIRPORT, sprinter: "sprinter-limo" }, "Wed, Oct 14, 2026, 7:30 AM. To JFK, Limo Sprinter, 14 passengers."],
    [{ ...AIRPORT, to_text: "Teterboro (TEB)", to_id: "teb", sprinter: "sprinter-white-limo", ...BACK }, "Wed, Oct 14, 2026, 7:30 AM. Return Sun, Oct 18, 2026, 6:00 PM. White Limo Sprinter, 2 airport transfers."],
  ]) {
    const { trip, price } = await priced(fields);
    const b = built(trip, price);
    const r = receipt(b.metadata, ON);
    assert.equal(r.summary, summary);
    assert.deepEqual(shownLines(r.lines).map(({ label, cents }) => [label, cents]), b.items.map(([name, cents]) => [name, cents]));
    assert.equal(r.lines.reduce((sum, line) => sum + line.cents, 0), price.total);
    const flipped = receipt({ ...b.metadata, event: "1", vehicle: "sprinter-executive" }, ON);
    assert.equal(flipped.lines.reduce((sum, line) => sum + line.cents, 0), price.total, "the paid amounts come from the cents keys only");
  }
  mockEnv();
  const paid = await (await post({ ...HOURLY, ...soon, sprinter: "sprinter-limo", nonce: "nonce-sprinter-page-00001" })).json();
  assert.equal(paid.kind, "pay");
  const id = new URL(paid.url, SITE).searchParams.get("session_id");
  const page = await (await bookGet(new Request(`${SITE}/api/book?session_id=${id}`))).json();
  assert.match(page.summary, /\. By the hour, Limo Sprinter, 14 passengers, 4 hours\.$/);
  assert.deepEqual(page.lines.map((l) => [l.label, l.cents]), [["Fare, 4 hours", 106000], ["Service fee", 12720]]);
  assert.equal(page.total_cents, 118720);
});

await test("bookings made before this change read as they were booked: the Shuttle, Jet, Executive and Limo Sprinter keys and the event answer in old metadata give the same receipt, confirmation page, owner subject, both emails, text, calendar and ride reminder", async () => {
  for (const [name, old] of Object.entries(OLD)) {
    const s = session(old.metadata);
    const r = receipt(old.metadata, ON);
    assert.deepEqual([r.summary, r.lines.map(({ label, cents }) => [label, cents])], [old.summary, old.lines], name);
    assert.equal(r.lines.reduce((sum, line) => sum + line.cents, 0), Number(old.metadata.total_cents), name);
    const [customer, owner] = letters(s);
    for (const letter of [customer, owner]) {
      assert.equal(letter.text.split(POLICY.cancel).length, 2, `${name} ${letter.kind}`);
      assert.ok(letter.text.includes(`\n${POLICY.link}: https://www.nycluxride.com/rates#policies\n`), `${name} ${letter.kind}`);
    }
    assert.ok(reminderLetter(s, ["a"]).text.includes("https://www.nycluxride.com/rates#policies"), name);
    assert.equal(owner.subject, old.subject, name);
    assert.equal(ownerSubject(bookingData(old.metadata), REF), old.subject.replace("[TEST] ", ""), name);
    for (const letter of [customer, owner]) assert.deepEqual(letter.text.split("\n").filter((l) => /^(Vehicle|Occasion):/.test(l)), old.rows, `${name} ${letter.kind}`);
    if (old.rows.length > 1) assert.ok(customer.html.includes(">Occasion</th>") && customer.html.includes("Wedding, prom or event"), name);
    assert.deepEqual(bookingText(s).split("\n").filter((l) => l.includes("Sprinter")), old.text, name);
    assert.deepEqual(bookingEvents(s).map((e) => [e.summary, e.description.split("\n").filter((l) => /^(Vehicle|Occasion):/.test(l))]), old.events, name);
    assert.deepEqual(reminderLetter(s, ["a"]).text.split("\n").filter((l) => /Sprinter|Occasion/.test(l)), old.reminder, name);
  }
  const transfer = receipt({ ...OLD.jetRound.metadata, vehicle: "sprinter-unknown" }, ON);
  assert.equal(transfer.summary, "Wed, Oct 14, 2026, 7:30 AM. Return Sun, Oct 18, 2026, 6:00 PM. Luxury Sprinter, 2 airport transfers.", "an unknown Sprinter key on a transfer reads as the class");
});

await test("both emails, the text message and the calendar name the Sprinter of a new booking where the vehicle already shows, with no Occasion row", async () => {
  const { trip, price } = await priced({ ...HOURLY, sprinter: "sprinter-white-limo", hours: "5" });
  const s = session(built(trip, price).metadata);
  const [customer, owner] = letters(s);
  for (const letter of [customer, owner]) {
    assert.ok(letter.text.includes("\nVehicle: White Limo Sprinter\n"), letter.text);
    assert.ok(!letter.text.includes("Occasion") && !letter.html.includes(">Occasion</th>"), letter.kind);
    assert.equal(letter.text.split(POLICY.cancel).length, 2, letter.kind);
    assert.ok(letter.text.includes(`\n${POLICY.link}: https://www.nycluxride.com/rates#policies\n`), letter.kind);
  }
  assert.equal(owner.subject, `[TEST] New booking ${REF}: Wed Oct 14, 6:00 PM, White Limo Sprinter, 5 hours from 350 5th Ave`);
  assert.equal(ownerSubject(bookingData(s.metadata), REF), owner.subject.replace("[TEST] ", ""));
  assert.ok(bookingText(s).includes("\nWhite Limo Sprinter\n"), bookingText(s));
  const [event] = bookingEvents(s);
  assert.equal(event.summary, `[TEST] ${REF} White Limo Sprinter: 5 hours from 350 5th Ave`);
  assert.equal(new Date(event.end.dateTime) - new Date(event.start.dateTime), 5 * 3600000);
  assert.ok(event.description.includes("\nVehicle: White Limo Sprinter\n") && !event.description.includes("Occasion"), event.description);
  assert.ok(reminderLetter(s, ["a"]).text.includes("Vehicle: White Limo Sprinter"));
  const transfer = await priced({ ...AIRPORT, sprinter: "sprinter-luxury-jet", ...BACK });
  const round = session(built(transfer.trip, transfer.price).metadata);
  assert.ok(letters(round)[1].text.includes("\nVehicle: Jet Sprinter\n"));
  assert.deepEqual(bookingEvents(round).map((e) => e.summary), [`[TEST] ${REF} Jet Sprinter: 350 5th Ave to JFK`, `[TEST] Return: ${REF} Jet Sprinter: JFK to 350 5th Ave`]);
  assert.deepEqual([MAIL.labels.occasion, LABELS.event, LABELS.forEvent], ["Occasion", "Wedding, prom or event", "{vehicle} for a wedding, prom or event"]);
});

await test("the reserve by email and WhatsApp message names the Sprinter like the Vehicle line of every booking, also for the White Limo Sprinter at LaGuardia", async () => {
  const { trip, price } = await priced({ ...HOURLY, sprinter: "sprinter-presidential" });
  assert.ok(composeMessage(trip, REF, price.total).includes("\nTrip: By the hour, 4 hours\n") && composeMessage(trip, REF, price.total).includes("\nVehicle: Presidential Sprinter\n"));
  const one = await priced({ ...AIRPORT, sprinter: "sprinter-limo" });
  assert.ok(composeMessage(one.trip, REF, one.price.total).includes("\nVehicle: Limo Sprinter, 14 passengers\n"));
  const lga = await run({ ...AIRPORT, to_text: "LaGuardia (LGA)", to_id: "lga", sprinter: "sprinter-white-limo" });
  assert.ok(composeMessage(lga.trip, REF).split("\n").includes("Vehicle: White Limo Sprinter"));
  const suv = await priced({ ...HOURLY, class: "suv", passengers: "2", vehicle: "suv-denali", sprinter: "sprinter-limo" });
  assert.ok(composeMessage(suv.trip, REF).split("\n").includes("Vehicle: GMC Denali (Business SUV)"));
});

await test("the booking handler: options list each Sprinter with its total and seats on every trip type, quote and pay price the Sprinter chosen, the White Luxury Limo at LaGuardia and every Sprinter on a trip by distance are priced and pay, and without JavaScript a 3-hour Sprinter lands on its message before any Stripe call", async () => {
  mockEnv();
  const hourly = await (await post({ ...HOURLY, ...soon, sprinter: "sprinter-white-limo", action: "options", nonce: "nonce-sprinter-options-1" })).json();
  assert.equal(hourly.kind, "options");
  assert.deepEqual(hourly.vehicles.filter((v) => v.vehicle.startsWith("sprinter-")).map((v) => [v.vehicle, v.label, v.seats, v.total_cents]), [
    ["sprinter-luxury-jet", "Jet Sprinter", 8, 96320],
    ["sprinter-limo-10", "Limo Sprinter, 10 passengers", 10, 96320],
    ["sprinter-presidential", "Presidential Sprinter", 14, 109760],
    ["sprinter-executive", "Executive Luxury Sprinter", 14, 78400],
    ["sprinter-limo", "Limo Sprinter, 14 passengers", 14, 118720],
    ["sprinter-white-limo", "White Limo Sprinter", 10, 123200],
  ]);
  assert.deepEqual([hourly.selected.vehicle, hourly.price.total_cents, hourly.classes.at(-1).total_cents, "event" in hourly.selected], ["sprinter-white-limo", 123200, 123200, false]);
  const one = await (await post({ ...AIRPORT, ...soon, time: "07:30", action: "options", nonce: "nonce-sprinter-options-2" })).json();
  assert.deepEqual(one.vehicles.map((v) => [v.vehicle, v.total_cents]), SPRINTERS.map((key) => [key, AIRPORT_TOTALS[key].jfk]));
  assert.deepEqual([one.reason, one.pay, one.price.total_cents, one.classes.at(-1).total_cents, one.classes.at(-1).reason], ["", true, AIRPORT_TOTALS["sprinter-executive"].jfk, AIRPORT_TOTALS["sprinter-executive"].jfk, ""]);
  assert.equal("tolls_differ" in one.price, false);
  const later = { return: "1", return_date: nyDate(6), return_time: "18:00" };
  for (const [key, back, tolls, differ] of [["sprinter-limo", {}, 1276, undefined], ["sprinter-limo", later, 2552, undefined], ["sprinter-executive", {}, 1276, undefined], ["sprinter-white-limo", later, 2552, undefined]]) {
    const answer = await (await post({ ...AIRPORT, ...soon, time: "07:30", ...back, sprinter: key, action: "options", nonce: `nonce-sprinter-tolls-${key}-${tolls}` })).json();
    assert.deepEqual([answer.price.lines.find((l) => l.label === LABELS.tollsShort).cents, answer.price.tolls_differ], [tolls, differ], key);
  }
  const suvTolls = await (await post({ ...AIRPORT, ...soon, time: "07:30", class: "suv", passengers: "2", action: "options", nonce: "nonce-sprinter-tolls-suv" })).json();
  assert.deepEqual([suvTolls.price.lines.find((l) => l.label === LABELS.tollsShort).cents, "tolls_differ" in suvTolls.price], [1276, false]);
  const lga = await (await post({ ...AIRPORT, ...soon, time: "07:30", to_text: "LaGuardia (LGA)", to_id: "lga", sprinter: "sprinter-white-limo", action: "options", nonce: "nonce-sprinter-options-3" })).json();
  assert.deepEqual([lga.kind, lga.reason, lga.price.total_cents, lga.pay, lga.classes.at(-1).total_cents, lga.classes.at(-1).reason], ["options", "", 70714, true, 70714, ""]);
  assert.deepEqual(lga.vehicles.map((v) => [v.vehicle, v.total_cents]), SPRINTERS.map((key) => [key, AIRPORT_TOTALS[key].lga]));
  const payLga = await (await post({ ...AIRPORT, ...soon, time: "07:30", to_text: "LaGuardia (LGA)", to_id: "lga", sprinter: "sprinter-white-limo", nonce: "nonce-sprinter-options-4" })).json();
  assert.equal(payLga.kind, "pay");
  const lgaPage = await (await bookGet(new Request(`${SITE}/api/book?session_id=${new URL(payLga.url, SITE).searchParams.get("session_id")}`))).json();
  assert.equal(lgaPage.total_cents, 70714);
  const short = await post({ ...HOURLY, ...soon, hours: "3", action: "quote", nonce: "nonce-sprinter-options-5" });
  assert.deepEqual([short.status, (await short.json()).field], [422, "hours"]);
  const short3 = await post({ ...HOURLY, ...soon, hours: "3" }, { form: true });
  assert.deepEqual([short3.status, short3.headers.get("location")], [303, "/book#e-sprinter-hours"]);
  const lgaForm = await post({ ...AIRPORT, ...soon, time: "07:30", to_text: "LaGuardia (LGA)", to_id: "lga", sprinter: "sprinter-white-limo" }, { form: true });
  assert.deepEqual([lgaForm.status, /^\/booking-confirmed\?session_id=cs_mock_/.test(lgaForm.headers.get("location"))], [303, true]);
  process.env.GOOGLE_MOCK = "true";
  const ride = await (await post({ ...AIRPORT, ...soon, time: "07:30", to_text: BROOKLYN, to_id: "", action: "options", nonce: "nonce-sprinter-options-6" })).json();
  assert.deepEqual(ride.vehicles.map((v) => [v.vehicle, v.total_cents]), SPRINTERS.map((key, i) => [key, [48160, 48160, 54880, 39200, 59360, 61600][i]]));
  const pay = await (await post({ ...HOURLY, ...soon, sprinter: "sprinter-luxury-jet", hours: "6", nonce: "nonce-sprinter-pay-000001" })).json();
  assert.equal(pay.kind, "pay");
  const id = new URL(pay.url, SITE).searchParams.get("session_id");
  const page = await (await bookGet(new Request(`${SITE}/api/book?session_id=${id}`))).json();
  assert.equal(page.total_cents, expected("sprinter-luxury-jet", 6).total);
  const airport = await (await post({ ...AIRPORT, ...soon, time: "07:30", sprinter: "sprinter-limo", nonce: "nonce-sprinter-pay-000002" })).json();
  assert.equal(airport.kind, "pay", "an airport Sprinter pays its flat total online");
  const form = await post({ ...AIRPORT, ...soon, time: "07:30", sprinter: "sprinter-limo" }, { form: true });
  assert.deepEqual([form.status, /^\/booking-confirmed\?session_id=cs_mock_/.test(form.headers.get("location"))], [303, true]);
});

const SITE_ROOT = new URL("..", import.meta.url).pathname;
const pages = (dir = SITE_ROOT) => readdirSync(dir).flatMap((name) => {
  if (["node_modules", "test", "scripts", "assets", "fleet", "api"].includes(name) || name.startsWith(".")) return [];
  const full = dir + name;
  return statSync(full).isDirectory() ? pages(full + "/") : name.endsWith(".html") ? [full.slice(SITE_ROOT.length)] : [];
});
const dom = (file) => new JSDOM(readFileSync(SITE_ROOT + file, "utf8")).window.document;
const flat = (s) => s.replace(/\s+/g, " ").trim();
const sentences = (doc) => [...doc.querySelectorAll("main p, main li, main dd")].filter((el) => !el.closest("form, .fleet-card")).flatMap((el) => flat(el.textContent).split(/(?<=[.?!])\s+/));

await test("every sentence that gives any class, any car or every hourly booking a 3-hour minimum also gives the Sprinter 4 hours, on every page and in the FAQ JSON-LD", async () => {
  const wrong = [];
  let seen = 0;
  for (const file of pages()) {
    const doc = dom(file);
    const ld = [...doc.querySelectorAll('script[type="application/ld+json"]')].map((x) => x.textContent).join(" ").split(/(?<=[.?!])\s+|"text":"/);
    const blocks = [...doc.querySelectorAll("main p, main li, main dd")].filter((el) => !el.closest("form, .fleet-card")).map((el) => flat(el.textContent));
    for (const block of [...blocks, ...ld]) for (const t of block.split(/(?<=[.?!])\s+/)) {
      if (!/3-hour minimum/.test(t) || !/\b(any class|Any class|any car|any hourly booking)\b/.test(t)) continue;
      seen++;
      if (!t.includes("4 hours in a Sprinter") && !block.includes(`${t} Sprinters have a 4-hour minimum.`)) wrong.push(`${file}: ${t}`);
    }
  }
  assert.deepEqual(wrong, []);
  assert.ok(seen > 30, String(seen));
  const faq = dom("faq.html");
  const hourly = [...faq.querySelectorAll(".acc__body")].map((d) => flat(d.textContent)).find((t) => t.startsWith("Yes. You can book any class by the hour"));
  assert.equal(hourly, "Yes. You can book any class by the hour for meetings, events, shopping or a day of stops in New York City, with a 3-hour minimum, or 4 hours in a Sprinter. See hourly rates.");
  assert.ok([...faq.querySelectorAll('script[type="application/ld+json"]')].some((x) => x.textContent.includes(`"text":"${hourly}"`)));
});

await test("the prom, wedding and comparison posts give the Sprinter its 4 hours wherever they give the 3-hour minimum, and say six kinds of Sprinter, not a count of vans", async () => {
  for (const file of ["blog/nyc-prom-limo-booking-guide-march-13.html", "blog/wedding-event-limo-nyc-march-27.html", "blog/nyc-limo-service-comparison-guide-april-29.html", "limousine-service-nyc.html"]) {
    const said = sentences(dom(file));
    const three = said.filter((t) => /3-hour minimum/.test(t));
    assert.ok(three.length > 0, file);
    assert.deepEqual(three.filter((t) => !t.includes("4 hours in a Sprinter")), [], file);
    assert.deepEqual(said.filter((t) => /\b(\d+|four|five) (Luxury )?Sprinters\b/.test(t)), [], file);
    assert.deepEqual(said.filter((t) => /four kinds|five kinds|Shuttle Sprinter|Luxury Jet Sprinter|White Luxury Limo|Executive Sprinter|starlight|captain's chairs facing a screen/.test(t)), [], file);
  }
  assert.ok(sentences(dom("blog/nyc-limo-service-comparison-guide-april-29.html")).includes("Hourly bookings have a 3-hour minimum, or 4 hours in a Sprinter."));
  for (const file of ["blog/nyc-prom-limo-booking-guide-march-13.html", "blog/wedding-event-limo-nyc-march-27.html"]) assert.ok(sentences(dom(file)).includes("We have six kinds of Sprinter."), file);
  const van = sentences(dom("sprinter-van-service-nyc.html"));
  assert.ok(van.includes("There are six kinds of Sprinter.") && van.includes("The fleet page shows all six."), van.join("\n"));
  assert.deepEqual(van.filter((t) => /all four|four kinds|five kinds|\b(\d+|four|five) (Luxury )?Sprinters\b|Shuttle Sprinter|Luxury Jet Sprinter|White Luxury Limo|Executive Sprinter/.test(t)), []);
  const wedding = sentences(dom("blog/wedding-event-limo-nyc-march-27.html"));
  for (const t of ["The Jet Sprinter seats 8, the 10 passenger Limo Sprinter and the White Limo Sprinter seat 10, and the rest seat 14.", "See Sprinter limousine service for weddings and groups for the event terms.", "For a guest shuttle, the Presidential, Executive Luxury and 14 passenger Limo Sprinters carry up to 14 guests per trip between a hotel and the venue."]) assert.ok(wedding.includes(t), t);
  assert.deepEqual(wedding.filter((t) => /each Sprinter carries|can choose between them|for each cabin/.test(t)), []);
  const limo = sentences(dom("limousine-service-nyc.html"));
  assert.ok(limo.includes("You choose the Sprinter when you book, with 8 to 14 seats.") && limo.includes("The Jet Sprinter seats 8, and the 10 passenger Limo Sprinter and the White Limo Sprinter seat 10."), limo.join("\n"));
});

await test("the seats of each Sprinter on every page follow VEHICLES, and no page names a retired Sprinter, the event rate or a Sprinter booked by the hour only", async () => {
  const seatsOf = { ...Object.fromEntries(SPRINTERS.map((key) => [VEHICLES[key].name, VEHICLES[key].seats])), "10 passenger Limo Sprinter": 10, "14 passenger Limo Sprinter": 14 };
  const wrong = [];
  for (const file of pages()) {
    const html = readFileSync(SITE_ROOT + file, "utf8");
    if (/Shuttle Sprinter|Luxury Jet Sprinter|White Luxury Limo|Executive Sprinter|sprinter=sprinter-(shuttle|jet)\b|"sprinter-(shuttle|jet)"|starlight|booked by the hour only|Weddings, proms and events|wedding, prom or event\?/.test(html)) wrong.push(`${file}: retired Sprinter copy`);
    for (const t of sentences(dom(file))) {
      for (const m of t.matchAll(/(?:the |an? )((?:White Limo|Jet|Presidential|Executive Luxury|1[04] passenger Limo) Sprinter) (?:seats|takes) (?:up to )?(\d+)/g)) if (seatsOf[m[1]] !== Number(m[2])) wrong.push(`${file}: ${t}`);
    }
  }
  assert.deepEqual(wrong, []);
});

await test("every Sprinter Book link on the fleet, rates and limousine pages carries the Sprinter it names, so /book opens that Sprinter, and the links by the hour open 4 hours", async () => {
  const byName = Object.fromEntries(SPRINTERS.map((key) => [VEHICLES[key].name, key]));
  const names = Object.keys(byName).sort((a, b) => b.length - a.length);
  const found = [];
  for (const file of ["fleet.html", "rates.html", "limousine-service-nyc.html"]) {
    for (const a of dom(file).querySelectorAll('main a[href^="/book?"]')) {
      const label = (a.getAttribute("aria-label") || "") + " " + flat(a.textContent);
      const name = names.find((n) => label.includes(n));
      if (!name) continue;
      const q = new URL(a.getAttribute("href"), SITE).searchParams;
      found.push([file, name, q.get("trip-type") || "one"].join(" "));
      assert.deepEqual([q.get("class"), q.get("sprinter")], ["sprinter", byName[name]], `${file} ${label}`);
      if (q.get("trip-type") === "hour") assert.equal(q.get("hours"), file === "rates.html" ? String(VEHICLES[byName[name]].minHours) : null, label);
    }
  }
  const all = (file, kind) => SPRINTERS.map((k) => `${file} ${VEHICLES[k].name} ${kind}`);
  assert.deepEqual(found, [...all("fleet.html", "one"), ...all("rates.html", "one"), ...all("rates.html", "hour"), "limousine-service-nyc.html White Limo Sprinter hour"]);
});

await test("each Sprinter photo shows the Sprinter its caption and alt name, as in PHOTOS.md after the owner's captions: every Sprinter, the Presidential included, has the owner's photo of it on its booking and fleet card, the forward seats are the Executive, the garage front and the render the Luxury Jet, the black van with purple lights and its lounge seen through the open door the Limo and the white van the White Luxury Limo, the earlier card photos and the earlier Luxury Jet photos are gone and the older Jet photo is captioned only as a Luxury Sprinter", async () => {
  const PHOTOS = {
    "sprinter-executive-seats": "Executive Luxury Sprinter",
    "sprinter-executive-lawn": "Executive Luxury Sprinter",
    "sprinter-executive-sunset-card": "Executive Luxury Sprinter",
    "sprinter-luxury-jet-street": "Jet Sprinter",
    "sprinter-luxury-jet-street-card": "Jet Sprinter",
    "sprinter-presidential-night": "Presidential Sprinter",
    "sprinter-presidential-night-card": "Presidential Sprinter",
    "sprinter-presidential-lounge": "Presidential Sprinter",
    "sprinter-luxury-jet-front": "Jet Sprinter",
    "sprinter-limo-black-front": "Limo Sprinter",
    "sprinter-limo-black-front-card": "Limo Sprinter",
    "sprinter-limo-black-lounge": "Limo Sprinter",
    "sprinter-limo-white": "White Limo Sprinter",
    "sprinter-white-limo-castle": "White Limo Sprinter",
    "sprinter-white-limo-castle-card": "White Limo Sprinter",
  };
  const seen = new Set();
  for (const file of pages()) {
    const doc = dom(file);
    assert.doesNotMatch(readFileSync(SITE_ROOT + file, "utf8"), /fleet\/sprinter-limo(-\d+)?\.(webp|avif)|bench seats, a bar and a screen/, file);
    for (const img of doc.querySelectorAll("img[src^='/fleet/sprinter-']")) {
      const slug = img.getAttribute("src").replace(/^\/fleet\//, "").replace(/-\d+\.webp$/, "");
      const fig = img.closest("figure, .plate, li");
      const cap = fig && fig.querySelector("figcaption b") ? flat(fig.querySelector("figcaption b").textContent) : "";
      const heading = img.closest("article") && img.closest("article").querySelector("h3") ? flat(img.closest("article").querySelector("h3").textContent) : "";
      if (slug === "sprinter-jet") {
        if (img.alt) assert.equal(img.alt, "Inside a Luxury Sprinter: two leather captain's chairs facing a screen", file);
        if (cap) assert.equal(cap, "Mercedes-Benz Sprinter", file);
        continue;
      }
      if (slug === "sprinter-limo-card") continue;
      assert.ok(slug in PHOTOS, `${file} ${slug}`);
      seen.add(slug);
      assert.ok(img.alt === "" || img.alt.includes(PHOTOS[slug]) && !Object.values(PHOTOS).some((n) => n !== PHOTOS[slug] && !PHOTOS[slug].includes(n) && img.alt.includes(n)), `${file} ${slug} alt: ${img.alt}`);
      for (const text of [cap, heading].filter((t) => t.endsWith("Sprinter"))) assert.equal(text, PHOTOS[slug], `${file} ${slug}`);
    }
  }
  assert.deepEqual([...seen].sort(), Object.keys(PHOTOS).sort());
  const fleet = dom("fleet.html");
  const presidential = [...fleet.querySelectorAll("#luxury-sprinter article.fleet-card")].find((c) => flat(c.querySelector("h3").textContent) === "Presidential Sprinter");
  assert.deepEqual([presidential.querySelector("img").getAttribute("src"), presidential.querySelector("img").alt, fleet.querySelector(".plate__none")], ["/fleet/sprinter-presidential-night-600.webp", "The black Presidential Sprinter at a city curb at night", null]);
  assert.doesNotMatch(fleet.querySelector("main").textContent, /No photo/);
  for (const [file, sel, slug, alt, cap] of [
    ["locations/brooklyn.html", "figure.svc__plate", "sprinter-jet", "Inside a Luxury Sprinter: two leather captain's chairs facing a screen", "Mercedes-Benz Sprinter"],
    ["services.html", "#weddings figure", "sprinter-white-limo-castle", "The White Limo Sprinter with its door open in front of a stone castle", "White Limo Sprinter"],
    ["services.html", "#prom figure", "sprinter-jet", "Inside a Luxury Sprinter: two leather captain's chairs facing a screen", "Mercedes-Benz Sprinter"],
    ["services.html", "#sprinter figure", "sprinter-executive-lawn", "The black Executive Luxury Sprinter parked on a lawn", "Executive Luxury Sprinter"],
  ]) {
    const fig = dom(file).querySelector(sel);
    assert.deepEqual([fig.querySelector("img").getAttribute("src").replace(/-\d+\.webp$/, ""), fig.querySelector("img").alt, flat(fig.querySelector("figcaption b").textContent)], [`/fleet/${slug}`, alt, cap], `${file} ${sel}`);
  }
  const svc = [...dom("services.html").querySelectorAll("figure.svc__plate img")].map((i) => i.getAttribute("src")).filter((src) => src.includes("sprinter"));
  assert.deepEqual([svc.length, new Set(svc).size], [3, 3]);
  const si = dom("locations/staten-island.html");
  assert.deepEqual([si.querySelector('meta[property="og:image"]').content, si.querySelector('meta[property="og:image:alt"]').content], ["https://www.nycluxride.com/fleet/sprinter-jet.webp", "Inside a Luxury Sprinter: two leather captain's chairs facing a screen"]);
  const row = fleet.querySelector(".fleet-photos");
  assert.deepEqual([row.getAttribute("role"), row.getAttribute("aria-labelledby"), flat(row.querySelector("#h-sprinter-photos").textContent)], ["group", "h-sprinter-photos", "Photos of our Sprinters"]);
  assert.deepEqual([...row.querySelectorAll("figcaption b")].map((b) => flat(b.textContent)), ["Executive Luxury Sprinter", "Jet Sprinter", "Presidential Sprinter", "Limo Sprinter, 14 passengers", "White Limo Sprinter"]);
  assert.deepEqual([...row.querySelectorAll("img")].map((i) => [i.getAttribute("src"), i.alt]).filter(([src]) => src.includes("limo-black")), [["/fleet/sprinter-limo-black-lounge-400.webp", "Black lounge seats in the Limo Sprinter, seen through the open side door"]]);
  assert.deepEqual(pages().filter((file) => /sprinter-shuttle-luggage|sprinter-limo-black-door/.test(readFileSync(SITE_ROOT + file, "utf8"))), [], "the empty luggage space and the dark door photo are off the site");
  const frames = [...fleet.querySelectorAll("#luxury-sprinter img")].map((i) => i.getAttribute("src").replace(/^\/fleet\/|-\d+\.webp$/g, ""));
  assert.deepEqual(frames.filter((f) => f.startsWith("sprinter-limo-black")), ["sprinter-limo-black-front", "sprinter-limo-black-lounge"]);
  assert.deepEqual([...fleet.querySelectorAll("#luxury-sprinter article.fleet-card")].map((c) => [flat(c.querySelector("h3").textContent), c.querySelector("img") ? c.querySelector("img").getAttribute("src") : ""]), [["Jet Sprinter", "/fleet/sprinter-luxury-jet-street-600.webp"], ["Limo Sprinter, 10 passengers", "/fleet/sprinter-limo-card-400.webp"], ["Presidential Sprinter", "/fleet/sprinter-presidential-night-600.webp"], ["Executive Luxury Sprinter", "/fleet/sprinter-executive-lawn-600.webp"], ["Limo Sprinter, 14 passengers", "/fleet/sprinter-limo-black-front-600.webp"], ["White Limo Sprinter", "/fleet/sprinter-white-limo-castle-600.webp"]]);
  const book = dom("book.html");
  assert.deepEqual(Object.keys(VEHICLES).filter((k) => VEHICLES[k].cls === "sprinter").map((k) => { const i = book.querySelector(`label[for="bk-c-${k}"] img`); return [k, i ? i.getAttribute("src").replace(/^\/fleet\/|-300\.webp$/g, "") : ""]; }), [["sprinter-luxury-jet", "sprinter-luxury-jet-street-card"], ["sprinter-limo-10", "sprinter-limo-card"], ["sprinter-presidential", "sprinter-presidential-night-card"], ["sprinter-executive", "sprinter-executive-sunset-card"], ["sprinter-limo", "sprinter-limo-black-front-card"], ["sprinter-white-limo", "sprinter-white-limo-castle-card"]]);
  const files = readdirSync(SITE_ROOT + "fleet");
  assert.deepEqual(files.filter((f) => /^sprinter-executive-(lounge|night|cabin)|^sprinter-luxury-jet-cab/.test(f)), [], "the earlier Luxury Jet photos and the unused cab photo are not deployed");
  assert.deepEqual(files.filter((f) => /^(sprinter-executive-card|sprinter-luxury-jet-card|sprinter-limo-black-card|sprinter-white-limo-card|sprinter-executive-rear|sprinter-luxury-jet-door|sprinter-limo-black-seats)[-.]/.test(f)), [], "the card photos the studio photos replaced are not deployed");
  for (const slug of Object.keys(PHOTOS)) assert.ok(files.includes(`${slug}.webp`) && files.includes(`${slug}-300.avif`) && files.includes(`${slug}-400.webp`), slug);
  assert.equal(new Set(frames).size, frames.length);
});

await test("the owner's 3 hour Sprinter notice is said once where each page describes booking a Sprinter: both Sprinter tables on the rates page, the fleet page's Sprinter part, the Sprinter van page's booking fact, the FAQ answer on when to book, visible and in its JSON-LD, and in the booking facts of the limousine and wedding pages, once each, and no page's HTML carries the two SUVs lines meant for a pickup under 24 hours ahead, which only show for such a pickup", async () => {
  assert.deepEqual([SPRINTER_NOTICE_HOURS, SPRINTER_AHEAD], [3, "Book a Sprinter at least 3 hours ahead."]);
  const text = (el) => flat(el.textContent);
  const rates = dom("rates.html");
  assert.ok(text(rates.getElementById("sprinter-airport-caption")).endsWith(`New York City address. ${SPRINTER_AHEAD}`));
  assert.ok(text(rates.getElementById("sprinter-caption")).includes(`Every Sprinter has a 4-hour minimum. ${SPRINTER_AHEAD} A 12% service fee`));
  const fleet = dom("fleet.html").getElementById("luxury-sprinter").querySelector("p");
  assert.ok(text(fleet).includes(`By the hour, every Sprinter has a 4-hour minimum. ${SPRINTER_AHEAD} Our luxury limo service page`), text(fleet));
  const van = [...dom("sprinter-van-service-nyc.html").querySelectorAll("dl.facts dt")].map((dt) => [text(dt), text(dt.nextElementSibling)]);
  assert.deepEqual(van.find(([dt]) => dt === "Booking ahead"), ["Booking ahead", SPRINTER_AHEAD]);
  assert.ok(!sentences(dom("sprinter-van-service-nyc.html")).some((t) => new RegExp(`(at least|next) ${MIN_NOTICE_MINUTES} minutes|Sooner by email`).test(t)), "the Sprinter van page offers no Sprinter online sooner than 3 hours");
  const BY_CLASS = `for the Executive Sedan, Business SUV, Business Premium SUV, VIP First Class SUV and Electric Class, ${NOTICE_MINUTES.first} minutes for First Class and ${SPRINTER_NOTICE_HOURS} hours for a Sprinter.`;
  const IN_CLASSES = `${SPRINTER_NOTICE_HOURS} hours for a Sprinter.`;
  const faq = dom("faq.html");
  const answer = text(faq.querySelector("#q-when-to-book .acc__body"));
  assert.equal(answer, `Book online at least ${MIN_NOTICE_MINUTES} minutes before pickup ${BY_CLASS} For a pickup sooner than that, email info@nycluxride.com or message us on WhatsApp.`);
  const ld = [...faq.querySelectorAll('script[type="application/ld+json"]')].flatMap((el) => JSON.parse(el.textContent)["@graph"]).find((g) => g["@type"] === "FAQPage").mainEntity.find((q) => q.name === "When is the best time to schedule my ride?");
  assert.equal(ld.acceptedAnswer.text, answer);
  for (const file of ["rates.html", "fleet.html", "sprinter-van-service-nyc.html", "faq.html", "limousine-service-nyc.html", "wedding-car-service-nyc.html"]) {
    const body = flat(dom(file).querySelector("main").textContent);
    assert.equal(body.split(SPRINTER_AHEAD).length - 1 + body.split(IN_CLASSES).length - 1, file === "rates.html" ? 2 : 1, file);
    assert.ok(!(body.includes(SPRINTER_AHEAD) && body.includes(IN_CLASSES)), `${file} says the Sprinter notice one way`);
  }
  const ahead = `${MIN_NOTICE_MINUTES} minutes online, ${NOTICE_MINUTES.first} for First Class, ${IN_CLASSES} Sooner by email or WhatsApp if a car is free.`;
  const limo = dom("limousine-service-nyc.html");
  assert.deepEqual([...limo.querySelectorAll("dl.facts dt")].filter((dt) => text(dt) === "Booking ahead").map((dt) => text(dt.nextElementSibling)), [ahead]);
  assert.deepEqual([...limo.querySelectorAll(".assure li")].filter((li) => text(li.querySelector("b")) === "Booking ahead"), [], "the limousine page says the booking times once, in its booking facts");
  assert.ok([...limo.querySelectorAll("ol.steps li")].some((li) => text(li) === "A Sprinter by the hour has a 4-hour minimum."));
  const wedding = [...dom("wedding-car-service-nyc.html").querySelectorAll("dl.facts dt")].map((dt) => [text(dt), text(dt.nextElementSibling)]);
  assert.deepEqual(wedding.find(([dt]) => dt === "Booking ahead"), ["Booking ahead", ahead]);
  const swaps = [];
  const pages = readdirSync(SITE_ROOT, { recursive: true }).filter((f) => f.endsWith(".html") && !/^(test|node_modules)\//.test(f));
  assert.ok(pages.length > 100 && pages.includes("book.html") && pages.includes("locations/jfk-airport.html"), String(pages.length));
  for (const file of pages) {
    const html = readFileSync(SITE_ROOT + file, "utf8");
    if (html.includes(SPRINTER_SWAP) || html.includes(SPRINTER_BUSY)) swaps.push(file);
  }
  assert.deepEqual(swaps, []);
  for (const t of [SPRINTER_AHEAD, ...Object.values(SPRINTER_NOTES), HEADINGS.sprinter, REASONS["sprinter-notice"].text, ERRORS["sprinter-notice"].text]) assert.doesNotMatch(t, /[\u2013\u2014;]/, t);
});

await test("every full booking form carries the Sprinter notice message and its request block with the texts of api/_copy.mjs, right after the vehicle class message and the one adult block, with no Sprinter price block left", async () => {
  assert.deepEqual([ERRORS["sprinter-notice"], REASONS["sprinter-notice"], HEADINGS.sprinter], [{ field: "class", text: `${SPRINTER_AHEAD} Choose a later pickup or another car, or send us the trip.` }, { group: "sprinter", text: "We need 3 hours to arrange a Sprinter. Choose a later pickup or another car, or send us the trip." }, "Book a Sprinter 3 hours ahead"]);
  for (const file of ["book.html", "index.html", "locations/jfk-airport.html", "locations/laguardia-airport.html", "locations/newark-airport.html", "locations/teterboro-airport.html"]) {
    const d = dom(file);
    const e = d.getElementById("e-sprinter-notice");
    const q = d.getElementById("q-sprinter-notice");
    assert.ok(e.matches("p.bk-e.field__hint") && e.previousElementSibling.id === "e-class" && d.getElementById("bk-cards").contains(e) && flat(e.textContent) === ERRORS["sprinter-notice"].text, file);
    assert.ok(q.matches("div.bk-q") && q.previousElementSibling.id === "q-one-adult" && flat(q.querySelector("h3").textContent) === HEADINGS.sprinter && flat(q.querySelector("p").textContent) === REASONS["sprinter-notice"].text && q.children.length === 2, file);
    assert.deepEqual(["q-sprinter-check", "q-sprinter-quote", "q-other-airport", "q-sprinter-price"].map((id) => d.getElementById(id)), [null, null, null, null], `${file}: no Sprinter or airport request block is left`);
  }
});

if (failures) {
  console.error = (...args) => process.stderr.write(args.join(" ") + "\n");
  console.error(`\n${failures} sprinter test(s) failed`);
  process.exit(1);
}
console.log("\nAll sprinter tests passed");
process.exit(0);
