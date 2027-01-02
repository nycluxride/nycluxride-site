import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const { VEHICLES, LUGGAGE_FITS, SPRINTER_NOTICE_HOURS } = await import(pathToFileURL(join(ROOT, "api", "_rates.mjs")).href);
const { HEADINGS } = await import(pathToFileURL(join(ROOT, "api", "_copy.mjs")).href);
const ENV_KEYS = ["BOOK_MOCK", "PAYMENTS_ENABLED", "DISCOUNT_CODES", "CODES_MOCK", "STRIPE_SECRET_KEY", "VERCEL_ENV", "GOOGLE_MOCK", "FLIGHT_MOCK", "MAP_MOCK", "PRICES_LIVE", "GOOGLE_MAPS_JS", "GOOGLE_MAPS_SERVER_KEY", "GOOGLE_MAPS_BROWSER_KEY", "GOOGLE_MAPS_SIGNING_SECRET", "SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY"];
const nyDate = (days) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + days * 864e5));
const DATE = nyDate(4);
const VANS = Object.keys(VEHICLES).filter((k) => VEHICLES[k].cls === "sprinter");
const FEW_BAGS = { "sprinter-luxury-jet": 3, "sprinter-limo-10": 4, "sprinter-limo": 4, "sprinter-white-limo": 4 };
const [VAN_LARGE, , VAN_SMALL] = [LUGGAGE_FITS.sprinter[0].large, LUGGAGE_FITS.sprinter[0].medium, LUGGAGE_FITS.sprinter[0].small];
const ME = { name: "Ana Lopez", email: "ana.lopez@example.com", phone: "+1 212 555 0100" };
const SEEDS = [
  { code: "WINTER10", kind: "percent", percent: 10 },
  { code: "HELDUP", kind: "percent", percent: 10, max_uses: 1, uses: [{ ref: "40000002", state: "held", email: "someone@example.com" }] },
  { code: "OPEN1", kind: "percent", percent: 10, max_per_customer: 1, uses: [{ ref: "40000004", state: "held", email: ME.email }] },
];
const HELD_EARLY = "This code is in use right now. If you started paying with it, enter your email and phone first.";
const HELD = "This code is in use right now. Try again in 30 minutes.";
const OPEN = "You have a payment open with this code. Finish it or try again in 30 minutes.";
const ASK = "Ask us about this trip";
const OFFER = /reserve|without paying|pay later|request without|confirm your booking/i;
const NY_SLOT = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const slotAt = (ms) => {
  const p = Object.fromEntries(NY_SLOT.formatToParts(new Date(Math.ceil(ms / 6e5) * 6e5)).map(({ type, value }) => [type, value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
};
const TRIP = { action: "options", trip_type: "one", from_text: "John F. Kennedy (JFK), Terminal 4", from_id: "jfk-t4", to_text: "350 5th Ave, New York, NY 10118", date: DATE, time: "12:40", passengers: "2" };
const url = (extra = {}) => `/book?${new URLSearchParams({ ...TRIP, ...extra })}`;
const HOURLY = `/book?trip-type=hour&pickup=${encodeURIComponent("277 Bedford Ave, Brooklyn, NY 11211")}&hours=3&date=${DATE}&time=12:40`;

function freePort() {
  return new Promise((resolve) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

async function payTip(page, tip = "0") {
  if (!(await page.evaluate(() => document.getElementById("book-form").classList.contains("is-js")))) {
    await page.check(`#bk-t-${tip}`);
    return page.click("#bk-submit");
  }
  await page.click("#bk-submit");
  await page.waitForSelector("#bk-tipd[open]");
  await page.check(`#bk-t-${tip}`);
  await page.click("#bk-tipd-go");
}
async function serve(env) {
  const port = await freePort();
  const clean = { ...process.env };
  for (const k of ENV_KEYS) delete clean[k];
  const child = spawn(process.execPath, [join(ROOT, "scripts", "serve.mjs"), String(port)], { cwd: ROOT, env: { ...clean, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  child.stdout.on("data", (d) => (log += d));
  child.stderr.on("data", (d) => (log += d));
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 200; i++) {
    try {
      if ((await fetch(`${base}/robots.txt`)).ok) return { base, child };
    } catch {}
    await new Promise((r) => setTimeout(r, 50));
  }
  child.kill();
  throw new Error(`dev server did not start\n${log}`);
}

const P = await serve({ BOOK_MOCK: "true", PAYMENTS_ENABLED: "true", GOOGLE_MOCK: "true", FLIGHT_MOCK: "true", DISCOUNT_CODES: "on", CODES_MOCK: JSON.stringify(SEEDS) });
process.on("exit", () => P.child.kill());

let failures = 0;
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
async function check(name, fn) {
  if (ONLY && !ONLY.test(name)) return;
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    console.error(`  FAIL ${name}\n       ${String(err.message).split("\n").slice(0, 14).join("\n       ")}`);
  }
}

const SIZES = { 320: { viewport: { width: 320, height: 568 }, deviceScaleFactor: 2, hasTouch: true }, 390: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true }, 1440: { viewport: { width: 1440, height: 900 } } };

async function open(b, width, path, extra = {}) {
  const ctx = await b.newContext({ reducedMotion: "reduce", locale: "en-US", timezoneId: "America/New_York", ...SIZES[width], ...extra });
  await ctx.route((u) => !u.href.startsWith(P.base), (route) => route.fulfill({ status: 204, body: "" }));
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  page.errors = [];
  page.bodies = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("request", (r) => r.url().endsWith("/api/book") && r.method() === "POST" && page.bodies.push(r.postDataJSON()));
  await page.goto(`${P.base}${path}`, { waitUntil: "load" });
  return page;
}
const settled = (page) => page.waitForFunction(() => document.getElementById("book-form").dataset.step !== "search" && !document.getElementById("price-total").getAttribute("aria-busy") && !document.getElementById("bk-wait").textContent.startsWith("Finding") && !document.querySelector(".bk-card__price .bk-sk") && document.getElementById("bk-code-m").textContent !== "Checking the code…", null, { timeout: 15000 });
async function options(page) {
  if (await page.evaluate(() => document.getElementById("book-form").dataset.step === "search")) await page.click("#bk-view");
  await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
  await settled(page);
  await page.waitForTimeout(300);
}
const answered = (page) => page.waitForResponse((r) => r.url().endsWith("/api/book") && r.request().method() === "POST");
async function choose(page, id, reply = true) {
  await page.locator(`label[for="${id}"]`).scrollIntoViewIfNeeded();
  await Promise.all([reply && answered(page), page.click(`label[for="${id}"]`)]);
  await settled(page);
}
const cards = (page) => page.evaluate(() => [...document.querySelectorAll("#bk-cards label.bk-card")].filter((l) => l.checkVisibility()).map((l) => {
  const i = l.firstElementChild, k = i.dataset.v || i.value, pic = l.querySelector("picture").getBoundingClientRect(), r = l.getBoundingClientRect();
  return { k, cls: i.value, name: document.getElementById(`bk-n-${k}`).textContent, seats: document.getElementById(`bk-s-${k}`).querySelector(".sr-only").textContent, bags: document.getElementById(`bk-b-${k}`).querySelector(".sr-only").textContent, price: document.getElementById(`bk-p-${k}`).textContent, pic: [Math.round(pic.width), Math.round(pic.height)], top: Math.round(r.top + scrollY), left: Math.round(r.left), right: Math.round(r.right) };
}));
const contact = (page) => page.evaluate(() => {
  const shown = (id) => { const e = document.getElementById(id); return e.checkVisibility() && e.getBoundingClientRect().height > 0; };
  return { mail: shown("q-mail"), wa: shown("q-wa"), barMail: shown("bk-bar-mail"), steps: shown("q-body"), mailText: shown("q-mail") ? document.getElementById("q-mail").innerText.trim() : "", waText: shown("q-wa") ? document.getElementById("q-wa").innerText.trim() : "" };
});
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const visibleText = (page, sel) => page.evaluate((sel) => document.querySelector(sel).innerText, sel);
const stepLine = (page, id = "bk-opt-h") => page.evaluate((id) => {
  const h = document.getElementById(id), r = h.getBoundingClientRect();
  return { spans: [...h.querySelectorAll(":scope > span")].filter((s) => s.checkVisibility()).map((s) => [s.textContent, Math.round(s.getBoundingClientRect().height)]), top: Math.round(r.top + scrollY), h: Math.round(r.height) };
}, id);
const setSelect = (page, id, v) => page.evaluate(([id, v]) => { const s = document.getElementById(id); s.value = v; s.dispatchEvent(new Event("change", { bubbles: true })); }, [id, v]);
const cents = (t) => Math.round(Number(String(t).replace(/[^\d.]/g, "")) * 100);

const ENGINES = [["chromium", await chromium.launch()], ["webkit", await webkit.launch()]];

for (const [engine, b] of ENGINES) {
  for (const width of [320, 390, 1440]) {
    const at = `${engine} at ${width}`;

    await check(`N1 ${at}: one way, the car list shows the six classes and every Sprinter as its own option with its seats, bags and price, no 4 more Sprinters row, the photos at the class card size, and each Sprinter sends class sprinter with its own vehicle`, async () => {
      const page = await open(b, width, url());
      await options(page);
      const list = await cards(page);
      assert.deepEqual(list.map((c) => c.k), ["suv", "premium", "vip", "first", "sedan", "electric", ...VANS]);
      assert.equal(await page.$("#bk-sx"), null);
      for (const v of VANS) {
        const c = list.find((x) => x.k === v);
        assert.deepEqual([c.cls, c.name, c.seats, c.bags], ["sprinter", VEHICLES[v].name, `Up to ${VEHICLES[v].seats} passengers`, FEW_BAGS[v] ? `${FEW_BAGS[v]} bags` : `${VAN_LARGE} large and ${VAN_SMALL} small bags`], v);
        assert.match(c.price, /^\$[\d,]+\.\d\d$/, v);
        assert.deepEqual(c.pic, list[0].pic, `${v} photo keeps the class card size`);
      }
      assert.ok(list.every((c, i) => !i || c.top > list[i - 1].top), "one card a row, in order");
      assert.ok(await sideways(page) <= 0);
      for (const v of VANS) {
        await choose(page, `bk-c-${v}`);
        const sent = page.bodies.at(-1);
        assert.deepEqual([sent.class, sent.sprinter], ["sprinter", v], v);
        assert.equal(await page.evaluate(() => document.getElementById("bk-bar-name").textContent || document.querySelector("#bk-choice").firstChild.textContent), VEHICLES[v].name);
      }
      assert.deepEqual(page.errors, []);
      await page.context().close();
    });

    await check(`N2 ${at}: a round trip lists all six Sprinters with a price each`, async () => {
      const page = await open(b, width, url({ return: "1", return_date: nyDate(6), return_time: "18:00" }));
      await options(page);
      const vans = (await cards(page)).filter((c) => c.cls === "sprinter");
      assert.deepEqual(vans.map((c) => c.k), VANS);
      assert.ok(vans.every((c) => /^\$[\d,]+\.\d\deach way$/.test(c.price)), JSON.stringify(vans.map((c) => c.price)));
      assert.deepEqual(page.errors, []);
      await page.context().close();
    });

    await check(`N3 ${at}: by the hour every Sprinter is its own option that asks for the 4-hour minimum, and picking one moves to 4 hours and sends its vehicle`, async () => {
      const page = await open(b, width, HOURLY);
      await options(page);
      const vans = (await cards(page)).filter((c) => c.cls === "sprinter");
      assert.deepEqual(vans.map((c) => c.k), VANS);
      assert.ok(vans.every((c) => /4 hour/i.test(c.price)), JSON.stringify(vans.map((c) => c.price)));
      await choose(page, "bk-c-sprinter-presidential");
      assert.equal(await page.inputValue("#bk-hours"), "4");
      assert.deepEqual([page.bodies.at(-1).class, page.bodies.at(-1).sprinter, page.bodies.at(-1).hours], ["sprinter", "sprinter-presidential", "4"]);
      assert.deepEqual(page.errors, []);
      await page.context().close();
    });

    await check(`N4 ${at}: under ${SPRINTER_NOTICE_HOURS} hours away every Sprinter option says Book 3 hours ahead`, async () => {
      const soon = slotAt(Date.now() + 2 * 36e5);
      const page = await open(b, width, url({ date: soon.date, time: soon.time }));
      await options(page);
      const vans = (await cards(page)).filter((c) => c.cls === "sprinter");
      assert.equal(vans.length, VANS.length);
      assert.ok(vans.every((c) => /Book 3 hours ahead/.test(c.price)), JSON.stringify(vans.map((c) => c.price)));
      assert.deepEqual(page.errors, []);
      await page.context().close();
    });

    await check(`N5 ${at}: 10 passengers put the six Sprinters first, the Jet Sprinter says Seats 8, and nothing scrolls sideways`, async () => {
      const page = await open(b, width, url({ passengers: "10" }));
      await options(page);
      const list = (await cards(page)).sort((x, y) => x.top - y.top);
      assert.deepEqual(list.slice(0, VANS.length).map((c) => c.k), VANS);
      assert.equal(list.find((c) => c.k === "sprinter-luxury-jet").price, "Seats 8");
      assert.ok(await sideways(page) <= 0);
      assert.deepEqual(page.errors, []);
      await page.context().close();
    });

    await check(`N6 ${at}: the vehicle and pay steps offer no way to reserve without paying: no Email or WhatsApp buttons under Continue or Book and pay online, and none of the words`, async () => {
      const page = await open(b, width, url());
      await options(page);
      assert.deepEqual(await contact(page), { mail: false, wa: false, barMail: false, steps: false, mailText: "", waText: "" });
      assert.doesNotMatch(await visibleText(page, "#book-form"), OFFER);
      await page.click(width < 1024 ? "#bk-bar-go" : "#bk-next");
      await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
      await page.waitForTimeout(300);
      assert.equal(await page.isVisible("#bk-submit"), true);
      assert.deepEqual(await contact(page), { mail: false, wa: false, barMail: false, steps: false, mailText: "", waText: "" });
      assert.doesNotMatch(await visibleText(page, "#book-form"), OFFER);
      assert.deepEqual((await stepLine(page, "bk-det-h")).spans.map((s) => s[0]), ["Step 2 of 2"]);
      assert.deepEqual(page.errors, []);
      await page.context().close();
    });

    await check(`N7 ${at}: more bags than any car takes: the Step 1 of 2 line reads Send us the trip at the same height so the heading does not move, and Email us and WhatsApp us ask about the trip`, async () => {
      const page = await open(b, width, url());
      await options(page);
      await page.evaluate(() => scrollTo(0, 0));
      const before = await stepLine(page);
      assert.deepEqual(before.spans.map((s) => s[0]), ["Step 1 of 2"]);
      await Promise.all([answered(page), setSelect(page, "bk-bags-large", String(VAN_LARGE + 1))]);
      await settled(page);
      await page.waitForFunction(() => document.getElementById("q-too-many-bags").classList.contains("is-on") && !document.getElementById("q-mail").classList.contains("btn--ghost"));
      await page.evaluate(() => scrollTo(0, 0));
      const after = await stepLine(page);
      assert.deepEqual(after.spans.map((s) => s[0]), ["Send us the trip"]);
      assert.deepEqual([after.spans[0][1], after.top, after.h], [before.spans[0][1], before.top, before.h], JSON.stringify({ before, after }));
      assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector("#bk-opt-h .bk-stepno")).display), "none");
      const c = await contact(page);
      assert.deepEqual([c.mail, c.wa, c.mailText, c.waText], [true, true, "Email us", "WhatsApp us"]);
      assert.doesNotMatch(await visibleText(page, "#book-form"), OFFER);
      assert.ok(await sideways(page) <= 0);
      assert.deepEqual(page.errors, []);
      await page.context().close();
    });

    await check(`N8 ${at}: a Sprinter under 3 hours away cannot be booked online, so the step line reads Send us the trip and Email us shows, then another car brings back Step 1 of 2 and hides it`, async () => {
      const soon = slotAt(Date.now() + 2 * 36e5);
      const page = await open(b, width, `/book?trip-type=one&pickup=JFK&dropoff=${encodeURIComponent(TRIP.to_text)}&date=${soon.date}&time=${soon.time}&class=sprinter&sprinter=sprinter-limo`);
      await options(page);
      await page.waitForFunction(() => !document.getElementById("q-mail").classList.contains("btn--ghost"));
      assert.deepEqual((await stepLine(page)).spans.map((s) => s[0]), ["Send us the trip"]);
      assert.equal((await contact(page)).mail, true);
      await choose(page, "bk-c-suv", false);
      await page.waitForFunction(() => document.getElementById("q-mail").classList.contains("btn--ghost"));
      assert.deepEqual((await stepLine(page)).spans.map((s) => s[0]), ["Step 1 of 2"]);
      assert.equal((await contact(page)).mail, false);
      assert.deepEqual(page.errors, []);
      await page.context().close();
    });

    await check(`N9 ${at}: when a bigger car fixes the trip (too many bags for this car, or too many passengers) only the fix shows: no Email or WhatsApp, no request steps, no send us the trip in the text, and Step 1 of 2 stays`, async () => {
      const page = await open(b, width, url({ large_bags: "4" }));
      await options(page);
      await choose(page, "bk-c-suv", false);
      await page.waitForFunction(() => document.getElementById("q-too-many-bags").classList.contains("is-on"));
      let c = await contact(page);
      assert.deepEqual([c.mail, c.wa, c.barMail, c.steps], [false, false, false, false]);
      assert.equal(await page.isVisible("#bk-fix") || await page.isVisible("#bk-bar-fix"), true);
      assert.deepEqual((await stepLine(page)).spans.map((s) => s[0]), ["Step 1 of 2"]);
      const seats = await open(b, width, url({ passengers: "5" }));
      await options(seats);
      await choose(seats, "bk-c-sedan", false);
      await seats.waitForFunction(() => document.getElementById("q-seats").classList.contains("is-on"));
      c = await contact(seats);
      assert.deepEqual([c.mail, c.wa, c.barMail, c.steps], [false, false, false, false]);
      assert.equal(await seats.textContent("#q-seats p"), "This car doesn't seat that many people. Choose a larger car.");
      assert.deepEqual(page.errors.concat(seats.errors), []);
      await page.context().close();
      await seats.context().close();
    });

    await check(`N10 ${at}: when no car can take the trip now (5 passengers with 4 child seats under 3 hours away, so no Sprinter), the child seats text still offers to send us the trip, under the ${ASK} heading with Email us and WhatsApp us`, async () => {
      const soon = slotAt(Date.now() + 2 * 36e5);
      const page = await open(b, width, url({ date: soon.date, time: soon.time, passengers: "5", class: "suv" }));
      await options(page);
      await Promise.all([answered(page), setSelect(page, "bk-k-infant", "4")]);
      await settled(page);
      await page.waitForFunction(() => document.getElementById("q-child-seats").classList.contains("is-on") && !document.getElementById("q-mail").classList.contains("btn--ghost"));
      assert.equal(await page.textContent("#q-child-seats h3"), HEADINGS.phone);
      assert.equal(HEADINGS.phone, ASK);
      assert.match(await page.textContent("#q-child-seats p"), /Choose another car or send the trip\.$/);
      const c = await contact(page);
      assert.deepEqual([c.mail, c.wa, c.mailText, c.waText], [true, true, "Email us", "WhatsApp us"]);
      assert.deepEqual((await stepLine(page)).spans.map((x) => x[0]), ["Send us the trip"]);
      assert.deepEqual(page.errors, []);
      await page.context().close();
    });

    await check(`N11 ${at}: Apply refused only because a payment with the code is open says to enter the email and phone first while they are empty, and the plain in use message once they are filled`, async () => {
      const page = await open(b, width, url());
      await options(page);
      await page.click("#bk-code-add");
      await page.fill("#bk-code-t", "HELDUP");
      await Promise.all([answered(page), page.click("#bk-code-go")]);
      await settled(page);
      assert.equal(await page.textContent("#bk-code-m"), HELD_EARLY);
      assert.deepEqual([await page.isVisible("#bk-code-x"), await page.textContent("#bk-code-x")], [true, "Clear"]);
      await page.click(width < 1024 ? "#bk-bar-go" : "#bk-next");
      await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
      for (const [k, v] of Object.entries(ME)) await page.fill(`#bk-${k}`, v);
      await page.click("#bk-back");
      await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
      await settled(page);
      await Promise.all([answered(page), page.click("#bk-code-go")]);
      await settled(page);
      assert.equal(await page.textContent("#bk-code-m"), HELD);
      assert.deepEqual(page.errors, []);
      await page.context().close();
    });

    await check(`N12 ${at}: after Pay refuses an applied code, the form drops the applied state: no applied or saving text, the cards and the total at the regular price, the refusal shown once, and Clear in place of Remove code`, async () => {
      const page = await open(b, width, url());
      await options(page);
      const regular = cents(await page.evaluate(() => document.getElementById("price-total").firstChild.textContent));
      const suv = await page.evaluate(() => document.querySelector("#bk-p-suv .bk-fig").textContent);
      await page.click("#bk-code-add");
      await page.fill("#bk-code-t", "OPEN1");
      await Promise.all([answered(page), page.click("#bk-code-go")]);
      await settled(page);
      assert.match(await page.textContent("#bk-code-m"), /^OPEN1 applied\. You save /);
      assert.equal(await page.textContent("#bk-code-x"), "Remove code");
      await page.click(width < 1024 ? "#bk-bar-go" : "#bk-next");
      await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
      for (const [k, v] of Object.entries(ME)) await page.fill(`#bk-${k}`, v);
      await Promise.all([page.waitForResponse((r) => r.url().endsWith("/api/book") && r.request().postDataJSON().action === "pay"), payTip(page)]);
      await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "options" && document.getElementById("e-code").classList.contains("is-on"));
      await settled(page);
      await page.waitForTimeout(400);
      const s = await page.evaluate(() => ({
        message: document.getElementById("bk-code-m").textContent,
        refusal: document.getElementById("e-code").textContent,
        link: document.getElementById("bk-code-x").hidden ? "" : document.getElementById("bk-code-x").textContent,
        save: document.getElementById("price-save").hidden ? "" : document.getElementById("price-save").textContent,
        tags: [...document.querySelectorAll(".bk-ctag")].filter((x) => x.checkVisibility()).length,
        total: document.getElementById("price-total").firstChild.textContent,
        suv: document.querySelector("#bk-p-suv .bk-fig").textContent,
        text: document.getElementById("bk-code").innerText,
      }));
      assert.deepEqual([s.message, s.refusal, s.link, s.save, s.tags, cents(s.total), s.suv], ["", OPEN, "Clear", "", 0, regular, suv], JSON.stringify(s));
      assert.equal(s.text.split(OPEN).length - 1, 1, "the refusal shows once");
      assert.doesNotMatch(s.text, /applied|You save|Remove code/);
      assert.equal(page.bodies.at(-1).code, undefined, "the fresh prices are asked without the code");
      assert.deepEqual(page.errors, []);
      await page.context().close();
    });
  }
}

await check("N13 without JavaScript the form has no reserve without paying line or buttons, and Email us and WhatsApp us show only when the trip cannot be booked online", async () => {
  for (const [, b] of ENGINES) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, javaScriptEnabled: false });
    await ctx.route((u) => !u.href.startsWith(P.base), (route) => route.fulfill({ status: 204, body: "" }));
    const p = await ctx.newPage();
    for (const page of ["/book", "/", "/locations/jfk-airport"]) {
      await p.goto(`${P.base}${page}`, { waitUntil: "load" });
      assert.deepEqual([await p.isVisible("#q-mail"), await p.isVisible("#q-wa")], [false, false], page);
      assert.doesNotMatch(await p.evaluate(() => document.getElementById("book-form").innerText), OFFER, page);
    }
    for (const hash of ["#q-paused", "#q-short-notice", "#e-sprinter-notice"]) {
      await p.goto(`${P.base}/book${hash}`, { waitUntil: "load" });
      assert.deepEqual([await p.isVisible("#q-mail"), await p.isVisible("#q-wa"), (await p.innerText("#q-mail")).trim(), (await p.innerText("#q-wa")).trim()], [true, true, "Email us", "WhatsApp us"], hash);
    }
    await ctx.close();
  }
});

for (const [, b] of ENGINES) await b.close();
P.child.kill();
if (failures) {
  console.error(`\n${failures} frontend-b2-browser check(s) failed`);
  process.exit(1);
}
console.log("\nAll frontend-b2-browser checks passed");
process.exit(0);
