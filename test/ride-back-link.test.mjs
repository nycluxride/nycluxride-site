import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { readInput, resolveTrip, priceTrip, readSettings } from "../api/_trip.mjs";
import { metadataFor } from "../api/_stripe.mjs";
import { bookingLetters, rideBackLink, LATER } from "../api/_mail.mjs";

const NOW = new Date("2026-11-01T15:00:00.000Z");
const REF = "83558982";
const ME = { name: "Ana Lopez", email: "ana.lopez@example.com", phone: "+1 212 555 0100" };
const MANHATTAN = "350 5th Ave, New York, NY 10118";
const SETTINGS = { owners: ["info@nycluxride.com", "nycluxride@gmail.com"] };
const LINE = "Book your ride back to the airport";

let failures = 0;
async function test(name, fn) {
  try {
    await fn();
    process.stdout.write(`  ok   ${name}\n`);
  } catch (err) {
    failures++;
    process.stderr.write(`  FAIL ${name}\n       ${String(err.stack || err.message).split("\n").slice(0, 16).join("\n       ")}\n`);
  }
}

const day = { date: "2026-11-20", time: "15:30" };
const base = { trip_type: "one", ...day, tip: "0", rider: "me", ...ME, reach: "phone" };
process.env.GOOGLE_MOCK = "true";
let serial = 0;
async function session(fields) {
  const trip = await resolveTrip(readInput({ ...base, ...fields }), { now: NOW });
  const price = priceTrip(trip, readSettings({ PAYMENTS_ENABLED: "true" }));
  serial++;
  return { id: `cs_live_RideBack${String(serial).padStart(4, "0")}a1B2c3D4e5F6`, object: "checkout.session", livemode: true, payment_status: "paid", amount_total: price.total, client_reference_id: REF, customer_details: { email: ME.email, name: ME.name }, metadata: metadataFor(trip, price, REF) };
}
const JFK = await session({ from_text: "John F. Kennedy (JFK), Terminal 4", from_id: "jfk-t4", to_text: MANHATTAN, flight: "DL 401", passengers: "3", class: "suv" });
const LGA = await session({ from_text: "LaGuardia (LGA)", from_id: "lga", to_text: "277 Bedford Ave, Brooklyn, NY 11211", flight: "AA 100", passengers: "1", class: "premium", vehicle: "premium" });
const EWR_STOP = await session({ from_text: "Newark Liberty (EWR), Terminal C", from_id: "ewr-tc", stop1_text: "277 Bedford Ave, Brooklyn, NY 11211", to_text: MANHATTAN, passengers: "2", class: "sedan" });
const TEB = await session({ from_text: "Teterboro (TEB), Atlantic Aviation", from_id: "teb-atlantic", to_text: MANHATTAN, passengers: "2", class: "suv" });
const SPRINTER = await session({ from_text: "John F. Kennedy (JFK), Terminal 4", from_id: "jfk-t4", to_text: MANHATTAN, flight: "DL 401", passengers: "10", class: "sprinter", sprinter: "sprinter-executive" });
const DEPARTURE = await session({ from_text: MANHATTAN, to_text: "John F. Kennedy (JFK), Terminal 4", to_id: "jfk-t4", passengers: "2", class: "suv" });
const ROUND = await session({ from_text: "John F. Kennedy (JFK), Terminal 4", from_id: "jfk-t4", to_text: MANHATTAN, flight: "DL 401", return: "1", return_date: "2026-11-25", return_time: "18:00", passengers: "2", class: "suv" });
const HOURLY = await session({ trip_type: "hour", from_text: "John F. Kennedy (JFK), Terminal 4", from_id: "jfk-t4", hours: "4", flight: "BA 117", passengers: "1", class: "premium", vehicle: "premium" });
const AIRPORTS = await session({ from_text: "John F. Kennedy (JFK), Terminal 4", from_id: "jfk-t4", to_text: "LaGuardia (LGA)", to_id: "lga", flight: "DL 401", passengers: "2", class: "suv" });
const STREETS = await session({ from_text: "1 Main Street, Brooklyn, NY 11201", to_text: MANHATTAN, passengers: "2", class: "suv" });
const VIP = await session({ from_text: "John F. Kennedy (JFK), Terminal 4", from_id: "jfk-t4", to_text: MANHATTAN, flight: "DL 401", passengers: "2", class: "vip" });
delete process.env.GOOGLE_MOCK;

const withSwitch = (value, fn) => {
  const before = process.env.RIDE_BACK_LINK;
  if (value === undefined) delete process.env.RIDE_BACK_LINK;
  else process.env.RIDE_BACK_LINK = value;
  try {
    return fn();
  } finally {
    if (before === undefined) delete process.env.RIDE_BACK_LINK;
    else process.env.RIDE_BACK_LINK = before;
  }
};
const letters = (value, s) => withSwitch(value, () => bookingLetters(s, SETTINGS, NOW.getTime()));
const customer = (value, s) => letters(value, s).find((letter) => letter.kind === "customer");
const owner = (value, s) => letters(value, s).find((letter) => letter.kind === "owner");

await test("with the switch off the confirmation email is exactly what it was: unset, off, ON, true, 1 and yes leave both letters unchanged and carry no ride back line", () => {
  for (const s of [JFK, LGA, TEB, SPRINTER]) {
    const plain = letters(undefined, s);
    for (const value of ["off", "ON", "true", "1", "yes", ""]) assert.deepEqual(letters(value, s), plain, value);
    for (const letter of plain) assert.ok(!letter.text.includes(LINE) && !letter.html.includes(LINE), s.id);
  }
});

await test("with the switch on a one-way JFK arrival gets one line, Book your ride back to the airport, linking to /book with the trip reversed, the same passengers and car class", () => {
  const on = customer("on", JFK);
  const off = customer(undefined, JFK);
  const link = "https://www.nycluxride.com/book?pickup=350%205th%20Ave%2C%20New%20York%2C%20NY%2010118&dropoff=John%20F.%20Kennedy%20(JFK)&passengers=3&class=suv&trip-type=one";
  assert.equal(rideBackLink(JFK), link);
  assert.equal(LATER.rideBack, LINE);
  const extra = `${LINE}: ${link}\n\n`;
  const at = on.text.indexOf(extra);
  assert.ok(at > 0, on.text);
  assert.equal(on.text.slice(0, at) + on.text.slice(at + extra.length), off.text, "the line is the only change in the text");
  assert.ok(on.text.slice(at + extra.length).startsWith("NYC LUX RIDE\n"), "right above the sign-off");
  const { document } = new JSDOM(on.html).window;
  const anchors = [...document.querySelectorAll("a")].filter((a) => a.textContent === LINE);
  assert.equal(anchors.length, 1);
  assert.equal(anchors[0].getAttribute("href"), link);
  assert.equal(anchors[0].parentElement.tagName, "P");
  assert.equal(new URL(link).searchParams.get("pickup"), MANHATTAN);
  assert.equal(new URL(link).searchParams.get("dropoff"), "John F. Kennedy (JFK)");
  assert.doesNotMatch(on.text, /[—–;]/, "no dash or semicolon");
  assert.equal(on.subject, off.subject);
  assert.deepEqual(owner("on", JFK), owner(undefined, JFK), "the owner letter never carries it");
});

await test("the airport is named without the arrival terminal, a private terminal keeps its name, stops are dropped and a Sprinter keeps its vehicle", () => {
  const params = (s) => Object.fromEntries(new URL(rideBackLink(s)).searchParams);
  assert.deepEqual(params(LGA), { pickup: "277 Bedford Ave, Brooklyn, NY 11211", dropoff: "LaGuardia (LGA)", passengers: "1", class: "premium", "trip-type": "one" });
  assert.deepEqual(params(EWR_STOP), { pickup: MANHATTAN, dropoff: "Newark Liberty (EWR)", passengers: "2", class: "sedan", "trip-type": "one" });
  assert.deepEqual(params(TEB), { pickup: MANHATTAN, dropoff: "Teterboro (TEB), Atlantic Aviation", passengers: "2", class: "suv", "trip-type": "one" });
  assert.deepEqual(params(SPRINTER), { pickup: MANHATTAN, dropoff: "John F. Kennedy (JFK)", passengers: "10", class: "sprinter", sprinter: "sprinter-executive", "trip-type": "one" });
  for (const s of [LGA, EWR_STOP, TEB, SPRINTER]) assert.ok(rideBackLink(s).startsWith("https://www.nycluxride.com/book?pickup="), s.id);
});

await test("a VIP First Class SUV arrival at JFK gets the line with its own car class, the link ending in &class=vip, and with the switch off no line", () => {
  const link = "https://www.nycluxride.com/book?pickup=350%205th%20Ave%2C%20New%20York%2C%20NY%2010118&dropoff=John%20F.%20Kennedy%20(JFK)&passengers=2&class=vip&trip-type=one";
  assert.deepEqual([VIP.metadata.class, VIP.amount_total], ["vip", 35000]);
  assert.equal(rideBackLink(VIP), link);
  assert.ok(customer("on", VIP).text.includes(`${LINE}: ${link}\n\n`));
  for (const letter of letters(undefined, VIP)) assert.ok(!letter.text.includes(LINE) && !letter.html.includes(LINE), letter.kind);
  assert.deepEqual(owner("on", VIP), owner(undefined, VIP));
});

await test("only one-way airport arrivals: a departure, a round trip, an hourly booking, an airport to airport ride and an address to address ride get no line even with the switch on", () => {
  for (const s of [DEPARTURE, ROUND, HOURLY, AIRPORTS, STREETS]) {
    assert.equal(rideBackLink(s), "", s.id);
    assert.deepEqual(letters("on", s), letters(undefined, s), s.id);
  }
});

await test("odd stored values never make a broken link: no passenger count or an unknown class leave those parts out, and no drop-off leaves the line out", () => {
  const edit = (s, metadata) => ({ ...s, metadata: { ...s.metadata, ...metadata } });
  assert.deepEqual(Object.fromEntries(new URL(rideBackLink(edit(JFK, { passengers: "", class: "rocket" }))).searchParams), { pickup: MANHATTAN, dropoff: "John F. Kennedy (JFK)", "trip-type": "one" });
  assert.equal(new URL(rideBackLink(edit(JFK, { passengers: "2, 1 large bag" }))).searchParams.get("passengers"), "2");
  assert.equal(rideBackLink(edit(JFK, { to_text: "" })), "");
  assert.ok(!customer("on", edit(JFK, { to_text: "" })).text.includes(LINE));
});

if (failures) {
  process.stdout.write(`\n${failures} ride back link test(s) failed\n`);
  process.exit(1);
}
process.stdout.write("\nAll ride back link tests passed\n");
process.exit(0);
