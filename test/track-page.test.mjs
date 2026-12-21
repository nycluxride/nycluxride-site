import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

Object.assign(process.env, { GOOGLE_MOCK: "true", PAYMENTS_ENABLED: "true", BOOK_MOCK: "true", BOOKING_REF_SECRET: "track-ref-secret-0123456789abcdef", PLACE_TICKET_SECRET: "track-ticket-secret-0123456789abcdef" });
for (const name of ["PRICES_LIVE", "DISCOUNT_CODES", "CODES_MOCK", "SUPABASE_URL", "STRIPE_SECRET_KEY", "RIDE_BACK_LINK", "VERCEL_ENV"]) delete process.env[name];
globalThis.fetch = async (url) => {
  throw new Error(`no network in this test: ${url}`);
};
const quiet = console.error;
console.error = (...args) => {
  if (!/^(route-tolls|prices-|mail-|calendar-|sms-)/.test(String(args[0]))) quiet(...args);
};

const BOOK = await import("../api/book.mjs");
const MAIL = await import("../api/_mail.mjs");
const { TRACKING } = await import("../api/_copy.mjs");
const { trackToken, trackLink, TRACK_TOKEN } = await import("../api/_tracking.mjs");

let failures = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    quiet(`  FAIL ${name}\n       ${String(err.message).split("\n").slice(0, 12).join("\n       ")}`);
  }
}

const LOCAL = "http://127.0.0.1:4173";
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const TRIP = { trip_type: "return", from_text: "John F. Kennedy (JFK)", from_id: "jfk", to_text: "350 5th Ave, New York, NY 10118", date: day(10), time: "10:00", return_date: day(12), return_time: "18:00", passengers: "2", class: "suv", tip: "15", name: "Pat Rider", email: "pat.rider@example.com", phone: "2125550123" };
let n = 0;
async function pay(fields) {
  n += 1;
  const res = await BOOK.POST(new Request(`${LOCAL}/api/book`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json", origin: LOCAL, "x-real-ip": `10.7.0.${n}` }, body: JSON.stringify({ ...fields, action: "pay", nonce: `nonce-track-${String(n).padStart(10, "0")}` }) }));
  return res.json();
}
async function read(id) {
  const res = await BOOK.GET(new Request(`${LOCAL}/api/book?session_id=${id}`, { headers: { accept: "application/json", "sec-fetch-site": "same-origin" } }));
  return res.json();
}

const COPY = {
  title: "Car location",
  page: "Car location for trip {ref}",
  on: "During your ride, dispatch can see where your car is.",
  off: "Tracking is off for this booking.",
  turnOff: "Turn off tracking",
  turnOn: "Turn on tracking",
  closed: "This booking is closed, so tracking can't change.",
  unknown: "We can't find this booking. Call or WhatsApp us.",
  limit: "To change tracking again, call or WhatsApp us.",
  failed: "That didn't work. Try again.",
  mail: "During your ride, dispatch can see where your car is. You can turn this off.",
  mailLink: "Turn off tracking",
};

await test("TRACKING in _copy.mjs is the contract's rider copy word for word, each a few short plain words with no em dash, en dash or semicolon", () => {
  assert.deepEqual(TRACKING, COPY);
  for (const value of Object.values(TRACKING)) {
    assert.doesNotMatch(value, /[—–;]/, value);
    assert.ok(value.split(/\s+/).length <= 16, value);
  }
});

await test("sessionBody of a paid booking gives tracking, the token of its reference and session from _tracking.mjs, and an unpaid one gives none", async () => {
  const paid = await pay(TRIP);
  assert.equal(paid.kind, "pay");
  const id = new URL(paid.url, LOCAL).searchParams.get("session_id");
  const body = await read(id);
  assert.equal(body.payment_status, "paid");
  assert.equal(body.tracking, trackToken(body.ref, id));
  assert.match(body.tracking, TRACK_TOKEN);
  assert.equal(body.tracking.split(".")[1], body.ref);
  const unknown = await read("cs_mock_99999999");
  assert.equal(unknown.tracking, undefined);
});

const SESSION = { id: "cs_test_trackPageSession00000001", object: "checkout.session", status: "complete", payment_status: "paid", amount_total: 42550, currency: "usd", livemode: false, created: 1796000000, client_reference_id: "48213590", customer_details: { email: "pat.rider@example.com", name: "Pat Rider" }, metadata: { ref: "48213590", service: "airport", direction: "from-airport", airport: "jfk", class: "suv", from_text: "John F. Kennedy (JFK)", to_text: "350 5th Ave, New York, NY 10118", zones: "from jfk, to manhattan", places: "from jfk", date: day(10), time: "10:00", return_date: day(12), return_time: "18:00", return_ride: "15379 1845 1276 2307 0 0 ff", passengers: "2", meet: "0", tip_percent: "15", legs: "2", fare_cents: "30758", tax_cents: "3690", tolls_cents: "2552", tip_cents: "4614", total_cents: "41614", rider: "me", name: "Pat Rider", email: "pat.rider@example.com", phone: "+1 212 555 0123", reach: "phone" } };
const SETTINGS = { owners: ["owner@example.com"], from: { name: "NYC LUX RIDE", address: "info@nycluxride.com" } };

await test("the rider confirmation email adds TRACKING.mail and a Turn off tracking link to /booking-confirmed?tracking=<token> right after the trip rows, once in the text and once in the HTML, and the owner email, the reminders, the change email and a booking with no valid reference carry neither", async () => {
  const link = trackLink("48213590", SESSION.id);
  assert.equal(link, `https://www.nycluxride.com/booking-confirmed?tracking=${trackToken("48213590", SESSION.id)}`);
  const [customer, owner] = MAIL.bookingLetters(SESSION, SETTINGS, 1796000000000);
  const rows = customer.text.indexOf("\nYour trip\n");
  const after = customer.text.indexOf("\n\n", rows) + 2;
  assert.equal(customer.text.slice(after, after + COPY.mail.length + link.length + COPY.mailLink.length + 6), `${COPY.mail}\n\n${COPY.mailLink}: ${link}\n\n`);
  assert.equal(customer.text.split(COPY.mail).length, 2);
  assert.equal(customer.html.split(`>${COPY.mail}</p>`).length, 2);
  assert.equal(customer.html.split(`<a href="${link}"`).length, 2);
  assert.ok(customer.html.indexOf(`>${COPY.mail}</p>`) > customer.html.indexOf(">Your trip</h2>") && customer.html.indexOf(`>${COPY.mail}</p>`) < customer.html.indexOf(">Your payment</h2>"));
  const others = [owner, MAIL.reminderLetter(SESSION, ["a"]), MAIL.reminderLetter(SESSION, ["b"]), MAIL.changeLetter(SESSION, ["a", "b"], "changed.x")];
  for (const letter of others) for (const part of [COPY.mail, "tracking=", COPY.mailLink]) assert.ok(!letter.text.includes(part) && !letter.html.includes(part), `${letter.kind} ${part}`);
  const [noRef] = MAIL.bookingLetters({ ...SESSION, client_reference_id: "", metadata: { ...SESSION.metadata, ref: "123" } }, SETTINGS, 1796000000000);
  assert.ok(!noRef.text.includes(COPY.mail) && !noRef.html.includes("tracking="));
});

const ASSETS = new URL("../assets/", import.meta.url);
const doneFile = readdirSync(ASSETS).find((name) => /^done\.[A-Za-z0-9_-]{8}\.js$/.test(name));
const done = readFileSync(new URL(doneFile, ASSETS), "utf8");

await test("done.js holds every TRACKING string exactly once as a literal, calls the rider-tracking op on /api/portal with the token, reads tracking from the session answer and the tracking query, and keeps the token out of the address", () => {
  for (const [key, value] of Object.entries(COPY)) {
    if (key === "mail" || key === "mailLink") continue;
    assert.equal(done.split(JSON.stringify(value)).length, 2, `${key}: ${value}`);
  }
  assert.ok(done.includes('"rider-tracking"'), "the op");
  assert.ok(done.includes('"/api/portal"'), "the existing endpoint");
  assert.ok(/[?&]tracking=|get\("tracking"\)/.test(done), "the email link mode");
  assert.ok(done.includes("replaceState"), "the address is cleaned");
});

await test("the confirmation page names the block's region for the tracking state with role status and keeps the receipt free of the token", () => {
  const page = readFileSync(new URL("../booking-confirmed.html", import.meta.url), "utf8");
  assert.ok(page.includes('id="cf-track"'), "the block holder");
  assert.match(page, /id="cf-track-s"[^>]*role="status"|role="status"[^>]*id="cf-track-s"/);
  assert.ok(!page.includes("tracking="));
});

console.error = quiet;
if (failures) {
  console.error(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log("\nAll track-page tests passed");
process.exit(0);
