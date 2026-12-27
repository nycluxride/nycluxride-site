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
const { trackToken, trackLink, TRACK_TOKEN, carToken, carLink, CAR_TOKEN } = await import("../api/_tracking.mjs");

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
  on: "During your ride, you and dispatch can see where your car is.",
  off: "Tracking is off for this booking.",
  turnOff: "Turn off tracking",
  turnOn: "Turn on tracking",
  closed: "This booking is closed, so tracking can't change.",
  unknown: "We can't find this booking. Call or WhatsApp us.",
  limit: "To change tracking again, call or WhatsApp us.",
  failed: "That didn't work. Try again.",
  mail: "Live tracking is on. During your ride, you and dispatch can see where your car is.",
  mailLink: "Turn off tracking",
  car: "Track your driver",
  carPage: "Track your driver for trip {ref}",
  wait: "Your car shows here when your driver is on the way.",
  onTheWay: "{name} is on the way to the pickup.",
  arrived: "{name} is at the pickup.",
  onboard: "Ride in progress with {name}.",
  seen: "Updated {time}.",
  old: "The car may have moved since.",
  none: "The car's location isn't available right now.",
  over: "This trip is over.",
  shut: "This booking is closed.",
  mapAlt: "Map with your car's last location",
  noName: "your driver",
  manual: "Dispatch can see your car during the ride. To turn this off, reply or call us.",
};

await test("TRACKING in _copy.mjs is the contract's rider copy word for word, each a few short plain words with no em dash, en dash or semicolon", () => {
  assert.deepEqual(TRACKING, COPY);
  for (const value of Object.values(TRACKING)) {
    assert.doesNotMatch(value, /[—–;]/, value);
    assert.ok(value.split(/\s+/).length <= 16, value);
  }
});

await test("sessionBody of a paid booking gives tracking and car, the two tokens of its reference and session from _tracking.mjs, and an unpaid one gives neither", async () => {
  const paid = await pay(TRIP);
  assert.equal(paid.kind, "pay");
  const id = new URL(paid.url, LOCAL).searchParams.get("session_id");
  const body = await read(id);
  assert.equal(body.payment_status, "paid");
  assert.equal(body.tracking, trackToken(body.ref, id));
  assert.match(body.tracking, TRACK_TOKEN);
  assert.equal(body.tracking.split(".")[1], body.ref);
  assert.equal(body.car, carToken(body.ref, id));
  assert.match(body.car, CAR_TOKEN);
  assert.equal(body.car.split(".")[1], body.ref);
  const unknown = await read("cs_mock_99999999");
  assert.equal(unknown.tracking, undefined);
  assert.equal(unknown.car, undefined);
});

const SESSION = { id: "cs_test_trackPageSession00000001", object: "checkout.session", status: "complete", payment_status: "paid", amount_total: 42550, currency: "usd", livemode: false, created: 1796000000, client_reference_id: "48213590", customer_details: { email: "pat.rider@example.com", name: "Pat Rider" }, metadata: { ref: "48213590", service: "airport", direction: "from-airport", airport: "jfk", class: "suv", from_text: "John F. Kennedy (JFK)", to_text: "350 5th Ave, New York, NY 10118", zones: "from jfk, to manhattan", places: "from jfk", date: day(10), time: "10:00", return_date: day(12), return_time: "18:00", return_ride: "15379 1845 1276 2307 0 0 ff", passengers: "2", meet: "0", tip_percent: "15", legs: "2", fare_cents: "30758", tax_cents: "3690", tolls_cents: "2552", tip_cents: "4614", total_cents: "41614", rider: "me", name: "Pat Rider", email: "pat.rider@example.com", phone: "+1 212 555 0123", reach: "phone" } };
const literal = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const oneList = (html) => {
  const lists = [...html.matchAll(/<ul[^>]*>([\s\S]*?)<\/ul>/g)].map((m) => m[1]).filter((list) => /[?&](?:car|tracking)=/.test(list));
  assert.equal(lists.length, 1, "one list holds both links");
  return lists[0];
};
const SETTINGS = { owners: ["owner@example.com"], from: { name: "NYC LUX RIDE", address: "info@nycluxride.com" } };

await test("the rider confirmation email adds TRACKING.mail and one list, Track your driver to /booking-confirmed?car=<token> before Turn off tracking to /booking-confirmed?tracking=<token>, right after the trip rows, once in the text and once in the HTML, and the owner email, the plain reminders, the change email and a booking with no valid reference carry none of it", async () => {
  const link = trackLink("48213590", SESSION.id);
  assert.equal(link, `https://www.nycluxride.com/booking-confirmed?tracking=${trackToken("48213590", SESSION.id)}`);
  const car = carLink("48213590", SESSION.id);
  assert.equal(car, `https://www.nycluxride.com/booking-confirmed?car=${carToken("48213590", SESSION.id)}`);
  const [customer, owner] = MAIL.bookingLetters(SESSION, SETTINGS, 1796000000000);
  const rows = customer.text.indexOf("\nYour trip\n");
  const after = customer.text.indexOf("\n\n", rows) + 2;
  const block = `${COPY.mail}\n\n${COPY.car}: ${car}\n${COPY.mailLink}: ${link}\n\n`;
  assert.equal(block.split("\n")[2], `Track your driver: ${car}`);
  assert.equal(customer.text.slice(after, after + block.length), block);
  assert.equal(customer.text.split(COPY.mail).length, 2);
  assert.equal(customer.html.split(`>${COPY.mail}</p>`).length, 2);
  assert.equal(customer.html.split(`<a href="${link}"`).length, 2);
  assert.equal(customer.html.split(`<a href="${car}"`).length, 2);
  assert.match(oneList(customer.html), new RegExp(`^<li[^>]*><a href="${literal(car)}"[^>]*>Track your driver</a></li><li[^>]*><a href="${literal(link)}"[^>]*>Turn off tracking</a></li>$`));
  assert.ok(customer.html.indexOf(`>${COPY.mail}</p>`) > customer.html.indexOf(">Your trip</h2>") && customer.html.indexOf(`>${COPY.mail}</p>`) < customer.html.indexOf(">Your payment</h2>"));
  const others = [owner, MAIL.reminderLetter(SESSION, ["a"]), MAIL.reminderLetter(SESSION, ["b"]), MAIL.changeLetter(SESSION, ["a", "b"], "changed.x")];
  for (const letter of others) for (const part of [COPY.mail, "tracking=", COPY.mailLink, "car=", COPY.car]) assert.ok(!letter.text.includes(part) && !letter.html.includes(part), `${letter.kind} ${part}`);
  const [noRef] = MAIL.bookingLetters({ ...SESSION, client_reference_id: "", metadata: { ...SESSION.metadata, ref: "123" } }, SETTINGS, 1796000000000);
  assert.ok(!noRef.text.includes(COPY.mail) && !noRef.html.includes("tracking=") && !noRef.html.includes("car="));
});

await test("reminderLetter adds the confirmation email's block right after the trip rows and before the help line when it is told that tracking is on, and stays byte equal to a plain reminder without it, for either leg and for a booking with no valid reference", () => {
  const [link, car] = [trackLink("48213590", SESSION.id), carLink("48213590", SESSION.id)];
  const block = `${COPY.mail}\n\n${COPY.car}: ${car}\n${COPY.mailLink}: ${link}\n\n`;
  for (const legs of [["a"], ["b"], ["a", "b"]]) {
    const plain = MAIL.reminderLetter(SESSION, legs);
    assert.deepEqual(MAIL.reminderLetter(SESSION, legs, false), plain);
    const told = MAIL.reminderLetter(SESSION, legs, true);
    assert.deepEqual({ ...told, text: "", html: "" }, { ...plain, text: "", html: "" });
    const at = told.text.indexOf(COPY.mail);
    assert.equal(told.text.slice(at, at + block.length), block);
    assert.equal(told.text.slice(0, at) + told.text.slice(at + block.length), plain.text, "the rest of the text");
    assert.equal(at, told.text.indexOf("\n\n", told.text.indexOf("\nYour trip\n") + 1) + 2, "right after the trip rows");
    assert.ok(told.text.slice(at + block.length).startsWith("Call +1 (646) 775-0556 or message us on WhatsApp."), told.text.slice(at + block.length, at + block.length + 80));
    assert.equal(told.html.split(`>${COPY.mail}</p>`).length, 2);
    assert.match(oneList(told.html), new RegExp(`^<li[^>]*><a href="${literal(car)}"[^>]*>Track your driver</a></li><li[^>]*><a href="${literal(link)}"[^>]*>Turn off tracking</a></li>$`));
    const lines = told.html.split("\n");
    const from = lines.findIndex((line) => line.includes(`>${COPY.mail}</p>`));
    assert.equal([...lines.slice(0, from), ...lines.slice(from + 2)].join("\n"), plain.html, "the rest of the HTML");
  }
  const noRef = { ...SESSION, client_reference_id: "", metadata: { ...SESSION.metadata, ref: "123" } };
  assert.deepEqual(MAIL.reminderLetter(noRef, ["a"], true), MAIL.reminderLetter(noRef, ["a"]));
});

const ASSETS = new URL("../assets/", import.meta.url);
const doneFile = readdirSync(ASSETS).find((name) => /^done\.[A-Za-z0-9_-]{8}\.js$/.test(name));
const done = readFileSync(new URL(doneFile, ASSETS), "utf8");

await test("done.js holds every TRACKING string exactly once as a literal apart from the three only the emails and texts use, calls the rider-tracking and rider-car ops on /api/portal with their tokens, reads both from the session answer and the query, keeps the tokens out of the address and marks the view in the history state", () => {
  for (const [key, value] of Object.entries(COPY)) {
    if (["mail", "mailLink", "manual"].includes(key)) {
      if (key !== "mailLink") assert.ok(!done.includes(value), key);
      continue;
    }
    assert.equal(done.split(JSON.stringify(value)).length, 2, `${key}: ${value}`);
  }
  assert.ok(done.includes('"rider-tracking"'), "the op");
  assert.ok(done.includes('"rider-car"'), "the car op");
  assert.ok(done.includes('"/api/portal"'), "the existing endpoint");
  assert.ok(/[?&]tracking=|get\("tracking"\)/.test(done), "the email link mode");
  assert.ok(done.includes('get("car")'), "the car link");
  assert.ok(done.includes("replaceState"), "the address is cleaned");
  assert.ok(done.includes("history.state"), "a reload keeps the view");
});

await test("the confirmation page names the regions of the tracking state and of the car with role status, holds its first line, the car and the time and the map under them, and keeps the receipt free of the tokens", () => {
  const page = readFileSync(new URL("../booking-confirmed.html", import.meta.url), "utf8");
  assert.ok(page.includes('id="cf-track"'), "the block holder");
  assert.match(page, /id="cf-track-s"[^>]*role="status"|role="status"[^>]*id="cf-track-s"/);
  assert.ok(!page.includes("tracking="));
  assert.ok(!page.includes("car="));
  assert.match(page, /<p id="cf-track-t"><\/p><a class="btn btn--sm" id="cf-track-a" hidden><\/a><button class="btn btn--ghost btn--sm" id="cf-track-b"/);
  assert.ok(page.includes('<section class="bk-car" id="cf-car" hidden><div id="cf-car-l"><p id="cf-car-t"></p><div><p id="cf-car-c"></p><p id="cf-car-w"></p></div></div><div class="bk-car__map" id="cf-car-m"></div><p class="sr-only" id="cf-car-s" role="status"></p></section>'), "the car block");
});

console.error = quiet;
if (failures) {
  console.error(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log("\nAll track-page tests passed");
process.exit(0);
