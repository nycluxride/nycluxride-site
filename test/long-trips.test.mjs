import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import { readInput, readSettings, resolveTrip, priceTrip, distanceFare, driveTime, serviceLabel, rateKey } from "../api/_trip.mjs";
import { sessionParams } from "../api/_stripe.mjs";
import { bookingLetters, bookingEvents, reminderLetter } from "../api/_mail.mjs";
import * as RATES from "../api/_rates.mjs";
import { REASONS, CANADA_SWAP, CHILD_LIMITS } from "../api/_copy.mjs";
import { POST as BOOK, GET as BOOKED } from "../api/book.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SITE = "https://www.nycluxride.com";
const ON = readSettings({ PAYMENTS_ENABLED: "true" });
const MANHATTAN = "350 5th Ave, New York, NY 10118";
const CHICAGO = "233 S Wacker Dr, Chicago, IL 60606";
const ATLANTA = "225 Baker St NW, Atlanta, GA 30313";
const LOS_ANGELES = "2800 E Observatory Rd, Los Angeles, CA 90027";
const CARS = ["suv", "premium", "vip", "first", "sedan", "electric", "sprinter"];
const SPRINTERS = Object.keys(RATES.VEHICLES).filter((key) => RATES.VEHICLES[key].cls === "sprinter");
const ME = { name: "Ana Lopez", email: "ana.lopez@example.com", phone: "+1 212 555 0100", rider: "me", reach: "phone" };
const ny = (ms) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(ms));
const SOON = ny(Date.now() + 6 * 86400000);
const BASE = { trip_type: "one", date: SOON, time: "10:00", passengers: "2", class: "suv", tip: "0", from_text: MANHATTAN, ...ME };
const report = (text) => process.stderr.write(`${text}\n`);
const logs = [];
console.error = (...args) => logs.push(args.map(String).join(" "));

let failures = 0;
let nonce = 0;
async function test(name, fn) {
  const keep = { GOOGLE_MOCK: process.env.GOOGLE_MOCK, BOOK_MOCK: process.env.BOOK_MOCK, PAYMENTS_ENABLED: process.env.PAYMENTS_ENABLED };
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    report(`  FAIL ${name}\n       ${String(err.stack || err.message).split("\n").slice(0, 12).join("\n       ")}`);
  } finally {
    for (const [k, v] of Object.entries(keep)) v === undefined ? delete process.env[k] : (process.env[k] = v);
  }
}

const mocked = () => Object.assign(process.env, { GOOGLE_MOCK: "true", BOOK_MOCK: "true", PAYMENTS_ENABLED: "true" });
const next = () => `nonce-long-trip-${String(++nonce).padStart(6, "0")}`;
const book = (fields, form = false) =>
  BOOK(new Request(`${SITE}/api/book`, { method: "POST", headers: form ? { "content-type": "application/x-www-form-urlencoded", origin: SITE } : { "content-type": "application/json", accept: "application/json", origin: SITE }, body: form ? new URLSearchParams(fields).toString() : JSON.stringify(fields) }));
const json = async (fields) => (await book({ nonce: next(), ...fields })).json();
const confirmed = async (location) => (await BOOKED(new Request(`${SITE}/api/book?${new URL(location, SITE).searchParams}`))).json();
const totals = (body) => body.classes.map((c) => [c.class, c.total_cents]);
const metadataOf = (params) => Object.fromEntries([...params].filter(([k]) => /^metadata\[/.test(k)).map(([k, v]) => [k.slice(9, -1), v]));
const stripeSum = (params) => {
  let sum = 0;
  for (let i = 0; params.has(`line_items[${i}][price_data][unit_amount]`); i++) sum += Number(params.get(`line_items[${i}][price_data][unit_amount]`)) * Number(params.get(`line_items[${i}][quantity]`));
  return sum;
};
const htmlFiles = (dir) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  if (["node_modules", "test", "scripts", "api", "assets"].includes(f)) return [];
  return statSync(p).isDirectory() ? htmlFiles(p) : p.endsWith(".html") ? [relative(ROOT, p)] : [];
});
const doc = (file) => new JSDOM(readFileSync(join(ROOT, file), "utf8")).window.document;
const squash = (s) => String(s || "").replace(/\s+/g, " ").trim();
const ldAnswers = (d) => Object.fromEntries([...d.querySelectorAll('script[type="application/ld+json"]')].flatMap((s) => [JSON.parse(s.textContent)]).flatMap((j) => j["@graph"] || [j]).flatMap((n) => n.mainEntity || []).map((q) => [q.name, q.acceptedAnswer.text]));
const visible = (d, question) => squash([...d.querySelectorAll("details")].find((x) => squash(x.querySelector("summary").textContent) === question).querySelector(".acc__body").textContent);

const allIn = (key, tenths) => {
  const rate = RATES.ALL_IN_RATES[key];
  return rate.start + Math.round((rate.near * (Math.min(tenths, 400) - 20) + rate.far * Math.max(tenths - 400, 0)) / 10);
};
const TRIPS = [
  ["Willis Tower in Chicago", CHICAGO, 7904, 760, 6842, "790.4 miles and 12 h 40 min", [["suv", 382340], ["premium", 442570], ["vip", null], ["first", 527360], ["sedan", 359680], ["electric", null], ["sprinter", 853280]], [1046227, 1046227, 1192025, 853280, 1288941, 1336973]],
  ["the Georgia Aquarium in Atlanta", ATLANTA, 8685, 795, 1724, "868.5 miles and 13 h 15 min", [["suv", 419438], ["premium", 485525], ["vip", null], ["first", 578125], ["sedan", 394825], ["electric", null], ["sprinter", 925063]], [1135544, 1135544, 1294577, 925063, 1400303, 1452721]],
  ["Griffith Observatory in Los Angeles", LOS_ANGELES, 27906, 2465, 4185, "2,790.6 miles and 41 h 5 min", [["suv", 1332435], ["premium", 1542680], ["vip", null], ["first", 1827490], ["sedan", 1259770], ["electric", null], ["sprinter", 2939674]], [3608830, 3608830, 4114421, 2939674, 4450561, 4617251]],
];

await test("DISTANCE_LIMITS and CANADA_CLASSES are gone, the long-trip and canada-class requests are gone, CANADA_SWAP_CLASSES is First Class, Electric Class and the Sprinters, and DRIVE_HOURS_FROM is the 120 minutes from which a drive reads in hours", () => {
  for (const key of ["DISTANCE_LIMITS", "CANADA_CLASSES"]) assert.equal(key in RATES, false, key);
  for (const key of ["long-trip", "canada-class"]) assert.equal(key in REASONS, false, key);
  assert.deepEqual([RATES.CANADA_SWAP_CLASSES, RATES.CANADA_PROVINCES, RATES.DRIVE_HOURS_FROM], [["first", "electric", "sprinter"], ["ON", "QC"], 120]);
  assert.equal(CANADA_SWAP, "On Canada trips, we may send a similar vehicle if this one isn't available.");
  assert.doesNotMatch(CANADA_SWAP, /[\u2013\u2014;]/);
  for (const file of ["book.html", "index.html", "locations/jfk-airport.html", "locations/laguardia-airport.html", "locations/newark-airport.html", "locations/teterboro-airport.html"]) {
    const d = doc(file);
    assert.deepEqual([d.getElementById("q-long-trip"), d.getElementById("q-canada-class"), Boolean(d.getElementById("q-outside-us")), Boolean(d.getElementById("q-canada-province"))], [null, null, true, true], file);
  }
});

await test("drive times under DRIVE_HOURS_FROM read in minutes as before, and from 120 minutes they read in hours and minutes, on the Stripe line, the confirmation, pay.js, done.js and the map caption, with the miles grouped by thousands", () => {
  assert.deepEqual([0, 43, 60, 110, 119, 120, 121, 180, 420, 526, 551, 719, 720, 721, 760, 780, 2465].map(driveTime), ["0 min", "43 min", "60 min", "110 min", "119 min", "2 h", "2 h 1 min", "3 h", "7 h", "8 h 46 min", "9 h 11 min", "11 h 59 min", "12 h", "12 h 1 min", "12 h 40 min", "13 h", "41 h 5 min"]);
  const label = (tenths, minutes, cls = "suv") => serviceLabel({ trip_type: "one", class: cls, legs: [{ from: "manhattan", to: "outside", ride: { tenths, minutes } }] });
  assert.deepEqual([label(46, 27), label(630, 119), label(631, 120), label(4913, 526), label(7904, 760, "first"), label(27906, 2465), label(12000, 720)], ["Business SUV, 4.6 miles and 27 min", "Business SUV, 63.0 miles and 119 min", "Business SUV, 63.1 miles and 2 h", "Business SUV, 491.3 miles and 8 h 46 min", "First Class, 790.4 miles and 12 h 40 min", "Business SUV, 2,790.6 miles and 41 h 5 min", "Business SUV, 1,200.0 miles and 12 h"]);
  const asset = (prefix) => readFileSync(join(ROOT, "assets", readdirSync(join(ROOT, "assets")).find((f) => f.startsWith(`${prefix}.`) && f.endsWith(".js"))), "utf8");
  const PAY = asset("pay");
  assert.ok(PAY.includes('dh=m=>m<120?m+" min":(m/60|0)+" h"+(m%60?" "+m%60+" min":""),mi=v=>v.toLocaleString("en-US",{minimumFractionDigits:1})'));
  assert.ok(PAY.includes('tx=(f=z=>mi(z.miles)+" miles, about "+dh(z.minutes)+" by car")=>'));
  assert.ok(PAY.includes('"About "+dh(m)+" after pickup":"About "+(a.slice(0,10)!=ED.value?dt(a.slice(0,10),{weekday:"short"})+" ":"")+ft(a.slice(11))'), "a drop-off on a later day names its weekday");
  const DONE = asset("done");
  assert.ok(DONE.includes('m=b.dm&&(wd(k)!=wd(0)?wd(k)+" ":"")+tm(k),dh=v=>v<120?v+" min":(v/60|0)+" h"+(v%60?" "+v%60+" min":"")') && DONE.includes("About '+dh(+b.dm)+\" after pickup"));
  assert.ok(asset("map").includes('a.miles.toLocaleString("en-US",{minimumFractionDigits:1})+" miles, about "+(a.minutes<120?a.minutes+" min":(a.minutes/60|0)+" h"+(a.minutes%60?" "+a.minutes%60+" min":""))+" by car."'));
  for (const js of [PAY, DONE]) assert.equal((js.match(/m<120|v<120/g) || []).length, 1);
  assert.equal(RATES.DRIVE_HOURS_FROM, 120, "the three assets use the same 120 minutes");
  for (const js of [PAY, DONE, asset("map")]) assert.equal((js.match(/<720\?/g) || []).length, 0);
  const run = (js, re) => new Function(`return ${js.match(re)[1]}`)();
  const clients = [run(PAY, /dh=(m=>m<120\?[^,]+?:""\))/), run(DONE, /dh=(v=>v<120\?[^,]+?:""\))/), ((f) => (m) => f({ miles: 1, minutes: m }).slice(17, -8))(run(asset("map"), /,Ue=\(g=(a=>a\.miles[^=]+?" by car\.")\)/))];
  for (const dh of clients) assert.deepEqual([43, 119, 120, 121, 420, 551, 2465].map(dh), [43, 119, 120, 121, 420, 551, 2465].map(driveTime));
});

for (const [name, to, tenths, minutes, tolls, time, normal, sprinters] of TRIPS) {
  const cars = normal;
  await test(`Midtown to ${name}, ${tenths / 10} miles and ${minutes} minutes with $${(tolls / 100).toFixed(2)} of tolls, is priced at True North minus $10 in the four True North classes and on the long-distance card in the Sprinters, with no Canada line, Electric Class is off past 400 miles with its reason, the VIP First Class SUV asks for a price, every other card pays by JSON and form post, Stripe gets line items that add up to the total and metadata within 500 characters, and the confirmation, the calendar event, the owner booking email and the ride reminder carry the trip with ${time}`, async () => {
    mocked();
    const fields = { ...BASE, to_text: to };
    const options = await json({ ...fields, action: "options" });
    assert.deepEqual([options.kind, options.reason, options.pay, options.service, options.ride.miles, options.ride.minutes], ["options", "", true, "distance", tenths / 10, minutes]);
    assert.deepEqual(totals(options), cars);
    for (const [cls, cents] of cars) if (Object.hasOwn(RATES.ALL_IN_RATES, cls)) assert.equal(cents, allIn(cls, tenths), cls);
    assert.deepEqual(options.vehicles.map((v) => [v.vehicle, v.total_cents, v.reason || ""]), SPRINTERS.map((key, i) => [key, sprinters[i], ""]));
    assert.deepEqual(options.classes.map((c) => [c.class, c.reason, c.busy || ""]), CARS.map((cls) => [cls, cls === "electric" ? "electric-range" : cls === "vip" ? "no-airport" : "", ""]));
    assert.deepEqual(options.price.lines.map((l) => l.label), ["Fare", "Service fee"], "the all-in Business SUV has the tolls inside its price");
    for (const [cls, sprinter] of [...CARS.filter((cls) => cls !== "sprinter").map((cls) => [cls, ""]), ...SPRINTERS.map((key) => ["sprinter", key])]) {
      const chosen = { ...fields, class: cls, ...(sprinter && { sprinter }) };
      const key = sprinter || rateKey(cls);
      if (cls === "electric") {
        const refused = await json(chosen);
        assert.deepEqual([refused.kind, refused.reason, refused.text], ["quote", "electric-range", REASONS["electric-range"].text], key);
        assert.match((await book({ ...chosen, nonce: next() }, true)).headers.get("location"), /^\/book#q-electric-range$/, key);
        continue;
      }
      if (cls === "vip") {
        const refused = await json(chosen);
        assert.deepEqual([refused.kind, refused.reason, refused.text], ["quote", "no-airport", REASONS["no-airport"].text], key);
        assert.match((await book({ ...chosen, nonce: next() }, true)).headers.get("location"), /^\/book#q-no-airport$/, key);
        continue;
      }
      const trip = await resolveTrip(readInput(chosen), { now: Date.now() });
      const price = priceTrip(trip, ON);
      const want = sprinter ? sprinters[SPRINTERS.indexOf(sprinter)] : cars.find(([c]) => c === cls)[1];
      if (sprinter) assert.deepEqual([price.fare, price.fee, price.tolls, price.total], [distanceFare(key, tenths, minutes), RATES.percentCents(price.fare, RATES.FEE_PERCENT), tolls, want], key);
      else assert.deepEqual([price.fare + price.fee, price.tolls, price.total], [want, 0, want], key);
      assert.ok(price.total < RATES.STRIPE_MAX_CENTS, key);
      const params = sessionParams(trip, price, "48213592", ON, Date.now(), SITE);
      const metadata = metadataOf(params);
      assert.deepEqual([stripeSum(params), Number(metadata.total_cents), metadata.miles, metadata.minutes], [price.total, price.total, (tenths / 10).toFixed(1), String(minutes)], key);
      assert.ok(Object.values(metadata).every((v) => [...v].length <= 500) && Object.keys(metadata).length <= 50, key);
      assert.ok(params.get("line_items[0][price_data][product_data][description]").startsWith(`${sprinter ? RATES.VEHICLES[sprinter].name : RATES.CLASSES[cls].name}, ${time}. Reference 48213592.`), params.get("line_items[0][price_data][product_data][description]"));
      assert.ok(!params.get("custom_text[submit][message]").includes(CANADA_SWAP), key);
      const paid = await json(chosen);
      assert.equal(paid.kind, "pay", key);
      const done = await confirmed(paid.url);
      assert.deepEqual([done.payment_status, done.total_cents, done.lines.reduce((sum, l) => sum + l.cents, 0), done.summary.endsWith(`${sprinter ? RATES.VEHICLES[sprinter].name : RATES.CLASSES[cls].name}, ${time}.`), done.notes.includes(CANADA_SWAP)], ["paid", want, want, true, false], `${key}: ${done.summary}`);
      assert.match((await book({ ...chosen, nonce: next() }, true)).headers.get("location"), /^\/booking-confirmed\?session_id=cs_mock_/, key);
      if (cls !== "suv" && sprinter !== "sprinter-white-limo") continue;
      const session = { id: `cs_test_long_${key}`, payment_status: "paid", status: "complete", amount_total: price.total, currency: "usd", created: Math.floor(Date.now() / 1000), metadata, customer_details: { email: ME.email, name: ME.name, phone: ME.phone }, custom_text: { submit: { message: params.get("custom_text[submit][message]") } } };
      const [event] = bookingEvents(session);
      assert.equal(Date.parse(event.end.dateTime) - Date.parse(event.start.dateTime), minutes * 60000, `${key}: the calendar event lasts the drive`);
      assert.match(event.summary, /: 350 5th Ave to /);
      const letters = bookingLetters(session, { owners: ["owner@example.com"] });
      assert.deepEqual(letters.map((l) => l.kind), ["customer", "owner"]);
      for (const letter of letters) {
        assert.ok(letter.text.includes(`${time}.`) === (letter.kind === "owner") && letter.text.includes(`Drop-off: ${to}`), `${key} ${letter.kind}: the receipt summary with the miles and drive time is in the owner email, the rider email states the trip once`);
        assert.ok(letter.text.includes(`Paid: $${(price.total / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })}`), `${key} ${letter.kind}`);
        assert.ok(!letter.text.includes(CANADA_SWAP), `${key} ${letter.kind}`);
      }
      const reminder = reminderLetter(session, ["a"]);
      assert.ok(reminder.text.includes(`Drop-off: ${to}`) && reminder.text.includes("Pickup: 350 5th Ave, New York, NY 10118"), key);
    }
    const round = await json({ ...fields, return: "1", return_date: ny(Date.now() + 9 * 86400000), return_time: "10:00", action: "options" });
    assert.deepEqual([round.kind, round.reason, round.pay, round.classes.every((c) => Number.isInteger(c.total_cents) === (c.class !== "electric" && c.class !== "vip"))], ["options", "", true, true], "the round trip is priced too, Electric Class and the VIP First Class SUV off");
    assert.equal(round.classes.find((c) => c.class === "vip").reason, "no-airport");
  });
}

await test("a Canada trip carries CANADA_SWAP into both booking emails for First Class and the Sprinters, and the Business SUV gets none", async () => {
  mocked();
  const fields = { ...BASE, from_text: "John F. Kennedy (JFK), Terminal 4", from_id: "jfk-t4", to_text: "CN Tower, 290 Bremner Blvd, Toronto, ON M5V 3L9" };
  for (const [cls, sprinter, has] of [["first", "", true], ["sprinter", "sprinter-limo", true], ["suv", "", false]]) {
    const trip = await resolveTrip(readInput({ ...fields, class: cls, ...(sprinter && { sprinter }) }), { now: Date.now() });
    const price = priceTrip(trip, ON);
    const params = sessionParams(trip, price, "48213592", ON, Date.now(), SITE);
    const session = { id: `cs_test_canada_${cls}`, payment_status: "paid", status: "complete", amount_total: price.total, currency: "usd", created: Math.floor(Date.now() / 1000), metadata: metadataOf(params), customer_details: { email: ME.email, name: ME.name, phone: ME.phone }, custom_text: { submit: { message: params.get("custom_text[submit][message]") } } };
    for (const letter of bookingLetters(session, { owners: ["owner@example.com"] })) assert.equal(letter.text.includes(CANADA_SWAP), has, `${cls} ${letter.kind}`);
    assert.ok(price.lines.every((l) => l.cents > 0) && metadataOf(params).miles === "512.1", cls);
  }
});

await test("the pages say long trips have no distance limit and book online, we drive to Toronto, Montreal and the rest of Ontario and Quebec with Electric Class under 400 miles, the 24/7 last-minute promise stays with the Executive Sedan, Business SUV and Business Premium SUV, no page or JSON-LD names a 500 mile limit or promises any place by road, and each FAQ answer in JSON-LD equals its visible text", () => {
  const limit = /\b500[- ]miles?\b|500<\/span> miles|up to 500\b|500-mile/i;
  const hits = [];
  for (const file of htmlFiles(ROOT)) {
    const d = doc(file);
    const text = [d.body.textContent, ...[...d.querySelectorAll("meta[content]")].map((m) => m.getAttribute("content")), ...[...d.querySelectorAll('script[type="application/ld+json"]')].map((s) => s.textContent)].join(" ").replace(/\s+/g, " ");
    if (limit.test(text.replace(/1,500 miles/g, ""))) hits.push(file);
    if (/Executive Sedan, Business SUV (and|or) Business Premium SUV, for example to Toronto/.test(text) || /For Canada, choose an/.test(text)) hits.push(`${file}: three cars`);
    if (/\b(any (city|place|other place|trip)|anywhere( else)?) by road\b/i.test(text)) hits.push(`${file}: any place by road`);
  }
  assert.deepEqual(hits, []);
  const ld = doc("long-distance-car-service.html");
  const service = [...ld.querySelectorAll('script[type="application/ld+json"]')].flatMap((s) => JSON.parse(s.textContent)["@graph"] || []).find((n) => n["@type"] === "Service");
  assert.equal(service.description, "Chauffeured car service from New York City with no distance limit, Toronto and Montreal included, with the price shown when you book.");
  assert.equal(ld.querySelector('meta[name="description"]').getAttribute("content"), "Car service from New York to any city in the US, Ontario or Quebec, with no distance limit. Boston, DC, Toronto and more. See the price and book online.");
  assert.equal(squash(ld.querySelector(".facts--lead div dd").textContent), "No distance limit, Toronto and Montreal included, booked online.");
  const far = "As far as you need, with no distance limit. Boston, Washington, North Carolina, Michigan, Toronto and Montreal all book online.";
  assert.deepEqual([visible(ld, "How far will you drive?"), ldAnswers(ld)["How far will you drive?"]], [far, far]);
  const canada = "We drive to Toronto, Montreal and the rest of Ontario and Quebec. Electric Class takes trips under 400 miles. You see the price when you book, and you can pay online. We drive to Canada 24/7 in the Executive Sedan, Business SUV and Business Premium SUV. For a last-minute call, a car can be with you within an hour.";
  assert.equal(squash(ld.getElementById("canada").nextElementSibling.textContent), canada);
  const faq = doc("faq.html");
  assert.deepEqual([visible(faq, "Do you drive to Canada?"), ldAnswers(faq)["Do you drive to Canada?"]], [`Yes. ${canada}`, `Yes. ${canada}`]);
  const rates = [...doc("rates.html").querySelectorAll("#quotes dt")].find((dt) => dt.textContent === "Canada").nextElementSibling;
  assert.equal(squash(rates.textContent), "We drive to Canada, to Toronto, Montreal and the rest of Ontario and Quebec. Electric Class takes trips under 400 miles. Canada trips run 24/7 in the Executive Sedan, Business SUV and Business Premium SUV, with a car within an hour for a last-minute call. The price shows when you book and you can pay online");
  assert.ok(squash(doc("rates.html").getElementById("distance").textContent).includes("For other one-way trips at any distance, you see the total before you pay"));
  assert.ok(squash(doc("services.html").body.textContent).includes("We drive one way from New York City to cities near and far, like Philadelphia, Boston, Washington and Toronto, with no distance limit."));
  assert.ok(squash(doc("services.html").body.textContent).includes("DistanceNo limit, booked online"));
  assert.ok(squash(doc("locations.html").body.textContent).includes("We drive from New York City anywhere in the United States, Ontario or Quebec, with no distance limit, one way or with the return on the same booking."));
  for (const [file, q, a] of [["pet-friendly-car-service-nyc.html", "Can my dog come to Boston or DC?", "Yes. Both book online, like any trip in the US, Ontario or Quebec. Your dog rides with you door to door, with no weight limit like the one on the train."], ["sprinter-van-service-nyc.html", "Can it go to Boston or the Hamptons?", "Yes. Both book online, like any trip in the US, Ontario or Quebec. Boston is about 4 hours 30 minutes from Midtown with light traffic, and Southampton close to 2 hours 10 minutes."]]) {
    const d = doc(file);
    assert.deepEqual([visible(d, q), ldAnswers(d)[q]], [a, a], file);
  }
  assert.ok(squash(doc("sprinter-van-service-nyc.html").body.textContent).includes("A Sprinter can go anywhere in the US, Ontario or Quebec, with no distance limit, booked online with up to 2 stops on the way."));
  for (const [file, fact] of [["locations/bradley-airport.html", "Trips from New York to any city in the US, Ontario or Quebec, with no distance limit."], ["long-distance-car-service/nyc-to-washington-dc.html", "Trips with no distance limit, and the distance and drive time for each city."], ["long-distance-car-service/nyc-to-philadelphia.html", "Boston, Washington, Atlantic City and other trips, with no distance limit."]]) {
    assert.ok([...doc(file).querySelectorAll(".loc-card__fact")].some((p) => squash(p.textContent) === fact), file);
  }
  for (const d of [faq, ld, doc("pet-friendly-car-service-nyc.html"), doc("sprinter-van-service-nyc.html")]) {
    for (const [q, a] of Object.entries(ldAnswers(d))) assert.equal(visible(d, q), a, q);
  }
});

await test("the FAQ answer Do children count as passengers? says plainly that children count, that a Business SUV or Business Premium SUV takes up to 6 passengers with the children included and bags as in the linked passengers and bags answer, and keeps the child seat limits, visible and in JSON-LD", () => {
  const faq = doc("faq.html");
  const want = `Yes. Count children and infants as passengers when you book. A ${RATES.CLASSES.suv.name} or ${RATES.CLASSES.premium.name} takes up to ${RATES.CLASSES.suv.seats} passengers, children included. The bag limits are in passengers and bags per class. ${CHILD_LIMITS.sedan} ${CHILD_LIMITS.suv}`;
  assert.deepEqual([visible(faq, "Do children count as passengers?"), ldAnswers(faq)["Do children count as passengers?"]], [want, want]);
  assert.deepEqual([RATES.CLASSES.suv.seats, RATES.CLASSES.premium.seats, RATES.SEATS_BY_PASSENGERS], [6, 6, { 1: 3, 2: 3, 3: 3, 4: 3, 5: 3, 6: 0 }]);
  assert.equal(faq.getElementById("q-children-passengers").previousElementSibling.id, "q-child-seats");
  assert.deepEqual([...faq.querySelectorAll("#q-children-passengers a")].map((a) => [a.getAttribute("href"), a.textContent]), [["#q-passengers-and-bags", "passengers and bags per class"]]);
  assert.equal(faq.querySelector("#q-passengers-and-bags summary").textContent, "How many passengers and bags fit in each class?");
  assert.equal(faq.getElementById("q-children-passengers").dataset.k.split(" ").includes("luggage"), true);
  assert.equal(faq.getElementById("q-child-seats").previousElementSibling.id, "q-passengers-and-bags");
  assert.doesNotMatch(want, /[\u2013\u2014;]/);
});

if (failures) {
  report(`\n${failures} long trip test(s) failed`);
  process.exit(1);
}
console.log("\nAll long trip tests passed");
process.exit(0);
