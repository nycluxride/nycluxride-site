import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";

const KEY = ["rk", "test", "51NlrFakeKeyUsedOnlyInTests"].join("_");
Object.assign(process.env, { GOOGLE_MOCK: "true", PAYMENTS_ENABLED: "true", STRIPE_SECRET_KEY: KEY, BOOKING_REF_SECRET: "meet-ref-secret-0123456789abcdef", PLACE_TICKET_SECRET: "meet-ticket-secret-0123456789abcdef" });
for (const k of ["PRICES_LIVE", "DISCOUNT_CODES", "BOOK_MOCK", "SUPABASE_URL"]) delete process.env[k];

const sent = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (!u.startsWith("https://api.stripe.com/v1/checkout/sessions")) throw new Error(`no network in this test: ${u}`);
  const form = new URLSearchParams(init.body);
  let total = 0;
  for (let i = 0; form.has(`line_items[${i}][quantity]`); i++) total += Number(form.get(`line_items[${i}][quantity]`)) * Number(form.get(`line_items[${i}][price_data][unit_amount]`));
  sent.push(form);
  return new Response(JSON.stringify({ id: "cs_test_meet0000000000000001", object: "checkout.session", url: "https://checkout.stripe.com/c/pay/cs_test_meet0000000000000001", amount_total: total }), { status: 200 });
};
const quiet = console.error;
console.error = (...args) => {
  if (!/^(route-tolls|prices-)/.test(String(args[0]))) quiet(...args);
};

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const R = await import("../api/_rates.mjs");
const { POST } = await import("../api/book.mjs");
const T = await import("../api/_trip.mjs");
const M = await import("../api/_mail.mjs");
const { MEET_AND_GREET, MEET_AND_GREET_SPRINTER, meetCents, CLASSES, VEHICLES } = R;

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

const LOCAL = "http://127.0.0.1:4173";
const day = (n) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + n * 86400000));
const MAN = "1535 Broadway, New York, NY 10036";
const SPRINTERS = Object.keys(VEHICLES).filter((k) => VEHICLES[k].cls === "sprinter");
const CARS = Object.keys(CLASSES).filter((c) => c !== "sprinter");
const CHOICES = [...CARS.map((cls) => ({ class: cls })), ...SPRINTERS.map((v) => ({ class: "sprinter", sprinter: v }))];
const SHAPES = {
  "one way": { trip_type: "one", from_text: "John F. Kennedy (JFK), Terminal 4", from_id: "jfk-t4", to_text: MAN, flight: "DL 401" },
  "round trip": { trip_type: "one", from_text: "John F. Kennedy (JFK), Terminal 4", from_id: "jfk-t4", to_text: MAN, flight: "DL 401", return: "1", return_date: day(7), return_time: "18:00", return_flight: "DL 402" },
  hourly: { trip_type: "hour", from_text: "John F. Kennedy (JFK), Terminal 4", from_id: "jfk-t4", hours: "5", flight: "DL 401" },
};
const vehicleOf = (choice) => (choice.class === "sprinter" ? choice.sprinter : R.CLASS_DEFAULT_VEHICLE[choice.class]);
let n = 0;
async function call(fields) {
  n += 1;
  const body = { passengers: "2", time: "10:00", date: day(5), name: "Pat Rider", email: "pat.rider@example.com", phone: "2125550123", tip: "0", nonce: `nonce-meet-${String(n).padStart(12, "0")}`, ...fields };
  const before = sent.length;
  const res = await POST(new Request(`${LOCAL}/api/book`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json", origin: LOCAL, "x-real-ip": `10.9.${(n >> 8) % 250}.${n % 250}` }, body: JSON.stringify(body) }));
  return { answer: await res.json(), form: sent.length > before ? sent[before] : null };
}
const shape = (name, choice, meet) => ({ ...SHAPES[name], ...choice, ...(name === "hourly" && { vehicle: vehicleOf(choice) }), meet: meet ? "1" : "" });
const items = (form) => {
  const out = [];
  for (let i = 0; form.has(`line_items[${i}][quantity]`); i++) out.push([form.get(`line_items[${i}][price_data][product_data][name]`), Number(form.get(`line_items[${i}][price_data][unit_amount]`)) * Number(form.get(`line_items[${i}][quantity]`))]);
  return out;
};
const meta = (form) => Object.fromEntries([...form].filter(([k]) => k.startsWith("metadata[")).map(([k, v]) => [k.slice(9, -1), v]));

await test("MEET_AND_GREET_SPRINTER is $80 beside the $25 MEET_AND_GREET, and meetCents gives $80 for the Luxury Sprinter class and $25 for every other class", () => {
  assert.deepEqual([MEET_AND_GREET, MEET_AND_GREET_SPRINTER], [2500, 8000]);
  assert.deepEqual(Object.keys(CLASSES).map((cls) => [cls, meetCents(cls)]), Object.keys(CLASSES).map((cls) => [cls, cls === "sprinter" ? 8000 : 2500]));
});

await test("inside pickup costs $80 in each of the five Sprinters and $25 in every other car, one way, round trip and by the hour from an airport: the options answer, the price lines, the Stripe line items and metadata, the receipt and both emails, with one Meet and greet line as before", async () => {
  let checked = 0;
  for (const name of Object.keys(SHAPES)) {
    for (const choice of CHOICES) {
      const want = choice.class === "sprinter" ? MEET_AND_GREET_SPRINTER : MEET_AND_GREET;
      const label = `${name} ${vehicleOf(choice)}`;
      const options = await call({ ...shape(name, choice, true), action: "options" });
      assert.deepEqual([options.answer.kind, options.answer.meet, options.answer.meet_cents], ["options", true, want], label);
      const met = options.answer.price.lines.filter((l) => l.label === "Meet and greet");
      assert.deepEqual(met.map((l) => l.cents), [want], `${label} options line`);
      const plain = await call({ ...shape(name, choice, false), action: "options" });
      assert.equal(options.answer.price.total_cents - plain.answer.price.total_cents, want, `${label} options total`);
      assert.equal(plain.answer.meet_cents, want, `${label} the price shows before inside pickup is chosen`);
      const paid = await call({ ...shape(name, choice, true), action: "pay" });
      assert.equal(paid.answer.kind, "pay", `${label} ${JSON.stringify(paid.answer).slice(0, 200)}`);
      const lines = items(paid.form);
      assert.deepEqual(lines.filter(([l]) => l === "Meet and greet").map(([, c]) => c), [want], `${label} Stripe line`);
      const m = meta(paid.form);
      assert.deepEqual([m.meet, m.meet_cents, m.total_cents], ["1", String(want), String(lines.reduce((s, [, c]) => s + c, 0))], `${label} metadata`);
      const bare = await call({ ...shape(name, choice, false), action: "pay" });
      assert.deepEqual([items(bare.form).some(([l]) => l === "Meet and greet"), Number(m.total_cents) - Number(meta(bare.form).total_cents)], [false, want], `${label} without inside pickup`);
      const receipt = T.receipt(m, T.readSettings({}));
      assert.deepEqual(receipt.lines.filter((l) => l.label === "Meet and greet").map((l) => l.cents), [want], `${label} receipt`);
      const session = { id: "cs_test_meet0000000000000001", object: "checkout.session", status: "complete", payment_status: "paid", amount_total: Number(m.total_cents), currency: "usd", livemode: false, created: 1796000000, payment_intent: "pi_test_meet0001", client_reference_id: m.ref, customer_details: { email: m.email || "pat.rider@example.com", name: "Pat Rider", phone: null }, metadata: m };
      const letters = M.bookingLetters(session, { owners: ["owner@example.com"], from: { name: "NYC LUX RIDE", address: "info@nycluxride.com" } }, 1796000000000);
      const money = `$${(want / 100).toFixed(2)}`;
      assert.deepEqual(letters.map((l) => [l.kind, l.text.split(`Meet and greet: ${money}`).length - 1, l.html.includes(money)]), [["customer", 1, true], ["owner", 1, true]], `${label} emails`);
      checked++;
    }
  }
  assert.equal(checked, 3 * 10);
});

await test("a pickup away from an airport offers no inside pickup in any car, so no Sprinter pays the $80 there", async () => {
  for (const choice of CHOICES) {
    const r = await call({ trip_type: "one", from_text: MAN, to_text: "350 5th Ave, New York, NY 10118", ...choice, meet: "1", action: "options" });
    assert.deepEqual([r.answer.meet, r.answer.meet_cents, (r.answer.price ? r.answer.price.lines : []).some((l) => l.label === "Meet and greet")], [false, null, false], vehicleOf(choice));
  }
});

const page = (f) => new JSDOM(readFileSync(join(ROOT, f), "utf8")).window.document;
const squash = (s) => s.replace(/\s+/g, " ").trim();
const MEET_COPY = `$${MEET_AND_GREET / 100}, or $${MEET_AND_GREET_SPRINTER / 100} in a Sprinter`;

await test(`rates.html and its template say "${MEET_COPY}" for meet and greet with the airport parking wording kept, in the add-ons and in the OfferCatalog`, async () => {
  assert.equal(MEET_COPY, "$25, or $80 in a Sprinter");
  const html = readFileSync(join(ROOT, "rates.html"), "utf8");
  const { TEMPLATE } = await import("../api/_rates-template.mjs");
  assert.equal(TEMPLATE, html, "the template is rates.html");
  const d = page("rates.html");
  const dd = [...d.querySelectorAll("#add-ons dl.facts dt")].find((dt) => dt.textContent === "Meet and greet").nextElementSibling;
  assert.equal(squash(dd.textContent), `Inside the terminal with a name sign, ${MEET_COPY}, charged at booking, plus any airport parking charged after the ride`);
  const offers = [...d.querySelectorAll('script[type="application/ld+json"]')].flatMap((s) => JSON.parse(s.textContent)["@graph"] || []).find((x) => x["@type"] === "OfferCatalog").itemListElement.filter((o) => o.name === "Meet and greet");
  assert.deepEqual(offers, [{ "@type": "Offer", name: "Meet and greet", description: `Inside the terminal with a name sign, ${MEET_COPY}, plus any airport parking charge`, url: "https://www.nycluxride.com/rates#add-ons", priceCurrency: "USD", priceSpecification: { "@type": "PriceSpecification", priceCurrency: "USD", minPrice: String(MEET_AND_GREET / 100), maxPrice: String(MEET_AND_GREET_SPRINTER / 100) } }]);
});

await test(`faq.html answers the meet and greet charge with "${MEET_COPY}" plus any airport parking, the same words in the page and its FAQPage JSON-LD, with the add-on link kept`, () => {
  const d = page("faq.html");
  const q = d.getElementById("q-meet-and-greet-fee");
  const want = `Yes. Meet and greet is an add-on of ${MEET_COPY}, plus any airport parking.`;
  assert.equal(squash(q.querySelector(".acc__body").textContent), want);
  assert.deepEqual([...q.querySelectorAll(".acc__body a")].map((a) => [a.getAttribute("href"), a.textContent]), [["/rates#add-ons", "add-on"]]);
  const faq = [...d.querySelectorAll('script[type="application/ld+json"]')].flatMap((s) => JSON.parse(s.textContent)["@graph"] || []).find((x) => x["@type"] === "FAQPage");
  const entry = faq.mainEntity.find((e) => e.name === squash(q.querySelector("summary").textContent));
  assert.equal(entry.acceptedAnswer.text, want);
  assert.doesNotMatch(want, /[–—;]/);
});

if (failures) {
  console.error(`\n${failures} Sprinter meet and greet test(s) failed`);
  process.exit(1);
}
console.log("\nAll Sprinter meet and greet tests passed");
