import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const api = (f) => import(pathToFileURL(join(ROOT, "api", f)).href);
const { percentCents } = await api("_rates.mjs");
const ENV_KEYS = ["BOOK_MOCK", "PAYMENTS_ENABLED", "PAY_BLACKOUT_DATES", "STRIPE_SECRET_KEY", "VERCEL_ENV", "GOOGLE_MOCK", "FLIGHT_MOCK", "MAP_MOCK", "DISCOUNT_CODES", "CODES_MOCK", "PRICES_LIVE", "SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY"];
const nyDate = (days) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + days * 864e5));
const DATE = nyDate(3);
const cash = (c) => "$" + (c / 100).toLocaleString("en-US", { minimumFractionDigits: 2 });
const cents = (text) => Math.round(Number(String(text).replace(/[$,]/g, "")) * 100);
const ME = { name: "Ana Lopez", email: "ana.lopez@example.com", phone: "+1 212 555 0100" };
const ALL = ["suv", "premium", "first", "sedan", "electric", "sprinter"];
const SEEDS = [
  { code: "WINTER10", kind: "percent", percent: 10 },
  { code: "SAVE20", kind: "amount", amount_cents: 2000 },
  { code: "ODDCENT", kind: "amount", amount_cents: 3333 },
  { code: "ENDED1", kind: "percent", percent: 10, ends_on: "2020-01-01" },
  { code: "USEDUP", kind: "percent", percent: 10, max_uses: 1, uses: [{ ref: "40000001", state: "paid" }] },
  { code: "HELDUP", kind: "percent", percent: 10, max_uses: 1, uses: [{ ref: "40000002", state: "held", email: "someone@example.com" }] },
  { code: "SEDANONLY", kind: "percent", percent: 10, classes: ["sedan", "first"] },
  { code: "CITYONLY", kind: "percent", percent: 10, trips: ["city"] },
  { code: "BIGRIDE", kind: "percent", percent: 10, min_cents: 99900 },
  { code: "MIN180", kind: "amount", amount_cents: 2000, min_cents: 18000 },
  { code: "HOURONLY", kind: "percent", percent: 10, trips: ["hourly"] },
  { code: "ONCE1", kind: "percent", percent: 10, max_per_customer: 1, uses: [{ ref: "40000003", state: "paid", email: ME.email }] },
  { code: "OPEN1", kind: "percent", percent: 10, max_per_customer: 1, uses: [{ ref: "40000004", state: "held", email: ME.email }] },
];
const TEXT = {
  invalid: "This code is not valid. Check the spelling.",
  ended: "This code has ended.",
  "used-up": "This code has been used up.",
  held: "This code is in use right now. Try again in 30 minutes.",
  "held-early": "This code is in use right now. If you started paying with it, enter your email and phone first.",
  customer: "You have already used this code.",
  "customer-open": "You have a payment open with this code. Finish it or try again in 30 minutes.",
  car: "This code is for First Class and Executive Sedan only. Change the car to use it.",
  trip: "This code is for city rides only.",
  minimum: "This code is for bookings of $999.00 or more before the tip.",
  "minimum-180": "This code is for bookings of $180.00 or more before the tip.",
  "trip-hourly": "This code is for rides by the hour only.",
  tries: "Too many codes tried. Try again in an hour.",
  down: "Codes cannot be checked right now. Try again soon or book without the code.",
  changed: "This code changed. Check your new price.",
};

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
  const child = spawn(process.execPath, [join(ROOT, "scripts", "serve.mjs"), String(port)], { cwd: ROOT, env: { ...clean, BOOK_MOCK: "true", PAYMENTS_ENABLED: "true", ...env }, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  child.stdout.on("data", (d) => (log += d));
  child.stderr.on("data", (d) => (log += d));
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 200; i++) {
    try {
      if ((await fetch(`${base}/robots.txt`)).ok) return { base, child, log: () => log };
    } catch {}
    await new Promise((r) => setTimeout(r, 50));
  }
  child.kill();
  throw new Error(`dev server did not start\n${log}`);
}

const ON = await serve({ DISCOUNT_CODES: "on", CODES_MOCK: JSON.stringify(SEEDS) });
const OFF = await serve({ CODES_MOCK: JSON.stringify(SEEDS) });
const DOWN = await serve({ DISCOUNT_CODES: "on", CODES_MOCK: JSON.stringify("down") });
const servers = [ON, OFF, DOWN];
process.on("exit", () => servers.forEach((s) => s.child.kill()));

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

async function open(b, server, width, path = "/book") {
  const ctx = await b.newContext({ viewport: { width, height: width < 1024 ? 844 : 900 }, reducedMotion: "reduce", ...(width < 1024 && b === chromium.browser ? {} : {}) });
  await ctx.route((url) => !url.href.startsWith(server.base), (route) => route.fulfill({ status: 204, body: "" }));
  await ctx.addInitScript(() => {
    window.__purchases = [];
    let real;
    Object.defineProperty(window, "nlrPaidBooking", { configurable: true, get: () => real && ((...a) => (window.__purchases.push(a), real(...a))), set: (f) => (real = f) });
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  page.errors = [];
  page.bodies = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/Failed to (load resource|preconnect)/.test(m.text()) && page.errors.push(m.text()));
  page.on("request", (r) => r.url().endsWith("/api/book") && r.method() === "POST" && page.bodies.push(r.postDataJSON()));
  await page.goto(`${server.base}${path}`, { waitUntil: "load" });
  return { ctx, page };
}

const priced = (page) => page.waitForFunction(() => !document.getElementById("price").hidden && /\d/.test((document.getElementById("price-total").firstChild || {}).textContent) && !document.getElementById("price-total").getAttribute("aria-busy") && !document.getElementById("bk-wait").textContent.startsWith("Finding"));
const total = async (page) => cents(await page.evaluate(() => (document.getElementById("price-total").firstChild || {}).textContent));
const settled = (page) => page.waitForFunction(() => !document.getElementById("bk-wait").textContent.startsWith("Finding") && document.getElementById("bk-code-m").textContent !== "Checking the code…");

async function stepTwo(page) {
  if (await page.isChecked("#bk-return")) await page.click('label[for="bk-one"]');
  await page.fill("#bk-from", "");
  await page.click("#bk-from");
  await page.keyboard.type("jfk t4");
  const label = "John F. Kennedy (JFK), Terminal 4";
  await page.locator(`#bk-from-list [role=option][aria-label="${label}"], #bk-from-list [role=option][aria-label="${label.replace(/^(.*? \(\w+\)), (.+)$/, "$2, $1")}"], #bk-from-list [role=option]:has-text("${label}")`).first().click();
  await page.fill("#bk-to", "");
  await page.click("#bk-to");
  await page.keyboard.type("350 5th Ave, New York, NY 10118");
  await page.keyboard.press("Escape");
  if (await page.evaluate(() => !document.getElementById("bk-cal").hidden)) await page.keyboard.press("Escape");
  await page.evaluate((d) => {
    const e = document.getElementById("bk-date");
    e.value = d;
    e.dispatchEvent(new Event("input", { bubbles: true }));
    const t = document.getElementById("bk-time");
    t.value = "12:40";
    t.dispatchEvent(new Event("change", { bubbles: true }));
  }, DATE);
  await page.click("#bk-view");
  await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "options" && !document.getElementById("bk-wait").textContent.startsWith("Finding"));
  await priced(page);
  if (await page.isVisible("#bk-meet-f")) await page.check("#bk-meet-no");
  await priced(page);
}

const answered = (page) => page.waitForResponse((r) => r.url().endsWith("/api/book") && r.request().method() === "POST");
async function requote(page, act) {
  await Promise.all([answered(page), act()]);
  await settled(page);
  await priced(page);
}

async function apply(page, code) {
  if (await page.isVisible("#bk-code-add")) await page.click("#bk-code-add");
  await page.fill("#bk-code-t", code);
  await requote(page, () => page.click("#bk-code-go"));
}

const state = (page) => page.evaluate(() => ({
  message: document.getElementById("bk-code-m").textContent,
  line: document.getElementById("price-save").hidden ? "" : document.getElementById("price-save").textContent,
  remove: !document.getElementById("bk-code-x").hidden,
  invalid: document.getElementById("bk-code-t").getAttribute("aria-invalid"),
  tags: [...document.querySelectorAll(".bk-card__price .bk-ctag")].filter((x) => x.offsetParent).map((x) => x.textContent),
  suv: (document.querySelector("#bk-p-suv .bk-fig") || {}).textContent || "",
}));

const ENGINES = [["chromium", await chromium.launch()], ["webkit", await webkit.launch()]];

for (const [engine, b] of ENGINES) {
  for (const width of [390, 1440]) {
    const at = `${engine} at ${width}`;
    await check(`U4 ${at}: with DISCOUNT_CODES off the booking page shows no code link or field and sends no code`, async () => {
      const { ctx, page } = await open(b, OFF, width);
      await stepTwo(page);
      assert.equal(await page.isVisible("#bk-code"), false);
      assert.equal(await page.isVisible("#bk-code-add"), false);
      assert.ok(page.bodies.every((body) => !("code" in body)), JSON.stringify(page.bodies.map((x) => x.code)));
      assert.deepEqual(page.errors, []);
      await ctx.close();
    });

    await check(`U4 ${at}: Have a code opens the field, Apply prices the code into the lines, the gold line, the class cards and the total, and Remove prices again`, async () => {
      const { ctx, page } = await open(b, ON, width);
      await stepTwo(page);
      assert.equal(await page.isVisible("#bk-code-add"), true);
      assert.equal(await page.isVisible("#bk-code-in"), false);
      const regular = await total(page);
      const lines = await page.$$eval("#price-lines tr", (rows) => rows.map((tr) => [tr.cells[0].textContent, tr.cells[1].textContent]));
      await page.click("#bk-code-add");
      assert.equal(await page.evaluate(() => document.activeElement.id), "bk-code-t");
      const apply = await page.evaluate(() => {
        const button = document.getElementById("bk-code-go");
        const input = document.getElementById("bk-code-t");
        const range = document.createRange();
        range.selectNodeContents(button);
        const lines = new Set([...range.getClientRects()].map((r) => Math.round(r.top)));
        const a = button.getBoundingClientRect();
        const b = input.getBoundingClientRect();
        const line = input.closest(".bk-row").getBoundingClientRect();
        return { w: a.width, h: a.height, lines: lines.size, fits: button.scrollWidth <= Math.ceil(a.width), middle: Math.abs(a.top + a.height / 2 - (b.top + b.height / 2)), right: a.right <= document.getElementById("bk-code-in").getBoundingClientRect().right + 0.5, clear: a.left >= line.right, row: Math.round(button.parentElement.getBoundingClientRect().width) };
      });
      assert.ok(apply.lines === 1 && apply.fits, `Apply stays on one line: ${JSON.stringify(apply)}`);
      assert.ok(apply.h <= 48 && apply.w >= apply.h, `Apply is a pill, not a circle: ${JSON.stringify(apply)}`);
      assert.ok(apply.middle <= 1 && apply.right, `Apply sits beside the field: ${JSON.stringify(apply)}`);
      assert.ok(apply.clear, `Apply stays off the field's underline: ${JSON.stringify(apply)}`);
      assert.ok(apply.row <= 420, `Apply sits close to the typed code: ${JSON.stringify(apply)}`);
      await page.fill("#bk-code-t", "winter-10");
      await requote(page, () => page.keyboard.press("Enter"));
      const saving = Math.min(percentCents(regular, "10"), Math.floor(regular / 2));
      assert.equal(await total(page), regular - saving);
      const s = await state(page);
      assert.equal(await page.inputValue("#bk-code-t"), "WINTER10");
      assert.equal(s.message, `WINTER10 applied. You save ${cash(saving)}.`);
      assert.equal(s.line, `You save ${cash(saving)} with WINTER10. The regular total is ${cash(regular)}.`);
      assert.equal(s.remove, true);
      assert.ok(s.tags.length >= 5 && s.tags.every((t) => t === "With WINTER10"), s.tags.join("|"));
      assert.deepEqual(await page.$eval("#bk-p-vip", (x) => [x.querySelector(".bk-fig").textContent, !!x.querySelector(".bk-ctag")]), ["$350.00", false], "codes do not apply to the VIP First Class SUV, so its card keeps its price with no tag");
      assert.equal(s.suv, `${cash(regular - saving)}With WINTER10`);
      const after = await page.$$eval("#price-lines tr", (rows) => rows.map((tr) => [tr.cells[0].textContent, tr.cells[1].textContent]));
      assert.deepEqual(after.map((r) => r[0]), lines.map((r) => r[0]), "the same lines Stripe shows, no minus line");
      assert.equal(after.reduce((sum, r) => sum + cents(r[1]), 0), regular - saving);
      assert.equal(after[2][1], lines[2][1], "tolls keep their amount");
      assert.equal(await page.getAttribute("#bk-code-m", "aria-live"), "polite");
      assert.notEqual(await page.evaluate(() => getComputedStyle(document.getElementById("bk-code-m")).color), await page.evaluate(() => getComputedStyle(document.getElementById("e-code")).color), "a code that applied is not shown as an error");
      assert.doesNotMatch(s.line, /tip/, "the gold line says only the saving, since the tip is chosen in its dialog");
      await page.click("#bk-next");
      await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
      for (const [k, v] of Object.entries(ME)) await page.fill(`#bk-${k}`, v);
      await page.click("#bk-submit");
      await page.waitForSelector("#bk-tipd[open]");
      await page.check("#bk-t-20");
      await page.waitForFunction(() => !document.getElementById("bk-tipd-n").hidden);
      assert.equal(await page.textContent("#bk-tipd-n"), "The 20% tip is on the fare before the code.", "with a percent tip the dialog says the tip is on the fare before the code");
      await page.check("#bk-t-0");
      await page.waitForFunction(() => document.getElementById("bk-tipd-n").hidden);
      await page.click("#bk-tipd-x");
      await page.waitForFunction(() => !document.getElementById("bk-tipd").open);
      await page.click("#bk-back");
      await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
      await priced(page);
      await requote(page, () => page.click("#bk-code-x"));
      assert.equal(await total(page), regular);
      const gone = await state(page);
      assert.deepEqual([gone.message, gone.line, gone.remove, gone.tags.length, await page.inputValue("#bk-code-t")], ["", "", false, 0, ""]);
      assert.equal(page.bodies.at(-1).code, undefined);
      assert.deepEqual(page.errors, []);
      await ctx.close();
    });

    await check(`U4 ${at}: on Return a code that leaves two equal rides one cent apart keeps each way on every car and in the bar, while the price card shows each ride to the cent`, async () => {
      const { ctx, page } = await open(b, ON, width, `/book?${new URLSearchParams({ "trip-type": "return", pickup: "John F. Kennedy (JFK)", dropoff: "350 5th Ave, New York, NY 10118", date: DATE, time: "12:40" })}`);
      await page.click("#bk-view");
      await priced(page);
      const read = () => page.evaluate(() => ({
        cards: [...document.querySelectorAll(".bk-card__price")].map((c) => [c.id.slice(5), c.querySelector(".bk-scope").textContent, !!c.querySelector(".bk-ctag")]),
        rides: ["Trip price", "Return trip"].map((k) => [...document.querySelectorAll("#price-lines tr")].find((r) => r.cells[0].textContent === k).cells[1].textContent),
        bar: [...document.getElementById("bk-bar-total").childNodes].filter((n) => n.className !== "bk-delta").map((n) => n.textContent).join(""),
      }));
      const plain = await read();
      assert.equal(plain.rides[0], plain.rides[1]);
      assert.deepEqual(plain.cards.map((c) => c.slice(1)), Array(12).fill(["each way", false]));
      await apply(page, "ODDCENT");
      for (const cls of ["suv", "electric"]) {
        if (cls === "electric") await requote(page, () => page.click('label[for="bk-c-electric"]'));
        const now = await read();
        assert.deepEqual(now.rides.map(cents).reduce((x, y) => x - y), 1, `${cls} ${now.rides}`);
        assert.deepEqual(now.cards.map((c) => c.slice(1)), now.cards.map(([k]) => ["each way", k !== "vip"]), JSON.stringify(now.cards));
        assert.equal(now.bar, `${now.rides[0]} each way`);
      }
      assert.deepEqual(page.errors, []);
      await ctx.close();
    });

    await check(`U4 ${at}: with a code and a tip the gold line's regular total carries the same tip as the total above it, a percent on the vehicle step or a custom amount in the dialog, so the saving adds up, and No tip or Back names it before the tip`, async () => {
      const { ctx, page } = await open(b, ON, width);
      await stepTwo(page);
      const regular = await total(page);
      const fare = cents(await page.$eval("#price-lines tr", (tr) => tr.cells[1].textContent));
      await apply(page, "WINTER10");
      const saving = Math.min(percentCents(regular, "10"), Math.floor(regular / 2));
      const gold = (cents) => `You save ${cash(saving)} with WINTER10. The regular total is ${cash(cents)}.`;
      const shows = async (shown) => {
        await page.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(shown));
        return [(await state(page)).line, shown];
      };
      assert.deepEqual(await shows(regular - saving), [gold(regular), regular - saving]);
      const tip = percentCents(fare, "15");
      await page.click('label[for="bk-ti-15"]');
      assert.deepEqual(await shows(regular - saving + tip), [gold(regular + tip), regular - saving + tip], "with 15% the regular total is the regular fare's total with the same 15% tip");
      await page.click('label[for="bk-ti-0"]');
      assert.deepEqual(await shows(regular - saving), [gold(regular), regular - saving], "No tip names the regular total before the tip");
      await page.click("#bk-next");
      await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
      for (const [k, v] of Object.entries(ME)) await page.fill(`#bk-${k}`, v);
      await page.click("#bk-submit");
      await page.waitForSelector("#bk-tipd[open]");
      await page.check("#bk-t-custom");
      await page.fill("#bk-tipamt", "40");
      assert.deepEqual(await shows(regular - saving + 4000), [gold(regular + 4000), regular - saving + 4000], "a custom $40 in the dialog adds $40 to the regular total too");
      await page.click("#bk-tipd-x");
      await page.waitForFunction(() => !document.getElementById("bk-tipd").open);
      assert.deepEqual(await shows(regular - saving), [gold(regular), regular - saving], "Back drops the amount from both figures");
      assert.deepEqual(page.errors, []);
      await ctx.close();
    });

    await check(`U4 ${at}: every message of the price step shows under the field with the regular price and is spoken politely`, async () => {
      const { ctx, page } = await open(b, ON, width);
      await stepTwo(page);
      const regular = await total(page);
      for (const [code, reason] of [["WINTR10", "invalid"], ["ENDED1", "ended"], ["USEDUP", "used-up"], ["HELDUP", "held-early"], ["SEDANONLY", "car"], ["CITYONLY", "trip"], ["BIGRIDE", "minimum"], ["A!", "invalid"]]) {
        await apply(page, code);
        const s = await state(page);
        assert.equal(s.message, TEXT[reason], code);
        assert.equal(s.line, "", code);
        assert.equal(s.invalid, "true", code);
        assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById("bk-code-m")).color), await page.evaluate(() => getComputedStyle(document.getElementById("e-code")).color), `${code} is shown in the error colour`);
        assert.equal(await total(page), regular, code);
        assert.equal(s.remove, true, code);
      }
      const s = await state(page);
      assert.ok(s.tags.includes("With SEDANONLY") === false);
      await apply(page, "SEDANONLY");
      const tags = await page.$$eval(".bk-card__price", (o) => o.map((x) => [x.id, (x.querySelector(".bk-ctag") || {}).textContent || ""]));
      assert.deepEqual(tags.filter(([, t]) => t).map(([id]) => id).sort(), ["bk-p-first", "bk-p-sedan"], "covered classes carry the tag, the others their usual price");
      assert.deepEqual(page.errors, []);
      await ctx.close();
    });

    await check(`U4 ${at}: a code refused for the car, the trip or the minimum stays on, every quote after it carries the code, and it applies once the rider changes to a car, a trip or extras it covers, until Clear`, async () => {
      const { ctx, page } = await open(b, ON, width);
      await stepTwo(page);
      const suv = await total(page);
      await requote(page, () => page.click('label[for="bk-c-sedan"]'));
      const sedan = await total(page);
      await requote(page, () => page.click('label[for="bk-c-suv"]'));
      await apply(page, "SEDANONLY");
      assert.deepEqual([(await state(page)).message, await total(page)], [TEXT.car, suv]);
      await requote(page, () => page.click('label[for="bk-c-sedan"]'));
      const saving = Math.min(percentCents(sedan, "10"), Math.floor(sedan / 2));
      const on = await state(page);
      assert.deepEqual([on.message, on.invalid, await total(page), page.bodies.at(-1).code], [`SEDANONLY applied. You save ${cash(saving)}.`, null, sedan - saving, "SEDANONLY"]);
      await requote(page, () => page.click('label[for="bk-c-suv"]'));
      assert.deepEqual([(await state(page)).message, await total(page), page.bodies.at(-1).code], [TEXT.car, suv, "SEDANONLY"]);
      await requote(page, () => page.click("#bk-code-x"));
      assert.deepEqual([(await state(page)).message, await total(page), page.bodies.at(-1).code], ["", suv, undefined]);
      await requote(page, () => page.click('label[for="bk-c-sedan"]'));
      await apply(page, "MIN180");
      assert.deepEqual([(await state(page)).message, await total(page)], [TEXT["minimum-180"], sedan]);
      await requote(page, () => page.check("#bk-meet"));
      const meet = cents(await page.textContent("#bk-meet-p"));
      assert.ok(sedan < 18000 && sedan + meet >= 18000, `${sedan} ${meet}`);
      assert.deepEqual([(await state(page)).message, await total(page), page.bodies.at(-1).code], ["MIN180 applied. You save $20.00.", sedan + meet - 2000, "MIN180"]);
      await requote(page, () => page.check("#bk-meet-no"));
      await apply(page, "HOURONLY");
      assert.equal((await state(page)).message, TEXT["trip-hourly"]);
      await page.click("#bk-edit");
      await page.click('label[for="bk-hour"]');
      await Promise.all([answered(page), page.click("#bk-view")]);
      await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
      await settled(page);
      await priced(page);
      const hourly = page.bodies.at(-1);
      assert.deepEqual([hourly.trip_type, hourly.code], ["hour", "HOURONLY"]);
      assert.match((await state(page)).message, /^HOURONLY applied\. You save \$\d+\.\d\d\.$/);
      assert.deepEqual(page.errors, []);
      await ctx.close();
    });

    await check(`U4 ${at}: Pay with a code refused for the car still sends the code, so Pay is refused on the code field and never falls back to the full price, back on the price step the reason shows once, and the car it covers prices with the code and no reason left on`, async () => {
      const { ctx, page } = await open(b, ON, width);
      await stepTwo(page);
      await requote(page, () => page.click('label[for="bk-c-sedan"]'));
      const sedan = await total(page);
      await requote(page, () => page.click('label[for="bk-c-suv"]'));
      await apply(page, "SEDANONLY");
      await page.click("#bk-next");
      await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
      for (const [k, v] of Object.entries(ME)) await page.fill(`#bk-${k}`, v);
      await payTip(page);
      await page.waitForFunction((t) => document.getElementById("book-form").dataset.step === "options" && document.getElementById("bk-code-m").textContent === t, TEXT.car);
      assert.deepEqual([page.bodies.filter((x) => x.action === "pay").map((x) => x.code), await page.textContent("#e-code")], [["SEDANONLY"], TEXT.car]);
      await settled(page);
      await priced(page);
      const shown = (t) => page.evaluate((x) => [...document.querySelectorAll("#book-form *")].filter((el) => el.textContent === x && !el.closest(".sr-only") && el.getClientRects().length && getComputedStyle(el).visibility !== "hidden").length, t);
      assert.deepEqual([await shown(TEXT.car), await page.evaluate(() => document.getElementById("e-code").classList.contains("is-on")), (await state(page)).invalid], [1, false, "true"]);
      await requote(page, () => page.click('label[for="bk-c-sedan"]'));
      const saving = Math.min(percentCents(sedan, "10"), Math.floor(sedan / 2));
      assert.deepEqual([(await state(page)).message, await total(page), page.bodies.at(-1).code], [`SEDANONLY applied. You save ${cash(saving)}.`, sedan - saving, "SEDANONLY"]);
      assert.deepEqual([await page.evaluate(() => document.getElementById("e-code").classList.contains("is-on")), await shown(TEXT.car), (await state(page)).invalid], [false, 0, null]);
      assert.equal(new URL(page.url()).pathname, "/book");
      assert.deepEqual(page.errors, []);
      await ctx.close();
    });

    await check(`U4 ${at}: with the code service down the price step says codes cannot be checked and keeps the regular price`, async () => {
      const { ctx, page } = await open(b, DOWN, width);
      await stepTwo(page);
      const regular = await total(page);
      await apply(page, "WINTER10");
      assert.equal((await state(page)).message, TEXT.down);
      assert.equal(await total(page), regular);
      assert.deepEqual(page.errors, []);
      await ctx.close();
    });

    await check(`U4 ${at}: the keyboard reaches Have a code, the field, Apply and Remove code in that order`, async () => {
      const { ctx, page } = await open(b, ON, width);
      await stepTwo(page);
      await page.focus("#bk-code-add");
      await page.keyboard.press("Enter");
      assert.equal(await page.evaluate(() => document.activeElement.id), "bk-code-t");
      await page.keyboard.type("SAVE20");
      const tab = engine === "webkit" ? "Alt+Tab" : "Tab";
      await page.keyboard.press(tab);
      assert.equal(await page.evaluate(() => document.activeElement.id), "bk-code-go");
      await requote(page, () => page.keyboard.press("Enter"));
      await page.focus("#bk-code-go");
      await page.keyboard.press(tab);
      const next = await page.evaluate(() => document.activeElement.id);
      assert.ok(["bk-code-x"].includes(next), next);
      assert.match((await state(page)).message, /^SAVE20 applied\. You save \$20\.00\.$/);
      const order = await page.evaluate(() => [...document.querySelectorAll("#bk-code-add, #bk-code-t, #bk-code-go, #bk-code-m, #bk-code-x")].map((x) => x.id));
      assert.deepEqual(order, ["bk-code-add", "bk-code-t", "bk-code-go", "bk-code-m", "bk-code-x"]);
      assert.deepEqual(page.errors, []);
      await ctx.close();
    });

    await check(`U4 ${at}: both guard messages, each with the total shown and the new one, show above Pay when the total or the code changed, with fresh options and no payment`, async () => {
      const { ctx, page } = await open(b, ON, width);
      await stepTwo(page);
      await apply(page, "WINTER10");
      const shown = await total(page);
      await page.click("#bk-next");
      await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
      for (const [k, v] of Object.entries(ME)) await page.fill(`#bk-${k}`, v);
      let tamper = null;
      await page.route("**/api/book", (route) => {
        const body = route.request().postDataJSON();
        if (!tamper || body.action !== "pay") return route.continue();
        const extra = tamper;
        tamper = null;
        return route.continue({ postData: JSON.stringify({ ...body, ...extra }) });
      });
      let press = 0;
      for (const [field, extra, text] of [["shown_cents", { shown_cents: String(shown + 100) }, `The price changed from ${cash(shown + 100)} to ${cash(shown)}.`], ["code_cents", { shown_cents: String(shown + 100), code_cents: "1" }, `This code changed. The price went from ${cash(shown + 100)} to ${cash(shown)}.`]]) {
        tamper = extra;
        const [answer] = await Promise.all([page.waitForResponse((r) => r.url().endsWith("/api/book") && r.request().postDataJSON().action === "pay"), press++ ? page.click("#bk-tipd-go") : payTip(page)]);
        assert.equal(answer.status(), 409, `${field} ${await answer.text()}`);
        await page.waitForFunction((t) => !document.getElementById("price-chg").hidden && document.getElementById("price-chg").textContent === t, text);
        assert.equal(new URL(page.url()).pathname, "/book", field);
        assert.equal(await total(page), shown, field);
        assert.equal(await page.evaluate(() => document.getElementById("book-form").dataset.step), "details", field);
        assert.deepEqual([await page.evaluate(() => document.getElementById("bk-tipd").open), await page.isChecked("#bk-t-0")], [true, true], `${field}: the tip dialog stays open with the choice`);
      }
      const sent = page.bodies.filter((x) => x.action === "pay");
      assert.ok(sent.every((x) => x.code === "WINTER10" && Number(x.shown_cents) === shown && x.code_version), JSON.stringify(sent));
      await Promise.all([page.waitForURL(/\/booking-confirmed/), page.click("#bk-tipd-go")]);
      await page.waitForSelector("#cf-receipt", { state: "visible" });
      const done = await page.evaluate(() => ({
        total: document.getElementById("cf-total").textContent,
        notes: document.getElementById("cf-notes").textContent,
        stored: JSON.parse(sessionStorage.getItem("nlr-book") || "{}"),
        purchases: window.__purchases,
      }));
      assert.equal(done.total, cash(shown));
      assert.match(done.notes, new RegExp(`Includes \\$\\d+\\.\\d\\d off with code WINTER10\\.`));
      assert.equal((done.stored.fields || {}).code, "", "the code is not carried into Book again");
      assert.deepEqual(page.errors, []);
      await ctx.close();
    });

    await check(`U4 ${at}: at Pay a per customer code already used or open for this customer is refused on the code field, back on the price step, and never falls back to the full price`, async () => {
      const { ctx, page } = await open(b, ON, width);
      await stepTwo(page);
      for (const [code, reason] of [["ONCE1", "customer"], ["OPEN1", "customer-open"]]) {
        await apply(page, code);
        await page.click("#bk-next");
        await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
        for (const [k, v] of Object.entries(ME)) await page.fill(`#bk-${k}`, v);
        await payTip(page);
        await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "options" && document.getElementById("e-code").classList.contains("is-on"));
        assert.equal(await page.textContent("#e-code"), TEXT[reason], code);
        assert.equal(new URL(page.url()).pathname, "/book");
      }
      assert.deepEqual(page.errors, []);
      await ctx.close();
    });

    await check(`U4 ${at}: Stripe's back button to #resume restores the applied code with its price`, async () => {
      const { ctx, page } = await open(b, ON, width);
      await stepTwo(page);
      await apply(page, "SAVE20");
      const shown = await total(page);
      await page.click("#bk-next");
      await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
      for (const [k, v] of Object.entries(ME)) await page.fill(`#bk-${k}`, v);
      await page.waitForTimeout(500);
      await page.goto(`${ON.base}/book#resume`, { waitUntil: "load" });
      await page.waitForFunction(() => !document.getElementById("price-save").hidden);
      await priced(page);
      assert.equal(await page.inputValue("#bk-code-t"), "SAVE20");
      assert.equal(await total(page), shown);
      assert.match(await page.textContent("#price-save"), /^You save \$20\.00 with SAVE20\./);
      assert.deepEqual(page.errors, []);
      await ctx.close();
    });
  }
}

const TRIES = await serve({ DISCOUNT_CODES: "on", CODES_MOCK: JSON.stringify(SEEDS) });
servers.push(TRIES);
await check("U4 chromium at 390: after 10 wrong codes the field says too many codes were tried, even for a good code", async () => {
  const { ctx, page } = await open(ENGINES[0][1], TRIES, 390);
  await stepTwo(page);
  for (let i = 0; i < 10; i++) {
    await apply(page, `WRONG${i}X`);
    assert.equal((await state(page)).message, TEXT.invalid);
  }
  await apply(page, "WINTER10");
  assert.equal((await state(page)).message, TEXT.tries);
  await ctx.close();
});

for (const [, b] of ENGINES) await b.close();
servers.forEach((s) => s.child.kill());
if (failures) {
  console.error(`\n${failures} codes-browser check(s) failed`);
  process.exit(1);
}
console.log("\nAll codes-browser checks passed");
process.exit(0);
