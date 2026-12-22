import { join, dirname } from "node:path";
import { readdirSync, existsSync, mkdtempSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import assert from "node:assert/strict";
import { chromium, webkit, firefox } from "playwright";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const api = (f) => import(pathToFileURL(join(ROOT, "api", f)).href);
const { AIRPORT_FARES, AIRPORT_TOTALS, MEET_AND_GREET, STOP_FEE_CENTS, VEHICLES, TIP_PERCENTS, TIP_DEFAULT, TIP_CUSTOM, FEE_PERCENT, percentCents, DISTANCE_RATES, ALL_IN_RATES, TRUE_NORTH_LESS_CENTS, TRUE_NORTH_CAPS, OWNER_FLATS } = await api("_rates.mjs");
const { readPhone } = await api("_phone.mjs");
const { vipCard } = await import("./vip-lib.mjs");
const { rateKey, hourlyPrice, allInTotal, fixPrice, priceLeg } = await api("_trip.mjs");
const { HEADINGS, NOTES, REASONS, POLICY, CANADA_SWAP, ERRORS } = await api("_copy.mjs");

const ENV_KEYS = ["BOOK_MOCK", "PAYMENTS_ENABLED", "PAY_BLACKOUT_DATES", "STRIPE_SECRET_KEY", "VERCEL_ENV", "GOOGLE_MOCK", "FLIGHT_MOCK", "MAP_MOCK", "GOOGLE_MAPS_JS", "GOOGLE_MAPS_SERVER_KEY", "GOOGLE_MAPS_BROWSER_KEY", "GOOGLE_MAPS_SIGNING_SECRET", "FLIGHT_API_KEY", "PLACE_TICKET_SECRET", "SALES_TAX_RATE_ID", "SALES_TAX_PERCENT"];
const nyDate = (days) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + days * 864e5));
const nyClock = (ms) => { const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(ms)).map((x) => [x.type, x.value])); return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`; };
const { MIN_NOTICE_MINUTES, SITE_ORIGIN } = await api("_rates.mjs");
const nyNow = () => nyClock(Date.now() + MIN_NOTICE_MINUTES * 6e4 + 59999);
const firstDay = () => { const n = nyNow(); return n.slice(11) <= "23:50" ? n.slice(0, 10) : new Date(Date.parse(n.slice(0, 10)) + 864e5).toISOString().slice(0, 10); };
const inWindow = () => { const t = nyClock(Math.ceil((Date.now() + 15 * 6e4) / 6e5) * 6e5); return { date: t.slice(0, 10), time: t.slice(11) }; };
const HOUR_NOTE = "For a pickup within the next 30 minutes, email or WhatsApp us.";
const DRIVE_N = "16.8 miles, about 43 min by car. Google Maps";
const DRIVE_SEEN = "16.8 miles, about 43 min by car.";
const DATE = nyDate(3);
const RDATE = new Date(Date.parse(DATE) + 3 * 864e5).toISOString().slice(0, 10);
const YEAR = nyDate(0).slice(0, 4);
const shortDate = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { ...(iso.slice(0, 4) === YEAR && { weekday: "short" }), month: "short", day: "numeric", timeZone: "UTC" }) + (iso.slice(0, 4) !== YEAR ? `, ${iso.slice(0, 4)}` : "");
const cash = (c) => "$" + (c / 100).toLocaleString("en-US", { minimumFractionDigits: 2 });
const ownAt = (key, airport) => (Object.hasOwn(OWNER_FLATS, key) && Object.hasOwn(OWNER_FLATS[key], airport) ? OWNER_FLATS[key][airport] : AIRPORT_TOTALS[key][airport]);
const legOn = (key, airport) => priceLeg(rateKey(key), airport, false, ownAt(rateKey(key), airport));
const FARE = legOn("suv", "jfk").fare;
const FEE = legOn("suv", "jfk").fee;
const TOTAL = legOn("suv", "jfk").total;
const CLASS_KEYS = ["suv", "premium", "vip", "first", "sedan", "electric", "sprinter"];
const SPRINTERS = Object.keys(VEHICLES).filter((k) => VEHICLES[k].cls === "sprinter");
const CARD_KEYS = [...CLASS_KEYS.slice(0, 6), ...SPRINTERS];
const JFK_PLAIN = ["$185.00", "$228.00", "$350.00", "$310.00", "$170.00", "$250.00", "$575.00", "$575.00", "$650.00", "$450.00", "$700.00", "$750.00"];
const order = (byClass, byVan) => [...CLASS_KEYS.slice(0, 6).map(byClass), ...SPRINTERS.map((key) => (key === "sprinter-executive" ? byClass("sprinter") : byVan(key)))];
const AIN = (cls) => cls === "vip" || Object.hasOwn(ALL_IN_RATES, rateKey(cls));
const JFK_CARDS = JFK_PLAIN;
const JFK_ROUTED = [cash(ownAt("suv", "jfk")), cash(allInTotal("premium", 168, ["NY"])), cash(ownAt("vip", "jfk")), cash(ownAt("first", "jfk")), cash(ownAt("sedan", "jfk")), ...JFK_PLAIN.slice(5)];
const ALL_IN_NOTE = NOTES.flatTolled + POLICY.later.waiting;
const ALL_IN_AIRPORT = NOTES.flatTolled + POLICY.later.airport;
const allIn = (cls, tenths, states = ["NY"]) => { const { fare, fee, total } = fixPrice({ tolls: 0 }, allInTotal(rateKey(cls), tenths, states)); return { fare, fee, tolls: 0, total, base: fare }; };
const DIST_CARDS = (total) => order((cls) => cash(total(cls)), (key) => cash(total(key)));
const TOLLS = TOTAL - FARE - FEE;
const L_TAX = "NYC sales tax";
const L_BCF = "Black Car Fund";
const L_FEES = "Service fee";
const L_TOLLS = "Tolls";
const AIRPORT_LINES = [["Fare", cash(FARE)], [L_FEES, cash(FEE)], [L_TOLLS, cash(TOLLS)]];
const RLEG = () => priceLeg("suv", "jfk");
const ROUTED_LINES = () => AIRPORT_LINES;
const TIP25 = percentCents(FARE, "25");
const L_TIP25 = "Tip (25%)";
const ADDS = [["Meet and greet", cash(MEET_AND_GREET)], [L_TIP25, cash(TIP25)]];
const PICKED = TOTAL + MEET_AND_GREET + TIP25;
const PICKED_LINES = [...AIRPORT_LINES, ...ADDS];
const START = TOTAL;
const START_LINES = AIRPORT_LINES;
const START_OF = (k, ap = "jfk") => legOn(k, ap).total;
const plain = async (page) => {
  if (await page.isVisible("#bk-meet-f")) await page.check("#bk-meet-no");
  await priced(page);
};
const picked = async (page) => {
  if (await page.isVisible("#bk-meet-f")) await page.check("#bk-meet");
  await priced(page);
};
const hourly = (vehicle, hours = 3, event = false) => {
  if (!(event && VEHICLES[vehicle].event)) {
    const { fare, fee } = hourlyPrice(vehicle, hours);
    return fare + fee;
  }
  const fare = VEHICLES[vehicle].event * hours;
  return fare + percentCents(fare, FEE_PERCENT);
};

function freePort() {
  return new Promise((resolve) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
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
      if ((await fetch(`${base}/robots.txt`)).ok) return { base, child, log: () => log };
    } catch {}
    await new Promise((r) => setTimeout(r, 50));
  }
  child.kill();
  throw new Error(`dev server did not start\n${log}`);
}

const P = await serve({ BOOK_MOCK: "true", PAYMENTS_ENABLED: "true" });
const G = await serve({ BOOK_MOCK: "true", PAYMENTS_ENABLED: "true", GOOGLE_MOCK: "true", FLIGHT_MOCK: "true" });
const Q = await serve({ BOOK_MOCK: "true" });
process.on("exit", () => [P, G, Q].forEach((s) => s.child.kill()));

const SPY = () => {
  window.__purchases = [];
  let real;
  Object.defineProperty(window, "nlrPaidBooking", {
    configurable: true,
    get: () => real && ((...a) => (window.__purchases.push(a), real(...a))),
    set: (f) => (real = f),
  });
  window.__cls = 0;
  window.__shifts = [];
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) {
      if (e.hadRecentInput) continue;
      window.__cls += e.value;
      window.__shifts.push(e.sources.map((s) => (s.node && (s.node.id || s.node.className || s.node.nodeName)) || "?").join(","));
    }
  }).observe({ type: "layout-shift", buffered: true });
};

let failures = 0;
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
async function check(name, fn) {
  if (ONLY && !ONLY.test(name)) return;
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    console.error(`  FAIL ${name}\n       ${String(err.message).split("\n").slice(0, 12).join("\n       ")}`);
  }
}

const browser = await chromium.launch();

async function context(server, options = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce", ...options });
  ctx.external = [];
  ctx.api = [];
  await ctx.route((url) => !url.href.startsWith(server.base), (route) => {
    ctx.external.push(route.request().url());
    route.fulfill({ status: 204, body: "" });
  });
  ctx.on("request", (r) => r.url().startsWith(`${server.base}/api/`) && ctx.api.push(r.url()));
  if (options.javaScriptEnabled !== false) await ctx.addInitScript(SPY);
  return ctx;
}

async function open(ctx, server, path) {
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  page.errors = [];
  page.failed = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/Failed to (load resource|preconnect)/.test(m.text()) && page.errors.push(m.text()));
  page.on("requestfailed", (r) => r.url().startsWith(server.base) && page.failed.push(`${r.url()} ${r.failure()?.errorText}`));
  page.on("response", (r) => r.url().startsWith(server.base) && !r.url().includes("/api/") && r.status() >= 400 && page.failed.push(`${r.status()} ${r.url()}`));
  const click = page.click.bind(page);
  page.click = async (sel, o) => {
    if (typeof sel === "string" && /bk-c-sprinter-(luxury-jet|presidential|limo|white-limo)\b/.test(sel) && (await page.isVisible("#bk-sx").catch(() => false))) await click("#bk-sx");
    return click(sel, o);
  };
  const fill = page.fill.bind(page);
  page.fill = async (sel, value, o) => {
    if ((sel === "#bk-from" || sel === "#bk-to") && value) await oneWay(page);
    return fill(sel, value, o);
  };
  await page.goto(`${server.base}${path}`, { waitUntil: "load" });
  return page;
}

const rows = (page, end) => page.$$eval(`#bk-${end}-list [role=option]`, (o) => o.map((x) => [x.dataset.kind, x.getAttribute("aria-label") || x.querySelector(".bk-opt__main").textContent, (x.querySelector(".bk-opt__area") || {}).textContent || ""]));
const mains = async (page, end) => (await rows(page, end)).filter((r) => r[0] === "local").map((r) => r[1]);
async function oneWay(page) {
  if (!page.keepReturn && (await page.isChecked("#bk-return").catch(() => false))) await page.click('label[for="bk-one"]');
}
async function addReturn(page) {
  if (await page.isChecked("#bk-return")) await page.click('label[for="bk-one"]');
  await page.click('label[for="bk-return"]');
  page.keepReturn = true;
}
async function removeReturn(page) {
  await page.click('label[for="bk-one"]');
  page.keepReturn = false;
}
async function type(page, end, text) {
  if (end === "from" || end === "to") await oneWay(page);
  await page.fill(`#bk-${end}`, "");
  await page.click(`#bk-${end}`);
  await page.keyboard.type(text);
}
async function place(page, end, text, label) {
  await type(page, end, text);
  if (label) await page.locator(`#bk-${end}-list [role=option][aria-label="${label}"], #bk-${end}-list [role=option][aria-label="${label.replace(/^(.*? \(\w+\)), (.+)$/, "$2, $1")}"], #bk-${end}-list [role=option]:has-text("${label}")`).first().click();
  else await page.keyboard.press("Escape");
}
const scrollIdle = (page) => page.waitForFunction(() => new Promise((ok) => { let y = scrollY, n = 0; const t0 = performance.now(); const t = () => (scrollY === y ? ++n : ((y = scrollY), (n = 0)), n > 8 && performance.now() - t0 > 200 ? ok(true) : requestAnimationFrame(t)); requestAnimationFrame(t); }), null, { timeout: 6000 });
async function pickDate(page, btn, iso) {
  if (!(await page.evaluate((b) => { const k = document.getElementById("bk-cal"); return !k.hidden && k.previousElementSibling === document.querySelector(b); }, btn))) await page.click(btn);
  await scrollIdle(page);
  for (let i = 0; i < 14 && !(await page.$(`#bk-cal [data-day="${iso}"]`)); i++) {
    const back = await page.evaluate((day) => { const first = document.querySelector("#bk-cal [data-day]"); return Boolean(first) && day < first.dataset.day; }, iso);
    await page.click(`#bk-cal .bk-cal__nav[data-dir="${back ? -1 : 1}"]`);
  }
  await page.click(`#bk-cal [data-day="${iso}"]`);
}
async function clickTime(page, v) {
  const o = page.locator(`#bk-tm [role=option][data-v="${v}"]`);
  await page.waitForFunction(() => getComputedStyle(document.getElementById("bk-tm")).opacity === "1");
  await scrollIdle(page);
  await o.evaluate((x) => { const l = x.closest("[role=listbox]"), a = x.getBoundingClientRect(), b = l.getBoundingClientRect(); l.scrollTop += a.top - b.top - (b.height - a.height) / 2; });
  await o.click();
}
async function setTime(page, v, sel = "#bk-time") {
  if (!(await page.isVisible(`${sel}-btn`))) return page.selectOption(sel, v);
  if (v === "") return page.selectOption(sel, v, { force: true });
  if ((await page.getAttribute(`${sel}-btn`, "aria-expanded")) !== "true") await page.click(`${sel}-btn`);
  await clickTime(page, v);
  await page.waitForFunction(([s, x]) => document.querySelector(s).value === x && document.getElementById("bk-tm").hidden, [sel, v]);
}
async function trip(page, { from = ["jfk t4", "John F. Kennedy (JFK), Terminal 4"], to = ["350 5th Ave, New York, NY 10118"], date = DATE, time = "12:40" } = {}) {
  await place(page, "from", ...from);
  if (to) await place(page, "to", ...to);
  await pickDate(page, "#bk-date-btn", date);
  await setTime(page, time);
}
const priced = (page) => page.waitForFunction(() => !document.getElementById("price").hidden && /\d/.test((document.getElementById("price-total").firstChild || {}).textContent) && !document.getElementById("price-total").getAttribute("aria-busy") && !document.getElementById("bk-wait").textContent.startsWith("Finding"));
async function view(page) {
  await page.click("#bk-view");
  await page.waitForFunction(() => !document.getElementById("bk-wait").textContent.startsWith("Finding") && !/^(|\.\.\.)$/.test(document.getElementById("bk-p-suv").textContent));
}
const wide = (page) => page.evaluate(() => matchMedia("(min-width:1024px)").matches);
async function next(page) {
  await page.click("#bk-next");
  await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
}
const ME = { name: "Ana Lopez", email: "ana.lopez@example.com", phone: "+1 212 555 0100" };
async function details(page, d = ME) {
  for (const [k, v] of Object.entries(d)) await page.fill(`#bk-${k}`, v);
}
const go = async () => "#bk-next";
async function tap(page, sel) {
  const [x, y] = await page.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
  await page.mouse.click(x, y);
}
const showBar = (page) => page.evaluate(() => scrollTo({ top: Math.max(0, document.getElementById("bk-search").getBoundingClientRect().bottom + scrollY + 24 - innerHeight), behavior: "instant" }));
const payBtn = async () => "#bk-submit";
async function pillRoom(page) {
  await page.addStyleTag({ content: ".bk-page{padding-bottom:100vh}" });
}
async function tipGo(page, tip = "0") {
  await page.waitForSelector("#bk-tipd[open]");
  await page.check(`#bk-t-${tip}`);
  await page.click("#bk-tipd-go");
}
async function tipShown(page, tip) {
  await page.click("#bk-submit");
  await page.waitForSelector("#bk-tipd[open]");
  const before = await page.evaluate(() => [[...document.querySelectorAll("[name=tip]:checked")].map((x) => x.value), document.activeElement.id]);
  await page.check(`#bk-t-${tip}`);
  const shown = await page.evaluate((t) => [(document.querySelector(`label[for="bk-t-${t}"]`) || {}).textContent || "", document.getElementById("bk-tipd-t").textContent.replace(/\s+/g, " ")], tip);
  const box = await panel(page);
  await page.click("#bk-tipd-x");
  await page.waitForFunction(() => !document.getElementById("bk-tipd").open);
  return [...before, ...shown, box];
}
async function payTip(page, tip = "0", btn = "#bk-submit") {
  if (!(await page.evaluate(() => document.getElementById("book-form").classList.contains("is-js")))) {
    await page.check(`#bk-t-${tip}`);
    return page.click(btn);
  }
  await page.click(btn);
  await tipGo(page, tip);
}
const panel = (page) =>
  page.evaluate(() => ({
    lines: [...document.querySelectorAll("#price-lines tr:not(.bk-hint)")].map((tr) => [tr.cells[0].textContent, tr.cells[1].textContent]),
    total: (document.getElementById("price-total").firstChild || {}).textContent,
    notes: ((n) => { const c = n.cloneNode(true); c.querySelectorAll(".sr-only").forEach((x) => x.remove()); return c.textContent; })(document.getElementById("price-notes")),
  }));
const cards = (page) => page.$$eval(".bk-card__price", (o) => o.map((x) => (x.querySelector(".bk-fig") || x).textContent));
const scopes = (page) => page.$$eval(".bk-card__price", (o) => o.map((x) => (x.querySelector(".bk-scope") || {}).textContent || ""));
const waText = async (page, sel) => decodeURIComponent((await page.getAttribute(sel, "href")).split("?text=")[1] || "");
const CHROME_WA = ".site-footer a[data-wa]";
async function pax(page, n) {
  for (let i = 0; i < 14; i++) {
    const v = +(await page.inputValue("#bk-pax"));
    if (v === n) return;
    await page.click(v < n ? '#bk-pax-f [aria-label="More passengers"]' : '#bk-pax-f [aria-label="Fewer passengers"]');
  }
  throw new Error(`the stepper did not reach ${n}`);
}
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const cls = (page) => page.evaluate(() => [window.__cls, window.__shifts]);
const settle = (page, ms = 1500) => page.waitForTimeout(ms);
const blank = (page) => page.evaluate(() => { const e = document.getElementById("bk-date"); e.value = ""; e.dispatchEvent(new Event("change", { bubbles: true })); });

for (const [width, height] of [[390, 844], [1440, 900]]) {
  const ctx = await context(P, { viewport: { width, height } });
  for (const path of ["/", "/book", "/locations/jfk-airport", "/locations/laguardia-airport", "/locations/manhattan", "/chauffeur-service-nyc"]) {
    await check(`B1 ${path} at ${width}: no console error, no failed request, no /api call, CLS 0 on load`, async () => {
      const page = await open(ctx, P, path);
      await settle(page);
      assert.deepEqual(page.errors, []);
      assert.deepEqual(page.failed, []);
      assert.deepEqual(ctx.api, []);
      const [value, shifts] = await cls(page);
      assert.equal(value, 0, shifts.join(" | "));
      assert.ok(await page.evaluate(() => document.getElementById("book-form").classList.contains("is-js") && document.getElementById("book-form").noValidate));
      assert.equal(await page.getAttribute("#bk-from", "list"), null);
      assert.deepEqual(await page.evaluate(() => ["role", "aria-autocomplete", "aria-expanded", "aria-controls"].map((a) => document.getElementById("bk-to").getAttribute(a))), ["combobox", "list", "false", "bk-to-list"]);
      assert.equal(await page.isVisible("#bk-date"), false);
      assert.equal(await page.isVisible("#bk-date-btn"), true);
      await page.close();
    });
  }
  await ctx.close();
}

{
  const ctx = await context(P);
  const page = await open(ctx, P, "/book");
  await check("B2 an empty box shows the four airport chips on focus with no active row, ArrowDown activates row 1, and only the flight probe calls the server", async () => {
    await page.click("#bk-from");
    assert.deepEqual([await page.getAttribute("#bk-from", "aria-expanded"), await page.isVisible("#bk-from-pop"), await page.getAttribute("#bk-from", "aria-activedescendant")], ["true", true, null]);
    assert.deepEqual(await page.$$eval("#bk-from-list [role=option]", (o) => o.map((x) => [x.textContent, x.getAttribute("aria-label")])), [["JFK", "JFK, John F. Kennedy"], ["LaGuardia", "LaGuardia (LGA)"], ["Newark", "Newark Liberty (EWR)"], ["Teterboro", "Teterboro (TEB)"]]);
    assert.ok(await page.$("#bk-from-list .bk-grp--chips"));
    assert.equal(await page.$("#bk-from-list [aria-selected=true]"), null);
    assert.equal(await page.textContent("#bk-from-g1"), "Airports");
    assert.equal(await page.textContent("#bk-status"), "4 suggestions");
    await page.keyboard.press("ArrowDown");
    assert.equal(await page.getAttribute("#bk-from", "aria-activedescendant"), "bk-from-o0");
    assert.equal(await page.getAttribute("#bk-from-o0", "aria-selected"), "true");
    assert.deepEqual(ctx.api, [`${P.base}/api/flight`]);
    await page.keyboard.press("Escape");
  });
  await check("B2 local ranking: the examples of the contract", async () => {
    const want = {
      jfk: ["John F. Kennedy (JFK)", "Terminal 1, John F. Kennedy (JFK)", "Terminal 4, John F. Kennedy (JFK)", "Terminal 5, John F. Kennedy (JFK)", "Terminal 7, John F. Kennedy (JFK)", "Terminal 8, John F. Kennedy (JFK)"],
      lga: ["LaGuardia (LGA)", "Terminal A, LaGuardia (LGA)", "Terminal B, LaGuardia (LGA)", "Terminal C, LaGuardia (LGA)"],
      "terminal b": ["Terminal B, LaGuardia (LGA)", "Terminal B, Newark Liberty (EWR)"],
      teterboro: ["Teterboro (TEB)", "Teterboro (TEB), Atlantic Aviation", "Teterboro (TEB), Jet Aviation", "Teterboro (TEB), Signature Aviation East", "Teterboro (TEB), Signature Aviation South", "Teterboro (TEB), Signature Aviation West"],
      edition: [],
    };
    for (const [q, list] of Object.entries(want)) {
      await type(page, "from", q);
      assert.deepEqual(await mains(page, "from"), list, q);
    }
    for (const [q, first] of [["kennedy", "John F. Kennedy (JFK)"], ["newark", "Newark Liberty (EWR)"], ["islip", "Long Island MacArthur (ISP)"], ["white plains", "Westchester County (HPN)"]]) {
      await type(page, "from", q);
      assert.equal((await mains(page, "from"))[0], first, q);
    }
    for (const [q, first] of [["jfk airport terminal 4", "Terminal 4, John F. Kennedy (JFK)"], ["kennedy terminal 4", "Terminal 4, John F. Kennedy (JFK)"], ["newark international", "Newark Liberty (EWR)"], ["lga b", "Terminal B, LaGuardia (LGA)"], ["ewr c", "Terminal C, Newark Liberty (EWR)"]]) {
      await type(page, "from", q);
      assert.equal((await mains(page, "from"))[0], first, q);
    }
    await type(page, "from", "j");
    assert.deepEqual([await page.isHidden("#bk-from-pop"), await page.$$eval("#bk-from-list [role=option]", (o) => o.map((x) => x.textContent)), await page.$$eval("#bk-from-list [role=option] b", (o) => o.length)], [false, ["JFK", "LaGuardia", "Newark", "Teterboro"], 0], "one character matches nothing and keeps the open list as it was, so it does not close and reopen");
    await page.fill("#bk-from", "");
    assert.deepEqual(await page.$$eval("#bk-from-list [role=option]", (o) => o.map((x) => x.textContent)), ["JFK", "LaGuardia", "Newark", "Teterboro"], "an emptied box shows the airport chips again");
    await page.keyboard.press("Escape");
    assert.deepEqual(ctx.api.filter((u) => !u.endsWith("/api/places") && !u.endsWith("/api/flight")), []);
  });
  await check("B2 the typed part is bold, the typed row comes last and Google rows are absent without mocks", async () => {
    await type(page, "from", "jfk");
    assert.equal(await page.textContent("#bk-from-o0 b"), "JFK");
    const r = await rows(page, "from");
    assert.deepEqual(r[r.length - 1].slice(0, 2), ["typed", "Use “jfk”"]);
    assert.equal(await page.$("#bk-from-g2"), null);
    assert.ok(await page.$('#bk-from-o0 use[href="#i-plane-arrive"]'));
    await type(page, "to", "lga");
    assert.ok(await page.$('#bk-to-o0 use[href="#i-plane-depart"]'));
    await page.keyboard.press("Escape");
  });
  await check("B2 keys: ArrowDown and ArrowUp move the highlight, Enter picks, the id is set and focus moves on", async () => {
    await page.fill("#bk-to", "");
    await type(page, "from", "jfk");
    assert.equal(await page.getAttribute("#bk-from", "aria-activedescendant"), null, "the list opens with no active row");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    assert.equal(await page.getAttribute("#bk-from", "aria-activedescendant"), "bk-from-o2");
    assert.deepEqual(await page.$eval("#bk-from-o2", (o) => [o.querySelector(".bk-opt__main").textContent, o.querySelector(".bk-opt__sub").textContent, o.getAttribute("aria-label")]), ["Terminal 4", "John F. Kennedy (JFK)", "Terminal 4, John F. Kennedy (JFK)"]);
    await page.keyboard.press("Enter");
    assert.deepEqual([await page.inputValue("#bk-from"), await page.inputValue("#bk-from-id"), await page.inputValue("#bk-from-ticket")], ["JFK Terminal 4", "jfk-t4", ""]);
    assert.equal(await page.isVisible("#bk-from-pop"), false);
    assert.equal(await page.evaluate(() => document.activeElement.id), "bk-to");
    assert.equal(await page.isVisible("#bk-flight"), true, "an airport pickup shows the flight number");
    assert.equal(await page.getAttribute("#book-form", "data-step"), "search");
  });
  await check("B2 after a pick the next box stays closed, a tap on Date picks nothing, and an airport pickup lists no airport for an empty drop-off", async () => {
    assert.deepEqual([await page.getAttribute("#bk-to", "aria-expanded"), await page.isVisible("#bk-to-pop")], ["false", false]);
    await page.click("#bk-date-btn");
    assert.deepEqual([await page.inputValue("#bk-from"), await page.inputValue("#bk-to")], ["JFK Terminal 4", ""]);
    await page.keyboard.press("Escape");
    await page.focus("#bk-to");
    await page.keyboard.press("ArrowDown");
    assert.equal(await page.getAttribute("#bk-to", "aria-expanded"), "false");
  });
  await check("B2 Escape and Tab close the list and keep the text without a pick, typing clears the hidden id", async () => {
    await type(page, "to", "jfk");
    await page.keyboard.press("Escape");
    assert.equal(await page.isVisible("#bk-to-pop"), false);
    assert.equal(await page.inputValue("#bk-to"), "jfk");
    await page.keyboard.press("ArrowDown");
    assert.equal(await page.isVisible("#bk-to-pop"), true);
    await page.keyboard.press("Tab");
    assert.equal(await page.isVisible("#bk-to-pop"), false);
    assert.equal(await page.inputValue("#bk-to"), "jfk");
    await page.click("#bk-from");
    await page.keyboard.press("End");
    await page.keyboard.type(" x");
    assert.deepEqual([await page.inputValue("#bk-from-id"), await page.inputValue("#bk-from-ticket")], ["", ""]);
    await page.keyboard.press("Escape");
  });
  await check("B2 the clear button empties the box and its hidden fields", async () => {
    await place(page, "from", "jfk", "John F. Kennedy (JFK), Terminal 5");
    assert.equal(await page.isVisible("#bk-from-x"), true);
    await page.click("#bk-from-x");
    assert.deepEqual([await page.inputValue("#bk-from"), await page.inputValue("#bk-from-id")], ["", ""]);
    assert.equal(await page.evaluate(() => document.activeElement.id), "bk-from");
    assert.equal(await page.isVisible("#bk-from-x"), false);
    await page.keyboard.press("Escape");
  });
  await check("B3 the typed row shows the server area, then the badge, with no Google group without mocks", async () => {
    for (const [text, area] of [["350 5th Ave, 10118", "Manhattan"], ["350 5th Ave", "ZIP code needed"], ["Hoboken, NJ 07030", "Outside New York City"]]) {
      await type(page, "to", text);
      await page.waitForFunction((a) => document.querySelector('#bk-to-list [data-kind="typed"] .bk-opt__area')?.textContent === a, area);
      assert.equal(await page.$("#bk-to-g2"), null);
      assert.equal(await page.$("#bk-to-pop .bk-attr"), null);
      await page.keyboard.press("Escape");
      assert.equal(await page.textContent("#bk-to-area"), area);
      assert.equal(await page.isVisible("#bk-to-area"), true);
      assert.deepEqual([await page.getAttribute("#bk-to", "aria-describedby"), await page.textContent("#bk-status")], [area === "ZIP code needed" ? "e-to-zip bk-to-area" : "bk-to-area", `Drop-off: ${area}`]);
      assert.equal(await page.isVisible("#e-to-zip"), area === "ZIP code needed", "the ZIP hint shows as a hint once the box is left with an unknown area");
      assert.equal(await page.getAttribute("#bk-to", "aria-invalid"), null, "a ZIP hint is never an error");
      const [badgeTop, badgeBottom, inputTop, inputBottom, cut] = await page.evaluate(() => {
        const b = document.getElementById("bk-to-area"), r = b.getBoundingClientRect(), i = document.getElementById("bk-to").getBoundingClientRect();
        return [r.top, r.bottom, i.top, i.bottom, b.scrollWidth > b.clientWidth];
      });
      assert.ok(badgeBottom - inputTop <= 26 || badgeTop >= inputBottom - 1, `the badge sits in the label row or under the box (${badgeTop - inputTop}px)`);
      assert.equal(cut, false, "the badge text is not cut");
    }
    assert.deepEqual(page.errors, []);
  });
  await page.close();
  await ctx.close();
}

{
  const ctx = await context(P);
  const page = await open(ctx, P, "/book");
  await check("B3 without keys an unplaced end shows its ZIP hint, not an error, Book your ride passes on the first press to the unplaced row, and its Edit trip returns to that box", async () => {
    await place(page, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await type(page, "to", "edition");
    await page.waitForFunction(() => document.querySelector('#bk-to-list [data-kind="typed"] .bk-opt__area')?.textContent === "ZIP code needed");
    await page.keyboard.press("Escape");
    assert.deepEqual([await page.isVisible("#e-to-zip"), await page.getAttribute("#bk-to", "aria-invalid")], [true, null]);
    await pickDate(page, "#bk-date-btn", DATE);
    await setTime(page, "12:40");
    await page.click("#bk-view");
    await page.waitForSelector("#q-unplaced", { state: "visible" });
    assert.equal(await page.getAttribute("#book-form", "data-step"), "options");
    assert.equal((await page.textContent("#q-unplaced p")).trim(), REASONS.unplaced.text);
    assert.ok(!REASONS.unplaced.text.includes("from the list"));
    assert.equal(await page.textContent("#bk-bar-q"), "Add the ZIP code to see the price");
    await page.click("#q-edit");
    assert.deepEqual([await page.getAttribute("#book-form", "data-step"), await page.isVisible("#e-to-zip"), await page.evaluate(() => document.activeElement.id)], ["search", true, "bk-to"]);
    await page.fill("#bk-to", "The New York EDITION, 10010");
    await view(page);
    await priced(page);
    assert.equal(await page.$eval("#price-total", (x) => (x.firstChild || {}).textContent || ""), cash(START), "the JFK pickup prices on Curbside pickup and no gratuity, the defaults it opens on");
  });
  await check("B3 a missing pickup time shows its message under Pickup time", async () => {
    await page.click("#bk-edit");
    await setTime(page, "");
    await page.click("#bk-view");
    assert.deepEqual([await page.isVisible("#e-time"), await page.isVisible("#e-date"), await page.evaluate(() => document.activeElement.id)], [true, false, "bk-time-btn"]);
    assert.deepEqual(await page.evaluate(() => ["aria-invalid", "aria-describedby"].map((a) => document.getElementById("bk-time-btn").getAttribute(a))), ["true", "e-time"], "the error marks the time field the rider sees");
    assert.ok(await page.evaluate(() => document.getElementById("bk-time-f").contains(document.getElementById("e-time"))));
  });
  await page.close();
  await ctx.close();
}

{
  const ctx = await context(G);
  const page = await open(ctx, G, "/book");
  const routeBodies = [];
  const optionBodies = [];
  page.on("request", (r) => r.url().endsWith("/api/route") && routeBodies.push(JSON.parse(r.postData())));
  page.on("request", (r) => r.url().endsWith("/api/book") && r.method() === "POST" && JSON.parse(r.postData() || "{}").action === "options" && optionBodies.push(JSON.parse(r.postData())));
  await check("B4 with GOOGLE_MOCK, edition shows the Google group with its attribution and the typed row", async () => {
    await type(page, "from", "edition");
    await page.waitForSelector("#bk-from-g2");
    assert.equal(await page.textContent("#bk-from-g2"), "Google Maps results");
    const r = await rows(page, "from");
    assert.deepEqual(r.map((x) => x[0]), ["google", "typed"]);
    assert.equal(r[0][1], "The New York EDITION");
    assert.equal(await page.textContent("#bk-from-o0 b"), "EDITION");
    assert.equal(await page.textContent("#bk-from-o0 .bk-opt__sub"), "Madison Avenue, New York, NY", "Google rows drop the trailing USA");
    assert.ok(await page.$('#bk-from-o0 use[href="#i-building"]'));
    assert.equal(await page.textContent("#bk-from-pop .bk-attr"), "Google Maps");
    assert.equal(await page.getAttribute("#bk-from-pop .bk-attr", "translate"), "no");
    assert.equal(await page.$("#bk-from-g1"), null, "no local airport row for edition");
  });
  await check("B4 picking the Google row writes its text, stores a ticket and moves on", async () => {
    await page.keyboard.press("Enter");
    assert.equal(await page.inputValue("#bk-from"), "The New York EDITION, Madison Avenue, New York, NY", "the field reads like the row, without the trailing USA");
    await page.waitForFunction(() => /^v1\./.test(document.getElementById("bk-from-ticket").value));
    assert.equal(await page.inputValue("#bk-from-id"), "");
    assert.equal(await page.evaluate(() => document.activeElement.id), "bk-to");
    assert.equal(await page.isVisible("#bk-flight"), false, "a hotel pickup shows no flight number");
  });
  await check("B4 the hotel to JFK trip prices from the ticket", async () => {
    await place(page, "to", "jfk", "John F. Kennedy (JFK), Terminal 4");
    await pickDate(page, "#bk-date-btn", DATE);
    await setTime(page, "12:40");
    await view(page);
    await priced(page);
    assert.deepEqual(await cards(page), JFK_ROUTED, "the Business SUV keeps $185, the Executive Sedan $170 and First Class $310 from Manhattan, and the Business Premium SUV is priced on the 16.8 mile route");
    assert.deepEqual((await panel(page)).lines, ROUTED_LINES(), "a hotel pickup has no Where we meet and opens on no gratuity");
    assert.equal(await page.isVisible("#bk-meet-f"), false);
  });
  await check("B8 with GOOGLE_MOCK on a phone the route map shows above the summary card at the size the options request asked for, with no separate route request, the route list in the summary card carries the drive time, the note the miles and minutes with the Google attribution, and the drive line stays hidden", async () => {
    await page.waitForFunction(() => /About/.test(document.querySelector("#bk-route .bk-route__z")?.textContent || ""));
    await page.waitForSelector("#bk-map img");
    assert.equal(routeBodies.length, 0, "the options answer carries the route of an airport ride now");
    const inner = await page.evaluate(() => { const m = document.getElementById("bk-map"); return { width: m.clientWidth, height: m.clientHeight }; });
    assert.deepEqual([await page.isVisible("#bk-map"), JSON.parse(optionBodies.filter((b) => b.map).at(-1).map)], [true, inner]);
    assert.deepEqual(await page.$$eval("#bk-route li", (l) => l.map((x) => x.textContent)), ["12:40 PMThe New York EDITION, Madison Avenue, New York, NY", "About 1:25 PMJFK Terminal 4"]);
    assert.equal(await page.textContent("#bk-route-n"), DRIVE_N);
    assert.equal((await page.innerText("#bk-route-n")).trim(), DRIVE_SEEN, "beside the map image its own Google logo is the attribution");
    assert.equal(await page.getAttribute("#bk-route-n .bk-attr", "translate"), "no");
    assert.deepEqual([await page.isVisible("#bk-drive"), await page.evaluate(() => document.getElementById("bk-route").closest("#bk-side .bk-pay") !== null)], [false, true]);
  });
  await check("B6 with FLIGHT_MOCK, EK201 three days ahead: Checking EK 201..., then the card with only the scheduled time, and Set pickup to from it", async () => {
    await page.click("#bk-edit");
    await place(page, "from", "jfk", "John F. Kennedy (JFK), Terminal 4");
    await place(page, "to", "350 5th Ave, New York, NY 10118");
    await page.route("**/api/flight", async (route) => (route.request().postData() || "").includes('"number"') ? (await new Promise((r) => setTimeout(r, 600)), route.continue().catch(() => {})) : route.continue());
    await page.fill("#bk-flight", "ek 201");
    await page.waitForFunction(() => document.getElementById("bk-flight-status").textContent === "Checking EK 201\u2026" && document.querySelector("#bk-flight-status .bk-ring[aria-hidden=true]"));
    await page.unroute("**/api/flight");
    await page.waitForFunction(() => document.querySelector("#bk-flight-status .bk-flc"));
    assert.equal(await page.textContent("#bk-flight-status b"), "EK 201 from Dubai lands 2:55 PM at Terminal 4.");
    assert.equal(await page.evaluate(() => document.getElementById("book-form").classList.contains("fl-off")), false);
    assert.equal(await page.textContent("#bk-flight-status"), "EK 201 from Dubai lands 2:55 PM at Terminal 4.Set pickup to 3:00 PM");
    assert.equal(await page.textContent("#bk-flight-status button"), "Set pickup to 3:00 PM");
    await page.click("#bk-flight-status button");
    assert.deepEqual([await page.inputValue("#bk-time"), await page.textContent("#bk-flight-status button"), await page.getAttribute("#bk-flight-status button", "aria-disabled"), await page.textContent("#bk-status")], ["15:00", "Pickup set to 3:00 PM", "true", "Pickup time set to 3:00 PM."]);
    assert.deepEqual(await page.evaluate(() => [document.getElementById("bk-time-f").classList.contains("is-tint"), document.getElementById("bk-time-btn").textContent]), [true, "3:00 PM"], "the time field shows the new time with the brief tint");
  });
  await check("B6 with FLIGHT_MOCK, EK201 tomorrow is live: lands at the scheduled time, now the estimate, and Set pickup to from the estimate", async () => {
    await pickDate(page, "#bk-date-btn", nyDate(1));
    await page.waitForFunction(() => document.getElementById("bk-flight-status").textContent.includes(", now "));
    assert.equal(await page.textContent("#bk-flight-status"), "EK 201 from Dubai lands 2:55 PM, now 3:10 PM, at Terminal 4.Set pickup to 3:10 PM");
    await page.click("#bk-flight-status button");
    assert.equal(await page.inputValue("#bk-time"), "15:10");
    await pickDate(page, "#bk-date-btn", DATE);
    await page.waitForFunction(() => /lands 2:55 PM at Terminal 4\.Set pickup/.test(document.getElementById("bk-flight-status").textContent));
  });
  await check("B6 only Delayed, Canceled and Diverted add a status word: Unknown, no status and Expected show none (P05)", async () => {
    const answer = (number, status) => ({ kind: "ok", flight: { airline: "Emirates", number, origin: { city: "Dubai", iata: "DXB" }, destination: { city: "New York", iata: "JFK" }, terminal: "4", scheduled: `${DATE} 14:55`, estimated: "", status, updated: "" } });
    await page.route("**/api/flight", (route) => {
      const body = JSON.parse(route.request().postData() || "{}");
      if (body.number === "EK203") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(answer("EK 203", "Unknown")) });
      if (body.number === "EK204") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(answer("EK 204", "")) });
      if (body.number === "EK205") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(answer("EK 205", "Delayed")) });
      return route.continue();
    });
    await page.fill("#bk-flight", "EK203");
    await page.waitForFunction(() => document.getElementById("bk-flight-status").textContent.includes("EK 203"));
    assert.equal(await page.textContent("#bk-flight-status"), "EK 203 from Dubai lands 2:55 PM at Terminal 4.Set pickup to 3:00 PM");
    await page.fill("#bk-flight", "EK204");
    await page.waitForFunction(() => document.getElementById("bk-flight-status").textContent.includes("EK 204"));
    assert.equal(await page.textContent("#bk-flight-status"), "EK 204 from Dubai lands 2:55 PM at Terminal 4.Set pickup to 3:00 PM");
    await page.fill("#bk-flight", "EK205");
    await page.waitForFunction(() => document.getElementById("bk-flight-status").textContent.includes("EK 205"));
    assert.equal(await page.textContent("#bk-flight-status"), "EK 205 from Dubai lands 2:55 PM at Terminal 4. Delayed.Set pickup to 3:00 PM");
    await page.unroute("**/api/flight");
    await page.fill("#bk-flight", "EK201");
    await page.waitForFunction(() => /EK 201 from Dubai lands 2:55 PM at Terminal 4\.Set pickup/.test(document.getElementById("bk-flight-status").textContent));
  });
  await check("B6 ZZ9999 gives the not found sentence, ZZ5000 the quiet fallback", async () => {
    await page.fill("#bk-flight", "ZZ9999");
    const want = `We couldn't find ZZ 9999 on ${shortDate(DATE)}. Check the number, or book without it.`;
    await page.waitForFunction((w) => document.getElementById("bk-flight-status").textContent === w, want);
    await page.fill("#bk-flight", "ZZ5000");
    await page.waitForFunction(() => document.getElementById("bk-flight-status").textContent === "Set the pickup time to your scheduled landing time. We track your flight.");
  });
  await check("B6 the flight number is optional: no Book without flight number or Add flight number buttons, an empty field books as it is", async () => {
    assert.deepEqual([await page.$("#bk-noflight"), await page.$("#bk-addflight")], [null, null]);
    await page.fill("#bk-flight", "");
    assert.equal(await page.textContent("#bk-flight-status"), "Set the pickup time to your scheduled landing time. We track your flight.");
    assert.equal(await page.isVisible("#bk-flight"), true);
  });
  await page.close();
  await ctx.close();
}

{
  const ctx = await context(P);
  const page = await open(ctx, P, "/book");
  await check("B5 the calendar: today marked current and bookable online until its last hour, past days disabled, it opens on the date that filled in by itself, or with no date on the first bookable day, New York time, keys, Escape returns focus", async () => {
    const auto = await page.inputValue("#bk-date");
    await page.click("#bk-date-btn");
    assert.equal(await page.getAttribute("#bk-date-btn", "aria-expanded"), "true");
    const today = nyDate(0), first = await page.evaluate(() => document.activeElement.dataset.day), late = firstDay() > today;
    assert.equal(first, auto, `the calendar opens on ${first}, the date that filled in by itself`);
    assert.equal(await page.getAttribute(`#bk-cal [data-day="${today}"]`, "aria-current"), "date");
    assert.equal(await page.evaluate((d) => document.querySelector(`#bk-cal [data-day="${d}"]`).classList.contains("is-mute"), today), late, "today is muted only once its last time is inside the hour");
    assert.equal(await page.getAttribute(`#bk-cal [data-day="${today}"]`, "aria-label"), new Date(`${today}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }) + (late ? ", email or WhatsApp only" : ""));
    assert.equal(await page.isDisabled(`#bk-cal [data-day="${today}"]`), false, "today stays pickable");
    assert.match(await page.textContent(".bk-cal__tz"), /^New York time(, now \d{1,2}:\d\d [AP]M)?$/);
    assert.equal(await page.evaluate(() => (document.querySelector("#bk-cal .bk-cal__note") || {}).textContent || null), late ? HOUR_NOTE : null);
    assert.equal(await page.$(".bk-cal__note a"), null, "no phone, email or WhatsApp link inside the calendar (owner changes 1 and 3)");
    const past = await page.$$eval("#bk-cal [data-day]", (b) => b.filter((x) => x.dataset.day < x.ownerDocument.querySelector('[aria-current="date"]').dataset.day).map((x) => x.disabled));
    assert.ok(past.every(Boolean));
    assert.equal(await page.isDisabled('#bk-cal .bk-cal__nav[data-dir="-1"]'), true);
    assert.deepEqual(await page.$$eval("#bk-cal th", (t) => t.map((x) => x.getAttribute("abbr"))), ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]);
    await page.keyboard.press("ArrowDown");
    assert.equal(await page.evaluate(() => document.activeElement.dataset.day), new Date(Date.parse(first) + 7 * 864e5).toISOString().slice(0, 10));
    await page.keyboard.press("PageDown");
    assert.notEqual(await page.textContent(".bk-cal__month"), "");
    await page.keyboard.press("PageUp");
    await page.keyboard.press("ArrowUp");
    assert.equal(await page.evaluate(() => document.activeElement.dataset.day), first);
    await page.keyboard.press("Escape");
    assert.equal(await page.isVisible("#bk-cal"), false);
    assert.equal(await page.evaluate(() => document.activeElement.id), "bk-date-btn");
    assert.equal(await page.getAttribute("#bk-date-btn", "aria-expanded"), "false");
    await page.evaluate(() => { ED.value = ET.value = ""; AD = AT = 0; bt(); });
    await page.click("#bk-date-btn");
    const none = await page.evaluate(() => document.activeElement.dataset.day);
    assert.equal(none, firstDay(), `with no date the calendar opens on ${none}, the first day with a pickup time at least 30 minutes away`);
    await page.keyboard.press("Escape");
  });
  await check("B5 picking a day shows it as Thu, Oct 15 style text and moves focus to the pickup time", async () => {
    await page.click("#bk-date-btn");
    const first = await page.evaluate(() => document.activeElement.dataset.day);
    for (let i = 0; i < Math.round((Date.parse(DATE) - Date.parse(first)) / 864e5); i++) await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    assert.equal(await page.inputValue("#bk-date"), DATE);
    assert.equal(await page.textContent("#bk-date-btn"), shortDate(DATE));
    assert.equal(await page.isVisible("#bk-cal"), false);
    assert.equal(await page.evaluate(() => document.activeElement.id), "bk-time-btn");
    await page.click("#bk-date-btn");
    assert.equal(await page.getAttribute(`#bk-cal [data-day="${DATE}"]`, "aria-pressed"), "true");
    await page.mouse.click(5, 5);
    await page.waitForTimeout(100);
    assert.equal(await page.isVisible("#bk-cal"), false);
  });
  await check("B6 without the flight mock a flight number shows the quiet line and the booking still prices", async () => {
    await place(page, "from", "lga", "LaGuardia (LGA)");
    await place(page, "to", "350 5th Ave, New York, NY 10118");
    await page.fill("#bk-flight", "EK201");
    await page.waitForTimeout(1100);
    assert.equal(await page.textContent("#bk-flight-status"), "Set the pickup time to your scheduled landing time. We track your flight.");
    const [off, h] = await page.evaluate(() => [document.getElementById("book-form").classList.contains("fl-off"), document.getElementById("bk-flight-status").getBoundingClientRect().height]);
    assert.ok(off && h <= 40, `fl-off ${off}, the idle line ${h}px (at most two lines at 390)`);
    await setTime(page, "12:40");
    await view(page);
    await priced(page);
    assert.equal(await page.$eval("#price-total", (x) => (x.firstChild || {}).textContent || ""), cash(START_OF("suv", "lga")));
    assert.deepEqual(await cards(page), ["$167.00", "$198.00", "$350.00", "$257.00", "$143.00", "$215.00", "$550.00", "$550.00", "$625.00", "$450.00", "$675.00", "$707.14"]);
  });
  await check("B8 without Google keys there is no route figure and no reserved space", async () => {
    assert.deepEqual([await page.isVisible("#bk-map"), await page.isVisible("#bk-drive"), await page.$("#bk-map img")], [false, false, null]);
  });
  await page.close();
  await ctx.close();
}

{
  const ctx = await context(P);
  const page = await open(ctx, P, "/book");
  await check("B7 Book your ride switches to step 2 at once with the summary, the placeholder lines and focus on the heading, Finding prices... only after 150 ms", async () => {
    await trip(page);
    await page.route("**/api/book", async (route) => {
      await new Promise((r) => setTimeout(r, 400));
      await route.continue().catch(() => {});
    });
    await page.click("#bk-view");
    const s = await page.evaluate(() => ({
      step: document.getElementById("book-form").dataset.step,
      focus: document.activeElement.id,
      wait: document.getElementById("bk-wait").textContent,
      lines: [...document.querySelectorAll("#price-lines tr:not(.bk-hint)")].map((tr) => [tr.cells[0].textContent, tr.cells[1].textContent]),
      hints: [...document.querySelectorAll("#price-lines tr.bk-hint")].map((tr) => tr.textContent),
      total: (document.getElementById("price-total").firstChild || {}).textContent,
      sum: document.getElementById("bk-sum").textContent,
      search: getComputedStyle(document.getElementById("bk-search")).display,
    }));
    assert.deepEqual(s, {
      step: "options",
      focus: "bk-opt-h",
      wait: "",
      lines: [["Fare", "..."], ["Service fee", "..."], ["Tolls", "..."]],
      hints: [],
      total: "...",
      sum: `Change JFK Terminal 4 to 350 5th Ave, New YorkChange ${shortDate(DATE)}, 12:40 PMEdit tripAdd stop`,
      search: "contents",
    });
    assert.deepEqual(await page.evaluate(() => [...document.getElementById("bk-search").children].filter((e) => getComputedStyle(e).display !== "none").map((e) => e.id)), ["bk-status"], "only the status line of step 1 stays in the page in step 2");
    await page.waitForFunction(() => document.getElementById("bk-wait").textContent === "Finding prices\u2026");
    assert.deepEqual(await page.evaluate(() => [location.hash, [...document.querySelectorAll("#bk-sum .bk-chip")].length, document.getElementById("bk-opt-h").textContent, document.getElementById("bk-bar-go").disabled, document.getElementById("bk-choice").textContent]), ["#options", 2, "Step 1 of 2Send us the trip Choose your vehicle", false, "Business SUVChevrolet Suburban or similar"]);
    await priced(page);
    await page.unroute("**/api/book");
  });
  await check("B7 the four class rows and the five Sprinter rows at their totals with the scope word, in order, the exact lines with no hint row, total and the two notes, the included line shown on step 1 at every width and the charges after the ride kept for step 2, Book and pay online enabled", async () => {
    assert.deepEqual(await page.$$eval("#bk-cards input[name=class]", (r) => r.map((x) => [x.value, x.dataset.v || ""])), [...CLASS_KEYS.slice(0, 6).map((k) => [k, ""]), ...SPRINTERS.map((v) => ["sprinter", v])]);
    assert.deepEqual(await cards(page), JFK_CARDS);
    assert.deepEqual(await scopes(page), Array(12).fill(""));
    assert.deepEqual(JFK_CARDS, CARD_KEYS.map((k) => cash(ownAt(k.startsWith("sprinter") ? rateKey("sprinter", k) : rateKey(k), "jfk"))));
    assert.deepEqual(await panel(page), { lines: START_LINES, total: cash(START), notes: NOTES.included + POLICY.later.airport });
    assert.deepEqual([(await page.textContent("#price-lines")).includes(L_TAX), (await page.textContent("#price-lines")).includes(L_BCF), FEE + TOLLS + FARE, TIP25, PICKED], [false, false, TOTAL, 3845, 24845], "one Service fee line, no sales tax or Black Car Fund line, and the same total (owner change 2), and once chosen the Inside pickup and the 25% gratuity of the fare");
    assert.deepEqual(await page.$$eval("#price-notes li", (l) => l.map((x) => [x.querySelector("use").getAttribute("href"), x.querySelector("span:not(.sr-only)").textContent.replace(" (opens in a new tab)", "")])), [["#i-check", NOTES.included], ["#i-clock", POLICY.later.airport]]);
    assert.deepEqual(await page.$$eval("#price-notes a", (l) => l.map((a) => [a.getAttribute("href"), a.target, a.rel, a.firstChild.textContent, a.querySelector(".sr-only").textContent])), [["/rates#waiting", "_blank", "noopener", "Extra waiting", " (opens in a new tab)"]], "the after the ride note links its extra waiting words to the waiting charges");
    assert.deepEqual(await page.$eval("#price-notes a", (a) => { const i = a.querySelector("svg.icon"), s = getComputedStyle(i); return [i.getAttribute("aria-hidden"), i.querySelector("use").getAttribute("href"), s.width, s.height, s.marginInlineStart, s.marginTop, getComputedStyle(a).whiteSpace, i.getBoundingClientRect().width > 0, a.closest("li").checkVisibility()]; }), ["true", "#i-external", "14px", "14px", "4px", "0px", "nowrap", false, false], "the waiting link carries the new tab icon, sized like the other new tab links on the form, in the note that waits for step 2");
    assert.deepEqual(await page.$$eval("#price-notes li", (l) => l.map((x) => x.checkVisibility())), [true, false], "step 1 shows the included line alone, as on desktop");
    assert.deepEqual(await page.$$eval("#price-lines tr.bk-hint", (r) => r.length), 0, "no hint row says the tolls are the same in every class");
    assert.deepEqual(await page.$$eval("#bk-tip label", (l) => l.map((x) => [...x.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(""))), ["No tip", "25%", "20%", "15%", "10%", "Custom amount"], "the tip dialog lists No tip, the percents from the highest and Custom amount, in the owner's order");
    assert.deepEqual(await page.$$eval("#bk-tip input", (l) => l.map((x) => x.value)), ["0", ...TIP_PERCENTS.filter(Boolean).toReversed().map(String), "custom"], "the owner's order, the percents from the highest");
    assert.deepEqual(await page.$$eval("#bk-tip input", (l) => l.filter((x) => x.checked).map((x) => x.value)), [], "no gratuity is chosen for the rider (owner request 9)");
    assert.deepEqual([await page.isVisible("#bk-bar-go"), await page.isEnabled("#bk-bar-go"), await page.isVisible("#bk-next"), await page.isVisible("#bk-submit"), await page.isVisible("#bk-tip"), await page.isVisible("#bk-meet-f")], [true, true, true, false, false, true], "step 2 shows Book and pay online in the bar and under the rows, the tip waits for its dialog and meet and greet waits for step 3");
    assert.deepEqual(await page.evaluate(() => [document.getElementById("bk-tot").innerText.replace(/\s+/g, " "), ...["bk-next", "q-mail", "q-wa"].map((i) => [document.getElementById(i).className, document.getElementById(i).textContent.trim()])]), [`Total ${cash(START)}`, ["btn bk-js-only is-shown", "Continue"], ["btn btn--ghost", "Email us"], ["btn btn--ghost", "WhatsApp us"]]);
    assert.deepEqual([await page.isVisible("#bk-tot"), (await page.textContent("#bk-bar-go")).trim(), await page.evaluate(() => document.getElementById("bk-side").contains(document.getElementById("bk-go")))], [false, "Continue", true], "step 1 says Continue in the bar and in the summary card, the total lives in the card");
    assert.equal(await page.textContent("#bk-bar-total"), `${cash(START)} total`);
    assert.equal(await page.isVisible("#quote"), false);
    assert.deepEqual([await page.isChecked("#bk-meet-no"), await page.isChecked("#bk-meet"), await page.textContent("#bk-meet-p"), [...(await page.$$eval("#bk-meet-f .bk-mrow__p", (l) => l.map((x) => x.textContent)))], await page.$$eval("#bk-meet-f .bk-mrow__t", (l) => l.map((x) => x.textContent))], [true, false, cash(MEET_AND_GREET).replace(/^/, "+"), [cash(MEET_AND_GREET).replace(/^/, "+"), "Included"], ["Inside pickup", "Curbside pickup"]], "Inside pickup comes first, Curbside pickup is included and chosen at an airport pickup (owner request)");
    assert.equal(await page.textContent("#bk-wait"), `Your price: ${cash(START)}`);
    assert.equal(await page.getAttribute("#bk-result", "aria-live"), null);
  });
  await check("B7 on step 1 Inside pickup adds the meet and greet, Curbside pickup takes it out and Inside pickup brings it back, with no tip chosen on step 1, then Continue opens step 2 with only the rider's details and no gratuity or pickup and with the charges after the ride, and Book and pay online opens the tip dialog, where 15% shows its figure and the total with the meet and greet", async () => {
    const tip = percentCents(FARE, "15");
    assert.deepEqual([await page.getByRole("radio", { name: "Custom amount", includeHidden: true }).count(), await page.isVisible("#bk-tip"), await page.isVisible("#bk-tipamt"), await page.textContent("#bk-tipd-p")], [2, false, false, "Optional, 100% goes to your driver."], "Custom amount waits in the dialog, which says first that 100% goes to the driver, and shows on step 1 too");
    assert.deepEqual([await page.getByRole("radio", { name: "Custom amount" }).count(), await page.isVisible("#bk-tip-f"), await page.isVisible("#bk-tip-amt"), await page.textContent("#bk-tip-h"), await page.evaluate(() => document.querySelectorAll("[name=tip]:checked, [name=tip_form]:checked").length)], [1, true, false, "Optional, 100% goes to your driver.", 0], "on step 1 the tip shows its choices with nothing chosen and its amount closed, and says first that it is optional and 100% goes to the driver");
    assert.ok(await page.evaluate(() => { const c = document.getElementById("bk-cards").getBoundingClientRect(), m = document.getElementById("bk-meet-f").getBoundingClientRect(), n = document.getElementById("bk-next").getBoundingClientRect(); return m.bottom <= c.top && c.bottom <= n.top; }), "on phones Where we meet sits above the cards, both above Continue");
    assert.deepEqual([tip, TOTAL + tip], [2307, 20807]);
    assert.deepEqual(await cards(page), JFK_CARDS, "the cards stay at the ride price");
    await page.check("#bk-meet");
    assert.deepEqual([await page.$eval("#price-total", (x) => (x.firstChild || {}).textContent || ""), await page.getAttribute("#price-total", "aria-busy")], [cash(START), "true"], "a reprice keeps the old total readable and busy");
    await page.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(TOTAL + MEET_AND_GREET));
    assert.deepEqual((await panel(page)).lines, [...AIRPORT_LINES, ["Meet and greet", cash(MEET_AND_GREET)]]);
    assert.equal(await page.isVisible("#bk-sign-f"), true, "the sign name comes with the Inside pickup");
    await page.check("#bk-meet-no");
    await page.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(TOTAL));
    assert.deepEqual((await panel(page)).lines, AIRPORT_LINES);
    assert.equal(await page.isVisible("#bk-sign-f"), false, "the sign name goes with the Inside pickup");
    await page.check("#bk-meet");
    await page.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(TOTAL + MEET_AND_GREET));
    assert.equal(await page.isVisible("#bk-sign-f"), true);
    assert.equal(await page.$eval("#bk-tot-v", (x) => x.firstChild.textContent), cash(TOTAL + MEET_AND_GREET), "the hidden total follows");
    await next(page);
    assert.deepEqual(await page.evaluate(() => [location.hash, document.activeElement.id, document.activeElement.textContent, getComputedStyle(document.getElementById("bk-sum")).display]), ["#details", "bk-det-h", "Step 2 of 2Send us the trip Details and payment", "none"], "the step count is part of the focused heading, the trip line waits in Your trip");
    assert.deepEqual([await page.isVisible("#bk-tip"), await page.isVisible("#bk-meet-f"), await page.isVisible("#bk-sign-f"), await page.isVisible("#bk-submit"), await page.isVisible("#bk-consent"), await page.isVisible("#bk-cards"), await page.isVisible("#bk-name"), await page.isVisible("#bk-email")], [false, false, false, true, true, false, true, true], "step 2 holds the rider's details and the pay block, no gratuity or pickup");
    assert.deepEqual((await panel(page)).lines, [...AIRPORT_LINES, ["Meet and greet", cash(MEET_AND_GREET)]], "the summary card keeps the meet and greet line on step 2 and holds no tip");
    assert.deepEqual(await page.$eval("#price-notes a", (a) => [a.closest("li").checkVisibility(), a.querySelector("svg.icon").getBoundingClientRect().width]), [true, 14], "step 2 shows the charges after the ride with the waiting link and its new tab icon");
    await details(page);
    const [checked, focus, fig, sum, box] = await tipShown(page, "15");
    assert.deepEqual([checked, focus, fig, sum], [[], "bk-tipd-h", "15%", `Total ${cash(TOTAL + MEET_AND_GREET + tip)}`], "the dialog opens with nothing chosen, and 15% shows no figure of its own, only the total with the tip and the meet and greet");
    assert.deepEqual([box.lines, box.total], [[...AIRPORT_LINES, ["Meet and greet", cash(MEET_AND_GREET)], ["Tip (15%)", cash(tip)]], cash(TOTAL + MEET_AND_GREET + tip)], "while 15% is chosen the summary card keeps both lines and the total with them");
    assert.deepEqual((await panel(page)).lines, [...AIRPORT_LINES, ["Meet and greet", cash(MEET_AND_GREET)]], "Back in the dialog takes the tip line out");
    await page.click("#bk-back");
    await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
    await priced(page);
    assert.deepEqual([await page.isChecked("#bk-t-15"), await page.isChecked("#bk-meet")], [false, true], "Back keeps the pickup, and Back in the dialog took the tip away");
    await page.check("#bk-meet-no");
    await page.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(TOTAL));
    assert.deepEqual((await panel(page)).lines, AIRPORT_LINES, "Curbside pickup leaves the ride price");
  });
  await check("B7 who fits: with 4 passengers First Class, Executive Sedan and Electric Class show Seats 3 and stay selectable, choosing one shows the seats request with Show cars for 4, with 7 the selection moves to the Executive Luxury Sprinter card with its status line, and 6 still ride in a Business SUV", async () => {
    await pax(page, 4);
    await page.waitForFunction(() => document.getElementById("bk-p-first").textContent === "Seats 3");
    assert.deepEqual(await cards(page), [JFK_CARDS[0], JFK_CARDS[1], JFK_CARDS[2], "Seats 3", "Seats 3", "Seats 3", ...JFK_CARDS.slice(6)]);
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll(".bk-card")].map((l) => l.classList.contains("is-small"))), [false, false, false, true, true, true, false, false, false, false, false, false]);
    assert.deepEqual([await page.getAttribute("#bk-c-first", "aria-describedby"), await page.textContent("#bk-fit")], ["bk-fit bk-m-first bk-s-first bk-b-first", "Too small for 4 passengers"]);
    assert.equal(await page.textContent("#bk-pax-f output"), "4 passengers");
    await page.waitForFunction(() => !document.getElementById("price-total").getAttribute("aria-busy"));
    await page.click('label[for="bk-c-first"]');
    assert.deepEqual([await page.isVisible("#q-seats"), await page.isVisible("#price"), await page.isVisible("#bk-bar-go"), await page.isVisible("#bk-bar-mail"), await page.textContent("#bk-bar-q"), await page.isVisible("#bk-next"), await page.getAttribute("#q-mail", "class"), await page.getAttribute("#q-wa", "class")], [true, false, false, false, "Too small for 4 passengers", false, "btn btn--ghost", "btn btn--ghost"], "a car too small for the group, with a car that seats it: no pay button, Email and WhatsApp to reserve stay outline");
    assert.deepEqual(await page.evaluate(() => ["bk-bar-fix", "bk-fix"].map((id) => [document.getElementById(id).textContent, document.getElementById(id).checkVisibility(), document.getElementById(id).classList.contains("btn--ghost")])), [["Show cars for 4", true, false], ["Show cars for 4", true, false]], "Show cars for 4 is the gold button in the bar and by the price");
    assert.equal((await page.textContent("#q-seats h3")).trim(), HEADINGS.phone);
    assert.deepEqual([await page.isVisible("#q-fix"), await page.textContent("#q-fix")], [true, "Show cars for 4"]);
    await page.click("#q-fix");
    await priced(page);
    assert.equal(await page.evaluate(() => document.querySelector("[name=class]:checked").value), "suv");
    await pax(page, 6);
    assert.deepEqual(await page.evaluate(() => [document.querySelector("[name=class]:checked").value, document.querySelector("[name=class]:checked").dataset.v]), ["suv", undefined], "6 passengers fit a Business SUV");
    await priced(page);
    assert.deepEqual(await cards(page), [JFK_CARDS[0], JFK_CARDS[1], JFK_CARDS[2], "Seats 3", "Seats 3", "Seats 3", ...JFK_CARDS.slice(6)]);
    await pax(page, 7);
    assert.deepEqual(await page.evaluate(() => [document.querySelector("[name=class]:checked").value, document.querySelector("[name=class]:checked").dataset.v]), ["sprinter", "sprinter-executive"]);
    assert.match(await page.textContent("#bk-wait"), /^Changed to Executive Luxury Sprinter for 7 passengers\./);
    await page.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, JFK_CARDS[CARD_KEYS.indexOf("sprinter-executive")]);
    assert.deepEqual(await cards(page), ["Seats 6", "Seats 6", "Seats 6", "Seats 3", "Seats 3", "Seats 3", ...JFK_CARDS.slice(6)]);
    assert.equal(await page.isVisible("#q-seats"), false);
    assert.match(await waText(page, CHROME_WA), /Vehicle: Executive Luxury Sprinter[\s\S]*Total shown: \$450\.00/);
    await pax(page, 1);
    await page.click('label[for="bk-c-suv"]');
    await priced(page);
  });
  await check("B7 a passenger change marks the rows that are too small at once, before the answer, keeps the old total readable and busy, and comes back", async () => {
    await page.route("**/api/book", async (route) => {
      await new Promise((r) => setTimeout(r, 600));
      await route.continue().catch(() => {});
    });
    await pax(page, 7);
    assert.deepEqual(await cards(page), ["Seats 6", "Seats 6", "Seats 6", "Seats 3", "Seats 3", "Seats 3", ...JFK_CARDS.slice(6)], "the marks come before the answer");
    assert.deepEqual([await page.isVisible("#price"), await page.getAttribute("#price-total", "aria-busy"), await page.evaluate(() => document.querySelector("[name=class]:checked").value)], [true, "true", "sprinter"]);
    await page.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t && !document.getElementById("price-total").getAttribute("aria-busy"), JFK_CARDS[CARD_KEYS.indexOf("sprinter-executive")]);
    await pax(page, 1);
    assert.deepEqual(await cards(page), ["...", "...", "...", "...", "...", "...", ...JFK_CARDS.slice(6)], "rows that fit again wait for their prices, the scope drawn with the skeleton");
    await page.click('label[for="bk-c-suv"]');
    await priced(page);
    await page.unroute("**/api/book");
    assert.equal(await page.$eval("#price-total", (x) => (x.firstChild || {}).textContent || ""), cash(TOTAL));
    assert.deepEqual(await cards(page), JFK_CARDS);
  });
  await check("B7 by the hour: every Sprinter card asks for 4 hours, picking the Executive Luxury Sprinter moves to 4 hours with its price and every Sprinter card shows its own, the Vehicle select with totals and the hourly lines", async () => {
    await page.click("#bk-edit");
    assert.equal(await page.evaluate(() => document.activeElement.id), "bk-from");
    await page.click('label[for="bk-hour"]');
    await place(page, "from", "277 Bedford Ave, Brooklyn, NY 11211");
    await view(page);
    await priced(page);
    assert.deepEqual(await cards(page), [cash(hourly("suv-suburban")), cash(hourly("premium")), cash(hourly("vip")), cash(hourly("first")), cash(hourly("sedan")), cash(hourly("electric")), ...SPRINTERS.map(() => "4 hours minimum")]);
    assert.equal(cash(hourly("first")), "$530.00");
    assert.equal(await page.isVisible("#bk-vehicle"), true);
    assert.deepEqual(await page.$$eval("#bk-vehicle option", (o) => o.map((x) => x.textContent)), ["suv-suburban", "suv-denali", "suv-navigator"].map((v) => `${VEHICLES[v].model}, ${cash(hourly(v))}`));
    const { fare, fee: hourFee } = hourlyPrice("suv-suburban", 3);
    assert.deepEqual(await panel(page), { lines: [["Fare, 3 hours", cash(fare)], [L_FEES, cash(hourFee)]], total: cash(hourly("suv-suburban")), notes: NOTES.hourly });
    assert.equal(await page.isVisible("#bk-meet"), false);
    await page.selectOption("#bk-vehicle", "suv-navigator");
    await page.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(hourly("suv-navigator")));
    await page.click('label[for="bk-c-premium"]');
    await page.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(hourly("premium")));
    assert.equal(await page.isVisible("#bk-vehicle"), false);
    assert.deepEqual(await page.$eval("#bk-choice", (c) => [c.firstChild.textContent, c.querySelector("small").textContent]), ["Business Premium SUV", "Cadillac Escalade ESV"]);
    assert.match(await waText(page, CHROME_WA), /Trip: By the hour, 3 hours[\s\S]*Vehicle: Cadillac Escalade ESV \(Business Premium SUV\)/);
    await page.click('label[for="bk-c-sprinter-executive"]');
    assert.equal(await page.textContent("#bk-wait"), "Changed to 4 hours, the Sprinter minimum.");
    await page.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(hourly("sprinter-executive", 4)));
    assert.deepEqual([await page.inputValue("#bk-hours"), await page.isVisible("#bk-sprinter"), await page.isVisible("#bk-vehicle"), await page.$("#bk-event"), await page.isVisible("#q-error")], ["4", false, false, null, false]);
    await page.waitForFunction(() => !document.querySelector(".bk-card__price .bk-sk"));
    assert.deepEqual(await cards(page), [cash(hourly("suv-navigator", 4)), cash(hourly("premium", 4)), cash(hourly("vip", 4)), cash(hourly("first", 4)), cash(hourly("sedan", 4)), cash(hourly("electric", 4)), ...SPRINTERS.map((k) => cash(hourly(k, 4)))]);
    assert.match(await waText(page, CHROME_WA), /Trip: By the hour, 4 hours[\s\S]*Vehicle: Executive Luxury Sprinter\n/);
    await page.click('label[for="bk-c-suv"]');
    await page.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(hourly("suv-navigator", 4)));
    assert.match(await waText(page, CHROME_WA), /Trip: By the hour, 4 hours[\s\S]*Vehicle: Lincoln Navigator \(Business SUV\)/);
    await page.evaluate(() => { const h = document.getElementById("bk-hours"); h.value = "3"; h.dispatchEvent(new Event("change", { bubbles: true })); });
    await page.click('label[for="bk-c-premium"]');
    await page.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(hourly("premium")));
    await page.click('label[for="bk-c-suv"]');
    await page.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(hourly("suv-navigator")));
    assert.match(await waText(page, CHROME_WA), /Trip: By the hour, 3 hours[\s\S]*Vehicle: Lincoln Navigator \(Business SUV\)/);
  });
  await check("B9 with Google routes off, a stop with a non-airport leg shows the stop-leg block, removing it restores the price", async () => {
    await page.click("#bk-edit");
    await page.click('label[for="bk-one"]');
    await place(page, "from", "jfk", "John F. Kennedy (JFK), Terminal 4");
    await place(page, "to", "350 5th Ave, New York, NY 10118");
    await page.click("#bk-addstop");
    assert.equal(await page.evaluate(() => document.activeElement.id), "bk-stop1");
    await place(page, "stop1", "277 Bedford Ave, Brooklyn, NY 11211");
    await page.click("#bk-view");
    await page.waitForSelector("#q-stop-leg", { state: "visible" });
    assert.equal(await page.isVisible("#price"), false);
    assert.equal(await page.isVisible("#bk-bar-go"), false);
    assert.deepEqual(await page.$$eval(".bk-card__price", (o) => o.map((x) => [...x.querySelectorAll(".bk-fig")].filter((f) => getComputedStyle(f).visibility !== "hidden").map((f) => f.textContent).join(""))), Array(12).fill(""), "a reason for every class and every Sprinter leaves the price slots empty");
    assert.deepEqual([await page.isVisible("#bk-qline"), await page.textContent("#bk-qline"), await page.textContent("#q-fix"), await page.textContent("#bk-bar-q")], [true, "Price on request for this trip. Remove the stop", "Remove the stop", "We can't price this trip with stops online"]);
    assert.match(await page.textContent("#bk-sum"), /Terminal 4 to 277 Bedford Ave, Brooklyn to 350 5th Ave/);
    assert.match(await waText(page, "#q-wa"), /Stop 1: 277 Bedford Ave, Brooklyn, NY 11211/);
    assert.ok(await page.evaluate(() => document.getElementById("bk-tip-f").disabled && document.getElementById("bk-meet").matches(":disabled") && !document.getElementById("bk-tipd").open && !document.getElementById("bk-tip").checkVisibility()), "the tip on step 1 and meet and greet are off on the stop-leg block, and no tip is asked there");
    assert.equal(await page.textContent("#bk-wait"), HEADINGS.price);
    await page.click("#bk-edit");
    await page.click("#bk-stop1-rm");
    assert.equal(await page.isVisible("#bk-stop1"), false);
    await view(page);
    await priced(page);
    assert.equal(await page.isVisible("#q-stop-leg"), false);
    assert.equal(await page.$eval("#price-total", (x) => (x.firstChild || {}).textContent || ""), cash(TOTAL));
    assert.ok(await page.evaluate(() => !document.getElementById("bk-tip-f").disabled && !document.getElementById("bk-meet").disabled));
  });
  await check("B9 a stop shows Add stop again until two stops exist", async () => {
    await page.click("#bk-edit");
    await page.click("#bk-addstop");
    assert.equal(await page.isVisible("#bk-stop1-pop"), false, "an empty stop next to an airport pickup opens no list");
    await page.click("#bk-addstop");
    assert.deepEqual([await page.isVisible("#bk-stop1"), await page.isVisible("#bk-stop2"), await page.isVisible("#bk-addstop")], [true, true, false]);
    await page.click("#bk-view");
    assert.equal(await page.getAttribute("#bk-stop1", "aria-invalid"), "true");
    assert.equal(await page.isVisible("#e-stop1"), true);
    assert.equal(await page.evaluate(() => document.activeElement.id), "bk-stop1");
    await page.click("#bk-stop2-rm");
    await page.click("#bk-stop1-rm");
    assert.deepEqual([await page.isVisible("#bk-stop1"), await page.isVisible("#bk-addstop")], [false, true]);
  });
  await check("B10 a return trip shows the summary, the two leg total and the summed lines", async () => {
    await addReturn(page);
    assert.equal(await page.textContent("#bk-ret-line"), "Return ride: 350 5th Ave, New York, NY 10118 to JFK Terminal 4");
    assert.equal(await page.evaluate(() => document.activeElement.id), "bk-return");
    assert.equal(await page.$("#bk-addret"), null);
    await page.click("#bk-view");
    assert.equal(await page.isVisible("#e-return-date"), true);
    await pickDate(page, "#bk-rdate-btn", RDATE);
    assert.equal(await page.evaluate(() => document.activeElement.id), "bk-rtime-btn");
    await setTime(page, "18:00", "#bk-rtime");
    assert.equal(await page.isVisible("#bk-rflight"), false, "the return pickup is not an airport");
    await view(page);
    await priced(page);
    const f = FARE * 2, t = FEE * 2;
    assert.deepEqual(await panel(page), { lines: [["Fare", cash(f)], [L_FEES, cash(t)], [L_TOLLS, cash(TOTAL * 2 - f - t)]], total: cash(TOTAL * 2), notes: NOTES.included + POLICY.later.airport });
    assert.equal(await page.$eval("#price-total", (x) => (x.firstChild || {}).textContent || ""), "$370.00");
    assert.deepEqual(await cards(page), ["$370.00", "$456.00", "$700.00", "$620.00", "$340.00", cash(2 * AIRPORT_TOTALS.electric.jfk), "$1,150.00", "$1,150.00", "$1,300.00", "$900.00", "$1,400.00", "$1,500.00"]);
    assert.deepEqual(await scopes(page), Array(12).fill("both rides"));
    assert.equal(await page.evaluate(() => document.getElementById("price-total").previousElementSibling.textContent), "Total, both rides");
    assert.match(await page.textContent("#bk-sum"), new RegExp(`Return: ${shortDate(RDATE)}, 6:00 PM`));
    await next(page);
    await details(page);
    const [checked, focus, fig, sum, box] = await tipShown(page, "15");
    assert.deepEqual([checked, focus, fig, sum], [[], "bk-tipd-h", "15%", "Total, both rides $416.14"], "the dialog takes 15% of both fares into the total of both rides and shows no figure on the choice");
    assert.deepEqual([box.lines.at(-1), box.total], [["Tip (15%)", "$46.14"], "$416.14"], "while 15% is chosen the price box adds its line and the total of both rides with it");
    assert.equal(await page.$eval("#price-total", (x) => (x.firstChild || {}).textContent || ""), "$370.00", "Back in the dialog takes the tip out of the price box");
  });
  await check("B10 One way closes the return fields and prices the ride out alone", async () => {
    assert.equal(await page.isVisible("#bk-edit"), false, "on step 3 Edit trip sits in Check your trip");
    await page.click("#bk-check-edit");
    await removeReturn(page);
    assert.deepEqual([await page.isVisible("#bk-ret-f"), await page.isChecked("#bk-one"), await page.isChecked("#bk-return"), await page.$("#bk-addret")], [false, true, false, null]);
    assert.equal(await page.evaluate(() => document.activeElement.id), "bk-one");
    await view(page);
    await priced(page);
    assert.deepEqual([await page.evaluate(() => document.getElementById("price-total").previousElementSibling.textContent), await page.isVisible("#price-rides")], ["Total", false]);
  });
  await page.close();
  await ctx.close();
}

{
  const ctx = await context(P);
  const page = await open(ctx, P, "/book");
  let ref = "";
  await check("B14 every data-wa link carries the trip text the browser knows, and the answer link after Book your ride", async () => {
    const hrefs = () => page.$$eval("a[data-wa]", (a) => a.map((x) => x.getAttribute("href")));
    const before = await hrefs();
    assert.equal(before.length, 5, "the five chrome WhatsApp links carry data-wa, the booking buttons fill their own text");
    assert.equal(await page.getAttribute("#q-wa", "data-wa"), null);
    await trip(page);
    await page.waitForFunction(() => decodeURIComponent(document.querySelector(".site-footer a[data-wa]").getAttribute("href")).includes("Time: 12:40 PM"));
    const texts = (await hrefs()).map((h) => decodeURIComponent(h.split("?text=")[1] || ""));
    assert.ok(texts.every((t) => t === texts[0]), "all data-wa links share the text");
    assert.equal(texts[0], ["Hi NYC LUX RIDE, I would like to book this trip.", "Trip: One way", "Pickup: JFK Terminal 4", "Drop-off: 350 5th Ave, New York, NY 10118", `Date: ${new Date(`${DATE}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}`, "Time: 12:40 PM", "Passengers: 1"].join("\n"));
    await view(page);
    await priced(page);
    const wa = await waText(page, CHROME_WA);
    assert.match(wa, /^Hi NYC LUX RIDE, I would like to book this trip\.\nReference: [1-9]\d{7}\n/);
    assert.ok(wa.endsWith(`Vehicle: Business SUV\nTotal shown: ${cash(START)}`), `None and Curbside, the defaults, leave both lines out: ${wa}`);
    assert.equal(await waText(page, "#q-wa"), wa);
    assert.match(await page.getAttribute("#q-mail", "href"), /^mailto:info@nycluxride\.com\?subject=Booking%20request%20[1-9]\d{7}&/);
    assert.equal(decodeURIComponent((await page.getAttribute("#q-mail", "href")).split("&body=")[1]), wa);
    await page.check("#bk-meet");
    await page.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(TOTAL + MEET_AND_GREET));
    await page.waitForTimeout(400);
    assert.ok((await waText(page, CHROME_WA)).endsWith(`Vehicle: Business SUV\nMeet and greet: Yes\nTotal shown: ${cash(TOTAL + MEET_AND_GREET)}`), "Inside pickup adds its line, and no gratuity line before the tip dialog");
    await page.check("#bk-meet-no");
    await page.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(TOTAL));
    await page.waitForTimeout(400);
    assert.ok((await waText(page, CHROME_WA)).endsWith(`Vehicle: Business SUV\nTotal shown: ${cash(START)}`), "Curbside pickup leaves the line out");
    await page.check("#bk-meet");
    await page.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(TOTAL + MEET_AND_GREET));
    await next(page);
    await page.waitForTimeout(400);
    const met = await waText(page, CHROME_WA);
    assert.ok(met.endsWith(`Meet and greet: Yes\nTotal shown: ${cash(START + MEET_AND_GREET)}`), met);
    assert.equal(await waText(page, "#q-wa"), `${met}\nContact: Phone`, "on the payment step the buttons add the details typed so far");
    await page.click("#bk-back");
    await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
    await priced(page);
    await page.check("#bk-meet-no");
    await page.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(TOTAL));
  });
  await check("B14 the header and action bar Book a car links stay on /book, marked current", async () => {
    assert.deepEqual(await page.evaluate(() => [".site-header__desk a.btn", ".actionbar__cell--book", ".nav-panel__book a"].map((s) => [document.querySelector(s).getAttribute("href"), document.querySelector(s).getAttribute("aria-current")])), [["#book-form", "page"], ["#book-form", "page"], ["/book", null]]);
    let nav = false;
    page.on("request", (r) => r.isNavigationRequest() && (nav = true));
    await page.evaluate(() => document.querySelector(".actionbar__cell--book").click());
    await page.waitForTimeout(200);
    assert.equal(nav, false);
    assert.equal(await page.evaluate(() => document.activeElement.id), "bk-bar-go");
    assert.equal(await page.isVisible("#price"), true);
  });
  await check("B11 Book and pay online reaches the mock confirmation through step 3 with the receipt lines and one purchase call", async () => {
    await page.check("#bk-meet");
    const tip = percentCents(FARE, "20");
    await page.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(TOTAL + MEET_AND_GREET));
    await next(page);
    await page.click(await payBtn(page));
    assert.deepEqual(await page.evaluate(() => [document.activeElement.id, document.getElementById("e-name").classList.contains("is-on"), new URL(location.href).pathname, document.getElementById("bk-tipd").open]), ["bk-name", true, "/book", false], "missing details come first, before the tip dialog");
    await details(page);
    assert.match(await page.inputValue("#bk-nonce"), /^[0-9a-f-]{36}$/);
    await Promise.all([page.waitForURL(/\/booking-confirmed/), payTip(page, "20")]);
    await page.waitForSelector("#cf-receipt", { state: "visible" });
    const s = await page.evaluate(() => ({
      ref: document.getElementById("cf-ref").textContent,
      summary: document.getElementById("cf-summary").textContent,
      lines: [...document.querySelectorAll("#cf-lines tr")].map((tr) => [tr.cells[0].textContent, tr.cells[1].textContent]),
      total: document.getElementById("cf-total").textContent,
      test: !document.getElementById("cf-test").hidden,
      purchases: window.__purchases,
      stored: JSON.parse(sessionStorage.getItem("nlr-book")),
      search: location.search,
      wa: [...document.querySelectorAll("a[data-wa]")].map((a) => a.getAttribute("href")),
    }));
    ref = s.ref;
    assert.match(s.ref, /^[1-9]\d{7}$/);
    assert.ok(s.summary.includes("Business SUV"), s.summary);
    assert.deepEqual(s.lines, [...AIRPORT_LINES, ["Meet and greet", cash(MEET_AND_GREET)], ["Tip (20%)", cash(tip)]]);
    assert.equal(s.total, cash(TOTAL + MEET_AND_GREET + tip));
    assert.equal(s.test, true);
    assert.equal(s.search, "");
    assert.deepEqual(s.purchases, [[`cs_mock_${s.ref}`, s.ref]]);
    assert.deepEqual([s.stored.v, s.stored.step, s.stored.stops, s.stored.return, s.stored.fields.nonce, s.stored.fields.from_id, s.stored.fields.tip, s.stored.fields.meet, s.stored.fields.name, s.stored.fields.rider], [1, "details", 0, false, "", "jfk-t4", "20", "1", ME.name, "me"]);
    assert.ok(s.wa.every((h) => !h.includes("Pickup")), "the confirmation page rewrote a WhatsApp link");
    assert.deepEqual(page.errors, []);
  });
  await check("B11 a reload shows the receipt again without a second purchase call", async () => {
    await page.reload({ waitUntil: "load" });
    await page.waitForSelector("#cf-receipt", { state: "visible" });
    assert.equal(await page.textContent("#cf-ref"), ref);
    assert.deepEqual(await page.evaluate(() => window.__purchases), []);
  });
  await check("B12 a paid trip is never refilled: /book#resume shows the booked notice with its reference and an empty search", async () => {
    await page.goto(`${P.base}/book#resume`, { waitUntil: "load" });
    await page.waitForSelector("#booked", { state: "visible" });
    assert.deepEqual(await page.evaluate(() => [document.getElementById("booked-ref").textContent, document.getElementById("book-form").dataset.step, document.getElementById("bk-from").value, location.hash, document.querySelector("#booked a").getAttribute("href")]), [ref, "search", "", "", "/booking-confirmed"]);
    await page.goto(`${P.base}/rates`, { waitUntil: "load" });
    await page.evaluate(() => { const b = JSON.parse(sessionStorage.getItem("nlr-book")); delete b.paid; delete b.sid; sessionStorage.setItem("nlr-book", JSON.stringify(b)); });
  });
  await check("B12 /book#resume restores step 3, the choices, the details and the note, and prices again", async () => {
    await page.goto(`${P.base}/book`, { waitUntil: "load" });
    await trip(page);
    await view(page);
    await priced(page);
    await page.check("#bk-meet");
    await page.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(TOTAL + MEET_AND_GREET));
    await next(page);
    await details(page);
    await page.goto(`${P.base}/rates`, { waitUntil: "load" });
    await page.goto(`${P.base}/book#resume`, { waitUntil: "load" });
    await priced(page);
    assert.equal(await page.isVisible("#resume"), true);
    assert.equal(await page.getAttribute("#book-form", "data-step"), "details");
    assert.deepEqual(await page.evaluate(() => ["bk-name", "bk-email", "bk-phone"].map((id) => document.getElementById(id).value)), [ME.name, ME.email, ME.phone]);
    assert.deepEqual([await page.isVisible("#bk-bar-go"), (await page.textContent("#bk-bar-go")).trim(), await page.isVisible("#bk-submit"), await page.isVisible("#bk-cards")], [false, "Book and pay online", true, false], "no bar on the details step below 1024 (owner request 4)");
    assert.equal(await page.evaluate(() => document.activeElement.id), "resume", "the cancelled payment notice takes focus once");
    assert.equal((await page.textContent("#resume b")).trim(), "Payment not completed. Nothing was charged.");
    await page.click("#resume-go");
    assert.equal(await page.evaluate(() => document.activeElement.id), "bk-submit", "Book and pay online in the notice focuses the pay button under the total at every width");
    assert.deepEqual(await page.evaluate(() => ["bk-from", "bk-from-id", "bk-to", "bk-date", "bk-time"].map((id) => document.getElementById(id).value)), ["JFK Terminal 4", "jfk-t4", "350 5th Ave, New York, NY 10118", DATE, "12:40"]);
    assert.equal(await page.isChecked("#bk-meet"), true);
    assert.equal(await page.evaluate(() => document.querySelector("[name=tip]:checked")), null, "no tip comes back for the rider");
    assert.equal(await page.$eval("#price-total", (x) => (x.firstChild || {}).textContent || ""), cash(TOTAL + MEET_AND_GREET));
    assert.equal(await page.textContent("#bk-date-btn"), shortDate(DATE));
  });
  await check("B11 the nonce is cleared before leaving for payment and a page shown again gets a new one", async () => {
    const p2 = await open(ctx, P, "/book");
    await trip(p2);
    await view(p2);
    await priced(p2);
    await next(p2);
    await details(p2);
    const nonce = await p2.inputValue("#bk-nonce");
    await p2.route("**/booking-confirmed*", (r) => r.fulfill({ status: 204, body: "" }));
    await Promise.all([p2.waitForRequest((r) => r.url().includes("/booking-confirmed")), payTip(p2)]);
    await p2.waitForTimeout(300);
    assert.deepEqual(await p2.evaluate(() => [document.getElementById("bk-nonce").value, JSON.parse(sessionStorage.getItem("nlr-book")).fields.nonce]), ["", nonce]);
    await p2.close();
  });
  await check("B11 a payment URL off Stripe is never followed and a broken answer shows the error block", async () => {
    const p3 = await open(ctx, P, "/book");
    await trip(p3);
    await view(p3);
    await priced(p3);
    await next(p3);
    await details(p3);
    await p3.route("**/api/book", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ kind: "pay", ref: "12345678", url: "https://example.com/c/pay/cs_test_a1" }) }));
    await payTip(p3);
    await p3.waitForSelector("#q-error", { state: "visible" });
    assert.equal(await p3.evaluate(() => document.getElementById("bk-tipd").open), false, "the error closes the tip dialog");
    assert.equal(new URL(p3.url()).pathname, "/book");
    assert.equal(await p3.isVisible("#bk-det-h .bk-stepno"), false, "a failed pay call has no step count");
    await p3.unroute("**/api/book");
    await p3.route("**/api/book", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<html>" }));
    await p3.click("#bk-back");
    await p3.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
    await p3.waitForSelector("#q-error", { state: "visible" });
    assert.match(decodeURIComponent(await p3.getAttribute("#q-wa", "href")), /^https:\/\/wa\.me\/16467750556\?text=Hi NYC LUX RIDE, I would like to book this trip\.\nReference: [1-9]\d{7}\nTrip: One way\nPickup: JFK Terminal 4/, "a failed call rebuilds the trip link with its reference, never the bare one");
    assert.match(decodeURIComponent(await p3.getAttribute("#q-mail", "href")), /^mailto:info@nycluxride\.com\?subject=Booking request [1-9]\d{7}&body=/, "the email subject keeps the trip reference after a failed call");
    assert.deepEqual([await p3.isVisible("#bk-bar-go"), await p3.isVisible("#bk-submit")], [false, false]);
    assert.deepEqual(p3.errors, []);
    await p3.close();
  });
  await check("B13 the old query hand-off fills the boxes, maps exact labels and aliases, rounds the time and clears the URL", async () => {
    const p4 = await open(ctx, P, `/book?trip-type=one&pickup=JFK+Airport&dropoff=350+Fifth+Avenue&hours=5&date=${DATE}&time=14%3A05&passengers=2&flight=DL+401&utm_source=x`);
    const v = await p4.evaluate(() => ["bk-one", "bk-from", "bk-from-id", "bk-to", "bk-to-id", "bk-date", "bk-time", "bk-pax", "bk-flight", "bk-hours"].map((id) => { const e = document.getElementById(id); return e.type === "radio" ? e.checked : e.value; }));
    assert.deepEqual(v, [true, "JFK Airport", "jfk", "350 Fifth Avenue", "", DATE, "14:10", "2", "DL 401", "3"]);
    assert.equal(new URL(p4.url()).search, "?utm_source=x");
    assert.equal(await p4.textContent("#bk-date-btn"), shortDate(DATE));
    assert.equal(await p4.isVisible("#bk-flight"), true);
    await p4.goto(`${P.base}/book?trip-type=one&pickup=John+F.+Kennedy+Blvd%2C+Jersey+City%2C+NJ&dropoff=LaGuardia+Place%2C+New+York%2C+NY`, { waitUntil: "load" });
    assert.deepEqual(await p4.evaluate(() => ["bk-from", "bk-from-id", "bk-to", "bk-to-id"].map((id) => document.getElementById(id).value)), ["John F. Kennedy Blvd, Jersey City, NJ", "", "LaGuardia Place, New York, NY", ""]);
    assert.equal(await p4.isVisible("#bk-flight"), false);
    await p4.goto(`${P.base}/book?trip-type=hour&pickup=LaGuardia&dropoff=JFK&hours=5&date=${DATE}&time=09:00`, { waitUntil: "load" });
    assert.deepEqual(await p4.evaluate(() => [document.getElementById("bk-hour").checked, document.getElementById("bk-from-id").value, document.getElementById("bk-hours").value, document.getElementById("bk-to").value]), [true, "lga", "5", ""]);
    assert.equal(await p4.isVisible("#bk-meet-f"), false, "meet and greet is a step 2 control");
    await p4.close();
  });
  await page.close();
  await ctx.close();
}

{
  const ctx = await context(Q);
  const page = await open(ctx, Q, "/book");
  await check("B16 with payments off the prices still show, the paused block replaces Book and pay online, Email to reserve turns gold, and its WhatsApp text has the total", async () => {
    await trip(page);
    await view(page);
    await page.waitForSelector("#q-paused", { state: "visible" });
    assert.equal(await page.isVisible("#price"), true);
    assert.equal(await page.$eval("#price-total", (x) => (x.firstChild || {}).textContent || ""), cash(START));
    assert.deepEqual([await page.isVisible("#bk-bar-go"), await page.isVisible("#bk-next"), await page.isVisible("#bk-submit"), await page.getAttribute("#book-form", "data-step")], [false, false, false, "options"]);
    assert.deepEqual([await page.isVisible("#bk-tot"), await page.getAttribute("#q-mail", "class"), await page.getAttribute("#q-wa", "class"), await page.isVisible("#bk-bar-mail")], [false, "btn", "btn btn--ghost", true], "the total shows once, in the summary card");
    assert.equal((await page.textContent("#q-paused h3")).trim(), HEADINGS.phone);
    const wa = await waText(page, "#q-wa");
    assert.match(wa, /Reference: [1-9]\d{7}\n/);
    assert.ok(wa.endsWith(`Vehicle: Business SUV\nTotal shown: ${cash(START)}`), wa);
    assert.deepEqual(page.errors, []);
  });
  await check("B16 an unknown session shows the not found copy and no purchase call", async () => {
    const p = await open(ctx, Q, "/booking-confirmed?session_id=cs_mock_ZZZZZZ");
    await p.waitForSelector("#cf-missing", { state: "visible" });
    assert.equal((await p.textContent("#cf-h")).trim(), "We couldn't find this payment");
    assert.equal(await p.title(), "We couldn't find this payment | NYC LUX RIDE");
    assert.equal(await p.isVisible("#cf-receipt"), false);
    assert.equal(new URL(p.url()).search, "");
    assert.deepEqual(await p.evaluate(() => window.__purchases), []);
    await p.close();
  });
  await check("B16 a confirmation visit with no session makes no request and says it can't show a booking in this tab", async () => {
    const p = await ctx.newPage();
    const calls = [];
    p.on("request", (r) => r.url().includes("/api/") && calls.push(r.url()));
    await p.goto(`${Q.base}/booking-confirmed`, { waitUntil: "load" });
    await p.waitForTimeout(400);
    assert.deepEqual(calls, []);
    assert.equal((await p.textContent("#cf-h")).trim(), "We can't show a booking in this tab");
    assert.deepEqual(await p.evaluate(() => [document.title, getComputedStyle(document.querySelector(".bk-seal")).display, document.getElementById("cf-refrow").hidden, document.getElementById("cf-none").hidden, document.querySelector("#cf-none a.btn").getAttribute("href")]), ["We can't show a booking in this tab | NYC LUX RIDE", "none", true, false, "/book"]);
    await p.close();
  });
  await page.close();
  await ctx.close();
}

{
  const nojs = await context(P, { javaScriptEnabled: false });
  for (const path of ["/book", "/"]) {
    await check(`B15 without javascript on ${path} every control of steps 1 to 3 is visible with its qualifier and the script-only parts are hidden`, async () => {
      const p = await open(nojs, P, path);
      await p.check("#bk-one");
      const ids = ["bk-one", "bk-hour", "bk-from", "bk-stop1", "bk-to", "bk-hours", "bk-date", "bk-flight", "bk-time", "bk-return", "bk-rdate", "bk-rtime", "bk-rflight", "bk-pax", "bk-vehicle", "bk-meet", "bk-r-other", "bk-name", "bk-email", "bk-phone", "bk-reach-phone", "bk-reach-wa", "bk-pname", "bk-pphone", "bk-sign", "bk-notes", "bk-tip", "bk-t-0", "bk-t-25", "bk-t-custom", "bk-tipamt", "bk-consent", "bk-submit"];
      const hidden = [];
      for (const id of ids) if (!(await p.isVisible(`#${id}`)) && !(await p.isVisible(`label[for="${id}"]`))) hidden.push(id);
      assert.deepEqual(hidden, ["bk-rdate", "bk-rtime", "bk-rflight", "bk-pname", "bk-pphone"], "on One way the return and passenger fields wait for the Return tab and their box");
      await p.check("#bk-return");
      await p.check("#bk-r-other");
      hidden.length = 0;
      for (const id of ids) if (!(await p.isVisible(`#${id}`)) && !(await p.isVisible(`label[for="${id}"]`))) hidden.push(id);
      assert.deepEqual(hidden, []);
      assert.deepEqual([await p.isVisible("#bk-time-btn"), await p.isVisible("#bk-rtime-btn"), await p.isVisible("#bk-tm")], [false, false, false], "without javascript the native time selects are the control");
      assert.ok(await p.isVisible(".bk-card"));
      for (const id of ["bk-view", "bk-stop2", "bk-date-btn", "bk-edit", "bk-tipd-go", "bk-tipd-x", "bk-tipd-t", "bk-addstop", "bk-noflight", "bk-wait", "price", "quote", "resume", "from-search", "bk-check", "bk-next", "bk-bar", "bk-pills", "bk-back", "bk-dflight-f", "bk-msg"]) assert.equal(await p.isVisible(`#${id}`), false, id);
      assert.deepEqual([await p.textContent("#bk-tipd-h"), await p.evaluate(() => document.querySelectorAll("[name=tip]:checked").length)], ["Add a tip?", 0], "the tip choice shows in place with nothing chosen");
      assert.deepEqual(await p.$$eval("#bk-pname-f .bk-nojs, #bk-sign-f .bk-nojs", (e) => e.map((x) => x.textContent)), ["(meet and greet)", "(if someone else is riding)"]);
      assert.deepEqual(await p.$$eval(".bk-stepno", (e) => e.map((x) => x.getClientRects().length)), [0, 0], "no step count without the steps");
      assert.deepEqual([await p.getAttribute("#bk-r-other", "type"), await p.textContent('label[for="bk-r-other"]')], ["checkbox", "Someone else is riding"]);
      assert.equal(await p.textContent('label[for="bk-to"] .bk-nojs'), "(return or one way)");
      assert.ok(await p.evaluate(() => document.getElementById("bk-hp").getBoundingClientRect().right <= 0), "the honeypot is on screen");
      assert.equal(await p.getAttribute("#bk-from", "list"), "bk-places");
      await p.close();
    });
  }
  await check("B15 without javascript a priced one way and a priced hourly reach the mock confirmation", async () => {
    const p = await open(nojs, P, "/");
    await p.fill("#bk-from", "John F. Kennedy (JFK), Terminal 4");
    await p.fill("#bk-to", "350 5th Ave, New York, NY 10118");
    await p.fill("#bk-date", DATE);
    await setTime(p, "12:40");
    await details(p);
    await p.check("#bk-r-other");
    await p.fill("#bk-pname", "Ben Ortiz");
    await p.fill("#bk-notes", "Two large cases");
    await p.fill("#bk-pphone", "+1 917 555 0142");
    const [post] = await Promise.all([p.waitForRequest((r) => r.url().endsWith("/api/book")), p.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/, { waitUntil: "commit" }), payTip(p)]);
    const sent = new URLSearchParams(post.postData());
    assert.deepEqual(["rider", "name", "email", "phone", "phone_cc", "reach", "pname", "pphone", "pphone_cc", "notes"].map((k) => sent.get(k)), ["other", ME.name, ME.email, ME.phone, "US", "phone", "Ben Ortiz", "+1 917 555 0142", "US", "Two large cases"], "without javascript the hidden country selects post US");
    await p.goto(`${P.base}/book`, { waitUntil: "load" });
    await p.check("#bk-hour");
    await p.fill("#bk-from", "277 Bedford Ave, Brooklyn, NY 11211");
    await p.fill("#bk-date", DATE);
    await setTime(p, "12:00");
    await p.click('label[for="bk-c-premium"]');
    await p.selectOption("#bk-hours", "4");
    const [hourlyPost] = await Promise.all([p.waitForRequest((r) => r.url().endsWith("/api/book")), p.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/, { waitUntil: "commit" }), payTip(p)]);
    assert.deepEqual(["trip_type", "class", "hours"].map((k) => new URLSearchParams(hourlyPost.postData()).get(k)), ["hour", "premium", "4"]);
    await p.close();
  });
  await check("B15 without javascript someone else riding needs the passenger's mobile: a post without it lands on its message", async () => {
    const p = await open(nojs, P, "/");
    await p.fill("#bk-from", "John F. Kennedy (JFK), Terminal 4");
    await p.fill("#bk-to", "350 5th Ave, New York, NY 10118");
    await p.fill("#bk-date", DATE);
    await p.selectOption("#bk-time", "12:40");
    await details(p);
    await p.check("#bk-r-other");
    await p.fill("#bk-pname", "Ben Ortiz");
    assert.equal(await p.textContent('label[for="bk-pphone"]'), "Passenger's mobile number (if someone else is riding)");
    assert.equal((await p.innerText("#bk-other-h")).replace(/\s+/g, " ").trim(), "If someone else is riding, your driver contacts them on the day of the ride. Your confirmation, receipt and any changes go to your email. Outside the US, start their number with + and the country code.");
    assert.deepEqual([await p.isVisible("#bk-phone-h span"), await p.isVisible("#bk-phone-h .bk-cc-h"), await p.isVisible(".bk-cc"), await p.locator(".bk-cc").count()], [false, true, false, 2], "the booker's mobile hint drops the pickup sentence for someone else with CSS alone, keeps how to type another country, and no picker shows without javascript");
    await Promise.all([p.waitForURL(/\/book#e-pphone$/), payTip(p)]);
    assert.ok(await p.isVisible("#e-pphone"));
    assert.equal(await p.textContent("#e-pphone"), "Add the passenger's mobile number, and check its country code.");
    await p.close();
  });
  await check("B15 without javascript an unplaced address lands on its request block and an empty pickup on its message", async () => {
    const p = await open(nojs, P, "/locations/jfk-airport");
    await oneWay(p);
    await p.fill("#bk-to", "350 5th Ave");
    await p.fill("#bk-date", DATE);
    await setTime(p, "12:40");
    await Promise.all([p.waitForURL(/\/book#q-unplaced$/), payTip(p)]);
    assert.ok(await p.isVisible("#q-unplaced"));
    assert.ok(await p.isVisible("#q-wa"));
    await p.evaluate(() => document.querySelectorAll("[required]").forEach((c) => c.removeAttribute("required")));
    await Promise.all([p.waitForURL(/\/book#e-from$/), payTip(p)]);
    assert.ok(await p.isVisible("#e-from"));
    assert.equal(await p.isVisible("#quote"), false);
    await p.fill("#bk-from", "John F. Kennedy (JFK), Terminal 4");
    await p.fill("#bk-to", "350 5th Ave, New York, NY 10118");
    await p.fill("#bk-date", DATE);
    await setTime(p, "12:40");
    await p.fill("#bk-email", "ana@example");
    assert.equal(await p.evaluate(() => document.getElementById("bk-email").validity.patternMismatch), true);
    await p.evaluate(() => document.getElementById("bk-email").removeAttribute("pattern"));
    await Promise.all([p.waitForURL(/\/book#e-email$/), payTip(p)]);
    assert.ok(await p.isVisible("#e-email"));
    await p.close();
  });
  await check("B15 with scripting on but a failed script, Book your ride still sends Business SUV and 1 passenger, which the server hands to /book with the trip instead of paying unseen, and a request trip still lands on its request block", async () => {
    const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
    await ctx2.route((u) => !u.href.startsWith(P.base) || /\/assets\/pay\./.test(u.href), (r) => r.fulfill({ status: 404, body: "" }));
    const p = await ctx2.newPage();
    await p.goto(`${P.base}/`, { waitUntil: "load" });
    assert.equal(await p.evaluate(() => document.getElementById("book-form").classList.contains("is-js")), false);
    assert.deepEqual([await p.isVisible("#bk-view"), await p.isVisible("#bk-date"), await p.isVisible("#bk-date-btn"), await p.isVisible("#bk-opts")], [true, true, false, false]);
    await oneWay(p);
    await p.fill("#bk-from", "LaGuardia (LGA), Terminal C");
    await p.fill("#bk-to", "277 Bedford Ave, Brooklyn, NY 11211");
    await p.fill("#bk-date", DATE);
    await setTime(p, "07:30");
    const [req] = await Promise.all([p.waitForRequest((r) => r.url().endsWith("/api/book") && r.method() === "POST"), p.click("#bk-view")]);
    const body = new URLSearchParams(req.postData());
    assert.deepEqual([body.get("action"), body.get("class"), body.get("passengers"), body.get("from_text"), body.has("tip")], ["options", "suv", "1", "LaGuardia (LGA), Terminal C", false]);
    await p.waitForURL(/\/book\?trip_type=one&[^#]*action=options$/, { waitUntil: "commit" });
    const handed = new URL(p.url()).searchParams;
    assert.deepEqual([handed.get("from_text"), handed.get("to_text"), handed.get("date"), handed.get("time"), handed.get("passengers"), handed.has("class"), handed.has("tip"), handed.has("name")], ["LaGuardia (LGA), Terminal C", "277 Bedford Ave, Brooklyn, NY 11211", DATE, "07:30", "1", false, false, false], "only the trip travels, never a car, a tip or the rider's details");
    await p.goto(`${P.base}/`, { waitUntil: "load" });
    await oneWay(p);
    await p.fill("#bk-from", "John F. Kennedy (JFK), Terminal 4");
    await p.fill("#bk-to", "12 Washington St, Hoboken, NJ 07030");
    await p.fill("#bk-date", DATE);
    await setTime(p, "07:30");
    await Promise.all([p.waitForURL(/\/book#q-outside-city$/), p.click("#bk-view")]);
    assert.deepEqual(await p.evaluate(() => { const q = document.getElementById("q-outside-city"), v = (i) => getComputedStyle(document.getElementById(i)).display; return [q.getBoundingClientRect().height > 0, document.getElementById("bk-act").contains(q), v("bk-act"), v("q-mail"), v("q-wa"), v("bk-tot"), v("bk-submit")]; }), [true, true, "grid", "flex", "flex", "none", "none"], "the request block shows with Email to reserve and WhatsApp to reserve, no total and no pay button");
    await ctx2.close();
  });
  await check("B15 without javascript /book#resume shows the note", async () => {
    const p = await open(nojs, P, "/book#resume");
    assert.ok(await p.isVisible("#resume"));
    await p.close();
  });
  await nojs.close();
}

const delayAll = (p, ms = 900) =>
  p.route("**/api/**", async (route) => {
    await new Promise((r) => setTimeout(r, ms));
    if (route.request().url().endsWith("/api/route")) await route.fulfill({ status: 200, contentType: "application/json", body: '{"kind":"off"}' }).catch(() => {});
    else await route.continue().catch(() => {});
  });
for (const path of ["/", "/book"]) {
  const ctx = await context(G, { viewport: { width: 390, height: 844 } });
  await check(`B17 ${path}: with every answer delayed, CLS without recent input stays 0 through ${path === "/" ? "step 1, a flight lookup and the hand-off to /book#options" : "Book your ride, a class change, Curbside then Inside pickup and 15% on step 1, then Continue and 15% in the tip dialog"}`, async () => {
    const p = await open(ctx, G, path);
    await delayAll(p);
    await place(p, "from", "jfk", "John F. Kennedy (JFK), Terminal 4");
    await place(p, "to", "350 5th Ave, New York, NY 10118");
    await pickDate(p, "#bk-date-btn", DATE);
    await p.fill("#bk-flight", "EK201");
    await p.waitForFunction(() => document.getElementById("bk-flight-status").textContent.includes("EK 201 from"), null, { timeout: 6000 });
    await p.waitForTimeout(300);
    await setTime(p, "15:00");
    if (path === "/") {
      let [value, shifts] = await cls(p);
      assert.equal(value, 0, `step 1: ${shifts.join(" | ")}`);
      await Promise.all([p.waitForURL(/\/book#options$/), p.click("#bk-view")]);
      await p.waitForTimeout(1600);
      await priced(p);
      [value, shifts] = await cls(p);
      assert.equal(value, 0, `after the hand-off: ${shifts.join(" | ")}`);
      return p.close();
    }
    await p.click("#bk-view");
    await p.waitForTimeout(1600);
    await p.click('label[for="bk-c-first"]');
    await p.waitForTimeout(1300);
    await p.check("#bk-meet-no");
    await p.waitForTimeout(1300);
    await p.check("#bk-meet");
    await p.waitForTimeout(1300);
    await p.click('label[for="bk-ti-15"]');
    await p.waitForTimeout(1300);
    await p.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(ownAt("first", "jfk") + MEET_AND_GREET + percentCents(legOn("first", "jfk").fare, "15")));
    assert.equal(ownAt("first", "jfk"), 31000, "the owner's First Class $310 from Manhattan");
    await p.click(await go(p));
    await p.waitForTimeout(1300);
    await details(p);
    await p.click("#bk-submit");
    await p.waitForSelector("#bk-tipd[open]");
    assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll("[name=tip]:checked")].map((x) => x.value)), ["15"], "the dialog opens on the 15% chosen on step 1");
    await p.click('label[for="bk-t-15"]');
    await p.waitForFunction((t) => document.getElementById("bk-tipd-t").textContent.endsWith(t), cash(ownAt("first", "jfk") + MEET_AND_GREET + percentCents(legOn("first", "jfk").fare, "15")));
    await p.waitForTimeout(400);
    const [value, shifts] = await cls(p);
    assert.equal(value, 0, shifts.join(" | "));
    await p.close();
  });
  await ctx.close();
}

for (const width of [390, 1440]) {
  const ctx = await context(G, { viewport: { width, height: width === 390 ? 844 : 900 } });
  await check(`B17 a load of /book#options at ${width} with every answer delayed 900 ms, no input at all: CLS stays 0`, async () => {
    const p = await open(ctx, G, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    await delayAll(p);
    await p.reload({ waitUntil: "load" });
    await p.waitForTimeout(1800);
    await priced(p);
    const [value, shifts] = await cls(p);
    assert.equal(value, 0, shifts.join(" | "));
    assert.equal(await p.getAttribute("#book-form", "data-step"), "options");
    await p.close();
  });
  await ctx.close();
}

{
  const F = await serve({ BOOK_MOCK: "true", FLIGHT_MOCK: "true" });
  for (const path of ["/", "/locations/jfk-airport", "/locations/manhattan"]) {
    for (const width of [320, 340, 360]) {
      const ctx = await context(F, { viewport: { width, height: 800 } });
      await check(`B17 ${path} at ${width}: in the hero or banner form the flight card reserves the live answer, so its arrival keeps CLS 0`, async () => {
        const p = await open(ctx, F, path);
        assert.ok(await p.evaluate(() => !!document.querySelector("[class*=__book] > #book-form")), "the form sits in a hero or banner");
        if (!/JFK/.test(await p.inputValue("#bk-from"))) await place(p, "from", "jfk", "John F. Kennedy (JFK), Terminal 4");
        await place(p, "to", "350 5th Ave, New York, NY 10118");
        await pickDate(p, "#bk-date-btn", nyDate(1));
        await p.evaluate(() => document.getElementById("bk-flight-f").scrollIntoView({ block: "center" }));
        await p.waitForTimeout(600);
        await p.evaluate(() => ((window.__cls = 0), (window.__shifts = [])));
        await p.click("#bk-flight");
        await p.keyboard.type("EK201");
        await p.waitForFunction(() => document.getElementById("bk-flight-status").textContent.includes(", now 3:10 PM"), null, { timeout: 6000 });
        await p.waitForTimeout(600);
        const [value, shifts] = await cls(p);
        assert.equal(value, 0, shifts.join(" | "));
        await p.close();
      });
      await ctx.close();
    }
  }
  F.child.kill();
}

for (const [path, width] of [["/book", 390], ["/locations/jfk-airport", 390], ["/book", 430], ["/locations/manhattan", 1024], ["/", 1100]]) {
  const ctx = await context(G, { viewport: { width, height: 800 } });
  await check(`B17 ${path} at ${width}: a long origin (LH 400 from Frankfurt-am-Main) with 12 PM times fits the flight card reserve, so its arrival keeps CLS 0`, async () => {
    const p = await open(ctx, G, path);
    const date = nyDate(1);
    const flight = { airline: "Lufthansa", number: "LH 400", origin: { city: "Frankfurt-am-Main", iata: "FRA" }, destination: { city: "New York", iata: "JFK" }, terminal: "1", scheduled: `${date} 12:55`, estimated: `${date} 12:10`, status: "Expected", updated: "" };
    await p.route("**/api/flight", (route) => (JSON.parse(route.request().postData() || "{}").probe ? route.continue() : route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ kind: "ok", flight }) })));
    if (!/JFK/.test(await p.inputValue("#bk-from"))) await place(p, "from", "jfk", "John F. Kennedy (JFK), Terminal 4");
    await place(p, "to", "350 5th Ave, New York, NY 10118");
    await pickDate(p, "#bk-date-btn", date);
    await p.evaluate(() => document.getElementById("bk-flight-f").scrollIntoView({ block: "center" }));
    await p.waitForTimeout(600);
    await p.evaluate(() => ((window.__cls = 0), (window.__shifts = [])));
    await p.click("#bk-flight");
    await p.keyboard.type("LH400");
    await p.waitForFunction(() => document.getElementById("bk-flight-status").textContent.includes("Set pickup to 12:10 PM"), null, { timeout: 6000 });
    await p.waitForTimeout(600);
    const [value, shifts] = await cls(p);
    assert.equal(value, 0, shifts.join(" | "));
    await p.close();
  });
  await ctx.close();
}

for (const [path, width, height] of [["/", 390, 844], ["/book", 390, 844], ["/", 1440, 900], ["/book", 1440, 900]]) {
  const ctx = await context(G, { viewport: { width, height } });
  const big = width >= 1024;
  await check(`B17 ${path} at ${width}: with Google keys the map card and the route list are drawn at the step switch${big ? "" : " on a phone too"}, the prices and the route come in one late answer, the drive time fills in place, CLS stays 0${path === "/book" ? ", also on /book#resume" : " on /book#options after the hand-off"}`, async () => {
    const p = await open(ctx, G, path);
    await place(p, "from", "edition", "The New York EDITION");
    await p.waitForFunction(() => /^v1\./.test(document.getElementById("bk-from-ticket").value));
    await place(p, "to", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await pickDate(p, "#bk-date-btn", DATE);
    await setTime(p, "12:40");
    await p.route("**/api/book", async (route) => {
      if (JSON.parse(route.request().postData() || "{}").action === "options") await new Promise((r) => setTimeout(r, 900));
      await route.continue().catch(() => {});
    });
    if (path === "/") await Promise.all([p.waitForURL(/\/book#options$/), p.click("#bk-view")]);
    else await p.click("#bk-view");
    assert.deepEqual([await p.isVisible("#bk-map"), await p.isVisible("#bk-drive"), await p.isVisible("#bk-route"), await p.isVisible("#bk-route-n")], [true, false, true, true]);
    assert.ok(await p.$("#bk-route .bk-route__z .bk-sk[aria-hidden=true]"), "the drop-off time waits in a skeleton");
    const frame = await p.evaluate(() => [document.getElementById("bk-map").getBoundingClientRect().height, document.getElementById("bk-route").getBoundingClientRect().height]);
    assert.ok(frame[0] >= 80, JSON.stringify(frame));
    await priced(p);
    await p.waitForSelector("#bk-map img");
    await p.waitForFunction(() => /^About /.test(document.querySelector("#bk-route .bk-route__z")?.textContent || ""));
    await p.waitForTimeout(400);
    let [value, shifts] = await cls(p);
    assert.equal(value, 0, shifts.join(" | "));
    assert.deepEqual(await p.evaluate(() => [document.getElementById("bk-map").getBoundingClientRect().height, document.getElementById("bk-route").getBoundingClientRect().height]), frame);
    assert.deepEqual(await p.$$eval("#bk-route li", (l) => l.map((x) => x.textContent)), ["12:40 PMThe New York EDITION, Madison Avenue, New York, NY", "About 1:25 PMJFK Terminal 4"]);
    assert.equal(await p.textContent("#bk-route-n"), DRIVE_N);
    assert.equal((await p.innerText("#bk-route-n")).trim(), DRIVE_SEEN, "beside the map image its own Google logo is the attribution");
    if (path === "/book") {
      await p.evaluate(() => sessionStorage.setItem("nlr-book", JSON.stringify({ ...JSON.parse(sessionStorage.getItem("nlr-book")), fields: Object.fromEntries(new FormData(document.getElementById("book-form"))), step: "details" })));
      await p.goto("about:blank");
      await p.goto(`${G.base}/book#resume`, { waitUntil: "load" });
      await priced(p);
      await p.waitForTimeout(1300);
      assert.deepEqual([await p.getAttribute("#book-form", "data-step"), await p.isVisible("#bk-map")], ["details", false]);
      [value, shifts] = await cls(p);
      assert.equal(value, 0, `resume: ${shifts.join(" | ")}`);
    }
    await p.unroute("**/api/book");
    await p.close();
  });
  await ctx.close();
}

for (const path of ["/", "/book", "/locations/laguardia-airport", "/locations/manhattan"]) {
  const ctx = await context(P);
  await check(`B18 ${path}: no horizontal overflow at 320 and 360 in ${path === "/book" ? "steps 1, 2 and 3" : "step 1"}`, async () => {
    const p = await open(ctx, P, path);
    for (const w of [320, 360]) {
      await p.setViewportSize({ width: w, height: 720 });
      await p.waitForTimeout(100);
      assert.ok((await overflow(p)) <= 1, `step 1 at ${w}: ${await overflow(p)}px`);
    }
    await trip(p, { from: ["lga", "LaGuardia (LGA), Terminal B"] });
    await type(p, "to", "terminal");
    for (const w of [320, 360]) {
      await p.setViewportSize({ width: w, height: 720 });
      await p.waitForTimeout(100);
      assert.ok((await overflow(p)) <= 1, `open list at ${w}: ${await overflow(p)}px`);
    }
    await p.keyboard.press("Escape");
    await p.click("#bk-date-btn");
    for (const w of [320, 360]) {
      await p.setViewportSize({ width: w, height: 720 });
      await p.waitForTimeout(100);
      assert.ok((await overflow(p)) <= 1, `open calendar at ${w}: ${await overflow(p)}px`);
    }
    await p.keyboard.press("Escape");
    if (path !== "/book") return p.close();
    await place(p, "to", "350 5th Ave, New York, NY 10118");
    await view(p);
    await priced(p);
    for (const w of [320, 360]) {
      await p.setViewportSize({ width: w, height: 720 });
      await p.waitForTimeout(100);
      assert.ok((await overflow(p)) <= 1, `step 2 at ${w}: ${await overflow(p)}px`);
    }
    await next(p);
    await p.check("#bk-r-other");
    for (const w of [320, 360]) {
      await p.setViewportSize({ width: w, height: 720 });
      await p.waitForTimeout(100);
      assert.ok((await overflow(p)) <= 1, `step 3 at ${w}: ${await overflow(p)}px`);
    }
    await p.close();
  });
  await ctx.close();
}

{
  const ctx = await context(P, { viewport: { width: 1280, height: 900 } });
  await check("B19 the tab order reaches Book your ride, in step 1 the Bags, Child seats and Dogs rows, the cards, the tip, Where we meet, the sign name and Continue, in step 2 Edit trip in Your trip, every detail control and Book and pay online, and in the tip dialog the heading, the choices, Continue to payment and Back, each with a visible focus ring", async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await p.focus("#bk-time");
    let reached = false;
    for (let i = 0; i < 8 && !reached; i++) {
      await p.keyboard.press("Tab");
      reached = await p.evaluate(() => document.activeElement.id === "bk-view");
    }
    assert.ok(reached, "Tab never reached Book your ride");
    const ring = (sel) => p.evaluate((s) => { const c = getComputedStyle(document.querySelector(s)); return [c.outlineStyle, parseFloat(c.outlineWidth)]; }, sel);
    const [style, width] = await ring("#bk-view");
    assert.ok(style !== "none" && width >= 2, `${style} ${width}`);
    await p.keyboard.press("Enter");
    await priced(p);
    const seen = [];
    for (let i = 0; i < 60 && !seen.includes("bk-next"); i++) {
      await p.keyboard.press("Tab");
      seen.push(await p.evaluate(() => document.activeElement.id));
    }
    assert.ok(seen.includes("bk-c-suv") && seen.includes("bk-next"), seen.join(" "));
    assert.deepEqual(["bk-xr-bags-b", "bk-xr-kids-b", "bk-xr-pets-b", "bk-c-suv", "bk-ti-0", "bk-meet-no", "bk-next"].map((id) => seen.indexOf(id)).every((v, i, a) => v >= 0 && (!i || v > a[i - 1])), true, seen.join(" "));
    assert.ok(!seen.some((id) => /^bk-t-/.test(id)), `the dialog's choices are not in the tab order of step 1: ${seen.join(" ")}`);
    assert.ok(!seen.includes("bk-sign"), `Curbside pickup, the default, leaves the sign name out: ${seen.join(" ")}`);
    await p.check("#bk-meet");
    await priced(p);
    await p.focus("#bk-meet");
    const after = [];
    for (let i = 0; i < 20 && !after.includes("bk-next"); i++) {
      await p.keyboard.press("Tab");
      after.push(await p.evaluate(() => document.activeElement.id));
    }
    assert.ok(after.includes("bk-sign") && after.indexOf("bk-sign") < after.indexOf("bk-next"), `Inside pickup brings the sign name in before Continue: ${after.join(" ")}`);
    for (const [id, sel] of [["bk-ti-0", "#bk-ti-0"], ["bk-meet", 'label[for="bk-meet"]']]) {
      await p.focus(`#${id}`);
      const [st, wd] = await ring(sel);
      const under = await p.evaluate((x) => getComputedStyle(document.querySelector(x)).boxShadow, sel);
      assert.ok((st !== "none" && wd >= 2) || /rgb/.test(under), `${id}: ${st} ${wd} ${under}`);
    }
    await p.focus("#bk-xr-kids-b");
    const [s1, w1] = await ring("#bk-xr-kids-b");
    assert.ok(s1 !== "none" && w1 >= 2, `the Child seats row draws its ring: ${s1} ${w1}`);
    await p.focus("#bk-next");
    const [s2, w2] = await ring("#bk-next");
    assert.ok(s2 !== "none" && w2 >= 2, `${s2} ${w2}`);
    await p.keyboard.press("Enter");
    assert.equal(await p.evaluate(() => document.activeElement.id), "bk-det-h");
    const kids = [];
    const want = ["bk-check-edit", "bk-r-other", "bk-name", "bk-email", "bk-phone-cc", "bk-phone", "bk-reach-phone", "bk-notes-add", "bk-submit"];
    const order = [];
    for (let i = 0; i < 46 && !order.includes("bk-submit"); i++) {
      await p.keyboard.press("Tab");
      const id = await p.evaluate(() => document.activeElement.id || document.activeElement.getAttribute("aria-label") || "");
      order.push(id);
      if (want.includes(id)) {
        const at = kids.includes(id) ? `#bk-kids [aria-label="${id}"]` : `#${id}`;
        const [st, wd] = await ring(id === "bk-meet-no" ? 'label[for="bk-meet-no"]' : id === "bk-phone-cc" ? "#bk-phone-f .bk-cc" : at);
        const under = await p.evaluate((x) => getComputedStyle(document.querySelector(x).closest(".bk-row") || document.querySelector(x)).boxShadow, at);
        if (id === "bk-phone-cc") assert.ok(st !== "none" && wd >= 2, `the country select draws its ring on its face: ${st} ${wd}`);
        else assert.ok((st !== "none" && wd >= 2) || /0px -2px/.test(under) || /rgb/.test(under), `${id}: ${st} ${wd} ${under}`);
      }
    }
    assert.deepEqual(want.map((id) => order.indexOf(id) >= 0), want.map(() => true), order.join(" "));
    assert.deepEqual(want.map((id) => order.indexOf(id)), [...want.map((id) => order.indexOf(id))].sort((a, b) => a - b), order.join(" "));
    assert.ok(!order.some((id) => /^bk-(t-|meet|sign)/.test(id)), `step 2 has no gratuity or pickup to tab to: ${order.join(" ")}`);
    await details(p);
    await p.focus("#bk-submit");
    await p.keyboard.press("Enter");
    await p.waitForSelector("#bk-tipd[open]");
    const dialog = [await p.evaluate(() => document.activeElement.id)];
    for (let i = 0; i < 3; i++) {
      await p.keyboard.press("Tab");
      dialog.push(await p.evaluate(() => document.activeElement.id));
    }
    assert.deepEqual(dialog, ["bk-tipd-h", `bk-t-${TIP_DEFAULT}`, "bk-tipd-go", "bk-tipd-x"], "the dialog's tab order: the heading, the choices as one stop, Continue to payment and Back");
    for (const [id, sel] of [[`bk-t-${TIP_DEFAULT}`, `#bk-t-${TIP_DEFAULT}`], ["bk-tipd-go", "#bk-tipd-go"], ["bk-tipd-x", "#bk-tipd-x"]]) {
      await p.focus(`#${id}`);
      const [st, wd] = await ring(sel);
      const under = await p.evaluate((x) => getComputedStyle(document.querySelector(x)).boxShadow, sel);
      assert.ok((st !== "none" && wd >= 2) || /rgb/.test(under), `${id}: ${st} ${wd} ${under}`);
    }
    await p.close();
  });
  await ctx.close();
}

{
  const ctx = await context(P, { viewport: { width: 1440, height: 800 } });
  await check("B19 with the pills showing at 1440 by 800, Shift+Tab from Book and pay online back to the class rows leaves the checked row fully below the pills bar", async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    await pillRoom(p);
    await p.evaluate(() => scrollTo(0, document.getElementById("bk-cards").getBoundingClientRect().bottom + scrollY + 40));
    await p.waitForFunction(() => document.getElementById("bk-pills").classList.contains("is-on"));
    await p.focus("#bk-next");
    let id = "";
    for (let i = 0; i < 12 && id !== "bk-c-suv"; i++) {
      await p.keyboard.press("Shift+Tab");
      id = await p.evaluate(() => document.activeElement.id);
    }
    assert.equal(id, "bk-c-suv", "Shift+Tab reaches the checked class row");
    await p.waitForTimeout(200);
    const [box, bar] = await p.evaluate(() => [document.getElementById("bk-c-suv").getBoundingClientRect().top, document.getElementById("bk-pills").getBoundingClientRect().bottom]);
    assert.ok(box >= bar, `checkbox top ${box}, pills bottom ${bar}`);
    await p.close();
  });
  await ctx.close();
}

{
  const ctx = await context(P, { forcedColors: "active" });
  await check("B20 forced colors: the selected card has a visible Highlight border, the cards and the list a CanvasText border", async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    const b = await p.evaluate(() => {
      const sel = getComputedStyle(document.querySelector('label[for="bk-c-suv"]'));
      const other = getComputedStyle(document.querySelector('label[for="bk-c-first"]'));
      return [sel.borderTopStyle, parseFloat(sel.borderTopWidth), sel.borderTopColor, other.borderTopStyle, parseFloat(other.borderTopWidth), other.borderTopColor];
    });
    assert.ok(b[0] === "solid" && b[1] >= 2 && b[3] === "solid" && b[4] >= 1 && b[2] !== b[5], JSON.stringify(b));
    assert.deepEqual(await p.$$eval("#bk-sum .bk-chip", (c) => c.map((x) => getComputedStyle(x).textDecorationLine)), ["underline", "underline"], "the trip chips keep an underline as their button cue");
    await next(p);
    const t = await p.evaluate(() => {
      const c = (s) => getComputedStyle(document.querySelector(s));
      const mark = (id) => {
        const g = document.getElementById(id), f = g.querySelector("label"), l = g.querySelector(":checked").parentNode, i = getComputedStyle(f, "::before"), m = new DOMMatrixReadOnly(i.transform === "none" ? undefined : i.transform), fr = f.getBoundingClientRect(), lr = l.getBoundingClientRect();
        if (!g.classList.contains("bk-ix")) return [getComputedStyle(l).backgroundColor, true];
        return [i.backgroundColor, Math.max(Math.abs(fr.left + f.clientLeft + m.m41 - lr.left), Math.abs(parseFloat(i.width) - lr.width), Math.abs(fr.top + f.clientTop + m.m42 - lr.top)) <= 1];
      };
      const box = c("#bk-r-other"), off = c('label[for="bk-reach-wa"]');
      return [box.appearance, ...mark("bk-reach"), off.borderTopStyle];
    });
    assert.ok(t[0] === "auto" && !/^rgba\(0, 0, 0, 0\)$|^transparent$/.test(t[1]) && t[2] && t[3] === "solid", JSON.stringify(t));
    await p.close();
  });
  await ctx.close();
}
{
  const ctx = await context(P, { reducedMotion: "reduce" });
  await check("B20 reduced motion: the popups, the calendar and the cards have transitions of at most 1 ms", async () => {
    const p = await open(ctx, P, "/book");
    await p.click("#bk-from");
    const t = await p.evaluate(() => [...document.querySelectorAll(".bk-pop, .bk-pop [role=option], .bk-cal, .bk-card, .bk-link, .bk-mode label, .btn")].map((e) => getComputedStyle(e).transitionDuration.split(",").map(parseFloat)).flat());
    await p.keyboard.press("Escape");
    await p.click("#bk-date-btn");
    t.push(...(await p.evaluate(() => [...document.querySelectorAll(".bk-cal, .bk-cal button")].map((e) => getComputedStyle(e).transitionDuration.split(",").map(parseFloat)).flat())));
    assert.ok(t.every((d) => d <= 0.001), JSON.stringify([...new Set(t)]));
    await p.close();
  });
  await ctx.close();
}
{
  const ctx = await context(P, { reducedMotion: "reduce", viewport: { width: 1440, height: 900 } });
  await check("B20 reduced motion: the pickup panel on / and the pills on /book have transitions of at most 1 ms", async () => {
    const p = await open(ctx, P, "/");
    await p.click("#bk-from");
    const t = await p.evaluate(() => [document.getElementById("bk-from-pop"), document.getElementById("bk-search"), document.querySelector(".hero h1")].map((e) => getComputedStyle(e).transitionDuration.split(",").map(parseFloat)).flat());
    await p.goto(`${P.base}/book`, { waitUntil: "load" });
    t.push(...(await p.evaluate(() => [document.getElementById("bk-pills"), ...document.querySelectorAll(".bk-pill")].map((e) => getComputedStyle(e).transitionDuration.split(",").map(parseFloat)).flat())));
    assert.ok(t.every((d) => d <= 0.001), JSON.stringify([...new Set(t)]));
    await p.close();
  });
  await ctx.close();
}

const GT = () => {
  window.nlrGtag = (...a) => {
    const v = JSON.parse(sessionStorage.getItem("__gt") || "[]");
    v.push(`${location.pathname} ${a[1]}`);
    sessionStorage.setItem("__gt", JSON.stringify(v));
  };
};
async function hostTrip(page) {
  await place(page, "from", "jfk", "John F. Kennedy (JFK), Terminal 4");
  await place(page, "to", "350 5th Ave, New York, NY 10118");
  await pickDate(page, "#bk-date-btn", DATE);
  await setTime(page, "14:00");
}
const chips = (page) => page.$$eval("#bk-sum .bk-chip", (c) => c.map((x) => x.textContent.replace(/^Change /, "")));
for (const [path, width] of [["/", 1440], ["/locations/manhattan", 390]]) {
  const ctx = await context(P, { viewport: { width, height: width === 390 ? 844 : 900 } });
  await ctx.addInitScript(GT);
  await check(`B21 hand-off from ${path} at ${width}: Book your ride opens /book#options with the same trip and the five prices, one book_now_click on the host, back and forward`, async () => {
    const p = await open(ctx, P, path);
    await hostTrip(p);
    await Promise.all([p.waitForURL(/\/book#options$/), p.click("#bk-view")]);
    await priced(p);
    assert.equal(new URL(p.url()).search, "");
    assert.deepEqual(await chips(p), [`JFK Terminal 4 to 350 5th Ave, New York`,`${shortDate(DATE)}, 2:00 PM`]);
    assert.deepEqual(await cards(p), JFK_CARDS);
    assert.deepEqual(await p.evaluate(() => [document.getElementById("book-form").dataset.step, JSON.parse(sessionStorage.getItem("nlr-book")).step, document.activeElement.id]), ["options", "options", "bk-opt-h"]);
    const gt = await p.evaluate(() => JSON.parse(sessionStorage.getItem("__gt") || "[]"));
    assert.deepEqual(gt.filter((e) => e.endsWith(" book_now_click")), [`${path} book_now_click`]);
    await p.goBack({ waitUntil: "load" });
    assert.equal(new URL(p.url()).pathname, path);
    await p.goForward({ waitUntil: "load" });
    assert.equal(new URL(p.url()).pathname + new URL(p.url()).hash, "/book#options");
    await priced(p);
    assert.deepEqual(await cards(p), JFK_CARDS);
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await ctx.close();
}

{
  const ctx = await context(P);
  await check("B22 details: the browser checks run in order, someone else needs a passenger name, the sign follows the rider, the flight mirror writes flight, and the pay body carries the details without the passenger for Me", async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    assert.deepEqual([await p.isChecked("#bk-meet-no"), await p.isChecked("#bk-meet")], [true, false], "a JFK pickup opens on Curbside pickup");
    await p.check("#bk-meet");
    await priced(p);
    await next(p);
    const fail = async (...ids) => {
      await p.click(await payBtn(p));
      assert.deepEqual(await p.evaluate(() => [document.activeElement.id, [...document.querySelectorAll(".bk-det .bk-e.is-on")].map((e) => e.id)]), [`bk-${ids[0]}`, ids.map((id) => `e-${id}`)], ids.join());
      for (const id of ids) assert.equal(await p.getAttribute(`#bk-${id}`, "aria-invalid"), "true", id);
      const errs = await p.evaluate(() => [document.getElementById("bk-errs").hidden, document.querySelectorAll("#bk-errs a").length]);
      assert.deepEqual(ids.length > 1 ? errs : errs[0], ids.length > 1 ? [false, ids.length] : true, "the error summary lists two or more");
    };
    await fail("name", "email", "phone");
    assert.equal(await p.textContent("#bk-status"), "3 things to fix: full name, email and mobile number.");
    await p.fill("#bk-name", "Ana Lopez");
    await p.fill("#bk-email", "ana@example");
    await fail("email", "phone");
    await p.fill("#bk-email", ME.email);
    await p.fill("#bk-phone", "555 01");
    await fail("phone");
    await p.fill("#bk-phone", ME.phone);
    assert.deepEqual([await p.isVisible("#bk-sign"), await p.inputValue("#bk-sign"), await p.isVisible("#bk-pname"), await p.isVisible("#bk-dflight")], [false, "Ana Lopez", false, true], "the sign name waits on step 1 and follows the rider's name");
    await p.click("#bk-name");
    assert.deepEqual([await p.inputValue("#bk-phone"), await p.inputValue("#bk-phone-cc")], ["212 555 0100", "US"], "a typed +1 moves to the country code when the field is left");
    await p.check("#bk-r-other");
    assert.deepEqual([await p.isVisible("#bk-pname"), await p.isVisible("#bk-pphone")], [true, true]);
    await fail("pname", "pphone");
    await p.fill("#bk-pname", "Ben Ortiz");
    assert.equal(await p.inputValue("#bk-sign"), "Ben Ortiz");
    await p.fill("#bk-pphone", "call me");
    await fail("pphone");
    await p.fill("#bk-pphone", "");
    await fail("pphone");
    assert.equal(await p.textContent("#e-pphone"), "Add the passenger's mobile number, and check its country code.");
    await p.click("#bk-back");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
    await priced(p);
    assert.deepEqual([await p.isVisible("#bk-sign"), await p.inputValue("#bk-sign"), await p.textContent("#bk-signname")], [true, "Ben Ortiz", "Ben Ortiz"], "on step 1 the sign shows the passenger's name");
    await p.fill("#bk-sign", "Dr Ortiz");
    await next(p);
    await p.fill("#bk-pname", "Benjamin Ortiz");
    assert.equal(await p.inputValue("#bk-sign"), "Dr Ortiz", "own typing stops the autofill");
    await p.uncheck("#bk-r-other");
    assert.equal(await p.isVisible("#bk-pname"), false);
    await p.fill("#bk-dflight", "EK201");
    assert.equal(await p.inputValue("#bk-flight"), "EK201");
    assert.equal(await p.isVisible("#bk-notes"), false, "the notes wait behind Add a note");
    await p.click("#bk-notes-add");
    assert.equal(await p.evaluate(() => document.activeElement.id), "bk-notes");
    await p.fill("#bk-notes", "Two large cases");
    await p.click('label[for="bk-reach-wa"]');
    await p.route("**/booking-confirmed*", (r) => r.fulfill({ status: 204, body: "" }));
    const [req] = await Promise.all([p.waitForRequest((r) => r.url().endsWith("/api/book") && JSON.parse(r.postData() || "{}").action === "pay"), payTip(p)]);
    const body = JSON.parse(req.postData());
    assert.deepEqual(["rider", "name", "email", "phone", "phone_cc", "reach", "sign", "notes", "flight"].map((k) => body[k]), ["me", "Ana Lopez", ME.email, "212 555 0100", "US", "whatsapp", "Dr Ortiz", "Two large cases", "EK201"]);
    assert.ok(!("pname" in body) && !("pphone" in body) && !("pphone_cc" in body), "no passenger fields for Me");
    await p.close();
  });
  await ctx.close();
}

{
  const ctx = await context(P);
  await check("B23 reload and back: a reload on #options and on #details keeps the step, the class, the pickup and the details, a tip chosen in the dialog never comes back with a reload, Back walks the steps", async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    await p.click('label[for="bk-c-first"]');
    await priced(p);
    await p.reload({ waitUntil: "load" });
    await priced(p);
    assert.deepEqual([await p.getAttribute("#book-form", "data-step"), await p.isChecked("#bk-c-first"), await p.inputValue("#bk-from")], ["options", true, "JFK Terminal 4"]);
    await p.check("#bk-meet-no");
    await priced(p);
    await next(p);
    await details(p);
    await p.click("#bk-submit");
    await p.waitForSelector("#bk-tipd[open]");
    await p.check("#bk-t-10");
    await p.waitForTimeout(400);
    const phone = await p.inputValue("#bk-phone");
    await p.reload({ waitUntil: "load" });
    await priced(p);
    assert.deepEqual([await p.getAttribute("#book-form", "data-step"), await p.isChecked("#bk-c-first"), await p.isChecked("#bk-meet-no"), await p.inputValue("#bk-name"), await p.inputValue("#bk-phone"), await p.evaluate(() => document.getElementById("bk-tipd").open)], ["details", true, true, ME.name, phone, false], "a reload keeps the class, Curbside pickup and the details, and the tip dialog closed");
    assert.equal(await p.textContent("#price-total"), cash(START_OF("first", "jfk")), "the price box shows the price without a tip");
    await p.click("#bk-submit");
    await p.waitForSelector("#bk-tipd[open]");
    assert.equal(await p.evaluate(() => document.querySelectorAll("[name=tip]:checked").length), 0, "after a reload the tip dialog opens with nothing chosen, so no tip is ever chosen for the rider");
    await p.keyboard.press("Escape");
    await p.waitForFunction(() => !document.getElementById("bk-tipd").open);
    await p.goBack();
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
    assert.equal(new URL(p.url()).hash, "#options");
    await priced(p);
    await p.waitForTimeout(400);
    await p.reload({ waitUntil: "load" });
    await priced(p);
    assert.deepEqual([await p.getAttribute("#book-form", "data-step"), await p.isChecked("#bk-c-first"), await p.isVisible("#bk-tip"), await p.textContent("#price-total")], ["options", true, false, cash(START_OF("first", "jfk"))], "a reload on step 1 keeps the class and shows no tip");
    await p.goBack();
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "search");
    assert.equal(new URL(p.url()).hash, "");
    await p.close();
  });
  await ctx.close();
}

{
  const nojs = await context(P, { javaScriptEnabled: false });
  await check("B24 without javascript on /locations/manhattan, Book your ride sends GET to /book?...&action=options#from-search and /book shows the FULL form and the note", async () => {
    const p = await open(nojs, P, "/locations/manhattan");
    await p.fill("#bk-from", "John F. Kennedy (JFK), Terminal 4");
    await p.fill("#bk-to", "350 5th Ave, New York, NY 10118");
    await p.fill("#bk-date", DATE);
    await setTime(p, "14:00");
    await Promise.all([p.waitForURL(/\/book\?.*#from-search$/), p.click("#bk-view")]);
    const u = new URL(p.url());
    assert.deepEqual([u.pathname, u.searchParams.get("action"), u.searchParams.get("from_text"), u.searchParams.get("date"), u.searchParams.get("time"), u.searchParams.get("trip_type")], ["/book", "options", "John F. Kennedy (JFK), Terminal 4", DATE, "14:00", "one"]);
    assert.ok(await p.isVisible("#from-search"));
    assert.ok(await p.isVisible("#bk-submit"));
    assert.equal(await p.getAttribute("#book-form", "method"), "post");
    assert.equal(await p.inputValue("#bk-from"), "");
    await p.close();
  });
  await nojs.close();
}

{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  await ctx.route((u) => !u.href.startsWith(P.base), (r) => r.fulfill({ status: 204, body: "" }));
  await check("B25 with the host page's pay script blocked, the GET from /locations/manhattan reaches /book, which restores the query, opens step 2 and leaves /book#options with no query", async () => {
    const p = await ctx.newPage();
    await p.route(/\/assets\/pay\./, (r) => (/\/locations\/manhattan$/.test(r.request().headers().referer || "") ? r.fulfill({ status: 404, body: "" }) : r.continue()));
    await p.goto(`${P.base}/locations/manhattan`, { waitUntil: "load" });
    assert.equal(await p.evaluate(() => document.getElementById("book-form").classList.contains("is-js")), false);
    await oneWay(p);
    await p.fill("#bk-from", "John F. Kennedy (JFK), Terminal 4");
    await p.fill("#bk-from-id", "jfk-t4").catch(() => p.evaluate(() => (document.getElementById("bk-from-id").value = "jfk-t4")));
    await p.fill("#bk-to", "350 5th Ave, New York, NY 10118");
    await p.fill("#bk-date", DATE);
    await setTime(p, "14:00");
    await Promise.all([p.waitForURL(/\/book/), p.click("#bk-view")]);
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
    await priced(p);
    assert.equal(new URL(p.url()).search + new URL(p.url()).hash, "#options");
    assert.deepEqual(await p.evaluate(() => [document.getElementById("bk-from").value, document.getElementById("bk-from-id").value, document.getElementById("bk-to").value, document.getElementById("bk-time").value, JSON.parse(sessionStorage.getItem("nlr-book")).step]), ["John F. Kennedy (JFK), Terminal 4", "jfk-t4", "350 5th Ave, New York, NY 10118", "14:00", "options"]);
    assert.equal(await p.isVisible("#from-search"), false);
    assert.deepEqual(await cards(p), JFK_CARDS);
    await p.close();
  });
  await ctx.close();
}

{
  const ctx = await context(P, { viewport: { width: 1440, height: 800 } });
  await check("B26 at 1440 by 800, where the page scrolls the cards above the header, the sticky pills appear, a pill click selects its class and reprices", async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    assert.equal(await p.evaluate(() => document.getElementById("bk-pills").classList.contains("is-on")), false);
    assert.deepEqual(await p.$$eval(".bk-pill", (s) => s.map((x) => [x.dataset.c, x.firstElementChild.textContent, x.lastElementChild.textContent])), CLASS_KEYS.map((k, i) => [k, ["Business SUV", "Business Premium SUV", "VIP First Class SUV", "First Class", "Executive Sedan", "Electric Class", "Executive Luxury Sprinter"][i], JFK_CARDS[CARD_KEYS.indexOf(k === "sprinter" ? "sprinter-executive" : k)]]));
    await pillRoom(p);
    await p.evaluate(() => scrollTo(0, document.getElementById("bk-cards").getBoundingClientRect().bottom + scrollY + 20));
    await p.waitForFunction(() => document.getElementById("bk-pills").classList.contains("is-on"));
    const box = await p.evaluate(() => { const r = document.getElementById("bk-pills").getBoundingClientRect(), c = document.getElementById("bk-cards").getBoundingClientRect(); return [Math.round(r.top), Math.round(r.height), Math.round(r.left - c.left), Math.round(r.width - c.width), getComputedStyle(document.getElementById("bk-pills")).visibility]; });
    assert.deepEqual(box, [76, 64, 0, 0, "visible"]);
    const pills = await p.$$eval(".bk-pill", (s) => s.map((x) => { const [n, v] = x.children; return [Math.round(x.getBoundingClientRect().height), Math.round(n.getBoundingClientRect().height), getComputedStyle(v).display !== "none" && v.getBoundingClientRect().top >= n.getBoundingClientRect().bottom - 1]; }));
    assert.deepEqual(pills, CLASS_KEYS.map(() => [40, 16, true]), "each pill shows its name on one line and its price below");
    await p.click(".bk-pill[data-c=sedan]");
    assert.equal(await p.isChecked("#bk-c-sedan"), true);
    await priced(p);
    assert.deepEqual([await p.textContent("#bk-choice"), await p.evaluate(() => document.querySelector(".bk-pill.is-on").dataset.c), (await p.textContent("#bk-next")).trim(), await p.$eval("#bk-tot-v", (x) => x.firstChild.textContent)], ["Executive SedanMercedes-Benz E-Class or similar", "sedan", "Continue", cash(START_OF("sedan"))]);
    await p.evaluate(() => scrollTo(0, 0));
    await p.waitForFunction(() => !document.getElementById("bk-pills").classList.contains("is-on"));
    await p.close();
  });
  await ctx.close();
}
for (const width of [1366, 1440]) {
  const ctx = await context(P, { viewport: { width, height: 900 } });
  await check(`B26 at ${width} with the WCAG text spacing each sticky pill shows its whole class name, wrapped where it needs to be, inside the pill and the bar (WCAG 1.4.12)`, async () => {
    const p = await open(ctx, P, "/book");
    await p.addStyleTag({ content: "*{line-height:1.5!important;letter-spacing:.12em!important;word-spacing:.16em!important}p{margin-bottom:2em!important}" });
    await trip(p);
    await view(p);
    await priced(p);
    await pillRoom(p);
    await p.evaluate(() => scrollTo(0, document.getElementById("bk-cards").getBoundingClientRect().bottom + scrollY + 20));
    await p.waitForFunction(() => document.getElementById("bk-pills").classList.contains("is-on"));
    const cut = await p.$$eval(".bk-pill", (s) => {
      const bar = document.getElementById("bk-pills").getBoundingClientRect();
      return s.flatMap((x) => {
        const n = x.firstElementChild, r = x.getBoundingClientRect();
        return n.scrollWidth > n.clientWidth + 1 || n.scrollHeight > n.clientHeight + 1 || r.top < bar.top - 0.5 || r.bottom > bar.bottom + 0.5 ? [n.textContent] : [];
      });
    });
    assert.deepEqual(cut, []);
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await ctx.close();
}
for (const width of [1024, 1100, 1200, 1279]) {
  const ctx = await context(P, { viewport: { width, height: 800 } });
  await check(`B26 at ${width} the seven sticky pills are 40 px tall with each class name on one or two lines, inside a 64 px bar`, async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    await pillRoom(p);
    await p.evaluate(() => scrollTo(0, document.getElementById("bk-cards").getBoundingClientRect().bottom + scrollY + 20));
    await p.waitForFunction(() => document.getElementById("bk-pills").classList.contains("is-on"));
    const [bar, pills] = await p.evaluate(() => [Math.round(document.getElementById("bk-pills").getBoundingClientRect().height), [...document.querySelectorAll(".bk-pill")].map((x) => [Math.round(x.getBoundingClientRect().height), Math.round(x.firstElementChild.getBoundingClientRect().height / 16)])]);
    assert.equal(bar, 64);
    assert.deepEqual(pills.map(([h]) => h), Array(7).fill(40), JSON.stringify(pills));
    assert.ok(pills.every(([, n]) => n >= 1 && n <= 2), JSON.stringify(pills));
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await ctx.close();
}
{
  const ctx = await context(P, { viewport: { width: 390, height: 844 } });
  await check("B26 at 390 the bottom bar shows the class and the total, its Continue opens step 2, and the site action bar is display none on /book in every step", async () => {
    const p = await open(ctx, P, "/book");
    const bar = () => p.evaluate(() => getComputedStyle(document.querySelector("nav.actionbar")).display);
    assert.equal(await bar(), "none", "no call or WhatsApp bar on /book step 1");
    await trip(p);
    await view(p);
    await priced(p);
    assert.deepEqual([await p.isVisible("#bk-bar"), await p.textContent("#bk-bar-name"), await p.textContent("#bk-bar-total"), await p.isVisible("#bk-next"), (await p.textContent("#bk-bar-go")).trim(), await p.getAttribute("#bk-bar-go", "aria-label"), await p.getAttribute("#bk-bar-go", "aria-describedby")], [true, "Business SUV", `${cash(START)} total`, true, "Continue", null, "bk-nopay"]);
    assert.ok(await p.evaluate(() => parseFloat(getComputedStyle(document.getElementById("bk-bar")).minHeight) >= 68), "the bar is at least 68 px tall");
    assert.equal(await bar(), "none");
    const r = await p.evaluate(() => { const b = document.getElementById("bk-bar").getBoundingClientRect(); return [Math.round(b.bottom), Math.round(b.left), Math.round(b.right - document.documentElement.getBoundingClientRect().width)]; });
    assert.deepEqual(r, [844, 0, 0]);
    await p.click("#bk-bar-go");
    assert.deepEqual([await p.getAttribute("#book-form", "data-step"), await p.isVisible("#bk-bar"), await bar(), await p.evaluate(() => document.activeElement.id)], ["details", false, "none", "bk-det-h"]);
    assert.deepEqual(await p.evaluate(() => [getComputedStyle(document.getElementById("bk-bar")).display, getComputedStyle(document.getElementById("book-form")).paddingBottom, document.getElementById("bk-submit").textContent.trim(), !!document.querySelector("#bk-submit use[href='#i-lock']")]), ["none", "0px", "Book and pay online", true], "in step 3 no bar covers the form and the form keeps no room for one, the pay button follows the total (owner request 4)");
    assert.ok(await p.evaluate(() => document.getElementById("bk-submit").getBoundingClientRect().top > innerHeight), "the pay button waits at the end of the step, below the details");
    await p.evaluate(() => document.getElementById("bk-submit").scrollIntoView({ block: "center" }));
    assert.deepEqual(await p.evaluate(() => { const r = document.getElementById("bk-submit").getBoundingClientRect(); return [r.top >= 0 && r.bottom <= innerHeight, getComputedStyle(document.getElementById("bk-bar")).display]; }), [true, "none"]);
    await p.close();
  });
  await ctx.close();
}

for (const width of [390, 1440]) {
  const ctx = await context(P, { viewport: { width, height: width === 390 ? 844 : 900 } });
  await check(`B14 on a SEARCH host at ${width}, the ${width === 390 ? "action bar" : "header"} Book a car focuses the pickup box without leaving the page`, async () => {
    const p = await open(ctx, P, "/locations/manhattan");
    const sel = width === 390 ? ".actionbar__cell--book" : ".site-header__desk a.btn";
    assert.deepEqual(await p.evaluate((s) => [document.querySelector(s).getAttribute("href"), document.querySelector(s).getAttribute("aria-current")], sel), ["#book-form", null]);
    let nav = false;
    p.on("request", (r) => r.isNavigationRequest() && (nav = true));
    await p.evaluate((s) => document.querySelector(s).click(), sel);
    await p.waitForTimeout(200);
    assert.deepEqual([nav, await p.evaluate(() => document.activeElement.id)], [false, "bk-from"]);
    await p.close();
  });
  await ctx.close();
}

async function hourlyTrip(p) {
  await p.click('label[for="bk-hour"]');
  await place(p, "from", "277 Bedford Ave, Brooklyn, NY 11211");
  await pickDate(p, "#bk-date-btn", DATE);
  await setTime(p, "12:40");
  await view(p);
  await priced(p);
}

for (const [width, height] of [[1440, 900], [1280, 720]]) {
  const ctx = await context(P, { viewport: { width, height } });
  await check(`B27 at ${width} by ${height} on /, focusing the pickup opens its list as a panel under the field and above the page, the drop-off has its own under its field, Escape closes each with focus kept, and the hero and the static trust row under it stay put`, async () => {
    const p = await open(ctx, P, "/");
    await settle(p, 300);
    await showBar(p);
    const geo = () => p.evaluate(() => [".hero", ".assure-row--page", ".hero h1", ".hero__tags--svc", "#bk-mode", "#bk-search"].map((s) => { const b = document.querySelector(s).getBoundingClientRect(); return [Math.round(b.top + scrollY), Math.round(b.height)].join(); }));
    const under = (id) => p.evaluate((i) => { const e = document.getElementById(i), a = e.getBoundingClientRect(), f = e.parentElement.getBoundingClientRect(); return [e.matches(":popover-open"), Math.round(a.top - f.bottom), Math.round(a.left - f.left), a.bottom <= innerHeight && a.right <= innerWidth && a.top >= document.querySelector(".site-header").getBoundingClientRect().bottom]; }, id);
    assert.deepEqual(await p.evaluate(() => [document.getElementById("bk-help"), getComputedStyle(document.getElementById("bk-assure")).display]), [null, "none"], "no help row, and the form's trust row hides on the hero from 1024");
    const still = await geo();
    await tap(p, "#bk-from");
    await p.waitForTimeout(400);
    assert.deepEqual(await under("bk-from-pop"), [true, 4, 0, true]);
    assert.deepEqual(await geo(), still, "the hero, the trust row, the headline, the lines under it, the switch and the bar keep their places");
    await tap(p, "#bk-to");
    await p.waitForTimeout(400);
    assert.deepEqual(await under("bk-to-pop"), [true, 4, 0, true], "the drop-off list sits under the drop-off");
    await p.keyboard.press("Escape");
    await p.waitForTimeout(200);
    assert.deepEqual([await p.isVisible("#bk-to-pop"), await p.evaluate(() => document.activeElement.id)], [false, "bk-to"], "Escape closes the list and keeps focus");
    assert.deepEqual(await geo(), still);
    assert.deepEqual(await p.evaluate(() => window.__shifts), [], "a shift without input");
    await p.close();
  });
  await ctx.close();
}
{
  const ctx = await context(P, { viewport: { width: 390, height: 844 } });
  await check("B27 at 390 the pickup list stays in the page flow under the field", async () => {
    const p = await open(ctx, P, "/");
    await p.click("#bk-from");
    await p.waitForTimeout(200);
    assert.deepEqual(await p.evaluate(() => { const e = document.getElementById("bk-from-pop"); return [e.hidden, e.matches(":popover-open"), getComputedStyle(e).position, document.querySelector(".hero__book").className]; }), [false, false, "absolute", "hero__book"]);
    await p.close();
  });
  await ctx.close();
}

for (const [width, kind] of [[390, "one"], [1440, "one"], [390, "hour"], [1440, "hour"]]) {
  const ctx = await context(P, { viewport: { width, height: width === 390 ? 844 : 900 } });
  await check(`B28 at ${width}, ${kind === "one" ? "a one way trip with meet and greet and a gratuity" : "an hourly trip with a 25% gratuity"}: the trip card, the receipt rows in place before paint, CLS 0 with the receipt delayed, and the return trip`, async () => {
    const p = await open(ctx, P, "/book");
    if (kind === "hour") {
      await hourlyTrip(p);
      await priced(p);
    } else {
      await trip(p);
      await view(p);
      await priced(p);
      assert.equal(await p.isChecked("#bk-meet-no"), true);
      await p.check("#bk-meet");
      await priced(p);
    }
    await p.click(await go(p));
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
    await priced(p);
    await details(p);
    await p.route("**/api/book?session_id=*", async (route) => {
      await new Promise((r) => setTimeout(r, 900));
      await route.continue().catch(() => {});
    });
    await Promise.all([p.waitForURL(/\/booking-confirmed/), payTip(p, kind === "one" ? "15" : "25")]);
    const first = await p.evaluate(() => ({ rows: [...document.querySelectorAll("#cf-lines tr")].map((tr) => tr.cells[0].textContent), trip: [...document.querySelectorAll("#cf-trip dt")].map((d) => d.textContent), test: !document.getElementById("cf-test").hidden, notes: document.getElementById("cf-notes").textContent, ret: !document.getElementById("cf-return").hidden }));
    const rows = kind === "one" ? ["Fare", "Service fee", "Tolls", "Meet and greet", "Tip (15%)"] : ["Fare, 3 hours", "Service fee", L_TIP25];
    assert.deepEqual(first, { rows, trip: ["When", "Car"], test: true, notes: kind === "one" ? NOTES.included + POLICY.later.airport : POLICY.later.hourly, ret: kind === "one" });
    assert.deepEqual(await p.evaluate(() => [document.getElementById("cf").classList.contains("is-wait"), document.getElementById("cf-refrow").hidden, document.getElementById("cf-noref").hidden, document.querySelector("#cf-ref .bk-sk") !== null, document.getElementById("cf-copy").getAttribute("aria-disabled"), document.getElementById("cf-ics").getAttribute("aria-disabled")]), [true, false, true, true, "true", "true"], "the checking state: skeletons in the chip, Copy and Add to calendar wait");
    const pill = () => p.evaluate(() => { const r = document.getElementById("cf-refrow").getBoundingClientRect(), c = document.getElementById("cf-copy").getBoundingClientRect(); return [Math.round(r.width * 10) / 10, Math.round(c.left * 10) / 10]; });
    const skel = await pill();
    await p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
    assert.deepEqual(await pill(), skel, "the 8 digits take the skeleton's width, so the pill and Copy do not move (owner request 5)");
    await p.waitForTimeout(300);
    const [value, shifts] = await cls(p);
    assert.equal(value, 0, shifts.join(" | "));
    assert.equal(await p.evaluate(() => document.getElementById("cf-receipt").lastElementChild.id), "cf-summary");
    if (kind === "one") {
      assert.deepEqual(await p.$$eval("#cf-trip dd", (d) => d.map((x) => x.textContent)), [`${new Date(`${DATE}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}, 12:40 PM, New York time`, "Business SUVChevrolet Suburban or similar"]);
      assert.deepEqual(await p.$$eval("#cf-route li", (l) => l.map((x) => x.textContent)), ["12:40 PMJFK Terminal 4", "350 5th Ave, New York, NY 10118"]);
      assert.equal(await p.textContent("#cf-day span"), "Your driver waits inside the terminal with a name sign.");
      await Promise.all([p.waitForURL(/\/book#trip$/), p.click("#cf-return")]);
      assert.deepEqual(await p.evaluate(() => [document.getElementById("book-form").dataset.step, document.getElementById("bk-from").value, document.getElementById("bk-to").value, document.getElementById("bk-to-id").value, document.getElementById("bk-time").value, document.getElementById("bk-date").value, document.activeElement.dataset.day]), ["search", "350 5th Ave, New York, NY 10118", "JFK Terminal 4", "jfk-t4", "", DATE, DATE]);
      assert.deepEqual(await p.evaluate(() => [document.getElementById("retnote").classList.contains("is-on"), !document.getElementById("bk-cal").hidden, JSON.parse(sessionStorage.getItem("nlr-book")).ret]), [true, true, undefined], "the return trip note, the calendar on the outbound date, and ret cleared");
    }
    await p.close();
  });
  await ctx.close();
}

{
  const ctx = await context(P, { viewport: { width: 1440, height: 900 } });
  await check("B31 the return trip gets its own nonce and reference, and the confirmation does not show it before it is paid", async () => {
    const pay = async (p, restored) => {
      if (!restored) await view(p);
      await priced(p);
      await next(p);
      await priced(p);
      await details(p);
      const nonce = await p.inputValue("#bk-nonce");
      await Promise.all([p.waitForURL(/\/booking-confirmed/), payTip(p)]);
      await p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
      return [nonce, await p.textContent("#cf-ref")];
    };
    const p = await open(ctx, P, "/book");
    await trip(p);
    const [n1, r1] = await pay(p);
    await Promise.all([p.waitForURL(/\/book#trip$/), p.click("#cf-return")]);
    await setTime(p, "18:00");
    await view(p);
    await p.goto(`${P.base}/booking-confirmed`, { waitUntil: "load" });
    await p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
    assert.deepEqual(await p.evaluate(() => [document.getElementById("cf-ref").textContent, document.getElementById("cf-trip").hidden, document.getElementById("cf-return").hidden]), [r1, false, false]);
    const card = await p.textContent("#cf-trip");
    assert.ok(card.includes("12:40 PM") && !card.includes("6:00 PM"), `the card shows the paid trip, not the return draft: ${card}`);
    await p.goto(`${P.base}/book#options`, { waitUntil: "load" });
    const [n2, r2] = await pay(p, true);
    assert.ok(n1 && n2 && n1 !== n2, `${n1} ${n2}`);
    assert.notEqual(r1, r2);
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await check("B32 a paid round trip: the confirmation lists the return ride after the outbound one and hides the summary line that repeats the trip", async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await addReturn(p);
    await pickDate(p, "#bk-rdate-btn", RDATE);
    await setTime(p, "18:00", "#bk-rtime");
    await view(p);
    await priced(p);
    await next(p);
    await priced(p);
    await details(p);
    await Promise.all([p.waitForURL(/\/booking-confirmed/), payTip(p)]);
    await p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
    const long = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
    assert.deepEqual(await p.$$eval("#cf-trip dt", (d) => d.map((x) => x.textContent)), ["When", "Return", "Car"]);
    assert.deepEqual((await p.$$eval("#cf-trip dd", (d) => d.map((x) => x.textContent))).slice(0, 2), [`${long(DATE)}, 12:40 PM, New York time`, `${long(RDATE)}, 6:00 PM, New York timeFrom 350 5th Ave, New York, NY 10118`]);
    assert.equal(await p.isVisible("#cf-summary"), false);
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await ctx.close();
}

for (const [width, height] of [[1440, 900], [1280, 720]]) {
  const ctx = await context(P, { viewport: { width, height } });
  await check(`B33 at ${width} by ${height}, every calendar opens whole under its field, below the header and inside the window, and on / the hero keeps its place`, async () => {
    const whole = (p) => p.evaluate(() => { const k = document.getElementById("bk-cal"), c = k.getBoundingClientRect(); return [c.top >= document.querySelector(".site-header").getBoundingClientRect().bottom, c.bottom <= innerHeight, Math.round(c.top - k.parentElement.getBoundingClientRect().bottom)]; });
    const hero = (p) => p.evaluate(() => [".hero h1", ".hero__tags--svc", "#bk-search"].map((s) => Math.round(document.querySelector(s).getBoundingClientRect().top + scrollY)));
    const p = await open(ctx, P, "/");
    await showBar(p);
    const still = await hero(p);
    await tap(p, "#bk-date-btn");
    await p.waitForSelector("#bk-cal:not([hidden])");
    await p.waitForTimeout(300);
    assert.deepEqual(await whole(p), [true, true, 4]);
    await p.keyboard.press("ArrowDown");
    assert.deepEqual(await whole(p), [true, true, 4]);
    assert.deepEqual(await hero(p), still);
    await p.close();
    for (const path of ["/services", "/book"]) {
      const q = await open(ctx, P, path);
      await q.click("#bk-date-btn");
      await q.waitForSelector("#bk-cal:not([hidden])");
      await q.waitForTimeout(300);
      assert.deepEqual(await whole(q), [true, true, 4], `${path} date`);
      await q.keyboard.press("Escape");
      await addReturn(q);
      await q.click("#bk-rdate-btn");
      await q.waitForSelector("#bk-cal:not([hidden])");
      await q.waitForTimeout(300);
      assert.deepEqual(await whole(q), [true, true, 4], `${path} return date`);
      assert.deepEqual(q.errors, []);
      await q.close();
    }
  });
  await ctx.close();
}

{
  const ctx = await context(P, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await check("B34 at 390 on a touch screen, focusing the pickup in the lower half scrolls the trip type switch to just under the header", async () => {
    for (const path of ["/", "/book"]) {
      const p = await open(ctx, P, path);
      await p.setViewportSize({ width: 390, height: path === "/book" ? 640 : 800 });
      await p.evaluate(() => document.getElementById("bk-from-f").getBoundingClientRect().top > visualViewport.height / 2 || scrollTo(0, document.getElementById("bk-from").getBoundingClientRect().top + scrollY - visualViewport.height * 0.7));
      await p.waitForTimeout(100);
      await p.tap("#bk-from");
      await p.waitForTimeout(400);
      const [mode, header] = await p.evaluate(() => [document.getElementById("bk-mode").getBoundingClientRect().top, document.querySelector(".site-header").getBoundingClientRect().bottom]);
      assert.ok(mode >= header && mode <= header + 24, `${path} ${mode} ${header}`);
      await p.close();
    }
  });
  await ctx.close();
}

for (const [width, height] of [[1440, 900], [390, 844]]) {
  const ctx = await context(P, { viewport: { width, height } });
  await check(`B35 at ${width} by ${height}, steps 2 and 3 open on /book with the trip line and Back to vehicles below the header`, async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    const gap = () => p.evaluate(() => document.getElementById(document.getElementById("book-form").dataset.step === "details" ? "bk-back" : "bk-sum").getBoundingClientRect().top - document.querySelector(".site-header").getBoundingClientRect().bottom);
    await view(p);
    assert.ok((await gap()) >= 0, `options ${await gap()}`);
    await p.evaluate(() => scrollTo(0, document.getElementById("bk-cards").getBoundingClientRect().bottom + scrollY));
    await next(p);
    await p.waitForTimeout(300);
    assert.ok((await gap()) >= 0, `details ${await gap()}`);
    await p.close();
  });
  await ctx.close();
}

for (const [width, height] of [[1280, 800], [1366, 768], [1440, 900]]) {
  const ctx = await context(P, { viewport: { width, height } });
  await check(`B29 at ${width} by ${height}, /book#options restored for the reference trip: the passengers and luggage card and the first four class rows with their prices are inside the first screen under it, the cars and the five Sprinters follow in the same column with their prices, nothing scrolls sideways and Continue is in view in the summary card`, async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    await p.reload({ waitUntil: "load" });
    await priced(p);
    await p.evaluate(() => scrollTo(0, 0));
    const r = await p.evaluate((keys) => keys.map((c) => { const b = document.getElementById(`bk-p-${c}`).getBoundingClientRect(); return [Math.round(b.top), Math.round(b.bottom), b.width > 0 ? (document.querySelector(`#bk-p-${c} .bk-fig`) || {}).textContent : ""]; }), CARD_KEYS.slice(0, 7));
    assert.ok(r.every(([t], i) => !i || t > r[i - 1][0]), `seven rows in one column: ${JSON.stringify(r)}`);
    assert.ok(await p.evaluate((t) => { const b = document.querySelector('label[for="bk-c-sprinter-white-limo"]').getBoundingClientRect(); return !document.getElementById("bk-sx") && b.top > t && b.height > 0; }, r[6][0]), "the other four Sprinters follow the Executive Luxury Sprinter with no 4 more Sprinters row");
    assert.ok(r.slice(0, 4).every(([, b]) => b <= height), `the first four class prices inside the first screen: ${JSON.stringify(r)}`);
    assert.ok(await p.evaluate(() => { const c = document.getElementById("bk-party").getBoundingClientRect(), x = document.getElementById("bk-xr-pets-b").getBoundingClientRect(); return c.top > 0 && x.bottom <= c.bottom && c.bottom <= document.getElementById("bk-cards").getBoundingClientRect().top; }), "the Bags, Child seats and Dogs rows sit above the first car");
    assert.deepEqual(r.map((x) => x[2]), JFK_CARDS.slice(0, 7));
    const fit = await p.evaluate((h) => { const c = document.getElementById("bk-cards"), go = ["bk-next", "bk-bar-go"].map((i) => document.getElementById(i).getBoundingClientRect()).find((n) => n.height && n.top > 0 && n.bottom <= h); return [document.documentElement.scrollWidth - document.documentElement.clientWidth, c.scrollWidth - c.clientWidth, go ? Math.round(go.top) : -1, go ? Math.round(go.bottom) : -1]; }, height);
    assert.ok(fit[0] <= 0 && fit[1] === 0, `nothing scrolls sideways (the stable scrollbar gutter leaves scrollWidth under clientWidth): ${JSON.stringify(fit)}`);
    assert.ok(fit[2] > 0 && fit[3] <= height, `Book and pay online at ${fit.slice(2)}`);
    await p.close();
  });
  await ctx.close();
}

{
  const ctx = await context(P, { viewport: { width: 1440, height: 900 } });
  await check("B30 at 1440 on /locations/manhattan the calendar opened from the banner bar is whole in view and paints above the content around it", async () => {
    const p = await open(ctx, P, "/locations/manhattan");
    await p.click("#bk-date-btn");
    await p.waitForSelector("#bk-cal:not([hidden])");
    const hit = await p.evaluate(() => {
      const rows = document.querySelectorAll("#bk-cal tbody tr");
      const b = rows[rows.length - 1].getBoundingClientRect();
      const c = document.getElementById("bk-cal").getBoundingClientRect(), h = document.querySelector(".site-header").getBoundingClientRect().bottom;
      const e = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      return [c.top >= h && c.bottom <= innerHeight, !!(e && (e.closest(".bk-cal__day") || e.closest("#bk-cal")))];
    });
    assert.deepEqual(hit, [true, true], "the whole calendar is in view and paints above what is under it");
    await p.close();
  });
  await ctx.close();
}

const noRide = (page) =>
  page.route("**/api/book", async (r) => {
    if (JSON.parse(r.request().postData() || "{}").action !== "options") return r.continue().catch(() => {});
    const res = await r.fetch();
    const { ride, ...rest } = await res.json();
    await r.fulfill({ status: res.status(), contentType: "application/json", body: JSON.stringify(rest) }).catch(() => {});
  });
const mapAsks = (page) => {
  const asks = { route: [], options: [] };
  page.on("request", (r) => {
    if (r.url().endsWith("/api/route")) asks.route.push(JSON.parse(r.postData()));
    if (r.url().endsWith("/api/book") && r.method() === "POST") {
      const body = JSON.parse(r.postData() || "{}");
      if (body.action === "options") asks.options.push("map" in body ? { ...body, map: JSON.parse(body.map) } : body);
    }
  });
  return asks;
};
async function routeTrip(p, { from = ["edition", "The New York EDITION"], to = ["jfk t4", "John F. Kennedy (JFK), Terminal 4"], ret = false } = {}) {
  await place(p, "from", ...from);
  if (from[0] === "edition") await p.waitForFunction(() => /^v1\./.test(document.getElementById("bk-from-ticket").value));
  if (to) await place(p, "to", ...to);
  if (to && to[0] === "edition") await p.waitForFunction(() => /^v1\./.test(document.getElementById("bk-to-ticket").value));
  await pickDate(p, "#bk-date-btn", DATE);
  await setTime(p, "12:40");
  if (ret) {
    await addReturn(p);
    await pickDate(p, "#bk-rdate-btn", RDATE);
    await setTime(p, "18:00", "#bk-rtime");
  }
}
const mapBoxes = (p) =>
  p.evaluate(() => {
    const r = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), width: Math.round(b.width), height: Math.round(b.height) }; };
    const go = (id) => { const a = r(document.getElementById(id)), h = document.querySelector(".site-header").getBoundingClientRect().bottom; return a.height && a.top >= h && a.bottom <= innerHeight ? a : r(document.getElementById("bk-bar-go")); };
    const m = document.getElementById("bk-map"), cs = (e) => getComputedStyle(e), img = m.querySelector("img"), route = document.getElementById("bk-route"), side = document.getElementById("bk-side");
    const whole = (i) => { const nw = i.naturalWidth, nh = i.naturalHeight, cw = i.clientWidth, ch = i.clientHeight, f = cs(i).objectFit, s = f === "cover" ? Math.max(cw / nw, ch / nh) : f === "contain" ? Math.min(cw / nw, ch / nh) : f === "none" ? 1 : NaN; return f === "fill" ? Math.abs(cw / ch - nw / nh) < 0.02 : nw * s <= cw + 0.5 && nh * s <= ch + 0.5 && i.offsetLeft >= 0 && i.offsetTop >= 0 && cw <= m.clientWidth && ch <= m.clientHeight; };
    return {
      map: r(m), cards: r(document.getElementById("bk-cards")), incl: r(document.getElementById("bk-incl")), side: r(side), pay: r(document.querySelector("#bk-side .bk-pay")),
      next: go("bk-next"), submit: go("bk-submit"), header: r(document.querySelector(".site-header")), note: r(document.getElementById("resume")),
      look: [cs(m).borderRadius, cs(m).boxShadow, cs(m).borderTopWidth], edge: [cs(m).borderTopStyle, cs(m).borderBottomStyle, cs(m).borderTopColor === cs(document.querySelector(".bk-lines tfoot th") || m).borderTopColor], display: cs(m).display, vis: cs(m).visibility, offText: m.classList.contains("is-off") ? m.innerText : "",
      inner: [m.clientWidth, m.clientHeight], first: side.firstElementChild === m,
      seen: ((t, g, sd) => t.height > 0 && t.top >= sd.top && t.bottom <= Math.min(sd.bottom, cs(document.getElementById("bk-bar")).display === "none" ? Infinity : g.top))(document.getElementById("price-total").getBoundingClientRect(), document.getElementById("bk-bar").getBoundingClientRect(), side.getBoundingClientRect()),
      img: img && { w: +img.getAttribute("width"), h: +img.getAttribute("height"), rw: Math.round(img.getBoundingClientRect().width), rh: Math.round(img.getBoundingClientRect().height), fit: cs(img).objectFit, whole: whole(img), srcset: img.srcset, ok: img.complete && img.naturalWidth > 0, alt: img.alt, policy: img.referrerPolicy },
      route: route.hidden ? null : [...route.children].map((li) => li.textContent), routeNote: document.getElementById("bk-route-n").hidden ? null : document.getElementById("bk-route-n").textContent, routeSeen: document.getElementById("bk-route-n").hidden ? null : document.getElementById("bk-route-n").innerText.replace(/\s+/g, " ").trim(),
      inCard: !!route.closest("#bk-side"), drive: cs(document.getElementById("bk-drive")).display === "none" ? null : document.getElementById("bk-drive").innerText,
    };
  });
const sideBoxes = (p) =>
  p.evaluate(() => {
    const r = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), width: Math.round(b.width), height: Math.round(b.height) }; };
    const go = (id) => { const a = r(document.getElementById(id)), h = document.querySelector(".site-header").getBoundingClientRect().bottom; return a.height && a.top >= h && a.bottom <= innerHeight ? a : r(document.getElementById("bk-bar-go")); };
    const m = document.getElementById("bk-map"), c = document.querySelector("#bk-side .bk-pay"), cs = (e) => getComputedStyle(e);
    const img = m.querySelector("img");
    return {
      side: r(document.getElementById("bk-side")), map: r(m), drive: r(document.getElementById("bk-drive")), card: r(c),
      next: go("bk-next"), submit: go("bk-submit"), header: r(document.querySelector(".site-header")),
      look: [cs(m).borderRadius, cs(m).boxShadow, cs(m).borderTopWidth, cs(c).borderRadius, cs(c).boxShadow, cs(c).borderTopWidth],
      order: [...document.getElementById("bk-side").children].map((e) => e.id || e.className),
      img: img && { w: +img.getAttribute("width"), h: +img.getAttribute("height"), srcset: img.srcset, cw: m.clientWidth, ch: m.clientHeight, ok: img.complete && img.naturalWidth > 0, alt: img.alt, policy: img.referrerPolicy },
      note: r(document.getElementById("resume")), drive_text: document.getElementById("bk-drive").innerText, box_text: m.innerText,
      display: cs(m).display, vh: innerHeight,
    };
  });

for (const [width, height] of [[1024, 768], [1280, 800], [1366, 768], [1440, 900]]) {
  const ctx = await context(G, { viewport: { width, height } });
  const short = height <= 819;
  await check(`B35 at ${width} by ${height} ${short ? "a window under 820 px tall shows no route map and asks for none, and the route note carries the Google Maps credit" : "the route map is the first card of the right column, as wide as the summary card and above the price, with a 1 px line edge and no shadow, a sized request of at most 640 px and an image shown whole that still fits after a resize"}, the total in view above Book and pay online, the route list carries the drive time and the note the miles and minutes, a return trip routes and lists both legs in one request, Book and pay online stays in view on steps 2 and 3 under the rows or at the foot of the summary card, after a cancelled payment and with meet and greet`, async () => {
    const p = await open(ctx, G, "/book");
    const asks = mapAsks(p);
    await routeTrip(p);
    await view(p);
    await priced(p);
    if (!short) await p.waitForSelector("#bk-map img");
    await p.waitForFunction(() => /^About /.test(document.querySelector("#bk-route .bk-route__z")?.textContent || ""));
    await p.waitForTimeout(300);
    await p.evaluate(() => scrollTo(0, 0));
    await p.waitForTimeout(100);
    const b = await mapBoxes(p);
    assert.ok(b.next.bottom <= height && b.next.top >= b.header.bottom, `Book and pay online at scroll 0 ${JSON.stringify(b.next)}`);
    if (short) {
      assert.deepEqual([b.display, b.img, asks.route.length, asks.options.some((o) => "map" in o)], ["none", null, 0, false], "a short window shows no map and its options request asks for none");
      assert.ok(b.seen, `the total and Book and pay online show in the right column ${JSON.stringify([b.side, b.seen])}`);
    } else {
      assert.deepEqual([b.first, b.map.left, b.map.width, b.map.top], [true, b.side.left, b.side.width, b.side.top], "the map is the first card of the right column, as wide as the summary card");
      assert.ok(b.map.bottom <= b.pay.top && b.pay.width === b.map.width, `the map sits above the price card ${JSON.stringify([b.map, b.pay])}`);
      assert.deepEqual([b.display, ...b.look, ...b.edge], ["block", "16px", "none", "1px", "solid", "solid", true]);
      assert.ok(b.map.height >= 80 && b.map.height <= 330 && b.seen, `the map, the total and Book and pay online all show in the right column ${JSON.stringify([b.map, b.side, b.seen])}`);
      assert.equal(asks.route.length, 0, "the options answer carries the route of a one-way airport ride");
      const body = asks.options.find((o) => o.map).map;
      assert.ok(body.width <= 640 && body.width === Math.min(640, b.inner[0]) && Math.abs(body.height - Math.round(b.inner[1] * body.width / b.inner[0])) <= 1, JSON.stringify([body, b.inner]));
      assert.deepEqual([b.img.w, b.img.h, b.img.rw, b.img.rh, b.img.fit, b.img.whole, b.img.ok], [body.width, body.height, ...b.inner, "contain", true, true]);
      assert.deepEqual([b.img.alt, b.img.policy], ["Route map from The New York EDITION, Madison Avenue, New York, NY to JFK Terminal 4", "strict-origin-when-cross-origin"]);
      assert.ok(/ 2x$/.test(b.img.srcset), b.img.srcset);
    }
    assert.deepEqual([b.route, b.routeNote, b.routeSeen, b.inCard, b.drive], [["12:40 PMThe New York EDITION, Madison Avenue, New York, NY", "About 1:25 PMJFK Terminal 4"], DRIVE_N, short ? DRIVE_N : DRIVE_SEEN, true, null]);
    await p.setViewportSize({ width, height: height - 200 });
    await p.waitForTimeout(200);
    const z = await mapBoxes(p);
    if (!short) assert.deepEqual([z.img.fit, z.img.whole], ["contain", true], `after a resize the map image is still shown whole ${JSON.stringify([z.map, z.img])}`);
    await p.setViewportSize({ width, height });
    await p.waitForTimeout(200);
    const end = await p.evaluate(() => Math.max(0, Math.round(document.getElementById("bk-incl").getBoundingClientRect().bottom + scrollY - innerHeight)));
    for (const y of [100, Math.round(end / 2), end]) {
      await p.evaluate((y) => scrollTo(0, y), y);
      await p.waitForTimeout(120);
      const at = await mapBoxes(p);
      const [shown, part, bg] = await p.evaluate(() => { const h = document.querySelector(".site-header").getBoundingClientRect().bottom, x = document.getElementById("bk-next"), n = x.getBoundingClientRect(), g = document.getElementById("bk-bar-go").getBoundingClientRect(); return [[n.height > 0 && n.top >= h && n.bottom <= innerHeight, g.height > 0 && g.top >= h && g.bottom <= innerHeight], n.bottom > h && n.top < innerHeight, getComputedStyle(x).backgroundColor]; });
      assert.ok(shown[0] !== shown[1], `exactly one whole Book and pay online on screen at scroll ${y}, the one under the rows or the card foot ${JSON.stringify([shown, at.side, at.next, at.header])}`);
      if (part && shown[1]) assert.ok(!["rgb(201, 162, 39)", "rgb(184, 146, 31)", "rgb(168, 133, 28)"].includes(bg), `a partly shown Book and pay online under the rows is not gold while the card foot shows one (${bg})`);
    }
    await next(p);
    await p.evaluate(() => scrollTo(0, 0));
    await p.waitForTimeout(150);
    const s3 = await mapBoxes(p);
    assert.equal(s3.display, "none", "no map in step 3");
    assert.ok(s3.submit.bottom <= height && s3.submit.top >= s3.header.bottom, `Book and pay online in step 3 ${JSON.stringify(s3.submit)}`);
    await p.goto(`${G.base}/book#resume`, { waitUntil: "load" });
    await priced(p);
    await p.waitForTimeout(300);
    await p.evaluate(() => scrollTo(0, 0));
    const r3 = await mapBoxes(p);
    assert.ok(r3.note.height > 0 && r3.note.left + r3.note.width <= r3.side.left, `the payment note stays left of the right column ${JSON.stringify([r3.note, r3.side])}`);
    assert.ok(r3.submit.bottom <= height, `resume step 3 ${JSON.stringify(r3.submit)}`);
    await p.click("#bk-back");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
    await priced(p);
    if (!short) await p.waitForSelector("#bk-map img");
    await p.evaluate(() => scrollTo(0, 0));
    await p.waitForTimeout(150);
    const r2 = await mapBoxes(p);
    assert.deepEqual([r2.display, r2.next.bottom <= height], [short ? "none" : "block", true], `resume, Back to vehicles ${JSON.stringify([r2.map, r2.next])}`);
    await p.close();
    const q = await open(ctx, G, "/book");
    const qa = mapAsks(q);
    await routeTrip(q, { from: ["jfk t4", "John F. Kennedy (JFK), Terminal 4"], to: ["edition", "The New York EDITION"], ret: true });
    await view(q);
    await priced(q);
    if (!short) await q.waitForSelector("#bk-map img");
    await q.waitForFunction(() => /Return/.test(document.getElementById("bk-route-n").textContent));
    const m0 = await mapBoxes(q);
    assert.equal(m0.routeNote, "16.8 miles, about 43 min by car. Return: 16.8 miles, about 43 min by car. Google Maps", "a return trip lists both rides");
    assert.deepEqual([qa.route.length, qa.options[0].from_id, qa.options[0].return_date, qa.options[0].map], [0, "jfk-t4", RDATE, short ? undefined : { width: Math.min(640, m0.inner[0]), height: Math.round(m0.inner[1] * Math.min(640, m0.inner[0]) / m0.inner[0]) }], "one options request carries both legs and the map size");
    await q.click('label[for="bk-c-premium"]');
    await priced(q);
    await q.evaluate(() => scrollTo(0, 0));
    await q.waitForTimeout(150);
    const m = await mapBoxes(q);
    assert.ok(m.next.bottom <= height, `another class ${JSON.stringify(m.next)}`);
    if (short) assert.deepEqual([m.display, m.img], ["none", null], "a short window still shows no map after the class changes");
    else assert.deepEqual([m.map.width, m.map.height, m.img.rw, m.img.rh, m.img.whole], [m0.map.width, m0.map.height, ...m0.inner, true], "the map keeps its size and the image fits it whole when the class changes");
    await q.check("#bk-meet");
    await q.waitForFunction(() => [...document.querySelectorAll("#price-lines th, #price-lines td")].some((x) => x.textContent === "Meet and greet"));
    await priced(q);
    await next(q);
    await priced(q);
    await q.evaluate(() => scrollTo(0, 0));
    await q.waitForTimeout(150);
    const m3 = await mapBoxes(q);
    assert.ok(m3.submit.bottom <= height, `meet and greet, Book and pay online ${JSON.stringify(m3.submit)}`);
    await q.close();
  });
  await ctx.close();
}

for (const [width, height] of [[1023, 768], [390, 844]]) {
  const ctx = await context(G, { viewport: { width, height } });
  await check(`B35 at ${width} the route map sits right above the summary card, as wide as it, 16/9 and at most 360 px tall with a 1 px line edge, a map of that size is requested and shown whole, the route list carries the drive time, the note the miles and minutes, and the drive line stays hidden`, async () => {
    const p = await open(ctx, G, "/book");
    const asks = mapAsks(p);
    await routeTrip(p);
    await view(p);
    await priced(p);
    await p.waitForSelector("#bk-map img");
    await p.waitForFunction(() => /^About /.test(document.querySelector("#bk-route .bk-route__z")?.textContent || ""));
    const b = await mapBoxes(p);
    assert.deepEqual([b.display, b.first, b.map.left, b.map.width, b.map.bottom + 16, ...b.look, ...b.edge], ["block", true, b.pay.left, b.pay.width, b.pay.top, "16px", "none", "1px", "solid", "solid", true], JSON.stringify([b.map, b.pay]));
    assert.ok(Math.abs(b.map.height - Math.min(360, b.map.width * 9 / 16)) <= 1, JSON.stringify(b.map));
    assert.deepEqual([asks.route.length + asks.options.filter((o) => o.map).length, asks.options.find((o) => o.map).map, b.img.fit, b.img.whole, b.img.ok, b.drive, b.routeNote, b.routeSeen], [1, { width: Math.min(640, b.inner[0]), height: Math.round(b.inner[1] * Math.min(640, b.inner[0]) / b.inner[0]) }, "contain", true, true, null, DRIVE_N, DRIVE_SEEN]);
    assert.equal(b.route[1], "About 1:25 PMJFK Terminal 4");
    await p.close();
  });
  await ctx.close();
}

{
  const ctx = await context(G, { viewport: { width: 1440, height: 900 } });
  await check("B36 at 1440 a late route answer without a map takes the map card out at once, so the summary card moves up into its place and no blank box stays while the cards stay put, the route list keeps its rows and fills or empties its time slot, its note gives the miles and minutes only when a route came, a server without static maps shows the drive line instead of the list, hourly trips draw neither", async () => {
    const DRIVE = DRIVE_N;
    for (const [name, body, box, time] of [
      ["off", { kind: "off" }, "", ""],
      ["failed image", { kind: "ok", minutes: 43, miles: 16.8, map: { src: `${G.base}/assets/no-such-map.png`, src2x: `${G.base}/assets/no-such-map.png`, width: 440, height: 271 } }, "", "About 1:25 PM"],
      ["no map", { kind: "ok", minutes: 43, miles: 16.8, attribution: "Google Maps" }, "", "About 1:25 PM"],
    ]) {
      const p = await open(ctx, G, "/book");
      await noRide(p);
      await p.route("**/api/route", async (r) => {
        await new Promise((z) => setTimeout(z, 900));
        await r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) }).catch(() => {});
      });
      await routeTrip(p);
      await view(p);
      const a = await mapBoxes(p);
      await p.waitForSelector("#bk-map[hidden]", { state: "attached" });
      await p.waitForTimeout(300);
      const b = await mapBoxes(p);
      assert.ok(a.map.height > 0 && a.first, `${name}: the map card held its place at the top of the summary card while the route was asked`);
      assert.deepEqual([b.display, b.img, b.map.height, b.offText, b.drive], ["none", null, 0, box, null], name);
      assert.deepEqual([b.pay.top, b.side.top, b.cards.top], [a.map.top, a.side.top, a.cards.top], `${name}: the summary card takes the map's place, the side card and the cards do not move`);
      assert.deepEqual([b.route.length, (await p.textContent("#bk-route .bk-route__z")).trim(), b.routeNote, b.routeSeen], [2, time, time ? DRIVE : "", time ? DRIVE : ""], `${name}: the route list, with Google Maps in the note while no map image shows`);
      await p.close();
    }
    const n = await open(ctx, G, "/book");
    const bodies = [];
    n.on("request", (r) => r.url().endsWith("/api/route") && bodies.push(JSON.parse(r.postData())));
    await noRide(n);
    await n.route("**/api/places", async (r) => {
      const res = await r.fetch();
      const j = await res.json();
      await r.fulfill({ status: res.status(), contentType: "application/json", body: JSON.stringify(j.ticket ? { ...j, map: false } : j) });
    });
    await n.route("**/api/route", async (r) => {
      await new Promise((z) => setTimeout(z, 900));
      await r.continue().catch(() => {});
    });
    await routeTrip(n);
    await view(n);
    assert.equal(await n.getAttribute("#bk-map", "hidden"), "");
    await n.waitForFunction(() => document.getElementById("bk-drive").textContent.length > 0);
    await n.waitForTimeout(300);
    const c = await mapBoxes(n);
    const [value, shifts] = await cls(n);
    assert.ok(value < 0.001, `no static maps: ${value} ${shifts.join(" | ")}`);
    assert.deepEqual([c.display, c.map.height, c.route, c.drive, bodies.map((x) => x.map)], ["none", 0, null, DRIVE, [undefined]]);
    await n.close();
    const h = await open(ctx, G, "/book");
    await h.click('label[for="bk-hour"]');
    await routeTrip(h, { to: null });
    await view(h);
    await priced(h);
    await h.evaluate(() => scrollTo(0, 0));
    await h.waitForTimeout(300);
    const b = await mapBoxes(h);
    assert.deepEqual([b.display, b.route, b.drive], ["none", null, null]);
    assert.ok(b.next.bottom <= 900);
    await h.close();
  });
  await ctx.close();
}

const typedTrip = async (p, { from = "350 5th Ave, New York, NY 10118", to = "277 Bedford Ave, Brooklyn, NY 11211", id = "", ret = false } = {}) => {
  if (id) await place(p, "from", ...id);
  else await place(p, "from", from);
  await place(p, "to", to);
  await pickDate(p, "#bk-date-btn", DATE);
  await setTime(p, "14:00");
  if (ret) {
    await addReturn(p);
    await pickDate(p, "#bk-rdate-btn", RDATE);
    await setTime(p, "18:00", "#bk-rtime");
  }
};
const drift = (p) =>
  p.route("**/api/route", async (r) => {
    const res = await r.fetch();
    const j = await res.json();
    await r.fulfill({ status: res.status(), contentType: "application/json", body: JSON.stringify(j.kind === "ok" ? { ...j, minutes: 41, miles: 9.9 } : j) });
  });
const routed = (p) => p.waitForFunction(() => document.querySelector("#bk-map img") && /miles/.test(document.getElementById("bk-route-n").textContent));
const watch = (p) => {
  const w = { route: [], options: [], ride: undefined };
  p.on("request", (r) => {
    if (r.url().endsWith("/api/route")) w.route.push(JSON.parse(r.postData()));
    if (r.url().endsWith("/api/book") && JSON.parse(r.postData()).action === "options") w.options.push(JSON.parse(r.postData()));
  });
  p.on("response", (r) => r.url().endsWith("/api/book") && JSON.parse(r.request().postData()).action === "options" && r.json().then((j) => w.ride === undefined && (w.ride = j.ride || null), () => 0));
  return w;
};
const shown = (p) => p.evaluate(() => document.getElementById("price-total").firstChild.textContent);

for (const [width, height] of [[1440, 900], [390, 844]]) {
  const ctx = await context(G, { viewport: { width, height } });
  await check(`B139 at ${width} typed addresses get their route on the map: a trip priced by distance draws and labels the ride that set its price from the options answer with no second route call, a return lists both rides, an airport trip to a typed address and its return get their route from the options answer, and an address the server cannot place gets no route`, async () => {
    const p = await open(ctx, G, "/book");
    const w = watch(p);
    await drift(p);
    await typedTrip(p);
    await view(p);
    await priced(p);
    await routed(p);
    await plain(p);
    const a = await mapBoxes(p);
    assert.deepEqual([w.route.length, w.options.length, JSON.parse(w.options[0].map), w.ride.minutes, w.ride.miles], [0, 1, { width: Math.min(640, a.inner[0]), height: Math.round(a.inner[1] * Math.min(640, a.inner[0]) / a.inner[0]) }, 27, 4.6], "one route call: the options answer that priced the trip carries its map");
    assert.deepEqual([a.routeNote, a.routeSeen, a.route[1], await shown(p), a.img.ok, a.img.alt], ["4.6 miles, about 27 min by car. Google Maps", "4.6 miles, about 27 min by car.", "About 2:30 PM277 Bedford Ave, Brooklyn, NY 11211", cash(allIn("suv", 46).total), true, "Route map from 350 5th Ave, New York, NY 10118 to 277 Bedford Ave, Brooklyn, NY 11211"]);
    let [value, shifts] = await cls(p);
    assert.ok(value < 0.001, `${value} ${shifts.join(" | ")}`);
    await p.close();
    const q = await open(ctx, G, "/book");
    const v = watch(q);
    await drift(q);
    await typedTrip(q, { ret: true });
    await view(q);
    await priced(q);
    await routed(q);
    await plain(q);
    const b = await mapBoxes(q);
    assert.deepEqual([v.route.length, v.ride.minutes, v.ride.back, b.routeNote, await shown(q)], [0, 27, { minutes: 31, miles: 4.8 }, "4.6 miles, about 27 min by car. Return: 4.8 miles, about 31 min by car. Google Maps", "$306.20"]);
    [value, shifts] = await cls(q);
    assert.ok(value < 0.001, `return: ${value} ${shifts.join(" | ")}`);
    await q.close();
    for (const ret of [false, true]) {
      const t = await open(ctx, G, "/book");
      const u = watch(t);
      await typedTrip(t, { id: ["jfk t4", "John F. Kennedy (JFK), Terminal 4"], to: "350 5th Ave, New York, NY 10118", ret });
      await view(t);
      await priced(t);
      await routed(t);
      await plain(t);
      const c = await mapBoxes(t);
      assert.deepEqual([u.route.length, u.ride.minutes, u.ride.miles, ret ? u.ride.back : undefined], [0, 43, 16.8, ret ? { minutes: 43, miles: 16.8 } : undefined], "an airport ride gets its route from the options answer, with the return when there is one");
      assert.deepEqual([c.routeNote, c.route[1], await shown(t)], [ret ? "16.8 miles, about 43 min by car. Return: 16.8 miles, about 43 min by car. Google Maps" : DRIVE_N, "About 2:45 PM350 5th Ave, New York, NY 10118", ret ? "$370.00" : "$185.00"]);
      await t.close();
    }
    const n = await open(ctx, G, "/book");
    const x = watch(n);
    await place(n, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await type(n, "to", "350 5th Ave");
    await n.waitForFunction(() => /ZIP code needed/.test(document.querySelector('#bk-to-list [data-kind="typed"]')?.textContent || ""));
    await n.keyboard.press("Escape");
    await pickDate(n, "#bk-date-btn", DATE);
    await setTime(n, "14:00");
    await view(n);
    await n.waitForTimeout(600);
    const d = await mapBoxes(n);
    assert.deepEqual([x.route.length, x.options.every((o) => o.map === undefined), d.display, d.route], [0, true, "none", null], "a typed end the server cannot place gets no route and no empty map");
    await n.close();
  });
  await ctx.close();
}

{
  const ctx = await context(G, { viewport: { width: 390, height: 844 } });
  await check("B142 at 390 a route answer that comes back off while the map card is below the screen removes the card and leaves the note empty, and nothing on screen moves", async () => {
    const p = await open(ctx, G, "/book");
    await noRide(p);
    await p.route("**/api/route", async (r) => {
      await new Promise((z) => setTimeout(z, 900));
      await r.fulfill({ status: 200, contentType: "application/json", body: '{"kind":"off"}' }).catch(() => {});
    });
    await routeTrip(p);
    await view(p);
    await p.evaluate(() => scrollTo(0, 0));
    const a = await mapBoxes(p);
    assert.ok(a.map.height > 80 && a.map.top >= 844, JSON.stringify(a.map));
    await p.waitForFunction(() => document.getElementById("bk-map").hidden);
    await p.waitForTimeout(300);
    const b = await mapBoxes(p);
    const [value, shifts] = await cls(p);
    assert.ok(value < 0.001, `${value} ${shifts.join(" | ")}`);
    assert.deepEqual([b.display, b.map.height, b.routeNote, (await p.textContent("#bk-route .bk-route__z")).trim(), b.route.length], ["none", 0, "", "", 2]);
    await p.close();
  });
  await ctx.close();
}

{
  const ctx = await context(G, { viewport: { width: 390, height: 844 } });
  await check("B217 tolls on a trip priced by distance: Newark Liberty (EWR) to Montauk shows the all-in note with no Tolls line, then 19 Coventry Ln, Riverside, CT keeps the all-in classes at their total with no Tolls line, held at True North's Greenwich station to Newark price since Riverside is in the town of Greenwich, while Electric Class shows the Google estimate as Tolls $22.50, the note says tolls are included, and the confirmation shows the same lines and note from the first frame", async () => {
    const p = await open(ctx, G, "/book");
    await typedTrip(p, { id: ["ewr", "Newark Liberty (EWR)"], to: "1 Ocean Rd, Montauk, NY 11954" });
    await view(p);
    await priced(p);
    let box = await panel(p);
    assert.deepEqual([box.lines.map(([label]) => label), box.notes], [["Fare", "Service fee"], ALL_IN_AIRPORT], "Newark opens on Curbside pickup and no gratuity");
    await p.click("#bk-edit");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "search");
    await place(p, "to", "19 Coventry Ln, Riverside, CT 06878");
    await view(p);
    await priced(p);
    await p.waitForFunction((t) => document.getElementById("price-total").textContent.includes(t), "$297.00");
    box = await panel(p);
    assert.equal(Math.round(14500 + (300 * 380 + 475 * 125) / 10), 31838, "52.5 miles at True North minus $10 is $318.38, New Jersey to Connecticut with no crossing amount, above the $307 True North prints from Greenwich station to Newark");
    assert.deepEqual(box, { lines: [["Fare", "$265.18"], ["Service fee", "$31.82"]], total: "$297.00", notes: ALL_IN_AIRPORT });
    assert.equal(await p.$$eval("#price-lines tr.bk-hint", (r) => r.length), 0);
    assert.deepEqual(await cards(p), ["$297.00", "$343.00", "$578.94", "$449.00", "$257.00", "$443.44", "$902.57", "$902.57", "$1,025.36", "$738.82", "$1,107.59", "$1,148.07"], "Electric Class and the Sprinters keep their distance and time prices with the tolls on top, and the VIP First Class SUV pays its own all-in price for 52.5 miles");
    assert.equal(vipCard(525, ["NJ", "CT"]), 57894);
    await plain(p);
    await p.click('label[for="bk-c-electric"]');
    await p.waitForFunction(() => /443\.44/.test(document.getElementById("price-total").textContent));
    assert.deepEqual((await panel(p)).lines.find(([label]) => label === "Tolls"), ["Tolls", "$22.50"], "Electric Class shows the Google estimate as its Tolls line");
    await p.click('label[for="bk-c-sedan"]');
    await p.waitForFunction((t) => document.getElementById("price-total").textContent.includes(t), "$257.00");
    box = await panel(p);
    assert.deepEqual(box, { lines: [["Fare", "$229.46"], ["Service fee", "$27.54"]], total: "$257.00", notes: ALL_IN_AIRPORT });
    await next(p);
    await priced(p);
    await details(p);
    assert.deepEqual((await panel(p)).lines.map(([label]) => label), ["Fare", "Service fee"]);
    await p.route("**/api/book?session_id=*", async (route) => { await new Promise((r) => setTimeout(r, 900)); await route.continue().catch(() => {}); });
    await Promise.all([p.waitForURL(/\/booking-confirmed/), payTip(p)]);
    assert.deepEqual(await p.evaluate(() => [[...document.querySelectorAll("#cf-lines tr")].map((tr) => tr.cells[0].textContent), document.getElementById("cf-notes").textContent]), [["Fare", "Service fee"], ALL_IN_AIRPORT]);
    await p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
    assert.deepEqual(await p.evaluate(() => [[...document.querySelectorAll("#cf-lines tr")].map((tr) => [tr.cells[0].textContent, tr.cells[1].textContent]), document.getElementById("cf-total").textContent, document.getElementById("cf-notes").textContent]), [[["Fare", "$229.46"], ["Service fee", "$27.54"]], "$257.00", ALL_IN_AIRPORT]);
    assert.match(await p.textContent("#cf-summary"), /Executive Sedan, 52\.5 miles and 64 min\.$/);
    assert.deepEqual([p.errors, p.failed], [[], []]);
    await p.close();
  });
  await check("B218 tolls by direction on a round trip: Newark Liberty (EWR) to 19 Coventry Ln and back keeps the tolls inside the Business SUV price with the all-in note, and Electric Class shows one Tolls line of $28.21, $22.50 out and $5.71 back", async () => {
    const p = await open(ctx, G, "/book");
    await typedTrip(p, { id: ["ewr", "Newark Liberty (EWR)"], to: "19 Coventry Ln, Riverside, CT 06878", ret: true });
    await view(p);
    await priced(p);
    const box = await panel(p);
    assert.deepEqual([box.lines.map(([label]) => label), box.notes], [["Fare", L_FEES], ALL_IN_AIRPORT]);
    await p.click('label[for="bk-c-electric"]');
    await p.waitForFunction(() => /\$28\.21/.test(document.getElementById("price-lines").textContent) && !document.getElementById("price-total").getAttribute("aria-busy"));
    assert.deepEqual([(await panel(p)).lines.find(([label]) => label === "Tolls"), (await panel(p)).notes], [["Tolls", "$28.21"], POLICY.later.waiting]);
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await check("B226 the owner's booking, JFK Terminal 4 to 500 Communipaw Ave, Jersey City, NJ 07304 at 5:00 PM, is capped at the Business SUV route total of $211.43 with the tolls inside and no Tolls line, while Electric Class shows Tolls $27.20, Google's $10.41 plus the return crossing at the peak $16.79 for the 6:26 PM drop-off, and the confirmation matches, with the Inside pickup and a 25% gratuity chosen in the tip dialog", async () => {
    const p = await open(ctx, G, "/book");
    await trip(p, { to: ["500 communipaw", "500 Communipaw Avenue"], time: "17:00" });
    await view(p);
    await priced(p);
    await p.click('label[for="bk-c-electric"]');
    await p.waitForFunction(() => /\$27\.20/.test(document.getElementById("price-lines").textContent));
    assert.deepEqual((await panel(p)).lines.find(([label]) => label === "Tolls"), ["Tolls", "$27.20"], "Electric Class shows Google's $10.41 plus the $16.79 return crossing");
    await p.click('label[for="bk-c-suv"]');
    const CAP = 21143;
    const LINES = [["Fare", "$188.78"], ["Service fee", "$22.65"]];
    await p.waitForFunction((t) => document.getElementById("price-total").textContent.includes(t), cash(CAP));
    assert.equal(8500 + 256 * 40 + 74 * 65, 23550, "25.6 miles bills at most 74 of the 86 minutes");
    const tip = percentCents(18878, "25");
    assert.deepEqual(await panel(p), { lines: LINES, total: cash(CAP), notes: ALL_IN_AIRPORT }, "the first view, Curbside pickup and no gratuity");
    await picked(p);
    assert.deepEqual(await panel(p), { lines: [...LINES, ["Meet and greet", cash(MEET_AND_GREET)]], total: cash(CAP + MEET_AND_GREET), notes: ALL_IN_AIRPORT });
    assert.equal(tip, 4720, "the gratuity is 25% of the Fare line the $211.43 holds, so it does not move with the tolls");
    assert.equal(await p.$$eval("#price-lines tr.bk-hint", (r) => r.length), 0);
    await next(p);
    await priced(p);
    await details(p);
    assert.deepEqual((await tipShown(p, "25")).slice(2), ["25%", `Total ${cash(CAP + MEET_AND_GREET + tip)}`, { lines: [...LINES, ["Meet and greet", cash(MEET_AND_GREET)], [L_TIP25, cash(tip)]], total: cash(CAP + MEET_AND_GREET + tip), notes: ALL_IN_AIRPORT }], "the dialog's 25% shows no figure, its total holds the same tip, and while it is chosen the price box adds its line and the total with it");
    await Promise.all([p.waitForURL(/\/booking-confirmed/), payTip(p, "25")]);
    await p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
    assert.deepEqual(await p.evaluate(() => [[...document.querySelectorAll("#cf-lines tr")].map((tr) => [tr.cells[0].textContent, tr.cells[1].textContent]), document.getElementById("cf-total").textContent]), [[...LINES, ["Meet and greet", cash(MEET_AND_GREET)], [L_TIP25, cash(tip)]], cash(CAP + MEET_AND_GREET + tip)]);
    assert.deepEqual([p.errors, p.failed], [[], []]);
    await p.close();
  });
  await check("B219 while a trip priced by distance loads, the price box note never says tolls come after the ride and keeps its height when the answer arrives with the tolls inside: 350 5th Ave to Staten Island with a Google toll price, shown as a Tolls line in Electric Class", async () => {
    const p = await open(ctx, G, "/book");
    await typedTrip(p, { to: "10 Richmond Terrace, Staten Island, NY 10301" });
    await p.route("**/api/book", async (route) => { await new Promise((r) => setTimeout(r, 900)); await route.continue().catch(() => {}); });
    const note = () => p.evaluate(() => { const n = document.getElementById("price-notes"); return { text: ((n) => { const c = n.cloneNode(true); c.querySelectorAll(".sr-only").forEach((x) => x.remove()); return c.textContent; })(n), items: n.children.length, height: n.getBoundingClientRect().height }; });
    await p.click("#bk-view");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options" && !document.getElementById("price").hidden);
    const loading = await note();
    assert.deepEqual([loading.text, loading.items, /tolls[^.]*charged/i.test(loading.text)], [NOTES.flatTolled + POLICY.later.waiting, 2, false], "the Business SUV loads with the all-in notes");
    await priced(p);
    const done = await note();
    assert.deepEqual([done.text, done.items, done.height, (await panel(p)).lines.map(([label]) => label)], [NOTES.flatTolled + POLICY.later.waiting, 2, loading.height, ["Fare", L_FEES]]);
    await p.unroute("**/api/book");
    await p.click('label[for="bk-c-electric"]');
    await p.waitForFunction(() => /\$14\.24/.test(document.getElementById("price-lines").textContent));
    assert.deepEqual((await panel(p)).lines.find(([label]) => label === "Tolls"), ["Tolls", "$14.24"], "Electric Class shows the Google toll price");
    assert.deepEqual([p.errors, p.failed], [[], []]);
    await p.close();
  });
  await ctx.close();
}

{
  const ctx = await context(G, { viewport: { width: 1440, height: 900 } });
  await check("B140 a paid trip priced by distance: the confirmation keeps the line with the miles and minutes that set the fare, and its trip card arrives at the time of that ride", async () => {
    const p = await open(ctx, G, "/book");
    await typedTrip(p);
    await view(p);
    await priced(p);
    await routed(p);
    await plain(p);
    await next(p);
    await priced(p);
    await details(p);
    await Promise.all([p.waitForURL(/\/booking-confirmed/), payTip(p)]);
    await p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
    const long = new Date(`${DATE}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
    assert.deepEqual([await p.isVisible("#cf-summary"), await p.textContent("#cf-summary"), await p.textContent("#cf-total")], [true, `${long}, 2:00 PM. Business SUV, 4.6 miles and 27 min.`, cash(allIn("suv", 46).total)]);
    assert.deepEqual(await p.$$eval("#cf-route li", (l) => l.map((x) => x.textContent)), ["2:00 PM350 5th Ave, New York, NY 10118", "About 2:30 PM277 Bedford Ave, Brooklyn, NY 11211"]);
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await ctx.close();
}

{
  const ctx = await context(P, { viewport: { width: 1440, height: 900 }, forcedColors: "active" });
  await check("B141 forced colors: every place suggestion row has a CanvasText border and the active one a Highlight border", async () => {
    const p = await open(ctx, P, "/book");
    await type(p, "from", "jfk");
    await p.waitForSelector("#bk-from-list [role=option]");
    await p.keyboard.press("ArrowDown");
    const b = await p.$$eval("#bk-from-list [role=option]", (o) => o.map((x) => { const s = getComputedStyle(x); return [s.borderTopStyle, s.borderBottomStyle, parseFloat(s.borderTopWidth) >= 1, x.getAttribute("aria-selected") === "true"]; }));
    assert.ok(b.length >= 6 && b.every(([t, u, w]) => t === "solid" && u === "solid" && w), JSON.stringify(b));
    const [rest, active] = await p.evaluate(() => [...document.querySelectorAll("#bk-from-list [role=option]")].slice(0, 2).reverse().map((x) => getComputedStyle(x).borderTopColor));
    assert.notEqual(rest, active);
    await p.close();
  });
  await ctx.close();
}

const inclGrid = (p) =>
  p.evaluate(() => {
    const lis = [...document.querySelectorAll("#bk-incl > li")].filter((li) => li.getBoundingClientRect().height);
    const lines = (li) => {
      const tops = [], walk = document.createTreeWalker(li, NodeFilter.SHOW_TEXT);
      for (let n; (n = walk.nextNode()); ) for (const m of n.data.matchAll(/\S+/g)) {
        const r = document.createRange();
        r.setStart(n, m.index);
        r.setEnd(n, m.index + m[0].length);
        const q = r.getClientRects()[0];
        if (q && q.width && !tops.some((t) => Math.abs(t - q.top) <= 3)) tops.push(q.top);
      }
      return tops.length;
    };
    return [lis.length, new Set(lis.map((li) => Math.round(li.getBoundingClientRect().top))).size, new Set(lis.map((li) => Math.round(li.getBoundingClientRect().left))).size, Math.max(...lis.map(lines)), Math.round(document.getElementById("bk-incl").getBoundingClientRect().height)];
  });

for (const [width, height] of [[1440, 800], [390, 844]]) {
  const ctx = await context(P, { viewport: { width, height } });
  const wide = width >= 600;
  await check(`B37 at ${width} on /book step 1 every icon of the quiet included row sits just left of its caption and centred on it, the five items, with no child seat item now that seats are charged, take ${wide ? "two centred lines" : "one line each"} with none past one line in at most ${wide ? 56 : 140} px, none shows over the ${wide ? "header or the sticky pills bar" : "sticky header"}, and in the homepage strip every icon sits centred above its caption`, async () => {
    const lone = (p, sel) =>
      p.evaluate((sel) =>
        [...document.querySelectorAll(sel)].filter((li) => li.getBoundingClientRect().height).map((li) => {
          const i = li.querySelector("svg.icon").getBoundingClientRect(), t = li.querySelector(":scope > span"), r = t.getBoundingClientRect();
          return [t.textContent.trim().length > 0, i.bottom <= r.top && r.top - i.bottom <= 16, Math.abs(i.left + i.width / 2 - (r.left + r.width / 2)) <= 1];
        }), sel);
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    const book = await p.evaluate(() => [...document.querySelectorAll(".incl > li")].filter((li) => li.getBoundingClientRect().height).map((li) => { const i = li.querySelector("svg.icon").getBoundingClientRect(), t = li.querySelector(":scope > span"), r = t.getBoundingClientRect(); return [t.textContent.trim().length > 0, i.right <= r.left && r.left - i.right <= 12, Math.abs(i.top + i.height / 2 - (r.top + r.height / 2)) <= 2]; }));
    assert.equal(book.length, 5);
    assert.deepEqual(book, Array(5).fill([true, true, true]));
    assert.deepEqual(await p.$$eval(".incl > li", (l) => l.filter((x) => /seat/i.test(x.textContent)).length), 0);
    const [, rows, cols, most, tall] = await inclGrid(p);
    assert.deepEqual([rows, cols], wide ? [2, 5] : [5, 1], wide ? "the five items of an airport pickup wrap once on a centred row" : "on a phone the five items stand one to a line");
    assert.ok(most <= 1, `an item runs to ${most} lines`);
    assert.ok(tall <= (wide ? 56 : 140), `the list is ${tall}px tall`);
    if (await p.isVisible("#bk-sx")) await p.click("#bk-sx");
    await p.evaluate(() => (document.body.style.paddingBottom = `${innerHeight}px`));
    await p.evaluate(() => scrollTo(0, document.getElementById("bk-incl").getBoundingClientRect().top + scrollY - 44));
    if (wide) await p.waitForFunction(() => document.getElementById("bk-pills").classList.contains("is-on"));
    const [under, shows] = await p.evaluate(() => {
      const bar = Math.max(...[document.querySelector(".site-header"), document.getElementById("bk-pills")].filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== "hidden").map((e) => e.getBoundingClientRect().bottom));
      const hid = [...document.querySelectorAll("#bk-incl > li")].filter((li) => li.getBoundingClientRect().height).flatMap((li) => [li.querySelector("svg"), li.querySelector(":scope > span")].map((e) => {
        const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + Math.min(r.height / 2, 8);
        return y < bar ? [e.textContent.trim() || e.tagName, li.contains(document.elementFromPoint(x, y))] : null;
      })).filter(Boolean);
      return [hid.length, hid.filter(([, seen]) => seen).map(([name]) => name)];
    });
    assert.ok(under > 0, "no tile sat under the header in this check");
    assert.deepEqual(shows, [], `an icon or a caption shows over the ${wide ? "header or the sticky pills bar" : "header"}`);
    await p.close();
    const h = await open(ctx, P, "/");
    const home = await lone(h, ".amen__list > li");
    assert.equal(home.length, 8, `the homepage's On board strip: ${home.length} items`);
    assert.ok(home.every((x) => x.every(Boolean)), JSON.stringify(home));
    await h.close();
  });
  await check(`B37 at ${width} a pickup away from the airport hides the two airport items and the other three stand ${wide ? "in one row" : "one to a line"} in at most ${wide ? 24 : 84} px, and with JavaScript off all five show in at most ${wide ? 80 : 160} px, none past ${wide ? "one line" : "two lines"}`, async () => {
    const p = await open(ctx, P, "/book");
    await trip(p, { from: ["350 5th Ave, New York, NY 10118"], to: ["jfk t4", "John F. Kennedy (JFK), Terminal 4"] });
    await view(p);
    await priced(p);
    const city = await inclGrid(p);
    assert.deepEqual(city.slice(0, 3), wide ? [3, 1, 3] : [3, 3, 1]);
    assert.ok(city[3] <= 1, `an item runs to ${city[3]} lines`);
    assert.ok(city[4] <= (wide ? 24 : 84), `the list is ${city[4]}px tall`);
    await p.close();
    const off = await context(P, { viewport: { width, height }, javaScriptEnabled: false });
    const q = await open(off, P, "/book");
    const all = await inclGrid(q);
    assert.deepEqual(all.slice(0, 3), wide ? [5, 2, 5] : [5, 5, 1]);
    assert.ok(all[3] <= (wide ? 1 : 2), `an item runs to ${all[3]} lines`);
    assert.ok(all[4] <= (wide ? 80 : 160), `the list is ${all[4]}px tall`);
    await off.close();
  });
  await ctx.close();
}

{
  const ctx = await context(P);
  await check("B38 all errors at once: an empty search marks pickup, drop-off, date and pickup time together with focus on the pickup and one count sentence, a valid pickup clears only its own message, and step 3 lists two failures as links", async () => {
    const p = await open(ctx, P, "/book");
    await oneWay(p);
    await blank(p);
    await p.click("#bk-view");
    assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll("#bk-search .bk-e.is-on")].map((e) => e.id)), ["e-from", "e-to", "e-date", "e-time"]);
    assert.deepEqual([await p.evaluate(() => document.activeElement.id), await p.textContent("#bk-status")], ["bk-from", "4 things to fix: pickup, drop-off, date and pickup time."]);
    assert.deepEqual(await p.evaluate(() => ["bk-from", "bk-to", "bk-date-btn", "bk-time-btn"].map((id) => document.getElementById(id).getAttribute("aria-invalid"))), ["true", "true", "true", "true"]);
    await p.keyboard.type("jfk t4");
    assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll("#bk-search .bk-e.is-on")].map((e) => e.id)), ["e-to", "e-date", "e-time"], "the first keystroke that makes the pickup valid clears only its message");
    await p.locator('#bk-from-list [role=option][aria-label="Terminal 4, John F. Kennedy (JFK)"]').click();
    assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll("#bk-search .bk-e.is-on")].map((e) => e.id)), ["e-to", "e-date", "e-time"]);
    assert.equal(await p.getAttribute("#bk-from", "aria-invalid"), null);
    await p.keyboard.press("Escape");
    await place(p, "to", "350 5th Ave, New York, NY 10118");
    await pickDate(p, "#bk-date-btn", DATE);
    await setTime(p, "12:40");
    await view(p);
    await priced(p);
    await next(p);
    await p.fill("#bk-name", "Ana Lopez");
    await p.click(await payBtn(p));
    assert.deepEqual(await p.evaluate(() => [document.getElementById("bk-errs").hidden, document.querySelector("#bk-errs p").textContent, [...document.querySelectorAll("#bk-errs a")].map((a) => [a.getAttribute("href"), a.textContent])]), [false, "2 things to fix", [["#bk-email", "Add your email address, for example name@example.com."], ["#bk-phone", "Add your mobile number, and check its country code."]]]);
    assert.equal(await p.evaluate(() => document.activeElement.id), "bk-email");
    await p.click('#bk-errs a[href="#bk-phone"]');
    assert.equal(await p.evaluate(() => document.activeElement.id), "bk-phone");
    await p.fill("#bk-email", "ana@example.com");
    assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll("#bk-det .bk-e.is-on")].map((e) => e.id)), ["e-phone"], "a valid email clears only its own message");
    await p.close();
  });
  await check("B39 the calendar opens by itself after the drop-off pick on the first bookable day, today is bookable until its last hour, New York time shows, a time inside the next 90 minutes shows its hint with no link, and a time 90 minutes away or more shows none", async () => {
    const p = await open(ctx, P, "/book");
    await place(p, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await place(p, "to", "lga", "LaGuardia (LGA)");
    assert.deepEqual([await p.isVisible("#bk-cal"), await p.evaluate(() => document.activeElement.id)], [false, "bk-date-btn"], "with the date already filled in the calendar waits after the drop-off pick, focus on the date (owner request 2)");
    const auto = await p.inputValue("#bk-date");
    await p.click("#bk-date-btn");
    assert.equal(await p.isVisible("#bk-cal"), true);
    const today = nyDate(0), first = await p.evaluate(() => document.activeElement.dataset.day), late = firstDay() > today;
    assert.equal(first, auto, `the calendar opens on the date that filled in by itself: ${first}`);
    assert.equal(await p.getAttribute(`#bk-cal [data-day="${today}"]`, "aria-label"), new Date(`${today}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }) + (late ? ", email or WhatsApp only" : ""));
    assert.match(await p.textContent(".bk-cal__tz"), /^New York time/);
    assert.equal(await p.evaluate(() => (document.querySelector("#bk-cal .bk-cal__note") || {}).textContent || null), late ? HOUR_NOTE : null);
    await p.keyboard.press("Escape");
    assert.equal(await p.evaluate(() => document.activeElement.id), "bk-date-btn");
    await pickDate(p, "#bk-date-btn", today);
    const soon = await p.evaluate(() => [...document.getElementById("bk-time").options].find((o) => o.value && !o.disabled)?.value);
    assert.ok(soon, "a slot later today");
    assert.ok(await p.evaluate(() => [...document.getElementById("bk-time").options].filter((o) => o.value).some((o) => o.disabled)), "the slots before now plus 10 minutes are disabled");
    await setTime(p, soon);
    await p.waitForFunction(() => !document.getElementById("bk-time-h").hidden);
    assert.deepEqual([await p.textContent("#bk-time-h"), await p.$("#bk-time-h a"), await p.textContent("#bk-status")], [HOUR_NOTE, null, HOUR_NOTE]);
    const bookable = await p.evaluate(([d, n]) => [...document.getElementById("bk-time").options].find((o) => o.value && !o.disabled && `${d} ${o.value}` >= n)?.value, [today, nyNow()]);
    if (bookable) {
      await setTime(p, bookable);
      await p.waitForFunction(() => document.getElementById("bk-time-h").hidden, null, { timeout: 3000 });
    }
    await p.close();
  });
  await check("B40 suggestions: an empty pickup shows the four airport chips with no active row, Enter picks row 1 and never the typed row, jfk shows Terminal 4 over John F. Kennedy (JFK) and writes the full name", async () => {
    const p = await open(ctx, P, "/book");
    await p.click("#bk-from");
    assert.deepEqual([await p.getAttribute("#bk-from", "aria-activedescendant"), await p.$$eval("#bk-from-list [role=option]", (o) => o.map((x) => x.textContent))], [null, ["JFK", "LaGuardia", "Newark", "Teterboro"]]);
    await p.keyboard.type("jfk");
    assert.equal(await p.getAttribute("#bk-from", "aria-activedescendant"), null);
    assert.deepEqual(await p.$$eval("#bk-from-list [role=option][data-kind=local]", (o) => o.slice(0, 3).map((x) => [x.querySelector(".bk-opt__main").textContent, (x.querySelector(".bk-opt__sub") || {}).textContent || "", x.getAttribute("aria-label")])), [["John F. Kennedy (JFK)", "John F. Kennedy International Airport, Queens, NY 11430", null], ["Terminal 1", "John F. Kennedy (JFK)", "Terminal 1, John F. Kennedy (JFK)"], ["Terminal 4", "John F. Kennedy (JFK)", "Terminal 4, John F. Kennedy (JFK)"]]);
    await p.keyboard.press("Enter");
    assert.deepEqual([await p.inputValue("#bk-from"), await p.inputValue("#bk-from-id")], ["John F. Kennedy (JFK)", "jfk"], "Enter with no active row picks row 1");
    await type(p, "from", "jfk t4");
    await p.locator('#bk-from-list [role=option][aria-label="Terminal 4, John F. Kennedy (JFK)"]').click();
    assert.deepEqual([await p.inputValue("#bk-from"), await p.inputValue("#bk-from-id")], ["JFK Terminal 4", "jfk-t4"]);
    await type(p, "to", "zzzz qqqq");
    await p.keyboard.press("Enter");
    assert.equal(await p.inputValue("#bk-to-id"), "", "the typed row is never picked by Enter");
    await p.close();
  });
  await ctx.close();
}

{
  const ctx = await context(G, { viewport: { width: 1440, height: 900 } });
  await check("B41 flight lookup with FLIGHT_MOCK: Checking EK 201..., the card, a bare airport pickup gets the answer's terminal with the wash, another chosen terminal gets Pick up at Terminal 4, the answer is stored as nlr-book.fa, and off, later, error and busy answers keep the idle line", async () => {
    const p = await open(ctx, G, "/book");
    await place(p, "from", "jfk", "John F. Kennedy (JFK)");
    await place(p, "to", "350 5th Ave, New York, NY 10118");
    await pickDate(p, "#bk-date-btn", DATE);
    await p.keyboard.press("Escape").catch(() => {});
    await p.route("**/api/flight", async (route) => (route.request().postData() || "").includes('"number"') ? (await new Promise((r) => setTimeout(r, 500)), route.continue().catch(() => {})) : route.continue());
    await p.fill("#bk-flight", "EK201");
    await p.waitForFunction(() => document.getElementById("bk-flight-status").textContent === "Checking EK 201…");
    await p.waitForFunction(() => document.querySelector("#bk-flight-status .bk-flc"));
    await p.unroute("**/api/flight");
    assert.deepEqual([await p.inputValue("#bk-from"), await p.inputValue("#bk-from-id")], ["JFK Terminal 4", "jfk-t4"], "a bare airport pickup takes the answer's terminal");
    assert.match(await p.textContent("#bk-flight-status"), /Pickup set to Terminal 4 from your flight\./);
    assert.ok(await p.evaluate(() => document.getElementById("bk-from-f").classList.contains("is-tint")));
    const fa = await p.evaluate(() => JSON.parse(sessionStorage.getItem("nlr-book")).fa);
    assert.deepEqual(fa, { k: `EK201|${DATE}|JFK`, l: `${DATE} 14:55`, n: "EK 201", o: "Dubai", t: "14:55", term: "4", w: 60, s: "Expected" });
    await type(p, "from", "jfk t1");
    await p.locator('#bk-from-list [role=option][aria-label="Terminal 1, John F. Kennedy (JFK)"]').click();
    await p.fill("#bk-flight", "");
    await p.fill("#bk-flight", "EK201");
    await p.waitForFunction(() => [...document.querySelectorAll("#bk-flight-status button")].some((b) => b.textContent === "Pick up at Terminal 4"));
    assert.equal(await p.inputValue("#bk-from-id"), "jfk-t1", "a chosen terminal is never changed without a press");
    await p.locator("#bk-flight-status button", { hasText: "Pick up at Terminal 4" }).click();
    assert.deepEqual([await p.inputValue("#bk-from-id"), await p.textContent("#bk-status")], ["jfk-t4", "Pickup set to Terminal 4."]);
    const IDLE = "Set the pickup time to your scheduled landing time. We track your flight.";
    for (const [i, [status, body]] of [[200, { kind: "off" }], [200, { kind: "later" }], [200, { kind: "error" }], [429, { kind: "busy" }]].entries()) {
      await p.route("**/api/flight", (route) => (route.request().postData() || "").includes('"number"') ? route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) }) : route.continue());
      await p.fill("#bk-flight", `ZZ${400 + i}`);
      await p.waitForTimeout(1200);
      assert.equal(await p.textContent("#bk-flight-status"), IDLE, body.kind);
      await p.unroute("**/api/flight");
    }
    await p.close();
  });
  await ctx.close();
}

{
  const ctx = await context(P, { viewport: { width: 1440, height: 900 } });
  await check("B42 swap on /locations/jfk-airport: text, id, ticket and zone move together, the flight field hides and its value comes back on a second swap, focus stays on the button, the status line says it", async () => {
    const p = await open(ctx, P, "/locations/jfk-airport");
    assert.equal(await p.isVisible(".bk-swap"), true, "the swap shows once an end holds text");
    assert.equal(await p.getAttribute(".bk-swap", "aria-label"), "Swap pickup and drop-off");
    await place(p, "to", "350 5th Ave, New York, NY 10118");
    await p.fill("#bk-flight", "EK201");
    const ends = () => p.evaluate(() => ["bk-from", "bk-from-id", "bk-to", "bk-to-id"].map((id) => document.getElementById(id).value));
    await p.click(".bk-swap");
    assert.deepEqual(await ends(), ["350 5th Ave, New York, NY 10118", "", "John F. Kennedy (JFK)", "jfk"]);
    assert.deepEqual([await p.isVisible("#bk-flight"), await p.evaluate(() => document.activeElement.className), await p.textContent("#bk-status")], [false, "bk-swap", "Pickup and drop-off swapped."]);
    await p.click(".bk-swap");
    assert.deepEqual(await ends(), ["John F. Kennedy (JFK)", "jfk", "350 5th Ave, New York, NY 10118", ""]);
    assert.deepEqual([await p.isVisible("#bk-flight"), await p.inputValue("#bk-flight")], [true, "EK201"], "the flight number comes back");
    await p.close();
  });
  await check("B43 Enter moves on: in step 1 Enter in the pickup with the drop-off empty moves to the drop-off with no message, and in step 3 Enter in the name with the email empty moves to the email with no error", async () => {
    const p = await open(ctx, P, "/book");
    await place(p, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await p.focus("#bk-from");
    await p.keyboard.press("Enter");
    assert.deepEqual([await p.evaluate(() => document.activeElement.id), await p.evaluate(() => document.querySelectorAll(".bk-e.is-on").length), await p.getAttribute("#book-form", "data-step")], ["bk-to", 0, "search"]);
    await place(p, "to", "350 5th Ave, New York, NY 10118");
    await pickDate(p, "#bk-date-btn", DATE);
    await setTime(p, "12:40");
    await view(p);
    await priced(p);
    await next(p);
    await p.fill("#bk-name", "Ana Lopez");
    await p.keyboard.press("Enter");
    assert.deepEqual([await p.evaluate(() => document.activeElement.id), await p.evaluate(() => document.querySelectorAll(".bk-det .bk-e.is-on").length), await p.getAttribute("#book-form", "data-step")], ["bk-email", 0, "details"]);
    await p.close();
  });
  await check("B44 who fits: 4 passengers mark First Class, Executive Sedan and Electric Class Seats 3, with First Class chosen 4 passengers switch to Business SUV with the status line, 6 or 7 passengers switch to Luxury Sprinter", async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    await p.click('label[for="bk-c-first"]');
    await priced(p);
    await pax(p, 4);
    assert.deepEqual([await p.evaluate(() => document.querySelector("[name=class]:checked").value), (await p.textContent("#bk-wait")).startsWith("Changed to Business SUV for 4 passengers.")], ["suv", true]);
    assert.deepEqual(await cards(p), [JFK_CARDS[0], JFK_CARDS[1], JFK_CARDS[2], "Seats 3", "Seats 3", "Seats 3", ...JFK_CARDS.slice(6)]);
    assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll(".bk-card.is-small img")].map((i) => getComputedStyle(i.closest("picture")).opacity)), ["0.6", "0.6", "0.6"], "only the photo of a car that is too small is dimmed");
    await priced(p);
    await pax(p, 6);
    assert.equal(await p.evaluate(() => document.querySelector("[name=class]:checked").value), "suv", "6 passengers stay in the Business SUV");
    await pax(p, 7);
    assert.deepEqual([await p.evaluate(() => document.querySelector("[name=class]:checked").value), (await p.textContent("#bk-wait")).startsWith("Changed to Executive Luxury Sprinter for 7 passengers.")], ["sprinter", true]);
    assert.deepEqual(await p.evaluate(() => [document.querySelector("[name=class]:checked").value, document.querySelector("[name=class]:checked").dataset.v]), ["sprinter", "sprinter-executive"], "7 passengers ride in the Executive Luxury Sprinter");
    await priced(p);
    assert.equal(await p.$eval("#price-total", (x) => (x.firstChild || {}).textContent || ""), cash(START_OF(rateKey("sprinter", "sprinter-executive"))));
    await p.close();
  });
  await ctx.close();
}

async function stepTwo(p, { from = ["jfk t4", "John F. Kennedy (JFK), Terminal 4"], to = ["350 5th Ave, New York, NY 10118"], date = DATE, time = "12:40", hour = false, stop = null } = {}) {
  if (hour) await p.click('label[for="bk-hour"]');
  await place(p, "from", ...from);
  if (!hour) await place(p, "to", ...to);
  if (stop) {
    await p.click("#bk-addstop");
    await place(p, "stop1", stop);
  }
  if (await p.evaluate(() => !document.getElementById("bk-cal").hidden)) await p.keyboard.press("Escape");
  await p.evaluate(([d, t]) => {
    const e = document.getElementById("bk-date");
    e.value = d;
    e.dispatchEvent(new Event("input", { bubbles: true }));
    document.getElementById("bk-time").value = t;
    document.getElementById("bk-time").dispatchEvent(new Event("change", { bubbles: true }));
  }, [date, time]);
  await p.click("#bk-view");
  await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options" && !document.getElementById("bk-wait").textContent.startsWith("Finding"));
  await p.waitForTimeout(400);
}
const ASK_LINES = { "street-address": "Add the street address to see the price", "pickup-address": "Add the pickup street address to see the price", "return-address": "Add the drop-off street address to see the price" };
const reqBar = (p) => p.evaluate(() => {
  const b = document.getElementById("bk-bar"), v = (id) => getComputedStyle(document.getElementById(id)).display !== "none";
  return { shown: getComputedStyle(b).display !== "none", isq: b.classList.contains("is-q"), line: document.getElementById("bk-bar-q").textContent, mail: v("bk-bar-mail"), go: v("bk-bar-go"), next: v("bk-next"), gold: document.getElementById("q-mail").className, href: decodeURIComponent(document.getElementById("bk-bar-mail").getAttribute("href")), wa: decodeURIComponent(document.getElementById("q-wa").getAttribute("href")), fix: document.getElementById("q-fix").hidden ? "" : document.getElementById("q-fix").textContent, qline: document.getElementById("bk-qline").hidden ? "" : document.getElementById("bk-qline").textContent };
});
{
  const ctx = await context(P, { viewport: { width: 390, height: 844 } });
  const far = new Date(Date.now() + 400 * 864e5).toISOString().slice(0, 10);
  const cases = [
    ["short-notice", inWindow(), "Less than 30 minutes away", "Change the time", async (p) => { await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "search" && (document.activeElement.id === "bk-time-btn" || !document.getElementById("bk-cal").hidden)); return p.evaluate((d) => document.activeElement.id === "bk-time-btn" || document.activeElement.dataset.day === d, firstDay()); }],
    ["far-ahead", { date: far }, "More than a year away", "Change the date", async (p) => { await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "search" && !document.getElementById("bk-cal").hidden); return true; }],
    ["no-airport", { from: ["350 5th Ave, New York, NY 10118"], to: ["277 Bedford Ave, Brooklyn, NY 11211"] }, "We'll send you a price", "Book by the hour instead", async (p) => { await priced(p); return p.evaluate(() => document.getElementById("bk-hour").checked && document.getElementById("bk-hours").value === "3"); }],
    ["stop-leg", { stop: "277 Bedford Ave, Brooklyn, NY 11211" }, "We can't price this trip with stops online", "Remove the stop", async (p) => { await priced(p); return p.evaluate(() => !document.getElementById("bk-stop1").value && !document.getElementById("bk-stop1-f").classList.contains("is-shown")); }],
  ];
  for (const [reason, trip, line, fix, after] of cases) {
    await check(`B45 at 390 the ${reason} request: the bar stays as the request bar with its line and Email to reserve with the trip, no call icon, Email to reserve turns gold above WhatsApp to reserve, the recovery "${fix}" works, and both show their after-send notices`, async () => {
      const p = await open(ctx, P, "/book");
      await stepTwo(p, trip);
      const b = await reqBar(p);
      assert.deepEqual([b.shown, b.isq, b.line, b.mail, b.go, b.next, b.gold, b.fix], [true, true, line, true, false, false, "btn", fix], reason);
      assert.deepEqual([await p.isVisible("#bk-opt-h .bk-stepno"), await p.isVisible("#bk-opt-h .bk-stepq"), await p.getByRole("heading", { name: "Send us the trip Choose your vehicle", exact: true }).count()], [false, true, 1], `${reason}: a request reads Send us the trip in place of the step count`);
      assert.match(b.href, /^mailto:info@nycluxride\.com\?subject=Booking request( [1-9]\d{7})?&body=Hi NYC LUX RIDE, I would like to book this trip\.\n/, reason);
      assert.match(b.wa, /^https:\/\/wa\.me\/16467750556\?text=Hi NYC LUX RIDE, I would like to book this trip\.\n/, reason);
      assert.equal(b.href.split("&body=")[1], b.wa.split("?text=")[1], `${reason}: the email and the WhatsApp message carry the same text`);
      if (/^(short-notice|far-ahead)$/.test(reason)) assert.deepEqual([b.qline, await cards(p), await scopes(p)], ["", JFK_CARDS, reason === "short-notice" ? ["", "", "", "Book 90 minutes ahead", "", "", ...JFK_CARDS.slice(6).map(() => "Book 3 hours ahead")] : Array(12).fill("")], `${reason} holds the payment, the prices stay, and under 30 minutes First Class, which needs 90 minutes, keeps its price with Book 90 minutes ahead and the Sprinters, which need 3 hours, keep theirs with Book 3 hours ahead`);
      else assert.equal(b.qline, `Price on request for this trip. ${fix}`, reason);
      await p.evaluate(() => document.getElementById("bk-bar-mail").addEventListener("click", (e) => e.preventDefault()));
      await p.click("#bk-bar-mail");
      assert.deepEqual([await p.isVisible("#q-sent"), await p.textContent("#q-sent b")], [true, "Your email app should open with the trip."]);
      const [popup] = await Promise.all([p.waitForEvent("popup", { timeout: 3000 }).catch(() => null), p.click("#q-wa")]);
      popup && (await popup.close());
      assert.deepEqual([await p.isVisible("#q-sent"), await p.textContent("#q-sent")], [true, /^(short-notice|far-ahead)$/.test(reason) ? "Your trip is in a WhatsApp message. Press send there, and we'll reply with a payment link." : "Your trip is in a WhatsApp message. Press send there, and we'll reply with the fare and a payment link."]);
      assert.notEqual(await p.evaluate(() => document.activeElement.id), "q-sent", "the notice never takes focus");
      await p.click("#q-fix");
      assert.ok(await after(p), `${reason}: the recovery`);
      await p.close();
    });
  }
  await check("B45 at 390 a Luxury Sprinter by the hour is no request: picking it moves to its 4-hour minimum, prices it and keeps Book and pay online", async () => {
    const p = await open(ctx, P, "/book");
    await stepTwo(p, { hour: true, from: ["350 5th Ave, New York, NY 10118"] });
    await p.click('label[for="bk-c-sprinter-executive"]');
    await priced(p);
    await p.waitForTimeout(300);
    const b = await reqBar(p);
    assert.deepEqual([b.isq, b.line, await p.isVisible("#q-fix"), await p.isVisible("#quote .bk-q.is-on"), await p.inputValue("#bk-hours")], [false, "", false, false, "4"]);
    assert.equal((await panel(p)).total, cash(hourly("sprinter-executive", 4)), "the hourly fare with no gratuity, the default");
    assert.deepEqual([p.errors, p.failed], [[], []]);
    await p.close();
  });
  await check("B45 at 390 the hours-range request (answer from the server mock): Over 12 hours, Change the duration returns to the trip with focus on Duration", async () => {
    const p = await open(ctx, P, "/book");
    await p.route("**/api/book", async (route) => {
      const body = JSON.parse(route.request().postData() || "{}");
      if (body.action !== "options") return route.continue();
      const res = await route.fetch();
      const j = await res.json();
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...j, kind: "quote", reason: "hours-range", price: null, pay: false, classes: (j.classes || []).map((c) => ({ ...c, total_cents: null, reason: "hours-range" })) }) });
    });
    await stepTwo(p, { hour: true, from: ["350 5th Ave, New York, NY 10118"] });
    const b = await reqBar(p);
    assert.deepEqual([b.isq, b.line, b.fix], [true, "Over 12 hours, email or WhatsApp us", "Change the duration"]);
    await p.click("#q-fix");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "search");
    assert.equal(await p.evaluate(() => document.activeElement.id), "bk-hours");
    await p.close();
  });
  await check("B45 at 390 the unplaced request: Add the ZIP code to see the price, Edit trip returns to the box with its hint", async () => {
    const p = await open(ctx, P, "/book");
    await stepTwo(p, { to: ["edition"] });
    const b = await reqBar(p);
    assert.deepEqual([b.isq, b.line, b.mail], [true, "Add the ZIP code to see the price", true]);
    await p.click("#q-edit");
    assert.deepEqual([await p.getAttribute("#book-form", "data-step"), await p.evaluate(() => document.activeElement.id), await p.isVisible("#e-to-zip")], ["search", "bk-to", true]);
    await p.close();
  });
  await ctx.close();
  const qctx = await context(Q, { viewport: { width: 390, height: 844 } });
  await check("B45 at 390 the paused request with payments off: Online payment isn't available for this trip, no recovery button", async () => {
    const p = await open(qctx, Q, "/book");
    await stepTwo(p);
    await p.waitForSelector("#q-paused", { state: "visible" });
    const b = await reqBar(p);
    assert.deepEqual([b.isq, b.line, b.fix, b.mail, b.gold], [true, "Online payment isn't available for this trip", "", true, "btn"]);
    await p.close();
  });
  await qctx.close();
}

{
  const ctx = await context(P, { viewport: { width: 390, height: 844 } });
  await check("B46 failed calls: an aborted options call retries once by itself after 2 s, then shows Price not loaded and the error request with the trip in its WhatsApp link, Try again repeats it, offline shows the offline line and the online event retries", async () => {
    const p = await open(ctx, P, "/book");
    let calls = 0, fail = true;
    await p.route("**/api/book", (route) => (JSON.parse(route.request().postData() || "{}").action ? (calls++, fail ? route.abort() : route.continue()) : route.continue()));
    await stepTwo(p);
    await p.waitForSelector("#q-error", { state: "visible", timeout: 8000 });
    assert.equal(calls, 2, "one automatic retry");
    assert.deepEqual(await cards(p), Array(12).fill("Price not loaded"));
    const b = await reqBar(p);
    assert.deepEqual([b.isq, b.line, b.fix], [true, "Prices didn't load", ""]);
    assert.match(decodeURIComponent(await p.getAttribute("#q-wa", "href")), /\?text=Hi NYC LUX RIDE, I would like to book this trip\.\nTrip: One way\nPickup: JFK Terminal 4/);
    fail = false;
    await p.click("#q-retry");
    await priced(p);
    assert.equal(calls, 3);
    assert.equal(await p.isVisible("#q-error"), false);
    await p.unroute("**/api/book");
    await p.context().setOffline(true);
    await pax(p, 2);
    await p.waitForFunction(() => /You're offline/.test(document.querySelector("#q-error p").textContent), null, { timeout: 8000 });
    assert.equal((await p.textContent("#q-error p")).trim(), "You're offline. Your trip is kept in this tab. We'll try again when you're back online.");
    await p.context().setOffline(false);
    await priced(p);
    assert.equal(await p.isVisible("#q-error"), false);
    await p.close();
  });
  await ctx.close();
}

for (const width of [1440, 390]) {
  const ctx = await context(G, { viewport: { width, height: width === 390 ? 844 : 900 } });
  await check(`B47 at ${width} the summary: the route list drawn at the step switch with a skeleton time and the time in place later with CLS 0, the attribution, the delta chip after Inside pickup on step 1, busy totals during the reprice, Book and pay online and the bar line`, async () => {
    const p = await open(ctx, G, "/book");
    await routeTrip(p, { from: ["jfk t4", "John F. Kennedy (JFK), Terminal 4"], to: ["edition", "The New York EDITION"] });
    await p.route("**/api/book", async (r) => { if (JSON.parse(r.request().postData() || "{}").action === "options") await new Promise((z) => setTimeout(z, 900)); await r.continue().catch(() => {}); });
    await p.click("#bk-view");
    assert.ok(await p.$("#bk-route .bk-route__z .bk-sk"), "the drop-off time waits in a skeleton");
    await priced(p);
    await p.waitForFunction(() => /^About /.test(document.querySelector("#bk-route .bk-route__z")?.textContent || ""));
    await p.unroute("**/api/book");
    await p.waitForTimeout(300);
    const [v, s] = await cls(p);
    assert.equal(v, 0, s.join(" | "));
    assert.deepEqual([await p.textContent("#bk-route-n"), await p.isVisible("#bk-drive")], [DRIVE_N, false]);
    assert.deepEqual([(await p.textContent("#bk-next")).trim(), await p.$eval("#bk-tot-v", (x) => x.firstChild.textContent)], ["Continue", cash(RLEG().total)]);
    if (width === 390) assert.deepEqual([await p.textContent("#bk-bar-total"), await p.getAttribute("#bk-bar-go", "aria-label")], [`${cash(RLEG().total)} total`, null]);
    await p.check("#bk-meet-no");
    await priced(p);
    await p.waitForTimeout(2100);
    await p.route("**/api/book", async (r) => { await new Promise((z) => setTimeout(z, 600)); await r.continue().catch(() => {}); });
    await p.check("#bk-meet");
    assert.deepEqual([await p.getAttribute("#price-total", "aria-busy"), await p.getAttribute("#bk-bar-total", "aria-busy"), await p.getAttribute("#bk-tot-v", "aria-busy")], ["true", "true", "true"]);
    await p.waitForFunction(() => document.querySelector("#price-total .bk-delta") && document.querySelector("#bk-tot-v .bk-delta"));
    assert.deepEqual(await p.evaluate(() => [document.querySelector("#price-total .bk-delta").textContent, document.querySelector("#price-total .bk-delta").getAttribute("aria-hidden"), (document.getElementById("price-total").firstChild || {}).textContent, document.getElementById("price-total").getAttribute("aria-busy"), document.getElementById("bk-meet-p").textContent]), ["+$25.00", "true", cash(RLEG().total + MEET_AND_GREET), null, "+$25.00"]);
    assert.ok((await p.textContent("#bk-wait")).includes(`Your price: ${cash(RLEG().total + MEET_AND_GREET)}`));
    await p.unroute("**/api/book");
    await p.close();
  });
  await ctx.close();
}

{
  const ctx = await context(P, { viewport: { width: 1440, height: 900 } });
  await check("B48 step 2: Your trip on top with Edit trip and Change on Passengers, Car and Pickup, no Tip row since the tip is chosen in its dialog, When without Change, Car returns to the checked row, Trip updated in view and only when the total moved, the email and phone helpers change nothing without a press, the sign card follows the name, no seat or dog counts on step 2, Add a note opens the notes", async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    assert.equal(await p.isChecked("#bk-meet-no"), true);
    await next(p);
    const rows = () => p.$$eval("#bk-check-rows > div", (d) => d.map((x) => [x.querySelector("dt").textContent, x.querySelector("dd").textContent, (x.querySelector("button") || {}).textContent || ""]));
    assert.deepEqual(await rows(), [["When", `${new Date(`${DATE}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}, 12:40 PM, New York time`, ""], ["Passengers", "1", "Change passengers"], ["Car", "Business SUVChevrolet Suburban or similar", "Change car"], ["Pickup", "Curbside pickup", "Change pickup"]], "Your trip shows the default Curbside pickup and no Tip row");
    assert.equal(await p.$("#bk-check-rows button[data-c=\"when\"]"), null, "Edit trip covers the date and time");
    assert.deepEqual(await p.$$eval("#bk-check-route li", (l) => l.map((x) => x.textContent)), ["12:40 PMJFK Terminal 4", "350 5th Ave, New York, NY 10118"]);
    assert.ok(await p.evaluate(() => { const c = document.getElementById("bk-check"), r = c.getBoundingClientRect(); return c.previousElementSibling.id === "bk-det-h" && c.nextElementSibling.id === "bk-errs" && r.top >= document.getElementById("bk-det-h").getBoundingClientRect().bottom && r.bottom <= document.getElementById("bk-name-f").getBoundingClientRect().top; }), "Your trip opens step 2, under its heading and above the details");
    assert.deepEqual([await p.isVisible("#bk-kids"), await p.isVisible("#bk-pets"), await p.isVisible("#bk-xr-kids-b")], [false, false, false], "the seats and dogs stay on step 1");
    assert.deepEqual([await p.isVisible("#bk-sum"), await p.textContent("#bk-check-edit")], [false, "Edit trip"]);
    await p.click("#bk-check-edit");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "search");
    assert.equal(await p.evaluate(() => document.activeElement.id), "bk-from", "Edit trip opens the trip with focus on the pickup");
    await p.keyboard.press("Escape");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
    assert.deepEqual([await p.evaluate(() => document.activeElement.id), await p.$("#bk-upd")], ["bk-check-h", null], "back with an unchanged trip, no Trip updated notice");
    await p.click('#bk-check-rows button[data-c="car"]');
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
    assert.equal(await p.evaluate(() => document.activeElement.id), "bk-c-suv", "Car returns to the checked row");
    await p.click('label[for="bk-c-first"]');
    await priced(p);
    await next(p);
    await p.waitForSelector("#bk-upd");
    assert.equal(await p.textContent("#bk-upd"), `Trip updated. The total is now ${cash(START_OF("first"))}.`);
    assert.ok(await p.evaluate(() => { const h = document.getElementById("bk-check-h").getBoundingClientRect(), n = document.getElementById("bk-upd").getBoundingClientRect(); return document.activeElement.id === "bk-check-h" && h.top >= document.querySelector(".site-header").getBoundingClientRect().bottom && n.bottom <= innerHeight; }), "a second visit shows Check your trip and Trip updated on screen");
    await p.fill("#bk-email", "ana@gmial.com");
    await p.click("#bk-phone");
    await p.waitForSelector("#bk-email-s", { state: "visible" });
    assert.deepEqual([await p.isVisible("#bk-email-s"), await p.textContent("#bk-email-s"), await p.inputValue("#bk-email")], [true, "Did you mean ana@gmail.com? Use gmail.com", "ana@gmial.com"]);
    assert.equal(await p.getAttribute("#bk-email-s button", "aria-label"), null);
    await p.click("#bk-email-s button");
    assert.deepEqual([await p.inputValue("#bk-email"), await p.isVisible("#bk-email-s"), await p.textContent("#bk-status")], ["ana@gmail.com", false, "Email changed to ana@gmail.com."]);
    await p.fill("#bk-phone", "0044 7700 900123");
    await p.click("#bk-name");
    await p.waitForFunction(() => document.getElementById("bk-phone-cc").value === "GB");
    assert.deepEqual([await p.inputValue("#bk-phone"), await p.textContent("#bk-phone-face"), await p.textContent("#bk-status"), await p.getAttribute("#bk-phone", "placeholder")], ["7700 900123", "\u{1F1EC}\u{1F1E7}+44", "Country code set to United Kingdom +44.", " "], "00 and the code move to the country code when the field is left, the rest stays as typed");
    await p.waitForTimeout(400);
    assert.equal(await p.isVisible("#bk-phone-s"), false, "no hint and no button for a number that reads");
    await p.selectOption("#bk-phone-cc", "US");
    assert.deepEqual([await p.textContent("#bk-phone-face"), await p.getAttribute("#bk-phone", "placeholder")], ["\u{1F1FA}\u{1F1F8}+1", "For example 212 555 0100"]);
    await p.fill("#bk-phone", "07700 900123");
    await p.click("#bk-name");
    await p.waitForSelector("#bk-phone-s", { state: "visible" });
    assert.deepEqual([await p.textContent("#bk-phone-s"), await p.inputValue("#bk-phone"), await p.inputValue("#bk-phone-cc"), (await p.getAttribute("#bk-phone", "aria-describedby")).split(" ")], ["For a number from another country, choose its country code.", "07700 900123", "US", ["bk-phone-s", "bk-phone-h"]], "a +1 country and a number starting with 0 get the one hint, the input keeps what was typed");
    await p.fill("#bk-phone", "212 555 0100");
    await p.click("#bk-name");
    await p.waitForTimeout(400);
    assert.deepEqual([await p.isVisible("#bk-phone-s"), await p.getAttribute("#bk-phone", "aria-describedby")], [false, "bk-phone-h"], "a US number shows nothing");
    await p.fill("#bk-name", "Ana Lopez");
    assert.deepEqual([await p.isVisible("#bk-signcard"), await p.textContent("#bk-signname"), await p.inputValue("#bk-sign")], [false, "Ana Lopez", "Ana Lopez"], "the sign card waits on step 1 with the rider's name");
    await p.click("#bk-back");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
    await priced(p);
    assert.equal(await p.isVisible("#bk-signcard"), false, "no sign card with Curbside pickup");
    await p.check("#bk-meet");
    await priced(p);
    assert.deepEqual([await p.isVisible("#bk-signcard"), await p.textContent("#bk-signname")], [true, "Ana Lopez"]);
    await p.fill("#bk-sign", "Dr Lopez");
    assert.equal(await p.textContent("#bk-signname"), "Dr Lopez");
    const card = await p.evaluate(() => { const r = document.getElementById("bk-signcard").getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; });
    assert.deepEqual(card, [240, 96]);
    await p.fill("#bk-sign", "");
    assert.equal(await p.isVisible("#bk-signcard"), false, "no empty sign card");
    await p.fill("#bk-sign", "Dr Lopez");
    await next(p);
    assert.deepEqual([await p.isVisible("#bk-notes"), await p.isVisible("#bk-notes-add"), await p.getAttribute("#bk-notes-add", "aria-describedby")], [false, true, null]);
    await p.click("#bk-notes-add");
    assert.deepEqual([await p.evaluate(() => document.activeElement.id), await p.isVisible("#bk-notes-add"), await p.getAttribute("#bk-notes-add", "aria-expanded")], ["bk-notes", false, "true"]);
    await p.click("#bk-check-edit");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "search");
    assert.equal(await p.evaluate(() => document.activeElement.id), "bk-from", "Edit trip in Check your trip opens the trip with focus on the pickup");
    await p.close();
  });
  await ctx.close();
}

for (const width of [390, 1440]) {
  const ctx = await context(P, { viewport: { width, height: width === 390 ? 844 : 900 } });
  await check(`B49 at ${width} pay: Book and pay online opens the tip dialog, and on Continue to payment both buttons show aria-busy, are never disabled and keep their gold and label, focus stays on Continue to payment, the dialog says the Stripe page is opening, and the Stripe preconnect exists once${width === 390 ? ", and in step 3 the pay button follows the total with no bar over the form" : ""}`, async () => {
    const GOLD_FILLS = ["rgb(201, 162, 39)", "rgb(184, 146, 31)", "rgb(168, 133, 28)"];
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    await next(p);
    await details(p);
    const btn = await payBtn(p);
    if (width === 390) assert.deepEqual([await p.isVisible("#bk-submit"), (await p.textContent("#bk-bar-go")).trim(), await p.getAttribute("#bk-bar-go", "aria-describedby"), await p.getAttribute("#bk-submit", "aria-describedby"), await p.evaluate(() => getComputedStyle(document.getElementById("bk-bar")).display)], [true, "Book and pay online", "bk-consent", "bk-consent", "none"]);
    assert.equal(await p.$$eval('link[rel=preconnect][href="https://checkout.stripe.com"]', (l) => l.length), 1);
    await p.route("**/api/book", async (route) => (JSON.parse(route.request().postData() || "{}").action === "pay" ? (await new Promise((r) => setTimeout(r, 900)), route.continue().catch(() => {})) : route.continue()));
    await p.route("**/booking-confirmed*", (r) => r.fulfill({ status: 204, body: "" }));
    await p.mouse.move(0, 0);
    await p.$eval(btn, (b) => b.scrollIntoView({ block: "center" }));
    await p.waitForTimeout(250);
    const bg = await p.$eval(btn, (b) => getComputedStyle(b).backgroundColor);
    assert.ok(GOLD_FILLS.includes(bg), `the whole pay button is gold before the press (${bg})`);
    await p.click(btn);
    await p.waitForSelector("#bk-tipd[open]");
    await p.check("#bk-t-0");
    await p.mouse.move(0, 0);
    await p.waitForTimeout(250);
    const go = await p.$eval("#bk-tipd-go", (b) => getComputedStyle(b).backgroundColor);
    assert.ok(GOLD_FILLS.includes(go), `Continue to payment is gold before the press (${go})`);
    await p.click("#bk-tipd-go");
    await p.mouse.move(0, 0);
    await p.waitForTimeout(200);
    const s = await p.evaluate((sel) => { const st = (b) => [b.getAttribute("aria-busy"), b.getAttribute("aria-disabled"), b.disabled, b.textContent.trim(), getComputedStyle(b).backgroundColor, getComputedStyle(b).cursor], g = document.getElementById("bk-tipd-go"); return [st(document.querySelector(sel)), st(g), document.activeElement === g, document.getElementById("bk-tipd-s").textContent]; }, btn);
    assert.deepEqual(s, [["true", "true", false, "Book and pay online", bg, "progress"], ["true", "true", false, "Continue to payment", go, "progress"], true, "Opening the Stripe payment page."]);
    await p.click("#bk-tipd-go", { force: true }).catch(() => {});
    assert.equal(await p.$$eval('link[rel=preconnect][href="https://checkout.stripe.com"]', (l) => l.length), 1, "the preconnect is added once");
    await p.close();
  });
  await ctx.close();
}

{
  const ctx = await context(P, { viewport: { width: 390, height: 844 } });
  await check("B50 memory in this tab: /book without a hash restores this tab's trip with the notice and the wash, Clear empties it, the homepage fills a one way trip of its default shape and an airport trip with its flight field held until the rider's first change, a typed form is never filled, a past date restores the places only, and nothing goes to localStorage", async () => {
    const p = await open(ctx, P, "/book");
    await trip(p, { from: ["350 5th Ave, New York, NY 10118"], to: ["jfk t4", "John F. Kennedy (JFK), Terminal 4"] });
    await view(p);
    await priced(p);
    await p.goto(`${P.base}/rates`, { waitUntil: "load" });
    await p.goto(`${P.base}/book`, { waitUntil: "load" });
    assert.deepEqual(await p.evaluate(() => [document.getElementById("restored").classList.contains("is-on"), document.getElementById("bk-from").value, document.getElementById("bk-to").value, document.getElementById("bk-date").value, document.getElementById("bk-time").value, document.getElementById("book-form").dataset.step, location.hash]), [true, "350 5th Ave, New York, NY 10118", "JFK Terminal 4", DATE, "12:40", "search", ""]);
    assert.equal(await p.textContent("#restored span"), "We filled in your trip from earlier in this tab.");
    assert.ok(await p.evaluate(() => document.getElementById("bk-from-f").classList.contains("is-tint")));
    await p.click("#restored-clear");
    const cleared = await p.evaluate(() => [document.getElementById("restored").classList.contains("is-on"), document.getElementById("bk-from").value, sessionStorage.getItem("nlr-book"), document.activeElement.id, [document.getElementById("bk-date").value, document.getElementById("bk-time").value].join(" ") === AQ(), AD, AT, document.getElementById("bk-date-btn").classList.contains("is-ph")]);
    assert.deepEqual(cleared, [false, "", null, "bk-from", true, 1, 1, false], "Clear empties the trip and the date and time fill in by themselves again (owner request 2)");
    await trip(p, { from: ["350 5th Ave, New York, NY 10118"], to: ["jfk t4", "John F. Kennedy (JFK), Terminal 4"] });
    await view(p);
    await priced(p);
    await p.goto(`${P.base}/`, { waitUntil: "load" });
    await p.waitForFunction(() => document.getElementById("bk-from").value !== "");
    assert.deepEqual(await p.evaluate(() => [document.getElementById("bk-from").value, document.getElementById("bk-to").value, document.getElementById("bk-date").value, document.getElementById("bk-time").value, document.getElementById("bk-help")]), ["350 5th Ave, New York, NY 10118", "JFK Terminal 4", DATE, "12:40", null], "the homepage fills its default shape, with no help row");
    await p.evaluate((d) => sessionStorage.setItem("nlr-book", JSON.stringify({ v: 1, fields: { trip_type: "one", from_text: "John F. Kennedy (JFK), Terminal 4", from_id: "jfk-t4", to_text: "350 5th Ave, New York, NY 10118", date: d, time: "12:40", passengers: "1", class: "suv" }, stops: 0, return: false, step: "options" })), DATE);
    await p.goto(`${P.base}/`, { waitUntil: "load" });
    await p.waitForFunction(() => document.getElementById("bk-from").value !== "");
    await settle(p, 800);
    assert.deepEqual(await p.evaluate(() => [document.getElementById("bk-from").value, document.getElementById("bk-to").value, document.getElementById("bk-date").value, document.getElementById("bk-time").value, document.getElementById("bk-flight-f").classList.contains("is-shown"), window.__cls]), ["John F. Kennedy (JFK), Terminal 4", "350 5th Ave, New York, NY 10118", DATE, "12:40", false, 0], "an airport pickup fills the homepage, the flight field waits, nothing moves");
    await setTime(p, "13:00");
    assert.equal(await p.evaluate(() => document.getElementById("bk-flight-f").classList.contains("is-shown")), true, "the rider's first change shows the flight field");
    await p.route("**/assets/pay.*", async (r) => { await new Promise((z) => setTimeout(z, 1500)); await r.continue(); });
    await p.evaluate((d) => sessionStorage.setItem("nlr-book", JSON.stringify({ v: 1, fields: { trip_type: "one", from_text: "350 5th Ave, New York, NY 10118", to_text: "John F. Kennedy (JFK), Terminal 4", to_id: "jfk-t4", date: d, time: "12:40", passengers: "1", class: "suv" }, stops: 0, return: false, step: "options" })), DATE);
    await p.goto(`${P.base}/locations/manhattan`, { waitUntil: "domcontentloaded" });
    await p.fill("#bk-to", "Penn Station");
    await p.waitForFunction(() => document.getElementById("book-form").classList.contains("is-js"), null, { timeout: 8000 });
    await settle(p, 400);
    assert.deepEqual([await p.inputValue("#bk-from"), await p.inputValue("#bk-to")], ["", "Penn Station"], "a form the rider typed in is never filled");
    await p.unroute("**/assets/pay.*");
    await p.evaluate(() => sessionStorage.setItem("nlr-book", JSON.stringify({ v: 1, fields: { trip_type: "one", from_text: "350 5th Ave, New York, NY 10118", to_text: "John F. Kennedy (JFK), Terminal 4", to_id: "jfk-t4", date: "2026-01-02", time: "12:40", passengers: "1", class: "suv" }, stops: 0, return: false, step: "options" })));
    await p.goto(`${P.base}/book`, { waitUntil: "load" });
    assert.deepEqual(await p.evaluate(() => [document.getElementById("restored").classList.contains("is-on"), document.querySelector("#restored span").textContent, document.getElementById("bk-from").value, document.getElementById("bk-to").value, document.getElementById("bk-date").value, document.getElementById("bk-time").value]), [true, "We filled in your trip from earlier in this tab. Choose a new date.", "350 5th Ave, New York, NY 10118", "John F. Kennedy (JFK), Terminal 4", "", ""]);
    assert.equal(await p.evaluate(() => localStorage.length), 0);
    await p.close();
  });
  await ctx.close();
}

{
  const ctx = await context(P, { viewport: { width: 1440, height: 900 } });
  await check("B51 INP proxy: with the CPU throttled 4 times, the longest event of Book your ride, a class row, Book and pay online in step 2, Book and pay online in step 3, which opens the tip dialog, and Continue to payment each stays at or under 200 ms", async () => {
    const p = await open(ctx, P, "/book");
    await p.evaluate(() => { window.__ev = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__ev.push([e.name, Math.round(e.duration), (e.target && (e.target.id || e.target.getAttribute?.("for") || e.target.className)) || ""]); }).observe({ type: "event", durationThreshold: 16, buffered: true }); });
    await trip(p);
    const cdp = await ctx.newCDPSession(p);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    const press = async (sel, wait) => {
      await p.evaluate(() => (window.__ev = []));
      await p.click(sel);
      await wait();
      await p.waitForTimeout(400);
      return p.evaluate(() => Math.max(0, ...window.__ev.filter((e) => /pointer|click|key/.test(e[0])).map((e) => e[1])));
    };
    const v = await press("#bk-view", () => priced(p));
    const c = await press('label[for="bk-c-premium"]', () => priced(p));
    const n = await press("#bk-next", () => p.waitForFunction(() => document.getElementById("book-form").dataset.step === "details"));
    await details(p);
    await p.route("**/booking-confirmed*", (r) => r.fulfill({ status: 204, body: "" }));
    const y = await press("#bk-submit", () => p.waitForSelector("#bk-tipd[open]"));
    await p.check("#bk-t-0");
    const g = await press("#bk-tipd-go", () => p.waitForTimeout(100));
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    for (const [name, ms] of [["Book your ride", v], ["a class row", c], ["Book and pay online in step 2", n], ["Book and pay online in step 3", y], ["Continue to payment", g]]) assert.ok(ms <= 200, `${name}: ${ms} ms`);
    await p.close();
  });
  await ctx.close();
}

for (const motion of ["no-preference", "reduce"]) {
  const ctx = await context(P, { viewport: { width: 390, height: 844 }, reducedMotion: motion });
  if (motion === "no-preference") await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: P.base });
  await check(`B52 confirmation with ${motion} motion: the seal ${motion === "reduce" ? "is drawn" : "draws once"}${motion === "reduce" ? "" : ", Copy writes the reference, Add to calendar downloads a text/calendar file with the pickup in UTC, the share text holds no price and no reference, every WhatsApp link asks about the booking, print hides the actions and no URL follows WhatsApp, no session says it can't show a booking, and an aborted lookup offers Try again"}`, async () => {
    let p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    await next(p);
    await details(p);
    await Promise.all([p.waitForURL(/\/booking-confirmed/), payTip(p)]);
    await p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
    const ref = await p.textContent("#cf-ref");
    const done = [p.url(), await p.evaluate(() => Object.entries(sessionStorage))];
    await p.close();
    p = await open(ctx, P, "/rates");
    await p.evaluate((s) => s.forEach(([k, v]) => sessionStorage.setItem(k, v)), done[1]);
    await p.goto(done[0], { waitUntil: "load" });
    await p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
    assert.equal(await p.textContent("#cf-ref"), ref);
    const seal = await p.evaluate(() => [document.getElementById("cf").classList.contains("is-paid"), document.getAnimations().filter((a) => a.animationName === "bk-seal").length, getComputedStyle(document.querySelector(".bk-seal path")).strokeDashoffset]);
    if (motion === "reduce") {
      assert.deepEqual([seal[0], seal[1], ["0", "0px"].includes(seal[2])], [true, 0, true], JSON.stringify(seal));
      return p.close();
    }
    assert.deepEqual([seal[0], seal[1] <= 1], [true, true], JSON.stringify(seal));
    await p.waitForTimeout(700);
    assert.ok(["0", "0px"].includes(await p.evaluate(() => getComputedStyle(document.querySelector(".bk-seal path")).strokeDashoffset)), "the check ends drawn");
    await p.click("#cf-copy");
    await p.waitForTimeout(100);
    assert.deepEqual([await p.evaluate(() => navigator.clipboard.readText()), await p.textContent("#cf-copy"), await p.textContent("#cf-status")], [ref, "Copied", "Reference copied."]);
    await p.evaluate(() => { const o = URL.createObjectURL; URL.createObjectURL = (b) => { window.__blob = b; b.text().then((t) => (window.__ics = t)); return o(b); }; });
    await p.click("#cf-ics");
    await p.waitForFunction(() => window.__ics);
    const ics = await p.evaluate(() => [window.__blob.type, window.__ics]);
    assert.equal(ics[0], "text/calendar");
    const offset = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", timeZoneName: "shortOffset" }).format(new Date(`${DATE}T16:40:00Z`)).slice(-2) * 1;
    const want = `${DATE.replace(/-/g, "")}T${String(12 - offset).padStart(2, "0")}4000Z`;
    assert.match(ics[1], new RegExp(`\\r\\nDTSTART:${want}\\r\\n`), ics[1]);
    assert.ok(/^BEGIN:VCALENDAR\r\nVERSION:2\.0\r\nPRODID:-\/\/NYC LUX RIDE\/\/Booking\/\/EN\r\nBEGIN:VEVENT\r\nUID:[1-9]\d{7}@nycluxride\.com\r\n/.test(ics[1]) && ics[1].includes(`\r\nUID:${ref}@nycluxride.com\r\n`) && ics[1].endsWith("END:VEVENT\r\nEND:VCALENDAR\r\n") && !/BEGIN:VALARM/.test(ics[1]) && ics[1].split("\r\n").every((l) => new TextEncoder().encode(l).length <= 75), "the file shape, no alarm, lines folded at 75 octets");
    const cal = `${POLICY.cancelShort} ${POLICY.howTo} ${POLICY.link}: ${SITE_ORIGIN}/rates#policies`;
    const desc = ics[1].replace(/\r\n /g, "").split("\r\n").find((l) => l.startsWith("DESCRIPTION:")).slice(12).replace(/\\n/g, "\n").replace(/\\([\\,;])/g, "$1");
    assert.ok(desc.endsWith("\n" + cal), desc);
    const gcal = await p.evaluate(() => new URL(document.getElementById("cf-gcal").href).searchParams.get("details"));
    assert.ok(gcal.endsWith("\n" + cal), gcal);
    await p.evaluate(() => { window.__share = null; navigator.share = undefined; });
    await p.click("#cf-share");
    await p.waitForTimeout(100);
    const share = await p.evaluate(() => navigator.clipboard.readText());
    assert.ok(!share.includes("$") && !share.includes(ref) && share.startsWith("Your car is booked with NYC LUX RIDE.\n") && /Questions: \+1 \(646\) 775-0556 or https:\/\/wa\.me\/16467750556$/.test(share), share);
    assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll('a[href^="https://wa.me/16467750556"]')].filter((a) => !decodeURIComponent(a.href).includes("this is about my booking")).length), 0);
    assert.match(decodeURIComponent(await p.getAttribute("#cf-wa", "href")), new RegExp(`this is about my booking ${ref} on `));
    await p.emulateMedia({ media: "print" });
    assert.deepEqual(await p.evaluate(() => [getComputedStyle(document.getElementById("cf-acts")).display, getComputedStyle(document.getElementById("cf-quiet")).display, getComputedStyle(document.querySelector(".bk-seal")).display, getComputedStyle(document.querySelector("#cf-help a[href^='https://wa.me']"), "::after").content, getComputedStyle(document.querySelector(".site-header")).display]), ["none", "none", "none", "none", "none"]);
    await p.emulateMedia({ media: "screen" });
    await p.goto(`${P.base}/rates`);
    await p.evaluate(() => sessionStorage.clear());
    await p.goto(`${P.base}/booking-confirmed`, { waitUntil: "load" });
    assert.equal(await p.textContent("#cf-h"), "We can't show a booking in this tab");
    await p.route("**/api/book?session_id=*", (r) => r.abort());
    await p.goto(`${P.base}/booking-confirmed?session_id=cs_mock_ZZZZZZ`, { waitUntil: "load" });
    await p.waitForSelector("#cf-fail", { state: "visible", timeout: 8000 });
    assert.deepEqual([await p.textContent("#cf-h"), (await p.textContent("#cf-fail span")).trim(), await p.isVisible("#cf-retry"), await p.isVisible("#cf-refrow"), await p.isVisible("#cf-receipt .bk-lines")], ["Your ride is booked", "We couldn't load your booking details. Your reference is on your Stripe receipt.", true, false, false]);
    await p.close();
  });
  await ctx.close();
}

{
  const chrome = await chromium.launch({ channel: "chrome" }).catch(() => null);
  await check("B53 step changes with motion on (Chrome): Book your ride, Book and pay online, Back to vehicles and browser Back run as step-fwd and step-back view transitions, #bk-side holds still from 1024, the chips stay at opacity 1 at 150 ms, focus lands on the step heading, one bk-step name at a time", async () => {
    assert.ok(chrome, "Google Chrome is not installed for the view transition check");
    const ctx = await chrome.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "no-preference" });
    await ctx.route((url) => !url.href.startsWith(P.base), (route) => route.fulfill({ status: 204, body: "" }));
    await ctx.addInitScript(() => {
      window.__vt = [];
      const o = Document.prototype.startViewTransition;
      if (!o) return;
      Document.prototype.startViewTransition = function (arg) {
        const t = o.call(this, arg);
        const rec = { types: arg && arg.types ? [...arg.types] : [], side: [], sum: null, names: 0, focus: "" };
        window.__vt.push(rec);
        const s0 = document.getElementById("bk-side").getBoundingClientRect();
        t.ready.then(() => { rec.names = [...document.querySelectorAll("*")].filter((e) => getComputedStyle(e).viewTransitionName === "bk-step").length; });
        setTimeout(() => { const s1 = document.getElementById("bk-side").getBoundingClientRect(); rec.side = [Math.round(s1.top - s0.top), Math.round(s1.left - s0.left)]; rec.sum = getComputedStyle(document.getElementById("bk-sum")).opacity; }, 150);
        t.updateCallbackDone.then(() => setTimeout(() => (rec.focus = document.activeElement.id)));
        return t;
      };
    });
    const p = await ctx.newPage();
    p.setDefaultTimeout(8000);
    await p.goto(`${P.base}/book`, { waitUntil: "load" });
    await trip(p);
    await view(p);
    await priced(p);
    await p.waitForTimeout(700);
    await p.click("#bk-next");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
    await p.waitForTimeout(700);
    await p.click("#bk-back");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
    await p.waitForTimeout(700);
    await p.click("#bk-next");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
    await p.waitForTimeout(700);
    await p.goBack();
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
    await p.waitForTimeout(700);
    const vt = await p.evaluate(() => window.__vt);
    assert.deepEqual(vt.map((v) => v.types.join()), ["step-fwd", "step-fwd", "step-back", "step-fwd", "step-back"], JSON.stringify(vt));
    assert.deepEqual(vt.slice(1).map((v) => v.side), Array(4).fill([0, 0]), "the summary card holds still");
    assert.deepEqual(vt.map((v) => v.sum), Array(5).fill("1"), "the chips are not faded");
    assert.deepEqual(vt.map((v) => v.focus), ["bk-opt-h", "bk-det-h", "bk-opt-h", "bk-check-h", "bk-opt-h"], "a second Continue lands on Check your trip");
    assert.ok(vt.every((v) => v.names <= 1), "at most one bk-step name");
    await ctx.close();
  });
  if (chrome) await chrome.close();
}

for (const [width, height] of [[1280, 720], [1366, 768], [1440, 900], [1920, 1080]]) {
  const ctx = await context(P, { viewport: { width, height } });
  await check(`B54 at ${width} by ${height} Book and pay online is fully in view in the summary card with no scrolling in step 2 of the reference trip with meet and greet chosen on step 1, with no bar repeating it${height >= 900 ? ", the card fits without scrolling inside itself" : ""}, and the flow reads meet and greet, then the total, the pay button, the consent and the terms, with the tip in its dialog`, async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    await p.check("#bk-meet");
    await priced(p);
    const left = await p.evaluate(() => ["bk-cards", "bk-tip-f", "bk-meet-f"].map((i) => Math.round(document.getElementById(i).getBoundingClientRect().top)));
    assert.ok(left[0] < left[1] && left[1] < left[2] && !(await p.isVisible("#bk-tip")), `on step 1 the cards, the tip, then Where we meet, and not the dialog's choices: ${left}`);
    await next(p);
    await priced(p);
    await p.evaluate(() => scrollTo(0, 0));
    await p.waitForTimeout(200);
    const r = await p.evaluate(() => { const b = document.getElementById("bk-submit").getBoundingClientRect(), h = document.querySelector(".site-header").getBoundingClientRect(), s = document.getElementById("bk-side"); return [Math.round(b.top), Math.round(b.bottom), Math.round(h.bottom), innerHeight, scrollY, s.scrollTop, getComputedStyle(document.getElementById("bk-bar")).display, s.scrollHeight - s.clientHeight]; });
    assert.ok(r[0] >= r[2] && r[1] <= r[3] && r[4] === 0 && r[5] === 0 && r[6] === "none", JSON.stringify(r));
    if (height >= 900) assert.ok(r[7] <= 0, `the summary card fits the window: ${JSON.stringify(r)}`);
    const order = await p.evaluate(() => ["price-total", "bk-submit", "bk-consent", "bk-terms"].map((i) => Math.round(document.getElementById(i).getBoundingClientRect().top)));
    assert.ok(order.every((y, i) => !i || y > order[i - 1]), `the total, Book and pay online, then the consent and the terms: ${order}`);
    assert.deepEqual([await p.isVisible("#q-mail"), await p.isVisible("#q-wa")], [false, false], "no Email or WhatsApp under Book and pay online");
    assert.deepEqual([await p.isVisible("#bk-tip"), await p.isVisible("#bk-meet-f")], [false, false], "step 2 has no gratuity or pickup");
    await p.close();
  });
  await ctx.close();
}

for (const width of [390, 1440]) {
  const ctx = await context(P, { viewport: { width, height: width === 390 ? 844 : 900 } });
  await check(`B55 at ${width} the owner order (owner changes 2 and 3): on the vehicle step the rows, the total and Continue with no Email or WhatsApp, then the information, First Class shows the S-Class, ${width === 390 ? "the bar keeps Continue" : "the summary card beside the rows holds Continue at every scroll with no bar"}, the tip and Where we meet after the rows and the tip asked again in its dialog, and on the payment step the total and Book and pay online, with the typed details in both messages`, async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    await picked(p);
    const tops = (ids) => p.evaluate((ids) => ids.map((i) => { const e = document.getElementById(i); return e && e.getClientRects().length ? Math.round(e.getBoundingClientRect().top) : null; }), ids);
    const s2 = await tops(width === 390 ? ["bk-meet-f", "bk-sign-f", "bk-n-sprinter-white-limo", "bk-tip-f", "price-total", "bk-next", "bk-incl"] : ["price-total", "bk-next", "bk-policy"]);
    assert.deepEqual(await tops(["bk-tip"]), [null], "the dialog's choices are not on the vehicle step");
    assert.ok(s2.every((y, i) => y !== null && (!i || y > s2[i - 1])), `step 2 order ${s2}`);
    assert.deepEqual(await tops(["q-mail", "q-wa"]), [null, null], "no Email or WhatsApp under Continue");
    if (width === 1440) assert.ok((await tops(["bk-n-sprinter-white-limo", "bk-incl"])).every((y, i, a) => y !== null && (!i || y > a[i - 1])), "the information follows the rows");
    if (width === 1440) assert.ok((await tops(["bk-n-sprinter-white-limo", "bk-tip-f", "bk-meet-f", "bk-sign-f"])).every((y, i, a) => y !== null && (!i || y > a[i - 1])), "the tip, Where we meet and the sign name follow the rows on the vehicle step");
    else assert.ok((await tops(["bk-meet-f", "bk-sign-f", "bk-n-sprinter-white-limo", "bk-tip-f"])).every((y, i, a) => y !== null && (!i || y > a[i - 1])), "on phones Where we meet and the sign name come before the rows, and the tip follows them");
    const gap = await p.evaluate(() => Math.round(document.getElementById("bk-side").getBoundingClientRect().top - Math.max(...[...document.getElementById("bk-opts").children].filter((e) => e.getClientRects().length).map((e) => e.getBoundingClientRect().bottom))));
    if (width === 390) assert.ok(gap > 0 && gap <= 32, `nothing sits between the last block of the vehicle step and the summary card with the total, ${gap} px`);
    else assert.ok(await p.evaluate(() => document.getElementById("bk-side").getBoundingClientRect().left > document.getElementById("bk-cards").getBoundingClientRect().right), "the summary card with the total sits beside the rows");
    await p.waitForFunction(() => { const i = document.querySelector('label[for="bk-c-first"] img'); return i.complete && i.naturalWidth > 0; });
    const img = await p.$eval('label[for="bk-c-first"] img', (i) => [i.currentSrc.split("/").pop(), i.alt]);
    assert.match(img[0], /^mercedes-s-class-card-(300|400)\.(avif|webp)$/);
    assert.match(img[1], /^Black Mercedes-Benz S-Class /);
    if (width === 1440) {
      await p.evaluate(() => scrollTo(0, 0));
      await p.waitForTimeout(200);
      for (const y of [0, 600, -1]) {
        await p.evaluate((y) => scrollTo(0, y < 0 ? document.getElementById("bk-cards").getBoundingClientRect().bottom + scrollY - innerHeight + 24 : y), y);
        await p.waitForTimeout(200);
        assert.deepEqual(await p.evaluate(() => { const n = document.getElementById("bk-next").getBoundingClientRect(); return [getComputedStyle(document.getElementById("bk-bar")).display, n.top >= document.querySelector(".site-header").getBoundingClientRect().bottom && n.bottom <= innerHeight]; }), ["none", true], `at scroll ${y} the sticky summary card keeps Continue in view and no bar repeats it`);
      }
    } else {
      await p.evaluate(() => scrollTo(0, 0));
      await p.waitForTimeout(300);
      assert.deepEqual([await p.isVisible("#bk-bar-go"), (await p.textContent("#bk-bar-go")).trim()], [true, "Continue"]);
      await p.evaluate(() => document.getElementById("bk-next").scrollIntoView({ block: "center" }));
      await p.waitForTimeout(300);
      assert.equal(await p.isVisible("#bk-bar-go"), false, "the phone bar steps aside while the button under the total is in view, so one gold button shows");
      await p.evaluate(() => scrollTo(0, 0));
      await p.waitForTimeout(300);
      assert.equal(await p.isVisible("#bk-bar-go"), true, "the phone bar comes back with its button");
    }
    await next(p);
    await priced(p);
    await p.fill("#bk-name", "Ana Lopez");
    await p.fill("#bk-email", "ana@example.org");
    await p.fill("#bk-phone", "+1 212 555 0100");
    const s3 = await tops(["price-total", "bk-submit", "bk-consent", "bk-terms"]);
    assert.ok(s3.every((y, i) => y !== null && (!i || y > s3[i - 1])), `step 3 order ${s3}`);
    assert.deepEqual(await tops(["bk-tip", "bk-meet-f", "bk-sign-f"]), [null, null, null], "the payment step holds no gratuity, pickup or sign name");
    const mail = decodeURIComponent((await p.getAttribute("#q-mail", "href")).split("&body=")[1]), wa = await waText(p, "#q-wa");
    assert.equal(mail, wa, "the email and the WhatsApp message carry the same text");
    assert.ok(wa.includes(`\nTotal shown: ${cash(TOTAL + MEET_AND_GREET)}\n`), wa);
    assert.match(wa, /^Hi NYC LUX RIDE, I would like to book this trip\.\nReference: [1-9]\d{7}\n[\s\S]*Meet and greet: Yes\nTotal shown: \$[\d,]+\.\d\d\nName: Ana Lopez\nEmail: ana@example\.org\nMobile: \+1 212 555 0100\nContact: Phone\nName for the sign: Ana Lopez$/, "no gratuity line before a tip is chosen in the dialog");
    await p.close();
  });
  await ctx.close();
}

for (const path of ["/book", "/booking-confirmed"]) {
  const ctx = await context(P, { viewport: { width: 320, height: 700 } });
  await check(`B18 at 320: ${path === "/book" ? "a request case" : "the confirmation page"} has no horizontal overflow`, async () => {
    const p = await open(ctx, P, path);
    if (path === "/book") {
      await trip(p, { from: ["350 5th Ave, New York, NY 10118"], to: ["277 Bedford Ave, Brooklyn, NY 11211"] });
      await p.click("#bk-view");
      await p.waitForSelector("#q-no-airport", { state: "visible" });
    }
    await settle(p, 400);
    assert.ok((await overflow(p)) <= 0, `overflow ${await overflow(p)}`);
    await p.close();
  });
  await ctx.close();
}

{
  const ctx = await context(P);
  await check("B28 a curb airport pickup: Curbside pickup, the default on step 1, leaves the meet and greet out of the receipt skeleton and the receipt, which keep the 25% gratuity line chosen in the tip dialog", async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    assert.equal(await p.isChecked("#bk-meet-no"), true, "an airport pickup opens on Curbside pickup");
    assert.deepEqual((await panel(p)).lines, AIRPORT_LINES);
    await next(p);
    await details(p);
    await p.route("**/api/book?session_id=*", async (route) => { await new Promise((r) => setTimeout(r, 900)); await route.continue().catch(() => {}); });
    await p.click("#bk-submit");
    await p.waitForSelector("#bk-tipd[open]");
    await p.check("#bk-t-25");
    assert.deepEqual((await panel(p)).lines, [...AIRPORT_LINES, [L_TIP25, cash(TIP25)]], "25% chosen in the dialog adds its line to the price box");
    await Promise.all([p.waitForURL(/\/booking-confirmed/), p.click("#bk-tipd-go")]);
    const first = await p.$$eval("#cf-lines tr", (r) => r.map((x) => x.cells[0].textContent));
    assert.deepEqual(first, ["Fare", "Service fee", "Tolls", L_TIP25]);
    await p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
    assert.deepEqual(await p.$$eval("#cf-lines tr", (r) => [r.length, r.at(-1).cells[1].textContent]), [4, cash(TIP25)]);
    assert.equal(await p.textContent("#cf-total"), cash(TOTAL + TIP25));
    assert.equal(await p.textContent("#cf-day span"), "Once you have your bags, your driver calls or messages you with the exact spot.");
    const [value, shifts] = await cls(p);
    assert.equal(value, 0, shifts.join(" | "));
    await p.close();
  });
  await ctx.close();
}

{
  const ctx = await context(P);
  await check("B56 a search host with no place typed: Book your ride marks the two places, says the count and moves focus to the pickup with no page error, the date and time having filled in by themselves (UXA-02, owner request 2)", async () => {
    for (const vp of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
      const p = await open(ctx, P, "/locations/manhattan");
      await p.setViewportSize(vp);
      await oneWay(p);
      await p.focus("#bk-from");
      await p.waitForFunction(() => document.getElementById("book-form").classList.contains("is-js"));
      await p.evaluate(() => document.getElementById("bk-view").focus());
      await p.click("#bk-view");
      await p.waitForFunction(() => /things to fix/.test(document.getElementById("bk-status").textContent));
      assert.deepEqual([await p.textContent("#bk-status"), await p.evaluate(() => document.activeElement.id), p.errors, new URL(p.url()).pathname], ["2 things to fix: pickup and drop-off.", "bk-from", [], "/locations/manhattan"], `${vp.width}`);
      assert.deepEqual(await p.evaluate(() => [!!document.getElementById("bk-date").value, !!document.getElementById("bk-time").value, [...document.querySelectorAll("#bk-search .bk-e.is-on")].map((e) => e.id)]), [true, true, ["e-from", "e-to"]], `${vp.width}`);
      await p.close();
    }
  });
  await check("B57 /book keeps the header at the top after a scroll and shows no phone or WhatsApp control outside the menu and the footer in steps 1 to 3, the nav stays in step 1 from 1024, and the current step is the heading's step count with the ways back as buttons (UXA-01, UXA-12, P01, AI-2)", async () => {
    for (const vp of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
      const p = await open(ctx, P, "/book");
      await p.setViewportSize(vp);
      await p.evaluate(() => scrollTo(0, 400));
      await p.waitForTimeout(200);
      const s1 = await p.evaluate(() => [Math.round(document.querySelector(".site-header").getBoundingClientRect().top), [...document.querySelectorAll('a[href^="tel:"], a[href^="https://wa.me/"]')].filter((a) => a.getClientRects().length && !a.closest(".nav-panel, .site-footer")).length, getComputedStyle(document.querySelector(".actionbar")).display, getComputedStyle(document.querySelector(".site-nav")).display !== "none", !!document.querySelector(".site-header__desk").getClientRects().length]);
      assert.deepEqual(s1, [0, 0, "none", vp.width >= 1024, false], `${vp.width} step 1`);
      await p.evaluate(() => scrollTo(0, 0));
      await trip(p);
      await view(p);
      await priced(p);
      await p.evaluate(() => scrollTo(0, 500));
      await p.waitForTimeout(200);
      const r = await p.evaluate(() => [Math.round(document.querySelector(".site-header").getBoundingClientRect().top), [...document.querySelectorAll('.site-header a[href^="tel:"], .site-header a[href^="https://wa.me/"]')].filter((a) => a.getClientRects().length && !a.closest(".nav-panel")).length, document.querySelector("#bk-opt-h .bk-stepno").textContent, document.getElementById("bk-edit").matches("button:not([disabled])") && !!document.getElementById("bk-edit").getClientRects().length]);
      assert.deepEqual(r, [0, 0, "Step 1 of 2", true], `${vp.width} step 2`);
      await next(p);
      await p.evaluate(() => scrollTo(0, 500));
      await p.waitForTimeout(200);
      const s = await p.evaluate(() => [Math.round(document.querySelector(".site-header").getBoundingClientRect().top), document.querySelector("#bk-det-h .bk-stepno").textContent, ["bk-back", "bk-check-edit"].map((i) => document.getElementById(i).matches("button:not([disabled])") && !!document.getElementById(i).getClientRects().length)]);
      assert.deepEqual(s, [0, "Step 2 of 2", [true, true]], `${vp.width} step 3`);
      await p.close();
    }
  });
  await check("B58 the step 3 error summary follows the fixes: three empty fields list three links, a filled name leaves two, all filled turns every row into a check under All fixed at the same height, and the next press clears it (UXA-05)", async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    await next(p);
    await p.click(await payBtn(p));
    const sum = () => p.evaluate(() => { const r = document.getElementById("bk-errs"); return [r.hidden, (r.querySelector("p") || {}).textContent || "", [...r.querySelectorAll("a")].map((a) => a.getAttribute("href"))]; });
    assert.deepEqual(await sum(), [false, "3 things to fix", ["#bk-name", "#bk-email", "#bk-phone"]]);
    const h0 = await p.evaluate(() => Math.round(document.getElementById("bk-errs").getBoundingClientRect().height));
    await p.fill("#bk-name", "Ana Lopez");
    assert.deepEqual(await sum(), [false, "2 things to fix", ["#bk-email", "#bk-phone"]]);
    await p.fill("#bk-email", "ana@example.com");
    assert.deepEqual(await sum(), [false, "1 thing to fix", ["#bk-phone"]]);
    await p.fill("#bk-phone", "+1 212 555 0100");
    assert.deepEqual(await sum(), [false, "All fixed", []]);
    assert.deepEqual(await p.evaluate(() => { const r = document.getElementById("bk-errs"); return [r.classList.contains("is-ok"), Math.round(r.getBoundingClientRect().height), [...r.querySelectorAll("li")].map((l) => [l.className, l.getAttribute("aria-hidden"), l.textContent])]; }), [true, h0, [["is-ok", "true", "Add your full name."], ["is-ok", "true", "Add your email address, for example name@example.com."], ["is-ok", "true", "Add your mobile number, and check its country code."]]], "every fixed row stays in place as a check and the summary keeps its height");
    await p.fill("#bk-email", "");
    await p.click(await payBtn(p));
    await p.waitForFunction(() => document.getElementById("e-email").classList.contains("is-on"));
    assert.deepEqual(await p.evaluate(() => { const r = document.getElementById("bk-errs"); return [r.hidden, r.classList.contains("is-ok"), r.querySelectorAll("li").length]; }), [true, false, 0], "the next press drops the fixed rows, and one thing left to fix shows no summary");
    await p.close();
  });
  await check("B59 suggestions: a pick empties the polite status, so no suggestion count is left behind (UXA-13)", async () => {
    const p = await open(ctx, P, "/book");
    await type(p, "from", "jfk");
    assert.match(await p.textContent("#bk-status"), /suggestion/);
    await place(p, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    assert.doesNotMatch(await p.textContent("#bk-status"), /suggestion/);
    await p.close();
  });
  await check("B60 when pay.js fails, Add stop is hidden and the removed Add return trip is gone on /book, on a full host and on a search host (UXA-16)", async () => {
    for (const path of ["/book", "/locations/jfk-airport", "/locations/manhattan"]) {
      const p = await ctx.newPage();
      await p.route(/\/assets\/pay\.[A-Za-z0-9]+\.js$/, (r) => r.abort());
      await p.goto(`${P.base}${path}`, { waitUntil: "load" });
      if (path === "/locations/manhattan") {
        await p.focus("#bk-from");
        await p.waitForFunction(() => document.getElementById("book-form").classList.contains("bk-off"));
      }
      assert.deepEqual([await p.isVisible("#bk-addstop"), await p.$("#bk-addret"), await p.isVisible("#bk-view")], [false, null, true], path);
      await p.close();
    }
  });
  await check("B61 a request with a total on screen says We confirm the car and send a payment link, a price on request says We reply with the fare (P04)", async () => {
    const p = await open(ctx, P, "/book");
    await stepTwo(p, inWindow());
    await p.waitForSelector("#q-short-notice", { state: "visible" });
    assert.equal(await p.textContent("#q-body li:nth-child(2) b"), "We confirm the car and send a payment link");
    await p.close();
    const q = await open(ctx, P, "/book");
    await stepTwo(q, { from: ["350 5th Ave, New York, NY 10118"], to: ["277 Bedford Ave, Brooklyn, NY 11211"] });
    await q.waitForSelector("#q-no-airport", { state: "visible" });
    assert.equal(await q.textContent("#q-body li:nth-child(2) b"), "We reply with the fare and a payment link");
    await q.close();
  });
  await check("B62 the bar name wraps instead of cutting the class name at 390 (UXA-17)", async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    await p.click('label[for="bk-c-premium"]');
    await priced(p);
    await p.evaluate(() => scrollTo(0, 0));
    const r = await p.evaluate(() => { const n = document.getElementById("bk-bar-name"), s = getComputedStyle(n); return [n.textContent, s.whiteSpace, s.textOverflow, n.scrollWidth <= n.clientWidth]; });
    assert.deepEqual(r, ["Business Premium SUV", "normal", "clip", true]);
    await p.close();
  });
  await ctx.close();
}

{
  const ctx = await context(G, { viewport: { width: 1440, height: 900 } });
  await check("B63 Back from /book#options to a host shows the trip again, an airport pickup on the homepage included, with the flight field held and nothing moving (UXA-08, AV-04)", async () => {
    for (const [host, a, b, width] of [["/locations/manhattan", ["edition", "The New York EDITION"], ["jfk t4", "John F. Kennedy (JFK), Terminal 4"], 1440], ["/", ["jfk t4", "John F. Kennedy (JFK), Terminal 4"], ["edition", "The New York EDITION"], 1440], ["/", ["jfk t4", "John F. Kennedy (JFK), Terminal 4"], ["edition", "The New York EDITION"], 390]]) {
      const p = await open(ctx, G, host);
      await p.setViewportSize({ width, height: width < 1024 ? 844 : 900 });
      await place(p, "from", ...a);
      await place(p, "to", ...b);
      await pickDate(p, "#bk-date-btn", DATE);
      await setTime(p, "12:40");
      await Promise.all([p.waitForURL(/\/book/), p.click("#bk-view")]);
      await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
        await p.goBack({ waitUntil: "load" });
      await p.waitForFunction(() => document.getElementById("book-form").classList.contains("is-js") && document.getElementById("bk-from").value);
      await p.waitForTimeout(600);
      const full = (x) => (x === "The New York EDITION" ? "The New York EDITION, Madison Avenue, New York, NY" : x.replace("John F. Kennedy (JFK), ", "JFK "));
      const [v, sh] = await cls(p);
      assert.deepEqual(await p.evaluate(() => [...["bk-from", "bk-to", "bk-date", "bk-time"].map((id) => document.getElementById(id).value), document.getElementById("bk-flight-f").classList.contains("is-shown")]), [full(a[1]), full(b[1]), DATE, "12:40", false], `${host} at ${width}`);
      assert.ok(v < 0.001, `${host} at ${width}: CLS ${v} ${sh.join(" | ")}`);
      await p.close();
    }
  });
  await ctx.close();
}

for (const [width, height] of [[1024, 768], [1280, 800], [1440, 900]]) {
  const ctx = await context(P, { viewport: { width, height }, reducedMotion: "no-preference" });
  await check(`B64 at ${width} by ${height} with motion on, the homepage pickup list opens under the field and inside the window once the bar is in view, after a 300 px scroll and by keyboard, and the hero keeps its place (L1)`, async () => {
    for (const how of ["click", "scroll", "tab"]) {
      const p = await open(ctx, P, "/");
      await p.waitForTimeout(300);
      if (how === "scroll") { await p.evaluate(() => scrollTo(0, 300)); await p.waitForTimeout(300); }
      if (how === "click") { await showBar(p); await p.waitForTimeout(300); }
      const at = () => p.evaluate(() => [".hero h1", "#bk-search"].map((s) => Math.round(document.querySelector(s).getBoundingClientRect().top + scrollY)).join());
      const still = await at();
      if (how === "tab") { await p.evaluate(() => document.querySelector("#bk-mode input:checked").focus({ preventScroll: true })); await p.keyboard.press("Tab"); }
      else await tap(p, "#bk-from");
      await p.waitForTimeout(1200);
      const r = await p.evaluate(() => { const e = document.getElementById("bk-from-pop"), a = e.getBoundingClientRect(), f = document.getElementById("bk-from-f").getBoundingClientRect(); return [Math.round(a.top - f.bottom), a.top >= document.querySelector(".site-header").getBoundingClientRect().bottom && a.bottom <= innerHeight, document.activeElement.id, e.matches(":popover-open")]; });
      assert.deepEqual([...r, await at()], [4, true, "bk-from", true, still], how);
      await p.close();
    }
  });
  await ctx.close();
}

{
  const ctx = await context(P);
  await ctx.addInitScript(() => {
    const D = Intl.DateTimeFormat;
    Intl.DateTimeFormat = function (l, o) { if (o && o.timeZoneName === "shortOffset") throw new RangeError("Value shortOffset out of range"); return new D(l, o); };
    Intl.DateTimeFormat.prototype = D.prototype;
    Intl.DateTimeFormat.supportedLocalesOf = D.supportedLocalesOf;
  });
  await check("B65 the confirmation works where Intl has no shortOffset: no page error, Copy and Add to calendar enabled, the Google link carries the dates (F1)", async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    await next(p);
    await details(p);
    await Promise.all([p.waitForURL(/\/booking-confirmed/), payTip(p)]);
    await p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
    const r = await p.evaluate(() => [document.getElementById("cf-copy").getAttribute("aria-disabled"), document.getElementById("cf-ics").getAttribute("aria-disabled"), /&dates=\d{8}T\d{6}Z\/\d{8}T\d{6}Z/.test(document.getElementById("cf-gcal").href)]);
    assert.deepEqual([r, p.errors], [[null, null, true], []]);
    await p.close();
  });
  await ctx.close();
}

{
  const ctx = await context(P, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await check("B66 below 1024 the pickup clear button sits clear of the swap button, so a tap near its edge clears the pickup (UXA-03)", async () => {
    const p = await open(ctx, P, "/locations/jfk-airport");
    await p.focus("#bk-to");
    await p.waitForFunction(() => document.getElementById("book-form").classList.contains("is-js"));
    await p.fill("#bk-to", "350 5th Ave");
    await p.keyboard.press("Escape");
    const hits = await p.evaluate(() => { const x = document.getElementById("bk-from-x").getBoundingClientRect(); let n = 0; for (let i = 1; i < 12; i++) for (let j = 1; j < 12; j++) { const e = document.elementFromPoint(x.left + (i * x.width) / 12, x.top + (j * x.height) / 12); if (e && e.closest(".bk-swap")) n++; } return n; });
    assert.equal(hits, 0, `${hits} probe points of the clear button land on the swap button`);
    const [x, y] = await p.evaluate(() => { const r = document.getElementById("bk-from-x").getBoundingClientRect(); return [r.left + r.width / 2, r.bottom - 4]; });
    await p.touchscreen.tap(x, y);
    assert.deepEqual([await p.inputValue("#bk-from"), await p.inputValue("#bk-to")], ["", "350 5th Ave"]);
    await p.close();
  });
  await ctx.close();
}

const GOLD_BG = ["rgb(201, 162, 39)", "rgb(184, 146, 31)", "rgb(168, 133, 28)"];
const goldSeen = (page) =>
  page.evaluate((gold) => [...document.querySelectorAll("a, button")].filter((n) => {
    const cs = getComputedStyle(n);
    if (!gold.includes(cs.backgroundColor) || cs.visibility !== "visible") return false;
    const r = n.getBoundingClientRect();
    for (let i = 1; i < 8; i++) for (let j = 1; j < 8; j++) {
      const x = r.left + (i * r.width) / 8, y = r.top + (j * r.height) / 8;
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
      const e = document.elementFromPoint(x, y);
      if (e && n.contains(e)) return true;
    }
    return false;
  }).map((n) => n.id || n.className), GOLD_BG);
for (const [width, height] of [[390, 844], [768, 1024], [1024, 768], [1440, 900]]) {
  const ctx = await context(P, { viewport: { width, height } });
  await check(`B67 at ${width} by ${height}, one gold button is in view at every scroll position around the in-page button in steps 2 and 3, and the bar comes back once the button has left${width < 1024 ? " in step 2 while step 3 has no bar (owner request 4)" : ""} (AV-03, AI-5)`, async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    for (const [step, id] of [["options", "bk-next"], ["details", "bk-submit"]]) {
      if (step === "details") { await next(p); await priced(p); }
      const m = await p.evaluate((i) => { const r = document.getElementById(i).getBoundingClientRect(); return { top: r.top + scrollY, bottom: r.bottom + scrollY, hh: document.querySelector(".site-header").getBoundingClientRect().bottom, max: document.documentElement.scrollHeight - innerHeight }; }, id);
      const marks = [m.bottom - m.hh, m.top - height].filter((x) => x > -40 && x < m.max + 40);
      for (const mark of marks) for (let k = -6; k <= 6; k++) {
        const y = Math.max(0, Math.min(m.max, Math.round(mark + k * 8)));
        await p.evaluate((t) => scrollTo(0, t), y);
        await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        await p.waitForTimeout(60);
        const g = await goldSeen(p);
        assert.ok(g.length <= 1, `${step} at scroll ${y}: ${g.join(", ")}`);
        if (step === "details" && width < 1024) assert.equal(await p.evaluate(() => getComputedStyle(document.getElementById("bk-bar")).display), "none", `details at scroll ${y}: no bar on the details step below 1024 (owner request 4)`);
        else if (Math.abs(k) === 6 && !(await p.evaluate((i) => { const r = document.getElementById(i).getBoundingClientRect(); const h = document.querySelector(".site-header").getBoundingClientRect().bottom; return r.bottom > h && r.top < innerHeight; }, id))) assert.equal(g.length, 1, `${step} at scroll ${y}: the bar is back while the in-page button is out of view`);
      }
    }
    await p.close();
  });
  await ctx.close();
}

{
  const ctx = await context(G, { viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(() => { for (const k of ["role", "ariaAutoComplete", "ariaBusy", "ariaCurrent", "ariaDisabled", "ariaExpanded", "ariaHidden", "ariaInvalid", "ariaLabel", "ariaModal", "ariaSelected"]) delete Element.prototype[k]; });
  await check("B68 where the browser has no ARIA reflection (Firefox before 119), the combobox, the swap button, the passenger stepper, the header Book a car link and the busy state still write their attributes, and /contact marks a missing field (AI-6)", async () => {
    const p = await open(ctx, G, "/book");
    assert.equal(await p.evaluate(() => "ariaExpanded" in document.body), true, "the shim defines the reflection properties");
    assert.deepEqual(await p.evaluate(() => ["role", "aria-autocomplete", "aria-expanded"].map((a) => document.getElementById("bk-from").getAttribute(a))), ["combobox", "list", "false"]);
    await type(p, "from", "jfk");
    await p.waitForSelector("#bk-from-list [role=option]");
    assert.equal(await p.getAttribute("#bk-from", "aria-expanded"), "true");
    await p.keyboard.press("Escape");
    await trip(p);
    assert.equal(await p.getAttribute(".bk-swap", "aria-label"), "Swap pickup and drop-off");
    await view(p);
    await priced(p);
    assert.deepEqual(await p.evaluate(() => [document.querySelector(".bk-stepper button").getAttribute("aria-disabled"), document.querySelector(".site-header__desk .btn").getAttribute("aria-current")]), ["true", "page"]);
    await p.route("**/api/book", async (r) => { await new Promise((z) => setTimeout(z, 800)); await r.continue(); });
    await p.click('label[for="bk-c-premium"]');
    await p.waitForFunction(() => document.getElementById("price-total").getAttribute("aria-busy") === "true");
    await priced(p);
    await p.unroute("**/api/book");
    assert.deepEqual(p.errors, []);
    await p.goto(`${G.base}/contact`, { waitUntil: "load" });
    await p.click('#main form button[type="submit"]');
    assert.equal(await p.getAttribute("#f-name", "aria-invalid"), "true");
    await p.close();
  });
  await ctx.close();
}

for (const width of [390, 1440]) {
  const ctx = await context(P, { viewport: { width, height: width < 1024 ? 844 : 900 } });
  await check(`B69 at ${width}, a total that waits for a new price stays at 4.5 to 1 or more against its background (AI-4)`, async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    await next(p);
    await priced(p);
    const measure = () => p.evaluate(() => {
      const rgb = (c) => c.match(/[\d.]+/g).map(Number);
      const lum = ([r, g, b]) => [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
      return ["price-total", "bk-tot-v", "bk-bar-total"].map((id) => document.getElementById(id)).filter((t) => t && t.getClientRects().length && t.getAttribute("aria-busy") === "true").flatMap((t) => [t, ...t.querySelectorAll("*")].filter((x) => [...x.childNodes].some((c) => c.nodeType === 3 && c.nodeValue.trim()) && x.getClientRects().length).map((e) => {
        let o = 1, n = e;
        for (; n && n !== document.documentElement; n = n.parentElement) o *= Number(getComputedStyle(n).opacity);
        let b = e, bg;
        for (; b; b = b.parentElement) { const c = getComputedStyle(b).backgroundColor; if (c !== "rgba(0, 0, 0, 0)" && c !== "transparent") { bg = rgb(c).slice(0, 3); break; } }
        bg = bg || [255, 255, 255];
        const fg = rgb(getComputedStyle(e).color).slice(0, 3).map((v, i) => v * o + bg[i] * (1 - o));
        const [a, c] = [lum(fg), lum(bg)].sort((x, y) => y - x);
        return [`${t.id} ${e.tagName.toLowerCase()}`, Math.round(((a + 0.05) / (c + 0.05)) * 100) / 100];
      }));
    });
    await p.route("**/api/book", async (r) => { await new Promise((z) => setTimeout(z, 1500)); await r.continue(); });
    await p.click("#bk-back");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
    await priced(p);
    await p.evaluate(() => scrollTo(0, 0));
    await p.waitForTimeout(150);
    await p.evaluate(() => document.getElementById("bk-c-premium").click());
    await p.waitForFunction(() => document.getElementById("price-total").getAttribute("aria-busy") === "true");
    const two = await measure();
    if (width < 1024) assert.ok(two.some(([id]) => id.startsWith("bk-bar-total")), JSON.stringify(two));
    await priced(p);
    await p.evaluate(() => document.getElementById("bk-c-suv").click());
    await priced(p);
    await next(p);
    await priced(p);
    await p.evaluate(() => scrollTo(0, 0));
    await p.waitForTimeout(150);
    await p.evaluate(() => { const s = document.getElementById("bk-pax"); s.value = "2"; s.dispatchEvent(new Event("change", { bubbles: true })); });
    await p.waitForFunction(() => document.getElementById("price-total").getAttribute("aria-busy") === "true");
    const ratios = await measure();
    assert.ok(ratios.length >= 1, "no busy total on screen");
    if (width < 1024) assert.ok(ratios.some(([id]) => id.startsWith("price-total")) && !ratios.some(([id]) => id.startsWith("bk-bar-total") || id.startsWith("bk-tot-v")), JSON.stringify(ratios));
    for (const [id, r] of [...two, ...ratios]) assert.ok(r >= 4.5, `${id} ${r}:1`);
    await p.unroute("**/api/book");
    await p.close();
  });
  await ctx.close();
}

for (const width of [320, 390, 1024, 1440]) {
  const ctx = await context(P, { viewport: { width, height: width < 1024 ? 844 : 900 } });
  await check(`B70 at ${width}, the new tab icons of the consent and policy links stay on the line of their last word (AI-7)`, async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    for (const step of ["options", "details"]) {
      if (step === "details") { await next(p); await priced(p); }
      const off = await p.evaluate(() => [...document.querySelectorAll("#bk-consent a, #bk-policy a")].filter((a) => a.getClientRects().length).map((a) => {
        const t = [...a.childNodes].filter((n) => n.nodeType === 3).pop();
        const rg = document.createRange();
        rg.setStart(t, t.length - 1);
        rg.setEnd(t, t.length);
        const last = rg.getBoundingClientRect(), icon = a.querySelector("svg").getBoundingClientRect();
        return [a.textContent.trim().slice(0, 30), Math.round(Math.abs(icon.top + icon.height / 2 - (last.top + last.height / 2)))];
      }).filter(([, d]) => d > 6));
      assert.deepEqual(off, [], step);
    }
    await p.close();
  });
  await ctx.close();
}

const IND = (id) => {
  const g = document.getElementById(id), f = g && g.querySelector("label"), i = g && g.querySelector(":checked");
  if (!f || !i) return null;
  const l = i.parentNode, s = getComputedStyle(f, "::before"), m = new DOMMatrixReadOnly(s.transform === "none" ? undefined : s.transform), fr = f.getBoundingClientRect(), lr = l.getBoundingClientRect();
  return { on: g.classList.contains("bk-ix"), x: fr.left + f.clientLeft + parseFloat(s.left) + m.m41, y: fr.top + f.clientTop + parseFloat(s.top) + m.m42, w: parseFloat(s.width), h: parseFloat(s.height), lx: lr.left, ly: lr.top, lw: lr.width, lh: lr.height, bg: s.backgroundColor, label: getComputedStyle(l).backgroundColor, dur: s.transitionDuration, text: l.textContent };
};
const TILE = (id) => {
  const g = document.getElementById(id), ls = [...g.querySelectorAll(":scope>label")];
  return { mark: g.classList.contains("bk-ix") || g.classList.contains("bk-iz") || ls.some((l) => getComputedStyle(l, "::before").content !== "none"), tiles: ls.map((l) => { const c = getComputedStyle(l), a = getComputedStyle(l, "::after").opacity, f = l.querySelector("span"); return { text: l.textContent, checked: !!l.querySelector(":checked"), chosen: c.backgroundColor === "rgb(246, 239, 223)" && /^rgb\(168, 133, 28\) 0px 0px 0px 2px inset$/.test(c.boxShadow) && a === "1" && !f && c.fontWeight === "600", rest: (id === "bk-tip-opts" ? c.backgroundColor === "rgb(255, 255, 255)" && /^rgb\(233, 221, 191\) 0px 0px 0px 1px inset$/.test(c.boxShadow) : c.backgroundColor === "rgb(251, 248, 242)" && /^rgb\(230, 223, 210\) 0px 0px 0px 1px inset$/.test(c.boxShadow)) && a === "0" && !f && c.fontWeight === "600" }; }) };
};
const oneChosen = (t, text) => !t.mark && t.tiles.filter((x) => x.chosen).map((x) => x.text).join() === text && t.tiles.every((x) => (x.text === text ? x.checked && x.chosen && !x.rest : !x.checked && x.rest && !x.chosen));
const near = (r) => r && Math.max(Math.abs(r.x - r.lx), Math.abs(r.y - r.ly), Math.abs(r.w - r.lw), Math.abs(r.h - r.lh)) <= 1;
const ENGINES = [["chromium", browser]];
for (const [name, type] of [["webkit", webkit], ["firefox", firefox]]) {
  const b = await type.launch().catch(() => null);
  if (b) ENGINES.push([name, b]);
  else console.log(`  ..   ${name} is not installed here, B71 and B72 run in Chromium only`);
}
async function engineContext(b, server, options) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, ...options });
  await ctx.route((url) => !url.href.startsWith(server.base), (route) => route.fulfill({ status: 204, body: "" }));
  return ctx;
}
for (const [name, b] of ENGINES) {
  for (const [path, width] of [["/services", 1440], ["/", 1440], ["/book", 1440], ["/services", 390]]) {
    const ctx = await engineContext(b, G, { viewport: { width, height: width < 1024 ? 844 : 900 }, reducedMotion: "no-preference" });
    await check(`B71 ${name} ${path} at ${width}: the checked label marks the choice until the first press, then one gold indicator slides from Return to By the hour and back to One way, the radios and the keyboard work as before`, async () => {
      const p = await open(ctx, G, path);
      await p.waitForTimeout(300);
      const idle = await p.evaluate(IND, "bk-mode");
      assert.ok(idle && !idle.on && !/^rgba\(0, 0, 0, 0\)$/.test(idle.label) && idle.text === "Return", JSON.stringify(idle));
      await p.evaluate(`window.__ind = ${IND}`);
      await p.dispatchEvent('label[for="bk-return"]', "pointerdown");
      await p.waitForTimeout(50);
      const a = await p.evaluate(IND, "bk-mode");
      assert.ok(a && a.on && near(a) && /^rgba\(0, 0, 0, 0\)$/.test(a.label) && a.text === "Return", JSON.stringify(a));
      await p.click('label[for="bk-hour"]');
      const mid = await (await p.waitForFunction((x) => { const r = window.__ind("bk-mode"); return r && r.x > x + 2 && r; }, a.x, { polling: "raf", timeout: 2000 })).jsonValue();
      await p.waitForTimeout(400);
      const z = await p.evaluate(IND, "bk-mode");
      assert.ok(near(z) && z.text === "By the hour" && mid.x > a.x + 2 && mid.x < z.x - 2, JSON.stringify({ a: a.x, mid: mid.x, z }));
      await p.focus("#bk-hour");
      await p.keyboard.press("ArrowLeft");
      await p.waitForTimeout(400);
      const back = await p.evaluate(IND, "bk-mode");
      assert.ok(near(back) && back.text === "One way" && (await p.isChecked("#bk-one")), JSON.stringify(back));
      assert.deepEqual(await p.$$eval("#bk-mode input", (i) => i.map((x) => [x.type, x.name, x.value, x.labels[0].textContent])), [["radio", "trip_type", "return", "Return"], ["radio", "trip_type", "one", "One way"], ["radio", "trip_type", "hour", "By the hour"]]);
      assert.deepEqual(p.errors, []);
      await p.close();
    });
    await ctx.close();
  }
  {
    const ctx = await engineContext(b, G, { reducedMotion: "reduce" });
    await check(`B71 ${name} reduced motion: the indicator lands on the new option at once`, async () => {
      const p = await open(ctx, G, "/services");
      await p.waitForTimeout(300);
      await p.click('label[for="bk-hour"]');
      await p.waitForTimeout(30);
      const z = await p.evaluate(IND, "bk-mode");
      assert.ok(near(z) && z.text === "By the hour" && z.dur.split(",").every((d) => parseFloat(d) <= 0.001), JSON.stringify(z));
      await p.close();
    });
    await ctx.close();
  }
  {
    const ctx = await engineContext(b, G, { reducedMotion: "no-preference" });
    await check(`B71 ${name} How should we contact you on step 2 moves the indicator to the new choice, and the tip choices in their dialog keep no sliding indicator: nothing looks chosen before the first choice, then the chosen look, a gold edge, a light gold fill and the check badge, moves from 15% to Custom amount`, async () => {
      const p = await open(ctx, G, "/book");
      await trip(p);
      await view(p);
      await priced(p);
      await next(p);
      await priced(p);
      await p.dispatchEvent("#bk-reach-opts label", "pointerdown");
      await p.waitForTimeout(50);
      const a = await p.evaluate(IND, "bk-reach-opts");
      assert.ok(a && a.on && near(a), `bk-reach-opts ${JSON.stringify(a)}`);
      await p.click('label[for="bk-reach-wa"]');
      await p.waitForTimeout(450);
      const z = await p.evaluate(IND, "bk-reach-opts");
      assert.ok(near(z) && z.text !== a.text && z.text === "WhatsApp", `bk-reach-opts ${JSON.stringify(z)}`);
      await details(p);
      await p.click("#bk-submit");
      await p.waitForSelector("#bk-tipd[open]");
      await p.dispatchEvent("#bk-tip label", "pointerdown");
      await p.waitForTimeout(50);
      const none = await p.evaluate(TILE, "bk-tip");
      assert.ok(!none.mark && none.tiles.every((x) => x.rest && !x.chosen && !x.checked), `nothing is chosen in the dialog and no indicator is drawn: ${JSON.stringify(none)}`);
      await p.click('label[for="bk-t-15"]');
      await p.waitForTimeout(450);
      const t15 = await p.evaluate(TILE, "bk-tip");
      assert.ok(oneChosen(t15, "15%"), `15% ${JSON.stringify(t15)}`);
      await p.click("#bk-tip label:last-child");
      await p.waitForTimeout(450);
      const tc = await p.evaluate(TILE, "bk-tip");
      assert.ok(oneChosen(tc, "Custom amount"), `Custom amount ${JSON.stringify(tc)}`);
      await p.close();
    });
    await ctx.close();
  }
  {
    const ctx = await engineContext(b, G, { reducedMotion: "no-preference" });
    await check(`B71 ${name} the tip choices on step 1 keep no sliding indicator: nothing looks chosen before the first choice, then the chosen look, a gold edge, a light gold fill and the check badge, moves from 15% to Custom amount`, async () => {
      const p = await open(ctx, G, "/book");
      await trip(p);
      await view(p);
      await priced(p);
      await p.dispatchEvent("#bk-tip-opts label", "pointerdown");
      await p.waitForTimeout(50);
      const none = await p.evaluate(TILE, "bk-tip-opts");
      assert.ok(!none.mark && none.tiles.every((x) => x.rest && !x.chosen && !x.checked), `nothing is chosen on step 1 and no indicator is drawn: ${JSON.stringify(none)}`);
      await p.click('label[for="bk-ti-15"]');
      await p.waitForTimeout(450);
      const a = await p.evaluate(TILE, "bk-tip-opts");
      assert.ok(oneChosen(a, "15%"), JSON.stringify(a));
      await p.click("#bk-tip-opts label:last-child");
      await p.waitForTimeout(450);
      const z = await p.evaluate(TILE, "bk-tip-opts");
      assert.ok(oneChosen(z, "Custom amount"), JSON.stringify(z));
      await p.close();
    });
    await ctx.close();
  }
}
{
  const ctx = await context(G, { viewport: { width: 1440, height: 900 }, forcedColors: "active", reducedMotion: "no-preference" });
  await check("B71 forced colors: the moving indicator is drawn in Highlight and the selected text in HighlightText", async () => {
    const p = await open(ctx, G, "/services");
    await p.waitForTimeout(300);
    await p.click('label[for="bk-hour"]');
    await p.waitForTimeout(450);
    const r = await p.evaluate(IND, "bk-mode");
    const [hl, ht, txt] = await p.evaluate(() => { const t = document.createElement("i"); t.style.cssText = "background:Highlight;color:HighlightText;forced-color-adjust:none"; document.body.append(t); const c = getComputedStyle(t); return [c.backgroundColor, c.color, getComputedStyle(document.querySelector('label[for="bk-hour"]')).color]; });
    assert.ok(near(r) && r.bg === hl && txt === ht, JSON.stringify([r, hl, ht, txt]));
    await p.close();
  });
  await ctx.close();
}
const BAR = () => {
  const S = document.getElementById("bk-search");
  const vis = (e) => { if (!e) return false; const cs = getComputedStyle(e); if (cs.display === "none" || cs.visibility === "hidden" || +cs.opacity === 0 || e.closest("[hidden]")) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const atoms = [], add = (g, k, r) => r.right - r.left > 0.5 && r.bottom - r.top > 0.5 && atoms.push({ g, k, l: r.left, t: r.top, r: r.right, b: r.bottom });
  for (const f of S.querySelectorAll(".field")) {
    if (!vis(f)) continue;
    for (const l of f.querySelectorAll(":scope>label")) if (vis(l)) add(f.id, "label", l.getBoundingClientRect());
    for (const c of f.querySelectorAll(":scope>input:not([type=hidden]), :scope>select, :scope>.bk-pick")) {
      if (!vis(c)) continue;
      const r = c.getBoundingClientRect();
      add(f.id, "control", r);
      add(f.id, "underline", { left: r.left, top: r.bottom - 1.5, right: r.right, bottom: r.bottom + 0.5 });
    }
    const cs = getComputedStyle(f), fr = f.getBoundingClientRect();
    if (parseFloat(cs.borderLeftWidth)) add(f.id, "divider", { left: fr.left - 0.5, top: fr.top, right: fr.left + 1.5, bottom: fr.bottom });
    if (parseFloat(cs.borderRightWidth)) add(f.id, "divider", { left: fr.right - 1.5, top: fr.top, right: fr.right + 0.5, bottom: fr.bottom });
  }
  const texts = (root, g) => {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n; (n = w.nextNode()); ) if (n.textContent.trim() && vis(n.parentElement)) { const rg = document.createRange(); rg.selectNodeContents(n); for (const r of rg.getClientRects()) add(g, "text", r); }
    for (const x of root.querySelectorAll("button, .btn, .bk-flc")) if (vis(x)) add(g, "box", x.getBoundingClientRect());
  };
  for (const id of ["bk-flight-status", "bk-rflight-status", "bk-time-h", "bk-adds", "bk-view"]) { const e = document.getElementById(id); if (vis(e)) texts(e, id); }
  for (const e of S.querySelectorAll(".bk-e.is-on, .field__hint")) if (vis(e) && !["bk-flight-status", "bk-rflight-status", "bk-time-h"].includes(e.id)) texts(e, (e.closest(".field") || {}).id || e.id);
  const inside = atoms.length;
  for (const e of document.querySelectorAll("#bk-assure, .banner .lede, .hero__tags")) if (vis(e)) texts(e, "below");
  const bad = [], gr = S.getBoundingClientRect();
  for (let i = 0; i < atoms.length; i++) for (let j = i + 1; j < atoms.length; j++) {
    const a = atoms[i], b = atoms[j];
    if (a.g === b.g || (a.k === "control" && b.k === "control") || (a.g === "below" && b.g === "below")) continue;
    if (Math.min(a.r, b.r) - Math.max(a.l, b.l) > 0.5 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 0.5) bad.push(`${a.g} ${a.k} x ${b.g} ${b.k}`);
  }
  for (const a of atoms.slice(0, inside)) if (a.b > gr.bottom + 0.5 || a.t < gr.top - 0.5) bad.push(`${a.g} ${a.k} outside the bar`);
  return [...new Set(bad)];
};
const STATES = {
  airport: async (p) => { if (!(await p.inputValue("#bk-from"))) await place(p, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4"); },
  found: async (p) => { await STATES.airport(p); await p.fill("#bk-flight", "EK201"); await p.waitForTimeout(1500); },
  missing: async (p) => { await STATES.airport(p); await p.fill("#bk-flight", "DL1234"); await p.waitForTimeout(1500); },
  cleared: async (p) => { await STATES.found(p); await p.fill("#bk-flight", ""); await p.waitForTimeout(700); },
  hourly: async (p) => { await p.click('label[for="bk-hour"]'); await STATES.airport(p); },
  "return flight": async (p) => { await p.fill("#bk-from", ""); await place(p, "from", "350 5th Ave, New York, NY 10118"); await place(p, "to", "jfk t4", "John F. Kennedy (JFK), Terminal 4"); await p.keyboard.press("Escape"); await addReturn(p); await p.fill("#bk-rflight", "EK201"); await p.waitForTimeout(1500); },
  "inside the hour": async (p) => { await STATES.found(p); await pickDate(p, "#bk-date-btn", inWindow().date); const v = await p.$$eval("#bk-time option:not([disabled])", (o) => o.map((x) => x.value).filter(Boolean)); await setTime(p, v[0]); },
  "inside the hour, no airport": async (p) => { await p.fill("#bk-from", ""); await place(p, "from", "350 5th Ave, New York, NY 10118"); await pickDate(p, "#bk-date-btn", inWindow().date); const v = await p.$$eval("#bk-time option:not([disabled])", (o) => o.map((x) => x.value).filter(Boolean)); await setTime(p, v[0]); },
  "missing fields": async (p) => { await STATES.airport(p); await p.keyboard.press("Escape"); await p.click("#bk-view"); await p.waitForTimeout(400); },
};
for (const [name, b] of ENGINES) {
  const plan = name === "chromium" ? [["/services", [768, 1024, 1180, 1280, 1440, 1920]], ["/book", [768, 1024, 1280, 1440]], ["/", [1024, 1440]], ["/locations/jfk-airport", [1024, 1440]]] : [["/services", [1024, 1440]], ["/book", [1440]]];
  for (const [path, widths] of plan) for (const width of widths) {
    const ctx = await engineContext(b, G, { viewport: { width, height: width < 1024 ? 1024 : 900 }, reducedMotion: "reduce" });
    await check(`B72 ${name} ${path} at ${width}: the flight field, its status, the return flight and the 30 minute line never cover a label, input, underline or divider, and stay inside the bar`, async () => {
      const found = [];
      for (const [state, set] of Object.entries(STATES)) {
        if (state.startsWith("return") && path === "/locations/jfk-airport") continue;
        const p = await open(ctx, G, path);
        await set(p);
        await p.keyboard.press("Escape");
        await p.mouse.click(2, 2);
        await p.waitForTimeout(200);
        for (const x of await p.evaluate(BAR)) found.push(`${state}: ${x}`);
        await p.close();
      }
      assert.deepEqual(found, []);
    });
    await ctx.close();
  }
}
for (const [name, b] of ENGINES) {
  const ctx = await engineContext(b, P, { viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  for (const path of ["/book", "/", "/locations/manhattan"]) {
    await check(`B73 ${name} ${path} at 1440: the calendar's next and previous month buttons keep it open, and a day of the next month can be picked`, async () => {
      const p = await open(ctx, P, path);
      const cal = async (sel) => {
        await p.click(sel);
        await p.waitForTimeout(300);
        return p.evaluate(() => [!document.getElementById("bk-cal").hidden, document.querySelector("#bk-cal .bk-cal__month").textContent]);
      };
      const [shown, month] = await cal("#bk-date-btn");
      assert.equal(shown, true);
      const [afterNext, nextMonth] = await cal('#bk-cal .bk-cal__nav[data-dir="1"]');
      assert.deepEqual([afterNext, nextMonth === month], [true, false]);
      assert.deepEqual(await cal('#bk-cal .bk-cal__nav[data-dir="-1"]'), [true, month]);
      assert.deepEqual(await cal('#bk-cal .bk-cal__nav[data-dir="1"]'), [true, nextMonth]);
      const day = await p.getAttribute('#bk-cal [data-day$="-10"]', "data-day");
      await p.click(`#bk-cal [data-day="${day}"]`);
      assert.deepEqual([await p.inputValue("#bk-date"), await p.isHidden("#bk-cal")], [day, true]);
      assert.deepEqual(p.errors, []);
      await p.close();
    });
  }
  await ctx.close();
}
for (const [name, b] of ENGINES) {
  for (const width of [1440, 390]) {
    const ctx = await engineContext(b, P, { viewport: { width, height: width < 1024 ? 844 : 900 }, reducedMotion: "no-preference" });
    await check(`B74 ${name} at ${width} with motion on: a double click on Book your ride or Book and pay online lands on the next step heading, a double click on Change the date opens the calendar on a day`, async () => {
      const dbl = async (p, sel, want) => {
        await p.waitForFunction((s) => { const e = document.querySelector(s), r = e && e.getBoundingClientRect(); return r && r.width > 0 && !document.getAnimations().some((a) => /^::view-transition/.test((a.effect && a.effect.pseudoElement) || "")) && e.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); }, sel, { timeout: 5000 });
        const r = await p.locator(sel).boundingBox();
        await p.mouse.dblclick(r.x + r.width / 2, r.y + r.height / 2);
        await p.waitForFunction(([s, f]) => { const a = document.activeElement; return document.getElementById("book-form").dataset.step === s && (a.dataset.day ? "day" : a.id || a.tagName) === f; }, want, { timeout: 5000 }).catch(() => {});
        await p.waitForTimeout(500);
        return p.evaluate(() => [document.getElementById("book-form").dataset.step, document.activeElement.dataset.day ? "day" : document.activeElement.id || document.activeElement.tagName]);
      };
      const p = await open(ctx, P, "/book");
      await trip(p);
      await p.waitForTimeout(300);
      assert.deepEqual(await dbl(p, "#bk-view", ["options", "bk-opt-h"]), ["options", "bk-opt-h"]);
      await priced(p);
      if (width >= 1024) {
        await p.locator("#bk-next").scrollIntoViewIfNeeded();
        await p.waitForTimeout(300);
      }
      assert.deepEqual(await dbl(p, width >= 1024 ? "#bk-next" : "#bk-bar-go", ["details", "bk-det-h"]), ["details", "bk-det-h"]);
      await p.close();
      const q = await open(ctx, P, "/book");
      await stepTwo(q, { date: new Date(Date.now() + 400 * 864e5).toISOString().slice(0, 10) });
      await q.waitForSelector("#q-fix", { state: "visible" });
      await q.waitForTimeout(1200);
      await q.locator("#q-fix").scrollIntoViewIfNeeded();
      await q.waitForTimeout(300);
      assert.deepEqual(await dbl(q, "#q-fix", ["search", "day"]), ["search", "day"]);
      assert.equal(await q.isVisible("#bk-cal"), true);
      await q.close();
    });
    await ctx.close();
  }
}
{
  const ctx = await context(P, { viewport: { width: 1440, height: 900 } });
  await check("B75 the clock-change hour is disabled with its reason on both change days, and the hour after it stays bookable", async () => {
    const sunday = (y, m, n) => { const d = new Date(Date.UTC(y, m, 1)); d.setUTCDate(1 + ((7 - d.getUTCDay()) % 7) + 7 * (n - 1)); return d.toISOString().slice(0, 10); };
    const next = (m, n) => { const y = +nyDate(0).slice(0, 4); const a = sunday(y, m, n); return a > nyDate(2) ? a : sunday(y + 1, m, n); };
    for (const [day, hour, after] of [[next(10, 1), "01", "02:00"], [next(2, 2), "02", "03:00"]]) {
      const p = await open(ctx, P, "/book");
      await trip(p, { date: day, time: after });
      const slots = await p.$$eval("#bk-time option", (o, h) => o.filter((x) => x.value.startsWith(h + ":")).map((x) => x.disabled), hour);
      assert.deepEqual(slots, Array(6).fill(true), day);
      assert.equal(await p.textContent("#bk-time-h"), "The clocks change that night. Pickups in that hour can't be booked online.");
      assert.equal(await p.inputValue("#bk-time"), after);
      assert.deepEqual(p.errors, []);
      await p.close();
    }
  });
  await check("B76 a picked terminal shows a short label that fits the box, left to right, with the same place, focused or not", async () => {
    for (const [path, width, typed, label, short, id] of [["/book", 1440, "jfk t4", "John F. Kennedy (JFK), Terminal 4", "JFK Terminal 4", "jfk-t4"], ["/", 1024, "lga terminal b", "LaGuardia (LGA), Terminal B", "LGA Terminal B", "lga-tb"], ["/book", 390, "ewr terminal a", "Newark Liberty (EWR), Terminal A", "EWR Terminal A", "ewr-ta"]]) {
      const p = await open(ctx, P, path);
      await p.setViewportSize({ width, height: 900 });
      await place(p, "from", typed, label);
      await p.keyboard.press("Escape");
      await p.mouse.click(2, 2);
      const look = () => p.$eval("#bk-from", (i) => [i.value, document.getElementById("bk-from-id").value, getComputedStyle(i).direction, i.scrollWidth <= i.clientWidth]);
      assert.deepEqual(await look(), [short, id, "ltr", true], `${path} at ${width}`);
      await p.focus("#bk-from");
      assert.deepEqual(await look(), [short, id, "ltr", true], `${path} at ${width}, focused`);
      await p.close();
    }
  });
  await ctx.close();
  const nojs = await context(P, { viewport: { width: 390, height: 844 }, javaScriptEnabled: false });
  await check("B77 without javascript a short-notice answer leads with Email to reserve in gold, then WhatsApp, with no pay button", async () => {
    const p = await open(nojs, P, "/book");
    await p.fill("#bk-from", "John F. Kennedy (JFK), Terminal 4");
    await p.fill("#bk-to", "350 5th Ave, New York, NY 10118");
    const t = inWindow();
    await p.fill("#bk-date", t.date);
    await setTime(p, t.time);
    for (const [k, v] of Object.entries(ME)) await p.fill(`#bk-${k}`, v);
    await Promise.all([p.waitForURL(/#q-short-notice$/), payTip(p)]);
    const shown = await p.evaluate(() => [...document.querySelectorAll("#bk-submit, #q-mail, #q-wa")].filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== "hidden").sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map((e) => [e.id, getComputedStyle(e).backgroundColor]));
    assert.deepEqual(shown.map((x) => x[0]), ["q-mail", "q-wa"]);
    assert.notEqual(shown[0][1], shown[1][1], "Email to reserve is the gold one");
    assert.equal(await p.isVisible("#bk-next3"), false);
    await p.close();
  });
  await nojs.close();
}
const SWAP_HINTS = () => {
  const s = document.querySelector("#bk-to-f > .bk-swap").getBoundingClientRect(), bad = [];
  for (const h of document.querySelectorAll("#bk-search .field__hint")) {
    if (!h.getClientRects().length || getComputedStyle(h).visibility === "hidden") continue;
    const rg = document.createRange();
    rg.selectNodeContents(h);
    for (const r of rg.getClientRects()) if (Math.min(r.right, s.right) - Math.max(r.left, s.left) > 0.5 && Math.min(r.bottom, s.bottom) - Math.max(r.top, s.top) > 0.5) bad.push(`${h.id}: "${h.textContent.trim().slice(0, 40)}" ends at ${Math.round(r.right)}, the swap starts at ${Math.round(s.left)}`);
  }
  return bad;
};
for (const [name, b] of ENGINES) {
  await check(`B78 ${name} below 55rem: the pickup and stop hints and errors never run under the swap button, 320 to 430 wide`, async () => {
    const found = [];
    for (const width of [320, 360, 375, 390, 414, 430]) {
      const ctx = await engineContext(b, G, { viewport: { width, height: 844 }, reducedMotion: "reduce" });
      for (const stop of [false, true]) {
        const p = await open(ctx, G, "/book");
        for (const [end, text] of [["from", "Some Hotel Name"], ...(stop ? [["stop1", "Another Hotel"]] : []), ["to", "Another Place"]]) {
          if (end === "stop1") await p.click("#bk-addstop");
          await type(p, end, text);
          await p.waitForTimeout(1000);
          await p.keyboard.press("Escape");
        }
        await blank(p);
        await p.click("#bk-view");
        await p.waitForSelector(stop ? "#bk-stop1-f .bk-e.is-on" : "#e-from-zip.is-on");
        for (const x of await p.evaluate(SWAP_HINTS)) found.push(`${width}${stop ? " with a stop" : ""}: ${x}`);
        await p.close();
      }
      await ctx.close();
    }
    assert.deepEqual(found, []);
  });
}
for (const [name, b] of ENGINES) {
  for (const width of [1440, 390]) {
    const ctx = await engineContext(b, P, { viewport: { width, height: width < 1024 ? 844 : 900 }, reducedMotion: "reduce" });
    await check(`B79 ${name} at ${width}: Continue pressed in the same moment as a pickup change on step 1 reprices first and opens step 2 with the new total, which the pay press then pays with the tip chosen in its dialog`, async () => {
      const p = await open(ctx, P, "/book");
      const posts = [];
      p.on("request", (r) => r.url().endsWith("/api/book") && r.method() === "POST" && posts.push(JSON.parse(r.postData() || "{}")));
      await trip(p);
      await view(p);
      await priced(p);
      const before = posts.length, want = cash(TOTAL + MEET_AND_GREET), paid = cash(TOTAL + MEET_AND_GREET + percentCents(FARE, "20"));
      await p.evaluate(() => { document.querySelector('label[for="bk-meet"]').click(); document.getElementById("bk-next").click(); });
      await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
      await priced(p);
      assert.deepEqual([posts.slice(before).map((x) => [x.action, x.meet, x.tip]), new URL(p.url()).pathname, await p.$eval("#price-total", (x) => (x.firstChild || {}).textContent)], [[["quote", "1", undefined]], "/book", want]);
      await details(p);
      await Promise.all([p.waitForURL(/\/booking-confirmed/), payTip(p, "20")]);
      await p.waitForFunction(() => /\d/.test(document.getElementById("cf-total").textContent));
      assert.deepEqual([await p.textContent("#cf-total"), posts.slice(before).map((x) => [x.action, x.meet, x.tip])], [paid, [["quote", "1", undefined], ["pay", "1", "20"]]]);
      assert.deepEqual(p.errors, []);
      await p.close();
    });
    await ctx.close();
  }
}
const PLACEHOLDER_FIT = (ids) => ids.map((id) => {
  const i = document.getElementById(id);
  if (!i || !i.getClientRects().length) return [id, "hidden"];
  const s = getComputedStyle(i), ps = getComputedStyle(i, "::placeholder"), sp = document.createElement("span");
  sp.textContent = i.placeholder;
  Object.assign(sp.style, { font: ps.font, letterSpacing: ps.letterSpacing, whiteSpace: "pre", position: "absolute" });
  document.body.append(sp);
  const need = sp.getBoundingClientRect().width, r = i.getBoundingClientRect();
  sp.remove();
  return [id, Math.round(need * 10) / 10, Math.round((r.width - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight) - parseFloat(s.borderLeftWidth) - parseFloat(s.borderRightWidth)) * 10) / 10, ps.fontSize];
});
for (const [name, b] of ENGINES) {
  await check(`B80 ${name}: the Stop 1 and Stop 2 placeholder fits its box from 320 to 430 wide with a pickup set, 14px below 360 and 16px from 360`, async () => {
    const bad = [];
    for (const width of [320, 336, 344, 360, 375, 390, 430]) {
      const ctx = await engineContext(b, G, { viewport: { width, height: 844 }, reducedMotion: "reduce" });
      const p = await open(ctx, G, "/book");
      await p.evaluate(() => document.fonts.ready);
      await place(p, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
      await p.click("#bk-addstop");
      await p.click("#bk-addstop");
      for (const [id, need, box, size] of await p.evaluate(PLACEHOLDER_FIT, ["bk-stop1", "bk-stop2", "bk-to"])) {
        if (need === "hidden") bad.push(`${width} ${id} not shown`);
        else if (need > box) bad.push(`${width} ${id} needs ${need} px of ${box}`);
        else if (size !== (id !== "bk-to" && width < 360 ? "14px" : "16px")) bad.push(`${width} ${id} ${size}`);
      }
      await ctx.close();
    }
    assert.deepEqual(bad, []);
  });
}
{
  const ctx = await context(G, { viewport: { width: 1280, height: 800 } });
  await check("B81 every place option and the email hint button carry their visible words in their names", async () => {
    const p = await open(ctx, G, "/book");
    await type(p, "from", "jfk");
    await p.waitForTimeout(1000);
    const norm = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const rows = await p.$$eval("#bk-from-list [role=option]", (o) => o.map((x) => [x.textContent, x.getAttribute("aria-label")]));
    assert.ok(rows.filter((r) => r[1]).length >= 3, JSON.stringify(rows));
    assert.deepEqual(rows.filter(([t, l]) => l && !norm(l).includes(norm(t))), []);
    assert.ok(rows.some(([t]) => /Terminal 4 John F\. Kennedy \(JFK\)/.test(t)), JSON.stringify(rows));
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await ctx.close();
}
{
  const ctx = await context(P, { viewport: { width: 1440, height: 900 } });
  await check("B82 pay.js loads the second booking script once and never blocks rendering with it, on /book and on a full host", async () => {
    for (const path of ["/book", "/"]) {
      const p = await open(ctx, P, path);
      const r = await p.evaluate(() => performance.getEntriesByType("resource").filter((e) => /\/assets\/pay2\.[A-Za-z0-9_-]+\.js$/.test(e.name)).map((e) => [e.initiatorType, e.renderBlockingStatus]));
      assert.deepEqual([r, await p.evaluate(() => P2)], [[["script", "non-blocking"]], 1], path);
      assert.deepEqual(p.errors, []);
      await p.close();
    }
  });
  await check("B82 a press on the date button or on Book and pay online before the second script arrives runs once it does", async () => {
    let hold;
    const gate = new Promise((r) => (hold = r));
    await ctx.route(/\/assets\/pay2\.[A-Za-z0-9_-]+\.js$/, async (r) => { await gate; await r.continue(); });
    const p = await ctx.newPage();
    p.errors = [];
    p.on("pageerror", (e) => p.errors.push(e.message));
    await p.goto(`${P.base}/book`, { waitUntil: "domcontentloaded" });
    await p.waitForFunction(() => document.getElementById("book-form").classList.contains("is-js"));
    await p.click("#bk-date-btn");
    assert.deepEqual([await p.evaluate(() => P2), await p.isHidden("#bk-cal")], [0, true]);
    hold();
    await p.waitForSelector("#bk-cal [data-day]", { state: "visible" });
    assert.deepEqual([await p.getAttribute("#bk-date-btn", "aria-expanded"), p.errors], ["true", []]);
    await ctx.unroute(/\/assets\/pay2\.[A-Za-z0-9_-]+\.js$/);
    await p.close();
  });
  await check("B82 when the second script fails once it is fetched again and the calendar works", async () => {
    let n = 0;
    await ctx.route(/\/assets\/pay2\.[A-Za-z0-9_-]+\.js$/, (r) => (n++ ? r.continue() : r.fulfill({ status: 503, body: "" })));
    const p = await ctx.newPage();
    await p.goto(`${P.base}/book`, { waitUntil: "domcontentloaded" });
    await p.waitForFunction(() => P2 === 1, null, { timeout: 8000 });
    await p.click("#bk-date-btn");
    await p.waitForSelector("#bk-cal [data-day]", { state: "visible" });
    assert.equal(n, 2);
    await ctx.unroute(/\/assets\/pay2\.[A-Za-z0-9_-]+\.js$/);
    await p.close();
  });
  await check("B82 when the second script fails, the native date input and time select show at once, and a trip booked with them goes to the payment page with the first press", async () => {
    let n = 0;
    await ctx.route(/\/assets\/pay2\.[A-Za-z0-9_-]+\.js$/, (r) => (n++, r.abort()));
    const p = await open(ctx, P, "/book");
    await p.waitForFunction(() => P2 === -1 && document.getElementById("book-form").classList.contains("bk-p2off"), null, { timeout: 1500 });
    assert.deepEqual(await p.evaluate(() => ["bk-date", "bk-time", "bk-date-btn"].map((i) => getComputedStyle(document.getElementById(i)).display !== "none")), [true, true, false]);
    await place(p, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await place(p, "to", "350 5th Ave, New York, NY 10118");
    await p.fill("#bk-date", DATE);
    await setTime(p, "12:40");
    await view(p);
    await priced(p);
    await next(p);
    await details(p);
    await Promise.all([p.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/, { timeout: 8000 }), payTip(p)]);
    assert.ok(n >= 1);
    await ctx.unroute(/\/assets\/pay2\.[A-Za-z0-9_-]+\.js$/);
    await p.close();
  });
  await check("B82 when the second script hangs, the native date input and time select show 4 s in, and the script turning up after the form was used leaves them in place", async () => {
    let hold;
    const gate = new Promise((r) => (hold = r));
    await ctx.route(/\/assets\/pay2\.[A-Za-z0-9_-]+\.js$/, async (r) => { await gate; await r.continue().catch(() => {}); });
    const p = await ctx.newPage();
    p.errors = [];
    p.on("pageerror", (e) => p.errors.push(e.message));
    const t0 = Date.now();
    await p.goto(`${P.base}/book`, { waitUntil: "domcontentloaded" });
    await p.waitForFunction(() => P2 === -1 && getComputedStyle(document.getElementById("bk-date")).display !== "none", null, { timeout: 6000 });
    const after = Date.now() - t0;
    assert.ok(after >= 3500 && after < 5500, `the fallback came ${after} ms in`);
    await p.fill("#bk-date", DATE);
    hold();
    await p.waitForFunction(() => typeof pc === "function", null, { timeout: 4000 });
    assert.deepEqual(await p.evaluate(() => [P2, document.getElementById("book-form").classList.contains("bk-p2off"), document.getElementById("bk-date").value]), [-1, true, DATE]);
    assert.deepEqual(p.errors, []);
    await ctx.unroute(/\/assets\/pay2\.[A-Za-z0-9_-]+\.js$/);
    await p.close();
  });
  await ctx.close();
}
for (const [name, b] of ENGINES) {
  await check(`B83 ${name}: a reload of /book#options or #details with pay.js 400 ms late never shows step 1 or the step 1 header`, async () => {
    for (const width of [390, 1280]) {
      const ctx = await engineContext(b, P, { viewport: { width, height: width < 1024 ? 844 : 800 }, reducedMotion: "reduce" });
      const p = await open(ctx, P, "/book");
      await trip(p);
      await view(p);
      await priced(p);
      for (const hash of ["#options", "#details"]) {
        if (hash === "#details") await next(p);
        await p.route(/\/assets\/pay\.[A-Za-z0-9_-]+\.js$/, async (r) => { await new Promise((ok) => setTimeout(ok, 400)); await r.continue(); });
        await p.addInitScript(() => {
          window.__fr = [];
          const t0 = performance.now(), tick = () => {
            const f = document.getElementById("book-form"), m = document.querySelector("main"), n = document.querySelector(".site-nav");
            if (f && m && !f.classList.contains("is-js")) window.__fr.push([getComputedStyle(m).visibility, n ? getComputedStyle(n).visibility : "-"]);
            if (performance.now() - t0 < 1500) requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        });
        await p.evaluate(() => location.reload());
        await p.waitForLoadState("load");
        await p.waitForTimeout(700);
        const seen = await p.evaluate(() => window.__fr);
        assert.deepEqual(seen.filter((x) => x.includes("visible")), [], `${width} ${hash}`);
        assert.equal(await p.evaluate(() => [document.getElementById("book-form").dataset.step, getComputedStyle(document.querySelector("main")).visibility].join()), `${hash.slice(1)},visible`);
        await p.unroute(/\/assets\/pay\.[A-Za-z0-9_-]+\.js$/);
      }
      await ctx.close();
    }
  });
}
for (const [name, b] of ENGINES) {
  await check(`B84 ${name}: ${name === "webkit" ? "no first paint hold" : "no frame is painted with the layout from before the web fonts arrive"}, with motion on and with reduced motion`, async () => {
    const bad = [];
    for (const reducedMotion of ["no-preference", "reduce"]) {
      const ctx = await engineContext(b, P, { viewport: { width: 1280, height: 800 }, reducedMotion });
      await ctx.addInitScript(() => {
        window.__f = [];
        const t0 = performance.now(), tick = () => {
          const a = document.querySelector(".site-nav a"), y = document.body;
          a && y && window.__f.push([getComputedStyle(y).opacity, Math.round(a.getBoundingClientRect().width * 10) / 10]);
          if (performance.now() - t0 < 1200) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      for (const path of ["/about", "/rates", "/"]) {
        const p = await open(ctx, P, path);
        await p.waitForTimeout(1300);
        const f = await p.evaluate(() => window.__f), end = f.length && f[f.length - 1][1];
        const early = f.filter((x) => x[0] !== "0" && x[1] !== end);
        name !== "webkit" && early.length && bad.push(`${path} ${reducedMotion}: ${early.length} frames`);
        name === "firefox" && (await p.evaluate(() => getComputedStyle(document.body).animationName)) !== "ffh" && bad.push(`${path}: no first paint hold`);
        name !== "firefox" && (await p.evaluate(() => getComputedStyle(document.body).animationName)) !== "none" && bad.push(`${path}: hold outside Firefox`);
        await p.close();
      }
      await ctx.close();
    }
    assert.deepEqual(bad, []);
  });
}
for (const [name, b] of ENGINES) {
  await check(`B85 ${name}: /book#options and /book#details opened from another page put focus on the step heading at once, with the first paint hold in Firefox`, async () => {
    const ctx = await engineContext(b, P, { viewport: { width: 1280, height: 800 }, reducedMotion: "reduce" });
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    const got = [];
    for (const [hash, id] of [["#options", "bk-opt-h"], ["#details", "bk-det-h"]]) {
      await p.goto(`${P.base}/rates`, { waitUntil: "load" });
      await p.goto(`${P.base}/book${hash}`, { waitUntil: "load" });
      await p.waitForFunction((x) => document.getElementById("book-form").dataset.step === x, hash.slice(1));
      await p.waitForTimeout(400);
      got.push([hash, await p.evaluate(() => document.activeElement.id)]);
    }
    assert.deepEqual(got, [["#options", "bk-opt-h"], ["#details", "bk-det-h"]]);
    assert.deepEqual(p.errors, []);
    await ctx.close();
  });
}
const TM_STATE = () => {
  const m = document.getElementById("bk-tm"), b = document.getElementById("bk-time-btn"), a = document.activeElement, l = m.querySelector("[role=listbox]");
  const lr = l && l.getBoundingClientRect(), ar = a.getBoundingClientRect();
  return { open: !m.hidden, expanded: b.getAttribute("aria-expanded"), role: a.getAttribute("role"), v: a.dataset.v || a.id, text: a.firstElementChild ? a.firstElementChild.textContent : a.textContent, inView: !!lr && ar.top >= lr.top - 1 && ar.bottom <= lr.bottom + 1, selected: a.getAttribute("aria-selected"), value: document.getElementById("bk-time").value, label: b.textContent };
};
for (const [name, b] of ENGINES) {
  for (const [path, width] of [["/book", 1440], ["/", 1440], ["/book", 390], ["/", 390]]) {
    await check(`B86 ${name} ${path} at ${width}: the time picker (owner request 1) looks like Date, opens on 9:00 AM on later days and on the first bookable time today, right under its group label, groups the 144 times in 12 hour format by part of day, marks the times inside the online notice window (MIN_NOTICE_MINUTES) with their reason, keeps the native select as the source of truth, and works with the arrows, Home, End, Page Up, Page Down, typed digits, Enter, Escape and the mouse, with CLS 0`, async () => {
      const ctx = await engineContext(b, P, { viewport: { width, height: width < 1024 ? 844 : 900 }, reducedMotion: "no-preference" });
      await ctx.addInitScript(SPY);
      const p = await open(ctx, P, path);
      await p.waitForFunction(() => document.getElementById("book-form").classList.contains("is-js"));
      const look = await p.evaluate(() => {
        const d = document.getElementById("bk-date-btn"), t = document.getElementById("bk-time-btn"), r = (e) => e.getBoundingClientRect(), cs = (e) => getComputedStyle(e), sp = (e) => cs(e.lastElementChild);
        return [r(t).height === r(d).height, Math.abs(r(t).top - r(d).top) < 1, [sp(t).fontSize, sp(t).fontWeight, sp(t).lineHeight, cs(t).boxShadow, cs(t).paddingBottom].join() === [sp(d).fontSize, sp(d).fontWeight, sp(d).lineHeight, cs(d).boxShadow, cs(d).paddingBottom].join(), !!t.querySelector('use[href="#i-clock"]'), t.classList.contains("is-ph"), cs(document.getElementById("bk-time")).display, getComputedStyle(document.getElementById("bk-time-f"), "::after").content, t.textContent];
      });
      const auto = await p.evaluate(() => document.getElementById("bk-time").selectedOptions[0].textContent);
      assert.ok(/^(1[0-2]|[1-9]):[0-5]0 (AM|PM)$/.test(auto), auto);
      assert.deepEqual(look, [true, true, true, true, false, "none", "none", auto], "the field is styled exactly like Date: height, label row, value type, underline and icon, and shows the time that filled in by itself (owner request 2)");
      await pickDate(p, "#bk-date-btn", DATE);
      assert.equal(await p.evaluate(() => document.activeElement.id), "bk-time-btn");
      const rect = () => p.evaluate(() => { const r = document.getElementById("bk-time-f").getBoundingClientRect(); return [r.left + scrollX, r.top + scrollY, r.width, r.height].join(); });
      const field = await rect();
      await p.keyboard.press("Enter");
      await p.waitForFunction(() => !document.getElementById("bk-tm").hidden && document.activeElement.getAttribute("role") === "option");
      let s = await p.evaluate(TM_STATE);
      assert.deepEqual([s.open, s.expanded, s.v, s.text, s.inView], [true, "true", "09:00", "9:00 AM", true], "a date days ahead opens on 9:00 AM, focused and in view");
      const under = await p.evaluate(() => { const a = document.activeElement, l = a.closest("[role=listbox]"), g = a.parentNode.querySelector(".bk-grp__label"); return [Math.round(a.getBoundingClientRect().top - g.getBoundingClientRect().bottom), Math.round(g.getBoundingClientRect().top - l.getBoundingClientRect().top)]; });
      assert.ok(under[0] >= 0 && under[0] <= 6 && Math.abs(under[1]) <= 1, `9:00 AM sits right under its sticky group label at the top of the list, no row is cut by the label: ${under}`);
      const shape = await p.evaluate(() => {
        const m = document.getElementById("bk-tm"), l = m.querySelector("[role=listbox]"), o = [...l.querySelectorAll("[role=option]")], g = [...l.querySelectorAll("[role=group]")];
        return { dialog: [m.getAttribute("role"), m.getAttribute("aria-label")], listbox: document.getElementById(l.getAttribute("aria-labelledby")).textContent, head: m.querySelector(".bk-tm__h").textContent, tz: m.querySelector(".bk-cal__tz").textContent.slice(0, 13), groups: g.map((x) => [document.getElementById(x.getAttribute("aria-labelledby")).textContent, x.querySelectorAll("[role=option]").length]), count: o.length, first: o[0].textContent, last: o.at(-1).textContent, twelve: o.every((x) => /^(1[0-2]|[1-9]):[0-5]0 (AM|PM)$/.test(x.textContent)), muted: o.filter((x) => x.matches(".is-mute,[aria-disabled]")).length, selected: o.filter((x) => x.getAttribute("aria-selected") === "true").length, inside: m.parentElement.id };
      });
      assert.deepEqual(shape, { dialog: ["dialog", "Choose a time"], listbox: "Pickup time", head: shortDate(DATE), tz: "New York time", groups: [["Night", 36], ["Morning", 36], ["Afternoon", 36], ["Evening", 36]], count: 144, first: "12:00 AM", last: "11:50 PM", twelve: true, muted: 0, selected: 0, inside: "bk-time-f" });
      const keys = [];
      for (const k of ["ArrowDown", "ArrowDown", "ArrowUp", "End", "Home", "PageDown", "PageDown", "PageUp"]) { await p.keyboard.press(k); keys.push((await p.evaluate(TM_STATE)).v); }
      assert.deepEqual(keys, ["09:10", "09:20", "09:10", "23:50", "00:00", "01:00", "02:00", "01:00"], "arrows move by 10 minutes, Page Up and Down by an hour, Home and End to the ends");
      await p.keyboard.type("9");
      const nine = (await p.evaluate(TM_STATE)).v;
      await p.keyboard.type("3");
      const ninethirty = (await p.evaluate(TM_STATE)).v;
      await p.waitForTimeout(1100);
      await p.keyboard.type("9");
      const again = (await p.evaluate(TM_STATE)).v;
      await p.keyboard.type("p");
      assert.deepEqual([nine, ninethirty, again, (await p.evaluate(TM_STATE)).v], ["09:00", "09:30", "21:00", "21:00"], "typing digits jumps to the time, a typed hour lands on the hour, the next 9 finds 9 PM");
      await p.keyboard.press("ArrowUp");
      await p.keyboard.press("Enter");
      await p.waitForFunction(() => document.getElementById("bk-tm").hidden);
      s = await p.evaluate(TM_STATE);
      assert.deepEqual([s.open, s.expanded, s.v, s.value, s.label], [false, "false", "bk-time-btn", "20:50", "8:50 PM"], "Enter picks the time into the native select and returns focus to the field");
      assert.equal(await p.getByRole("button", { name: "Pickup time 8:50 PM" }).count(), 1, "the field announces its label and value");
      await p.click("#bk-time-btn");
      await p.waitForFunction(() => document.activeElement.getAttribute("role") === "option");
      s = await p.evaluate(TM_STATE);
      const gold = await p.evaluate(() => getComputedStyle(document.activeElement).backgroundColor);
      assert.deepEqual([s.v, s.selected, s.inView, gold], ["20:50", "true", true, "rgb(201, 162, 39)"], "it reopens on the selected time in the gold style");
      assert.equal(await p.getByRole("listbox", { name: "Pickup time" }).getByRole("option", { name: "8:50 PM", selected: true }).count(), 1);
      await p.keyboard.press("Escape");
      await p.waitForFunction(() => document.getElementById("bk-tm").hidden);
      s = await p.evaluate(TM_STATE);
      assert.deepEqual([s.v, s.value], ["bk-time-btn", "20:50"], "Escape closes with no change and returns focus");
      assert.equal(await rect(), field, "opening and closing the picker moves no part of the page");
      await p.click("#bk-time-btn");
      await clickTime(p, "07:30");
      await p.waitForFunction(() => document.getElementById("bk-tm").hidden);
      assert.deepEqual([await p.inputValue("#bk-time"), await p.textContent("#bk-time-btn"), await p.evaluate(() => document.activeElement.id)], ["07:30", "7:30 AM", "bk-time-btn"]);
      await p.keyboard.press("Enter");
      await p.waitForFunction(() => document.activeElement.getAttribute("role") === "option");
      await p.keyboard.press("Tab");
      await p.waitForTimeout(250);
      assert.equal(await p.evaluate(() => document.getElementById("bk-tm").hidden), true, "Tab closes it");
      const soon = nyNow();
      await setTime(p, "");
      assert.deepEqual([await p.textContent("#bk-time-btn"), await p.evaluate(() => document.getElementById("bk-time-btn").classList.contains("is-ph"))], ["Select a time", true], "the field follows the native select");
      await pickDate(p, "#bk-date-btn", soon.slice(0, 10));
      await p.click("#bk-time-btn");
      await p.waitForFunction(() => !document.getElementById("bk-tm").hidden);
      const near = await p.evaluate(() => {
        const o = [...document.querySelectorAll("#bk-tm [role=option]")], a = document.activeElement;
        return { muted: o.filter((x) => x.classList.contains("is-mute")).map((x) => [x.dataset.v, x.lastElementChild.textContent, x.getAttribute("aria-disabled")]), first: o.find((x) => !x.matches(".is-mute,[aria-disabled]")), active: a.dataset.v, note: (document.querySelector("#bk-tm .bk-cal__note") || {}).textContent, past: o.length && o[0].dataset.v };
      });
      const cut = soon.slice(11);
      assert.ok(near.muted.length && near.muted.every(([v, r, d]) => v < cut && r === "Email or WhatsApp only" && d === null), `times inside the notice window are marked with their reason and stay selectable for a request: ${JSON.stringify(near.muted)} before ${cut}`);
      assert.ok(cut > "23:50" || near.active >= cut, `it opens on the first bookable time ${near.active} after ${cut}`);
      assert.ok(near.note, "the time list explains the window under the times");
      await clickTime(p, near.muted[0][0]);
      await p.waitForFunction(() => !document.getElementById("bk-time-h").hidden);
      assert.equal(await p.textContent("#bk-time-h"), near.note, "a time inside the window shows the same reason under the field");
      assert.deepEqual(await cls(p).then(([v]) => v), 0, "CLS 0");
      assert.deepEqual(p.errors, []);
      await ctx.close();
    });
  }
  await check(`B86 ${name}: the return time and the hourly start time use the same picker, the dialog moves into the field it opens for, and the timing is about 150 ms like the other panels with motion and instant with reduced motion`, async () => {
    for (const motion of ["no-preference", "reduce"]) {
      const ctx = await engineContext(b, P, { viewport: { width: 1440, height: 900 }, reducedMotion: motion });
      const p = await open(ctx, P, "/book");
      await trip(p, { time: "12:40" });
      assert.equal(await p.evaluate(() => getComputedStyle(document.getElementById("bk-tm")).transitionDuration.split(",")[0].trim()), motion === "reduce" ? "0s" : "0.15s");
      await addReturn(p);
      await pickDate(p, "#bk-rdate-btn", RDATE);
      await p.waitForFunction(() => document.activeElement.id === "bk-rtime-btn", null, { timeout: 3000 });
      await p.keyboard.press("Enter");
      await p.waitForFunction(() => document.activeElement.getAttribute("role") === "option");
      assert.deepEqual(await p.evaluate(() => [document.getElementById("bk-tm").parentElement.id, document.getElementById("bk-rtime-btn").getAttribute("aria-expanded"), document.querySelector("#bk-tm [role=listbox]").getAttribute("aria-labelledby")]), ["bk-rtime-f", "true", "bk-rtime-l"]);
      await p.keyboard.type("6p");
      await p.keyboard.press("Enter");
      await p.waitForFunction(() => document.getElementById("bk-tm").hidden);
      assert.deepEqual([await p.inputValue("#bk-rtime"), await p.textContent("#bk-rtime-btn"), await p.evaluate(() => document.activeElement.id)], ["18:00", "6:00 PM", "bk-rtime-btn"]);
      await removeReturn(p);
      await p.click('label[for="bk-hour"]');
      await p.click("#bk-time-btn");
      await p.waitForFunction(() => document.activeElement.getAttribute("role") === "option");
      assert.deepEqual(await p.evaluate(() => [document.getElementById("bk-tm").parentElement.id, document.activeElement.dataset.v, document.querySelector("#bk-tm .bk-tm__h").textContent !== ""]), ["bk-time-f", "12:40", true], "by the hour, the start time opens on the chosen 12:40");
      await p.keyboard.press("Escape");
      assert.deepEqual(p.errors, []);
      await ctx.close();
    }
  });
  await check(`B86 ${name}: on phones the time list opens with the calendar's width and edges, its glass background is opaque, and times inside the notice window are clearly dimmer than bookable times`, async () => {
    const ctx = await engineContext(b, P, { viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
    for (const path of ["/", "/book"]) {
      const p = await open(ctx, P, path);
      await pickDate(p, "#bk-date-btn", inWindow().date);
      await p.click("#bk-date-btn");
      await p.waitForSelector("#bk-cal:not([hidden])");
      const cal = await p.evaluate(() => { const r = document.getElementById("bk-cal").getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)]; });
      await p.keyboard.press("Escape");
      await p.waitForSelector("#bk-cal", { state: "hidden" });
      await p.click("#bk-time-btn");
      await p.waitForFunction(() => document.activeElement.getAttribute("role") === "option");
      const t = await p.evaluate(() => {
        const m = document.getElementById("bk-tm"), r = m.getBoundingClientRect(), lum = (c) => { const v = c.match(/[\d.]+/g).map(Number); return (v[0] + v[1] + v[2]) / 3; };
        const mute = m.querySelector("[role=option].is-mute:not([aria-selected=true]) span");
        return { x: [Math.round(r.left), Math.round(r.right)], bg: getComputedStyle(m).backgroundColor, gap: mute ? Math.abs(lum(getComputedStyle(m).color) - lum(getComputedStyle(mute).color)) : -1 };
      });
      assert.deepEqual(t.x, cal, `${path}: the time list spans the calendar`);
      if (path === "/") assert.match(t.bg, /^rgb\(/, "an opaque background on the glass bar, so the page never shows through");
      assert.ok(t.gap >= 60, `${path}: muted times are clearly dimmer than bookable ones (${t.gap})`);
      await p.close();
    }
    await ctx.close();
  });
  await check(`B86 ${name}: on a 1280 by 720 laptop the time list is no taller than 240 px and the whole picker sits inside the window, like the calendar`, async () => {
    const ctx = await engineContext(b, P, { viewport: { width: 1280, height: 720 }, reducedMotion: "reduce" });
    for (const path of ["/", "/book"]) {
      const p = await open(ctx, P, path);
      await pickDate(p, "#bk-date-btn", DATE);
      await p.click("#bk-time-btn");
      await p.waitForFunction(() => document.activeElement.getAttribute("role") === "option");
      await p.waitForTimeout(300);
      const r = await p.evaluate(() => { const m = document.getElementById("bk-tm"), l = m.querySelector(".bk-list"); return [Math.round(l.getBoundingClientRect().height), m.getBoundingClientRect().bottom <= innerHeight]; });
      assert.ok(r[0] <= 240 && r[1], `${path}: list ${r[0]} px, inside the window ${r[1]}`);
      await p.close();
    }
    await ctx.close();
  });
  await check(`B86 ${name}: a typed time stays in the half of the day the typing started from (2:00 PM then 230 is 2:30 PM, 9:00 AM then 930 is 9:30 AM, 1:00 AM then 10 is 10:00 AM)`, async () => {
    const ctx = await engineContext(b, P, { viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    const p = await open(ctx, P, "/book");
    await trip(p, { time: "14:00" });
    const got = [];
    for (const [from, keys] of [["14:00", "230"], ["09:00", "930"], ["01:00", "10"]]) {
      await setTime(p, from);
      await p.click("#bk-time-btn");
      await p.waitForFunction((v) => document.activeElement.dataset.v === v, from);
      await p.keyboard.type(keys);
      got.push((await p.evaluate(TM_STATE)).v);
      await p.keyboard.press("Escape");
      await p.waitForFunction(() => document.getElementById("bk-tm").hidden);
      await p.waitForTimeout(1100);
    }
    assert.deepEqual(got, ["14:30", "09:30", "10:00"]);
    assert.deepEqual(p.errors, []);
    await ctx.close();
  });
}
{
  const ctx = await context(P, { viewport: { width: 1440, height: 900 }, forcedColors: "active", reducedMotion: "no-preference" });
  await check("B86 forced colors: the chosen time is drawn in Highlight, the focused time has an outline, and the times are readable", async () => {
    const p = await open(ctx, P, "/book");
    await trip(p, { time: "12:40" });
    await p.focus("#bk-time-btn");
    await p.keyboard.press("Enter");
    await p.waitForFunction(() => document.activeElement.getAttribute("role") === "option");
    await p.keyboard.press("ArrowDown");
    const fc = await p.evaluate(() => { const sel = document.querySelector('#bk-tm [aria-selected="true"]'), f = document.activeElement, o = document.querySelector('#bk-tm [data-v="03:00"]'); return [getComputedStyle(sel).backgroundColor !== getComputedStyle(o).backgroundColor, getComputedStyle(f).outlineStyle, parseFloat(getComputedStyle(f).outlineWidth) >= 2, getComputedStyle(sel).forcedColorAdjust]; });
    assert.deepEqual(fc, [true, "solid", true, "none"]);
    await p.close();
  });
  await check("B86 forced colors: times inside the notice window are drawn in GrayText on the glass bar and on the light card", async () => {
    for (const path of ["/", "/book"]) {
      const p = await open(ctx, P, path);
      await pickDate(p, "#bk-date-btn", inWindow().date);
      await p.click("#bk-time-btn");
      await p.waitForFunction(() => document.activeElement.getAttribute("role") === "option");
      assert.deepEqual(await p.evaluate(() => { const g = document.createElement("span"); g.style.color = "GrayText"; document.body.append(g); const gray = getComputedStyle(g).color, m = document.querySelector("#bk-tm [role=option].is-mute:not([aria-selected=true])"); g.remove(); return m ? [getComputedStyle(m.firstElementChild).color, getComputedStyle(m.querySelector(".bk-tm__r")).color].map((c) => c === gray) : null; }), [true, true], path);
      await p.close();
    }
  });
  await ctx.close();
}
const REQUEST_TRIP = { trip_type: "one", from_text: "350 5th Ave, New York, NY 10118", to_text: "Grand Central Terminal, New York, NY 10017", date: DATE, time: "12:40", passengers: "1", class: "suv" };
const JFK_TRIP = { trip_type: "one", from_text: "John F. Kennedy (JFK), Terminal 4", from_id: "jfk-t4", to_text: "350 5th Ave, New York, NY 10118", date: DATE, time: "12:40", passengers: "1", class: "suv" };
const FRAMES = () => {
  window.__fr = [];
  const vis = (e) => !!e && e.getClientRects().length > 0;
  const op = (e) => { let v = 1; for (let x = e; x && x.nodeType === 1; x = x.parentElement) v *= +getComputedStyle(x).opacity; return Math.round(v * 100) / 100; };
  const hi = (e) => Math.round(e.getBoundingClientRect().height * 10) / 10;
  const tick = () => {
    const f = document.getElementById("book-form"), g = (i) => document.getElementById(i);
    if (f && f.dataset.step !== "search") {
      const s = g("bk-side"), bar = g("bk-bar");
      window.__fr.push({ t: Math.round(performance.now()), side: hi(s), pay: hi(s.querySelector(".bk-pay")), bar: hi(bar), act: hi(g("bk-act")), more: Math.round(g("bk-more").getBoundingClientRect().top + scrollY), q: bar.classList.contains("is-q"), off: bar.classList.contains("is-off"), xo: document.querySelectorAll(".bk-xo").length, keys: ["bk-side", "bk-act"].flatMap((i) => g(i).getAnimations()).map((a) => a.effect.getKeyframes().map((k) => k.height || "").join(">")).filter((v) => v.length > 1).join(), choice: op(g("bk-choice")), barop: op(bar), line: vis(g("bk-bar-q")) ? op(g("bk-bar-q")) : -1, qbody: vis(g("q-body")), tot: vis(g("price")) });
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};
const frames = async (p, q, ms) => {
  const t = Date.now();
  await p.waitForFunction((q) => { const f = window.__fr, i = q === null ? 0 : f.findIndex((x) => x.q === q); return i >= 0 && f.length - i > 5; }, q, { timeout: 5000 }).catch(() => {});
  await p.waitForTimeout(Math.max(0, ms - (Date.now() - t)));
};
async function cardStep(b, width, motion, t, delay = 900) {
  const ctx = await engineContext(b, P, { viewport: { width, height: width < 1024 ? 844 : 900 }, reducedMotion: motion });
  await ctx.addInitScript(SPY);
  await ctx.addInitScript(FRAMES);
  await ctx.route("**/api/book", async (r) => { await new Promise((z) => setTimeout(z, delay)); await r.continue().catch(() => {}); });
  const p = await open(ctx, P, "/rates");
  await p.evaluate((x) => sessionStorage.setItem("nlr-book", JSON.stringify({ v: 1, fields: x, stops: 0, return: false, step: "search" })), t);
  await p.goto(`${P.base}/book`, { waitUntil: "load" });
  await p.waitForTimeout(200);
  await p.click("#bk-view");
  return [ctx, p];
}
for (const [name, b] of ENGINES) {
  for (const width of [1440, 390]) {
    await check(`B87 ${name} at ${width}: the ${width < 1024 ? "phone pay bar" : "summary card"} (owner request 2) shows soft placeholder lines while the price loads, and when a request answer lands only what changed fades in over about 200 ms ${width < 1024 ? "while the bar keeps its height and never dims" : "while the card height moves through measured pixel heights with the white card under it in every frame"}, nothing is left behind and nothing on the page moves`, async () => {
      const [ctx, p] = await cardStep(b, width, "no-preference", REQUEST_TRIP);
      await p.waitForTimeout(400);
      const sk = await p.evaluate(() => [...document.querySelectorAll("#price-lines .bk-sk, #price-total .bk-sk, #bk-bar-total .bk-sk")].filter((x) => x.getClientRects().length).map((x) => { const r = x.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }));
      assert.ok(sk.length && sk.every(([w, h]) => w >= 40 && h >= 14), `placeholders in the final layout, not slivers: ${JSON.stringify(sk)}`);
      await p.waitForFunction(() => document.getElementById("bk-bar").classList.contains("is-q"));
      await frames(p, true, 450);
      const fr = await p.evaluate(() => window.__fr);
      const i = fr.findIndex((x) => x.q), before = fr[i - 1], during = fr.slice(i), after = fr.at(-1);
      assert.ok(i > 0 && during.length >= 5, `the answer lands after the first frames: ${JSON.stringify(fr.slice(Math.max(0, i - 2), i + 3))}`);
      assert.ok(fr.every((x) => x.xo === 0), "no overlay copy of the old content in any frame");
      const line = during.map((x) => x.line).filter((v) => v >= 0);
      assert.ok(line.length && line[0] < 0.5 && line.at(-1) === 1 && line.filter((v) => v > 0 && v < 1).length >= 3, `the request line fades in: ${line.join()}`);
      if (width >= 1024) {
        assert.ok(fr.every((x) => x.choice === 1), "the class name in the card never dims");
        const [hi, lo] = [Math.max(before.side, after.side), Math.min(before.side, after.side)], mid = during.filter((x) => x.side < hi - 2 && x.side > lo + 2);
        assert.ok(hi - lo >= 10 && mid.length >= 3, `the card height moves through ${mid.length} frames from ${before.side} to ${after.side}`);
        const keys = during.map((x) => x.keys).filter(Boolean);
        assert.ok(keys.length && keys.every((h) => /^[\d.]+px>[\d.]+px(,[\d.]+px>[\d.]+px)*$/.test(h)), `measured pixel heights in every engine: ${[...new Set(keys)].join(" ")}`);
        assert.ok(during.every((x) => x.pay >= x.side - 1), `the white card fills the moving card in every frame: ${JSON.stringify(during.filter((x) => x.pay < x.side - 1).slice(0, 2))}`);
      } else {
        assert.ok(Math.abs(before.bar - after.bar) <= 1, `the phone bar keeps its height: ${before.bar} and ${after.bar}`);
        assert.ok(fr.every((x) => x.barop === 1), `the phone bar never dims: ${[...new Set(fr.map((x) => x.barop))].join()}`);
      }
      assert.deepEqual(await p.evaluate(() => [document.querySelectorAll(".bk-xo").length, ["bk-side", "bk-act", "bk-bar"].map((i) => document.getElementById(i).getAttribute("style") || "").join(""), ["bk-side", "bk-act", "bk-bar"].flatMap((i) => document.getElementById(i).getAnimations()).length]), [0, "", 0], "the clip and the animations are gone after the change");
      assert.deepEqual(await cls(p), [0, []], "the answer moves nothing on the page");
      assert.deepEqual(p.errors, []);
      await ctx.close();
    });
  }
  await check(`B87 ${name}: with reduced motion every change of the card, the bar and the actions is instant, with no fade and no measured height`, async () => {
    for (const width of [1440, 390]) {
      const [ctx, p] = await cardStep(b, width, "reduce", REQUEST_TRIP);
      await p.waitForFunction(() => document.getElementById("bk-bar").classList.contains("is-q"));
      await p.waitForTimeout(300);
      const fr = await p.evaluate(() => window.__fr);
      assert.ok(fr.every((x) => x.xo === 0 && x.keys === "" && x.line !== 0 && x.line < 1.01), "no overlay, no inline height, nothing fading in any frame");
      assert.ok(fr.filter((x) => x.line >= 0).every((x) => x.line === 1), "the request line is there at full strength in its first frame");
      const i = fr.findIndex((x) => x.q);
      if (width >= 1024) assert.equal(fr[i].side, fr.at(-1).side, "the new height is there in the first frame");
      await ctx.close();
    }
  });
  await check(`B87 ${name}: by the hour, a change to First Class for 4 passengers (a request) and back animates the card and the actions both ways, and the request steps and the total follow the answer from its first frame`, async () => {
    const [ctx, p] = await cardStep(b, 1440, "no-preference", { ...JFK_TRIP, trip_type: "hour", from_text: "350 5th Ave, New York, NY 10118", from_id: "", to_text: "", hours: "3", vehicle: "suv-suburban", passengers: "4" }, 300);
    await p.waitForFunction(() => /\d/.test(document.getElementById("price-total").textContent) && !document.querySelector("#price-total .bk-sk"));
    await p.waitForTimeout(400);
    const h0 = await p.evaluate(() => document.getElementById("bk-side").getBoundingClientRect().height);
    await p.evaluate(() => (window.__fr = []));
    await p.click('label[for="bk-c-first"]');
    await frames(p, true, 450);
    let fr = await p.evaluate(() => window.__fr);
    let i = fr.findIndex((x) => x.q);
    assert.ok(i >= 0 && fr.slice(i).every((x) => !x.qbody && !x.tot), "to the First Class request, which a bigger car fixes: no request steps, and the total hides from the first frame");
    assert.ok(fr.at(-1).side < h0 - 60 && fr.filter((x) => x.side < h0 - 2 && x.side > fr.at(-1).side + 2).length >= 3, `the card shrinks over several frames: ${h0} to ${fr.at(-1).side} through ${fr.map((x) => x.side).join()}`);
    assert.ok(fr.filter((x) => x.act > fr[i].act + 2 && x.act < fr.at(-1).act - 2).length >= 3, "the actions grow over several frames");
    await p.evaluate(() => (window.__fr = []));
    await p.click('label[for="bk-c-suv"]');
    await frames(p, false, 450);
    fr = await p.evaluate(() => window.__fr);
    i = fr.findIndex((x) => !x.q);
    assert.ok(i >= 0 && fr.slice(i).every((x) => !x.qbody && x.tot), `back to the priced class: the request steps go and the total shows from the first frame: ${JSON.stringify(fr.slice(i, i + 2))}`);
    const act = fr.slice(i), more = act.map((x) => x.more);
    assert.ok(act.filter((x) => x.act < act[0].act - 2 && x.act > act.at(-1).act + 2).length >= 3, `the actions shrink over several frames, not in one: ${act.map((x) => x.act).join()}`);
    assert.ok(more.filter((y) => y < Math.max(...more) - 2 && y > more.at(-1) + 2).length >= 3, `What is included follows over several frames: ${more.join()}`);
    assert.ok(fr.filter((x) => x.side > fr[0].side + 2 && x.side < fr.at(-1).side - 2).length >= 3, "the card grows over several frames");
    assert.deepEqual(p.errors, []);
    await ctx.close();
  });
  await check(`B87 ${name}: at 1440 by 700 scrolling down to the last car and back keeps one Continue in the sticky summary card, with no bar copy of the button and no change of the card height in any frame`, async () => {
    const ctx = await engineContext(b, P, { viewport: { width: 1440, height: 700 }, reducedMotion: "no-preference" });
    await ctx.addInitScript(FRAMES);
    const p = await open(ctx, P, "/rates");
    await p.evaluate((x) => sessionStorage.setItem("nlr-book", JSON.stringify({ v: 1, fields: x, stops: 0, return: false, step: "options" })), JFK_TRIP);
    await p.goto(`${P.base}/book#options`, { waitUntil: "load" });
    await p.waitForFunction(() => /\d/.test(document.getElementById("price-total").textContent) && !document.querySelector("#price-total .bk-sk"));
    await p.waitForTimeout(500);
    for (const to of ["bottom", "top"]) {
      await p.evaluate(() => (window.__fr = []));
      await p.evaluate((t) => scrollTo(0, t === "top" ? 0 : document.getElementById("bk-cards").getBoundingClientRect().bottom + scrollY - innerHeight + 24), to);
      await frames(p, null, 500);
      const fr = await p.evaluate(() => window.__fr);
      assert.ok(fr.length >= 5 && fr.every((x) => x.bar === 0 && x.side === fr[0].side), `${to}: no bar and a steady card: ${[...new Set(fr.map((x) => x.side + "/" + x.bar))].join()}`);
      assert.ok(await p.evaluate(() => { const n = document.getElementById("bk-next").getBoundingClientRect(); return n.height > 0 && n.top >= document.querySelector(".site-header").getBoundingClientRect().bottom && n.bottom <= innerHeight; }), `${to}: Continue stays in view`);
    }
    assert.deepEqual(p.errors, []);
    await ctx.close();
  });
}
{
  const ctx = await context(P, { viewport: { width: 1440, height: 1600 } });
  await check("B87 a request trip with the email button under the rows in view keeps its request line in the summary card, so the card never reads as only the class name", async () => {
    const p = await open(ctx, P, "/rates");
    await p.evaluate((x) => sessionStorage.setItem("nlr-book", JSON.stringify({ v: 1, fields: x, stops: 0, return: false, step: "options" })), REQUEST_TRIP);
    await p.goto(`${P.base}/book#options`, { waitUntil: "load" });
    await p.waitForFunction(() => document.getElementById("bk-bar").classList.contains("is-q"));
    await p.evaluate(() => document.getElementById("q-mail").scrollIntoView({ block: "center" }));
    await p.waitForTimeout(300);
    assert.deepEqual(await p.evaluate(() => [document.getElementById("bk-bar").classList.contains("is-off"), getComputedStyle(document.getElementById("bk-bar")).display, getComputedStyle(document.getElementById("bk-bar-q")).display, document.getElementById("bk-bar-q").textContent, getComputedStyle(document.getElementById("bk-bar-mail")).display]), [true, "flex", "block", "We'll send you a price", "none"]);
    await p.close();
  });
  await ctx.close();
}
const WATCH = () => {
  window.__bg = [];
  const ids = ["bk-from-f", "bk-to-f", "bk-date-f", "bk-time-f"];
  const tick = () => {
    const els = ids.map((i) => document.getElementById(i));
    if (els.every(Boolean) && document.getElementById("bk-from").value) {
      window.__bg.push([Math.round(performance.now()), ...els.flatMap((e) => { const c = e.querySelector("#bk-from,#bk-to,.bk-pick"); return [getComputedStyle(e).backgroundColor, getComputedStyle(c).backgroundColor, getComputedStyle(c).color, e.className.includes("washed")]; })]);
    }
    if (performance.now() < 2500) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};
for (const [name, b] of ENGINES) {
  for (const path of ["/", "/book"]) {
    for (const width of [1440, 390]) {
      await check(`B88 ${name} ${path} at ${width}: after a reload with a trip restored (owner request 3) the four fields never get a box behind them, the value shows a faint gold tint that is gone within a second, and with reduced motion nothing changes at all`, async () => {
        for (const motion of ["no-preference", "reduce"]) {
          const ctx = await engineContext(b, P, { viewport: { width, height: width < 1024 ? 844 : 900 }, reducedMotion: motion });
          await ctx.addInitScript(WATCH);
          const p = await open(ctx, P, "/rates");
          await p.evaluate((x) => sessionStorage.setItem("nlr-book", JSON.stringify({ v: 1, fields: x, stops: 0, return: false, step: "options" })), { ...JFK_TRIP, from_text: "350 5th Ave, New York, NY 10118", from_id: "", to_text: "John F. Kennedy (JFK), Terminal 4", to_id: "jfk-t4" });
          await p.goto(`${P.base}${path}`, { waitUntil: "load" });
          await p.reload({ waitUntil: "load" });
          await p.waitForTimeout(1600);
          const bg = await p.evaluate(() => window.__bg);
          assert.ok(bg.length > 10, `frames: ${bg.length}`);
          const steady = bg.at(-1);
          const boxes = bg.filter((x) => [1, 2, 5, 6, 9, 10, 13, 14].some((k) => x[k] !== "rgba(0, 0, 0, 0)"));
          assert.deepEqual(boxes.slice(0, 2), [], "no background box behind any of the four fields in any frame");
          assert.ok(bg.every((x) => [4, 8, 12, 16].every((k) => x[k] === false)), "no wash class");
          const tinted = bg.filter((x) => [3, 7, 11, 15].some((k) => x[k] !== steady[k]));
          if (motion === "reduce") assert.deepEqual(tinted, [], "reduced motion: no tint");
          else {
            assert.ok(tinted.length >= 3, "a brief tint shows");
            assert.ok(tinted.at(-1)[0] - tinted[0][0] < 1000, `the tint fades within a second: ${tinted.at(-1)[0] - tinted[0][0]} ms`);
          }
          assert.deepEqual(p.errors, []);
          await ctx.close();
        }
      });
    }
  }
  await check(`B88 ${name}: a reload of / with a stored trip, after the browser restores the form, brings back Pickup and Drop-off with the date and the time`, async () => {
    const ctx = await engineContext(b, P, { viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
    const p = await open(ctx, P, "/rates");
    await p.evaluate((x) => sessionStorage.setItem("nlr-book", JSON.stringify({ v: 1, fields: x, stops: 0, return: false, step: "options" })), { ...JFK_TRIP, time: "14:00" });
    await p.goto(`${P.base}/`, { waitUntil: "load" });
    await p.waitForTimeout(500);
    await Promise.all([p.waitForNavigation({ waitUntil: "load" }), p.evaluate(() => location.reload())]);
    await p.waitForTimeout(800);
    assert.deepEqual(await p.evaluate(() => ["bk-from", "bk-from-id", "bk-to", "bk-date", "bk-time"].map((i) => document.getElementById(i).value)), [JFK_TRIP.from_text, JFK_TRIP.from_id, JFK_TRIP.to_text, JFK_TRIP.date, "14:00"]);
    assert.deepEqual(p.errors, []);
    await ctx.close();
  });
  await check(`B88 ${name}: an autofilled field keeps the look of a filled field, on the glass bar and on the light card (the browser's autofill colors wait, no box is painted, the text keeps its color)`, async () => {
    const ctx = await engineContext(b, P, { viewport: { width: 1440, height: 900 } });
    const p = await open(ctx, P, "/");
    const rule = await p.evaluate(() => { for (const sh of document.styleSheets) { let r; try { r = [...sh.cssRules]; } catch { continue; } const all = []; const walk = (l) => l.forEach((x) => { if (x.selectorText) all.push(x); if (x.cssRules) walk([...x.cssRules]); }); walk(r); const f = all.find((x) => x.selectorText && /autofill/.test(x.selectorText)); if (f) return f.cssText; } return ""; });
    assert.match(rule, /:(-webkit-)?autofill/);
    assert.doesNotMatch(rule, /box-shadow|text-fill|caret|background:|inset/, `the autofill rule paints nothing of its own: ${rule}`);
    const got = [];
    for (const path of ["/", "/book"]) {
      await p.goto(`${P.base}${path}`, { waitUntil: "load" });
      got.push(await p.evaluate((r) => {
        const st = document.createElement("style");
        st.textContent = `@layer x{.ua-af{background-color:#E8F0FE!important;background-image:none!important;color:#000!important}}${r.replace(/:(-webkit-)?autofill/g, ".ua-af")}`;
        document.head.append(st);
        const i = document.getElementById("bk-from");
        i.value = "350 5th Ave, New York, NY 10118";
        return new Promise((ok) => setTimeout(ok, 400)).then(() => {
        const before = [getComputedStyle(i).backgroundColor, getComputedStyle(i).color, getComputedStyle(i).boxShadow];
        i.classList.add("ua-af");
        return new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => { const after = [getComputedStyle(i).backgroundColor, getComputedStyle(i).color, getComputedStyle(i).boxShadow]; res([before, after]); })));
        });
      }, rule));
    }
    const alpha = (c) => (/^rgba\(/.test(c) ? +c.split(",")[3].replace(")", "") : 1);
    for (const [before, after] of got) assert.deepEqual([alpha(after[0]), ...after.slice(1)], [alpha(before[0]), ...before.slice(1)], `still transparent with the same text and underline: ${after.join(" | ")}`);
    assert.deepEqual(got.map(([x]) => x[1]), ["rgb(255, 255, 255)", "rgb(15, 19, 25)"], "white text on the glass bar, ink on the card");
    await ctx.close();
  });
}
for (const [name, b, width] of [["chromium", browser, 1440], ["chromium", browser, 390], ...ENGINES.slice(1).map(([n, x]) => [n, x, 390])]) {
  await check(`B89 ${name} at ${width}: someone else riding (owner request 4): the rider's name and mobile are required, the payment step says the chauffeur contacts them and the booker gets everything by email, both reserve messages carry them, the pay post sends them and the confirmation page says the same`, async () => {
    const ctx = await engineContext(b, P, { viewport: { width, height: width < 1024 ? 844 : 900 }, reducedMotion: "reduce" });
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    await p.check("#bk-meet-no");
    await priced(p);
    await p.click(width < 1024 ? "#bk-bar-go" : "#bk-next");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
    await details(p);
    const hint = () => p.evaluate(() => document.getElementById("bk-phone-h").innerText.replace(/\s+/g, " ").trim());
    assert.equal(await hint(), "We use this number to arrange your pickup.", "with the country code picker the hint keeps one sentence");
    await p.click('label[for="bk-r-other"]');
    assert.deepEqual([await p.isVisible("#bk-pname"), await p.isVisible("#bk-pphone"), await p.innerText('label[for="bk-pphone"]').then((t) => t.replace(/\s+/g, " ").trim())], [true, true, "Passenger's mobile number"]);
    const note = () => p.evaluate(() => document.getElementById("bk-other-h").innerText.replace(/\s+/g, " ").trim());
    assert.equal(await note(), "Your driver contacts the passenger on the day of the ride. Your confirmation, receipt and any changes go to your email.");
    assert.equal(await hint(), "", "the booker's mobile is not the one used for the pickup");
    await p.click("#bk-submit");
    assert.deepEqual(await p.evaluate(() => [document.activeElement.id, [...document.querySelectorAll(".bk-det .bk-e.is-on")].map((e) => e.id)]), ["bk-pname", ["e-pname", "e-pphone"]], "both rider fields are required");
    assert.equal(await p.textContent("#e-pphone"), "Add the passenger's mobile number, and check its country code.");
    await p.fill("#bk-pname", "Dana Reyes");
    assert.equal(await note(), "Your driver contacts Dana Reyes on the day of the ride. Your confirmation, receipt and any changes go to your email.");
    await p.click("#bk-submit");
    assert.deepEqual(await p.evaluate(() => [document.activeElement.id, document.getElementById("bk-pphone").getAttribute("aria-invalid"), document.getElementById("bk-pphone").getAttribute("aria-describedby")]), ["bk-pphone", "true", "e-pphone bk-other-h"]);
    await p.fill("#bk-pphone", "+1 917 555 0142");
    await p.waitForTimeout(100);
    const wa = await waText(p, "#q-wa");
    const mail = decodeURIComponent((await p.getAttribute("#q-mail", "href")).split("&body=")[1] || "");
    for (const t of [wa, mail]) assert.match(t, /\nPassenger: Dana Reyes\nPassenger mobile: \+1 917 555 0142(\n|$)/, "the reserve messages carry the rider");
    const [req] = await Promise.all([p.waitForRequest((r) => r.url().endsWith("/api/book") && JSON.parse(r.postData() || "{}").action === "pay"), p.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/), payTip(p)]);
    const body = JSON.parse(req.postData());
    assert.deepEqual(["rider", "pname", "pphone", "pphone_cc", "name", "email"].map((k) => body[k]), ["other", "Dana Reyes", "917 555 0142", "US", ME.name, ME.email], "the +1 moved to the passenger's country code when the field was left");
    await p.waitForFunction(() => document.getElementById("cf").classList.contains("is-paid"), null, { timeout: 15000 });
    const cf = await p.evaluate(() => [document.getElementById("cf-other").hidden, document.getElementById("cf-other").textContent, [...document.querySelectorAll("#cf-rows dt")].find((d) => d.textContent === "Passenger").nextElementSibling.innerText.replace(/\s+/g, " ").trim(), document.querySelector("#cf-day span").textContent]);
    assert.deepEqual(cf, [false, "Your driver contacts Dana Reyes on the day of the ride. Your confirmation, receipt and any changes go to your email.", "Dana Reyes +1 917 555 0142", "Once they have their bags, your driver calls or messages them with the exact spot."]);
    assert.deepEqual(p.errors, []);
    await ctx.close();
  });
}
for (const [name, b] of ENGINES) {
  for (const [width, height] of [[390, 844], [1440, 900]]) {
    const ctx = await engineContext(b, P, { viewport: { width, height }, reducedMotion: "reduce" });
    await check(`B90 ${name} at ${width}: on step 1 going from Curbside pickup back to Inside pickup keeps that row where it is and opens Name for the sign right under the pickup choice, in view, with the rider's name`, async () => {
      const p = await open(ctx, P, "/book");
      await trip(p);
      await view(p);
      await priced(p);
      await next(p);
      await p.fill("#bk-name", ME.name);
      await p.click("#bk-back");
      await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
      await priced(p);
      await p.check("#bk-meet-no");
      await priced(p);
      const row = 'label[for="bk-meet"]';
      await scrollIdle(p);
      await p.evaluate((s) => scrollBy({ top: document.querySelector(s).getBoundingClientRect().top - innerHeight * 0.4, behavior: "instant" }), row);
      await scrollIdle(p);
      const at = () => p.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(), f = document.getElementById("bk-sign-f"); return { top: Math.round(r.top), y: Math.round(scrollY), shown: f.classList.contains("is-shown"), gap: Math.round(f.getBoundingClientRect().top - document.getElementById("bk-meet-f").getBoundingClientRect().bottom), bottom: Math.round(document.getElementById("bk-sign").getBoundingClientRect().bottom), room: innerHeight, sign: document.getElementById("bk-sign").value }; }, row);
      const a = await at();
      await p.click(row);
      await p.waitForFunction(() => document.getElementById("bk-sign-f").classList.contains("is-shown"));
      const c = await at();
      assert.ok(!a.shown && c.shown && Math.abs(c.top - a.top) <= 1 && c.y === a.y, JSON.stringify([a, c]));
      assert.ok(c.gap >= 0 && c.gap <= 32 && c.bottom <= c.room && c.sign === ME.name, JSON.stringify(c));
      assert.deepEqual(p.errors, []);
      await p.close();
    });
    await ctx.close();
  }
}
for (const [name, b] of ENGINES) {
  for (const [path, width] of [["/", 1440], ["/book", 1280], ["/locations/manhattan", 1024], ["/locations/jfk-airport", 1366], ["/book", 390]]) {
    const ctx = await engineContext(b, G, { viewport: { width, height: 900 }, reducedMotion: "reduce" });
    await check(`B91 ${name} ${path} at ${width}: ${width >= 1024 ? "the flight row sits under Pickup with its line beside it from Drop-off on, " : ""}one letter reserves nothing, a number that can be looked up reserves the answer's room at once${width >= 1024 ? " (2 px at most)" : ""}, and the answer fits it`, async () => {
      const p = await open(ctx, G, path);
      if (!/JFK/.test(await p.inputValue("#bk-from"))) await place(p, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
      await place(p, "to", "350 5th Ave, New York, NY 10118");
      await pickDate(p, "#bk-date-btn", DATE);
      await p.keyboard.press("Escape");
      await p.click("#bk-flight");
      await p.waitForTimeout(300);
      const geo = () => p.evaluate(() => { const r = (id) => document.getElementById(id).getBoundingClientRect(), s = r("bk-flight-status"); return { bar: Math.round(r("bk-search").height), input: Math.round(r("bk-flight").left - r("bk-from").left), line: Math.round(s.left - r("bk-to-f").left), top: Math.round(s.top - r("bk-flight-f").top) }; });
      const idle = await geo();
      if (width >= 1024) assert.deepEqual([idle.input, idle.line, idle.top], [0, 0, 0], JSON.stringify(idle));
      await p.keyboard.type("E");
      await p.waitForTimeout(200);
      const one = await geo();
      await p.keyboard.type("K201");
      const typed = await geo();
      await p.waitForFunction(() => document.querySelector("#bk-flight-status .bk-flc"), null, { timeout: 6000 });
      await p.waitForTimeout(200);
      const found = await geo();
      assert.ok(one.bar === idle.bar && typed.bar >= idle.bar && (width < 1024 || typed.bar - idle.bar <= 2) && found.bar === typed.bar, JSON.stringify({ idle, one, typed, found }));
      assert.deepEqual(p.errors, []);
      await p.close();
    });
    await ctx.close();
  }
}
for (const [name, b] of ENGINES) {
  const ctx = await engineContext(b, G, { viewport: { width: 390, height: 844 }, reducedMotion: "no-preference" });
  await check(`B92 ${name} at 390 with motion on: a time that adds the before-landing line under Pickup time closes its list where it stands`, async () => {
    const p = await open(ctx, G, "/book");
    await place(p, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await place(p, "to", "350 5th Ave, New York, NY 10118");
    await pickDate(p, "#bk-date-btn", DATE);
    await p.keyboard.press("Escape");
    await p.fill("#bk-flight", "EK201");
    await p.waitForFunction(() => document.querySelector("#bk-flight-status .bk-flc"), null, { timeout: 6000 });
    await p.click("#bk-time-btn");
    await p.waitForFunction(() => getComputedStyle(document.getElementById("bk-tm")).opacity === "1");
    await scrollIdle(p);
    const o = p.locator('#bk-tm [role=option][data-v="14:00"]');
    await o.evaluate((x) => { const l = x.closest("[role=listbox]"), a = x.getBoundingClientRect(), c = l.getBoundingClientRect(); l.scrollTop += a.top - c.top - (c.height - a.height) / 2; });
    await p.evaluate(() => { const t = document.getElementById("bk-tm"); window.__tm = []; const f = () => { const s = getComputedStyle(t); if (s.display !== "none" && +s.opacity > 0.05) window.__tm.push(Math.round(t.getBoundingClientRect().top)); window.__tm.length < 60 && requestAnimationFrame(f); }; requestAnimationFrame(f); });
    await o.click();
    await p.waitForTimeout(500);
    const [tops, hint] = await p.evaluate(() => [window.__tm, document.getElementById("bk-time-h").textContent]);
    assert.equal(hint, "This pickup is before your flight lands.");
    assert.ok(tops.length && Math.max(...tops) - Math.min(...tops) <= 6, tops.join(","));
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await ctx.close();
}
for (const [name, b] of ENGINES) {
  const ctx = await engineContext(b, P, { viewport: { width: 1440, height: 900 }, forcedColors: "active" });
  await check(`B93 ${name} forced colors: Date and Pickup time keep an underline like Pickup and Drop-off, on the light card and on the glass bar`, async () => {
    for (const path of ["/book", "/"]) {
      const p = await open(ctx, P, path);
      const u = await p.evaluate(() => ["bk-from", "bk-to", "bk-date-btn", "bk-time-btn"].map((id) => { const c = getComputedStyle(document.getElementById(id)); return [c.borderBottomStyle, parseFloat(c.borderBottomWidth) >= 1]; }));
      assert.deepEqual(u, Array(4).fill(["solid", true]), path);
      await p.close();
    }
  });
  await ctx.close();
}
for (const [name, b] of ENGINES) {
  for (const width of [320, 340, 356]) {
    const ctx = await engineContext(b, P, { viewport: { width, height: 800 }, javaScriptEnabled: false });
    await check(`B94 ${name} without javascript at ${width}: every field stays inside the booking card, Choose your vehicle is one line with Passengers under it, and WCAG text spacing scrolls nothing sideways`, async () => {
      for (const path of ["/book", "/", "/locations/jfk-airport"]) {
        const p = await open(ctx, P, path);
        const fit = () => p.evaluate(() => { const f = document.getElementById("book-form"), edge = f.getBoundingClientRect().right - parseFloat(getComputedStyle(f).paddingRight) + 0.5, h = document.getElementById("bk-opt-h"); return { out: [...f.querySelectorAll(".field input:not([type=hidden]), .field select, .field textarea")].filter((e) => e.getClientRects().length && e.getBoundingClientRect().right > edge).map((e) => e.id), h2: Math.round(h.getBoundingClientRect().height / parseFloat(getComputedStyle(h).lineHeight)), pax: document.getElementById("bk-pax-f").getBoundingClientRect().top >= h.getBoundingClientRect().bottom, side: document.documentElement.scrollWidth - document.documentElement.clientWidth }; });
        assert.deepEqual(await fit(), { out: [], h2: 1, pax: true, side: 0 }, path);
        await p.evaluate(() => { const s = document.createElement("style"); s.textContent = "*{line-height:1.5!important;letter-spacing:.12em!important;word-spacing:.16em!important}p{margin-bottom:2em!important}"; document.head.append(s); });
        assert.equal((await fit()).side, 0, `${path} with text spacing`);
        await p.close();
      }
    });
    await ctx.close();
  }
}
for (const [name, b] of ENGINES) {
  const ctx = await engineContext(b, P, { viewport: { width: 390, height: 844 } });
  await ctx.addInitScript(() => { window.__cls = 0; if ((PerformanceObserver.supportedEntryTypes || []).includes("layout-shift")) new PerformanceObserver((l) => { for (const e of l.getEntries()) e.hadRecentInput || (window.__cls += e.value); }).observe({ type: "layout-shift", buffered: true }); });
  await check(`B95 ${name} airport pages at 390 with pay.js held back 700 ms: the flight row has its final height from the first paint, so the late script moves nothing`, async () => {
    for (const path of ["/locations/jfk-airport", "/locations/laguardia-airport"]) {
      const p = await ctx.newPage();
      await p.route(/\/assets\/pay\.[\w-]+\.js$/, async (r) => { await new Promise((x) => setTimeout(x, 700)); await r.continue(); });
      await p.goto(`${P.base}${path}`, { waitUntil: "commit" });
      await p.waitForFunction(() => { const f = document.getElementById("book-form"); return f && getComputedStyle(f).containerType === "inline-size" && document.getElementById("bk-view"); });
      await p.waitForTimeout(150);
      const at = () => p.evaluate(() => [document.getElementById("book-form").classList.contains("is-js"), getComputedStyle(document.getElementById("bk-flight-status")).display, Math.round(document.getElementById("bk-view").getBoundingClientRect().top)]);
      const early = await at();
      await p.waitForFunction(() => document.getElementById("book-form").classList.contains("is-js"));
      await p.waitForTimeout(400);
      const late = await at();
      const v = await p.evaluate(() => window.__cls);
      assert.ok(!early[0] && early[1] === "none" && late[1] === "none" && early[2] === late[2] && v === 0, JSON.stringify([path, early, late, v]));
      await p.close();
    }
  });
  await ctx.close();
}
for (const [name, b] of ENGINES) {
  const ctx = await engineContext(b, P, { viewport: { width: 1440, height: 900 }, contrast: "more" });
  await check(`B96 ${name} with more contrast: the flight line and the list's second lines are white on the dark glass bar and ink on the light card`, async () => {
    for (const [path, want] of [["/", "rgb(255, 255, 255)"], ["/book", "rgb(15, 19, 25)"]]) {
      const p = await open(ctx, P, path);
      await place(p, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
      await p.click("#bk-to");
      await p.keyboard.type("lga");
      await p.waitForSelector("#bk-to-list .bk-opt__sub");
      assert.deepEqual(await p.evaluate(() => ["#bk-flight-status", "#bk-to-list .bk-opt__sub"].map((s) => getComputedStyle(document.querySelector(s)).color)), [want, want], path);
      await p.close();
    }
  });
  await ctx.close();
}
for (const [name, b] of ENGINES) {
  for (const [width, height] of [[390, 844], [1440, 900]]) {
    const ctx = await engineContext(b, P, { viewport: { width, height }, reducedMotion: "reduce" });
    await check(`B97 ${name} at ${width}: with Inside pickup and a typed sign name on step 1, Continue hides Where we meet, the sign name and the sign card, and Back to vehicles shows them again with the name`, async () => {
      const p = await open(ctx, P, "/book");
      await trip(p);
      await view(p);
      await priced(p);
      assert.equal(await p.evaluate(() => document.getElementById("bk-sign-f").classList.contains("is-shown")), false, "Curbside pickup, the default, has no sign name");
      await p.check("#bk-meet");
      await priced(p);
      assert.equal(await p.evaluate(() => document.getElementById("bk-sign-f").classList.contains("is-shown")), true);
      await p.fill("#bk-sign", ME.name);
      const seen = () => p.evaluate(() => ["bk-meet-f", "bk-sign-f", "bk-signcard"].map((i) => document.getElementById(i).getClientRects().length > 0));
      const first = await seen();
      await next(p);
      const pay = await seen();
      await p.click("#bk-back");
      await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
      assert.deepEqual([first, pay, await seen(), await p.inputValue("#bk-sign")], [[true, true, true], [false, false, false], [true, true, true], ME.name]);
      assert.deepEqual(p.errors, []);
      await p.close();
    });
    await ctx.close();
  }
}
for (const [name, b] of ENGINES) {
  const ctx = await engineContext(b, G, { viewport: { width: 390, height: 844 }, reducedMotion: "no-preference" });
  await check(`B98 ${name} with motion on, the drop-off at 390 and the pickup at 600 by 800, where the hero leaves room above it: a place list that opened above its field closes where it stands when a place is picked`, async () => {
    for (const [end, width, height] of [["to", 390, 844], ["from", 600, 800]]) {
      const p = await open(ctx, G, "/");
      await p.setViewportSize({ width, height });
      await p.click("#bk-view");
      await p.waitForFunction(() => document.getElementById("e-from").classList.contains("is-on"));
      await p.focus(`#bk-${end}`);
      await scrollIdle(p);
      await p.evaluate((e) => { const h = document.documentElement; h.style.scrollBehavior = "auto"; scrollBy(0, document.getElementById(`bk-${e}-f`).getBoundingClientRect().top - innerHeight * 0.7); h.style.scrollBehavior = ""; }, end);
      await scrollIdle(p);
      await p.keyboard.type("edition");
      const o = p.locator(`#bk-${end}-list [role=option]:has-text("The New York EDITION")`).first();
      await o.waitFor();
      await p.waitForFunction((e) => getComputedStyle(document.getElementById(`bk-${e}-pop`)).opacity === "1", end);
      assert.ok(await p.evaluate((e) => document.getElementById(`bk-${e}-f`).classList.contains("is-up"), end), `${end}: the list opens above the field`);
      await p.evaluate((e) => { const l = document.getElementById(`bk-${e}-pop`); window.__lt = []; const t0 = performance.now(); const f = () => { const s = getComputedStyle(l); if (s.display !== "none" && +s.opacity > 0.05) window.__lt.push(Math.round(l.getBoundingClientRect().top + scrollY)); performance.now() - t0 < 700 && requestAnimationFrame(f); }; requestAnimationFrame(f); }, end);
      await o.click();
      await p.waitForTimeout(800);
      const tops = await p.evaluate(() => window.__lt);
      assert.ok(tops.length && Math.max(...tops) - Math.min(...tops) <= 6, `${end}: ${tops.join(",")}`);
      assert.deepEqual(p.errors, []);
      await p.close();
    }
  });
  await ctx.close();
}
const LONG = { airline: "Lufthansa", number: "LH 400", origin: { city: "Frankfurt-am-Main", iata: "FRA" }, destination: { city: "New York", iata: "JFK" }, terminal: "1", scheduled: `${DATE} 12:55`, estimated: `${DATE} 13:40`, status: "Delayed", updated: "" };
const LATE = { airline: "Emirates", number: "EK 205", origin: { city: "Dubai", iata: "DXB" }, destination: { city: "New York", iata: "JFK" }, terminal: "8", scheduled: `${DATE} 23:55`, estimated: `${nyDate(4)} 00:40`, status: "Delayed", updated: "" };
async function answerWith(p, answers) {
  await p.route("**/api/flight", (route) => { const d = JSON.parse(route.request().postData() || "{}"); return d.probe || !answers[d.number] ? route.continue() : route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ kind: "ok", flight: answers[d.number] }) }); });
  if (!/JFK/.test(await p.inputValue("#bk-from"))) await place(p, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
  await place(p, "to", "350 5th Ave, New York, NY 10118");
  await pickDate(p, "#bk-date-btn", DATE);
  await p.keyboard.press("Escape");
}
for (const [name, b] of ENGINES) {
  for (const [path, width] of [["/", 768], ["/book", 768], ["/locations/jfk-airport", 700], ["/locations/manhattan", 900]]) {
    const ctx = await engineContext(b, G, { viewport: { width, height: 900 }, reducedMotion: "reduce" });
    await check(`B99 ${name} ${path} at ${width}: on a tablet a number that can be looked up reserves 101px, not 137, and a delayed long-origin answer with two buttons and an overnight one both fit it`, async () => {
      const p = await open(ctx, G, path);
      await answerWith(p, { LH400: LONG, EK205: LATE });
      const out = [];
      for (const [num, text] of [["LH400", "Delayed."], ["EK205", "Pick up at Terminal 8"]]) {
        await p.fill("#bk-flight", num);
        await p.waitForFunction((t) => document.getElementById("bk-flight-status").textContent.includes(t), text, { timeout: 6000 });
        await p.waitForTimeout(200);
        out.push([num, ...(await p.evaluate(() => { const s = document.getElementById("bk-flight-status"); return [parseFloat(getComputedStyle(s).minHeight), Math.round(s.getBoundingClientRect().height)]; }))]);
      }
      assert.ok(out.every(([, r, h]) => r <= 101 && h === r), JSON.stringify(out));
      assert.deepEqual(p.errors, []);
      await p.close();
    });
    await ctx.close();
  }
}
for (const [name, b] of ENGINES) {
  for (const [path, width] of [["/", 960], ["/locations/manhattan", 960], ["/book", 984], ["/book", 1024]]) {
    const ctx = await engineContext(b, G, { viewport: { width, height: 900 }, reducedMotion: "reduce" });
    await check(`B100 ${name} ${path} at ${width}: a delayed long-origin answer with two buttons fits the flight row's reserve, so the bar keeps its height when it lands${width >= 1024 ? ", and the reserve adds 2 px at most" : ""}`, async () => {
      const p = await open(ctx, G, path);
      await answerWith(p, { LH400: LONG });
      const bar = () => p.evaluate(() => Math.round(document.getElementById("bk-search").getBoundingClientRect().height));
      await p.click("#bk-flight");
      const idle = await bar();
      await p.keyboard.type("LH400");
      await p.waitForFunction(() => document.getElementById("bk-flight-status").classList.contains("is-on"));
      const typed = await bar();
      await p.waitForFunction(() => document.getElementById("bk-flight-status").textContent.includes("Pick up at Terminal 1"), null, { timeout: 6000 });
      await p.waitForTimeout(200);
      const found = await bar();
      assert.ok(found === typed && (width < 1024 || typed - idle <= 2), JSON.stringify({ idle, typed, found }));
      assert.deepEqual(p.errors, []);
      await p.close();
    });
    await ctx.close();
  }
}
const LONG2 = { ...LONG, number: "LH 405", scheduled: `${DATE} 23:55`, estimated: `${nyDate(4)} 00:40` };
for (const [name, b] of ENGINES) {
  for (const [path, width] of [["/", 320], ["/locations/jfk-airport", 330], ["/", 340], ["/book", 390], ["/", 1000], ["/book", 1000], ["/locations/manhattan", 1024], ["/book", 1024], ["/book", 1040]]) {
    const ctx = await engineContext(b, G, { viewport: { width, height: 900 }, reducedMotion: "reduce" });
    await check(`B116 ${name} ${path} at ${width}: a delayed answer that lands after midnight says Set pickup to with the time and gives the day to screen readers, fits the flight row's reserve with two buttons${width < 1024 ? ", a long origin too," : ""} so the bar keeps its height when it lands, and keeps its own height when it is pressed`, async () => {
      const p = await open(ctx, G, path);
      await answerWith(p, { EK205: LATE, LH405: LONG2 });
      const bar = () => p.evaluate(() => Math.round(document.getElementById("bk-search").getBoundingClientRect().height));
      const out = [];
      for (const num of width < 1024 ? ["EK205", "LH405"] : ["EK205"]) {
        await p.fill("#bk-flight", "");
        await p.click("#bk-flight");
        await p.keyboard.type(num);
        await p.waitForFunction(() => document.getElementById("bk-flight-status").classList.contains("is-on"));
        const typed = await bar();
        await p.waitForFunction(() => document.querySelector("#bk-flight-status button[data-d]"), null, { timeout: 6000 });
        await p.waitForTimeout(200);
        out.push([num, typed, await bar()]);
      }
      assert.ok(out.every(([, t, f]) => t === f), JSON.stringify(out));
      const day = await p.evaluate(() => fd(document.querySelector("#bk-flight-status button[data-d]").dataset.d));
      const btn = p.locator("#bk-flight-status button[data-d]");
      assert.deepEqual([await btn.evaluate((x) => x.firstChild.data), await p.getByRole("button", { name: `Set pickup to 12:40 AM on ${day}`, exact: true }).count()], ["Set pickup to 12:40 AM", 1]);
      const box = () => p.evaluate(() => Math.round(document.getElementById("bk-flight-status").getBoundingClientRect().height));
      const before = await box();
      await btn.click();
      await p.waitForTimeout(200);
      assert.deepEqual(await p.evaluate(() => { const x = document.querySelector("#bk-flight-status button[data-d]"); return [ED.value, ET.value, x.firstChild.data, x.textContent, x.getAttribute("aria-disabled"), document.getElementById("bk-status").textContent]; }), [nyDate(4), "00:40", "Pickup set to 12:40 AM", `Pickup set to 12:40 AM on ${day}`, "true", `Pickup time set to ${day}, 12:40 AM.`]);
      assert.equal(await box(), before);
      assert.deepEqual(p.errors, []);
      await p.close();
    });
    await ctx.close();
  }
}
const RD = nyDate(5), RET = (o) => ({ airline: "Lufthansa", origin: { city: "Frankfurt-am-Main", iata: "FRA" }, destination: { city: "New York", iata: "JFK" }, terminal: "1", estimated: "", status: "Expected", updated: "", ...o });
const RETURNS = { LH400: { kind: "ok", flight: RET({ number: "LH 400", scheduled: `${RD} 12:55`, estimated: `${RD} 13:40`, status: "Delayed" }) }, LH405: { kind: "ok", flight: RET({ number: "LH 405", scheduled: `${RD} 23:55`, estimated: `${nyDate(6)} 00:40`, status: "Delayed" }) }, LH402: { kind: "elsewhere", flight: RET({ number: "LH 402", destination: { city: "Newark", iata: "EWR" }, terminal: "B", scheduled: `${RD} 12:55` }) }, LH403: { kind: "none" } };
for (const [name, b] of ENGINES) {
  for (const [path, width] of [["/", 928], ["/", 1024], ["/locations/manhattan", 1100], ["/", 1440], ["/book", 984], ["/book", 1280]]) {
    const ctx = await engineContext(b, G, { viewport: { width, height: 900 }, reducedMotion: "reduce" });
    await check(`B117 ${name} ${path} at ${width}: from 55rem the return flight number opens its answer's room while it is typed, so EK 201, a delayed, an overnight, an elsewhere and a not-found answer land without moving the bar`, async () => {
      const p = await open(ctx, G, path);
      await p.route("**/api/flight", (route) => { const d = JSON.parse(route.request().postData() || "{}"); return d.probe || !RETURNS[d.number] ? route.continue() : route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(RETURNS[d.number]) }); });
      await place(p, "from", "350 5th Ave, New York, NY 10118");
      await place(p, "to", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
      await pickDate(p, "#bk-date-btn", DATE);
      await p.keyboard.press("Escape");
      await addReturn(p);
      await pickDate(p, "#bk-rdate-btn", RD);
      await p.keyboard.press("Escape");
      const bar = () => p.evaluate(() => Math.round(document.getElementById("bk-search").getBoundingClientRect().height));
      const out = [];
      for (const [num, text] of [["EK201", "EK 201 from Dubai"], ["LH400", "Delayed."], ["LH405", "now "], ["LH402", "Check the pickup airport."], ["LH403", "Check the number"]]) {
        await p.fill("#bk-rflight", "");
        await p.click("#bk-rflight");
        await p.keyboard.type(num);
        await p.waitForFunction(() => document.getElementById("bk-rflight-status").classList.contains("is-on"));
        const typed = await bar();
        await p.waitForFunction((t) => document.getElementById("bk-rflight-status").textContent.includes(t), text, { timeout: 6000 });
        await p.waitForTimeout(200);
        out.push([num, typed, await bar()]);
      }
      assert.ok(out.every(([, t, f]) => t === f), JSON.stringify(out));
      assert.deepEqual(p.errors, []);
      await p.close();
    });
    await ctx.close();
  }
}
const nyOff = (ms) => Date.parse(nyClock(ms).replace(" ", "T") + "Z") - Math.floor(ms / 6e4) * 6e4;
const nyAt = (date, time) => { const g = Date.parse(`${date}T${time}Z`); return g - nyOff(g - nyOff(g)); };
async function openAt(ctx, server, path, time) {
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/Failed to (load resource|preconnect)/.test(m.text()) && page.errors.push(m.text()));
  await page.clock.install({ time });
  await page.goto(`${server.base}${path}`, { waitUntil: "load" });
  return page;
}
const posts = (p) => { const a = []; p.on("request", (r) => r.url().endsWith("/api/book") && r.method() === "POST" && a.push(JSON.parse(r.postData() || "{}"))); return a; };
const dollars = (c) => "$" + (c / 100).toLocaleString("en-US");
const TIP_HINT = `Whole dollars, ${dollars(TIP_CUSTOM.min)} or more.`;
const TIP_ERROR = "Type the tip in whole dollars, or choose No tip.";
const OVER_MAX = "This takes the total over $999,999.99. Type a smaller amount, or choose No tip.";
const dialogTotal = (p) => p.evaluate(() => document.getElementById("bk-tipd-t").textContent.replace(/\s+/g, " "));
const lastGratuity = (p) => panel(p).then((x) => x.lines.filter(([l]) => /^Tip\b/.test(l)));
async function toDialog(p, meet = true) {
  await trip(p);
  await view(p);
  await priced(p);
  if (meet) await p.check("#bk-meet-no");
  await priced(p);
  await next(p);
  await priced(p);
  await details(p);
  await p.click("#bk-submit");
  await p.waitForSelector("#bk-tipd[open]");
}
const WA_HELLO = "Hi NYC LUX RIDE, I'd like to book a ride.";
const chipText = (p) => p.$$eval("#bk-tip label", (l) => l.map((x) => [...x.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("")));
const formChips = (p) => p.$$eval("#bk-tip-opts label", (l) => l.map((x) => [...x.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("")));

for (const [width, height] of [[390, 844], [1440, 900]]) {
  const touch = width < 1024;
  const ctx = await context(P, { viewport: { width, height }, ...(touch ? { hasTouch: true, isMobile: true } : {}) });
  await check(`B101 at ${width}, Custom amount in the tip dialog (owner requests 1 and 9): the six choices in order, Custom amount read by its name, an arrow key from No tip reaches Custom amount and shows the whole dollar amount with its hint while focus stays in the choices, a ${touch ? "tap" : "click"} on Custom amount moves focus to the amount, the total follows each key at once with no price request, $40, 40.00 and 040 read as 40 and show as 40 once the field is left, 0 adds no tip and gets the amount message once the field is left, as any amount under $1, no price request ever carries a tip, even while the price is hidden, and the Pay request carries the typed amount`, async () => {
    const p = await open(ctx, P, "/book");
    const sent = posts(p);
    await toDialog(p);
    assert.deepEqual(await chipText(p), ["No tip", "25%", "20%", "15%", "10%", "Custom amount"]);
    assert.deepEqual([await p.getByRole("radio", { name: "Custom amount" }).count(), await p.evaluate(() => document.querySelectorAll("[name=tip]:checked").length), await p.isVisible("#bk-tipamt")], [1, 0, false]);
    await p.focus("#bk-t-0");
    await p.keyboard.press("ArrowLeft");
    await p.waitForFunction(() => document.getElementById("bk-t-custom").checked);
    assert.deepEqual([await p.evaluate(() => document.activeElement.id), await p.isVisible("#bk-tipamt"), await p.textContent("#bk-tipamt-h"), await p.evaluate(() => document.getElementById("bk-tipamt").labels[0].innerText.trim())], ["bk-t-custom", true, TIP_HINT, "Amount in dollars"], "an arrow key chooses Custom amount, shows the amount and keeps focus in the choices");
    assert.deepEqual(await p.evaluate(() => { const i = document.getElementById("bk-tipamt"); return [i.inputMode, i.getAttribute("pattern"), i.getAttribute("aria-describedby"), getComputedStyle(i.parentElement, "::before").content.replace(/\s*\/\s*""$/, "")]; }), ["numeric", "[0-9,]*", "bk-tipamt-h", '"$"'], "a number keypad that takes commas, the hint read with the field and a dollar sign in front");
    await p.keyboard.press("ArrowRight");
    await p.waitForFunction(() => document.getElementById("bk-t-0").checked);
    assert.equal(await p.isVisible("#bk-tipamt"), false, "No tip hides the amount");
    if (touch) await p.tap('label[for="bk-t-custom"]');
    else await p.click('label[for="bk-t-custom"]');
    await p.waitForFunction(() => document.activeElement.id === "bk-tipamt", null, { timeout: 3000 });
    const n0 = sent.length;
    await p.keyboard.type("40");
    await p.waitForFunction((t) => document.getElementById("bk-tipd-t").textContent.endsWith(t), cash(TOTAL + 4000));
    await p.waitForTimeout(700);
    assert.deepEqual([sent.length - n0, await p.$eval("#price-total", (x) => (x.firstChild || {}).textContent), await lastGratuity(p)], [0, cash(TOTAL + 4000), [["Tip", "$40.00"]]], "the dialog adds the typed dollars at once with no price request, and the price box adds them as its tip line");
    assert.deepEqual([await p.$eval("#bk-tot-v", (x) => x.firstChild.textContent), ...(touch ? [] : [await p.$eval("#bk-side #price-total", (x) => x.firstChild.textContent)])], [cash(TOTAL + 4000), ...(touch ? [] : [cash(TOTAL + 4000)])], "the total above the buttons and the side card follow");
    for (const v of ["$40", "40.00", "040", "40."]) {
      await p.fill("#bk-tipamt", v);
      await p.waitForFunction((t) => document.getElementById("bk-tipd-t").textContent.endsWith(t), cash(TOTAL + 4000));
      await p.click("#bk-tipd-h");
      await p.waitForFunction(() => document.getElementById("bk-tipamt").value === "40", null, { timeout: 3000 });
      assert.deepEqual([sent.length - n0, await p.isVisible("#e-tip_amount")], [0, false], `${v} reads as 40 and shows as 40 once the field is left, so the dollar sign in front is never doubled`);
    }
    await p.fill("#bk-tipamt", "0");
    await p.waitForFunction((t) => document.getElementById("bk-tipd-t").textContent.endsWith(t), cash(TOTAL));
    assert.deepEqual([await lastGratuity(p), await p.$eval("#price-total", (x) => (x.firstChild || {}).textContent)], [[], cash(TOTAL)], "0 adds no tip");
    await p.click("#bk-tipd-h");
    await p.waitForTimeout(300);
    assert.deepEqual([await p.isVisible("#e-tip_amount"), await p.getAttribute("#bk-tipamt", "aria-invalid"), await p.textContent("#e-tip_amount"), await lastGratuity(p)], [true, "true", ERRORS.tip_amount.text, []], "0 gets the amount message once the field is left and adds nothing");
    await p.click("#bk-tipd-x");
    await p.waitForFunction(() => !document.getElementById("bk-tipd").open);
    await p.click("#bk-back");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
    await priced(p);
    let n = sent.length;
    await pax(p, 2);
    await priced(p);
    await pax(p, 7);
    await priced(p);
    await p.click('label[for="bk-c-suv"]');
    await p.waitForSelector("#q-seats.is-on");
    await p.waitForTimeout(400);
    await pax(p, 5);
    await priced(p);
    assert.ok(sent.slice(n).length >= 3 && sent.slice(n).every((b) => !("tip" in b) && !("tip_amount" in b)), `no price request carries a tip, even while the price is hidden: ${JSON.stringify(sent.slice(n).map((b) => [b.action, b.tip, b.tip_amount]))}`);
    await pax(p, 1);
    await priced(p);
    await next(p);
    await priced(p);
    await p.click("#bk-submit");
    await p.waitForSelector("#bk-tipd[open]");
    assert.equal(await p.evaluate(() => document.querySelectorAll("[name=tip]:checked").length + document.getElementById("bk-tipamt").value), "0", "the dialog opens again with nothing chosen and no amount");
    await p.check("#bk-t-custom");
    await p.fill("#bk-tipamt", "$40");
    const [req] = await Promise.all([p.waitForRequest((r) => r.url().endsWith("/api/book") && JSON.parse(r.postData() || "{}").action === "pay"), p.click("#bk-tipd-go")]);
    const body = JSON.parse(req.postData());
    assert.deepEqual([body.tip, body.tip_amount, body.shown_cents], ["custom", "40", TOTAL + 4000], "only the Pay request carries the tip, with the shown total");
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await check(`B101 at ${width}, Custom amount in the tip dialog: Continue to payment checks the amount (empty, 1000000, 40.5 and abc) with its message as wide as the choices and focus on the amount, No tip takes it away, a typed mistake shows on leaving the field, a valid amount clears it at once, amounts above the old $500 limit are fine, a tip above the ride asks once, a total over Stripe's maximum found on the pay press keeps the dialog open with its message, 20% hides the field and Custom amount brings 40 back, the messages carry the trip as priced with no tip, the pay post carries custom and 40, and the confirmation shows the line with a skeleton of the same rows and CLS 0`, async () => {
    const p = await open(ctx, P, "/book");
    await toDialog(p);
    await p.click('label[for="bk-t-custom"]');
    for (const v of ["", "1000000", "40.5", "abc"]) {
      await p.fill("#bk-tipamt", v);
      await p.waitForTimeout(300);
      await p.click("#bk-tipd-go");
      await p.waitForFunction(() => document.getElementById("e-tip_amount").classList.contains("is-on"));
      assert.deepEqual([await p.textContent("#e-tip_amount"), await p.evaluate(() => document.activeElement.id), await p.getAttribute("#bk-tipamt", "aria-invalid"), await p.textContent("#bk-tipd-s"), new URL(p.url()).pathname, await p.evaluate(() => document.getElementById("bk-tipd").open)], [TIP_ERROR, "bk-tipamt", "true", TIP_ERROR, "/book", true], `Continue to payment stops on ${JSON.stringify(v)}`);
    }
    const fit = await p.evaluate(() => { const e = document.getElementById("e-tip_amount"), w = (x) => Math.round(x.getBoundingClientRect().width); return [w(e) === w(document.getElementById("bk-tip")), w(document.querySelector("#bk-tipd .bk-tipamt__in")), Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight))]; });
    assert.ok(fit[0] && fit[1] === 192 && fit[2] <= (width < 1024 ? 2 : 1), `the message takes the width of the choices and only the amount stays 12rem wide: ${JSON.stringify(fit)}`);
    await p.click('label[for="bk-t-0"]');
    await p.waitForFunction(() => !document.getElementById("e-tip_amount").classList.contains("is-on"), null, { timeout: 3000 });
    assert.equal(await p.getAttribute("#bk-tipamt", "aria-invalid"), null, "No tip, as the message says, takes the mistake away");
    await p.click('label[for="bk-t-custom"]');
    await p.waitForFunction(() => document.activeElement.id === "bk-tipamt", null, { timeout: 3000 });
    await p.fill("#bk-tipamt", "4o");
    await p.click("#bk-tipd-h");
    await p.waitForFunction(() => document.getElementById("e-tip_amount").classList.contains("is-on"));
    assert.equal(await p.textContent("#e-tip_amount"), TIP_ERROR, "a typed mistake shows when the field is left");
    await p.fill("#bk-tipamt", "40");
    await p.waitForFunction(() => !document.getElementById("e-tip_amount").classList.contains("is-on"));
    assert.equal(await p.getAttribute("#bk-tipamt", "aria-invalid"), null, "a valid amount clears it at once");
    for (const [v, add] of [["501", 50100], ["999999", 99999900]]) {
      await p.fill("#bk-tipamt", v);
      await p.waitForFunction((t) => document.getElementById("bk-tipd-t").textContent.endsWith(t), cash(TOTAL + add));
      assert.deepEqual([await p.getAttribute("#bk-tipamt", "aria-invalid"), await p.isVisible("#e-tip_amount"), await p.textContent("#bk-tipamt-h")], [null, false, TIP_HINT], `${v} is a gratuity above the old $500 limit`);
    }
    await p.click("#bk-tipd-go");
    await p.waitForFunction(() => document.getElementById("bk-tipamt-h").textContent === "That's more than the ride price. Press Continue to payment again to keep it.");
    assert.deepEqual([await p.evaluate(() => document.getElementById("bk-tipd").open), await p.textContent("#bk-tipd-s")], [true, "That's more than the ride price. Press Continue to payment again to keep it."], "a gratuity above the ride asks once");
    await p.click("#bk-tipd-go");
    await p.waitForFunction(() => document.getElementById("e-tip_amount").classList.contains("is-on") && document.getElementById("e-tip_amount").textContent.startsWith("This takes"), null, { timeout: 8000 });
    assert.deepEqual([new URL(p.url()).pathname, await p.evaluate(() => document.getElementById("bk-tipd").open), await p.getAttribute("#bk-tipamt", "aria-invalid"), await p.isVisible("#e-tip_amount"), await p.textContent("#e-tip_amount"), await p.evaluate(() => document.activeElement.id)], ["/book", true, "true", true, OVER_MAX, "bk-tipamt"], "a total over Stripe's maximum for one payment stops on the pay press, and the dialog says the total is too large on the amount");
    assert.ok((await p.textContent("#bk-tipd-s")).includes(OVER_MAX), "and its status line says the same");
    await p.fill("#bk-tipamt", "4o");
    await p.click("#bk-tipd-h");
    await p.waitForFunction((t) => document.getElementById("e-tip_amount").textContent === t && document.getElementById("e-tip_amount").classList.contains("is-on"), TIP_ERROR);
    await p.fill("#bk-tipamt", "40");
    await p.waitForFunction(() => !document.getElementById("e-tip_amount").classList.contains("is-on"));
    await p.waitForFunction((t) => document.getElementById("bk-tipd-t").textContent.endsWith(t), cash(TOTAL + 4000));
    await p.click('label[for="bk-t-20"]');
    assert.deepEqual([await p.isVisible("#bk-tipamt"), await dialogTotal(p), await p.textContent('label[for="bk-t-20"]'), await lastGratuity(p)], [false, `Total ${cash(TOTAL + percentCents(FARE, "20"))}`, "20%", [["Tip (20%)", cash(percentCents(FARE, "20"))]]]);
    await p.click('label[for="bk-t-custom"]');
    await p.waitForFunction((t) => document.getElementById("bk-tipd-t").textContent.endsWith(t), cash(TOTAL + 4000));
    assert.deepEqual([await p.isVisible("#bk-tipamt"), await p.inputValue("#bk-tipamt")], [true, "40"], "Custom amount brings back what was typed");
    await p.evaluate(() => xl());
    const wa = await waText(p, "#q-wa"), mail = decodeURIComponent((await p.getAttribute("#q-mail", "href")).split("&body=")[1] || "");
    for (const t of [wa, mail]) assert.ok(t.includes(`\nVehicle: Business SUV\nTotal shown: ${cash(TOTAL)}\n`) && !t.includes("Gratuity"), `both messages carry the trip as priced, with no tip, which is chosen only for the online payment: ${t}`);
    await p.route("**/api/book?session_id=*", async (route) => { await new Promise((r) => setTimeout(r, 900)); await route.continue().catch(() => {}); });
    const [req] = await Promise.all([p.waitForRequest((r) => r.url().endsWith("/api/book") && JSON.parse(r.postData() || "{}").action === "pay"), p.waitForURL(/\/booking-confirmed/), p.click("#bk-tipd-go")]);
    const body = JSON.parse(req.postData());
    assert.deepEqual([body.tip, body.tip_amount, body.meet, body.shown_cents], ["custom", "40", "", TOTAL + 4000]);
    const rows = await p.$$eval("#cf-lines tr", (r) => r.map((x) => x.cells[0].textContent));
    assert.deepEqual(rows, ["Fare", "Service fee", "Tolls", "Tip"], "the skeleton already has the gratuity row");
    await p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
    await p.waitForTimeout(300);
    assert.deepEqual(await p.$$eval("#cf-lines tr", (r) => r.map((x) => [x.cells[0].textContent, x.cells[1].textContent])), [...AIRPORT_LINES, ["Tip", "$40.00"]]);
    assert.equal(await p.textContent("#cf-total"), cash(TOTAL + 4000));
    const [value, shifts] = await cls(p);
    assert.equal(value, 0, shifts.join(" | "));
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await check(`B101 at ${width}, a wrong amount still in the field when the rider ${touch ? "taps" : "clicks"} Continue to payment: the press lands on the button, then the message shows under the amount and Continue to payment moves focus to it, both times, with no Email or WhatsApp while the trip can be paid online`, async () => {
    const p = await open(ctx, P, "/book");
    await p.evaluate(() => document.getElementById("q-mail").addEventListener("click", (e) => e.preventDefault()));
    await toDialog(p, false);
    if (touch) await p.tap('label[for="bk-t-custom"]');
    else await p.click('label[for="bk-t-custom"]');
    await p.waitForFunction(() => document.activeElement.id === "bk-tipamt", null, { timeout: 3000 });
    await p.keyboard.type("1000000");
    await p.waitForTimeout(500);
    const press = (sel) => (touch ? p.tap(sel) : p.click(sel));
    assert.equal(await p.isVisible("#e-tip_amount"), false, "no message while the amount is being typed");
    await press("#bk-tipd-go");
    await p.waitForFunction((t) => document.getElementById("bk-tipd-s").textContent === t, TIP_ERROR, { timeout: 3000 });
    assert.deepEqual([await p.evaluate(() => document.activeElement.id), await p.isVisible("#e-tip_amount"), new URL(p.url()).pathname, await p.evaluate(() => document.getElementById("bk-tipd").open)], ["bk-tipamt", true, "/book", true], "the press reached Continue to payment, which checks the amount and moves focus to it");
    await p.fill("#bk-tipamt", "40");
    await p.waitForFunction(() => !document.getElementById("e-tip_amount").classList.contains("is-on"));
    await p.fill("#bk-tipamt", "abc");
    await p.waitForTimeout(500);
    assert.equal(await p.isVisible("#e-tip_amount"), false, "a new mistake shows no message before the field is left");
    assert.deepEqual([await p.isVisible("#q-mail"), await p.isVisible("#q-wa")], [false, false], "no Email or WhatsApp while the trip can be paid online");
    await press("#bk-tipd-go");
    await p.waitForFunction(() => document.getElementById("e-tip_amount").classList.contains("is-on"), null, { timeout: 3000 });
    assert.deepEqual([await p.evaluate(() => document.activeElement.id), await p.evaluate(() => document.getElementById("bk-tipd").open)], ["bk-tipamt", true], "the second press reached Continue to payment too");
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await check(`B101 at ${width}, the tip on step 1 (owner request 1, back beside the dialog): the dialog's six choices in its order with no dollar figures and none chosen, Custom amount read by its name, an arrow key from No tip reaches Custom amount and shows the whole dollar amount with the dialog's hint while focus stays in the chips, a ${touch ? "tap" : "click"} on Custom amount moves focus to the amount, the total follows each key at once with no price request, $40, 40.00 and 040 read as 40 and show as 40 once the field is left, 0 adds no tip and gets the amount message once the field is left, as any amount under $1, a typed mistake shows on leaving the field and a valid amount clears it, no price request carries the tip, and the choice holds while the price is hidden and comes back with it`, async () => {
    const p = await open(ctx, P, "/book");
    const sent = posts(p);
    await trip(p);
    await view(p);
    await priced(p);
    await p.check("#bk-meet-no");
    await priced(p);
    assert.deepEqual(await formChips(p), await chipText(p), "the same choices as the dialog");
    assert.deepEqual(await formChips(p), ["No tip", "25%", "20%", "15%", "10%", "Custom amount"]);
    assert.deepEqual(await p.$$eval("#bk-tip-opts label", (l) => l.map((x) => [x.children.length, /\$\s*\d/.test(x.textContent)])), Array(6).fill([1, false]), "no choice shows a dollar figure, only its input and its words");
    assert.deepEqual([await p.getByRole("radio", { name: "Custom amount" }).count(), await p.evaluate(() => document.querySelectorAll("[name=tip_form]:checked, [name=tip]:checked").length), await p.isVisible("#bk-tip-amt"), await lastGratuity(p)], [1, 0, false, []]);
    await p.focus("#bk-ti-0");
    await p.keyboard.press("ArrowLeft");
    await p.waitForFunction(() => document.getElementById("bk-ti-custom").checked);
    assert.deepEqual([await p.evaluate(() => document.activeElement.id), await p.isVisible("#bk-tip-amt"), await p.textContent("#bk-tip-amt-h"), await p.evaluate(() => document.getElementById("bk-tip-amt").labels[0].innerText.trim())], ["bk-ti-custom", true, TIP_HINT, "Amount in dollars"], "an arrow key chooses Custom amount, shows the amount and keeps focus in the chips");
    assert.deepEqual(await p.evaluate(() => { const i = document.getElementById("bk-tip-amt"); return [i.inputMode, i.name, i.getAttribute("pattern"), i.getAttribute("aria-describedby"), getComputedStyle(i.parentElement, "::before").content.replace(/\s*\/\s*""$/, "")]; }), ["numeric", "", null, "bk-tip-amt-h", '"$"'], "a number keypad with no name and no pattern, so it never posts and never holds a post, the hint read with the field and a dollar sign in front");
    await p.keyboard.press("ArrowRight");
    await p.waitForFunction(() => document.getElementById("bk-ti-0").checked);
    assert.equal(await p.isVisible("#bk-tip-amt"), false, "No tip hides the amount");
    if (touch) await p.tap('label[for="bk-ti-custom"]');
    else await p.click('label[for="bk-ti-custom"]');
    await p.waitForFunction(() => document.activeElement.id === "bk-tip-amt", null, { timeout: 3000 });
    const n0 = sent.length;
    await p.keyboard.type("40");
    await p.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(TOTAL + 4000));
    await p.waitForTimeout(700);
    assert.deepEqual([sent.length - n0, await lastGratuity(p)], [0, [["Tip", "$40.00"]]], "the price box adds the typed dollars at once with no price request");
    assert.deepEqual([await p.$eval("#bk-tot-v", (x) => x.firstChild.textContent), ...(touch ? [] : [await p.$eval("#bk-side #price-total", (x) => x.firstChild.textContent)])], [cash(TOTAL + 4000), ...(touch ? [] : [cash(TOTAL + 4000)])], "the total above the buttons and the side card follow");
    for (const v of ["$40", "40.00", "040", "40."]) {
      await p.fill("#bk-tip-amt", v);
      await p.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(TOTAL + 4000));
      await p.click("#bk-opt-h");
      await p.waitForFunction(() => document.getElementById("bk-tip-amt").value === "40", null, { timeout: 3000 });
      assert.deepEqual([sent.length - n0, await p.isVisible("#e-tip-amt")], [0, false], `${v} reads as 40 and shows as 40 once the field is left, so the dollar sign in front is never doubled`);
    }
    await p.fill("#bk-tip-amt", "0");
    await p.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(TOTAL));
    assert.deepEqual(await lastGratuity(p), [], "0 adds no tip");
    await p.click("#bk-opt-h");
    await p.waitForTimeout(300);
    assert.deepEqual([await p.isVisible("#e-tip-amt"), await p.getAttribute("#bk-tip-amt", "aria-invalid"), await p.textContent("#e-tip-amt"), await lastGratuity(p)], [true, "true", ERRORS.tip_amount.text, []], "0 gets the amount message once the field is left and adds nothing");
    await p.fill("#bk-tip-amt", "abc");
    await p.click("#bk-opt-h");
    await p.waitForFunction(() => document.getElementById("e-tip-amt").classList.contains("is-on"), null, { timeout: 3000 });
    assert.deepEqual([await p.textContent("#e-tip-amt"), await p.getAttribute("#bk-tip-amt", "aria-invalid"), (await p.getAttribute("#bk-tip-amt", "aria-describedby")).split(" ").includes("e-tip-amt"), await lastGratuity(p)], [TIP_ERROR, "true", true, []], "a typed mistake shows its message on leaving the field and adds no tip");
    await p.fill("#bk-tip-amt", "40");
    await p.waitForFunction(() => !document.getElementById("e-tip-amt").classList.contains("is-on") && !document.getElementById("bk-tip-amt").hasAttribute("aria-invalid"), null, { timeout: 3000 });
    await p.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(TOTAL + 4000));
    await pax(p, 7);
    await priced(p);
    await p.click('label[for="bk-c-suv"]');
    await p.waitForFunction(() => document.getElementById("price").hidden && document.getElementById("bk-tip-f").disabled);
    await p.waitForSelector("#q-seats.is-on");
    await p.waitForTimeout(400);
    await pax(p, 5);
    await priced(p);
    assert.deepEqual([await p.isChecked("#bk-ti-custom"), await p.inputValue("#bk-tip-amt"), await lastGratuity(p), await p.evaluate(() => document.getElementById("bk-tip-f").disabled)], [true, "40", [["Tip", "$40.00"]], false], "the choice holds while the price is hidden and comes back with it");
    assert.ok(sent.slice(n0).length >= 3 && sent.slice(n0).every((b) => !("tip" in b) && !("tip_amount" in b) && !("tip_form" in b)), `no price request carries the tip: ${JSON.stringify(sent.slice(n0).map((b) => [b.action, b.tip, b.tip_amount, b.tip_form]))}`);
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await ctx.close();
}

{
  const ctx = await context(P, { viewport: { width: 390, height: 844 } });
  await check("B102 one line under the amount of the tip dialog and under each mobile number on step 2: the row draws it at rest, darker once a number is typed, 2 px on hover and focus, red when invalid, 3 px when invalid with focus, the hover never replacing the red, at 390 and 1440, and in forced colors a 1 px system line on the row only with the face and the focus outline in Highlight", async () => {
    const look = (page, input) => page.evaluate((id) => {
      const i = document.getElementById(id), r = i.closest(".bk-row"), ci = getComputedStyle(i), cr = getComputedStyle(r);
      const px = (s) => { const x = s.match(/(-?\d+(?:\.\d+)?)px/g) || []; return x.map(parseFloat); };
      return { input: [ci.boxShadow, parseFloat(ci.borderBottomWidth) || 0], row: cr.boxShadow, rowB: parseFloat(cr.borderBottomWidth) || 0, ink: cr.boxShadow.replace(/\s*-?\d+(\.\d+)?px/g, "").replace("inset", "").trim(), w: Math.max(0, ...px(cr.boxShadow).map((v) => -v)) };
    }, input);
    const lines = async (page, id, away, vp) => {
      const rest = await look(page, id);
      assert.deepEqual([rest.input, rest.w, rest.rowB], [["none", 0], 1, 0], `${id} ${vp.width} at rest: the input draws nothing, the row one 1 px line ${JSON.stringify(rest)}`);
      if (vp.width >= 1024) {
        await page.hover(`#${id}`);
        const hov = await look(page, id);
        assert.deepEqual([hov.input, hov.w], [["none", 0], 2], `${id} hover ${JSON.stringify(hov)}`);
      }
      await page.focus(`#${id}`);
      const foc = await look(page, id);
      assert.deepEqual([foc.input, foc.w], [["none", 0], 2], `${id} focus ${JSON.stringify(foc)}`);
      assert.notEqual(foc.ink, rest.ink, `${id}: focus turns the line gold`);
      await page.evaluate((x) => document.getElementById(x).setAttribute("aria-invalid", "true"), id);
      const bad = await look(page, id);
      assert.deepEqual([bad.input, bad.w], [["none", 0], 3], `${id} invalid with focus ${JSON.stringify(bad)}`);
      await page.focus(away);
      const bad2 = await look(page, id);
      assert.deepEqual([bad2.input, bad2.w], [["none", 0], 2], `${id} invalid ${JSON.stringify(bad2)}`);
      if (vp.width >= 1024) {
        await page.hover(`#${id}`);
        const bh = await look(page, id);
        assert.deepEqual([bh.w, bh.ink], [2, bad2.ink], `${id}: hover keeps the red line ${JSON.stringify(bh)}`);
        await page.mouse.move(0, 0);
      }
      await page.evaluate((x) => document.getElementById(x).removeAttribute("aria-invalid"), id);
    };
    for (const vp of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
      const q = await open(ctx, P, "/book");
      await q.setViewportSize(vp);
      await toDialog(q, false);
      await q.click('label[for="bk-t-custom"]');
      await q.click("#bk-tipd-h");
      await lines(q, "bk-tipamt", "#bk-tipd-h", vp);
      await q.emulateMedia({ forcedColors: "active" });
      const fq = await look(q, "bk-tipamt");
      assert.deepEqual([fq.input[1], fq.rowB], [0, 1], `bk-tipamt forced colors: one system line on the row ${JSON.stringify(fq)}`);
      assert.deepEqual(q.errors, []);
      await q.close();
      const p = await open(ctx, P, "/book");
      await p.setViewportSize(vp);
      await trip(p);
      await view(p);
      await priced(p);
      await next(p);
      await priced(p);
      await p.check("#bk-r-other");
      for (const id of ["bk-phone", "bk-pphone"]) await lines(p, id, "#bk-name", vp);
      await p.fill("#bk-phone", "212 555 0100");
      await p.focus("#bk-name");
      const filled = await look(p, "bk-phone"), empty = await look(p, "bk-pphone");
      assert.ok(filled.w === 1 && filled.ink !== empty.ink, `a typed number darkens its line: ${filled.ink} ${empty.ink}`);
      await p.emulateMedia({ forcedColors: "active" });
      for (const id of ["bk-phone", "bk-pphone"]) {
        const fc = await look(p, id);
        assert.deepEqual([fc.input[1], fc.rowB], [0, 1], `${id} forced colors: one system line on the row ${JSON.stringify(fc)}`);
      }
      assert.deepEqual(await p.evaluate(() => { const f = document.getElementById("bk-phone-face"); return [getComputedStyle(f).display, f.getBoundingClientRect().width > 40, getComputedStyle(document.getElementById("bk-phone-cc")).opacity]; }), ["flex", true, "0"], "forced colors keep the face, the select stays invisible over it");
      await p.focus("#bk-phone-cc");
      await p.keyboard.press("Shift+Tab");
      await p.keyboard.press("Tab");
      assert.equal(await p.evaluate(() => document.activeElement.id), "bk-phone-cc");
      assert.deepEqual(await p.evaluate(() => { const c = getComputedStyle(document.querySelector("#bk-phone-f .bk-cc")); return [c.outlineStyle, parseFloat(c.outlineWidth) >= 2]; }), ["solid", true], "the keyboard focus ring is drawn on the face");
      await p.emulateMedia({ forcedColors: "none" });
      assert.deepEqual(await p.evaluate(() => ["bk-phone-cc", "bk-pphone-cc"].map((id) => getComputedStyle(document.getElementById(id)).fontSize)), ["16px", "16px"], "the selects keep 16px, so iOS does not zoom");
      assert.deepEqual(p.errors, []);
      await p.close();
    }
  });
  await ctx.close();
}

for (const width of [320, 340, 359, 360, 375, 390]) {
  const ctx = await context(P, { viewport: { width, height: 844 } });
  await check(`B103 at ${width}, the six tip choices in the dialog sit in three even rows of two with targets of at least 44 by 44 px, the mobile row and the amount fit with no sideways scroll`, async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    assert.ok((await overflow(p)) <= 0, `overflow on step 1 ${await overflow(p)}`);
    await next(p);
    await priced(p);
    await details(p);
    await p.click("#bk-submit");
    await p.waitForSelector("#bk-tipd[open]");
    await p.click('label[for="bk-t-custom"]');
    await p.waitForTimeout(200);
    const rows = await p.$$eval("#bk-tip label", (l) => { const m = new Map(); for (const x of l) { const t = Math.round(x.getBoundingClientRect().top); m.set(t, (m.get(t) || 0) + 1); } return [...m.values()]; });
    assert.deepEqual(rows, [2, 2, 2], `${rows.join(" + ")} choices per row`);
    assert.ok(await p.$$eval("#bk-tip label", (l) => Math.max(...l.map((x) => x.getBoundingClientRect().width)) - Math.min(...l.map((x) => x.getBoundingClientRect().width)) <= 1), "the choices share one width");
    assert.ok(await p.$$eval("#bk-tip label", (l) => l.every((x) => x.getBoundingClientRect().width >= 44 && x.getBoundingClientRect().height >= 44)), "every choice is at least 44 by 44 px");
    assert.ok(await p.evaluate(() => { const d = document.getElementById("bk-tipd"); return d.scrollWidth <= d.clientWidth + 1 && [...d.querySelectorAll("#bk-tip label, .bk-tipamt__in, #bk-tipd-go")].every((x) => x.getBoundingClientRect().right <= document.documentElement.clientWidth); }), "the dialog has no sideways scroll");
    await p.fill("#bk-tipamt", "40");
    await p.keyboard.press("Escape");
    await p.waitForFunction(() => !document.getElementById("bk-tipd").open);
    await p.check("#bk-r-other");
    await p.waitForTimeout(200);
    assert.ok((await overflow(p)) <= 0, `overflow ${await overflow(p)}`);
    assert.ok(await p.evaluate(() => [...document.querySelectorAll(".bk-tel")].every((r) => r.scrollWidth <= r.clientWidth + 1 && r.getBoundingClientRect().right <= document.documentElement.clientWidth)), "the country face and the number fit their row");
    await p.close();
  });
  await check(`B103 at ${width}, the six tip choices on step 1 sit in three even rows of two, as in the dialog, with targets of at least 44 by 44 px, the mobile row and the amount fit with no sideways scroll`, async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    await p.click('label[for="bk-ti-custom"]');
    await p.waitForTimeout(200);
    const rows = await p.$$eval("#bk-tip-opts label", (l) => { const m = new Map(); for (const x of l) { const t = Math.round(x.getBoundingClientRect().top); m.set(t, (m.get(t) || 0) + 1); } return [...m.values()]; });
    assert.deepEqual(rows, [2, 2, 2], `${rows.join(" + ")} choices per row`);
    assert.ok(await p.$$eval("#bk-tip-opts label", (l) => Math.max(...l.map((x) => x.getBoundingClientRect().width)) - Math.min(...l.map((x) => x.getBoundingClientRect().width)) <= 1), "the chips share one width");
    assert.ok(await p.$$eval("#bk-tip-opts label", (l) => new Set(l.map((x) => Math.round(x.getBoundingClientRect().height))).size === 1 && l.every((x) => x.getBoundingClientRect().width >= 44 && x.getBoundingClientRect().height >= 44)), "every chip is at least 44 by 44 px, all of one height");
    assert.ok((await overflow(p)) <= 0, `overflow on step 1 ${await overflow(p)}`);
    await p.fill("#bk-tip-amt", "40");
    await next(p);
    await priced(p);
    await p.check("#bk-r-other");
    await p.waitForTimeout(200);
    assert.ok((await overflow(p)) <= 0, `overflow ${await overflow(p)}`);
    assert.ok(await p.evaluate(() => [...document.querySelectorAll(".bk-tel")].every((r) => r.scrollWidth <= r.clientWidth + 1 && r.getBoundingClientRect().right <= document.documentElement.clientWidth)), "the country face and the number fit their row");
    await p.close();
  });
  await ctx.close();
}

{
  const ctx = await context(P);
  const cases = [
    ["2026-10-19T10:46:20-04:00", "2026-10-19", "11:30", "Today", "11:30 AM"],
    ["2026-10-19T10:25:01-04:00", "2026-10-19", "11:10", "Today", "11:10 AM"],
    ["2026-10-19T23:16:00-04:00", "2026-10-20", "00:00", "Tomorrow", "12:00 AM"],
    ["2026-12-31T23:30:00-05:00", "2027-01-01", "00:10", "Tomorrow", "12:10 AM"],
    ["2026-11-01T00:30:00-04:00", "2026-11-01", "02:00", "Today", "2:00 AM"],
    ["2027-03-14T01:28:00-05:00", "2027-03-14", "03:10", "Today", "3:10 AM"],
  ];
  await check("B104 the pickup date and time fill in by themselves (owner request 2) with the first 10 minute slot at least MIN_NOTICE_MINUTES and AUTO_LEAD_MINUTES ahead outside a clock change hour, labeled Today or Tomorrow, with no request on load, on /book and on /", async () => {
    for (const [now, date, time, day, label] of cases) {
      for (const path of ["/book", "/"]) {
        ctx.api.length = 0;
        const p = await openAt(ctx, P, path, new Date(now));
        await p.waitForTimeout(200);
        const s = await p.evaluate(() => [document.getElementById("bk-date").value, document.getElementById("bk-time").value, document.getElementById("bk-date-btn").textContent.trim(), document.getElementById("bk-time-btn").textContent.trim(), document.getElementById("bk-date-btn").classList.contains("is-ph"), document.getElementById("bk-time-btn").classList.contains("is-ph"), AD, AT, document.getElementById("bk-status").textContent]);
        assert.deepEqual(s, [date, time, day, label, false, false, 1, 1, ""], `${now} on ${path}`);
        assert.deepEqual(ctx.api, [], `${now} on ${path}: no request on load`);
        assert.deepEqual(p.errors, []);
        await p.close();
      }
    }
  });
  await check("B104 without javascript the date and the time start empty and required", async () => {
    const nojs = await context(P, { javaScriptEnabled: false });
    const p = await open(nojs, P, "/book");
    assert.deepEqual(await p.evaluate(() => ["bk-date", "bk-time"].map((id) => [document.getElementById(id).value, document.getElementById(id).required])), [["", true], ["", true]]);
    await p.close();
    await nojs.close();
  });
  await ctx.close();
}

for (const [width, height] of [[390, 844], [1440, 900]]) {
  const ctx = await context(P, { viewport: { width, height } });
  const D = nyDate(2);
  await check(`B105 at ${width}, a time that filled in by itself stays bookable (owner request 2): on step 1 the labels move with nothing announced, never while the time list is open, a hidden tab catches up when it shows, on steps 2 and 3 the trip chip, the When row and the route move in place with focus kept, no layout shift and the status sentence, the next requests carry the new time, and a lapsed time found while a request is built sends one request`, async () => {
    const p = await openAt(ctx, P, "/book", new Date(nyAt(D, "10:20:00")));
    const sent = posts(p);
    const at = () => p.evaluate(() => [document.getElementById("bk-date").value, document.getElementById("bk-time").value, document.getElementById("bk-time-btn").textContent.trim()]);
    assert.deepEqual(await at(), [D, "11:00", "11:00 AM"]);
    await p.clock.fastForward("09:30");
    await p.waitForFunction(() => document.getElementById("bk-time").value === "11:10");
    assert.deepEqual([await at(), await p.textContent("#bk-status"), sent.length], [[D, "11:10", "11:10 AM"], "", 0], "on step 1 only the labels change and nothing is announced");
    await p.click("#bk-time-btn");
    await p.waitForFunction(() => !document.getElementById("bk-tm").hidden);
    await p.clock.fastForward("10:00");
    await p.waitForTimeout(100);
    assert.equal(await p.inputValue("#bk-time"), "11:10", "never while the time list is open");
    await p.keyboard.press("Escape");
    await p.waitForFunction(() => document.getElementById("bk-tm").hidden);
    await p.clock.fastForward("00:20");
    await p.waitForFunction(() => document.getElementById("bk-time").value === "11:20");
    await p.clock.pauseAt(new Date(nyAt(D, "10:45:00")));
    await p.clock.setSystemTime(new Date(nyAt(D, "10:49:30")));
    assert.equal(await p.inputValue("#bk-time"), "11:20", "the clock is past the guard, no timer has run yet");
    await p.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await p.waitForFunction(() => document.getElementById("bk-time").value === "11:30");
    await p.clock.resume();
    await place(p, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await place(p, "to", "350 5th Ave, New York, NY 10118");
    await view(p);
    await priced(p);
    assert.deepEqual(sent.map((b) => [b.action, b.date, b.time]), [["options", D, "11:30"]]);
    const chip = '#bk-sum [data-f="when"]';
    assert.equal((await p.textContent(chip)).replace(/^Change /, ""), "Today, 11:30 AM");
    await p.focus(chip);
    const before = await p.evaluate(() => window.__cls);
    await p.clock.fastForward("09:45");
    await p.waitForFunction(() => document.getElementById("bk-time").value === "11:40");
    await p.waitForTimeout(300);
    assert.deepEqual([(await p.textContent(chip)).replace(/^Change /, ""), await p.evaluate(() => document.activeElement.matches('#bk-sum [data-f="when"]')), await p.textContent("#bk-status")], ["Today, 11:40 AM", true, "Pickup moved to 11:40 AM, the earliest time to book online."], "the chip moves in place, focus stays on it, the move is announced");
    await priced(p);
    assert.deepEqual([sent.at(-1).action, sent.at(-1).time], ["quote", "11:40"], "the move asks for the new price with the new time");
    assert.equal(await p.evaluate(() => window.__cls) - before, 0, "no layout shift from the move on step 2");
    await next(p);
    await priced(p);
    const when = "#bk-check-edit";
    await p.focus(when);
    const b3 = await p.evaluate(() => window.__cls);
    await p.clock.fastForward("10:00");
    await p.waitForFunction(() => document.getElementById("bk-time").value === "11:50");
    await p.waitForTimeout(300);
    const s3 = await p.evaluate(() => [document.querySelector("#bk-check-rows dd").textContent, document.querySelector("#bk-check-route li").textContent, document.activeElement.id]);
    assert.deepEqual(s3, [`${new Date(`${D}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}, 11:50 AM, New York time`, "11:50 AMJFK Terminal 4", "bk-check-edit"], "the When row and the route move in place, focus stays on Edit trip");
    assert.equal(await p.evaluate(() => window.__cls) - b3, 0, "no layout shift from the move on step 3");
    await priced(p);
    await details(p);
    await p.route("**/booking-confirmed*", (r) => r.fulfill({ status: 204, body: "" }));
    await p.clock.pauseAt(new Date(nyAt(D, "11:14:00")));
    await p.clock.setSystemTime(new Date(nyAt(D, "11:19:30")));
    const n = sent.length;
    await Promise.all([p.waitForRequest((r) => r.url().includes("/booking-confirmed")), payTip(p)]);
    assert.deepEqual(sent.slice(n).map((b) => [b.action, b.date, b.time]), [["pay", D, "12:00"]], "a lapsed time found while the payment is built moves first and sends one request");
    await p.clock.resume();
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await ctx.close();
}

{
  const ctx = await context(P);
  const D = nyDate(2);
  await check("B106 a day the rider picked keeps an automatic time inside that day: it moves until no slot is left, then stops, the flag clears and the within the hour hint shows", async () => {
    const p = await openAt(ctx, P, "/book", new Date(nyAt(D, "23:00:00")));
    assert.deepEqual(await p.evaluate(() => [ED.value, ET.value]), [D, "23:40"]);
    await pickDate(p, "#bk-date-btn", D);
    assert.deepEqual(await p.evaluate(() => [ET.value, AD, AT]), ["23:40", 0, 1], "picking the same day keeps the time that filled in by itself");
    await p.clock.fastForward("09:30");
    await p.waitForFunction(() => ET.value === "23:50");
    await p.clock.fastForward("10:30");
    await p.waitForTimeout(200);
    assert.deepEqual(await p.evaluate(() => [ED.value, ET.value]), [D, "23:50"], "no slot is left on that day, so the time stops and the date never changes");
    await p.clock.fastForward("02:00");
    await p.waitForFunction(() => !document.getElementById("bk-time-h").hidden);
    assert.deepEqual(await p.evaluate(() => [ED.value, ET.value, AT, document.getElementById("bk-time-h").textContent]), [D, "23:50", 0, HOUR_NOTE]);
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await check("B107 a time the rider picks never moves and keeps today's short notice block, another day clears the time and the list opens on 9:00 AM, the same day keeps it automatic and it moves within the day", async () => {
    let p = await openAt(ctx, P, "/book", new Date());
    const soon = inWindow();
    await place(p, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await place(p, "to", "350 5th Ave, New York, NY 10118");
    await p.keyboard.press("Escape");
    await p.evaluate(([d, t]) => { const e = document.getElementById("bk-date"); e.value = d; e.dispatchEvent(new Event("change", { bubbles: true })); const s = document.getElementById("bk-time"); s.value = t; s.dispatchEvent(new Event("change", { bubbles: true })); }, [soon.date, soon.time]);
    await p.clock.fastForward("02:00");
    await p.waitForTimeout(200);
    assert.deepEqual(await p.evaluate(() => [ED.value + " " + ET.value, AT]), [`${soon.date} ${soon.time}`, 0], "a picked time stays");
    await p.click("#bk-view");
    await p.waitForSelector("#q-short-notice", { state: "visible" });
    await p.close();
    p = await openAt(ctx, P, "/book", new Date());
    await pickDate(p, "#bk-date-btn", DATE);
    assert.deepEqual(await p.evaluate(() => [ET.value, AT, AD, document.getElementById("bk-time-btn").textContent.trim(), document.getElementById("bk-time-btn").classList.contains("is-ph"), document.activeElement.id]), ["", 0, 0, "Select a time", true, "bk-time-btn"], "another day clears the time, focus moves to it");
    await p.keyboard.press("Enter");
    await p.waitForFunction(() => document.activeElement.getAttribute("role") === "option");
    assert.equal(await p.evaluate(() => document.activeElement.dataset.v), "09:00");
    await p.close();
    const D = nyDate(2);
    p = await openAt(ctx, P, "/book", new Date(nyAt(D, "10:20:00")));
    await pickDate(p, "#bk-date-btn", D);
    assert.deepEqual(await p.evaluate(() => [ED.value, ET.value, AD, AT]), [D, "11:00", 0, 1]);
    await p.clock.fastForward("09:30");
    await p.waitForFunction(() => ET.value === "11:10");
    assert.equal(await p.inputValue("#bk-date"), D);
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await ctx.close();
}

{
  const ctx = await context(P);
  await check("B108 a restore with a time that filled in by itself and has lapsed comes back bookable: /book#resume and /book without a hash add the sentence to their notice, which reads from the start, a #details reload moves the chip and the When row and announces it", async () => {
    const stale = nyClock(Math.ceil((Date.now() + 20 * 6e4) / 6e5) * 6e5);
    const state = (step) => ({ v: 1, fields: { ...JFK_TRIP, date: stale.slice(0, 10), time: stale.slice(11), rider: "me", name: ME.name, email: ME.email, phone: "212 555 0100", phone_cc: "US", reach: "phone" }, stops: 0, return: false, step, at: 1, ad: 1 });
    const sentence = (p) => p.evaluate((d) => "Pickup moved to " + (ED.value != d ? fd(ED.value) + ", " : "") + ft(ET.value) + ", the earliest time to book online.", stale.slice(0, 10));
    let p = await open(ctx, P, "/rates");
    await p.evaluate((s) => sessionStorage.setItem("nlr-book", JSON.stringify(s)), state("details"));
    await p.goto(`${P.base}/book#resume`, { waitUntil: "load" });
    await priced(p);
    assert.ok(await p.evaluate(() => AT === 1 && !(ED.value + " " + ET.value < ny(Date.now() + 18e5 + 12e4))), "the time moved to a slot that can be booked online");
    const want = await sentence(p);
    assert.equal((await p.innerText("#resume")).replace(/\s+/g, " ").trim(), `Payment not completed. Nothing was charged. Your details are still here. ${want} Book and pay online when you're ready. Book and pay online`);
    assert.deepEqual(await p.evaluate(() => ["resume", "restored"].map((id) => getComputedStyle(document.getElementById(id)).textAlign)), ["start", "start"], "the longer notice reads from the start, like the other notices and its button");
    await p.goto(`${P.base}/rates`, { waitUntil: "load" });
    await p.evaluate((s) => sessionStorage.setItem("nlr-book", JSON.stringify(s)), state("search"));
    await p.goto(`${P.base}/book`, { waitUntil: "load" });
    assert.equal(await p.textContent("#restored span"), `We filled in your trip from earlier in this tab. ${await sentence(p)}`);
    await p.goto(`${P.base}/rates`, { waitUntil: "load" });
    await p.evaluate((s) => sessionStorage.setItem("nlr-book", JSON.stringify(s)), state("details"));
    await p.goto(`${P.base}/book#details`, { waitUntil: "load" });
    await priced(p);
    assert.deepEqual([await p.isVisible("#resume"), await p.textContent("#bk-status"), (await p.textContent('#bk-sum [data-f="when"]')).includes(await p.evaluate(() => ft(ET.value)))], [false, await sentence(p), true]);
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await ctx.close();
}

{
  const ctx = await context(P, { viewport: { width: 1440, height: 900 } });
  const hold = (r, e, extra = {}) => ({ kind: "quote", ref: "12345678", reason: "short-notice", group: "phone", heading: "Reserve this trip by email or WhatsApp", text: "For a pickup within the next 30 minutes, email info@nycluxride.com or message us on WhatsApp.", hourly: false, field: "", classes: [], tips: TIP_PERCENTS, earliest: e, whatsapp: "https://wa.me/16467750556?text=x", mailto: "mailto:info@nycluxride.com?subject=Booking%20request%2012345678&body=x", ...extra });
  const later = (p, m) => p.evaluate((m) => { const x = ny(wi(...AQ().split(" ")) + m * 6e4); return { date: x.slice(0, 10), time: x.slice(11) }; }, m);
  await check("B109 the server's earliest time corrects a slow clock (owner request 2): a short notice hold on the payment moves the form to it and pays once more with the new time, two holds in a row show the hold, a held price answer moves the form once and later moves follow the server, and a day the rider picked keeps the hold", async () => {
    let p = await open(ctx, P, "/book");
    let sent = posts(p);
    await place(p, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await place(p, "to", "350 5th Ave, New York, NY 10118");
    await view(p);
    await priced(p);
    await next(p);
    await priced(p);
    await details(p);
    let e = await later(p, 20), holds = 1;
    await p.route("**/api/book", (route) => (JSON.parse(route.request().postData() || "{}").action === "pay" && holds-- > 0 ? route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(hold(null, e)) }) : route.continue()));
    await Promise.all([p.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/), payTip(p)]);
    const pays = sent.filter((b) => b.action === "pay");
    assert.deepEqual(pays.map((b) => b.date + " " + b.time), [pays[0].date + " " + pays[0].time, e.date + " " + e.time], "one more payment with the server's time");
    await p.close();
    p = await open(ctx, P, "/book");
    sent = posts(p);
    await place(p, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await place(p, "to", "350 5th Ave, New York, NY 10118");
    await view(p);
    await priced(p);
    await next(p);
    await priced(p);
    await details(p);
    e = await later(p, 20);
    holds = 2;
    await p.route("**/api/book", (route) => (JSON.parse(route.request().postData() || "{}").action === "pay" && holds-- > 0 ? route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(hold(null, e)) }) : route.continue()));
    await payTip(p);
    await p.waitForSelector("#q-short-notice", { state: "visible" });
    assert.deepEqual([sent.filter((b) => b.action === "pay").length, new URL(p.url()).pathname], [2, "/book"], "after one retry the hold shows");
    await p.unroute("**/api/book");
    await p.close();
    p = await open(ctx, P, "/book");
    sent = posts(p);
    await place(p, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await place(p, "to", "350 5th Ave, New York, NY 10118");
    e = await later(p, 10);
    let once = 1;
    await p.route("**/api/book", async (route) => {
      if (!once--) return route.continue();
      const r = await route.fetch();
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...(await r.json()), hold: "short-notice", pay: false, earliest: e }) });
    });
    await p.click("#bk-view");
    await p.waitForFunction((x) => ET.value === x, e.time);
    await priced(p);
    assert.deepEqual([await p.isVisible("#q-short-notice"), await p.evaluate(() => AO), sent.map((b) => b.time)], [false, 6e5, [sent[0].time, e.time]], "the held answer moves the form once, keeps the difference and asks again");
    assert.equal(await p.evaluate(() => wi(...AQ().split(" ")) >= Date.now() + 18e5 + 3e5 + 6e5), true, "later moves add the server's lead");
    await p.close();
    p = await open(ctx, P, "/book");
    await place(p, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await place(p, "to", "350 5th Ave, New York, NY 10118");
    await p.keyboard.press("Escape");
    const today = await p.inputValue("#bk-date");
    await pickDate(p, "#bk-date-btn", today);
    const tomorrow = { date: new Date(Date.parse(today) + 864e5).toISOString().slice(0, 10), time: "00:10" };
    await p.route("**/api/book", async (route) => { const r = await route.fetch(); await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...(await r.json()), hold: "short-notice", pay: false, earliest: tomorrow }) }); });
    await p.click("#bk-view");
    await p.waitForSelector("#q-short-notice", { state: "visible" });
    assert.deepEqual(await p.evaluate(() => [AD, AT, ED.value]), [0, 0, today], "a day the rider picked keeps the hold and the time stops moving");
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await ctx.close();
}

{
  const ctx = await context(P);
  await check("B14 right after load the date and time have filled in by themselves and every data-wa link still says hello, then a typed pickup brings the trip with its date and time into them (owner request 2)", async () => {
    const p = await open(ctx, P, "/book");
    const texts = () => p.$$eval("a[data-wa]", (a) => a.map((x) => decodeURIComponent(x.getAttribute("href").split("?text=")[1] || "")));
    assert.ok(await p.evaluate(() => !!(ED.value && ET.value && AD && AT)));
    assert.deepEqual(await texts(), Array(5).fill(WA_HELLO));
    await place(p, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await p.waitForTimeout(400);
    const [d, t] = await p.evaluate(() => [fy(ED.value), ft(ET.value)]);
    const all = await texts();
    assert.ok(all.every((x) => x === all[0] && x.includes(`\nPickup: JFK Terminal 4\nDate: ${d}\nTime: ${t}\n`)), all[0]);
    await p.close();
  });
  await ctx.close();
}
{
  const ctx = await context(P);
  for (const [path, pick] of [["/locations/jfk-airport", "John F. Kennedy (JFK)"], ["/locations/laguardia-airport", "LaGuardia (LGA)"]]) {
    await check(`B118 ${path}: right after load every data-wa link carries the page's pickup with no date or time, because the date and time filled in by themselves, and a typed drop-off brings the trip with its date and time into them (owner request 2)`, async () => {
      const p = await open(ctx, P, path);
      await p.waitForFunction(() => document.getElementById("book-form").classList.contains("is-js") && AT && AD);
      await p.waitForTimeout(400);
      const texts = () => p.$$eval("a[data-wa]", (a) => a.map((x) => decodeURIComponent(x.getAttribute("href").split("?text=")[1] || "")));
      assert.deepEqual(await texts(), Array(5).fill(["Hi NYC LUX RIDE, I would like to book this trip.", "Trip: One way", `Pickup: ${pick}`, "Passengers: 1"].join("\n")));
      await place(p, "to", "350 5th Ave, New York, NY 10118");
      await p.waitForTimeout(400);
      const [d, t] = await p.evaluate(() => [fy(ED.value), ft(ET.value)]);
      const all = await texts();
      assert.ok(all.every((x) => x === all[0] && x.includes(`\nDrop-off: 350 5th Ave, New York, NY 10118\nDate: ${d}\nTime: ${t}\n`)), all[0]);
      assert.deepEqual(p.errors, []);
      await p.close();
    });
  }
  await ctx.close();
}

for (const [width, height] of [[390, 844], [1440, 900]]) {
  const ctx = await context(P, { viewport: { width, height } });
  await check(`B110 at ${width}, the country code picker (owner request 3): /book ships one option per select and no country names, the details step brings the 244 countries with United States +1 chosen, the face and the placeholder follow the select, a pasted +44 number and a typed 0044 number move their code with a status line, both messages carry the number with its code, a #details restore keeps GB, the pay post sends both codes and the confirmation shows the passenger's number`, async () => {
    const p = await open(ctx, P, "/book");
    assert.deepEqual(await p.evaluate(() => [E.phone_cc.length, E.pphone_cc.length, document.body.textContent.includes("Afghanistan"), document.body.textContent.includes("United Kingdom")]), [1, 1, false, false]);
    await trip(p);
    await view(p);
    await priced(p);
    await next(p);
    await priced(p);
    assert.deepEqual(await p.evaluate(() => [E.phone_cc.length, E.pphone_cc.length, E.phone_cc.value, E.pphone_cc.value, E.phone_cc.selectedOptions[0].text]), [244, 244, "US", "US", "United States +1"]);
    assert.deepEqual([await p.textContent("#bk-phone-face"), await p.getAttribute("#bk-phone", "placeholder")], ["\u{1F1FA}\u{1F1F8}+1", "For example 212 555 0100"]);
    await p.selectOption("#bk-phone-cc", "GB");
    assert.deepEqual([await p.textContent("#bk-phone-face"), await p.getAttribute("#bk-phone", "placeholder")], ["\u{1F1EC}\u{1F1E7}+44", " "]);
    await p.selectOption("#bk-phone-cc", "US");
    await p.focus("#bk-phone");
    await p.evaluate(() => { const i = document.getElementById("bk-phone"); i.value = "+44 7700 900123"; i.dispatchEvent(new InputEvent("input", { inputType: "insertFromPaste", bubbles: true })); });
    assert.deepEqual([await p.inputValue("#bk-phone-cc"), await p.inputValue("#bk-phone"), await p.textContent("#bk-status"), await p.textContent("#bk-phone-face")], ["GB", "7700 900123", "Country code set to United Kingdom +44.", "\u{1F1EC}\u{1F1E7}+44"], "a pasted number moves its code to the select");
    await p.selectOption("#bk-phone-cc", "US");
    await p.fill("#bk-phone", "");
    await p.keyboard.type("0044 7700 900123");
    assert.equal(await p.inputValue("#bk-phone"), "0044 7700 900123", "typing is never rewritten on the way");
    await p.click("#bk-name");
    await p.waitForFunction(() => E.phone_cc.value === "GB");
    assert.deepEqual([await p.inputValue("#bk-phone"), await p.textContent("#bk-status")], ["7700 900123", "Country code set to United Kingdom +44."]);
    await details(p, { name: ME.name, email: ME.email });
    await p.fill("#bk-phone", "07700 900123");
    await p.check("#bk-r-other");
    await p.fill("#bk-pname", "Dana Reyes");
    await p.selectOption("#bk-pphone-cc", "FR");
    await p.fill("#bk-pphone", "06 12 34 56 78");
    await p.waitForTimeout(400);
    const wa = await waText(p, "#q-wa"), mail = decodeURIComponent((await p.getAttribute("#q-mail", "href")).split("&body=")[1] || "");
    for (const t of [wa, mail]) assert.match(t, /\nMobile: \+44 7700 900123\nContact: Phone\nPassenger: Dana Reyes\nPassenger mobile: \+33 6 12 34 56 78(\n|$)/, "the messages carry each number with its country code and no trunk 0");
    assert.deepEqual([await p.inputValue("#bk-phone"), await p.inputValue("#bk-pphone")], ["07700 900123", "06 12 34 56 78"], "the fields keep what was typed");
    await p.reload({ waitUntil: "load" });
    await priced(p);
    assert.deepEqual(await p.evaluate(() => [E.phone_cc.length, E.phone_cc.value, E.pphone_cc.value, document.getElementById("bk-phone-face").textContent, document.getElementById("bk-pphone-face").textContent, E.phone.value]), [244, "GB", "FR", "\u{1F1EC}\u{1F1E7}+44", "\u{1F1EB}\u{1F1F7}+33", "07700 900123"], "a #details reload keeps the countries");
    const [req] = await Promise.all([p.waitForRequest((r) => r.url().endsWith("/api/book") && JSON.parse(r.postData() || "{}").action === "pay"), p.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/), payTip(p)]);
    const body = JSON.parse(req.postData());
    assert.deepEqual(["phone", "phone_cc", "pphone", "pphone_cc"].map((k) => body[k]), ["07700 900123", "GB", "06 12 34 56 78", "FR"]);
    await p.waitForFunction(() => document.getElementById("cf").classList.contains("is-paid"), null, { timeout: 15000 });
    assert.equal(await p.evaluate(() => [...document.querySelectorAll("#cf-rows dt")].find((d) => d.textContent === "Passenger").nextElementSibling.innerText.replace(/\s+/g, " ").trim()), "Dana Reyes +33 6 12 34 56 78", "the confirmation shows the passenger's number with its code");
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await ctx.close();
}

{
  const ctx = await context(P);
  const rows = [["GB", "44 7911 123456"], ["GB", "447911123456"], ["GB", "44 07911 123456"], ["FR", "33 6 12 34 56 78"], ["RU", "7 912 345 67 89"], ["BR", "55 11 91234 5678"], ["BR", "55 99123 4567"], ["IN", "9123456789"], ["KZ", "7011234567"], ["IT", "3931234567"], ["FR", "3 33 12 34 56"], ["US", "2125550100"], ["US", "(212) 555-0100"], ["US", "1 212 555 0100"], ["US", "+1 1 212 555 0100"], ["US", "+1242 555 0100"], ["US", "555-0100"], ["US", "123 456 7890"], ["US", "212 155 0100"], ["US", "0207 946 0958"], ["US", "+44 7700 900123"], ["US", "0044 7700 900123"], ["US", "011 44 7700 900123"], ["GB", "7700 900123"], ["GB", "07700 900123"], ["GB", "+44 07700 900123"], ["GB", "+44 (0)20 7946 0958"], ["DE", "+49 171/1234567"], ["DE", "0171 1234567"], ["FR", "06 12 34 56 78"], ["AU", "0412 345 678"], ["IT", "06 1234 5678"], ["IT", "347 123 4567"], ["BJ", "01 97 12 34 56"], ["RU", "8 912 345 67 89"], ["RU", "812 123 45 67"], ["BY", "8 029 123 45 67"], ["BY", "029 123 45 67"], ["HU", "06 30 123 4567"], ["JP", "090-1234-5678"], ["JP", "＋８１ ９０１２３４５６７８"], ["AE", "+٩٧١٥٠١٢٣٤٥٦٧"], ["NU", "+683 1234"], ["CA", "+7 495 123 45 67"], [undefined, "2125550100"], ["ZZ", "7700 900123"], ["ZZ", "+44 7700 900123"], ["US", "+888 1234 5678"], ["US", "+1 212 555 0100 x2"], ["US", "call me"], ["BF", "07 12 34 56"], ["TJ", "01 123 4567"], ["US", "+226 07 12 34 56"], ["GB", "0"], ["US", ""], ["GB", "+888 1234 5678"], ["DE", "00888 1234 5678"], ["IT", "00888 1234 5678"], ["RU", "+0 1234 5678"], ["FR", "+999 123 456"]];
  await check("B111 the browser reads a mobile number exactly as the server does (owner request 3): the readPhone table of the spec plus the edge cases give the same ok and the same text", async () => {
    const p = await open(ctx, P, "/book");
    await p.evaluate(() => cf());
    const got = await p.evaluate((r) => r.map(([c, t]) => RP(t, c)), rows);
    assert.deepEqual(got.map((x) => [x.ok, x.ok ? x.text : ""]), rows.map(([c, t]) => { const s = readPhone(t, c); return [s.ok, s.ok ? s.text : ""]; }));
    assert.ok(got.filter((x) => x.ok).length >= 30);
    await p.close();
  });
  await ctx.close();
}

for (const [width, height] of [[390, 844], [768, 1024]]) {
  const ctx = await context(P, { viewport: { width, height } });
  await check(`B112 at ${width}, the details step has no bottom bar (owner request 4): not at load, not while typing the name, email, mobile or notes, not at the top or the foot of the page, not with a short notice or paused hold, the step ends with the summary card holding the total and Book and pay online with no Email or WhatsApp, and on the vehicle step the bar steps aside while the hourly Vehicle select has focus`, async () => {
    const p = await open(ctx, P, "/book");
    const none = async (why) => assert.equal(await p.evaluate(() => getComputedStyle(document.getElementById("bk-bar")).display), "none", why);
    await trip(p);
    await view(p);
    await priced(p);
    await next(p);
    await priced(p);
    await none("at load");
    for (const id of ["bk-name", "bk-email", "bk-phone"]) { await p.click(`#${id}`); await p.keyboard.type("a1"); await none(`while typing in ${id}`); }
    await p.click("#bk-notes-add");
    await p.keyboard.type("A note");
    await none("while typing a note");
    await p.evaluate(() => scrollTo(0, 0));
    await p.waitForTimeout(150);
    await none("at the top");
    await p.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await p.waitForTimeout(150);
    await none("at the foot");
    const order = await p.evaluate(() => ["bk-reach", "price-total", "bk-submit"].map((id) => Math.round(document.getElementById(id).getBoundingClientRect().top)));
    assert.ok(order.every((y, i) => !i || y > order[i - 1]), `contact method, total, pay in that order: ${order}`);
    assert.deepEqual([await p.isVisible("#q-mail"), await p.isVisible("#q-wa")], [false, false], "no Email or WhatsApp under Book and pay online");
    await p.close();
    for (const [server, reason, t] of [[P, "short-notice", inWindow()], [Q, "paused", { date: DATE, time: "12:40" }]]) {
      const qc = server === P ? ctx : await context(Q, { viewport: { width, height } });
      const q = await open(qc, server, "/rates");
      await q.evaluate((s) => sessionStorage.setItem("nlr-book", JSON.stringify(s)), { v: 1, fields: { ...JFK_TRIP, date: t.date, time: t.time, rider: "me", name: ME.name, email: ME.email, phone: "212 555 0100", phone_cc: "US", reach: "phone" }, stops: 0, return: false, step: "details" });
      await q.goto(`${server.base}/book#details`, { waitUntil: "load" });
      await q.waitForSelector(`#q-${reason}`, { state: "visible" });
      assert.deepEqual([await q.getAttribute("#book-form", "data-step"), await q.evaluate(() => getComputedStyle(document.getElementById("bk-bar")).display)], ["details", "none"], reason);
      await q.close();
      if (qc !== ctx) await qc.close();
    }
    const h = await open(ctx, P, "/book");
    await h.click('label[for="bk-hour"]');
    await place(h, "from", "350 5th Ave, New York, NY 10118");
    await view(h);
    await priced(h);
    await h.evaluate(() => scrollTo(0, 0));
    await h.waitForTimeout(300);
    assert.equal(await h.evaluate(() => getComputedStyle(document.getElementById("bk-bar")).display), "flex");
    await h.focus("#bk-vehicle");
    assert.equal(await h.evaluate(() => getComputedStyle(document.getElementById("bk-bar")).display), "none", "the bar steps aside while the Vehicle select has focus");
    await h.focus("#bk-opt-h");
    assert.equal(await h.evaluate(() => getComputedStyle(document.getElementById("bk-bar")).display), "flex");
    assert.deepEqual(h.errors, []);
    await h.close();
  });
  await ctx.close();
}

{
  const ctx = await context(P);
  await check("B113 after a priced answer a failed call keeps the trip reference (owner request 5): the WhatsApp text and the email subject the browser builds carry Reference and the 8 digits", async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    const ref = await p.evaluate(() => RR);
    assert.match(ref, /^[1-9]\d{7}$/);
    await p.route("**/api/book", (r) => r.abort());
    await p.click('label[for="bk-c-first"]');
    await p.waitForSelector("#q-error", { state: "visible", timeout: 8000 });
    assert.match(await waText(p, "#q-wa"), new RegExp(`^Hi NYC LUX RIDE, I would like to book this trip\\.\\nReference: ${ref}\\nTrip: One way\\n`));
    assert.match(decodeURIComponent(await p.getAttribute("#q-mail", "href")), new RegExp(`^mailto:info@nycluxride\\.com\\?subject=Booking request ${ref}&body=`));
    await p.close();
  });
  await ctx.close();
}
for (const width of [1440, 390]) {
  const ctx = await context(P, { viewport: { width, height: width > 1000 ? 900 : 844 } });
  await check(`B113 at ${width}, when Book and pay online fails the price stays on screen and ${width > 1000 ? "the summary card says Payment didn't open above Email to reserve" : "the bar says Payment didn't open beside Email to reserve"}, never Prices didn't load${width > 1000 ? "" : ", also after Back to vehicles"}`, async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    await next(p);
    await details(p);
    await p.route("**/api/book", (r) => (JSON.parse(r.request().postData() || "{}").action === "pay" ? r.abort() : r.continue()));
    await payTip(p);
    await p.waitForSelector("#q-error", { state: "visible", timeout: 9000 });
    assert.equal(await p.evaluate(() => document.getElementById("bk-tipd").open), false, "the failed payment closes the tip dialog");
    assert.match(await p.textContent("#q-error"), /Online payment isn't available right now/);
    if (width < 1000) {
      await p.click("#bk-back");
      await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
    }
    await p.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
    await p.waitForFunction((w) => [document.getElementById("bk-bar"), document.getElementById(w ? "bk-bar-q" : "bk-bar-mail")].every((e) => e.getClientRects().length && getComputedStyle(e).visibility !== "hidden"), width > 1000);
    if (width > 1000) assert.deepEqual(await p.evaluate(() => [document.getElementById("bk-side").contains(document.getElementById("bk-bar-q")), getComputedStyle(document.getElementById("bk-bar-mail")).display, document.getElementById("q-mail").className, document.getElementById("bk-bar-q").getBoundingClientRect().bottom <= document.getElementById("q-mail").getBoundingClientRect().top]), [true, "none", "btn", true], "the reason sits in the card above the gold Email to reserve, with no second email button");
    assert.deepEqual(await p.evaluate(() => [document.getElementById("bk-bar-q").textContent, document.getElementById("price").hidden, (document.getElementById("price-total").firstChild || {}).textContent]), ["Payment didn't open", false, cash(START)]);
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await ctx.close();
}

for (const [name, b] of ENGINES) {
  await check(`B114 ${name}: both mobile number placeholders fit next to the country code from 320 to 1920 wide, including 1024 wide where the details step has two narrow columns, at 16px wherever the row has room (owner request 3)`, async () => {
    const ctx = await engineContext(b, P, { viewport: { width: 1024, height: 900 }, reducedMotion: "reduce" });
    const p = await open(ctx, P, "/rates");
    await p.evaluate((s) => sessionStorage.setItem("nlr-book", JSON.stringify(s)), { v: 1, fields: { ...JFK_TRIP, rider: "other", phone_cc: "US", pphone_cc: "US" }, stops: 0, return: false, step: "details" });
    await p.goto(`${P.base}/book#details`, { waitUntil: "load" });
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
    await p.evaluate(() => document.fonts.ready);
    const bad = [];
    for (const width of [320, 336, 344, 360, 390, 430, 768, 1000, 1024, 1032, 1040, 1048, 1056, 1064, 1280, 1440, 1920]) {
      await p.setViewportSize({ width, height: 900 });
      for (const [id, need, box, size] of await p.evaluate(PLACEHOLDER_FIT, ["bk-phone", "bk-pphone"])) {
        if (need === "hidden") bad.push(`${width} ${id} not shown`);
        else if (need > box) bad.push(`${width} ${id} needs ${need} px of ${box}`);
        else if ([360, 390, 430, 768, 1280, 1440, 1920].includes(width) && size !== "16px") bad.push(`${width} ${id} ${size}`);
      }
    }
    assert.deepEqual(bad, []);
    assert.deepEqual(p.errors, []);
    await ctx.close();
  });
}

for (const [width, height] of [[390, 844], [768, 1024], [1440, 900]]) {
  const ctx = await context(P, { viewport: { width, height } });
  const D = nyDate(2);
  const LONG = ["The Lobby Bar at The New York EDITION, Madison Avenue, New York, NY"];
  await check(`B115 at ${width}, a move that makes the time or the day longer moves nothing on the page (owner request 2): Today, 11:50 PM to Tomorrow, 12:00 AM on the vehicle step and 9:50 AM to 10:00 AM on the details step with a long drop-off keep the trip chips, the route list and everything below in place, and every time of the day fits the route list's time column on one line`, async () => {
    const box = () => {
      const r = (id) => { const e = document.getElementById(id); if (!e || !e.getClientRects().length) return null; const b = e.getBoundingClientRect(); return [Math.round(b.top + scrollY), Math.round(b.height)]; };
      return { sum: r("bk-sum"), cards: r("bk-cards"), route: r("bk-check-route"), rows: r("bk-check-rows"), meet: r("bk-meet-f"), pay: r("bk-submit"), side: r("bk-side"), chip: document.querySelector('#bk-sum [data-f="when"]').textContent.replace(/^Change /, "") };
    };
    const p = await openAt(ctx, P, "/book", new Date(nyAt(D, "23:14:00")));
    await place(p, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await place(p, "to", ...LONG);
    await view(p);
    await priced(p);
    const a = await p.evaluate(box), c2 = await p.evaluate(() => window.__cls);
    assert.equal(a.chip, "Today, 11:50 PM");
    await p.clock.fastForward("06:00");
    await p.waitForFunction(() => ET.value === "00:00");
    await p.waitForTimeout(300);
    await priced(p);
    const b = await p.evaluate(box);
    assert.equal(b.chip, "Tomorrow, 12:00 AM");
    assert.deepEqual({ ...b, chip: 0 }, { ...a, chip: 0 }, "the vehicle step keeps every box in place when the day changes");
    assert.equal(await p.evaluate(() => window.__cls) - c2, 0);
    await p.close();
    const q = await openAt(ctx, P, "/book", new Date(nyAt(D, "09:14:00")));
    await place(q, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await place(q, "to", ...LONG);
    await view(q);
    await priced(q);
    await next(q);
    await priced(q);
    const short = [];
    for (const w of [360, 400, 414, 430, 768, 1024, 1040, width]) {
      await q.setViewportSize({ width: w, height });
      const [have, need] = await q.evaluate(() => {
        const dd = document.querySelector("#bk-check-rows dd"), keep = [dd.textContent, dd.style.minHeight], have = dd.offsetHeight;
        dd.style.minHeight = "";
        dd.textContent = fy(ED.value) + ", 10:00 AM, New York time";
        const need = dd.offsetHeight;
        [dd.textContent, dd.style.minHeight] = keep;
        return [have, need];
      });
      if (have < need) short.push(`${w}: ${have} px for ${need}`);
    }
    assert.deepEqual(short, [], "at every width the When row is already as tall as the next time needs");
    await q.waitForTimeout(300);
    const x = await q.evaluate(box), c3 = await q.evaluate(() => window.__cls);
    assert.equal(x.chip, "Today, 9:50 AM");
    await q.clock.fastForward("06:00");
    await q.waitForFunction(() => ET.value === "10:00");
    await q.waitForTimeout(300);
    await priced(q);
    const y = await q.evaluate(box);
    assert.deepEqual([y.chip, await q.textContent("#bk-check-route li")], ["Today, 10:00 AM", "10:00 AMJFK Terminal 4"]);
    assert.deepEqual({ ...y, chip: 0 }, { ...x, chip: 0 }, "the details step keeps every box in place when the hour gains a digit");
    assert.equal(await q.evaluate(() => window.__cls) - c3, 0);
    const wrap = await q.evaluate(() => {
      const ol = document.createElement("ol"), out = [];
      ol.className = "bk-trip__route bk-route";
      document.getElementById("bk-check").append(ol);
      for (let m = 0; m < 1440; m += 5) {
        const t = ft(String(m / 60 | 0).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0"));
        ol.innerHTML = `<li><span class="bk-route__t">${t}</span><span class="bk-route__p">JFK Terminal 4</span></li><li><span class="bk-route__t bk-route__z">About ${t}</span><span class="bk-route__p">350 5th Ave</span></li>`;
        const [s, z] = ol.querySelectorAll(".bk-route__t");
        if (s.getBoundingClientRect().height > 21 || z.getBoundingClientRect().height > 21) out.push(t);
      }
      ol.remove();
      return out;
    });
    assert.deepEqual(wrap, [], "these times wrap in the route list");
    assert.deepEqual([p.errors, q.errors], [[], []]);
    await q.close();
  });
  await ctx.close();
}

for (const [name, b] of ENGINES) {
  for (const host of name === "chromium" ? ["/", "/locations/jfk-airport", "/locations/laguardia-airport"] : ["/"]) {
    const ctx = await engineContext(b, P, { viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    await check(`B119 ${name} ${host}: a trip that goes from the details step to this page and back through Book your ride keeps the booker's and the passenger's country codes, so the payment and the confirmation carry +44 and +91, never +1 (owner request 3)`, async () => {
      const p = await open(ctx, P, "/book");
      const saved = () => p.evaluate(() => { const f = JSON.parse(sessionStorage.getItem("nlr-book")).fields; return [f.phone_cc, f.phone, f.pphone_cc, f.pphone]; });
      const want = ["GB", "20 7946 0958", "IN", "98765 43210"];
      await trip(p, host.includes("laguardia") ? { from: ["laguardia terminal b", "LaGuardia (LGA), Terminal B"] } : {});
      await view(p);
      await priced(p);
      await next(p);
      await priced(p);
      await p.selectOption("#bk-phone-cc", "GB");
      await details(p, { name: ME.name, email: ME.email, phone: want[1] });
      await p.check("#bk-r-other");
      await p.fill("#bk-pname", "Sam Lee");
      await p.selectOption("#bk-pphone-cc", "IN");
      await p.fill("#bk-pphone", want[3]);
      await p.waitForTimeout(500);
      assert.deepEqual(await saved(), want);
      await p.goto(`${P.base}${host}`, { waitUntil: "load" });
      await p.waitForFunction((v) => document.getElementById("book-form").classList.contains("is-js") && document.getElementById("bk-phone").value === v, want[1]);
      await Promise.all([p.waitForURL(/\/book#options$/), p.click("#bk-view")]);
      await priced(p);
      assert.deepEqual(await saved(), want, "Book your ride on the host page saves the codes the trip came with");
      await next(p);
      await priced(p);
      assert.deepEqual(await p.evaluate(() => [E.phone_cc.value, E.pphone_cc.value, document.getElementById("bk-phone-face").textContent, document.getElementById("bk-pphone-face").textContent, E.phone.value, E.pphone.value]), ["GB", "IN", "\u{1F1EC}\u{1F1E7}+44", "\u{1F1EE}\u{1F1F3}+91", want[1], want[3]]);
      const [req] = await Promise.all([p.waitForRequest((r) => r.url().endsWith("/api/book") && JSON.parse(r.postData() || "{}").action === "pay"), p.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/), payTip(p)]);
      const body = JSON.parse(req.postData());
      assert.deepEqual(["phone_cc", "phone", "pphone_cc", "pphone"].map((k) => body[k]), want);
      await p.waitForFunction(() => document.getElementById("cf").classList.contains("is-paid"), null, { timeout: 15000 });
      assert.equal(await p.evaluate(() => [...document.querySelectorAll("#cf-rows dt")].find((d) => d.textContent === "Passenger").nextElementSibling.innerText.replace(/\s+/g, " ").trim()), "Sam Lee +91 98765 43210");
      assert.deepEqual(p.errors, []);
      await p.close();
    });
    await ctx.close();
  }
}

for (const width of [390, 1440]) {
  const ctx = await context(P, { viewport: { width, height: width < 1024 ? 844 : 900 } });
  await check(`B120 at ${width} the clean steps: step 2 opens with the trip line as text on the heading's edge and Edit trip, then the step count and a one-line heading, step 2 reads Back to vehicles, the step count, Your trip, the details with one hint and no gratuity or pickup, and the summary card the total, the pay button, the consent and the terms in that order, a second visit shows Your trip on screen, and the rider checkbox keeps the stored rider`, async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    const tops = (ids) => p.evaluate((ids) => ids.map((id) => { const e = document.getElementById(id); return e && e.getClientRects().length ? Math.round(e.getBoundingClientRect().top + scrollY) : null; }), ids);
    const inOrder = (y) => y.every((v, i) => v !== null && (!i || v >= y[i - 1]));
    const s2 = await tops(["bk-sum", "bk-opt-h", "bk-pax-f", "bk-cards"]);
    assert.ok(inOrder(s2), `step 2 ${s2}`);
    assert.deepEqual(await p.$$eval("#bk-sum .bk-chip", (c) => c.map((x) => [getComputedStyle(x).borderTopStyle, getComputedStyle(x).backgroundColor])), [["none", "rgba(0, 0, 0, 0)"], ["none", "rgba(0, 0, 0, 0)"]], "the trip line is text, not boxes");
    assert.deepEqual([await p.getByRole("heading", { name: "Step 1 of 2 Choose your vehicle" }).count(), await p.isVisible("#bk-edit"), await p.$("#bk-steps")], [1, true, null]);
    assert.ok(await p.evaluate(() => Math.abs(document.querySelector("#bk-sum .bk-chip > .icon").getBoundingClientRect().left - document.getElementById("bk-opt-h").getBoundingClientRect().left) < 1), "the trip line starts on the heading's edge");
    const lines = () => p.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.getElementById("bk-opt-h").lastChild); return r.getClientRects().length; });
    for (const w of width < 1024 ? [width] : [1024, 1060, width]) {
      await p.setViewportSize({ width: w, height: width < 1024 ? 844 : 900 });
      assert.equal(await lines(), 1, `Choose your vehicle stays on one line at ${w}`);
    }
    await next(p);
    const left = ["bk-back", "bk-det-h", "bk-check", "bk-who", "bk-name-f", "bk-email-f", "bk-phone-f", "bk-reach", "bk-dflight-f", "bk-notes-add"], card = ["price-total", "bk-submit", "bk-consent", "bk-terms"];
    for (const ids of width < 1024 ? [[...left, ...card]] : [left, card]) {
      const s3 = await tops(ids);
      assert.ok(inOrder(s3), `step 3 ${JSON.stringify(ids.map((id, i) => [id, s3[i]]))}`);
    }
    assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll("#bk-det .field__hint:not(.bk-e)")].filter((h) => h.getClientRects().length).map((h) => h.id)), ["bk-phone-h"], "one hint in the details");
    assert.deepEqual([await p.isVisible("#bk-sum"), await p.isVisible("#bk-edit"), await p.getByRole("heading", { name: "Step 2 of 2 Details and payment" }).count(), await p.getByRole("checkbox", { name: "Someone else is riding" }).isChecked()], [false, false, 1, false]);
    assert.equal(await p.isVisible("#bk-choice"), true, "the summary card names the car above the price");
    assert.ok(width >= 1024 || (await p.evaluate(() => { const c = document.querySelector("#bk-side .bk-pay"), h = document.getElementById("bk-choice"); return Math.abs(h.getBoundingClientRect().top - c.getBoundingClientRect().top - parseFloat(getComputedStyle(c).paddingTop)) < 1 && getComputedStyle(h, "::before").content.startsWith('"Review and pay"'); })), "on phones the summary card opens with Review and pay and the car at its padding");
    await p.click('#bk-check-rows button[data-c="car"]');
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
    await p.click('label[for="bk-c-premium"]');
    await priced(p);
    await next(p);
    await p.waitForSelector("#bk-upd");
    assert.ok(await p.evaluate(() => { const h = document.getElementById("bk-check-h").getBoundingClientRect(), n = document.getElementById("bk-upd").getBoundingClientRect(); return document.activeElement.id === "bk-check-h" && h.top >= document.querySelector(".site-header").getBoundingClientRect().bottom && n.bottom <= innerHeight; }), "a second visit shows Check your trip and Trip updated on screen");
    await p.check("#bk-r-other");
    await p.fill("#bk-pname", "Dana Reyes");
    await p.reload({ waitUntil: "load" });
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
    assert.deepEqual([await p.isChecked("#bk-r-other"), await p.inputValue("#bk-pname"), await p.isVisible("#bk-pname"), await p.evaluate(() => JSON.parse(sessionStorage.getItem("nlr-book")).fields.rider)], [true, "Dana Reyes", true, "other"], "a reload keeps someone else riding, stored as other as before");
    await p.uncheck("#bk-r-other");
    await p.waitForFunction(() => JSON.parse(sessionStorage.getItem("nlr-book")).fields.rider === "me");
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await check(`B120 at ${width} a round trip: Your trip shows When without Change, Return, Passengers, Car and Pickup, with no Tip row since the tip is chosen in its dialog, and Change return date and time opens the return calendar on the return day`, async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await addReturn(p);
    await pickDate(p, "#bk-rdate-btn", RDATE);
    await setTime(p, "18:00", "#bk-rtime");
    await view(p);
    await priced(p);
    await next(p);
    assert.deepEqual(await p.$$eval("#bk-check-rows > div", (d) => d.map((x) => [x.querySelector("dt").textContent, (x.querySelector("button") || {}).textContent || ""])), [["When", ""], ["Return", "Change return date and time"], ["Passengers", "Change passengers"], ["Car", "Change car"], ["Pickup", "Change pickup"]]);
    assert.match(await p.textContent("#bk-check-rows > div:nth-child(2) dd"), /, 6:00 PM, New York time$/);
    await p.click('#bk-check-rows button[data-c="rd"]');
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "search" && !document.getElementById("bk-cal").hidden);
    assert.deepEqual(await p.evaluate(() => [document.getElementById("bk-cal").previousElementSibling.id, document.activeElement.dataset.day]), ["bk-rdate-btn", RDATE]);
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await ctx.close();
}

for (const [name, b] of ENGINES) {
  for (const [width, height, kind] of [[320, 568, "one"], [320, 568, "round"], [375, 667, "round"], [390, 664, "round"]]) {
    const ctx = await engineContext(b, P, { viewport: { width, height }, reducedMotion: "reduce" });
    await check(`B120 ${name} at ${width} by ${height} a ${kind === "one" ? "one way" : "round"} trip: after Change car a second visit shows Check your trip below the header and Trip updated on screen, also when the card is taller than the screen`, async () => {
      const p = await open(ctx, P, "/book");
      await trip(p, { to: ["The New York EDITION, 701 7th Ave, New York, NY 10036"] });
      if (kind === "round") {
        await addReturn(p);
        await pickDate(p, "#bk-rdate-btn", RDATE);
        await setTime(p, "18:00", "#bk-rtime");
      }
      await view(p);
      await priced(p);
      await next(p);
      await p.click('#bk-check-rows button[data-c="car"]');
      await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
      await p.click('label[for="bk-c-premium"]');
      await priced(p);
      await next(p);
      await p.waitForSelector("#bk-upd");
      const m = await p.evaluate(() => { const h = document.getElementById("bk-check-h").getBoundingClientRect(), n = document.getElementById("bk-upd").getBoundingClientRect(); return { active: document.activeElement.id, header: document.querySelector(".site-header").getBoundingClientRect().bottom, heading: [h.top, h.bottom], upd: [n.top, n.bottom], card: document.getElementById("bk-check").getBoundingClientRect().height, screen: innerHeight }; });
      assert.ok(m.active === "bk-check-h" && m.heading[0] >= m.header && m.upd[1] <= m.screen, JSON.stringify(m));
      assert.deepEqual(p.errors, []);
      await p.close();
    });
    await ctx.close();
  }
}

for (const [name, b] of ENGINES) {
  for (const host of name === "chromium" ? ["/locations/manhattan", "/services"] : ["/locations/manhattan"]) {
    for (const width of [390, 1440]) {
      const ctx = await engineContext(b, P, { viewport: { width, height: width < 1024 ? 844 : 900 }, reducedMotion: "reduce" });
      await check(`B121 ${name} ${host} at ${width}: someone else riding goes from the details step to this search page and back through Book your ride with the box still checked, so the payment carries the passenger`, async () => {
        const p = await open(ctx, P, "/book");
        const saved = () => p.evaluate(() => { const f = JSON.parse(sessionStorage.getItem("nlr-book")).fields; return [f.rider, f.pname, f.pphone]; });
        const want = ["other", "Sam Lee", "212 555 0199"];
        await trip(p);
        await view(p);
        await priced(p);
        await next(p);
        await priced(p);
        await details(p, { name: ME.name, email: ME.email, phone: "212 555 0100" });
        await p.check("#bk-r-other");
        await p.fill("#bk-pname", want[1]);
        await p.fill("#bk-pphone", want[2]);
        await p.waitForFunction((w) => { const f = JSON.parse(sessionStorage.getItem("nlr-book")).fields; return [f.rider, f.pname, f.pphone].join("|") === w; }, want.join("|"));
        await p.goto(`${P.base}${host}`, { waitUntil: "load" });
        await p.waitForFunction(() => document.getElementById("book-form").classList.contains("is-js") && document.getElementById("bk-from").value !== "");
        assert.equal(await p.$("#bk-r-other"), null, "the search page has no rider control");
        await Promise.all([p.waitForURL(/\/book#options$/), p.click("#bk-view")]);
        await priced(p);
        assert.deepEqual(await saved(), want, "Book your ride on the search page keeps the stored rider");
        await next(p);
        await priced(p);
        assert.deepEqual([await p.isChecked("#bk-r-other"), await p.inputValue("#bk-pname"), await p.isVisible("#bk-pname")], [true, want[1], true]);
        const [req] = await Promise.all([p.waitForRequest((r) => r.url().endsWith("/api/book") && JSON.parse(r.postData() || "{}").action === "pay"), p.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/), payTip(p)]);
        const body = JSON.parse(req.postData());
        assert.deepEqual([body.rider, body.pname, body.pphone], want);
        assert.deepEqual(p.errors, []);
        await p.close();
      });
      await ctx.close();
    }
  }
}

for (const [name, b] of ENGINES) {
  for (const [width, height] of [[390, 844], [1440, 900]]) {
    const ctx = await engineContext(b, P, { viewport: { width, height }, reducedMotion: "reduce" });
    await check(`B120 ${name} at ${width}: Book and pay online pressed while the new class total is still loading waits for it, then the second visit shows Trip updated with that total`, async () => {
      const p = await open(ctx, P, "/book");
      await trip(p, { to: ["The New York EDITION, 701 7th Ave, New York, NY 10036"] });
      await view(p);
      await priced(p);
      await next(p);
      await priced(p);
      const total = () => p.evaluate(() => document.getElementById("price-total").firstChild.textContent);
      const first = await total();
      await p.click('#bk-check-rows button[data-c="car"]');
      await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
      await priced(p);
      await p.click('label[for="bk-c-premium"]');
      assert.equal(await p.getAttribute("#price-total", "aria-busy"), "true", "the new total is still loading at the press");
      await next(p);
      await p.waitForSelector("#bk-upd");
      await priced(p);
      const now = await total();
      assert.notEqual(now, first);
      assert.equal((await p.textContent("#bk-upd")).trim(), `Trip updated. The total is now ${now}.`);
      assert.deepEqual(p.errors, []);
      await p.close();
    });
    await ctx.close();
  }
}

for (const [name, b] of ENGINES) {
  for (const [width, height] of [[336, 900], [375, 844], [960, 800]]) {
    const ctx = await engineContext(b, P, { viewport: { width, height }, reducedMotion: "reduce" });
    await check(`B122 ${name} at ${width}: after the date chip on step 2 the search form has the columns of a fresh load at once, and one press on Book your ride opens step 2`, async () => {
      const p = await open(ctx, P, "/book");
      const cols = () => p.evaluate(() => getComputedStyle(document.getElementById("bk-search")).gridTemplateColumns);
      const fresh = await cols();
      await trip(p);
      await view(p);
      await p.click("#bk-sum [data-f=when]");
      await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "search" && !document.getElementById("bk-cal").hidden);
      await p.keyboard.press("Escape");
      await p.waitForFunction(() => document.getElementById("bk-cal").hidden);
      assert.equal(await cols(), fresh);
      await tap(p, "#bk-view");
      await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options", null, { timeout: 4000 });
      assert.deepEqual(p.errors, []);
      await p.close();
    });
    await ctx.close();
  }
}

for (const [name, b] of ENGINES) {
  for (const [width, height] of [[320, 700], [340, 700], [390, 844], [1024, 768], [1440, 900]]) {
    const ctx = await engineContext(b, P, { viewport: { width, height }, reducedMotion: "reduce" });
    await check(`B123 ${name} at ${width}: a change of country code never moves the mobile number field, and the example number fits in it`, async () => {
      const p = await open(ctx, P, "/book");
      await trip(p);
      await view(p);
      await priced(p);
      await next(p);
      const m = await p.evaluate(async () => {
        const s = document.getElementById("bk-phone-cc"), i = document.getElementById("bk-phone"), lefts = [];
        for (const v of ["US", "GB", "IE", "FK", "AE", "US"]) {
          s.value = v;
          s.dispatchEvent(new Event("change", { bubbles: true }));
          await new Promise((r) => requestAnimationFrame(r));
          lefts.push(Math.round(i.getBoundingClientRect().left * 10) / 10);
        }
        const cs = getComputedStyle(i, "::placeholder"), g = document.createElement("canvas").getContext("2d"), st = getComputedStyle(i);
        g.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        g.letterSpacing = cs.letterSpacing;
        return { n: s.options.length, lefts, ph: i.placeholder, text: g.measureText(i.placeholder).width, room: i.clientWidth - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight) };
      });
      assert.ok(m.n > 200, `${m.n} country codes`);
      assert.deepEqual(m.lefts, m.lefts.map(() => m.lefts[0]));
      assert.ok(m.ph === "For example 212 555 0100" && m.text <= m.room, `${Math.round(m.text)} px of example in ${Math.round(m.room)} px`);
      assert.deepEqual(p.errors, []);
      await p.close();
    });
    await ctx.close();
  }
}

for (const [name, b] of ENGINES) {
  for (const path of ["/book", "/", "/services"]) {
    const ctx = await engineContext(b, P, { viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
    await check(`B124 ${name} ${path}: from 320 to 430 no item of the trust row under the booking form ends on a line under half as long as its longest`, async () => {
      const p = await open(ctx, P, path);
      const bad = [];
      for (const width of [320, 360, 375, 390, 414, 430]) {
        await p.setViewportSize({ width, height: 844 });
        await p.evaluate(() => document.fonts.ready);
        bad.push(...(await p.evaluate((w) => [...document.querySelectorAll("#bk-assure>li")].filter((li) => li.getClientRects().length).flatMap((li) => {
          const lines = [], walk = document.createTreeWalker(li, NodeFilter.SHOW_TEXT), r = document.createRange();
          for (let n; (n = walk.nextNode());) {
            r.selectNodeContents(n);
            for (const q of r.getClientRects()) {
              if (q.width < 2) continue;
              const l = lines.find((x) => Math.abs(x.y - q.top) < 4);
              l ? (l.w += q.width) : lines.push({ y: q.top, w: q.width });
            }
          }
          return lines.length > 1 && lines.at(-1).w < Math.max(...lines.map((l) => l.w)) / 2 ? [`${w}: ${li.textContent} (${lines.map((l) => Math.round(l.w)).join(", ")})`] : [];
        }), width)));
      }
      assert.deepEqual(bad, []);
      assert.deepEqual(p.errors, []);
      await p.close();
    });
    await ctx.close();
  }
}

for (const [name, b] of ENGINES) {
  for (const [width, height] of [[390, 844], [1440, 900]]) {
    const ctx = await engineContext(b, P, { viewport: { width, height }, reducedMotion: "reduce" });
    for (const blur of [false, true]) {
      await check(`B125 ${name} at ${width}: after a failed Book and pay online, name, email and mobile filled the way autofill fills them (value, input and change, no key or pointer press${blur ? ", with focus and blur around each field" : ""}) move nothing, their messages go at once, the summary keeps its place with every row turned into a check under All fixed and no empty box, and the next press gives their room back`, async () => {
        const p = await open(ctx, P, "/book");
        await trip(p);
        await view(p);
        await priced(p);
        await next(p);
        const box = () => p.evaluate(() => ["bk-name-f", "bk-email-f", "bk-phone-f", "bk-reach", "bk-act", "bk-submit", "q-mail"].map((id) => { const r = document.getElementById(id).getBoundingClientRect(); return [id, Math.round((r.top + scrollY) * 2) / 2, Math.round(r.height * 2) / 2]; }));
        const fresh = await box();
        await p.click(await payBtn(p));
        await p.waitForFunction(() => document.querySelectorAll("#bk-det .bk-e.is-on").length === 3 && document.querySelectorAll("#bk-errs a").length === 3);
        await p.waitForTimeout(700);
        const before = await box();
        await p.evaluate(() => { window.__ls = []; if ((PerformanceObserver.supportedEntryTypes || []).includes("layout-shift")) new PerformanceObserver((l) => { for (const e of l.getEntries()) e.hadRecentInput || window.__ls.push(e.sources.map((s) => (s.node && (s.node.id || s.node.className)) || "?").join(",")); }).observe({ type: "layout-shift" }); });
        await p.evaluate((blur) => {
          for (const [id, v] of [["bk-name", "Ana Lopez"], ["bk-email", "ana.lopez@example.com"], ["bk-phone", "212 555 0100"]]) {
            const e = document.getElementById(id);
            if (blur) e.focus();
            e.value = v;
            e.dispatchEvent(new Event("input", { bubbles: true }));
            e.dispatchEvent(new Event("change", { bubbles: true }));
            if (blur) e.blur();
          }
        }, blur);
        await p.waitForTimeout(1000);
        assert.deepEqual(await box(), before, "nothing moves while the values arrive");
        assert.deepEqual(await p.evaluate(() => window.__ls), [], "no layout shift without a press");
        assert.deepEqual(await p.evaluate(() => [[...document.querySelectorAll("#bk-det .bk-e")].filter((e) => e.getClientRects().length).map((e) => e.id), ["bk-name", "bk-email", "bk-phone"].map((id) => document.getElementById(id).getAttribute("aria-invalid")), document.getElementById("bk-errs").hidden, document.querySelectorAll("#bk-errs a").length]), [[], [null, null, null], false, 0], "the messages and the invalid marks go at once and the summary stays");
        assert.deepEqual(await p.evaluate(() => { const r = document.getElementById("bk-errs"); return { title: r.firstChild.textContent, ok: r.classList.contains("is-ok"), rows: [...r.querySelectorAll("li")].map((l) => [l.className, l.getAttribute("aria-hidden"), l.textContent]), empty: [r, ...r.querySelectorAll("*")].filter((e) => e.getBoundingClientRect().height > 1 && !e.textContent.trim()).map((e) => e.tagName), hidden: getComputedStyle(r).visibility }; }), { title: "All fixed", ok: true, rows: [["is-ok", "true", "Add your full name."], ["is-ok", "true", "Add your email address, for example name@example.com."], ["is-ok", "true", "Add your mobile number, and check its country code."]], empty: [], hidden: "visible" }, "the summary keeps its rows, each a check, and shows no empty box");
        await p.click("#bk-email");
        await p.keyboard.press("ControlOrMeta+A");
        await p.keyboard.type("ana@example");
        await p.click(await payBtn(p));
        await p.waitForFunction(() => document.getElementById("e-email").classList.contains("is-on"));
        const last = await box();
        assert.deepEqual([last[0][1], last[2][2], last[1][2]], [fresh[0][1], fresh[2][2], before[1][2]], "the press gives the room back: the fields start where they do on a fresh step, the mobile field is as high as there and the email field keeps its message");
        assert.deepEqual(await p.evaluate(() => [[...document.querySelectorAll("#bk-det .bk-e.is-on")].map((e) => e.id), document.activeElement.id, document.querySelectorAll("#bk-det [style*=min-height]").length, document.getElementById("bk-errs").style.cssText, document.getElementById("bk-errs").getClientRects().length]), [["e-email"], "bk-email", 0, "", 0]);
        await p.keyboard.press("ControlOrMeta+A");
        await p.keyboard.type("ana@example.com");
        await p.waitForFunction(() => !document.getElementById("e-email").classList.contains("is-on"));
        assert.deepEqual([(await box())[1][2], await p.evaluate(() => document.querySelectorAll("#bk-det [style*=min-height]").length)], [fresh[1][2], 0], "a typed fix gives its room back at once, as before");
        assert.deepEqual(await p.evaluate(() => window.__ls), [], "the room comes back right after a press or a key");
        assert.deepEqual(p.errors, []);
        await p.close();
      });
    }
    await ctx.close();
  }
}

for (const [name, b] of ENGINES) {
  for (const [width, height] of [[390, 844], [1440, 900]]) {
    const ctx = await engineContext(b, P, { viewport: { width, height }, reducedMotion: "reduce" });
    await check(`B126 ${name} at ${width}: after a failed Book and pay online, typing a valid name, email and mobile keeps the field being typed in still (1 px at most), each fix turns its summary row into a check, the count drops to All fixed and the summary keeps its height`, async () => {
      const p = await open(ctx, P, "/book");
      await trip(p);
      await view(p);
      await priced(p);
      await next(p);
      await p.click(await payBtn(p));
      await p.waitForFunction(() => document.querySelectorAll("#bk-errs a").length === 3);
      await p.waitForTimeout(500);
      const tall = () => p.evaluate(() => Math.round(document.getElementById("bk-errs").getBoundingClientRect().height));
      const h0 = await tall();
      const moved = [], titles = [];
      for (const [id, text] of [["bk-name", "Ana Lopez"], ["bk-email", "ana.lopez@example.com"], ["bk-phone", "2125550100"]]) {
        await p.click(`#${id}`);
        await p.waitForTimeout(150);
        for (const ch of text) {
          const a = await p.evaluate((i) => document.getElementById(i).getBoundingClientRect().top, id);
          await p.keyboard.type(ch);
          const c = await p.evaluate((i) => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(document.getElementById(i).getBoundingClientRect().top)))), id);
          if (Math.abs(c - a) > 1) moved.push(`${id} ${JSON.stringify(ch)} ${Math.round(c - a)}px`);
        }
        titles.push(await p.textContent("#bk-errs p"));
      }
      assert.deepEqual(moved, [], "the field being typed in moved");
      assert.deepEqual(titles, ["2 things to fix", "1 thing to fix", "All fixed"]);
      assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll("#bk-errs li")].map((l) => [l.className, l.getAttribute("aria-hidden")])), [["is-ok", "true"], ["is-ok", "true"], ["is-ok", "true"]]);
      assert.equal(await tall(), h0, "the summary keeps its height");
      assert.deepEqual(p.errors, []);
      await p.close();
    });
    await ctx.close();
  }
}

const VIEW_STEPS = () => {
  window.__st = [];
  let y = null;
  const f = () => {
    const v = document.getElementById("bk-view").getBoundingClientRect().top + scrollY;
    if (y !== null && Math.round(v - y)) window.__st.push(Math.round(v - y));
    y = v;
    if (window.__st.length < 80) window.__fr = requestAnimationFrame(f);
  };
  window.__fr = requestAnimationFrame(f);
};
const stopFrames = (p) => p.evaluate(() => (cancelAnimationFrame(window.__fr), window.__st));
for (const [name, b] of ENGINES) {
  for (const width of [390, 768]) {
    for (const motion of ["no-preference", "reduce"]) {
      const ctx = await engineContext(b, G, { viewport: { width, height: width < 600 ? 844 : 1024 }, reducedMotion: motion });
      await check(`B127 ${name} at ${width} with ${motion} motion, on / and /book: Flight number ${motion === "reduce" ? "opens at once" : "grows smoothly, no frame over 24 px,"} to the room of the flight answer when it gets focus, then typing the number and the answer move nothing`, async () => {
        for (const path of ["/", "/book"]) {
          const p = await open(ctx, G, path);
          await place(p, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
          await place(p, "to", "350 5th Ave, New York, NY 10118");
          await p.waitForFunction(() => document.getElementById("bk-to-area").getClientRects().length > 0, null, { timeout: 8000 });
          await p.$eval("#bk-flight", (e) => e.scrollIntoView({ block: "center", behavior: "instant" }));
          await p.waitForTimeout(300);
          const at = () => p.evaluate(() => [Math.round(document.getElementById("bk-view").getBoundingClientRect().top + scrollY), Math.round(document.getElementById("bk-flight-status").getBoundingClientRect().height)]);
          const a = await at();
          await p.evaluate(VIEW_STEPS);
          await p.click("#bk-flight");
          await p.waitForTimeout(800);
          const steps = await stopFrames(p);
          const c = await at();
          assert.ok(c[1] >= 100 && c[0] - a[0] >= c[1] - a[1] && c[0] - a[0] <= c[1] - a[1] + 8, `${path}: the room is ${c[1]}px and Book your ride moved ${c[0] - a[0]}px`);
          if (motion === "reduce") assert.equal(steps.length, 1, `${path}: ${steps}`);
          else assert.ok(steps.length >= 5 && Math.max(...steps.map(Math.abs)) <= 24, `${path}: ${steps}`);
          await p.keyboard.type("EK201", { delay: 60 });
          await p.waitForFunction(() => document.querySelector("#bk-flight-status .bk-flc button"), null, { timeout: 8000 });
          await p.waitForTimeout(400);
          assert.deepEqual(await at(), c, `${path}: typing the number or the answer moved Book your ride or resized the room`);
          assert.deepEqual(p.errors, []);
          await p.close();
        }
      });
      await ctx.close();
    }
  }
}
for (const [name, b] of ENGINES) {
  for (const width of [390, 768]) {
    for (const motion of ["no-preference", "reduce"]) {
      const ctx = await engineContext(b, G, { viewport: { width, height: width < 600 ? 844 : 1024 }, reducedMotion: motion });
      await check(`B128 ${name} at ${width} with ${motion} motion: a pickup time before the landing adds its line under Pickup time ${motion === "reduce" ? "at once" : "smoothly, no frame over 24 px"}`, async () => {
        const p = await open(ctx, G, "/book");
        await place(p, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
        await place(p, "to", "350 5th Ave, New York, NY 10118");
        await pickDate(p, "#bk-date-btn", DATE);
        await p.keyboard.press("Escape");
        await p.fill("#bk-flight", "EK201");
        await p.waitForFunction(() => document.querySelector("#bk-flight-status .bk-flc"), null, { timeout: 8000 });
        const y0 = await p.evaluate(() => Math.round(document.getElementById("bk-view").getBoundingClientRect().top + scrollY));
        if ((await p.getAttribute("#bk-time-btn", "aria-expanded")) !== "true") await p.click("#bk-time-btn");
        const o = p.locator('#bk-tm [role=option][data-v="14:00"]');
        await p.waitForFunction(() => getComputedStyle(document.getElementById("bk-tm")).opacity === "1");
        await scrollIdle(p);
        await o.evaluate((x) => { const l = x.closest("[role=listbox]"), a = x.getBoundingClientRect(), c = l.getBoundingClientRect(); l.scrollTop += a.top - c.top - (c.height - a.height) / 2; });
        await p.evaluate(VIEW_STEPS);
        await o.click();
        await p.waitForTimeout(800);
        const steps = await stopFrames(p);
        const [y1, hint] = await p.evaluate(() => [Math.round(document.getElementById("bk-view").getBoundingClientRect().top + scrollY), document.getElementById("bk-time-h").textContent]);
        assert.equal(hint, "This pickup is before your flight lands.");
        const grew = y1 - y0;
        assert.ok(grew >= 20 && Math.abs(steps.reduce((x, v) => x + v, 0) - grew) <= steps.length, `Book your ride moved ${grew}px in ${steps}`);
        if (motion === "reduce") assert.equal(steps.length, 1, String(steps));
        else assert.ok(steps.length >= 5 && Math.max(...steps.map(Math.abs)) <= 24, String(steps));
        assert.deepEqual(p.errors, []);
        await p.close();
      });
      await ctx.close();
    }
  }
}
for (const [name, b] of ENGINES) {
  for (const [width, height] of [[320, 640], [1024, 768], [1440, 900]]) {
    const ctx = await engineContext(b, P, { viewport: { width, height }, reducedMotion: "reduce" });
    await check(`B129 ${name} at ${width}: when the Return tab opens the return block, Add stop, the link row and Date stay where they are, and One way closes it with them still there`, async () => {
      const p = await open(ctx, P, "/locations/jfk-airport");
      await place(p, "to", "350 5th Ave, New York, NY 10118");
      await p.waitForTimeout(200);
      const at = () => p.evaluate(() => ["bk-addstop", "bk-adds", "bk-date-f"].map((id) => { const r = document.getElementById(id).getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top + scrollY), Math.round(r.height)]; }));
      const a = await at();
      await addReturn(p);
      await p.waitForFunction(() => document.getElementById("bk-return").checked);
      assert.deepEqual([await at(), await p.isVisible("#bk-ret-f")], [a, true], "Add stop, the link row or Date moved");
      await removeReturn(p);
      await p.waitForFunction(() => !document.getElementById("bk-return").checked);
      assert.deepEqual([await at(), await p.isVisible("#bk-ret-f")], [a, false]);
      assert.deepEqual(p.errors, []);
      await p.close();
    });
    await ctx.close();
  }
}
for (const [name, b] of ENGINES) {
  for (const width of [320, 375, 390]) {
    const ctx = await engineContext(b, P, { viewport: { width, height: 844 }, reducedMotion: "reduce" });
    await check(`B130 ${name} at ${width}: the clock time and New York time stay whole on Check your trip and on the confirmation, and 24 hours stays whole in the help line`, async () => {
      const p = await open(ctx, P, "/book");
      await trip(p);
      await view(p);
      await priced(p);
      await next(p);
      const whole = (sel) => p.evaluate((q) => [...document.querySelectorAll(q)].map((e) => { const r = document.createRange(); r.selectNodeContents(e); return [e.textContent, new Set([...r.getClientRects()].filter((x) => x.width > 1).map((x) => Math.round(x.top))).size]; }), sel);
      assert.deepEqual(await whole("#bk-check-rows dd .nowrap"), [["12:40 PM", 1], ["New York time", 1]]);
      await details(p);
      await Promise.all([p.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/, { timeout: 20000 }), payTip(p)]);
      await p.waitForFunction(() => /\d/.test((document.getElementById("cf-total") || {}).textContent || ""), null, { timeout: 15000 });
      assert.deepEqual(await whole("#cf-rows dd .nowrap"), [["12:40 PM", 1], ["New York time", 1]]);
      assert.deepEqual(await whole("#cf-help .nowrap"), [["24 hours", 1]]);
      assert.deepEqual(p.errors, []);
      await p.close();
    });
    await ctx.close();
  }
}
async function classicChromium() {
  if (process.platform !== "darwin") return null;
  const m = /^(.*[\\/]ms-playwright)[\\/]chromium-(\d+)[\\/]/.exec(chromium.executablePath());
  const dir = m && join(m[1], `chromium_headless_shell-${m[2]}`);
  const sub = dir && existsSync(dir) && readdirSync(dir).find((n) => n.startsWith("chrome-headless-shell-"));
  const bin = sub && join(dir, sub, "chrome-headless-shell");
  if (!bin || !existsSync(bin)) return null;
  const wrap = join(mkdtempSync(join(tmpdir(), "nlr-scrollbars-")), "chrome-headless-shell");
  writeFileSync(wrap, `#!/bin/sh\nexec "${bin}" "$@" -AppleShowScrollBars Always\n`);
  chmodSync(wrap, 0o755);
  return chromium.launch({ executablePath: wrap }).catch(() => null);
}
{
  const cb = await classicChromium();
  if (!cb) console.log("  ..   classic scroll bars cannot be forced here, B131 is skipped");
  else {
    for (const [width, height] of [[1024, 768], [1060, 800]]) {
      const ctx = await engineContext(cb, P, { viewport: { width, height }, reducedMotion: "reduce" });
      await check(`B131 chromium at ${width} with classic 15 px scroll bars, as on Windows or a Mac with a mouse: Choose your vehicle stays on one line`, async () => {
        const p = await open(ctx, P, "/book");
        assert.equal(await p.evaluate(() => innerWidth - document.documentElement.scrollWidth), 15, "the scroll bar takes no room, so this run proves nothing");
        await trip(p);
        await view(p);
        await priced(p);
        assert.equal(await p.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.getElementById("bk-opt-h").lastChild); return r.getClientRects().length; }), 1);
        assert.deepEqual(p.errors, []);
        await p.close();
      });
      await ctx.close();
    }
    await cb.close();
  }
}

const SHIFTS = () => { window.__ls = []; if ((PerformanceObserver.supportedEntryTypes || []).includes("layout-shift")) new PerformanceObserver((l) => { for (const e of l.getEntries()) e.hadRecentInput || window.__ls.push(e.sources.map((s) => (s.node && (s.node.id || s.node.className)) || "?").join(",")); }).observe({ type: "layout-shift" }); };
const TIMED_STEPS = (id) => {
  window.__st = [];
  let y = null, t = null;
  const f = (now) => {
    const v = document.getElementById(id).getBoundingClientRect().top + scrollY;
    if (y !== null && Math.round(v - y)) window.__st.push([Math.round(v - y), Math.round(now - t)]);
    y = v;
    t = now;
    if (window.__st.length < 80) window.__fr = requestAnimationFrame(f);
  };
  window.__fr = requestAnimationFrame(f);
};
const glides = (steps) => steps.length >= 2 && steps.every(([d, dt]) => Math.abs(d) <= 24 * Math.max(1, dt / 17));
const fmtSteps = (steps) => steps.map(([d, dt]) => `${d}px/${dt}ms`).join(" ");
for (const [name, b] of ENGINES) {
  for (const [width, height] of [[390, 844], [1440, 900]]) {
    const ctx = await engineContext(b, P, { viewport: { width, height }, reducedMotion: "reduce" });
    await check(`B132 ${name} at ${width}: after a failed Book and pay online, a fixed field that goes wrong again, by a wrong email or by emptying it, turns its summary row back into its link and the count back up at once, gets its message and invalid mark back when it is left, and All fixed shows only while every field is right`, async () => {
      const p = await open(ctx, P, "/book");
      await trip(p);
      await view(p);
      await priced(p);
      await next(p);
      await p.click(await payBtn(p));
      await p.waitForFunction(() => document.querySelectorAll("#bk-errs a").length === 3);
      await p.waitForTimeout(500);
      const h0 = await p.evaluate(() => Math.round(document.getElementById("bk-errs").getBoundingClientRect().height));
      const sum = () => p.evaluate(() => { const r = document.getElementById("bk-errs"); return [r.firstChild.textContent, [...r.querySelectorAll("li")].map((l) => (l.querySelector("a") ? l.querySelector("a").getAttribute("href") : `${l.className} ${l.getAttribute("aria-hidden")}`)), r.classList.contains("is-ok"), Math.round(r.getBoundingClientRect().height), document.getElementById("e-email").classList.contains("is-on"), document.getElementById("bk-email").getAttribute("aria-invalid")]; });
      await p.evaluate(SHIFTS);
      await p.click("#bk-email");
      await p.keyboard.type("ana.lopez@example.com");
      assert.deepEqual(await sum(), ["2 things to fix", ["#bk-name", "is-ok true", "#bk-phone"], false, h0, false, null], "a typed fix turns its row into a check");
      await p.keyboard.press("ControlOrMeta+A");
      await p.keyboard.type("ana@example");
      assert.deepEqual(await sum(), ["3 things to fix", ["#bk-name", "#bk-email", "#bk-phone"], false, h0, false, null], "a wrong email turns the row back into its link at once, and its message waits while the field is typed in");
      await p.keyboard.press("Tab");
      await p.waitForFunction(() => document.getElementById("e-email").classList.contains("is-on"));
      assert.deepEqual(await sum(), ["3 things to fix", ["#bk-name", "#bk-email", "#bk-phone"], false, h0, true, "true"], "leaving the email wrong brings its message and invalid mark back");
      await p.fill("#bk-name", "Ana Lopez");
      await p.fill("#bk-phone", "+1 212 555 0100");
      assert.deepEqual((await sum()).slice(0, 4), ["1 thing to fix", ["is-ok true", "#bk-email", "is-ok true"], false, h0], "the wrong email keeps All fixed away");
      await p.click("#bk-email");
      await p.keyboard.press("ControlOrMeta+A");
      await p.keyboard.type("ana@example.com");
      await p.waitForFunction(() => !document.getElementById("e-email").classList.contains("is-on"));
      assert.deepEqual(await sum(), ["All fixed", ["is-ok true", "is-ok true", "is-ok true"], true, h0, false, null]);
      await p.keyboard.press("ControlOrMeta+A");
      await p.keyboard.press("Backspace");
      assert.deepEqual(await sum(), ["1 thing to fix", ["is-ok true", "#bk-email", "is-ok true"], false, h0, false, null], "emptying a fixed field turns its row back into its link at once");
      await p.keyboard.press("Tab");
      await p.waitForFunction(() => document.getElementById("e-email").classList.contains("is-on"));
      assert.deepEqual((await sum()).slice(0, 2).concat((await sum()).slice(4)), ["1 thing to fix", ["is-ok true", "#bk-email", "is-ok true"], true, "true"], "leaving it empty brings its message and invalid mark back");
      assert.deepEqual(await p.evaluate(() => window.__ls), [], "nothing moves without a key or a press");
      assert.deepEqual(p.errors, []);
      await p.close();
    });
    await ctx.close();
  }
}
for (const [name, b] of ENGINES) {
  for (const width of [390, 768]) {
    for (const motion of ["no-preference", "reduce"]) {
      const ctx = await engineContext(b, G, { viewport: { width, height: width < 600 ? 844 : 1024 }, reducedMotion: motion });
      await check(`B133 ${name} at ${width} with ${motion} motion, on / and /book: Flight number left empty, with part of a number, with a number that is not found or after a failed lookup gives its answer room back ${motion === "reduce" ? "at once" : "smoothly, no frame over 24 px,"} down to the line it shows, with no shift that a key or a tap did not start, and tabbing through the empty field leaves no room`, async () => {
        for (const [path, num] of [["/", ""], ["/", "ZZ9999"], ["/book", "EK"], ["/book", "ZZ5000"]]) {
          const p = await open(ctx, G, path);
          await place(p, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
          await place(p, "to", "350 5th Ave, New York, NY 10118");
          await p.waitForFunction(() => document.getElementById("bk-to-area").getClientRects().length > 0, null, { timeout: 8000 });
          await p.$eval("#bk-flight", (e) => e.scrollIntoView({ block: "center", behavior: "instant" }));
          await p.waitForTimeout(300);
          const at = () => p.evaluate(() => { const s = document.getElementById("bk-flight-status"), r = s.getBoundingClientRect(), q = document.createRange(); q.selectNodeContents(s); const t = [...q.getClientRects()].filter((x) => x.height > 1); return [Math.round(document.getElementById("bk-view").getBoundingClientRect().top + scrollY), Math.round(r.height), Math.round(r.height - (t.length ? Math.max(...t.map((x) => x.bottom)) - r.top : 0))]; });
          await p.click("#bk-flight");
          await p.waitForTimeout(500);
          if (num) await p.keyboard.type(num, { delay: 40 });
          if (/\d/.test(num)) {
            await p.waitForResponse((r) => r.url().includes("/api/flight") && (r.request().postData() || "").includes(num), { timeout: 8000 });
            await p.waitForFunction(() => !document.querySelector("#bk-flight-status .bk-ring"));
            await p.waitForTimeout(200);
          }
          const o = await at();
          assert.ok(o[1] >= 100 && o[2] >= 40, `${path} ${num}: the open room is ${o[1]}px with ${o[2]}px blank`);
          await p.evaluate(SHIFTS);
          await p.evaluate(TIMED_STEPS, "bk-view");
          await p.waitForTimeout(100);
          await p.keyboard.press("Tab");
          await p.waitForTimeout(800);
          const steps = await stopFrames(p);
          const c = await at();
          assert.ok(c[2] <= 2 && c[1] < o[1] - 40, `${path} ${num}: the box is ${c[1]}px with ${c[2]}px blank after the field was left`);
          assert.ok(Math.abs(o[0] - c[0] - (o[1] - c[1])) <= 1, `${path} ${num}: Book your ride moved ${c[0] - o[0]}px for ${o[1] - c[1]}px of room`);
          if (motion === "reduce") assert.equal(steps.length, 1, `${path} ${num}: ${fmtSteps(steps)}`);
          else assert.ok(glides(steps), `${path} ${num}: ${fmtSteps(steps)}`);
          assert.deepEqual(await p.evaluate(() => window.__ls), [], `${path} ${num}: a shift without a key or a tap`);
          if (!num) {
            await p.keyboard.press("Shift+Tab");
            await p.waitForFunction(() => document.activeElement.id === "bk-flight");
            await p.waitForTimeout(600);
            assert.ok((await at())[1] >= 100, `${path}: the room opens again on the way back in`);
            await p.keyboard.press("Tab");
            await p.waitForTimeout(800);
            assert.deepEqual(await at(), c, `${path}: tabbing through the empty field leaves no room`);
          }
          assert.deepEqual(p.errors, []);
          await p.close();
        }
      });
      await ctx.close();
    }
  }
}
for (const [name, b] of ENGINES) {
  for (const [width, height] of [[320, 256], [360, 225]]) {
    for (const motion of ["reduce", "no-preference"]) {
      const ctx = await engineContext(b, G, { viewport: { width, height }, reducedMotion: motion });
      await check(`B133 ${name} at ${width} by ${height}, a laptop at 400% zoom, with ${motion} motion, on /book and /: Shift+Tab from Flight number back to Pickup time, the field before it, leaves Pickup time whole in view under the sticky header once the flight room has closed (WCAG 2.4.11)`, async () => {
        for (const path of ["/book", "/"]) {
          const p = await open(ctx, G, path);
          await place(p, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
          await p.evaluate(() => { document.activeElement.blur(); scrollTo({ top: 0, behavior: "instant" }); });
          await p.focus("#bk-flight");
          await p.waitForTimeout(500);
          await p.keyboard.press(name === "webkit" ? "Alt+Shift+Tab" : "Shift+Tab");
          await p.waitForFunction(() => document.activeElement.id === "bk-time-btn" && document.getElementById("bk-flight-status").getAnimations().every((a) => a.playState !== "running"));
          await scrollIdle(p);
          const at = await p.evaluate(() => { const r = document.activeElement.getBoundingClientRect(); return [Math.round(r.top - document.querySelector(".site-header").getBoundingClientRect().bottom), Math.round(innerHeight - r.bottom)]; });
          assert.ok(at[0] >= 0 && at[1] >= 0, `${path}: Pickup time is ${at[0]}px under the header bottom and ${at[1]}px over the window bottom`);
          assert.deepEqual(p.errors, []);
          await p.close();
        }
      });
      await ctx.close();
    }
  }
}
for (const [name, b] of ENGINES) {
  for (const width of [390, 768]) {
    for (const motion of ["no-preference", "reduce"]) {
      const ctx = await engineContext(b, G, { viewport: { width, height: width < 600 ? 844 : 1024 }, reducedMotion: motion });
      await check(`B134 ${name} at ${width} with ${motion} motion, on / and /book: picking an airport as the pickup opens the flight row ${motion === "reduce" ? "at once" : "smoothly, no frame over 24 px,"} and nothing moves without the pick`, async () => {
        for (const path of ["/", "/book"]) {
          const p = await open(ctx, G, path);
          await type(p, "from", "jfk t4");
          const label = "John F. Kennedy (JFK), Terminal 4";
          const opt = p.locator(`#bk-from-list [role=option][aria-label="${label}"], #bk-from-list [role=option][aria-label="Terminal 4, John F. Kennedy (JFK)"]`).first();
          await opt.waitFor({ state: "visible" });
          await p.waitForTimeout(300);
          const y = () => p.evaluate(() => [Math.round(document.getElementById("bk-view").getBoundingClientRect().top + scrollY), document.getElementById("bk-flight-f").classList.contains("is-shown"), Math.round(document.getElementById("bk-flight-f").getBoundingClientRect().height)]);
          const a = await y();
          assert.equal(a[1], false, `${path}: the flight row shows before the pick`);
          await p.evaluate(SHIFTS);
          await p.evaluate(TIMED_STEPS, "bk-view");
          await opt.click();
          await p.waitForTimeout(800);
          const steps = await stopFrames(p);
          const c = await y();
          assert.ok(c[1] && c[2] >= 40 && c[0] - a[0] >= c[2], `${path}: the row is ${c[2]}px and Book your ride moved ${c[0] - a[0]}px`);
          if (motion === "reduce") assert.equal(steps.length, 1, `${path}: ${fmtSteps(steps)}`);
          else assert.ok(glides(steps), `${path}: ${fmtSteps(steps)}`);
          assert.deepEqual(await p.evaluate(() => window.__ls), [], `${path}: a shift without the pick`);
          assert.deepEqual(p.errors, []);
          await p.close();
        }
      });
      await ctx.close();
    }
  }
}
for (const [name, b] of ENGINES) {
  for (const [width, height] of [[1440, 900], [1024, 768]]) {
    for (const motion of ["no-preference", "reduce"]) {
      const ctx = await engineContext(b, G, { viewport: { width, height }, reducedMotion: motion });
      await check(`B135 ${name} / at ${width} with ${motion} motion: on the desktop homepage the before-landing line under Pickup time comes and goes ${motion === "reduce" ? "at once" : "smoothly, no frame over 24 px,"} as on /book, so the flight row slides`, async () => {
        const p = await open(ctx, G, "/");
        await place(p, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
        await place(p, "to", "350 5th Ave, New York, NY 10118");
        await p.waitForFunction(() => document.getElementById("bk-to-area").getClientRects().length > 0, null, { timeout: 8000 });
        await pickDate(p, "#bk-date-btn", DATE);
        await p.keyboard.press("Escape");
        await p.fill("#bk-flight", "EK201");
        await p.waitForFunction(() => document.querySelector("#bk-flight-status .bk-flc"), null, { timeout: 8000 });
        for (const [v, on] of [["14:00", true], ["16:00", false]]) {
          const y0 = await p.evaluate(() => Math.round(document.getElementById("bk-flight-f").getBoundingClientRect().top + scrollY));
          if ((await p.getAttribute("#bk-time-btn", "aria-expanded")) !== "true") await p.click("#bk-time-btn");
          const o = p.locator(`#bk-tm [role=option][data-v="${v}"]`);
          await p.waitForFunction(() => getComputedStyle(document.getElementById("bk-tm")).opacity === "1");
          await scrollIdle(p);
          await o.evaluate((x) => { const l = x.closest("[role=listbox]"), a = x.getBoundingClientRect(), c = l.getBoundingClientRect(); l.scrollTop += a.top - c.top - (c.height - a.height) / 2; });
          await p.evaluate(TIMED_STEPS, "bk-flight-f");
          await o.click();
          await p.waitForTimeout(800);
          const steps = await stopFrames(p);
          const [y1, hint] = await p.evaluate(() => [Math.round(document.getElementById("bk-flight-f").getBoundingClientRect().top + scrollY), document.getElementById("bk-time-h").hidden ? "" : document.getElementById("bk-time-h").textContent]);
          assert.equal(hint, on ? "This pickup is before your flight lands." : "", v);
          const moved = y1 - y0;
          assert.ok((on ? moved : -moved) >= 20 && Math.abs(steps.reduce((x, s) => x + s[0], 0) - moved) <= steps.length, `${v}: the flight row moved ${moved}px in ${fmtSteps(steps)}`);
          if (motion === "reduce") assert.equal(steps.length, 1, `${v}: ${fmtSteps(steps)}`);
          else assert.ok(glides(steps), `${v}: ${fmtSteps(steps)}`);
        }
        assert.deepEqual(p.errors, []);
        await p.close();
      });
      await ctx.close();
    }
  }
}
for (const [name, b] of ENGINES) {
  const ctx = await engineContext(b, P, { viewport: { width: 320, height: 844 }, reducedMotion: "reduce" });
  await check(`B136 ${name} from 320 to 430: S-Class and BMW 7 Series each stay on one line in the First Class card, and at 320 on Check your trip and on the confirmation`, async () => {
    const whole = (sel) => p.evaluate((q) => [...document.querySelectorAll(q)].filter((e) => e.getClientRects().length).flatMap((e) => {
      const out = [], walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
      for (let n; (n = walk.nextNode()); ) for (const m of n.data.matchAll(/S-Class|BMW\s7\sSeries/g)) {
        const r = document.createRange();
        r.setStart(n, m.index);
        r.setEnd(n, m.index + m[0].length);
        out.push([m[0].replace(/\s/g, " "), new Set([...r.getClientRects()].filter((x) => x.width > 1).map((x) => Math.round(x.top))).size]);
      }
      return out;
    }), sel);
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    for (const width of [320, 360, 375, 390, 414, 430]) {
      await p.setViewportSize({ width, height: 844 });
      await p.waitForTimeout(100);
      assert.deepEqual(await whole("#bk-m-first"), [["S-Class", 1], ["BMW 7 Series", 1]], `${width}`);
    }
    await p.setViewportSize({ width: 320, height: 844 });
    await p.click('label[for="bk-c-first"]');
    await p.waitForTimeout(300);
    await next(p);
    assert.deepEqual(await whole("#bk-check-rows dd"), [["S-Class", 1], ["BMW 7 Series", 1]], "Check your trip");
    await details(p);
    await Promise.all([p.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/, { timeout: 20000 }), payTip(p)]);
    await p.waitForFunction(() => /\d/.test((document.getElementById("cf-total") || {}).textContent || ""), null, { timeout: 15000 });
    assert.deepEqual(await whole("#cf-rows dd"), [["S-Class", 1], ["BMW 7 Series", 1]], "the confirmation");
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await ctx.close();
}

for (const [name, b] of ENGINES) {
  const ctx = await engineContext(b, P, { viewport: { width: 320, height: 800 }, javaScriptEnabled: false });
  await check(`B137 ${name} without javascript at 320: a line that cannot break and is wider than the card, added at the end of the actions, overflows on its own and leaves every field inside the booking card`, async () => {
    for (const path of ["/book", "/", "/locations/jfk-airport"]) {
      const p = await open(ctx, P, path);
      const out = await p.evaluate(() => {
        const f = document.getElementById("book-form"), x = document.createElement("p");
        x.textContent = "W".repeat(40);
        document.getElementById("bk-act").append(x);
        const edge = f.getBoundingClientRect().right - parseFloat(getComputedStyle(f).paddingRight) + 0.5;
        const r = document.createRange();
        r.selectNodeContents(x);
        return [r.getBoundingClientRect().right > edge, [...f.querySelectorAll(".field input:not([type=hidden]), .field select, .field textarea")].filter((e) => e.getClientRects().length && e.getBoundingClientRect().right > edge).map((e) => e.id)];
      });
      assert.deepEqual(out, [true, []], path);
      await p.close();
    }
  });
  await ctx.close();
}

for (const [width, height] of [[390, 844], [1440, 900]]) {
  const ctx = await context(G, { viewport: { width, height } });
  const ride = (cls) => {
    if (AIN(cls)) return allIn(cls, 46);
    const r = DISTANCE_RATES[rateKey(cls)];
    const fare = Math.max(r.minimum, r.base + Math.round((46 * r.mile) / 10) + Math.min(27, Math.floor(46 / 4 + 10)) * r.minute);
    return { fare, fee: percentCents(fare, FEE_PERCENT) };
  };
  const total = (cls) => { const x = ride(cls); return x.fare + x.fee; };
  await check(`B138 at ${width} a one-way trip with no airport end shows distance and time prices on the cards, the panel with no tolls line and the after the ride note, keeps CLS 0, and pays the same total with its route token`, async () => {
    const p = await open(ctx, G, "/book");
    await trip(p, { from: ["edition", "The New York EDITION"], to: ["bedford", "277 Bedford Avenue"], time: "14:00" });
    await view(p);
    await priced(p);
    await settle(p, 600);
    assert.deepEqual(await cards(p), DIST_CARDS(total));
    assert.deepEqual([ride("sprinter").fare, total("sprinter")], [DISTANCE_RATES["sprinter-executive"].minimum, 39200]);
    const suv = ride("suv");
    assert.deepEqual(await panel(p), { lines: [["Fare", cash(suv.fare)], [L_FEES, cash(suv.fee)]], total: cash(total("suv")), notes: ALL_IN_NOTE });
    let [value, shifts] = await cls(p);
    assert.equal(value, 0, shifts.join(" | "));
    await plain(p);
    assert.deepEqual((await panel(p)).total, cash(total("suv")), "None leaves the ride price");
    await p.click('label[for="bk-c-sprinter-executive"]');
    await priced(p);
    await settle(p, 500);
    assert.deepEqual(await p.evaluate(() => [[...document.querySelectorAll("#quote .bk-q")].filter((e) => e.getClientRects().length).map((e) => e.id), document.getElementById("price").hidden]), [[], false]);
    const van = ride("sprinter");
    assert.deepEqual(await panel(p), { lines: [["Fare", cash(van.fare)], [L_FEES, cash(van.fee)]], total: cash(total("sprinter")), notes: POLICY.later.hourly });
    await p.click('label[for="bk-c-sedan"]');
    await priced(p);
    await next(p);
    await details(p);
    await priced(p);
    const sedan = ride("sedan");
    const want = [["Fare", cash(sedan.fare)], [L_FEES, cash(sedan.fee)]];
    assert.deepEqual((await panel(p)).lines, want);
    assert.ok((await waText(p, "#q-wa")).endsWith(`\nTotal shown: ${cash(total("sedan"))}\nName: Ana Lopez\nEmail: ana.lopez@example.com\nMobile: +1 212 555 0100\nContact: Phone`));
    const bodies = [];
    p.on("request", (r) => r.method() === "POST" && r.url().endsWith("/api/book") && bodies.push(JSON.parse(r.postData() || "{}")));
    await p.route("**/api/book?session_id=*", async (route) => { await new Promise((r) => setTimeout(r, 900)); await route.continue().catch(() => {}); });
    await Promise.all([p.waitForURL(/\/booking-confirmed/), payTip(p)]);
    assert.match(bodies.find((b) => b.action === "pay").route, /^r1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/);
    assert.deepEqual(await p.evaluate(() => [[...document.querySelectorAll("#cf-lines tr")].map((tr) => tr.cells[0].textContent), document.getElementById("cf-notes").textContent]), [["Fare", "Service fee"], ALL_IN_NOTE]);
    await p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
    assert.deepEqual(await p.$$eval("#cf-lines tr", (r) => r.map((x) => [x.cells[0].textContent, x.cells[1].textContent])), want);
    assert.deepEqual([await p.textContent("#cf-total"), await p.textContent("#cf-notes")], [cash(total("sedan")), ALL_IN_NOTE]);
    await p.waitForTimeout(300);
    [value, shifts] = await cls(p);
    assert.equal(value, 0, shifts.join(" | "));
    assert.deepEqual([p.errors, p.failed], [[], []]);
    await p.close();
  });
  await check(`B221 at ${width} the Electric Class card sits after the Executive Sedan and before the Sprinters with its Lyriq photo and $250.00 from JFK, a /book?class=electric link chooses it, and it pays $250.00 with its own lines and name on the confirmation`, async () => {
    const p = await open(ctx, G, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    await plain(p);
    await p.evaluate(() => Promise.all(["sedan", "electric", "sprinter-luxury-jet"].map((k) => { const i = document.querySelector(`label[for="bk-c-${k}"] img`); i.loading = "eager"; return i.complete && i.naturalWidth ? 0 : new Promise((r) => { i.onload = i.onerror = r; }); })));
    const rows = await p.evaluate(() => [...document.querySelectorAll("label.bk-card")].filter((c) => c.checkVisibility()).map((c) => { const r = c.getBoundingClientRect(), i = c.querySelector("img"); return [c.getAttribute("for"), c.querySelector(".bk-card__name").textContent, c.querySelector(".bk-card__model").textContent, i ? i.getAttribute("src") : "", Math.round(r.left) >= 0 && Math.round(r.right) <= innerWidth, i ? i.naturalWidth > 0 : false]; }));
    assert.deepEqual(rows.slice(4, 7), [["bk-c-sedan", "Executive Sedan", "Mercedes-Benz E-Class or similar", "/fleet/mercedes-e-class-studio-card-300.webp", true, true], ["bk-c-electric", "Electric Class", "Cadillac Lyriq or similar", "/fleet/cadillac-lyriq-card-300.webp", true, true], ["bk-c-sprinter-luxury-jet", "Jet Sprinter", "Luxury Sprinter", "/fleet/sprinter-luxury-jet-street-card-300.webp", true, true]]);
    assert.deepEqual((await cards(p)).slice(4, 6), [cash(ownAt("sedan", "jfk")), "$250.00"]);
    assert.equal(cash(ownAt("sedan", "jfk")), "$170.00", "the owner's Executive Sedan price from Manhattan");
    const inside = await p.evaluate(() => ["sedan", "electric"].map((k) => { const c = document.querySelector(`label[for="bk-c-${k}"]`).getBoundingClientRect(); return ["n", "m", "p"].map((x) => document.getElementById(`bk-${x}-${k}`).getBoundingClientRect()).filter((r) => r.width > 0).every((r) => r.left >= c.left - 0.5 && r.right <= c.right + 0.5 && r.bottom <= c.bottom + 0.5); }));
    assert.deepEqual(inside, [true, true], "the name, model line and any price shown on both cards stay inside their card");
    await p.click('label[for="bk-c-electric"]');
    await p.waitForFunction(() => /250\.00/.test(document.getElementById("price-total").textContent));
    assert.deepEqual(await panel(p), { lines: [["Fare", "$211.82"], [L_FEES, "$25.42"], [L_TOLLS, "$12.76"]], total: "$250.00", notes: NOTES.included + POLICY.later.airport });
    assert.equal(await p.textContent("#bk-choice"), "Electric ClassCadillac Lyriq or similar");
    await next(p);
    await details(p);
    await priced(p);
    const bodies = [];
    p.on("request", (r) => r.method() === "POST" && r.url().endsWith("/api/book") && bodies.push(JSON.parse(r.postData() || "{}")));
    await Promise.all([p.waitForURL(/\/booking-confirmed/), payTip(p)]);
    assert.equal(bodies.find((b) => b.action === "pay").class, "electric");
    await p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
    assert.deepEqual(await p.$$eval("#cf-lines tr", (r) => r.map((x) => [x.cells[0].textContent, x.cells[1].textContent])), [["Fare", "$211.82"], [L_FEES, "$25.42"], [L_TOLLS, "$12.76"]]);
    assert.equal(await p.textContent("#cf-total"), "$250.00");
    assert.match(await p.textContent("#cf-summary"), /From JFK, Electric Class\.$/);
    await p.goto(`${G.base}/book`, { waitUntil: "load" });
    await trip(p);
    await p.waitForTimeout(500);
    await p.goto(`${G.base}/book?class=electric`, { waitUntil: "load" });
    await view(p);
    await priced(p);
    assert.equal(await p.evaluate(() => document.querySelector("[name=class]:checked").value), "electric");
    assert.deepEqual([p.errors, p.failed], [[], []]);
    await p.close();
  });
  await check(`B330 at ${width} the VIP First Class SUV card sits third, after the Business Premium SUV, with its studio photo, the New tag above its name, its bags in line with the cards around it, its note and $350.00 from JFK, a party that grows past it and back names it without the tag, a /book?class=vip link chooses it, and it pays $350.00 with its own lines and name on the confirmation`, async () => {
    const p = await open(ctx, G, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    await plain(p);
    await p.evaluate(() => Promise.all(["premium", "vip", "first"].map((k) => { const i = document.querySelector(`label[for="bk-c-${k}"] img`); i.loading = "eager"; return i.complete && i.naturalWidth ? 0 : new Promise((r) => { i.onload = i.onerror = r; }); })));
    const rows = await p.evaluate(() => [...document.querySelectorAll("label.bk-card")].filter((c) => c.checkVisibility()).map((c) => { const r = c.getBoundingClientRect(), i = c.querySelector("img"); return [c.getAttribute("for"), c.querySelector(".bk-card__name").textContent, c.querySelector(".bk-card__model").textContent, i ? i.getAttribute("src") : "", Math.round(r.left) >= 0 && Math.round(r.right) <= innerWidth, i ? i.naturalWidth > 0 : false]; }));
    assert.deepEqual(rows.slice(1, 4).map((r) => r[0]), ["bk-c-premium", "bk-c-vip", "bk-c-first"]);
    assert.deepEqual(rows[2], ["bk-c-vip", "VIP First Class SUV", "2026 or 2027 Cadillac Escalade ESV", "/fleet/vip-escalade-card-300.webp", true, true]);
    assert.deepEqual([(await cards(p))[2], (await scopes(p))[2], await p.textContent('label[for="bk-c-vip"] .bk-card__note')], [cash(ownAt("vip", "jfk")), "", "The latest model."]);
    assert.equal(cash(ownAt("vip", "jfk")), "$350.00", "the owner's VIP First Class SUV price from Manhattan");
    const look = await p.evaluate(() => {
      const c = document.querySelector('label[for="bk-c-vip"]'), t = c.querySelector(".bk-card__tag"), n = document.getElementById("bk-n-vip"), r = document.createRange();
      r.selectNodeContents(n);
      const a = c.getBoundingClientRect(), b = t.getBoundingClientRect(), x = r.getClientRects()[0], s = getComputedStyle(t);
      const left = (k) => Math.round(document.getElementById(`bk-b-${k}`).getBoundingClientRect().left - document.querySelector(`label[for="bk-c-${k}"]`).getBoundingClientRect().left);
      const inside = ["n", "m", "p", "s", "b"].map((k) => document.getElementById(`bk-${k}-vip`).getBoundingClientRect()).concat([b, c.querySelector(".bk-card__note").getBoundingClientRect()]).filter((q) => q.width > 0).every((q) => q.left >= a.left - 0.5 && q.right <= a.right + 0.5 && q.bottom <= a.bottom + 0.5);
      return { inside, above: b.bottom <= x.top, start: Math.abs(b.left - x.left) <= 1, text: t.textContent, hidden: t.getAttribute("aria-hidden"), fill: s.backgroundColor, radius: s.borderRadius, clicks: s.pointerEvents, font: [s.fontSize, s.fontWeight], bags: ["premium", "vip", "first"].map(left).filter((v, i, l) => v === l[0]).length };
    });
    assert.deepEqual(look, { inside: true, above: true, start: true, text: "New", hidden: "true", fill: "rgb(246, 239, 223)", radius: "999px", clicks: "none", font: ["12px", "500"], bags: 3 }, "the gold New tag sits above the name at its start, the bags line up with the cards around it, and everything stays inside the card");
    await p.click('label[for="bk-c-vip"]');
    await p.waitForFunction(() => /350\.00/.test(document.getElementById("price-total").textContent));
    assert.deepEqual(await panel(p), { lines: [["Fare", "$301.11"], [L_FEES, "$36.13"], [L_TOLLS, "$12.76"]], total: "$350.00", notes: NOTES.included + POLICY.later.airport });
    assert.equal(await p.textContent("#bk-choice"), "VIP First Class SUV2026 or 2027 Cadillac Escalade ESV");
    await pax(p, 7);
    await p.waitForFunction(() => document.querySelector("[name=class]:checked").dataset.v === "sprinter-executive");
    assert.match(await p.textContent("#bk-wait"), /^Changed to Executive Luxury Sprinter for 7 passengers\./);
    await priced(p);
    await pax(p, 6);
    await p.waitForFunction(() => document.querySelector("[name=class]:checked").value === "vip");
    assert.match(await p.textContent("#bk-wait"), /^Changed to VIP First Class SUV for 6 passengers\./, "the New tag is not part of the name the status line reads");
    await p.waitForFunction(() => /350\.00/.test(document.getElementById("price-total").textContent));
    await pax(p, 1);
    await priced(p);
    await next(p);
    await details(p);
    await priced(p);
    const bodies = [];
    p.on("request", (r) => r.method() === "POST" && r.url().endsWith("/api/book") && bodies.push(JSON.parse(r.postData() || "{}")));
    await Promise.all([p.waitForURL(/\/booking-confirmed/), payTip(p)]);
    assert.equal(bodies.find((b) => b.action === "pay").class, "vip");
    await p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
    assert.deepEqual(await p.$$eval("#cf-lines tr", (r) => r.map((x) => [x.cells[0].textContent, x.cells[1].textContent])), [["Fare", "$301.11"], [L_FEES, "$36.13"], [L_TOLLS, "$12.76"]]);
    assert.equal(await p.textContent("#cf-total"), "$350.00");
    assert.match(await p.textContent("#cf-summary"), /From JFK, VIP First Class SUV\.$/);
    await p.goto(`${G.base}/book`, { waitUntil: "load" });
    await trip(p);
    await p.waitForTimeout(500);
    await p.goto(`${G.base}/book?class=vip`, { waitUntil: "load" });
    await view(p);
    await priced(p);
    assert.equal(await p.evaluate(() => document.querySelector("[name=class]:checked").value), "vip");
    assert.equal(await p.$eval("#price-total", (x) => (x.firstChild || {}).textContent || ""), "$350.00");
    assert.deepEqual([p.errors, p.failed], [[], []]);
    await p.close();
  });
  await check(`B331 at ${width} from Brooklyn to JFK the VIP First Class SUV card shows $350.00 beside the other prices, choosing it shows its lines and notes with no request, WhatsApp to reserve names the car and its total, and By the hour prices it at $504.00 for 3 hours`, async () => {
    const p = await open(ctx, G, "/book");
    await trip(p, { from: ["277 Bedford Ave, Brooklyn, NY 11211"], to: ["jfk t4", "John F. Kennedy (JFK), Terminal 4"] });
    await view(p);
    await priced(p);
    await plain(p);
    const shown = await cards(p);
    assert.deepEqual(shown.map((c) => /^\$\d/.test(c)), Array(12).fill(true), shown.join(" | "));
    assert.deepEqual([shown[2], (await scopes(p))[2]], ["$350.00", ""]);
    await p.click('label[for="bk-c-vip"]');
    await p.waitForFunction(() => /350\.00/.test(document.getElementById("price-total").textContent) && !document.getElementById("price-total").getAttribute("aria-busy"));
    assert.deepEqual(await panel(p), { lines: [["Fare", "$301.11"], [L_FEES, "$36.13"], [L_TOLLS, "$12.76"]], total: "$350.00", notes: NOTES.included + POLICY.later.airport });
    assert.deepEqual([await p.isVisible("#quote .bk-q.is-on"), await p.isVisible("#price"), await p.isVisible("#bk-next"), (await reqBar(p)).isq], [false, true, true, false]);
    await p.waitForFunction(() => /VIP First Class SUV/.test(decodeURIComponent(document.getElementById("q-wa").getAttribute("href"))), null, { timeout: 10000 });
    const wa = await waText(p, "#q-wa");
    assert.deepEqual([/\nVehicle: VIP First Class SUV(\n|$)/.test(wa), /\nTotal shown: \$350\.00(\n|$)/.test(wa)], [true, true], wa);
    await p.click("#bk-edit");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "search");
    await p.click('label[for="bk-hour"]');
    await view(p);
    await priced(p);
    assert.deepEqual([await p.isChecked("#bk-hour"), await p.inputValue("#bk-hours"), await p.evaluate(() => document.querySelector("[name=class]:checked").value)], [true, "3", "vip"]);
    await p.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(hourly("vip")));
    const { fare, fee } = hourlyPrice("vip", 3);
    assert.deepEqual([fare, fee, cash(hourly("vip"))], [45000, 5400, "$504.00"]);
    assert.deepEqual(await panel(p), { lines: [["Fare, 3 hours", cash(fare)], [L_FEES, cash(fee)]], total: "$504.00", notes: NOTES.hourly });
    assert.deepEqual([p.errors, p.failed], [[], []]);
    await p.close();
  });
  await check(`B138 at ${width} Book your ride on /locations/manhattan hands a one-way trip with no airport end to /book, and on /book a price that takes over 500 ms, show the distance and time prices with the Luxury Sprinter waiting like every class from the first frame, never on Price on request, and CLS 0`, async () => {
    for (const host of ["/locations/manhattan", "/book"]) {
      const p = await open(ctx, G, host);
      await place(p, "from", "edition", "The New York EDITION");
      await place(p, "to", "bedford", "277 Bedford Avenue");
      await pickDate(p, "#bk-date-btn", DATE);
      await setTime(p, "14:00");
      if (host === "/book") await p.route("**/api/book", async (route) => { if (route.request().method() === "POST") await new Promise((r) => setTimeout(r, 900)); await route.continue().catch(() => {}); });
      if (host === "/book") await p.click("#bk-view");
      else await Promise.all([p.waitForURL(/\/book/), p.click("#bk-view")]);
      await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
      const first = await p.evaluate(() => ["sprinter-executive", "suv"].map((k) => document.getElementById(`bk-p-${k}`).textContent));
      assert.notEqual(first[0], "Price on request", host);
      if (host === "/book") assert.ok(first[0].startsWith("...") && first[0] === first[1], `${host}: ${first.join(" | ")}`);
      await priced(p);
      await settle(p, 600);
      assert.deepEqual(await cards(p), DIST_CARDS(total), host);
      const [value, shifts] = await cls(p);
      assert.equal(value, 0, `${host}: ${shifts.join(" | ")}`);
      assert.deepEqual([p.errors, p.failed], [[], []], host);
      await p.close();
    }
  });
  await ctx.close();
}
for (const [width, height] of [[1366, 768], [1280, 800]]) {
  const ctx = await context(G, { viewport: { width, height } });
  await check(`B332 at ${width} by ${height} the VIP First Class SUV card puts its New tag on the bottom left of its photo and closes up its lines, so the first four class prices stay inside the first screen`, async () => {
    const p = await open(ctx, G, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    await p.evaluate(() => scrollTo(0, 0));
    const m = await p.evaluate(() => {
      const c = document.querySelector('label[for="bk-c-vip"]'), t = c.querySelector(".bk-card__tag").getBoundingClientRect(), ph = c.querySelector("picture").getBoundingClientRect(), n = document.getElementById("bk-n-vip").getBoundingClientRect(), a = c.getBoundingClientRect();
      return { onPhoto: t.left >= ph.left && t.right <= ph.right && t.top >= ph.top && t.bottom <= ph.bottom && ph.bottom - t.bottom <= 12 && t.left - ph.left <= 12, nameTop: Math.round(n.top - a.top), prices: [...document.querySelectorAll(".bk-card__price")].slice(0, 4).map((x) => Math.round(x.getBoundingClientRect().bottom)) };
    });
    assert.deepEqual([m.onPhoto, m.nameTop], [true, 6], JSON.stringify(m));
    assert.ok(m.prices.every((b, i) => b <= height && (!i || b > m.prices[i - 1])), `the first four class prices inside the first screen: ${m.prices}`);
    assert.deepEqual([p.errors, p.failed], [[], []]);
    await p.close();
  });
  await ctx.close();
}

for (const [width, height] of [[390, 844], [1440, 900]]) {
  const ctx = await context(G, { viewport: { width, height } });
  const ride = (cls) => {
    if (AIN(cls)) return allIn(cls, 250, ["NJ", "NY"]);
    const r = DISTANCE_RATES[rateKey(cls)];
    const fare = Math.max(AIRPORT_FARES[rateKey(cls)].jfk, r.minimum, r.base + Math.round((250 * r.mile) / 10) + 45 * r.minute);
    return { fare, fee: percentCents(fare, FEE_PERCENT) };
  };
  const total = (cls) => { const x = ride(cls); return x.fare + x.fee; };
  const njTrip = async (p) => {
    await type(p, "from", "Secaucus, NJ 07094");
    await p.waitForFunction(() => /Outside New York City/.test(document.querySelector('#bk-from-list [data-kind="typed"]')?.textContent || ""));
    await p.keyboard.press("Escape");
    await place(p, "to", "jfk", "John F. Kennedy (JFK)");
    await pickDate(p, "#bk-date-btn", DATE);
    await setTime(p, "14:00");
  };
  await check(`B153 at ${width} a New Jersey address to JFK shows True North minus $10 in the all-in classes and the airport fare or the distance and time fare in the others on the cards, the panel with no tolls line and the all-in note, the route of that price, Book and pay online and CLS 0, and pays the same total`, async () => {
    assert.deepEqual([ride("suv").fare, total("suv"), ride("sedan").fare, total("sedan")], [20893, 23400, 18080, 20250]);
    const p = await open(ctx, G, "/book");
    const w = watch(p);
    await njTrip(p);
    await view(p);
    await priced(p);
    await routed(p);
    await settle(p, 600);
    assert.deepEqual(await cards(p), DIST_CARDS(total));
    const suv = ride("suv");
    assert.deepEqual(await panel(p), { lines: [["Fare", cash(suv.fare)], [L_FEES, cash(suv.fee)]], total: cash(total("suv")), notes: ALL_IN_AIRPORT });
    assert.deepEqual([w.route.length, w.options.length, w.ride.minutes, w.ride.miles], [0, 1, 45, 25], "the options answer that priced the trip carries its route");
    assert.equal(await p.textContent("#bk-route-n"), "25.0 miles, about 45 min by car. Google Maps");
    assert.deepEqual(await p.evaluate(() => { const b = document.getElementById("bk-next"); return [getComputedStyle(b).display !== "none", b.getClientRects().length > 0, b.textContent, b.getAttribute("aria-disabled"), document.getElementById("bk-bar-go").textContent, document.getElementById("price").hidden]; }), [true, true, "Continue", null, "Continue", false]);
    let [value, shifts] = await cls(p);
    assert.equal(value, 0, shifts.join(" | "));
    await plain(p);
    await p.click('label[for="bk-c-sprinter-executive"]');
    await priced(p);
    await settle(p, 500);
    assert.deepEqual(await p.evaluate(() => [[...document.querySelectorAll("#quote .bk-q")].filter((e) => e.getClientRects().length).map((e) => e.id), document.getElementById("price").hidden]), [[], false]);
    const van = ride("sprinter");
    assert.deepEqual([van.fare, total("sprinter")], [AIRPORT_FARES["sprinter-executive"].jfk, 43724]);
    assert.deepEqual(await panel(p), { lines: [["Fare", cash(van.fare)], [L_FEES, cash(van.fee)]], total: cash(total("sprinter")), notes: POLICY.later.outside });
    const b = await reqBar(p);
    assert.deepEqual([b.isq, b.line], [false, ""]);
    await p.click('label[for="bk-c-sedan"]');
    await priced(p);
    await next(p);
    await details(p);
    await priced(p);
    const sedan = ride("sedan");
    const want = [["Fare", cash(sedan.fare)], [L_FEES, cash(sedan.fee)]];
    assert.deepEqual((await panel(p)).lines, want);
    assert.ok(await p.isVisible(await payBtn(p)), "Book and pay online on the details step");
    assert.ok((await waText(p, "#q-wa")).endsWith(`\nTotal shown: ${cash(total("sedan"))}\nName: Ana Lopez\nEmail: ana.lopez@example.com\nMobile: +1 212 555 0100\nContact: Phone`));
    const bodies = [];
    p.on("request", (r) => r.method() === "POST" && r.url().endsWith("/api/book") && bodies.push(JSON.parse(r.postData() || "{}")));
    await p.route("**/api/book?session_id=*", async (route) => { await new Promise((r) => setTimeout(r, 900)); await route.continue().catch(() => {}); });
    await Promise.all([p.waitForURL(/\/booking-confirmed/), payTip(p)]);
    assert.match(bodies.find((x) => x.action === "pay").route, /^r1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/);
    assert.deepEqual(await p.evaluate(() => [[...document.querySelectorAll("#cf-lines tr")].map((tr) => tr.cells[0].textContent), document.getElementById("cf-notes").textContent]), [["Fare", "Service fee"], ALL_IN_AIRPORT]);
    await p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
    assert.deepEqual(await p.$$eval("#cf-lines tr", (r) => r.map((x) => [x.cells[0].textContent, x.cells[1].textContent])), want);
    const long = new Date(`${DATE}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
    assert.deepEqual([await p.textContent("#cf-total"), await p.textContent("#cf-notes"), await p.isVisible("#cf-summary"), await p.textContent("#cf-summary")], [cash(total("sedan")), ALL_IN_AIRPORT, true, `${long}, 2:00 PM. Executive Sedan, 25.0 miles and 45 min.`]);
    await p.waitForTimeout(300);
    [value, shifts] = await cls(p);
    assert.equal(value, 0, shifts.join(" | "));
    assert.deepEqual([p.errors, p.failed], [[], []]);
    await p.close();
  });
  await check(`B153 at ${width} with a price that takes over 500 ms, a New Jersey address to JFK shows from the first frame the panel of a trip priced by distance and time, with no tolls line, the after the ride note without tolls until Google answers with no toll price, and the Luxury Sprinter waiting for its price like every class, and CLS 0`, async () => {
    const p = await open(ctx, G, "/book");
    await njTrip(p);
    await p.route("**/api/book", async (route) => { if (route.request().method() === "POST") await new Promise((r) => setTimeout(r, 900)); await route.continue().catch(() => {}); });
    await p.click("#bk-view");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
    const first = await p.evaluate(() => [[...document.querySelectorAll("#price-lines tr:not(.bk-hint) th")].map((x) => x.textContent), ((n) => { const c = n.cloneNode(true); c.querySelectorAll(".sr-only").forEach((x) => x.remove()); return c.textContent; })(document.getElementById("price-notes")), document.getElementById("bk-p-sprinter-executive").textContent, document.getElementById("bk-p-suv").textContent]);
    assert.deepEqual(first.slice(0, 2), [["Fare", "Service fee"], ALL_IN_AIRPORT]);
    assert.ok(first[2].startsWith("...") && first[2] === first[3], first.slice(2).join(" | "));
    await priced(p);
    await settle(p, 600);
    assert.deepEqual(await cards(p), DIST_CARDS(total));
    assert.deepEqual([(await panel(p)).lines.map(([l]) => l), (await panel(p)).notes], [["Fare", "Service fee"], ALL_IN_AIRPORT]);
    const [value, shifts] = await cls(p);
    assert.equal(value, 0, shifts.join(" | "));
    assert.deepEqual([p.errors, p.failed], [[], []]);
    await p.close();
  });
  await ctx.close();
}

for (const [width, height] of [[390, 844], [393, 852]]) {
  const ctx = await context(G, { viewport: { width, height } });
  for (const [name, from, vip] of [["a New Jersey address", "Secaucus, NJ 07094", "$413.76"], ["a Brooklyn address", "100 Court St, Brooklyn, NY 11201", "$350.00"]]) {
    await check(`B153 at ${width} by ${height} with a price that takes over 500 ms, ${name} to JFK keeps the VIP card as tall as it loaded when ${vip} replaces its loading bar, so the vehicle step has CLS 0`, async () => {
      const p = await open(ctx, G, "/book");
      await type(p, "from", from);
      await p.waitForTimeout(400);
      await p.keyboard.press("Escape");
      await place(p, "to", "jfk", "John F. Kennedy (JFK)");
      await pickDate(p, "#bk-date-btn", DATE);
      await setTime(p, "14:00");
      await p.route("**/api/book", async (route) => { if (route.request().method() === "POST") await new Promise((r) => setTimeout(r, 900)); await route.continue().catch(() => {}); });
      await p.click("#bk-view");
      await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
      await p.waitForFunction(() => document.querySelector("#bk-p-vip .bk-sk"));
      const loading = await p.evaluate(() => Math.round(document.querySelector('label[for="bk-c-vip"]').getBoundingClientRect().height));
      await priced(p);
      await settle(p, 600);
      assert.equal(await p.textContent("#bk-p-vip .bk-fig"), vip);
      assert.equal(await p.evaluate(() => Math.round(document.querySelector('label[for="bk-c-vip"]').getBoundingClientRect().height)), loading, "the VIP card keeps its height");
      const [value, shifts] = await cls(p);
      assert.equal(value, 0, shifts.join(" | "));
      assert.deepEqual([p.errors, p.failed], [[], []]);
      await p.close();
    });
  }
  await ctx.close();
}

{
  const ctx = await context(G, { viewport: { width: 1440, height: 900 } });
  await check("B333 at 1440 by 900 on the default Return search from Manhattan to JFK, the VIP First Class SUV card shows both rides right under its price, as the Business Premium SUV does, with the New tag above its name", async () => {
    const p = await open(ctx, G, "/book");
    p.keepReturn = true;
    assert.equal(await p.isChecked("#bk-return"), true, "Return is chosen at load");
    await place(p, "from", "350 5th Ave, New York, NY 10118");
    await place(p, "to", "jfk", "John F. Kennedy (JFK)");
    await pickDate(p, "#bk-date-btn", DATE);
    await setTime(p, "14:00");
    await p.evaluate((d) => { const a = document.getElementById("bk-rdate"), b = document.getElementById("bk-rtime"); a.value = d; a.dispatchEvent(new Event("change", { bubbles: true })); b.value = "18:00"; b.dispatchEvent(new Event("change", { bubbles: true })); }, nyDate(6));
    await view(p);
    await priced(p);
    await settle(p, 400);
    const look = await p.evaluate(() => ["vip", "premium"].map((k) => {
      const f = document.querySelector(`#bk-p-${k} .bk-fig`), s = document.querySelector(`#bk-p-${k} .bk-scope`), r = document.createRange();
      r.selectNodeContents(f);
      const t = [...r.getClientRects()].at(-1), b = s.getBoundingClientRect(), n = document.getElementById(`bk-n-${k}`).getBoundingClientRect();
      return { k, scope: s.textContent, gap: Math.round(b.top - t.bottom), right: Math.round(Math.abs(b.right - t.right)), underName: Math.round(b.top - n.top) };
    }));
    for (const x of look) {
      assert.equal(x.scope, "both rides", x.k);
      assert.ok(x.gap >= 0 && x.gap <= 8 && x.right <= 1, `${x.k}: both rides sits ${x.gap} px under its price, ${JSON.stringify(x)}`);
    }
    assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector('label[for="bk-c-vip"] .bk-card__tag')).gridRowStart), "1", "the New tag stays in the name row");
    assert.deepEqual([p.errors, p.failed], [[], []]);
    await p.close();
  });
  await ctx.close();
}

for (const [width, height] of [[1440, 900], [1280, 720], [1280, 600], [1536, 730]]) {
  const ctx = await context(G, { viewport: { width, height } });
  await check(`B334 at ${width} by ${height} a round trip with three passengers, Inside pickup, a child seat, an infant seat and two dogs, with Price details open, keeps Continue in view at the bottom of the side card while the price lines scroll under it`, async () => {
    const p = await open(ctx, G, "/book");
    p.keepReturn = true;
    await place(p, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await place(p, "to", "350 5th Ave, New York, NY 10118");
    await pickDate(p, "#bk-date-btn", DATE);
    await setTime(p, "19:10");
    await p.evaluate((d) => { const a = document.getElementById("bk-rdate"), b = document.getElementById("bk-rtime"); a.value = d; a.dispatchEvent(new Event("change", { bubbles: true })); b.value = "10:00"; b.dispatchEvent(new Event("change", { bubbles: true })); }, nyDate(5));
    await view(p);
    await priced(p);
    for (let i = 0; i < 2; i++) await p.click('#bk-pax-f [aria-label="More passengers"]');
    await p.waitForFunction(() => document.getElementById("bk-pax").value === "3");
    await priced(p);
    await p.check("#bk-meet");
    await p.evaluate(() => [["bk-k-toddler", "1"], ["bk-k-infant", "1"], ["bk-d-small", "1"], ["bk-d-large", "1"]].forEach(([id, v]) => { const x = document.getElementById(id); x.value = v; x.dispatchEvent(new Event("change", { bubbles: true })); }));
    await p.waitForFunction(() => /Child seats/.test(document.getElementById("price-lines").textContent) && /dog/i.test(document.getElementById("price-lines").textContent));
    await priced(p);
    await p.evaluate(() => scrollTo(0, 0));
    await p.click("#price-more");
    await settle(p, 500);
    const at = await p.evaluate(() => {
      const n = document.getElementById("bk-next").getBoundingClientRect(), s = document.getElementById("bk-side"), c = s.getBoundingClientRect();
      return { next: [Math.round(n.top), Math.round(n.bottom)], card: [Math.round(c.top), Math.round(c.bottom)], over: s.scrollHeight - s.clientHeight, sticky: getComputedStyle(document.getElementById("bk-go")).position, open: document.getElementById("price-more").getAttribute("aria-expanded") };
    });
    assert.equal(at.open, "true");
    assert.equal(at.sticky, "sticky");
    assert.ok(at.next[0] >= at.card[0] && at.next[1] <= at.card[1] && at.next[1] <= height, `Continue in view in the side card: ${JSON.stringify(at)}`);
    if (at.over > 0) {
      await p.evaluate(() => { document.getElementById("bk-side").scrollTop = 0; });
      await settle(p, 200);
      const top = await p.evaluate(() => { const n = document.getElementById("bk-next").getBoundingClientRect(), c = document.getElementById("bk-side").getBoundingClientRect(); return n.top >= c.top && n.bottom <= c.bottom; });
      assert.equal(top, true, "with the card scrolled to the top Continue still shows");
    }
    await p.click("#bk-next");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
    assert.deepEqual([p.errors, p.failed], [[], []]);
    await p.close();
  });
  await ctx.close();
}

{
  const ctx = await context(G, { viewport: { width: 390, height: 844 }, javaScriptEnabled: false });
  await check("B153 without javascript a New Jersey address to JFK pays True North minus $10 in the Business SUV and the distance and time fare over the airport fare in the Luxury Sprinter, where the picker under the rows names the Sprinter", async () => {
    const p = await open(ctx, G, "/book");
    const fill = async () => {
      await p.fill("#bk-from", "Secaucus, NJ 07094");
      await p.fill("#bk-to", "John F. Kennedy (JFK)");
      await p.fill("#bk-date", DATE);
      await setTime(p, "14:00");
      await details(p);
    };
    await fill();
    const [post] = await Promise.all([p.waitForRequest((r) => r.url().endsWith("/api/book")), p.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/, { waitUntil: "commit" }), payTip(p)]);
    assert.deepEqual(["from_text", "to_text", "class", "route"].map((k) => new URLSearchParams(post.postData()).get(k)), ["Secaucus, NJ 07094", "John F. Kennedy (JFK)", "suv", null]);
    const session = await (await fetch(`${G.base}/api/book?session_id=${new URL(p.url()).searchParams.get("session_id")}`)).json();
    assert.deepEqual([session.lines.map((l) => [l.label, l.cents]), session.total_cents, session.notes, session.summary.endsWith(". Business SUV, 25.0 miles and 45 min.")], [[["Fare", 20893], [L_FEES, 2507]], 23400, [NOTES.flatTolled, POLICY.later.airport], true], "the Business SUV pays True North minus $10 with the New York to New Jersey amount");
    await p.goto(`${G.base}/book`, { waitUntil: "load" });
    await fill();
    assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll("label.bk-card")].filter((c) => c.checkVisibility()).map((c) => c.getAttribute("for")).concat(document.getElementById("bk-sprinter-f").checkVisibility() ? ["bk-sprinter-f"] : [])), ["bk-c-suv", "bk-c-premium", "bk-c-vip", "bk-c-first", "bk-c-sedan", "bk-c-electric", ...SPRINTERS.map((k) => `bk-c-${k}`)], "without javascript the five Sprinter cards show and no Sprinter select");
    await p.click('label[for="bk-c-sprinter-executive"]');
    const [van] = await Promise.all([p.waitForRequest((r) => r.url().endsWith("/api/book")), p.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/, { waitUntil: "commit" }), payTip(p)]);
    assert.equal(new URLSearchParams(van.postData()).get("class"), "sprinter-executive");
    const paid = await (await fetch(`${G.base}/api/book?session_id=${new URL(p.url()).searchParams.get("session_id")}`)).json();
    assert.deepEqual([paid.lines.map((l) => [l.label, l.cents]), paid.total_cents, paid.notes, paid.summary.endsWith(". Executive Luxury Sprinter, 25.0 miles and 45 min.")], [[["Fare", AIRPORT_FARES["sprinter-executive"].jfk], [L_FEES, 4685]], 43724, [POLICY.later.outside], true]);
    await p.goto(`${G.base}/book`, { waitUntil: "load" });
    await fill();
    await p.click('label[for="bk-c-sprinter-limo"]');
    const [limo] = await Promise.all([p.waitForRequest((r) => r.url().endsWith("/api/book")), p.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/, { waitUntil: "commit" }), payTip(p)]);
    assert.deepEqual(["class", "sprinter"].map((k) => new URLSearchParams(limo.postData()).get(k)), ["sprinter-limo", "sprinter-executive"], "the Limo Sprinter card carries the Limo Sprinter, now priced by distance, to the confirmation, whatever the hidden select holds");
    const limoPaid = await (await fetch(`${G.base}/api/book?session_id=${new URL(p.url()).searchParams.get("session_id")}`)).json();
    assert.deepEqual([limoPaid.lines.map((l) => [l.label, l.cents]), limoPaid.total_cents, limoPaid.notes, limoPaid.summary.endsWith(". Limo Sprinter, 14 passengers, 25.0 miles and 45 min.")], [[["Fare", AIRPORT_FARES["sprinter-limo"].jfk], [L_FEES, 7363]], 68724, [POLICY.later.outside], true]);
    await p.close();
  });
  await ctx.close();
}

for (const [width, height] of [[390, 844], [1440, 900]]) {
  const ctx = await context(G, { viewport: { width, height } });
  const typedEnd = async (p, end, text, area) => {
    await type(p, end, text);
    await p.waitForFunction(([e, a]) => document.querySelector(`#bk-${e}-list [data-kind="typed"] .bk-opt__area`)?.textContent === a, [end, area]);
    await p.keyboard.press("Escape");
  };
  const asked = async (p) => {
    await p.waitForSelector("#q-street-address", { state: "visible" });
    const b = await reqBar(p);
    return [await p.textContent("#q-street-address p"), await p.evaluate(() => [...document.querySelectorAll("#quote .bk-q")].filter((e) => e.getClientRects().length).map((e) => e.id)), await p.isHidden("#price"), b.isq, b.line, b.fix, b.qline];
  };
  const ASKED = () => [REASONS["street-address"].google, ["q-street-address"], true, true, "Add the street address to see the price", "", "Price on request for this trip."];
  const askedFor = async (p, reason) => {
    await p.waitForSelector(`#q-${reason}`, { state: "visible" });
    const b = await reqBar(p);
    return [await p.textContent(`#q-${reason} p`), await p.evaluate(() => [...document.querySelectorAll("#quote .bk-q")].filter((e) => e.getClientRects().length).map((e) => e.id)), await p.isHidden("#price"), b.isq, b.line, b.fix, b.qline];
  };
  const ASKED_FOR = (reason) => [REASONS[reason].text, [`q-${reason}`], true, true, ASK_LINES[reason], "", "Price on request for this trip."];
  await check(`B154 at ${width} an end that names only an area asks for a street address: a Manhattan pickup to Brooklyn asks for the pickup street address, JFK to a New Jersey ZIP code and a street address to Brooklyn ask for the street address, a round trip to Brooklyn asks for the return pickup, each with its text, no price and the request bar line, with CLS 0, and street addresses then get their price`, async () => {
    const p = await open(ctx, G, "/book");
    await typedEnd(p, "from", "Manhattan", "Manhattan");
    await typedEnd(p, "to", "Brooklyn", "Brooklyn");
    await pickDate(p, "#bk-date-btn", DATE);
    await setTime(p, "14:00");
    await p.click("#bk-view");
    assert.deepEqual(await askedFor(p, "pickup-address"), ASKED_FOR("pickup-address"));
    assert.equal(REASONS["pickup-address"].text, "Add the pickup street address to see the price.");
    await settle(p, 600);
    let [value, shifts] = await cls(p);
    assert.equal(value, 0, shifts.join(" | "));
    await p.click("#bk-edit");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "search");
    await place(p, "from", "350 5th Ave, New York, NY 10118");
    await place(p, "to", "277 Bedford Ave, Brooklyn, NY 11211");
    await view(p);
    await priced(p);
    assert.equal(await shown(p), cash(allIn("suv", 46).total), "4.6 miles in the Business SUV is $145 plus 2.6 miles at $3, $152.80 with no gratuity");
    assert.equal(await p.isVisible("#q-street-address"), false);
    assert.deepEqual([p.errors, p.failed], [[], []]);
    await p.close();
    const q = await open(ctx, G, "/book");
    await place(q, "from", "jfk", "John F. Kennedy (JFK)");
    await typedEnd(q, "to", "07030", "Outside New York City");
    await pickDate(q, "#bk-date-btn", DATE);
    await setTime(q, "14:00");
    await q.click("#bk-view");
    assert.deepEqual(await asked(q), ASKED());
    [value, shifts] = await cls(q);
    assert.equal(value, 0, shifts.join(" | "));
    assert.deepEqual([q.errors, q.failed], [[], []]);
    await q.close();
    const r = await open(ctx, G, "/book");
    await place(r, "from", "350 5th Ave, New York, NY 10118");
    await typedEnd(r, "to", "Brooklyn", "Brooklyn");
    await pickDate(r, "#bk-date-btn", DATE);
    await setTime(r, "14:00");
    await r.click("#bk-view");
    assert.deepEqual(await asked(r), ASKED());
    await r.click("#bk-edit");
    await r.waitForFunction(() => document.getElementById("book-form").dataset.step === "search");
    await addReturn(r);
    await pickDate(r, "#bk-rdate-btn", RDATE);
    await setTime(r, "18:00", "#bk-rtime");
    await r.click("#bk-view");
    assert.deepEqual(await askedFor(r, "return-address"), ASKED_FOR("return-address"));
    assert.equal(REASONS["return-address"].text, "The drop-off is also your return pickup. Add its street address to see the price.");
    [value, shifts] = await cls(r);
    assert.equal(value, 0, shifts.join(" | "));
    assert.deepEqual([r.errors, r.failed], [[], []]);
    await r.close();
  });
  await check(`B155 at ${width} a JFK terminal typed after the airport name is a JFK pickup: the flight box and meet and greet show, the cards carry the $185 Business SUV and the routed prices, and the booking pays the flat fare with meet and greet and sends the flight number`, async () => {
    const p = await open(ctx, G, "/book");
    const typed = "Terminal 4, JFK Airport, Queens, NY";
    await typedEnd(p, "from", typed, "JFK");
    await place(p, "to", "350 5th Ave, New York, NY 10118");
    await pickDate(p, "#bk-date-btn", DATE);
    await setTime(p, "16:00");
    assert.equal(await p.isVisible("#bk-flight"), true, "the flight box shows for the typed terminal");
    await p.fill("#bk-flight", "B6 123");
    await view(p);
    await priced(p);
    assert.deepEqual(await cards(p), JFK_ROUTED);
    assert.deepEqual([await p.isVisible("#bk-meet-f"), await p.isChecked("#bk-meet-no")], [true, true], "meet and greet is offered, with Curbside pickup chosen as it opens");
    await p.check("#bk-meet");
    await p.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(RLEG().total + MEET_AND_GREET));
    const want = [...ROUTED_LINES(), ADDS[0]];
    assert.deepEqual((await panel(p)).lines, want);
    await next(p);
    await details(p);
    const bodies = [];
    p.on("request", (r) => r.method() === "POST" && r.url().endsWith("/api/book") && bodies.push(JSON.parse(r.postData() || "{}")));
    await Promise.all([p.waitForURL(/\/booking-confirmed/), payTip(p)]);
    const pay = bodies.find((x) => x.action === "pay");
    assert.deepEqual([pay.from_text, pay.flight, pay.meet], [typed, "B6 123", "1"]);
    await p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
    assert.deepEqual(await p.$$eval("#cf-lines tr", (r) => r.map((x) => [x.cells[0].textContent, x.cells[1].textContent])), want);
    assert.equal(await p.textContent("#cf-total"), cash(RLEG().total + MEET_AND_GREET));
    const [value, shifts] = await cls(p);
    assert.equal(value, 0, shifts.join(" | "));
    assert.deepEqual([p.errors, p.failed], [[], []]);
    await p.close();
  });
  await ctx.close();
}

{
  const ctx = await context(G, { viewport: { width: 390, height: 844 }, javaScriptEnabled: false });
  await check("B154 without javascript a pickup that names only an area lands on the pickup street address request, a drop-off area on the street-address request and a round trip to it on the return pickup request, each with its static text, and B155 a JFK terminal typed after the airport name pays the flat fare with meet and greet", async () => {
    const p = await open(ctx, G, "/book");
    await p.check("#bk-one");
    await p.fill("#bk-from", "Manhattan");
    await p.fill("#bk-to", "Brooklyn");
    await p.fill("#bk-date", DATE);
    await setTime(p, "14:00");
    await details(p);
    await Promise.all([p.waitForURL(/\/book#q-pickup-address$/), payTip(p)]);
    assert.deepEqual([await p.isVisible("#q-pickup-address"), await p.textContent("#q-pickup-address p"), await p.isVisible("#q-wa"), await p.isVisible("#q-street-address")], [true, REASONS["pickup-address"].text, true, false]);
    for (const [back, reason] of [[false, "street-address"], [true, "return-address"]]) {
      await p.goto(`${G.base}/book`, { waitUntil: "load" });
      await p.check("#bk-one");
      await p.fill("#bk-from", "350 5th Ave, New York, NY 10118");
      await p.fill("#bk-to", "Brooklyn");
      await p.fill("#bk-date", DATE);
      await setTime(p, "14:00");
      if (back) {
        await p.check("#bk-return");
        await p.fill("#bk-rdate", RDATE);
        await setTime(p, "18:00", "#bk-rtime");
      }
      await details(p);
      await Promise.all([p.waitForURL(new RegExp(`/book#q-${reason}$`)), payTip(p)]);
      assert.deepEqual([await p.isVisible(`#q-${reason}`), await p.textContent(`#q-${reason} p`), await p.isVisible("#q-wa")], [true, REASONS[reason].text, true], reason);
    }
    await p.goto(`${G.base}/book`, { waitUntil: "load" });
    await p.check("#bk-one");
    await p.fill("#bk-from", "Terminal 4, JFK Airport, Queens, NY");
    await p.fill("#bk-to", "350 5th Ave, New York, NY 10118");
    await p.fill("#bk-date", DATE);
    await setTime(p, "16:00");
    await p.fill("#bk-flight", "B6 123");
    await p.check("#bk-meet");
    await details(p);
    await Promise.all([p.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/, { waitUntil: "commit" }), payTip(p)]);
    const session = await (await fetch(`${G.base}/api/book?session_id=${new URL(p.url()).searchParams.get("session_id")}`)).json();
    assert.deepEqual([session.lines.map((l) => [l.label, l.cents]), session.total_cents], [[["Fare", RLEG().fare], [L_FEES, RLEG().fee], [L_TOLLS, RLEG().tolls], ["Meet and greet", MEET_AND_GREET]], RLEG().total + MEET_AND_GREET]);
    await p.close();
  });
  await ctx.close();
}

for (const [width, height] of [[390, 844], [1440, 900]]) {
  const ctx = await context(G, { viewport: { width, height } });
  const typedEnd = async (p, end, text, area) => {
    await type(p, end, text);
    await p.waitForFunction(([e, a]) => document.querySelector(`#bk-${e}-list [data-kind="typed"] .bk-opt__area`)?.textContent === a, [end, area]);
    await p.keyboard.press("Escape");
  };
  await check(`B198 at ${width} the pickup street address request and the return pickup request show alone in the quote with their text and heading, no price and the request bar line, on an airport trip at the flat rate, with CLS 0`, async () => {
    for (const [reason, fill] of [
      ["pickup-address", async (p) => { await typedEnd(p, "from", "Brooklyn", "Brooklyn"); await place(p, "to", "jfk", "John F. Kennedy (JFK)"); }],
      ["return-address", async (p) => { await place(p, "from", "jfk", "John F. Kennedy (JFK)"); await typedEnd(p, "to", "Brooklyn", "Brooklyn"); await addReturn(p); await pickDate(p, "#bk-rdate-btn", RDATE); await setTime(p, "18:00", "#bk-rtime"); }],
    ]) {
      const p = await open(ctx, G, "/book");
      await fill(p);
      await pickDate(p, "#bk-date-btn", DATE);
      await setTime(p, "14:00");
      await p.click("#bk-view");
      await p.waitForSelector(`#q-${reason}`, { state: "visible" });
      await settle(p, 600);
      const b = await reqBar(p);
      const shown = await p.evaluate(() => [...document.querySelectorAll("#quote .bk-q")].filter((e) => e.getClientRects().length).map((e) => [e.id, e.querySelector("h3").textContent, e.querySelector("p").textContent]));
      assert.deepEqual([shown, await p.isHidden("#price"), b.isq, b.line, b.fix], [[[`q-${reason}`, HEADINGS.price, REASONS[reason].text]], true, true, ASK_LINES[reason], ""], reason);
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, reason);
      const [value, shifts] = await cls(p);
      assert.equal(value, 0, `${reason} ${shifts.join(" | ")}`);
      assert.deepEqual([p.errors, p.failed], [[], []], reason);
      await p.close();
    }
  });
  await ctx.close();
  const off = await context(G, { viewport: { width, height }, javaScriptEnabled: false });
  await check(`B198 at ${width} without javascript the pickup street address request and the return pickup request land on their own static blocks with the static text and WhatsApp to reserve, alone in the quote, with nothing moving after load and no sideways scroll`, async () => {
    for (const [reason, fields] of [["pickup-address", { from: "Brooklyn", to: "John F. Kennedy (JFK)" }], ["return-address", { from: "John F. Kennedy (JFK)", to: "Brooklyn", back: true }]]) {
      const p = await open(off, G, "/book");
      await p.check("#bk-one");
      await p.fill("#bk-from", fields.from);
      await p.fill("#bk-to", fields.to);
      await p.fill("#bk-date", DATE);
      await setTime(p, "14:00");
      if (fields.back) {
        await p.check("#bk-return");
        await p.fill("#bk-rdate", RDATE);
        await setTime(p, "18:00", "#bk-rtime");
      }
      await details(p);
      await Promise.all([p.waitForURL(new RegExp(`/book#q-${reason}$`)), payTip(p)]);
      await p.waitForSelector(`#q-${reason}`, { state: "visible" });
      const box = () => p.evaluate((r) => [document.getElementById(`q-${r}`), document.getElementById("q-wa"), document.getElementById("q-mail")].map((e) => { const x = e.getBoundingClientRect(); return [Math.round(x.top + scrollY), Math.round(x.left), Math.round(x.height)]; }), reason);
      const first = await box();
      await p.waitForTimeout(800);
      assert.deepEqual(await box(), first, `${reason} nothing moves after load`);
      const shown = await p.evaluate(() => [...document.querySelectorAll("#quote .bk-q")].filter((e) => e.getClientRects().length).map((e) => [e.id, e.querySelector("h3").textContent, e.querySelector("p").textContent]));
      assert.deepEqual([shown, await p.isVisible("#q-wa"), await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)], [[[`q-${reason}`, HEADINGS.price, REASONS[reason].text]], true, 0], reason);
      await p.close();
    }
  });
  await off.close();
}

{
  const ctx = await context(G, { viewport: { width: 1440, height: 900 } });
  await check("B199 typed but not picked: Book your ride uses the first suggestion when it clearly matches what was typed, the picked label shows in the trip summary and can be edited, the trip is priced and pays through Stripe with that place as before, a weak match keeps the typed text and its ZIP code request, a typed street address stays as typed, and a typed city pickup asks for its street address", async () => {
    const p = await open(ctx, G, "/book");
    await place(p, "from", "jfk", "John F. Kennedy (JFK)");
    await type(p, "to", "277 Bedford");
    await p.waitForSelector("#bk-to-list [data-kind=google]");
    await p.keyboard.press("Escape");
    await pickDate(p, "#bk-date-btn", DATE);
    await setTime(p, "14:00");
    const bodies = [];
    p.on("request", (r) => r.method() === "POST" && r.url().endsWith("/api/book") && bodies.push(JSON.parse(r.postData() || "{}")));
    await view(p);
    await priced(p);
    assert.deepEqual([await p.inputValue("#bk-to"), (await p.inputValue("#bk-to-ticket")).slice(0, 3)], ["277 Bedford Avenue, Brooklyn, NY", "v1."]);
    const williamsburg = ["suv", "premium", "first", "sedan"].map((cls) => cash(Math.min(allInTotal(cls, 168, ["NY"]), TRUE_NORTH_CAPS["jfk-brooklyn-11211"].totals[cls] - TRUE_NORTH_LESS_CENTS)));
    assert.deepEqual(await cards(p), [...williamsburg.slice(0, 2), "$350.00", ...williamsburg.slice(2), ...JFK_ROUTED.slice(5)], "JFK to Brooklyn is priced on its route in every all-in class, held at True North's JFK to Williamsburg price since the pick carries its ZIP code 11211, and the VIP First Class SUV has its one JFK price for all of New York City");
    const chip = await p.textContent("#bk-sum .bk-chip");
    assert.ok(chip.includes("277 Bedford Avenue, Brooklyn") && !chip.includes("277 Bedford "  + "Ave,"), chip);
    const options = bodies.find((x) => x.action === "options");
    assert.deepEqual([options.to_text, options.to_ticket.slice(0, 3)], ["277 Bedford Avenue, Brooklyn, NY", "v1."]);
    await p.click("#bk-sum .bk-chip");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "search");
    assert.equal(await p.inputValue("#bk-to"), "277 Bedford Avenue, Brooklyn, NY", "the picked label is in the field to edit");
    await view(p);
    await priced(p);
    await next(p);
    await details(p);
    await Promise.all([p.waitForURL(/\/booking-confirmed/), payTip(p)]);
    const pay = bodies.find((x) => x.action === "pay");
    assert.deepEqual([pay.to_text, pay.to_ticket.slice(0, 3), pay.from_id], ["277 Bedford Avenue, Brooklyn, NY", "v1.", "jfk"]);
    await p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
    assert.equal(await p.textContent("#cf-total"), williamsburg[0], "the JFK pickup pays its route price, held at the Williamsburg cap, with the Curbside pickup and no gratuity it opened on");
    assert.deepEqual([p.errors, p.failed], [[], []]);
    await p.close();
    const q = await open(ctx, G, "/book");
    await place(q, "from", "jfk", "John F. Kennedy (JFK)");
    await type(q, "to", "edition hotel");
    await q.waitForSelector("#bk-to-list [data-kind=google]");
    await q.keyboard.press("Escape");
    await pickDate(q, "#bk-date-btn", DATE);
    await setTime(q, "14:00");
    await q.click("#bk-view");
    await q.waitForSelector("#q-unplaced", { state: "visible" });
    assert.deepEqual([await q.inputValue("#bk-to"), await q.inputValue("#bk-to-ticket")], ["edition hotel", ""], "a weak match is never used");
    await q.click("#bk-edit");
    await q.waitForFunction(() => document.getElementById("book-form").dataset.step === "search");
    await place(q, "to", "350 5th Ave, New York, NY 10118");
    await view(q);
    await priced(q);
    assert.deepEqual([await q.inputValue("#bk-to"), await q.inputValue("#bk-to-ticket")], ["350 5th Ave, New York, NY 10118", ""], "a typed street address stays as typed");
    await q.click("#bk-edit");
    await q.waitForFunction(() => document.getElementById("book-form").dataset.step === "search");
    await type(q, "from", "hoboken");
    await q.waitForSelector("#bk-from-list [data-kind=google]");
    await q.keyboard.press("Escape");
    await q.click("#bk-view");
    await q.waitForSelector("#q-pickup-address", { state: "visible" });
    assert.deepEqual([await q.inputValue("#bk-from"), (await q.inputValue("#bk-from-ticket")).slice(0, 3), await q.textContent("#q-pickup-address p")], ["Hoboken, NJ", "v1.", REASONS["pickup-address"].text]);
    assert.ok((await q.textContent("#bk-sum .bk-chip")).includes("Hoboken"));
    const [value, shifts] = await cls(q);
    assert.equal(value, 0, shifts.join(" | "));
    assert.deepEqual([q.errors, q.failed], [[], []]);
    await q.close();
  });
  await check("B200 a picked city as the pickup asks for the pickup street address on a trip priced by distance and on an airport trip priced by distance, and as the drop-off of a one way trip it is priced", async () => {
    const p = await open(ctx, G, "/book");
    const city = async (end) => {
      await type(p, end, "hoboken");
      await p.waitForSelector(`#bk-${end}-list [data-kind=google]`);
      await p.locator(`#bk-${end}-list [data-kind=google]`).first().click();
      await p.waitForFunction((e) => /^v1\./.test(document.getElementById(`bk-${e}-ticket`).value), end);
    };
    for (const to of [["350 5th Ave, New York, NY 10118"], ["jfk", "John F. Kennedy (JFK)"]]) {
      await city("from");
      await place(p, "to", ...to);
      await pickDate(p, "#bk-date-btn", DATE);
      await setTime(p, "14:00");
      await p.click("#bk-view");
      await p.waitForSelector("#q-pickup-address", { state: "visible" });
      assert.deepEqual([await p.isHidden("#price"), await p.textContent("#q-pickup-address p")], [true, REASONS["pickup-address"].text], to[0]);
      await p.click("#bk-edit");
      await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "search");
    }
    await place(p, "from", "350 5th Ave, New York, NY 10118");
    await city("to");
    await view(p);
    await priced(p);
    assert.equal(await p.isVisible("#q-street-address"), false);
    assert.deepEqual([p.errors, p.failed], [[], []]);
    await p.close();
  });
  const LOOKUP = "We couldn't look up this place. Type the address.";
  const tickets = (p, end) => p.waitForFunction((e) => /^v1\./.test(document.getElementById(`bk-${e}-ticket`).value), end);
  const bodiesOf = (p, path) => {
    const list = [];
    p.on("request", (r) => r.method() === "POST" && r.url().endsWith(`/api/${path}`) && list.push(JSON.parse(r.postData() || "{}")));
    return list;
  };
  await check("B201 a pick that could not be looked up never prices the place as typed text: after a busy answer, an error answer or a failed request the field goes back to what was typed with a message, and Book your ride gets the ZIP code request with that text, for a pick from the list and for the pick Book your ride makes", async () => {
    for (const how of ["busy", "error", "abort"]) {
      for (const auto of [false, true]) {
        const label = `${how} ${auto ? "automatic" : "manual"}`;
        const p = await open(ctx, G, "/book");
        await p.route("**/api/places", (r) => {
          const b = JSON.parse(r.request().postData() || "{}");
          if (b.action !== "pick" || b.id !== "mock-hoboken") return r.continue();
          return how === "abort" ? r.abort() : r.fulfill({ status: how === "busy" ? 429 : 200, contentType: "application/json", body: JSON.stringify({ kind: how }) });
        });
        const books = bodiesOf(p, "book");
        await place(p, "to", "edition", "The New York EDITION");
        await tickets(p, "to");
        await type(p, "from", "hoboken");
        await p.waitForSelector("#bk-from-list [data-kind=google]");
        if (auto) await p.keyboard.press("Escape");
        else {
          await p.locator("#bk-from-list [data-kind=google]").first().click();
          await p.waitForFunction(() => document.getElementById("bk-from").value === "hoboken");
          assert.deepEqual([await p.textContent("#bk-status"), await p.inputValue("#bk-from-ticket"), await p.textContent("#bk-from-area")], [LOOKUP, "", "ZIP code needed"], label);
        }
        await pickDate(p, "#bk-date-btn", DATE);
        await setTime(p, "14:00");
        await p.click("#bk-view");
        await p.waitForSelector("#q-unplaced", { state: "visible" });
        assert.deepEqual([await p.inputValue("#bk-from"), await p.inputValue("#bk-from-ticket"), await p.isHidden("#price"), (await p.textContent("#bk-sum .bk-chip")).includes("hoboken")], ["hoboken", "", true, true], label);
        assert.deepEqual(books.filter((x) => x.action === "options").map((x) => [x.from_text, x.from_ticket]), [["hoboken", ""]], label);
        assert.deepEqual([p.errors, p.failed.filter((f) => !/\/api\/places/.test(f))], [[], []], label);
        await p.close();
      }
    }
  });
  await check("B220 a Google suggestion whose text says 350 5th Ave, New York, NY but whose pin sits in Westchester is never picked: the field goes back to what was typed with the lookup message and no ticket, Book your ride asks for the ZIP code, and no route or price ever uses that place", async () => {
    const p = await open(ctx, G, "/book");
    const books = bodiesOf(p, "book");
    const routes = bodiesOf(p, "route");
    const picks = bodiesOf(p, "places");
    await place(p, "from", "350 5th Ave, New York, NY 10118");
    await type(p, "to", "far pin");
    await p.waitForSelector("#bk-to-list [data-kind=google]");
    assert.equal(await p.textContent("#bk-to-list [data-kind=google]"), "350 5th Ave New York, NY");
    await p.locator("#bk-to-list [data-kind=google]").first().click();
    await p.waitForFunction(() => document.getElementById("bk-to").value === "far pin" && document.getElementById("bk-status").textContent !== "");
    assert.deepEqual([await p.textContent("#bk-status"), await p.inputValue("#bk-to-ticket"), await p.textContent("#bk-to-area")], [LOOKUP, "", "ZIP code needed"]);
    await pickDate(p, "#bk-date-btn", DATE);
    await setTime(p, "14:00");
    await p.click("#bk-view");
    await p.waitForSelector("#q-unplaced", { state: "visible" });
    assert.deepEqual([await p.inputValue("#bk-to"), await p.inputValue("#bk-to-ticket"), await p.isHidden("#price")], ["far pin", "", true]);
    assert.deepEqual(picks.filter((x) => x.action === "pick").map((x) => x.id), ["mock-far-pin"]);
    assert.deepEqual(books.filter((x) => x.action === "options").map((x) => [x.to_text, x.to_ticket]), [["far pin", ""]]);
    assert.ok(routes.every((x) => !x.to || !x.to.ticket), JSON.stringify(routes));
    assert.deepEqual([p.errors, p.failed], [[], []]);
    await p.close();
  });
  await check("B202 a slow pick holds the price request until its answer: one options request, with the ticket, and the pickup street address request", async () => {
    const p = await open(ctx, G, "/book");
    await p.route("**/api/places", async (r) => {
      const b = JSON.parse(r.request().postData() || "{}");
      if (b.action === "pick" && b.id === "mock-hoboken") await new Promise((z) => setTimeout(z, 4000));
      await r.continue();
    });
    const books = bodiesOf(p, "book");
    await place(p, "to", "edition", "The New York EDITION");
    await tickets(p, "to");
    await pickDate(p, "#bk-date-btn", DATE);
    await setTime(p, "14:00");
    await type(p, "from", "hoboken");
    await p.waitForSelector("#bk-from-list [data-kind=google]");
    await p.locator("#bk-from-list [data-kind=google]").first().click();
    await p.click("#bk-view");
    await p.waitForSelector("#q-pickup-address", { state: "visible", timeout: 12000 });
    assert.deepEqual(books.filter((x) => x.action === "options").map((x) => [x.from_text, x.from_ticket.slice(0, 3)]), [["Hoboken, NJ", "v1."]], "one options request, after the pick answered");
    assert.deepEqual([await p.isHidden("#price"), await p.textContent("#q-pickup-address p")], [true, REASONS["pickup-address"].text]);
    assert.deepEqual([p.errors, p.failed], [[], []]);
    await p.close();
  });
  await check("B203 Book your ride never picks a suggestion for typed text that also names an airport row in the list: the text stays as typed with its ZIP code request and no pick", async () => {
    const p = await open(ctx, G, "/book");
    const places = bodiesOf(p, "places");
    await place(p, "from", "jfk", "John F. Kennedy (JFK)");
    await type(p, "to", "westchester");
    await p.waitForSelector("#bk-to-list [data-kind=google]");
    assert.ok((await rows(p, "to")).some((r) => r[0] === "local" && /Westchester County \(HPN\)/.test(r[1])), JSON.stringify(await rows(p, "to")));
    await p.keyboard.press("Escape");
    await pickDate(p, "#bk-date-btn", DATE);
    await setTime(p, "14:00");
    await p.click("#bk-view");
    await p.waitForSelector("#q-unplaced", { state: "visible" });
    assert.deepEqual([await p.inputValue("#bk-to"), await p.inputValue("#bk-to-ticket"), places.filter((x) => x.action === "pick").length], ["westchester", "", 0], "text that also names an airport row is never picked by Book your ride");
    assert.deepEqual([p.errors, p.failed], [[], []]);
    await p.close();
  });
  await check("B204 Book your ride never replaces a choice of Use what I typed with a suggestion: the typed city stays with its ZIP code request and no pick", async () => {
    const p = await open(ctx, G, "/book");
    const places = bodiesOf(p, "places");
    await pickDate(p, "#bk-date-btn", DATE);
    await setTime(p, "14:00");
    await place(p, "to", "edition", "The New York EDITION");
    await tickets(p, "to");
    await type(p, "from", "hoboken");
    await p.waitForSelector("#bk-from-list [data-kind=google]");
    await p.locator("#bk-from-list [data-kind=typed]").click();
    await p.click("#bk-view");
    await p.waitForSelector("#q-unplaced", { state: "visible" });
    assert.deepEqual([await p.inputValue("#bk-from"), await p.inputValue("#bk-from-ticket"), places.filter((x) => x.action === "pick" && x.id === "mock-hoboken").length], ["hoboken", "", 0], "Use what I typed stays");
    assert.deepEqual([p.errors, p.failed], [[], []]);
    await p.close();
  });
  await check("B205 the pick Book your ride makes closes the Places session of the suggestions it came from", async () => {
    const p = await open(ctx, G, "/book");
    const places = bodiesOf(p, "places");
    await pickDate(p, "#bk-date-btn", DATE);
    await setTime(p, "14:00");
    await place(p, "to", "edition", "The New York EDITION");
    await tickets(p, "to");
    await type(p, "from", "hoboken");
    await p.waitForSelector("#bk-from-list [data-kind=google]");
    await p.keyboard.press("Escape");
    await p.click("#bk-view");
    await p.waitForSelector("#q-pickup-address", { state: "visible" });
    const suggest = places.filter((x) => x.action === "suggest" && x.input === "hoboken").pop();
    const pick = places.filter((x) => x.action === "pick" && x.id === "mock-hoboken");
    assert.deepEqual([await p.inputValue("#bk-from"), pick.length, pick[0] && pick[0].session], ["Hoboken, NJ", 1, suggest.session], "the pick uses the session of its suggestions");
    const [value, shifts] = await cls(p);
    assert.equal(value, 0, shifts.join(" | "));
    assert.deepEqual([p.errors, p.failed], [[], []]);
    await p.close();
  });
  await ctx.close();
}

{
  const ANN = "26 Ann St, New York, NY 10038";
  const CHURCH = "55 Church St, New York, NY 10007";
  const OWNER_STOPS = { trip_type: "one", from_text: "LaGuardia (LGA)", from_id: "lga", stop1_text: ANN, to_text: CHURCH, date: DATE, time: "09:00", passengers: "1", class: "suv" };
  const out = (cls) => { const fare = AIRPORT_FARES[rateKey(cls)].lga; return fare + percentCents(fare, FEE_PERCENT); };
  const near = (cls) => AIRPORT_TOTALS[rateKey(cls)].lga + STOP_FEE_CENTS;
  const LGA_TOLLS = AIRPORT_TOTALS.suv.lga - out("suv");
  const AIRPORT_NOTE = NOTES.included + POLICY.later.airport;
  const { priceDistance: byRoute } = await api("_trip.mjs");
  const whole = (cls) => (AIN(cls) ? allIn(cls, 168).total : byRoute(rateKey(cls), { tenths: 168, minutes: 43 }, "lga").total);
  const priceOf = (cls, stops = 1) => (AIN(cls) ? whole(cls) + stops * STOP_FEE_CENTS : AIRPORT_TOTALS[rateKey(cls)].lga - LGA_TOLLS + stops * STOP_FEE_CENTS > whole(cls) ? AIRPORT_TOTALS[rateKey(cls)].lga + stops * STOP_FEE_CENTS : whole(cls));
  const back = (cls) => (AIN(cls) && cls !== "vip" ? allIn(cls, 168).total : AIRPORT_TOTALS[rateKey(cls)].lga);
  for (const width of [390, 1440]) {
    const ctx = await context(G, { viewport: { width, height: width < 1024 ? 844 : 900 } });
    await check(`B206 at ${width} the owner's trip with a stop, LaGuardia to 26 Ann St then 55 Church St a few blocks apart, compares the LaGuardia flat total without its tolls line plus the stop fee with the whole route by distance and time: the all-in classes pay the whole route of 16.8 miles plus the stop fee, $182.00 to $311.60 on the cards, Electric Class its whole route by distance and time, the Luxury Sprinter the flat total plus the fee at $470.00 with the tolls line, the Extra stop line and the notes of an airport transfer, the placeholders already hold them, the stop has no dispatch hint, the note gives the miles and minutes of the whole route, nothing moves, and the mock payment lands on the receipt with the same lines`, async () => {
      const p = await open(ctx, G, "/book");
      await place(p, "from", "lga", "LaGuardia (LGA)");
      await place(p, "to", CHURCH);
      await p.click("#bk-addstop");
      await place(p, "stop1", ANN);
      await pickDate(p, "#bk-date-btn", DATE);
      await setTime(p, "09:00");
      assert.equal(await p.isVisible("#bk-stop1-h"), false, "no dispatch hint under the stop");
      let release;
      const held = new Promise((r) => (release = r));
      await p.route("**/api/book", async (route) => (await held, route.continue().catch(() => {})));
      await p.click("#bk-view");
      await p.waitForFunction(() => document.getElementById("price-lines").rows.length > 0);
      const waiting = { ...(await panel(p)), sprinter: await p.textContent("#bk-p-sprinter-executive"), suv: await p.textContent("#bk-p-suv") };
      release();
      await priced(p);
      await p.unroute("**/api/book");
      assert.deepEqual((await panel(p)).lines.map(([label]) => label), ["Fare", L_FEES, "Extra stop"], "the LaGuardia pickup opens on Curbside pickup and no gratuity, over the whole route of 16.8 miles in the Business SUV plus the stop fee");
      await plain(p);
      assert.deepEqual([waiting.lines.map(([label]) => label).filter((l) => !/^(Meet|Tip\b)/.test(l)), waiting.notes, waiting.sprinter.startsWith("..."), waiting.sprinter === waiting.suv], [["Fare", L_FEES, "Extra stop"], ALL_IN_AIRPORT, true, true], "the placeholders are those of the all-in Business SUV plus the stop line");
      assert.deepEqual(await cards(p), order((cls) => cash(priceOf(cls)), (key) => cash(priceOf(key))));
      assert.deepEqual(await cards(p), ["$209.40", "$243.10", "$371.78", "$311.60", "$182.00", "$237.76", "$570.00", "$570.00", "$645.00", "$470.00", "$695.00", "$727.14"], "the all-in classes pay their whole route of 16.8 miles plus the stop fee, Electric Class its whole route, which costs more than the flat total without its tolls line plus the fee, and every Sprinter its flat total plus the fee");
      const box = await panel(p);
      assert.deepEqual([box.lines, box.total, box.notes], [[...[["Fare", "$169.11"], [L_FEES, "$20.29"]], ["Extra stop", "$20.00"]], "$209.40", ALL_IN_AIRPORT]);
      assert.equal(await p.isVisible("#q-stop-leg"), false);
      assert.equal(await p.textContent("#bk-route-n"), DRIVE_N);
      assert.deepEqual((await p.$$eval("#bk-route li", (l) => l.map((x) => x.textContent))).map((t) => t.includes("26 Ann St")), [false, true, false]);
      const [value, shifts] = await cls(p);
      assert.equal(value, 0, shifts.join(" | "));
      await p.click('label[for="bk-c-sprinter-executive"]');
      await priced(p);
      assert.deepEqual(await panel(p), { lines: [["Fare", "$390.39"], [L_FEES, "$46.85"], [L_TOLLS, "$12.76"], ["Extra stop", "$20.00"]], total: "$470.00", notes: AIRPORT_NOTE });
      await p.click('label[for="bk-c-suv"]');
      await priced(p);
      assert.deepEqual((await panel(p)).lines, box.lines);
      await next(p);
      await details(p);
      await Promise.all([p.waitForURL(/\/booking-confirmed/), payTip(p)]);
      await p.waitForSelector("#cf-receipt", { state: "visible" });
      const r = await p.evaluate(() => ({ summary: document.getElementById("cf-summary").textContent, lines: [...document.querySelectorAll("#cf-lines tr")].map((tr) => [tr.cells[0].textContent, tr.cells[1].textContent]), total: document.getElementById("cf-total").textContent, notes: document.getElementById("cf-notes").textContent }));
      assert.deepEqual([r.lines, r.total, r.notes], [box.lines, box.total, ALL_IN_AIRPORT]);
      assert.ok(r.summary.includes("Business SUV, 16.8 miles and 43 min"), r.summary);
      assert.deepEqual([p.errors, p.failed], [[], []]);
      await p.close();
    });
    await check(`B206 at ${width} the owner's trip with a stop and a return to LaGuardia: the ride out costs what the one way trip with the stop costs, the return its route in the all-in classes and its flat airport total in the others, and the Luxury Sprinter both flat totals plus one stop fee, the placeholder lines and notes already hold the tolls line, the Extra stop line and the notes of an airport transfer, nothing moves, and the note gives both rides`, async () => {
      const p = await open(ctx, G, "/book");
      await place(p, "from", "lga", "LaGuardia (LGA)");
      await place(p, "to", CHURCH);
      await p.click("#bk-addstop");
      await place(p, "stop1", ANN);
      await pickDate(p, "#bk-date-btn", DATE);
      await setTime(p, "09:00");
      await addReturn(p);
      await pickDate(p, "#bk-rdate-btn", RDATE);
      await setTime(p, "18:00", "#bk-rtime");
      let release;
      const held = new Promise((r) => (release = r));
      await p.route("**/api/book", async (route) => (await held, route.continue().catch(() => {})));
      await p.click("#bk-view");
      await p.waitForFunction(() => document.getElementById("price-lines").rows.length > 0);
      const waiting = await panel(p);
      release();
      await priced(p);
      await p.unroute("**/api/book");
      assert.deepEqual(waiting.lines.map(([label]) => label), ["Fare", L_FEES, "Extra stop"], "the placeholder lines hold no tolls line for the all-in Business SUV, the stop line, and no meet and greet or gratuity until chosen");
      await plain(p);
      assert.equal(waiting.notes, ALL_IN_AIRPORT, "the placeholder notes are those of an all-in trip with an airport");
      assert.deepEqual(await cards(p), order((cls) => cash(priceOf(cls) + back(cls)), (key) => cash(priceOf(key) + AIRPORT_TOTALS[key].lga)));
      assert.deepEqual((await cards(p)).filter((_, i) => i < 6 || i === CARD_KEYS.indexOf("sprinter-executive")), ["$398.80", "$466.20", "$721.78", "$603.20", "$344.00", "$452.76", "$920.00"]);
      const box = await panel(p);
      assert.deepEqual([box.lines.map(([label]) => label), box.total, box.notes], [["Fare", L_FEES, "Extra stop"], cash(priceOf("suv") + back("suv")), ALL_IN_AIRPORT]);
      await p.waitForFunction(() => document.getElementById("bk-route-n").textContent.includes("Return"), null, { timeout: 5000 }).catch(() => 0);
      assert.equal(await p.textContent("#bk-route-n"), "16.8 miles, about 43 min by car. Return: 16.8 miles, about 43 min by car. Google Maps");
      const [value, shifts] = await cls(p);
      assert.equal(value, 0, shifts.join(" | "));
      await p.click('label[for="bk-c-premium"]');
      await p.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(priceOf("premium") + back("premium")));
      assert.deepEqual((await panel(p)).lines.map(([label]) => label), ["Fare", L_FEES, "Extra stop"]);
      await p.click('label[for="bk-c-sprinter-executive"]');
      await p.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(near("sprinter") + AIRPORT_TOTALS["sprinter-executive"].lga));
      assert.deepEqual((await panel(p)).lines.map(([label]) => label), ["Fare", L_FEES, L_TOLLS, "Extra stop"], "the Luxury Sprinter pays both flat totals plus the stop fee");
      assert.deepEqual([p.errors, p.failed], [[], []]);
      await p.close();
    });
    await ctx.close();
  }
  const ctx = await context(G, { viewport: { width: 390, height: 844 } });
  await check("B207 the hint under a stop names dispatch only where the stop sends the trip there: none for a stop priced over the whole route, for a trip whose parts are all airport transfers or for a stop between two airports on the ride out, at another airport or on a return between two airports, which are all priced now, and the hint for a stop outside the United States", async () => {
    const p = await open(ctx, G, "/book");
    const hint = async () => [await p.isVisible("#bk-stop1-h"), (await p.textContent("#bk-stop1-h")).trim()];
    await place(p, "from", "edition", "The New York EDITION");
    await p.waitForFunction(() => /^v1\./.test(document.getElementById("bk-from-ticket").value));
    await place(p, "to", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await p.click("#bk-addstop");
    await place(p, "stop1", "bedford", "277 Bedford Avenue");
    await p.waitForFunction(() => /^v1\./.test(document.getElementById("bk-stop1-ticket").value));
    assert.equal((await hint())[0], false, "a stop priced over the whole route has no hint");
    await place(p, "stop1", "white plains", "Westchester County (HPN)");
    assert.equal((await hint())[0], false, "a stop at another airport is priced over the route");
    await place(p, "stop1", "Vancouver, BC V6B 1A1");
    await p.waitForFunction(() => !document.getElementById("bk-stop1-h").hidden, null, { timeout: 8000 }).catch(() => {});
    assert.deepEqual(await hint(), [true, "With this stop, we'll send you a price."], "a stop in British Columbia goes to dispatch");
    await place(p, "stop1", "laguardia", "LaGuardia (LGA)");
    assert.deepEqual(await hint(), [false, "With this stop, we'll send you a price."], "the stop by LaGuardia to JFK on the ride out takes the stop rule");
    await place(p, "to", "edition", "The New York EDITION");
    await p.waitForFunction(() => /^v1\./.test(document.getElementById("bk-to-ticket").value));
    assert.equal((await hint())[0], false, "a trip whose parts are all airport transfers takes the stop rule and has no hint");
    await place(p, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await place(p, "to", "newark", "Newark Liberty (EWR)");
    await place(p, "stop1", "edition", "The New York EDITION");
    await p.waitForFunction(() => /^v1\./.test(document.getElementById("bk-stop1-ticket").value));
    assert.equal((await hint())[0], false);
    await addReturn(p);
    assert.equal((await hint())[0], false, "a return between two airports is priced by distance");
    assert.deepEqual([p.errors, p.failed], [[], []]);
    await p.close();
  });
  await check("B209 a stop that names only a town asks for the street address of each stop, in the request block and on the bar, with no dispatch hint under the stop, and a street address for the stop brings the price", async () => {
    const p = await open(ctx, G, "/book");
    await place(p, "from", "lga", "LaGuardia (LGA)");
    await place(p, "to", CHURCH);
    await p.click("#bk-addstop");
    await type(p, "stop1", "hoboken");
    await p.click('#bk-stop1-list [data-kind="google"]:has-text("Hoboken")');
    await p.waitForFunction(() => /^v1\./.test(document.getElementById("bk-stop1-ticket").value));
    await pickDate(p, "#bk-date-btn", DATE);
    await setTime(p, "09:00");
    assert.equal(await p.isVisible("#bk-stop1-h"), false);
    await p.click("#bk-view");
    await p.waitForSelector("#q-stop-address", { state: "visible" });
    const b = await reqBar(p);
    assert.deepEqual([await p.textContent("#q-stop-address p"), await p.evaluate(() => [...document.querySelectorAll("#quote .bk-q")].filter((e) => e.getClientRects().length).map((e) => e.id)), await p.isHidden("#price"), b.isq, b.line, b.fix], [REASONS["stop-address"].google, ["q-stop-address"], true, true, "Add the stop street address to see the price", ""]);
    await p.click("#bk-edit");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "search");
    await place(p, "stop1", ANN);
    await view(p);
    await priced(p);
    assert.deepEqual([await p.isVisible("#q-stop-address"), (await cards(p))[0]], [false, cash(priceOf("suv"))]);
    assert.deepEqual([p.errors, p.failed], [[], []]);
    await p.close();
  });
  await check("B210 two stops a few blocks apart, LaGuardia to 26 Ann St and 40 Wall St then 55 Church St: the cards add two stop fees to the whole route in the all-in classes and to the LaGuardia flat totals in the others, the price box has the Extra stops (2 x $20.00) line from the answer, a class change keeps that line in the placeholder so nothing moves, and the receipt has the same lines", async () => {
    const p = await open(ctx, G, "/book");
    await place(p, "from", "lga", "LaGuardia (LGA)");
    await place(p, "to", CHURCH);
    await p.click("#bk-addstop");
    await place(p, "stop1", ANN);
    await p.click("#bk-addstop");
    await place(p, "stop2", "40 Wall St, New York, NY 10005");
    await pickDate(p, "#bk-date-btn", DATE);
    await setTime(p, "09:00");
    await view(p);
    await priced(p);
    await plain(p);
    const two = (cls) => (AIN(cls) ? allIn(cls, 168).total : AIRPORT_TOTALS[rateKey(cls)].lga) + 2 * STOP_FEE_CENTS;
    assert.deepEqual(await cards(p), order((cls) => cash(priceOf(cls, 2)), (key) => cash(priceOf(key, 2))));
    assert.deepEqual((await cards(p)).filter((_, i) => i < 6 || i === CARD_KEYS.indexOf("sprinter-executive")), ["$229.40", "$263.10", "$391.78", "$331.60", "$202.00", "$255.00", "$490.00"]);
    await p.click('label[for="bk-c-sedan"]');
    await p.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(two("sedan")));
    const box = await panel(p);
    assert.deepEqual([box.lines.map(([label]) => label), box.lines.at(-1)[1], box.total, box.notes], [["Fare", L_FEES, "Extra stops (2 x $20.00)"], cash(2 * STOP_FEE_CENTS), cash(two("sedan")), ALL_IN_AIRPORT]);
    let release;
    const held = new Promise((r) => (release = r));
    await p.route("**/api/book", async (route) => (await held, route.continue().catch(() => {})));
    await p.click('label[for="bk-c-sprinter-executive"]');
    await p.waitForFunction(() => document.getElementById("price-total").getAttribute("aria-busy") === "true");
    const waiting = await panel(p);
    release();
    await p.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t && !document.getElementById("price-total").getAttribute("aria-busy"), cash(two("sprinter")));
    await p.unroute("**/api/book");
    assert.deepEqual(waiting.lines.map(([label]) => label), ["Fare", L_FEES, L_TOLLS, "Extra stops (2 x $20.00)"], "the pending lines already hold the Tolls line the Executive Luxury Sprinter's flat total shows, and keep the stop line with its count and price per stop");
    const van = await panel(p);
    assert.deepEqual([van.lines.map(([label]) => label), van.lines.at(-1)[1], van.total], [["Fare", L_FEES, L_TOLLS, "Extra stops (2 x $20.00)"], "$40.00", "$490.00"]);
    const [value, shifts] = await cls(p);
    assert.equal(value, 0, shifts.join(" | "));
    await next(p);
    await details(p);
    await Promise.all([p.waitForURL(/\/booking-confirmed/), payTip(p)]);
    await p.waitForSelector("#cf-receipt", { state: "visible" });
    const r = await p.evaluate(() => ({ lines: [...document.querySelectorAll("#cf-lines tr")].map((tr) => [tr.cells[0].textContent, tr.cells[1].textContent]), total: document.getElementById("cf-total").textContent }));
    assert.deepEqual([r.lines, r.total], [van.lines, van.total]);
    assert.deepEqual([p.errors, p.failed], [[], []]);
    await p.close();
  });
  await ctx.close();
  const { priceDistance } = await api("_trip.mjs");
  for (const width of [390, 1440]) {
    const wctx = await context(G, { viewport: { width, height: width < 1024 ? 844 : 900 } });
    await check(`B208 at ${width} a round trip from 350 5th Ave by a JFK stop to 277 Bedford Ave takes the stop rule for the ride out, the whole route plus the stop fee in the all-in classes and the whole route at no less than the JFK fare in the others, and prices the return by distance: the placeholder lines and notes already have no tolls line and say tolls come after the ride, nothing moves, every class costs more than the same ride one way, and the note gives the whole route and the return`, async () => {
      const p = await open(wctx, G, "/book");
      await place(p, "from", "350 5th Ave, New York, NY 10118");
      await place(p, "to", "277 Bedford Ave, Brooklyn, NY 11211");
      await p.click("#bk-addstop");
      await place(p, "stop1", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
      await pickDate(p, "#bk-date-btn", DATE);
      await setTime(p, "09:00");
      await addReturn(p);
      await pickDate(p, "#bk-rdate-btn", RDATE);
      await setTime(p, "18:00", "#bk-rtime");
      let release;
      const held = new Promise((r) => (release = r));
      await p.route("**/api/book", async (route) => (await held, route.continue().catch(() => {})));
      await p.click("#bk-view");
      await p.waitForFunction(() => document.getElementById("price-lines").rows.length > 0);
      const waiting = await panel(p);
      release();
      await priced(p);
      await p.unroute("**/api/book");
      assert.deepEqual([waiting.lines.map(([label]) => label), waiting.notes], [["Fare", L_FEES], ALL_IN_AIRPORT], "the placeholders are those of a ride over its whole route by an airport stop, with no word on tolls until the answer, and no gratuity");
      await plain(p);
      const out = (cls) => (AIN(cls) ? { total: allIn(cls, 168).total + STOP_FEE_CENTS } : priceDistance(rateKey(cls), { tenths: 168, minutes: 43 }, "jfk"));
      const round = (cls) => out(cls).total + (AIN(cls) ? allIn(cls, 48).total : priceDistance(rateKey(cls), { tenths: 48, minutes: 31 }).total);
      assert.deepEqual(CLASS_KEYS.map(round), [36280, 42720, 66212, 54920, 31400, 39872, 82924]);
      assert.deepEqual(await cards(p), DIST_CARDS(round));
      for (const cls of CLASS_KEYS) assert.ok(round(cls) > out(cls).total && (AIN(cls) || out(cls).fare >= AIRPORT_FARES[rateKey(cls)].jfk), cls);
      const box = await panel(p);
      assert.deepEqual([box.lines.map(([label]) => label), box.lines[0][1], box.total, box.notes], [["Fare", L_FEES, "Extra stop"], cash(allIn("suv", 168).fare + allIn("suv", 48).fare), cash(36280), ALL_IN_AIRPORT]);
      await p.waitForFunction(() => document.getElementById("bk-route-n").textContent.includes("Return"), null, { timeout: 5000 }).catch(() => 0);
      assert.equal(await p.textContent("#bk-route-n"), "16.8 miles, about 43 min by car. Return: 4.8 miles, about 31 min by car. Google Maps");
      const [value, shifts] = await cls(p);
      assert.equal(value, 0, shifts.join(" | "));
      assert.deepEqual([p.errors, p.failed], [[], []]);
      await p.close();
    });
    await wctx.close();
  }
}

{
  const ctx = await context(P, { viewport: { width: 1440, height: 900 } });
  await check("B156 a pickup or return time that a new date turns off is cleared: on the night the clocks change the chosen time in that hour gives way to Select a time, and Book your ride sends nothing and shows Add a pickup time. under Pickup time, or the return message on the return time", async () => {
    const sunday = (y, m, n) => { const d = new Date(Date.UTC(y, m, 1)); d.setUTCDate(1 + ((7 - d.getUTCDay()) % 7) + 7 * (n - 1)); return d.toISOString().slice(0, 10); };
    const next = (m, n) => { const y = +nyDate(0).slice(0, 4); const a = sunday(y, m, n); return a > nyDate(1) ? a : sunday(y + 1, m, n); };
    const [day, hour] = [[next(10, 1), "01"], [next(2, 2), "02"]].sort((a, b) => (a[0] < b[0] ? -1 : 1))[0];
    const near = (d) => new Date(Date.parse(`${day}T12:00:00Z`) + d * 864e5).toISOString().slice(0, 10);
    const books = (p) => p.evaluate(() => performance.getEntriesByType("resource").filter((e) => e.name.endsWith("/api/book")).length);
    const p = await open(ctx, P, "/book");
    await trip(p, { date: near(-1), time: "22:00" });
    await addReturn(p);
    await pickDate(p, "#bk-rdate-btn", near(1));
    await setTime(p, `${hour}:30`, "#bk-rtime");
    await pickDate(p, "#bk-rdate-btn", day);
    assert.deepEqual([await p.inputValue("#bk-rdate"), await p.inputValue("#bk-rtime"), (await p.textContent("#bk-rtime-btn")).trim(), await p.inputValue("#bk-time")], [day, "", "Select a time", "22:00"]);
    const sent = await books(p);
    await p.click("#bk-view");
    await p.waitForSelector("#e-return-date", { state: "visible" });
    assert.deepEqual([await p.isVisible("#e-time"), await p.evaluate(() => document.activeElement.id), await books(p)], [false, "bk-rtime-btn", sent]);
    await removeReturn(p);
    await setTime(p, `${hour}:30`);
    await pickDate(p, "#bk-date-btn", day);
    assert.deepEqual([await p.inputValue("#bk-date"), await p.inputValue("#bk-time"), (await p.textContent("#bk-time-btn")).trim()], [day, "", "Select a time"]);
    await p.click("#bk-view");
    await p.waitForSelector("#e-time", { state: "visible" });
    assert.deepEqual([await p.isVisible("#e-date"), await p.evaluate(() => document.activeElement.id), await books(p)], [false, "bk-time-btn", sent]);
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await ctx.close();
}

for (const [width, height] of [[390, 844], [1440, 900]]) {
  const ctx = await context(P, { viewport: { width, height } });
  const asked = async (p) => {
    await p.waitForSelector("#q-airport-zip", { state: "visible" });
    const b = await reqBar(p);
    return [await p.textContent("#q-airport-zip p"), await p.evaluate(() => [...document.querySelectorAll("#quote .bk-q")].filter((e) => e.getClientRects().length).map((e) => e.id)), await p.isHidden("#price"), b.isq, b.line, b.fix, b.qline];
  };
  const ASKED = () => [REASONS["airport-zip"].text, ["q-airport-zip"], true, true, "We'll send you a price", "", "Price on request for this trip."];
  await check(`B157 at ${width} an address typed in an airport ZIP code gets the airport ZIP code request: an address in the JFK ZIP code to Manhattan and one in the Newark airport ZIP code to Brooklyn show only that block with its text, no price, the request bar line and no button, with CLS 0, and the airport typed by its name then gets its flat rate`, async () => {
    const p = await open(ctx, P, "/book");
    await place(p, "from", "TWA Hotel, One Idlewild Dr, Jamaica, NY 11430");
    await place(p, "to", "350 5th Ave, New York, NY 10118");
    await pickDate(p, "#bk-date-btn", DATE);
    await setTime(p, "14:00");
    await p.click("#bk-view");
    assert.deepEqual(await asked(p), ASKED());
    await settle(p, 600);
    let [value, shifts] = await cls(p);
    assert.equal(value, 0, shifts.join(" | "));
    await p.click("#bk-edit");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "search");
    await place(p, "from", "jfk", "John F. Kennedy (JFK)");
    await view(p);
    await priced(p);
    assert.deepEqual(await cards(p), JFK_CARDS);
    assert.equal(await p.isVisible("#q-airport-zip"), false);
    assert.deepEqual([p.errors, p.failed], [[], []]);
    await p.close();
    const q = await open(ctx, P, "/book");
    await place(q, "from", "3 Brewster Rd, Newark, NJ 07114");
    await place(q, "to", "277 Bedford Ave, Brooklyn, NY 11211");
    await pickDate(q, "#bk-date-btn", DATE);
    await setTime(q, "14:00");
    await q.click("#bk-view");
    assert.deepEqual(await asked(q), ASKED());
    [value, shifts] = await cls(q);
    assert.equal(value, 0, shifts.join(" | "));
    assert.deepEqual([q.errors, q.failed], [[], []]);
    await q.close();
  });
  await ctx.close();
}

{
  const ctx = await context(P, { viewport: { width: 390, height: 844 }, javaScriptEnabled: false });
  await check("B157 without javascript an address typed in an airport ZIP code lands on the airport-zip request with its static text and WhatsApp to reserve", async () => {
    const p = await open(ctx, P, "/book");
    await p.fill("#bk-from", "TWA Hotel, One Idlewild Dr, Jamaica, NY 11430");
    await p.fill("#bk-to", "350 5th Ave, New York, NY 10118");
    await p.fill("#bk-date", DATE);
    await setTime(p, "14:00");
    await details(p);
    await Promise.all([p.waitForURL(/\/book#q-airport-zip$/), payTip(p)]);
    assert.deepEqual([await p.isVisible("#q-airport-zip"), await p.textContent("#q-airport-zip p"), await p.isVisible("#q-wa")], [true, REASONS["airport-zip"].text, true]);
    await p.close();
  });
  await ctx.close();
}


for (const [width, height] of [[390, 844], [1024, 900], [1440, 900]]) {
  const ctx = await context(G, { viewport: { width, height } });
  const outsideEnd = async (p, end) => {
    await type(p, end, "Secaucus, NJ 07094");
    await p.waitForFunction((e) => /Outside New York City/.test(document.querySelector(`#bk-${e}-list [data-kind="typed"]`)?.textContent || ""), end);
    await p.keyboard.press("Escape");
  };
  const firstFrame = (p) => p.evaluate(() => {
    const [van, suv] = ["sprinter-executive", "suv"].map((k) => document.getElementById(`bk-p-${k}`).textContent);
    return [[...document.querySelectorAll("#price-lines tr:not(.bk-hint) th")].map((x) => x.textContent), ((n) => { const c = n.cloneNode(true); c.querySelectorAll(".sr-only").forEach((x) => x.remove()); return c.textContent; })(document.getElementById("price-notes")), van.startsWith("...") && van === suv];
  });
  const PLACEHOLDER = [["Fare", "Service fee"], ALL_IN_AIRPORT, true];
  for (const [name, setTrip, sprinter] of [["a New Jersey address to JFK", async (p) => { await outsideEnd(p, "from"); await place(p, "to", "jfk", "John F. Kennedy (JFK)"); }, 43724], ["a JFK pickup to a New Jersey address", async (p) => { await place(p, "from", "jfk", "John F. Kennedy (JFK)"); await outsideEnd(p, "to"); }, 43724]]) {
    await check(`B158 at ${width} ${name}, reloaded on the vehicle step and back from Stripe on /book#resume with a price that takes over 500 ms, shows from the first frame the panel of that trip, with no tolls line, the all-in note and the Luxury Sprinter waiting for its price like every class, then priced, and CLS 0`, async () => {
      const PLACED = PLACEHOLDER;
      const p = await open(ctx, G, "/book");
      await setTrip(p);
      await pickDate(p, "#bk-date-btn", DATE);
      await setTime(p, "14:00");
      await view(p);
      await priced(p);
      assert.equal((await panel(p)).notes, ALL_IN_AIRPORT);
      await p.route("**/api/book", async (route) => { if (route.request().method() === "POST") await new Promise((r) => setTimeout(r, 900)); await route.continue().catch(() => {}); });
      await p.reload({ waitUntil: "load" });
      await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
      assert.deepEqual(await firstFrame(p), PLACED, "reload on the vehicle step, with the default gratuity and pickup kept");
      await priced(p);
      await settle(p, 600);
      let [value, shifts] = await cls(p);
      assert.equal(value, 0, `reload: ${shifts.join(" | ")}`);
      await next(p);
      await details(p);
      await settle(p, 400);
      await p.goto(`${G.base}/rates`, { waitUntil: "load" });
      await p.goto(`${G.base}/book#resume`, { waitUntil: "load" });
      await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
      assert.deepEqual(await firstFrame(p), PLACED, "back from Stripe");
      await priced(p);
      await settle(p, 1200);
      [value, shifts] = await cls(p);
      assert.equal(value, 0, `resume: ${shifts.join(" | ")}`);
      assert.deepEqual([(await panel(p)).lines.map(([l]) => l), (await panel(p)).notes, (await cards(p))[CARD_KEYS.indexOf("sprinter-executive")]], [PLACED[0], ALL_IN_AIRPORT, cash(sprinter)]);
      assert.deepEqual([p.errors, p.failed], [[], []]);
      await p.close();
    });
  }
  await ctx.close();
}

for (const [width, height] of [[390, 844], [1440, 900]]) {
  const ctx = await context(P, { viewport: { width, height } });
  await check(`B159 at ${width} an address typed in the JFK ZIP code reads Airport ZIP code on its typed row and on its field, and once the field is left its hint is the airport ZIP code text, also after Edit trip, while other text the server can't place keeps the ZIP code hint`, async () => {
    const p = await open(ctx, P, "/book");
    const zip = await p.textContent("#e-from-zip");
    assert.equal(zip, "Add the ZIP code after the name, like this: The New York EDITION, 10010.");
    const hint = () => p.evaluate(() => [getComputedStyle(document.getElementById("e-from-zip")).display !== "none", document.getElementById("e-from-zip").textContent, (document.getElementById("bk-from").getAttribute("aria-describedby") || "").split(" ").includes("e-from-zip"), document.getElementById("bk-from-area").textContent]);
    const leave = async (text, area) => {
      await type(p, "from", text);
      await p.waitForFunction((a) => document.querySelector('#bk-from-list [data-kind="typed"]')?.textContent.includes(a), area);
      await p.keyboard.press("Escape");
      await p.click("#bk-to");
      await p.waitForFunction(() => document.activeElement && document.activeElement.id === "bk-to");
      await settle(p, 300);
    };
    await leave("TWA Hotel, One Idlewild Dr, Jamaica, NY 11430", "Airport ZIP code");
    assert.deepEqual(await hint(), [true, REASONS["airport-zip"].text, true, "Airport ZIP code"]);
    await leave("The Plaza Hotel", "ZIP code needed");
    assert.deepEqual(await hint(), [true, zip, true, "ZIP code needed"]);
    await leave("Terminal B, East Elmhurst, NY 11371", "Airport ZIP code");
    assert.deepEqual(await hint(), [true, REASONS["airport-zip"].text, true, "Airport ZIP code"]);
    await place(p, "to", "350 5th Ave, New York, NY 10118");
    await pickDate(p, "#bk-date-btn", DATE);
    await setTime(p, "14:00");
    await p.click("#bk-view");
    await p.waitForFunction(() => document.getElementById("q-airport-zip").getClientRects().length > 0);
    await p.click("#bk-edit");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "search");
    assert.deepEqual(await hint(), [true, REASONS["airport-zip"].text, true, "Airport ZIP code"]);
    assert.deepEqual([p.errors, p.failed], [[], []]);
    await p.close();
  });
  await ctx.close();
}

{
  const ctx = await context(G, { viewport: { width: 390, height: 844 } });
  const pay = async (p) => {
    await pickDate(p, "#bk-date-btn", DATE);
    await setTime(p, "16:00");
    await view(p);
    await priced(p);
    await plain(p);
    await next(p);
    await details(p);
    await priced(p);
    await Promise.all([p.waitForURL(/\/booking-confirmed/), payTip(p)]);
  };
  const day = (p) => p.evaluate(() => { const d = document.getElementById("cf-day"); return [d.children[1].textContent, d.dataset.b1, d.dataset.p, !document.getElementById("cf-fl").hidden]; });
  await check("B160 a pickup at an airport typed by its name gets the airport text on the done page and the flight number prompt, from the zone the page resolved, and a JFK pickup to New Jersey shows the all-in note instead of the after the ride note with waiting beyond the free window from the first frame, with no tolls line and CLS 0", async () => {
    let p = await open(ctx, G, "/book");
    await type(p, "from", "Terminal 4, JFK Airport, Queens, NY");
    await p.waitForFunction(() => /JFK/.test(document.querySelector('#bk-from-list [data-kind="typed"] .bk-opt__area')?.textContent || ""));
    await p.keyboard.press("Escape");
    await place(p, "to", "350 5th Ave, New York, NY 10118");
    await pay(p);
    await p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
    let [text, b1, street, prompt] = await day(p);
    assert.deepEqual([text, prompt], [b1, true]);
    assert.notEqual(text, street);
    assert.match(await p.textContent("#cf-summary"), /\. From JFK, Business SUV\.$/);
    assert.deepEqual([p.errors, p.failed], [[], []]);
    await p.close();
    p = await open(ctx, G, "/book");
    await place(p, "from", "jfk", "John F. Kennedy (JFK)");
    await type(p, "to", "Secaucus, NJ 07094");
    await p.waitForFunction(() => /Outside New York City/.test(document.querySelector('#bk-to-list [data-kind="typed"]')?.textContent || ""));
    await p.keyboard.press("Escape");
    await p.route("**/api/book?session_id=*", async (route) => { await new Promise((r) => setTimeout(r, 900)); await route.continue().catch(() => {}); });
    await pay(p);
    assert.deepEqual(await p.evaluate(() => [[...document.querySelectorAll("#cf-lines tr")].map((tr) => tr.cells[0].textContent), document.getElementById("cf-notes").textContent]), [["Fare", "Service fee"], ALL_IN_AIRPORT]);
    await p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
    assert.deepEqual([await p.textContent("#cf-notes"), (await p.$$eval("#cf-lines tr", (r) => r.map((x) => x.cells[0].textContent))).includes("Tolls")], [ALL_IN_AIRPORT, false]);
    [text, b1, street, prompt] = await day(p);
    assert.deepEqual([text, prompt], [b1, true]);
    await p.waitForTimeout(300);
    const [value, shifts] = await cls(p);
    assert.equal(value, 0, shifts.join(" | "));
    assert.deepEqual([p.errors, p.failed], [[], []]);
    await p.close();
  });
  await ctx.close();
}
{
  const ctx = await context(G, { viewport: { width: 390, height: 844 } });
  const form = async (p, path) => {
    await p.goto(`${G.base}${path}`, { waitUntil: "load" });
    await p.waitForFunction(() => document.getElementById("book-form").classList.contains("is-js"));
    return [await p.inputValue("#bk-from"), await p.inputValue("#bk-from-id"), await p.inputValue("#bk-to"), (await p.inputValue("#bk-date")) === DATE];
  };
  await check("B143 an airport page restores this tab's trip only when its pickup is that airport: after a JFK trip the Newark and LaGuardia pages keep their own pickup with no drop-off, the JFK page and the homepage bring the trip back, and an EWR Terminal B trip comes back on the Newark page only", async () => {
    let p = await open(ctx, G, "/locations/jfk-airport");
    await place(p, "to", "350 5th Ave, New York, NY 10118");
    await pickDate(p, "#bk-date-btn", DATE);
    await setTime(p, "14:00");
    await Promise.all([p.waitForURL(/\/book/), p.click("#bk-view")]);
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
    const jfk = ["John F. Kennedy (JFK)", "jfk", "350 5th Ave, New York, NY 10118", true];
    assert.deepEqual(await form(p, "/locations/newark-airport"), ["Newark Liberty (EWR)", "ewr", "", false]);
    assert.deepEqual(await form(p, "/locations/laguardia-airport"), ["LaGuardia (LGA)", "lga", "", false]);
    assert.deepEqual(await form(p, "/locations/jfk-airport"), jfk);
    assert.deepEqual(await form(p, "/"), jfk);
    assert.deepEqual(p.errors, []);
    await p.close();
    p = await open(ctx, G, "/locations/newark-airport");
    await place(p, "from", "ewr terminal b", "Newark Liberty (EWR), Terminal B");
    await place(p, "to", "350 5th Ave, New York, NY 10118");
    await pickDate(p, "#bk-date-btn", DATE);
    await setTime(p, "14:00");
    await Promise.all([p.waitForURL(/\/book/), p.click("#bk-view")]);
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
    assert.deepEqual(await form(p, "/locations/newark-airport"), ["EWR Terminal B", "ewr-tb", "350 5th Ave, New York, NY 10118", true]);
    assert.deepEqual(await form(p, "/locations/jfk-airport"), ["John F. Kennedy (JFK)", "jfk", "", false]);
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await check("B145 step 2 of a round trip: the return chip opens the return calendar on the return day, a day picked there moves only the return, and the date chip still opens the pickup calendar on the pickup day", async () => {
    const p = await open(ctx, G, "/book");
    await trip(p, { from: ["edition", "The New York EDITION"], to: ["bedford", "277 Bedford Avenue"], time: "14:00" });
    await addReturn(p);
    await pickDate(p, "#bk-rdate-btn", RDATE);
    await setTime(p, "18:00", "#bk-rtime");
    await view(p);
    const open2 = async (n) => {
      await p.click(`#bk-sum .bk-chip:nth-child(${n})`);
      await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "search" && !document.getElementById("bk-cal").hidden);
      await scrollIdle(p);
      return p.evaluate(() => [document.getElementById("bk-cal").previousElementSibling.id, document.activeElement.dataset.day]);
    };
    assert.deepEqual((await chips(p)).slice(1), [`${shortDate(DATE)}, 2:00 PM`, `Return: ${shortDate(RDATE)}, 6:00 PM`]);
    assert.deepEqual(await open2(3), ["bk-rdate-btn", RDATE]);
    const later = nyDate(8);
    await pickDate(p, "#bk-rdate-btn", later);
    assert.deepEqual([await p.inputValue("#bk-date"), await p.inputValue("#bk-time"), await p.inputValue("#bk-rdate"), await p.inputValue("#bk-rtime")], [DATE, "14:00", later, "18:00"]);
    await view(p);
    assert.deepEqual((await chips(p)).slice(1), [`${shortDate(DATE)}, 2:00 PM`, `Return: ${shortDate(later)}, 6:00 PM`]);
    assert.deepEqual(await open2(2), ["bk-date-btn", DATE]);
    assert.deepEqual([p.errors, p.failed], [[], []]);
    await p.close();
  });
  await check("B146 the drive time belongs to its own trip: after a picked route showed 4.6 miles, about 27 min by car, a typed drop-off pays with the arrival time of its own route, an airport pickup with a flight whose route does not come pays with no drive time after pickup and an hour long calendar event, and a picked route still shows its arrival", async () => {
    const dm = (p) => p.evaluate(() => JSON.parse(sessionStorage.getItem("nlr-book")).dm);
    const drawn = (p, m) => p.waitForFunction((x) => new RegExp(`about ${x} min by car`).test(document.getElementById("bk-route-n").textContent), m);
    const pay = async (p) => {
      await next(p);
      await details(p);
      await priced(p);
      await Promise.all([p.waitForURL(/\/booking-confirmed/), payTip(p)]);
      await p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent) && !document.getElementById("cf-gcal").hasAttribute("aria-disabled"));
      return p.evaluate(() => {
        const [a, z] = new URL(document.getElementById("cf-gcal").href).searchParams.get("dates").split("/").map((s) => Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(9, 11), +s.slice(11, 13)));
        return [document.getElementById("cf-route").textContent, (z - a) / 6e4];
      });
    };
    let p = await open(ctx, G, "/book");
    await trip(p, { from: ["edition", "The New York EDITION"], to: ["bedford", "277 Bedford Avenue"], time: "14:00" });
    await view(p);
    await drawn(p, 27);
    assert.equal(await dm(p), 27);
    await p.click("#bk-edit");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "search");
    await place(p, "to", "Greenwich, CT 06830");
    await view(p);
    await priced(p);
    await drawn(p, 43);
    assert.equal(await dm(p), 43);
    const [route, minutes] = await pay(p);
    assert.match(route, /About 2:45 PM/);
    assert.equal(minutes, 43);
    await p.close();
    p = await open(ctx, G, "/book");
    await p.route("**/api/route", (r) => r.fulfill({ status: 200, contentType: "application/json", body: '{"kind":"off"}' }));
    await trip(p, { from: ["edition", "The New York EDITION"], to: ["bedford", "277 Bedford Avenue"], time: "14:00" });
    await view(p);
    await drawn(p, 27);
    await noRide(p);
    await p.click("#bk-edit");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "search");
    await place(p, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await place(p, "to", "350 5th Ave, New York, NY 10118");
    await p.fill("#bk-flight", "EK201");
    await view(p);
    await priced(p);
    await p.waitForFunction(() => !document.querySelector("#bk-route .bk-sk") && document.getElementById("bk-route-n").textContent === "");
    assert.equal(await dm(p), undefined);
    const [flown, hour] = await pay(p);
    assert.ok(!/About|after pickup/.test(flown), flown);
    assert.equal(hour, 60);
    await p.close();
    p = await open(ctx, G, "/book");
    await trip(p, { from: ["edition", "The New York EDITION"], to: ["bedford", "277 Bedford Avenue"], time: "14:00" });
    await view(p);
    await drawn(p, 27);
    const [picked, length] = await pay(p);
    assert.match(picked, /About 2:30 PM/);
    assert.equal(length, 27);
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await check("B149 at 390 the Luxury Sprinter on a distance and time trip is priced like every class: the bar is no request bar, it has no Choose another car, and its total is the Sprinter fare by distance and time with the 12% service fee", async () => {
    const p = await open(ctx, G, "/book");
    await trip(p, { from: ["edition", "The New York EDITION"], to: ["bedford", "277 Bedford Avenue"], time: "14:00" });
    await view(p);
    await priced(p);
    await p.click('label[for="bk-c-sprinter-executive"]');
    await priced(p);
    await p.waitForTimeout(300);
    const b = await reqBar(p);
    assert.deepEqual([b.isq, b.line, await p.isVisible("#q-fix"), await p.isVisible("#quote .bk-q.is-on")], [false, "", false, false]);
    assert.equal((await panel(p)).total, cash(39200), "the Sprinter total with no gratuity, the default");
    assert.equal(await p.isVisible("#q-sprinter-hourly"), false);
    assert.deepEqual([p.errors, p.failed], [[], []]);
    await p.close();
  });

  await ctx.close();
}

{
  const ctx = await context(G, { viewport: { width: 1440, height: 900 } });
  await check("B144 a one-way trip with no airport end is priced at its pickup time: when the automatic pickup moves to the next slot before Book and pay online, the press asks for the total at the new time and shows it, and the next press pays that time", async () => {
    const p = await openAt(ctx, G, "/book", Date.now());
    const sent = posts(p);
    await place(p, "from", "edition", "The New York EDITION");
    await place(p, "to", "bedford", "277 Bedford Avenue");
    await view(p);
    await priced(p);
    await next(p);
    await details(p);
    await priced(p);
    const n = sent.length, was = sent[n - 1].time;
    await p.clock.setSystemTime(Date.now() + 20 * 6e4);
    await p.click("#bk-submit");
    await p.waitForFunction(() => location.pathname !== "/book" || /^The total is now \$[\d,]+\.\d\d\. Press Book and pay online to continue\.$/.test(document.getElementById("bk-status").textContent));
    assert.equal(new URL(p.url()).pathname, "/book", "the first press paid at the new time with no new total");
    const moved = sent.slice(n);
    assert.deepEqual(moved.map((b) => b.action), ["quote"], "the press asks for the new total before paying");
    assert.notEqual(moved[0].time, was);
    const shown = (await panel(p)).total;
    assert.equal(await p.textContent("#bk-status"), `The total is now ${shown}. Press Book and pay online to continue.`);
    await Promise.all([p.waitForURL(/\/booking-confirmed/), payTip(p)]);
    assert.deepEqual(sent.slice(n).map((b) => b.action + " " + b.time), ["quote " + moved[0].time, "pay " + moved[0].time]);
    await p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
    assert.equal(await p.textContent("#cf-total"), shown);
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await ctx.close();
}

const BOOKABLE = () => {
  const on = [...document.querySelectorAll("#bk-cal [data-day]")].filter((b) => !b.disabled && b.getAttribute("aria-disabled") !== "true");
  const seen = (b) => { const r = b.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; };
  return { on: on.length, seen: on.filter(seen).length, focus: document.activeElement.dataset.day || "", focusSeen: seen(document.activeElement), last: (on[on.length - 1] || {}).dataset?.day };
};
for (const [name, b] of ENGINES) {
  const touch = name === "firefox" ? { hasTouch: true } : { hasTouch: true, isMobile: true };
  for (const [width, height, motion] of name === "webkit" ? [[734, 343, "reduce"], [734, 343, "no-preference"], [667, 375, "reduce"]] : [[844, 390, "reduce"], [844, 390, "no-preference"], [740, 360, "reduce"]]) {
    const ctx = await engineContext(b, G, { viewport: { width, height }, ...touch, reducedMotion: motion });
    await check(`B147 ${name} at ${width} by ${height} with ${motion} motion: on a phone held sideways the date picker opens with every bookable day of the month and the focused day in view, and a tap on the last one picks it`, async () => {
      const p = await ctx.newPage();
      p.setDefaultTimeout(8000);
      await p.goto(`${G.base}/book`, { waitUntil: "load" });
      await p.waitForFunction(() => document.getElementById("book-form").classList.contains("is-js"));
      await place(p, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
      await place(p, "to", "350 5th Ave, New York, NY 10118");
      await scrollIdle(p);
      await p.tap("#bk-date-btn");
      await p.waitForFunction(() => !document.getElementById("bk-cal").hidden);
      await p.waitForTimeout(300);
      await scrollIdle(p);
      const r = await p.evaluate(BOOKABLE);
      assert.ok(r.on > 0 && r.seen === r.on && r.focus && r.focusSeen, JSON.stringify(r));
      await p.tap(`#bk-cal [data-day="${r.last}"]`);
      assert.equal(await p.inputValue("#bk-date"), r.last);
      await p.close();
    });
    await ctx.close();
  }
}

for (const [name, b] of ENGINES) {
  const ctx = await engineContext(b, P, { viewport: { width: 390, height: 844 }, ...(name === "firefox" ? { hasTouch: true } : { hasTouch: true, isMobile: true }) });
  for (const hour of [true, false]) {
    await check(`B148 ${name} at 390 with touch, ${hour ? "by the hour" : "one way"}: a tap at the end of a long pickup address lands in the field and keeps the address, because the clear button takes taps only from where the text ends`, async () => {
      const p = await ctx.newPage();
      p.setDefaultTimeout(8000);
      await p.goto(`${P.base}/book`, { waitUntil: "load" });
      await p.waitForFunction(() => document.getElementById("book-form").classList.contains("is-js"));
      if (hour) await p.click('label[for="bk-hour"]');
      await type(p, "from", "350 5th Ave, New York, NY 10118");
      await p.keyboard.press("Escape");
      await p.evaluate(() => document.activeElement.blur());
      const [x, y, gap] = await p.evaluate(() => {
        const i = document.getElementById("bk-from"), r = i.getBoundingClientRect(), s = getComputedStyle(i), end = r.right - parseFloat(s.borderRightWidth) - parseFloat(s.paddingRight), mid = r.top + r.height / 2;
        let f = Math.ceil(r.left) + 1;
        while (f < r.right && document.elementFromPoint(f, mid) === i) f++;
        return [end - 3, mid, f - end];
      });
      assert.ok(gap >= -1, `the clear button takes taps ${-gap} px inside the text`);
      await p.touchscreen.tap(x, y);
      assert.equal(await p.inputValue("#bk-from"), "350 5th Ave, New York, NY 10118");
      await p.close();
    });
  }
  await ctx.close();
}

for (const [name, b] of ENGINES) {
  await check(`B150 ${name} without javascript: /book#resume says nothing was charged and does not promise that the details are still there, and the form error /book#e-form is one text block next to its icon with no sideways scroll at 320 and 390`, async () => {
    for (const width of [320, 390]) {
      const ctx = await engineContext(b, P, { viewport: { width, height: 740 }, javaScriptEnabled: false });
      const p = await ctx.newPage();
      p.setDefaultTimeout(8000);
      await p.goto(`${P.base}/book#resume`, { waitUntil: "load" });
      await p.waitForSelector("#resume", { state: "visible" });
      assert.equal((await p.innerText("#resume")).replace(/\s+/g, " ").trim(), "Payment not completed. Nothing was charged. Book and pay online when you're ready.", `${width}`);
      await p.goto(`${P.base}/book#e-form`, { waitUntil: "load" });
      await p.waitForSelector("#e-form", { state: "visible" });
      const m = await p.evaluate(() => {
        const e = document.getElementById("e-form"), r = e.getBoundingClientRect(), s = e.firstElementChild.getBoundingClientRect();
        return { kids: [...e.children].map((c) => c.tagName), wide: s.width >= r.width * 0.75, over: document.documentElement.scrollWidth - document.documentElement.clientWidth };
      });
      assert.deepEqual(m, { kids: ["SPAN"], wide: true, over: 0 }, `${width}`);
      await ctx.close();
    }
  });
}

const { inflateSync } = await import("node:zlib");
const pngAt = (buf) => {
  let i = 8, w = 0, h = 0, ct = 0;
  const parts = [];
  while (i < buf.length) {
    const n = buf.readUInt32BE(i), t = buf.toString("latin1", i + 4, i + 8);
    if (t === "IHDR") [w, h, ct] = [buf.readUInt32BE(i + 8), buf.readUInt32BE(i + 12), buf[i + 17]];
    if (t === "IDAT") parts.push(buf.subarray(i + 8, i + 8 + n));
    i += 12 + n;
  }
  const bpp = { 6: 4, 2: 3, 4: 2 }[ct] || 1, s = w * bpp, raw = inflateSync(Buffer.concat(parts)), px = Buffer.alloc(h * s);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (s + 1)];
    for (let x = 0; x < s; x++) {
      const a = x >= bpp ? px[y * s + x - bpp] : 0, b = y ? px[(y - 1) * s + x] : 0, c = x >= bpp && y ? px[(y - 1) * s + x - bpp] : 0, q = a + b - c;
      const pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c);
      px[y * s + x] = (raw[y * (s + 1) + 1 + x] + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f]) & 255;
    }
  }
  return { w, h, dark: (x, y) => { const o = y * s + x * bpp; return (bpp >= 3 ? (px[o] + px[o + 1] + px[o + 2]) / 3 : px[o]) < 200; } };
};
const lined = async (p, sel) => {
  const rows = await p.evaluate((sel) => {
    const ol = document.querySelector(sel);
    if (!ol || !ol.getClientRects().length) return null;
    ol.scrollIntoView({ block: "center" });
    return [...ol.children].map((li) => {
      const r = li.getBoundingClientRect(), t = li.querySelector(".bk-route__t"), a = li.querySelector(".bk-route__p"), g = document.createRange();
      g.selectNodeContents(t);
      const text = [...g.getClientRects()];
      return { text: t.textContent, lines: new Set(text.map((x) => Math.round(x.top))).size, ink: text.length ? Math.max(...text.map((x) => x.right)) - r.left : 0, left: Math.round(t.getBoundingClientRect().left - r.left), end: Math.round(t.getBoundingClientRect().right - r.left), at: Math.round(a.getBoundingClientRect().left - r.left), x: r.left, y: r.top, line: parseFloat(getComputedStyle(a).lineHeight) };
    });
  }, sel);
  if (!rows) return null;
  for (const r of rows) {
    const img = pngAt(await p.screenshot({ clip: { x: r.x + r.end, y: r.y, width: r.at - r.end, height: r.line } }));
    const dot = [];
    for (let y = 0; y < img.h; y++) {
      const xs = [];
      for (let x = 0; x < img.w; x++) if (img.dark(x, y)) xs.push(x);
      if (xs.length >= 4) dot.push([y, xs[0], xs[xs.length - 1] + 1]);
    }
    r.dot = dot.length ? { gaps: [Math.min(...dot.map((d) => d[1])), img.w - Math.max(...dot.map((d) => d[2]))], y: (dot[0][0] + dot[dot.length - 1][0] + 1) / 2 } : null;
  }
  return rows;
};
const stacked = async (p, sel) => {
  const rows = await p.evaluate((sel) => {
    const ol = document.querySelector(sel);
    if (!ol || !ol.getClientRects().length) return null;
    ol.scrollIntoView({ block: "center" });
    return [...ol.children].map((li) => {
      const r = li.getBoundingClientRect(), t = li.querySelector(".bk-route__t"), a = li.querySelector(".bk-route__p"), tr = t.getBoundingClientRect(), ar = a.getBoundingClientRect(), g = document.createRange();
      g.selectNodeContents(t);
      return { text: t.textContent, shown: tr.height > 0, lines: new Set([...g.getClientRects()].map((x) => Math.round(x.top))).size, tLeft: Math.round(tr.left - r.left), aLeft: Math.round(ar.left - r.left), above: tr.height === 0 || tr.bottom <= ar.top + 0.5, first: tr.height > 0 ? [tr.top - r.top, tr.height] : [ar.top - r.top, parseFloat(getComputedStyle(a).lineHeight)], aWidth: ar.width, liWidth: r.width, x: r.left, y: r.top };
    });
  }, sel);
  if (!rows) return null;
  for (const r of rows) {
    const img = pngAt(await p.screenshot({ clip: { x: r.x, y: r.y + r.first[0], width: r.aLeft, height: r.first[1] } }));
    const dot = [];
    for (let y = 0; y < img.h; y++) {
      const xs = [];
      for (let x = 0; x < img.w; x++) if (img.dark(x, y)) xs.push(x);
      if (xs.length >= 4) dot.push([y, xs[0], xs[xs.length - 1] + 1]);
    }
    r.dot = dot.length ? { gaps: [Math.min(...dot.map((d) => d[1])), img.w - Math.max(...dot.map((d) => d[2]))], y: (dot[0][0] + dot[dot.length - 1][0] + 1) / 2 } : null;
  }
  return rows;
};
const stackedUp = (rows, where) => {
  const msg = `${where} ${JSON.stringify(rows)}`;
  assert.ok(rows && rows.length >= 2, msg);
  assert.ok(rows.every((r) => !r.shown || (r.lines <= 1 && /^(About )?\d{1,2}:\d\d [AP]M$/.test(r.text))), `every time sits on one line: ${msg}`);
  assert.equal(new Set(rows.flatMap((r) => (r.shown ? [r.tLeft, r.aLeft] : [r.aLeft]))).size, 1, `the times and the addresses start in one column: ${msg}`);
  for (const r of rows) {
    assert.ok(r.above, `each time sits above its address: ${msg}`);
    assert.ok(r.aWidth >= r.liWidth - r.aLeft - 1, `each address takes the full width beside the track: ${msg}`);
    assert.ok(r.dot && Math.abs(r.dot.gaps[0] - r.dot.gaps[1]) <= 1 && r.dot.gaps[0] >= 4, `each dot is centered in its track: ${msg}`);
    assert.ok(Math.abs(r.dot.y - r.first[1] / 2) <= 1, `each dot is centered on the first line of its stop: ${msg}`);
  }
};
const linedUp = (rows, where) => {
  const msg = `${where} ${JSON.stringify(rows)}`;
  assert.ok(rows && rows.length >= 2, msg);
  assert.ok(rows.every((r) => r.lines <= 1 && (r.text === "" || /^(About )?\d{1,2}:\d\d [AP]M$/.test(r.text))), `every time sits on one line: ${msg}`);
  assert.equal(new Set(rows.map((r) => r.left)).size, 1, `the times start in one column: ${msg}`);
  assert.equal(new Set(rows.map((r) => r.at)).size, 1, `the addresses start in one column: ${msg}`);
  for (const r of rows) {
    assert.ok(r.ink <= r.end + 0.5 && r.dot, `the time ends before its dot: ${msg}`);
    assert.ok(Math.abs(r.dot.gaps[0] - r.dot.gaps[1]) <= 1 && r.dot.gaps[0] >= 4, `each dot is centered between its time and its address: ${msg}`);
    assert.ok(Math.abs(r.dot.y - r.line / 2) <= 1, `each dot is centered on its address line: ${msg}`);
  }
};
for (const [name, b] of ENGINES) {
  for (const width of [320, 1440]) {
    const ctx = name === "chromium" ? await context(G, { viewport: { width, height: 900 } }) : await engineContext(b, G, { viewport: { width, height: 900 }, reducedMotion: "reduce" });
    await check(`B151 ${name} at ${width}: the route lists line up${width < 480 ? ", in the summary card each time above its address in one column beside the track, every dot centered in the track and on the first line of its stop, and in Check your trip and the confirmation" : ","} the times in one column, every dot centered between its time and its address and on its address line, and About 10:35 AM on one line in the summary card, Check your trip and the confirmation`, async () => {
      const p = await ctx.newPage();
      p.setDefaultTimeout(8000);
      const errors = [];
      p.on("pageerror", (e) => errors.push(e.message));
      await p.goto(`${G.base}/book`, { waitUntil: "load" });
      await p.waitForFunction(() => document.getElementById("book-form").classList.contains("is-js"));
      await trip(p, { from: ["bedford", "277 Bedford Avenue"], to: ["edition", "The New York EDITION"], time: "10:00" });
      await view(p);
      await priced(p);
      await p.waitForFunction(() => /^About /.test(document.querySelector("#bk-route .bk-route__z")?.textContent || ""));
      const s2 = width < 480 ? await stacked(p, "#bk-route") : await lined(p, "#bk-route");
      assert.equal(s2[1].text, "About 10:35 AM");
      (width < 480 ? stackedUp : linedUp)(s2, "summary card");
      if (name === "chromium") {
        const [value, shifts] = await cls(p);
        assert.ok(value < 0.001, `${value} ${shifts.join(" | ")}`);
      }
      await next(p);
      await p.waitForTimeout(300);
      const s3 = await lined(p, "#bk-check-route");
      if (s3) linedUp(s3, "Check your trip");
      if (width < 1024) assert.ok(s3 && !(await lined(p, "#bk-route")), "below 1024 the details step shows the route once, in Check your trip");
      else linedUp(await lined(p, "#bk-route"), "summary card on the details step");
      await details(p);
      await priced(p);
      await Promise.all([p.waitForURL(/\/booking-confirmed/), payTip(p)]);
      await p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
      await p.waitForTimeout(300);
      const cf = await lined(p, "#cf-route");
      assert.equal(cf[1].text, "About 10:35 AM");
      linedUp(cf, "confirmation");
      assert.deepEqual(errors, []);
      await p.close();
    });
    await ctx.close();
  }
}

for (const width of [1440, 390]) {
  const ctx = await context(G, { viewport: { width, height: width === 390 ? 844 : 900 } });
  await check(`B152 at ${width} the route note names Google Maps only when no map image is on screen: beside the map image it reads 4.8 miles, about 31 min by car. and the image's own Google logo is the attribution, the details step hides the map and the note adds Google Maps, back on the vehicle step the map returns and the text goes, Traffic estimate shows nowhere and nothing moves`, async () => {
    const p = await open(ctx, G, "/book");
    const seen = () => p.evaluate(() => {
      const n = document.getElementById("bk-route-n"), m = document.getElementById("bk-map"), img = m.querySelector("img");
      return [n.getClientRects().length > 0 && n.innerText.replace(/\s+/g, " ").trim(), getComputedStyle(n.querySelector(".bk-attr")).visibility, !!img && img.getClientRects().length > 0 && getComputedStyle(m).visibility === "visible", /traffic estimate/i.test(document.body.innerText + n.textContent)];
    });
    await routeTrip(p, { from: ["bedford", "277 Bedford Avenue"], to: ["edition", "The New York EDITION"] });
    await view(p);
    await priced(p);
    await p.waitForSelector("#bk-map img");
    assert.deepEqual(await seen(), ["4.8 miles, about 31 min by car.", "hidden", true, false], "the vehicle step with the map image");
    await next(p);
    assert.deepEqual(await seen(), ["4.8 miles, about 31 min by car. Google Maps", "visible", false, false], "the details step without the map");
    await p.click("#bk-back");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
    await priced(p);
    await p.waitForSelector("#bk-map img");
    await p.waitForFunction(() => /miles/.test(document.getElementById("bk-route-n").textContent));
    assert.deepEqual(await seen(), ["4.8 miles, about 31 min by car.", "hidden", true, false], "back on the vehicle step");
    const [value, shifts] = await cls(p);
    assert.ok(value < 0.001, `${value} ${shifts.join(" | ")}`);
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await ctx.close();
}

{
  const ctx = await context(P);
  const nojs = await context(P, { javaScriptEnabled: false });
  const FIELDS13 = ["bk-from", "bk-stop1", "bk-stop2", "bk-to", "bk-flight", "bk-rflight", "bk-pname", "bk-pphone", "bk-dflight", "bk-notes", "bk-tipamt", "bk-sign", "bk-qnotes"];
  const ac = (p, ids) => p.evaluate((x) => x.map((i) => document.getElementById(i).getAttribute("autocomplete")), ids);
  const confirmed = (p) => p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
  const staged = async (p, fields, { ret = false, hash = "#options" } = {}) => {
    await p.goto(`${P.base}/rates`, { waitUntil: "load" });
    await p.evaluate(([x, r]) => sessionStorage.setItem("nlr-book", JSON.stringify({ v: 1, fields: x, stops: 0, return: r, step: "options" })), [fields, ret]);
    await p.goto(`${P.base}/book${hash}`, { waitUntil: "load" });
  };
  const payStaged = async (p, fields, ret) => {
    await staged(p, fields, { ret });
    await priced(p);
    await next(p);
    await priced(p);
    await details(p);
    await Promise.all([p.waitForURL(/\/booking-confirmed/), payTip(p)]);
    await confirmed(p);
  };
  const payNow = async (p) => {
    await view(p);
    await priced(p);
    await next(p);
    await priced(p);
    await details(p);
    await Promise.all([p.waitForURL(/\/booking-confirmed/), payTip(p)]);
    await confirmed(p);
  };
  await check("B161 the place, flight, passenger, gratuity, sign and note fields carry no autocomplete in the page, pay.js turns it off on /book and on a hand-off page, and the honeypot, name, email and mobile keep their own", async () => {
    const n = await open(nojs, P, "/book");
    assert.deepEqual(await ac(n, FIELDS13), FIELDS13.map(() => null));
    await n.close();
    const p = await open(ctx, P, "/book");
    assert.deepEqual(await ac(p, FIELDS13), FIELDS13.map(() => "off"));
    assert.deepEqual(await ac(p, ["bk-hp", "bk-name", "bk-email", "bk-phone"]), ["off", "name", "email", "tel"]);
    await p.close();
    const g = await open(ctx, P, "/services");
    await g.focus("#bk-from");
    await g.waitForFunction(() => document.getElementById("book-form").classList.contains("is-js"));
    assert.deepEqual(await ac(g, FIELDS13.slice(0, 6)), FIELDS13.slice(0, 6).map(() => "off"));
    await g.close();
  });
  await check("B162 without javascript an answer such as Add the ZIP code tells the rider to press Back, and Back brings back the places, the flight and the notes", async () => {
    const p = await open(nojs, P, "/book");
    await p.fill("#bk-from", "John F. Kennedy (JFK), Terminal 4");
    await p.fill("#bk-to", "The Plaza Hotel");
    await p.fill("#bk-date", DATE);
    await p.selectOption("#bk-time", "10:00");
    await p.fill("#bk-flight", "EK 201");
    await details(p);
    await p.fill("#bk-notes", "Infant seat");
    await Promise.all([p.waitForURL(/\/book#q-unplaced$/), payTip(p)]);
    assert.deepEqual([await p.isVisible("#q-unplaced"), await p.isVisible("#bk-goback"), await p.textContent("#bk-goback"), await p.inputValue("#bk-from")], [true, true, "Press Back to change your trip.", ""]);
    await p.goBack({ waitUntil: "load" });
    assert.deepEqual(await p.evaluate(() => ["bk-from", "bk-to", "bk-date", "bk-time", "bk-flight", "bk-name", "bk-notes"].map((i) => document.getElementById(i).value)), ["John F. Kennedy (JFK), Terminal 4", "The Plaza Hotel", DATE, "10:00", "EK 201", ME.name, "Infant seat"]);
    await p.close();
  });
  await check("B163 without javascript the sign field links the meet and greet price on /rates in a new tab and says a name is needed, and with javascript neither shows", async () => {
    const n = await open(nojs, P, "/locations/jfk-airport");
    assert.deepEqual(await n.evaluate(() => { const a = document.querySelector("#bk-meet-n a"); return [a.getAttribute("href"), a.target, a.rel, a.textContent, document.getElementById("bk-sign-n").textContent, Math.round(a.getBoundingClientRect().height) >= 24]; }), ["/rates#add-ons", "_blank", "noopener", "See the meet and greet price (opens in a new tab)", "Add a name here or in Your full name.", true]);
    assert.deepEqual([await n.isVisible("#bk-meet-n a"), await n.isVisible("#bk-sign-n"), await n.isVisible("#bk-goback")], [true, true, false]);
    await n.close();
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    assert.equal(await p.isChecked("#bk-meet-no"), true);
    await p.check("#bk-meet");
    await p.waitForFunction(() => document.getElementById("bk-sign-f").classList.contains("is-shown"));
    assert.deepEqual([await p.isVisible("#bk-meet-n"), await p.isVisible("#bk-sign-n"), await p.isVisible("#bk-sign")], [false, false, true]);
    await p.close();
  });
  await check("B164 without javascript One way hides the return fields again after Return, and the passenger fields wait for Someone else is riding", async () => {
    const p = await open(nojs, P, "/book");
    await p.check("#bk-one");
    const seen = () => p.evaluate(() => ["bk-rdate", "bk-rtime", "bk-rflight", "bk-pname", "bk-pphone", "bk-other-h"].map((i) => document.getElementById(i).getClientRects().length > 0));
    assert.deepEqual(await seen(), [false, false, false, false, false, false]);
    await p.check("#bk-return");
    await p.check("#bk-r-other");
    assert.deepEqual(await seen(), [true, true, true, true, true, true]);
    await p.check("#bk-one");
    assert.deepEqual(await seen(), [false, false, false, true, true, true]);
    await p.close();
    const q = await open(nojs, P, "/book#e-return-date");
    assert.deepEqual(await q.evaluate(() => ["e-return-date", "bk-rdate", "bk-pname"].map((i) => document.getElementById(i).getClientRects().length > 0)), [true, true, false], "a server answer about the return keeps its field and message in view");
    await q.close();
  });
  await check("B165 a JFK Terminal 5 pickup typed in full gets the Terminal 5 row, and Where we meet and the confirmation read as at any JFK terminal, the airport text and the flight prompt with no Howard Beach note, also for a pickup in the JFK zone named Terminal 5", async () => {
    const p = await open(ctx, P, "/book");
    await place(p, "from", "JFK Terminal 5, Queens, NY 11430");
    await place(p, "to", "350 5th Ave, New York, NY 10118");
    await pickDate(p, "#bk-date-btn", DATE);
    await setTime(p, "12:40");
    assert.equal(await p.inputValue("#bk-from-id"), "jfk-t5");
    await view(p);
    await priced(p);
    assert.equal(await p.evaluate(() => document.getElementById("price-total").firstChild.textContent), cash(START));
    const note = () => p.evaluate(() => [!!document.getElementById("bk-meet-t57"), document.querySelectorAll("#bk-meet-f p").length, /Howard Beach|AirTrain|Terminals 5 and 7/.test(document.getElementById("bk-meet-f").textContent)]);
    assert.deepEqual(await note(), [false, 0, false], "Where we meet has no terminal note");
    await p.check("#bk-meet-no");
    await priced(p);
    assert.deepEqual(await note(), [false, 0, false], "also with Curbside pickup");
    await next(p);
    await priced(p);
    await details(p);
    await Promise.all([p.waitForURL(/\/booking-confirmed/), payTip(p)]);
    await confirmed(p);
    const day = "Once you have your bags, your driver calls or messages you with the exact spot.";
    assert.deepEqual([await p.textContent("#cf-day span"), await p.isVisible("#cf-fl")], [day, true]);
    await p.evaluate(() => { const b = JSON.parse(sessionStorage.getItem("nlr-book")); b.fields = { ...b.fields, from_id: "", from_ticket: "", from_text: "Terminal 5, Queens, NY" }; b.zf = "jfk"; sessionStorage.setItem("nlr-book", JSON.stringify(b)); });
    await p.reload({ waitUntil: "load" });
    await confirmed(p);
    assert.deepEqual([await p.textContent("#cf-day span"), await p.isVisible("#cf-fl")], [day, true], "a pickup saved with the JFK zone and a Terminal 5 label");
    await p.close();
  });
  await check("B166 Where we meet shows no terminal note for a pickup in the JFK zone whose label names Terminal 5, 7 or 4, as Google picks and map choices give it, or for another zone", async () => {
    const p = await open(ctx, P, "/book");
    const seen = (t, z) => p.evaluate(([t, z]) => { const c = C.from; c.i.value = t; c.id.value = c.t.value = ""; c.z = z; c.ty = 0; c.v = null; V(); const f = document.getElementById("bk-meet-f"); return [!!document.getElementById("bk-meet-t57"), f.querySelectorAll("p").length, /Howard Beach|AirTrain|Terminals 5 and 7/.test(f.textContent)]; }, [t, z]);
    for (const [t, z] of [["Terminal 5, Queens, NY", "jfk"], ["JFK Terminal 7, JFK International Airport, NY 11430", "jfk"], ["JFK Terminal 4, Queens, NY", "jfk"], ["Terminal 5, Queens, NY", "lga"]]) assert.deepEqual(await seen(t, z), [false, 0, false], `${t}, ${z}`);
    await p.close();
  });
  const mctx = await context(P, { reducedMotion: "no-preference" });
  await check("B167 with motion on, Edit trip on the ZIP code request puts focus on the drop-off beside its hint, and a server answer about the date puts focus on the date", async () => {
    const p = await open(mctx, P, "/book");
    await stepTwo(p, { to: ["edition"] });
    assert.equal(await p.isVisible("#bk-goback"), false);
    await p.click("#q-edit");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "search" && document.activeElement.id === "bk-to", null, { timeout: 5000 });
    assert.ok(await p.isVisible("#e-to-zip"));
    await place(p, "to", "350 5th Ave, New York, NY 10118");
    await p.click("#bk-view");
    await priced(p);
    await next(p);
    await priced(p);
    await details(p);
    await p.route("**/api/book", (r) => (JSON.parse(r.request().postData() || "{}").action === "pay" ? r.fulfill({ status: 422, contentType: "application/json", body: JSON.stringify({ kind: "invalid", code: "date-past", field: "date", text: "Choose a date and time in the future." }) }) : r.continue()));
    await payTip(p);
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "search" && document.activeElement.id === "bk-date-btn", null, { timeout: 5000 });
    assert.ok(await p.isVisible("#e-date-past"));
    await p.unroute("**/api/book");
    await p.close();
  });
  await mctx.close();
  await check("B168 a Book a car link that carries only a class restores this tab's trip with its notice, and Book your ride opens the vehicle step with that class", async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    const was = await p.evaluate(() => [document.getElementById("bk-from").value, document.getElementById("bk-to").value]);
    await p.waitForTimeout(500);
    await p.goto(`${P.base}/book?class=first`, { waitUntil: "load" });
    assert.deepEqual(await p.evaluate(() => [document.getElementById("bk-from").value, document.getElementById("bk-to").value, document.getElementById("restored").classList.contains("is-on"), location.search]), [...was, true, ""]);
    await view(p);
    assert.equal(await p.evaluate(() => document.querySelector("[name=class]:checked").value), "first");
    await p.close();
  });
  await check("B169 a flight number with a dot typed in step 3 is marked under that field before any request, and a clean number pays", async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    await next(p);
    await priced(p);
    await details(p);
    const sent = posts(p);
    await p.fill("#bk-dflight", "BA.117");
    await p.click("#bk-submit");
    await p.waitForFunction(() => document.getElementById("e-dflight").classList.contains("is-on"));
    assert.deepEqual(await p.evaluate(() => [document.getElementById("book-form").dataset.step, document.activeElement.id, document.getElementById("bk-dflight").getAttribute("aria-invalid"), document.getElementById("e-dflight").textContent, document.getElementById("bk-status").textContent]), ["details", "bk-dflight", "true", "Type the airline code and flight number, like BA 117.", "1 thing to fix: flight number."]);
    assert.equal(sent.filter((x) => x.action === "pay").length, 0);
    await p.fill("#bk-dflight", "BA 117");
    await p.waitForFunction(() => !document.getElementById("e-dflight").classList.contains("is-on"));
    await Promise.all([p.waitForURL(/\/booking-confirmed/), payTip(p)]);
    assert.equal(sent.filter((x) => x.action === "pay").pop().flight, "BA 117");
    await p.close();
  });
  await check("B170 after paying, a second Back sends no request and shows no error on the empty form, and Forward reaches the confirmation again", async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await payNow(p);
    await p.goBack({ waitUntil: "load" });
    await p.waitForFunction(() => document.getElementById("booked").classList.contains("is-on"));
    const n = await p.evaluate(() => history.length);
    const sent = posts(p);
    await p.goBack();
    await p.waitForTimeout(1500);
    assert.deepEqual([sent.length, await p.isVisible("#e-from"), await p.getAttribute("#book-form", "data-step"), await p.evaluate(() => history.length)], [0, false, "search", n]);
    await p.goForward();
    await p.waitForTimeout(800);
    await Promise.all([p.waitForURL(/\/booking-confirmed/), p.goForward()]);
    await p.close();
  });
  await check("B171 the confirmation shows the return flight, describes a return pickup at an airport, offers the flight prompt while a return flight is missing, and by the hour from an airport says where to meet before the hourly text", async () => {
    const p = await open(ctx, P, "/rates");
    const ret = { trip_type: "one", from_text: "350 5th Ave, New York, NY 10118", from_id: "", to_text: "John F. Kennedy (JFK), Terminal 4", to_id: "jfk-t4", date: DATE, time: "12:40", return: "1", return_date: RDATE, return_time: "18:00", passengers: "1", class: "suv" };
    const back = "Your driver comes to the pickup address. You get 15 minutes of free waiting from the pickup time. On the return, once you have your bags, your driver calls or messages you with the exact spot.";
    for (const [rf, rows, prompt] of [["EK 201", ["When", "Return", "Return flight", "Car"], false], ["", ["When", "Return", "Car"], true]]) {
      await payStaged(p, { ...ret, return_flight: rf }, true);
      assert.deepEqual(await p.$$eval("#cf-rows dt", (d) => d.map((x) => x.textContent)), rows, rf || "no return flight");
      if (rf) assert.equal(await p.evaluate(() => [...document.querySelectorAll("#cf-rows dt")].find((d) => d.textContent === "Return flight").nextElementSibling.textContent), "EK 201");
      assert.deepEqual([await p.textContent("#cf-day span"), await p.isVisible("#cf-fl")], [rf ? back.replace(" On the return,", " We track your return flight. On the return,") : back, prompt], rf || "no return flight");
    }
    await payStaged(p, { trip_type: "hour", from_text: "John F. Kennedy (JFK), Terminal 4", from_id: "jfk-t4", date: DATE, time: "12:40", hours: "3", passengers: "1", class: "suv", vehicle: "suv-suburban", meet: "1" });
    assert.deepEqual([await p.textContent("#cf-day span"), await p.isVisible("#cf-fl")], ["Your driver waits inside the terminal with a name sign. The same car and driver stay with you for the hours you booked. If your day might run long, message us an hour ahead so we can keep the car for you.", true]);
    await p.close();
  });
  await check("B172 a note typed on the vehicle step opens the notes field in step 3", async () => {
    const p = await open(ctx, P, "/rates");
    await staged(p, { trip_type: "hour", from_text: "350 5th Ave, New York, NY 10118", from_id: "", date: DATE, time: "12:40", hours: "3", passengers: "4", class: "first" });
    await p.waitForSelector("#bk-qnotes", { state: "visible" });
    await p.fill("#bk-qnotes", "Two booster seats for kids aged 5 and 7");
    await p.click('label[for="bk-c-suv"]');
    await priced(p);
    await next(p);
    assert.deepEqual(await p.evaluate(() => [document.getElementById("bk-notes").value, document.getElementById("bk-notes").getClientRects().length > 0, document.getElementById("bk-notes-add").getClientRects().length > 0]), ["Two booster seats for kids aged 5 and 7", true, false]);
    await p.close();
  });
  const tctx = await context(P, { hasTouch: true, isMobile: true, reducedMotion: "no-preference" });
  await check("B173 on a phone, turning it sideways and back with the calendar open keeps the calendar open", async () => {
    const p = await open(tctx, P, "/book");
    await place(p, "from", "jfk", "John F. Kennedy (JFK)");
    await place(p, "to", "350 5th Ave, New York, NY 10118");
    const open1 = () => p.evaluate(() => { const k = document.getElementById("bk-cal"); return !k.hidden && k.getClientRects().length > 0; });
    if (!(await open1())) await p.tap("#bk-date-btn");
    await p.waitForTimeout(900);
    assert.ok(await open1(), "open in portrait");
    await p.setViewportSize({ width: 844, height: 390 });
    await p.waitForTimeout(1500);
    assert.ok(await open1(), "open sideways");
    await p.setViewportSize({ width: 390, height: 844 });
    await p.waitForTimeout(1500);
    assert.ok(await open1(), "open after turning back");
    await p.close();
  });
  await tctx.close();
  await check("B174 the email hint stays quiet for live Microsoft domains such as hotmail.ca and still offers a fix for a typo", async () => {
    const p = await open(ctx, P, "/rates");
    await staged(p, JFK_TRIP, { hash: "#details" });
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "details" && typeof he === "function");
    for (const dom of ["hotmail.ca", "hotmail.cl", "hotmail.no", "outlook.cl", "outlook.cz", "hotmial.com"]) {
      await p.fill("#bk-email", `jo@${dom}`);
      await p.focus("#bk-phone");
      await p.waitForTimeout(500);
      if (dom === "hotmial.com") assert.deepEqual([await p.isVisible("#bk-email-s"), await p.textContent("#bk-email-s")], [true, "Did you mean jo@hotmail.com? Use hotmail.com"]);
      else assert.equal(await p.isVisible("#bk-email-s"), false, dom);
    }
    await p.close();
  });
  await check("B175 with four picked places whose tickets have the larger size, the page still asks for the route preview, up to a 3072 byte body", async () => {
    const p = await open(ctx, P, "/book");
    const r = await p.evaluate(() => { const t = "v1." + "a".repeat(550); for (const k of EN) C[k].t.value = t; ns = 2; MP = 1; const o = ro(); return [!!o, JSON.stringify(o || {}).length]; });
    assert.ok(r[0] && r[1] > 1024 && r[1] < 3073, JSON.stringify(r));
    await p.close();
  });
  await check("B176 after Book the return trip, a reload keeps the return notice and the times up to the first pickup stay disabled", async () => {
    const p = await open(ctx, P, "/rates");
    await p.evaluate((d) => sessionStorage.setItem("nlr-book", JSON.stringify({ v: 1, fields: { trip_type: "one", from_text: "350 5th Ave, New York, NY 10118", from_id: "", to_text: "John F. Kennedy (JFK), Terminal 4", to_id: "jfk-t4", date: d, time: "", passengers: "1", class: "suv" }, stops: 0, return: false, step: "search", ret: { d, t: "14:00" } })), DATE);
    await p.goto(`${P.base}/book#trip`, { waitUntil: "load" });
    const state = () => p.evaluate(() => [document.getElementById("retnote").classList.contains("is-on"), ["13:50", "14:00", "14:10"].map((v) => document.querySelector(`#bk-time option[value="${v}"]`).disabled)]);
    assert.deepEqual(await state(), [true, [true, true, false]]);
    await p.waitForTimeout(500);
    await p.reload({ waitUntil: "load" });
    assert.deepEqual(await state(), [true, [true, true, false]], "after a reload");
    await staged(p, JFK_TRIP, { hash: "#trip" });
    await p.click("#bk-date-btn");
    await p.waitForSelector(`#bk-cal [data-day="${DATE}"]`);
    assert.equal(await p.evaluate(() => document.getElementById("retnote").classList.contains("is-on")), false, "a trip restored without the return guard");
    await p.close();
  });
  await check("B177 if the move to the payment page is stopped, Continue to payment in the tip dialog recovers 8 s later with a new nonce and the choice kept, and pays on the next press", async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    await next(p);
    await priced(p);
    await details(p);
    await p.route(/\/booking-confirmed\?session_id=cs_mock_/, (r) => r.fulfill({ status: 204, body: "" }));
    const sent = posts(p);
    await payTip(p);
    await p.waitForFunction(() => document.getElementById("bk-submit").getAttribute("aria-busy") === "true" && document.getElementById("bk-tipd-go").getAttribute("aria-busy") === "true");
    await p.waitForFunction(() => !document.getElementById("bk-submit").hasAttribute("aria-busy") && !document.getElementById("bk-tipd-go").hasAttribute("aria-busy"), null, { timeout: 15000 });
    assert.ok(await p.inputValue("#bk-nonce"));
    assert.deepEqual([await p.evaluate(() => document.getElementById("bk-tipd").open), await p.isChecked("#bk-t-0")], [true, true], "the dialog stays open with the choice for the next press");
    await p.unroute(/\/booking-confirmed\?session_id=cs_mock_/);
    await Promise.all([p.waitForURL(/\/booking-confirmed/), p.click("#bk-tipd-go")]);
    assert.equal(sent.filter((x) => x.action === "pay").length, 2);
    await p.close();
  });
  const PAY2 = /\/assets\/pay2\.[A-Za-z0-9_-]+\.js$/;
  const toDetails = async (p, d) => {
    await p.waitForFunction(() => P2 === -1, null, { timeout: 6000 });
    await place(p, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await place(p, "to", "350 5th Ave, New York, NY 10118");
    await p.fill("#bk-date", DATE);
    await setTime(p, "12:40");
    await view(p);
    await priced(p);
    await next(p);
    await details(p, d);
  };
  const pctx = await context(P);
  await pctx.route(PAY2, (r) => r.abort());
  const posted = (p) => Promise.all([p.waitForResponse((r) => r.url().endsWith("/api/book") && r.request().method() === "POST"), payTip(p)]).then(() => p.waitForLoadState("load"));
  await check("B178 when the second booking script fails, a server answer on a detail opens step 3 with the trip and the message on its field, focus on it, and the message goes once the field changes", async () => {
    const p = await open(pctx, P, "/book");
    await toDetails(p, { ...ME, phone: "555 1234" });
    await posted(p);
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "details" && document.activeElement.id === "bk-phone", null, { timeout: 6000 });
    assert.deepEqual(await p.evaluate(() => [location.hash, document.getElementById("bk-from").value, getComputedStyle(document.getElementById("e-phone")).display !== "none", document.getElementById("bk-phone").getAttribute("aria-invalid")]), ["#details", "JFK Terminal 4", true, "true"]);
    await p.fill("#bk-phone", ME.phone);
    await p.waitForFunction(() => getComputedStyle(document.getElementById("e-phone")).display === "none");
    await p.close();
  });
  await check("B179 when the second booking script fails, a request block answer opens the vehicle step again with the trip, and the block does not stay once a price comes back", async () => {
    const p = await open(pctx, P, "/book");
    await toDetails(p);
    await p.route("**/api/book", (r) => (r.request().method() === "POST" && !/json/.test(r.request().headers()["content-type"] || "") ? r.fulfill({ status: 303, headers: { location: "/book#q-paused" }, body: "" }) : r.continue()));
    await posted(p);
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options", null, { timeout: 6000 });
    await priced(p);
    assert.deepEqual(await p.evaluate(() => [location.hash, document.getElementById("bk-from").value, getComputedStyle(document.getElementById("q-paused")).display, getComputedStyle(document.getElementById("quote")).display]), ["#options", "JFK Terminal 4", "none", "none"]);
    await p.unroute("**/api/book");
    await p.close();
  });
  await pctx.close();
  await check("B180 a chosen time that a date change makes unavailable, here 1:30 AM moved onto the night the clocks change, is cleared on both time lists, and Book your ride asks for the pickup time", async () => {
    const at = new Date(nyAt("2026-10-29", "10:00:00"));
    const p = await openAt(ctx, P, "/book", at);
    await trip(p, { date: "2026-10-31", time: "01:30" });
    await pickDate(p, "#bk-date-btn", "2026-11-01");
    assert.deepEqual(await p.evaluate(() => [document.getElementById("bk-time").value, document.getElementById("bk-time-btn").textContent.trim()]), ["", "Select a time"]);
    const sent = posts(p);
    await p.click("#bk-view");
    await p.waitForSelector("#e-time", { state: "visible" });
    assert.deepEqual([await p.getAttribute("#book-form", "data-step"), sent.length], ["search", 0]);
    await p.close();
    const q = await openAt(ctx, P, "/book", at);
    await trip(q, { date: "2026-10-31", time: "22:00" });
    await addReturn(q);
    await pickDate(q, "#bk-rdate-btn", "2026-11-02");
    await setTime(q, "01:30", "#bk-rtime");
    await pickDate(q, "#bk-rdate-btn", "2026-11-01");
    assert.deepEqual(await q.evaluate(() => [document.getElementById("bk-rtime").value, document.getElementById("bk-rtime-btn").textContent.trim()]), ["", "Select a time"]);
    await q.close();
  });
  await ctx.close();
  await nojs.close();
  const wctx = await context(P, { viewport: { width: 1440, height: 900 } });
  await wctx.addInitScript(() => {
    window.__shows = 0;
    const s = HTMLElement.prototype.showPopover;
    if (s) HTMLElement.prototype.showPopover = function (...a) { window.__shows++; return s.apply(this, a); };
  });
  await check("B181 at 1440, changes elsewhere in the form, like the map adding tiles, leave an open place list in place instead of showing it again", async () => {
    const p = await open(wctx, P, "/book");
    await type(p, "to", "350");
    await p.waitForFunction(() => !document.getElementById("bk-to-pop").hidden);
    await p.waitForTimeout(400);
    const n = await p.evaluate(() => window.__shows);
    for (let i = 0; i < 3; i++) {
      await p.evaluate(() => { const m = document.getElementById("bk-map"), i = m.querySelector("i"); i ? i.remove() : m.append(document.createElement("i")); });
      await p.waitForTimeout(120);
    }
    assert.deepEqual([await p.evaluate(() => window.__shows), await p.isVisible("#bk-to-pop")], [n, true]);
    await p.close();
  });
  await wctx.close();
  const fx = ENGINES.find(([n]) => n === "firefox");
  if (fx) await check("B182 firefox: Back from the confirmation shows This trip is booked with the place and flight fields empty, so Book your ride cannot price the paid trip again", async () => {
    const c = await engineContext(fx[1], P, { viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    const p = await c.newPage();
    p.setDefaultTimeout(15000);
    await p.goto(`${P.base}/book`, { waitUntil: "load" });
    await trip(p);
    await payNow(p);
    await p.goBack({ waitUntil: "load" });
    await p.waitForFunction(() => document.getElementById("booked").classList.contains("is-on"));
    assert.deepEqual(await p.evaluate(() => ["bk-from", "bk-to", "bk-dflight"].map((i) => document.getElementById(i).value)), ["", "", ""]);
    await c.close();
  });
}

{
  const { signTicket, TICKET_TTL } = await api("_ticket.mjs");
  const ID = "mock-west350";
  const LABEL = "350 5th Ave, New York, NY";
  const keep = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  for (const k of ENV_KEYS) delete process.env[k];
  process.env.GOOGLE_MOCK = "true";
  const ticket = signTicket(ID, "outside", LABEL, Date.now(), 0, "NJ");
  const aged = signTicket(ID, "outside", LABEL, Date.now() - (TICKET_TTL + 3600) * 1000, 0, "NJ");
  for (const k of ENV_KEYS) keep[k] === undefined ? delete process.env[k] : (process.env[k] = keep[k]);
  const ride = (cls) => {
    if (AIN(cls)) return allIn(cls, 168, ["NJ", "NY"]);
    const r = DISTANCE_RATES[rateKey(cls)];
    const fare = Math.max(AIRPORT_FARES[rateKey(cls)].jfk, r.minimum, r.base + Math.round((168 * r.mile) / 10) + 43 * r.minute);
    return { fare, fee: percentCents(fare, FEE_PERCENT) };
  };
  const total = (cls) => { const x = ride(cls); return x.fare + x.fee; };
  for (const [width, height, path] of [[390, 844, "/book"], [1440, 900, "/book"], [390, 844, "/"]]) {
    const ctx = await context(G, { viewport: { width, height } });
    await check(`B183 at ${width} on ${path} a Google suggestion labeled 350 5th Ave, New York, NY whose place is outside New York City is priced where the place is: See prices waits for the pick that is still answering, so the options request carries its ticket and the cards show the airport fare or the distance and time fare, never the Manhattan rate of the label`, async () => {
      assert.ok(ticket, "a mock ticket");
      const p = await open(ctx, G, path);
      const w = watch(p);
      let answered = 0;
      await p.route("**/api/places", async (r) => {
        const body = JSON.parse(r.request().postData());
        if (body.action === "suggest" && body.input.startsWith("350 5th")) {
          const res = await r.fetch();
          const j = await res.json();
          return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...j, kind: "ok", google: true, items: [{ id: ID, main: "350 5th Ave", secondary: "New York, NY, USA", types: ["street_address"], mainMatches: [[0, 11]], proof: "A".repeat(43) }] }) });
        }
        if (body.action === "pick" && body.id === ID) {
          await new Promise((z) => setTimeout(z, 1500));
          answered = Date.now();
          return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ kind: "ok", zone: "outside", area: "Outside New York City", airport: false, ticket, map: true }) });
        }
        return r.continue();
      });
      await place(p, "to", "jfk", "John F. Kennedy (JFK)");
      await pickDate(p, "#bk-date-btn", DATE);
      await setTime(p, "14:00");
      await type(p, "from", "350 5th Ave");
      await p.click('#bk-from-list [role=option][data-kind="google"]');
      assert.equal(await p.inputValue("#bk-from"), LABEL);
      if (path === "/book") await view(p);
      else {
        await Promise.all([p.waitForURL(/\/book#options$/), p.click("#bk-view")]);
        await p.waitForFunction(() => !document.getElementById("bk-wait").textContent.startsWith("Finding") && !/^(|\.\.\.)$/.test(document.getElementById("bk-p-suv").textContent));
      }
      await priced(p);
      const want = DIST_CARDS(total);
      assert.ok(!want.includes(JFK_CARDS[0]));
      assert.deepEqual(await cards(p), want);
      assert.ok(w.options.length > 0 && w.options.every((b) => b.from_text === LABEL && b.from_ticket === ticket), JSON.stringify(w.options.map((b) => [b.from_text, (b.from_ticket || "").slice(0, 12)])));
      assert.ok(answered > 0, "the pick answered");
      const suv = ride("suv");
      assert.deepEqual(await panel(p), { lines: [["Fare", cash(suv.fare)], [L_FEES, cash(suv.fee)]], total: cash(total("suv")), notes: ALL_IN_AIRPORT });
      await routed(p);
      assert.equal(await p.textContent("#bk-route-n"), DRIVE_N);
      await settle(p, 600);
      assert.deepEqual(await cards(p), want, "the cards keep the price of the picked place");
      assert.deepEqual([p.errors, p.failed], [[], []]);
      await p.close();
    });
    await ctx.close();
  }
  const placesRoute = (p, hold) => p.route("**/api/places", async (r) => {
    const body = JSON.parse(r.request().postData());
    if (body.action === "suggest" && body.input.startsWith("350 5th")) {
      const res = await r.fetch();
      const j = await res.json();
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...j, kind: "ok", google: true, items: [{ id: ID, main: "350 5th Ave", secondary: "New York, NY, USA", types: ["street_address"], mainMatches: [[0, 11]], proof: "A".repeat(43) }] }) });
    }
    if (body.action === "pick" && body.id === ID) {
      await hold();
      p.answered = Date.now();
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ kind: "ok", zone: "outside", area: "Outside New York City", airport: false, ticket, map: true }) }).catch(() => 0);
    }
    return r.continue();
  });
  const want = DIST_CARDS(total);
  const outside = () => { const suv = ride("suv"); return { lines: [["Fare", cash(suv.fare)], [L_FEES, cash(suv.fee)]], total: cash(total("suv")), notes: ALL_IN_AIRPORT }; };
  for (const [width, height, path] of [[390, 844, "/book"], [1440, 900, "/book"], [390, 844, "/"]]) {
    const ctx = await context(G, { viewport: { width, height } });
    await check(`B184 at ${width} on ${path} the same Google suggestion picked last as the drop-off, with JFK as the pickup, is priced where the place is: the price waits for the drop-off pick, so every options request carries its ticket and the cards never show the Manhattan rate of the label`, async () => {
      const p = await open(ctx, G, path);
      const w = watch(p);
      p.answered = 0;
      await placesRoute(p, () => new Promise((z) => setTimeout(z, 1500)));
      await place(p, "from", "jfk", "John F. Kennedy (JFK)");
      await pickDate(p, "#bk-date-btn", DATE);
      await setTime(p, "14:00");
      await type(p, "to", "350 5th Ave");
      await p.click('#bk-to-list [role=option][data-kind="google"]');
      assert.equal(await p.inputValue("#bk-to"), LABEL);
      if (path === "/book") await view(p);
      else {
        await Promise.all([p.waitForURL(/\/book#options$/), p.click("#bk-view")]);
        await p.waitForFunction(() => !document.getElementById("bk-wait").textContent.startsWith("Finding") && !/^(|\.\.\.)$/.test(document.getElementById("bk-p-suv").textContent));
      }
      await priced(p);
      assert.ok(!want.includes(JFK_CARDS[0]));
      assert.deepEqual(await cards(p), want);
      assert.ok(w.options.length > 0 && w.options.every((b) => b.to_text === LABEL && b.to_ticket === ticket), JSON.stringify(w.options.map((b) => [b.to_text, (b.to_ticket || "").slice(0, 12)])));
      assert.ok(p.answered > 0, "the pick answered");
      assert.deepEqual(await panel(p), outside());
      await routed(p);
      assert.equal(await p.textContent("#bk-route-n"), DRIVE_N);
      await settle(p, 600);
      assert.deepEqual(await cards(p), want, "the cards keep the price of the picked place");
      assert.deepEqual([p.errors, p.failed], [[], []]);
      await p.close();
    });
    await ctx.close();
  }
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const ctx = await context(G, { viewport: { width, height } });
    await check(`B185 at ${width} on /book a Google pick that is still answering holds the price until it answers and not the page: Book your ride opens the vehicle step at once with the price placeholders and Finding prices…, nothing on the page moves, three presses send no options request while the pick is held, also past 3 s, so the label is never priced without its ticket, and one options request with the ticket once it answers`, async () => {
      const p = await open(ctx, G, "/book");
      const w = watch(p);
      let release;
      const held = new Promise((z) => (release = z));
      p.answered = 0;
      await placesRoute(p, () => held);
      try {
        await place(p, "to", "jfk", "John F. Kennedy (JFK)");
        await pickDate(p, "#bk-date-btn", DATE);
        await setTime(p, "14:00");
        await type(p, "from", "350 5th Ave");
        await p.click('#bk-from-list [role=option][data-kind="google"]');
        await settle(p, 600);
        await p.evaluate(() => ((window.__cls = 0), (window.__shifts = [])));
        const t0 = Date.now();
        await p.click("#bk-view");
        await p.evaluate(() => [0, 1].map(() => document.getElementById("bk-view").click()));
        await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options", null, { timeout: 2500 });
        const open1 = Date.now() - t0;
        assert.ok(open1 < 2500, `the vehicle step opened after ${open1} ms`);
        await p.waitForFunction(() => document.getElementById("bk-wait").textContent === "Finding prices…");
        const sk = await cards(p);
        assert.ok(sk.every((c) => c.startsWith("...")), `price placeholders while the pick is held: ${JSON.stringify(sk)}`);
        assert.deepEqual([w.options, w.route, p.answered, await p.getAttribute("#bk-view", "aria-busy")], [[], [], 0, null], "no request while the pick is held");
        await p.waitForTimeout(Math.max(0, 4000 - (Date.now() - t0)));
        assert.deepEqual([w.options, w.route, p.answered, await p.textContent("#bk-wait"), (await cards(p)).every((c) => c.startsWith("..."))], [[], [], 0, "Finding prices…", true], "still no request past 3 s while the pick is held");
        assert.deepEqual(await cls(p), [0, []], "the vehicle step opened with the press and nothing moved while the pick was held");
        release();
        await p.waitForFunction((t) => document.getElementById("bk-from-ticket").value === t, ticket);
        await priced(p);
        assert.deepEqual(w.options.map((b) => [b.from_text, b.from_ticket === ticket]), [[LABEL, true]], "three presses, one options request, with the ticket");
        assert.deepEqual(await cards(p), want);
        assert.deepEqual(await panel(p), outside());
        await routed(p);
        assert.equal(await p.textContent("#bk-route-n"), DRIVE_N);
        assert.equal(await p.getAttribute("#book-form", "data-step"), "options");
        assert.deepEqual([p.errors, p.failed], [[], []]);
      } finally {
        release();
      }
      await p.close();
    });
    await ctx.close();
  }
  {
    const ctx = await context(G, { viewport: { width: 390, height: 844 } });
    await check("B185 at 390 on / a Google pick that is still answering holds Book your ride until it answers: the button shows its busy state and the status reads Finding prices… meanwhile, also past 3 s, three presses send one hand-off, and it goes to /book#options once the pick has answered, where the price carries the ticket", async () => {
      const p = await open(ctx, G, "/");
      const w = watch(p);
      let release;
      const held = new Promise((z) => (release = z));
      p.answered = 0;
      await placesRoute(p, () => held);
      await place(p, "to", "jfk", "John F. Kennedy (JFK)");
      await pickDate(p, "#bk-date-btn", DATE);
      await setTime(p, "14:00");
      await type(p, "from", "350 5th Ave");
      await p.click('#bk-from-list [role=option][data-kind="google"]');
      const busy = () => p.evaluate(() => [document.getElementById("book-form").dataset.step, document.getElementById("bk-view").getAttribute("aria-busy"), document.getElementById("bk-status").textContent]);
      const t0 = Date.now();
      await p.click("#bk-view");
      assert.deepEqual(await busy(), ["search", "true", "Finding prices…"]);
      await p.click("#bk-view");
      await p.click("#bk-view");
      try {
        await p.waitForTimeout(Math.max(0, 4000 - (Date.now() - t0)));
        assert.deepEqual([new URL(p.url()).pathname, await busy(), p.answered], ["/", ["search", "true", "Finding prices…"], 0], "no hand-off while the pick is held, also past 3 s");
        release();
        await p.waitForURL(/\/book#options$/, { timeout: 12000 });
        assert.ok(p.answered > 0, "the hand-off waited for the pick");
        await p.waitForFunction(() => !document.getElementById("bk-wait").textContent.startsWith("Finding") && !/^(|\.\.\.)$/.test(document.getElementById("bk-p-suv").textContent));
        await priced(p);
        assert.deepEqual(await cards(p), want);
        assert.ok(w.options.length > 0 && w.options.every((b) => b.from_text === LABEL && b.from_ticket === ticket), JSON.stringify(w.options.map((b) => [b.from_text, (b.from_ticket || "").slice(0, 12)])));
        assert.deepEqual([p.errors, p.failed], [[], []]);
      } finally {
        release();
      }
      await p.close();
    });
    await ctx.close();
  }
  {
    const ctx = await context(G, { viewport: { width: 390, height: 844 } });
    await check("B185 on /book a pick still answering on a drop-off that the trip no longer uses, here after a switch to By the hour, and a pick on a pickup that was cleared and then chosen from the airport list without typing, do not hold the price", async () => {
      const p = await open(ctx, G, "/book");
      const w = watch(p);
      let release;
      const held = new Promise((z) => (release = z));
      await placesRoute(p, () => held);
      try {
        await type(p, "to", "350 5th Ave");
        await p.click('#bk-to-list [role=option][data-kind="google"]');
        await type(p, "from", "350 5th Ave");
        await p.click('#bk-from-list [role=option][data-kind="google"]');
        await p.click("#bk-from-x");
        await p.click('#bk-from-list [role=option][aria-label="JFK, John F. Kennedy"]');
        assert.equal(await p.inputValue("#bk-from-id"), "jfk");
        await p.click('label[for="bk-hour"]');
        await pickDate(p, "#bk-date-btn", DATE);
        await setTime(p, "14:00");
        const t0 = Date.now();
        await p.click("#bk-view");
        await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options", null, { timeout: 12000 });
        await priced(p);
        const dt = Date.now() - t0;
        assert.ok(dt < 2500, `the price came after ${dt} ms`);
        assert.deepEqual(w.options.map((b) => [b.trip_type, b.from_id]), [["hour", "jfk"]]);
        assert.deepEqual(p.errors, []);
      } finally {
        release();
      }
      await p.close();
    });
    await ctx.close();
  }
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const ctx = await context(G, { viewport: { width, height } });
    await check(`B188 at ${width} on /book Book and pay online pressed while the price still waits for a Google pick is kept: the pick that answers asks for the price with its ticket, and step 3 then opens by itself with the total of the picked place`, async () => {
      const p = await open(ctx, G, "/book");
      const w = watch(p);
      let release;
      const held = new Promise((z) => (release = z));
      p.answered = 0;
      await placesRoute(p, () => held);
      try {
        await place(p, "to", "jfk", "John F. Kennedy (JFK)");
        await pickDate(p, "#bk-date-btn", DATE);
        await setTime(p, "14:00");
        await type(p, "from", "350 5th Ave");
        await p.click('#bk-from-list [role=option][data-kind="google"]');
        await p.click("#bk-view");
        await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options" && document.getElementById("bk-wait").textContent === "Finding prices…");
        await p.click("#bk-next");
        assert.deepEqual(await p.evaluate(() => [document.getElementById("book-form").dataset.step, document.getElementById("bk-next").getAttribute("aria-busy")]), ["options", "true"], "the press waits for the price");
        assert.deepEqual([w.options, p.answered], [[], 0], "no request while the pick is held");
        release();
        await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "details", null, { timeout: 8000 });
        await priced(p);
        assert.ok(p.answered > 0, "the pick answered");
        assert.deepEqual(w.options.map((b) => [b.from_text, b.from_ticket === ticket]), [[LABEL, true]], "one options request, with the ticket");
        assert.deepEqual(w.route, [], "no route request for the label, the route of the picked place comes with its price");
        assert.deepEqual(await panel(p), outside());
        assert.deepEqual(p.errors, []);
      } finally {
        release();
      }
      await p.close();
    });
    await ctx.close();
  }
  for (const [width, height] of [[390, 844], [1440, 900]]) {
    const ctx = await context(G, { viewport: { width, height } });
    await check(`B215 at ${width} on /book back from Stripe after the ticket of the Google pick has expired and Place Details no longer answers for it, the trip goes to the dispatch request for the pickup and is never priced at the Manhattan rate of the label`, async () => {
      const p = await open(ctx, G, "/book");
      const w = watch(p);
      await placesRoute(p, () => 0);
      await place(p, "to", "jfk", "John F. Kennedy (JFK)");
      await pickDate(p, "#bk-date-btn", DATE);
      await setTime(p, "14:00");
      await type(p, "from", "350 5th Ave");
      await p.click('#bk-from-list [role=option][data-kind="google"]');
      await view(p);
      await priced(p);
      assert.deepEqual(await cards(p), want);
      await next(p);
      await details(p);
      await settle(p, 400);
      await p.goto(`${G.base}/rates`, { waitUntil: "load" });
      await p.evaluate((t) => { const b = JSON.parse(sessionStorage.getItem("nlr-book")); b.fields.from_ticket = t; sessionStorage.setItem("nlr-book", JSON.stringify(b)); }, aged);
      w.options.length = 0;
      await p.goto(`${G.base}/book#resume`, { waitUntil: "load" });
      await p.waitForSelector("#q-unplaced", { state: "visible" });
      await settle(p, 600);
      assert.deepEqual(await p.evaluate(() => [document.getElementById("book-form").dataset.step, document.getElementById("bk-from").value, document.querySelector("#q-unplaced p").textContent, document.getElementById("price").hidden, document.getElementById("bk-submit").getClientRects().length, document.getElementById("q-wa").getClientRects().length > 0]), ["details", LABEL, REASONS.unplaced.google, true, 0, true]);
      assert.ok((await cards(p)).every((c) => !/\d/.test(c)), "no class card shows a price");
      assert.ok(!(await cards(p)).some((c) => JFK_CARDS.includes(c)), "never the Manhattan rate of the label");
      assert.deepEqual(w.options.map((b) => [b.from_text, b.from_ticket === aged]), [[LABEL, true]], "one options request, with the saved ticket");
      assert.deepEqual([p.errors, p.failed], [[], []]);
      await p.close();
    });
    await ctx.close();
  }
}

{
  const back = "Your driver comes to the pickup address. You get 15 minutes of free waiting from the pickup time. On the return, once you have your bags, your driver calls or messages you with the exact spot.";
  const ctx = await context(G, { viewport: { width: 1440, height: 900 } });
  await ctx.route("https://checkout.stripe.com/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>Stripe</title><p>Stripe stub</p>" }));
  await check("B186 Back from the Stripe page and Forward again keep the zones and price lines saved at payment, so the confirmation still describes the return pickup at a typed airport and offers the flight prompt, and a trip saved without the return zone falls back to its saved zones", async () => {
    const p = await open(ctx, G, "/book");
    await type(p, "from", "edition");
    await p.click('#bk-from-list [role=option][data-kind="google"]');
    await p.waitForFunction(() => document.getElementById("bk-from-ticket").value);
    await type(p, "to", "Terminal 4, JFK Airport, Queens, NY");
    await p.waitForFunction(() => (document.querySelector('#bk-to-list [data-kind="typed"] .bk-opt__area') || {}).textContent === "JFK");
    await p.keyboard.press("Escape");
    await pickDate(p, "#bk-date-btn", nyDate(4));
    await setTime(p, "09:00");
    await addReturn(p);
    await pickDate(p, "#bk-rdate-btn", nyDate(7));
    await setTime(p, "15:00", "#bk-rtime");
    await view(p);
    await priced(p);
    await next(p);
    await priced(p);
    await details(p);
    let sid = "";
    await p.route("**/api/book", async (r) => {
      const body = JSON.parse(r.request().postData() || "{}");
      if (body.action !== "pay") return r.continue();
      const res = await r.fetch();
      const j = await res.json();
      sid = (j.url.match(/cs_mock_[A-Za-z0-9]+/) || [""])[0];
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...j, url: `https://checkout.stripe.com/c/pay/${sid}` }) });
    });
    await Promise.all([p.waitForURL(/^https:\/\/checkout\.stripe\.com\//), payTip(p)]);
    assert.match(sid, /^cs_mock_/);
    await p.goBack({ waitUntil: "load" });
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
    await settle(p, 1000);
    const saved = await p.evaluate(() => JSON.parse(sessionStorage.getItem("nlr-book")));
    assert.deepEqual([saved.sid, saved.zf, saved.zt, Array.isArray(saved.ln) && saved.ln.includes("Fare")], [sid, "manhattan", "jfk", true]);
    await p.goForward({ waitUntil: "load" });
    assert.match(p.url(), /^https:\/\/checkout\.stripe\.com\//);
    await p.goto(`${G.base}/booking-confirmed?session_id=${sid}`, { waitUntil: "load" });
    await p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
    assert.deepEqual([await p.textContent("#cf-day span"), await p.isVisible("#cf-fl")], [back, true]);
    assert.deepEqual(p.errors, []);
    await p.close();
    const q = await open(ctx, G, "/rates");
    const { zf, zt, ...old } = saved;
    await q.evaluate((b) => sessionStorage.setItem("nlr-book", JSON.stringify(b)), old);
    await q.goto(`${G.base}/booking-confirmed?session_id=${sid}`, { waitUntil: "load" });
    await q.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
    assert.deepEqual([await q.textContent("#cf-day span"), await q.isVisible("#cf-fl")], [back, true], "the saved zones give the return pickup");
    assert.deepEqual(q.errors, []);
    await q.close();
  });
  await ctx.close();
}

{
  const PAY2 = /\/assets\/pay2\.[A-Za-z0-9_-]+\.js$/;
  const ctx = await context(P);
  await ctx.route(PAY2, (r) => r.abort());
  await check("B187 when the second booking script fails and the payment comes back as /book#q-error, the vehicle step opens with the trip, the payment error, the email and WhatsApp links and no pay button, and Try again asks for the price again without the missing script", async () => {
    const p = await open(ctx, P, "/book");
    await p.waitForFunction(() => P2 === -1, null, { timeout: 6000 });
    await place(p, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await place(p, "to", "350 5th Ave, New York, NY 10118");
    await p.fill("#bk-date", DATE);
    await setTime(p, "12:40");
    await view(p);
    await priced(p);
    await next(p);
    await details(p);
    await p.route("**/api/book", (r) => (r.request().method() === "POST" && !/json/.test(r.request().headers()["content-type"] || "") ? r.fulfill({ status: 303, headers: { location: "/book#q-error" }, body: "" }) : r.continue()));
    await Promise.all([p.waitForResponse((r) => r.url().endsWith("/api/book") && r.request().method() === "POST"), payTip(p)]);
    await p.waitForLoadState("load");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options" && document.getElementById("q-error").classList.contains("is-on"), null, { timeout: 8000 });
    const seen = (ids) => p.evaluate((x) => x.map((i) => document.getElementById(i).getClientRects().length > 0), ids);
    assert.deepEqual(await p.evaluate(() => [location.hash, document.getElementById("bk-from").value, document.getElementById("bk-status").textContent, document.getElementById("bk-bar-q").textContent]), ["#options", "JFK Terminal 4", "Online payment isn't available right now. Send us the trip and we'll reply with a payment link.", "Payment didn't open"]);
    assert.deepEqual(await seen(["q-error", "q-mail", "q-wa", "q-retry", "bk-next"]), [true, true, true, true, false]);
    assert.match(await p.getAttribute("#q-mail", "href"), /^mailto:/);
    await p.unroute("**/api/book");
    await p.click("#q-retry");
    await priced(p);
    assert.deepEqual(await seen(["q-error", "bk-next"]), [false, true]);
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await check("B189 when the second booking script fails and a tip the server cannot take comes back as /book#e-tip_amount, the payment step opens the tip dialog with Custom amount, the amount, its message, the status line and focus on the amount, and a whole dollar amount clears the message", async () => {
    const p = await open(ctx, P, "/book");
    await p.waitForFunction(() => P2 === -1, null, { timeout: 6000 });
    await place(p, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await place(p, "to", "350 5th Ave, New York, NY 10118");
    await p.fill("#bk-date", DATE);
    await setTime(p, "12:40");
    await view(p);
    await priced(p);
    await next(p);
    await details(p);
    await p.click("#bk-submit");
    await p.waitForSelector("#bk-tipd[open]");
    await p.check("#bk-t-custom");
    await p.fill("#bk-tipamt", "999999");
    await p.click("#bk-tipd-go");
    await p.waitForFunction(() => document.getElementById("bk-tipamt-h").textContent.startsWith("That's more"));
    const answer = p.waitForResponse((r) => r.url().endsWith("/api/book") && r.request().method() === "POST");
    await p.click("#bk-tipd-go");
    assert.equal((await answer).headers().location, "/book#e-tip_amount", "the total over the Stripe maximum is refused by the server");
    await p.waitForLoadState("load");
    await p.waitForFunction(() => document.getElementById("bk-tipd").open && document.getElementById("e-tip_amount").getClientRects().length > 0, null, { timeout: 8000 });
    assert.deepEqual(await p.evaluate(() => [location.hash, document.getElementById("book-form").dataset.step, (document.querySelector("[name=tip]:checked") || {}).value, document.getElementById("bk-tipamt").value, document.getElementById("bk-tipamt").getAttribute("aria-invalid"), document.getElementById("bk-tipd-s").textContent === document.getElementById("e-tip_amount").textContent, document.activeElement.id]), ["#details", "details", "custom", "999999", "true", true, "bk-tipamt"]);
    await p.fill("#bk-tipamt", "20");
    await p.click("#bk-tipd-h");
    await p.waitForFunction(() => !document.getElementById("e-tip_amount").getClientRects().length && !document.getElementById("bk-tipamt").getAttribute("aria-invalid"));
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await ctx.close();
}

{
  const OWNER_TOTALS = Object.fromEntries(Object.entries({ suv: 198900, premium: 229850, vip: 361176, first: 275600, sedan: 186000, sprinter: 437629 }).map(([k, v]) => [k, k === "sprinter" ? v : v]));
  const { priceDistance } = await api("_trip.mjs");
  const typedRow = async (p, end, text, area) => {
    await type(p, end, text);
    await p.waitForFunction(([e, a]) => document.querySelector(`#bk-${e}-list [data-kind="typed"] .bk-opt__area`)?.textContent === a, [end, area]);
    await p.keyboard.press("Escape");
  };
  for (const [width, height] of [[390, 844], [1440, 900]]) {
    const ctx = await context(G, { viewport: { width, height } });
    await check(`B190 at ${width} the owner's trip from 806 6th Street, Secaucus, NJ to Niagara Falls, NY, 400.0 miles and 420 minutes, is 75 miles or more and shows its price on the cards, with Electric Class off at 400 miles, and the panel with no tolls line and the all-in note, every Sprinter card shows its price, no request block shows, CLS stays 0, and it pays the same total, shown on the confirmation`, async () => {
      const p = await open(ctx, G, "/book");
      await typedRow(p, "from", "806 6th Street, Secaucus, NJ", "Outside New York City");
      await typedRow(p, "to", "Niagara Falls, NY 14303", "Outside New York City");
      await pickDate(p, "#bk-date-btn", DATE);
      await setTime(p, "09:00");
      await view(p);
      await priced(p);
      await settle(p, 600);
      assert.deepEqual(await cards(p), order((c) => (c === "electric" ? "Too far for this car" : cash(OWNER_TOTALS[c])), (key) => cash(priceDistance(rateKey(key), { tenths: 4000, minutes: 420 }, null).total)));
      assert.deepEqual(await cards(p), ["$1,989.00", "$2,298.50", "$3,611.76", "$2,756.00", "$1,860.00", "Too far for this car", "$5,373.86", "$5,373.86", "$6,127.74", "$4,376.29", "$6,628.76", "$6,876.92"]);
      assert.deepEqual(await panel(p), { lines: [["Fare", "$1,775.89"], [L_FEES, "$213.11"]], total: "$1,989.00", notes: ALL_IN_NOTE });
      assert.deepEqual([await p.isVisible("#quote .bk-q.is-on"), await p.isVisible("#bk-next")], [false, true]);
      let [value, shifts] = await cls(p);
      assert.equal(value, 0, shifts.join(" | "));
      await plain(p);
      assert.equal((await panel(p)).total, "$1,989.00");
      await p.click('label[for="bk-c-sedan"]');
      await priced(p);
      await next(p);
      await details(p);
      await priced(p);
      const want = [["Fare", "$1,660.71"], [L_FEES, "$199.29"]];
      assert.deepEqual((await panel(p)).lines, want);
      assert.ok((await waText(p, "#q-wa")).includes(`\nTotal shown: ${"$1,860.00"}\n`));
      await Promise.all([p.waitForURL(/\/booking-confirmed/), payTip(p)]);
      await p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
      assert.deepEqual(await p.$$eval("#cf-lines tr", (r) => r.map((x) => [x.cells[0].textContent, x.cells[1].textContent])), want);
      assert.deepEqual([await p.textContent("#cf-total"), await p.textContent("#cf-notes")], ["$1,860.00", ALL_IN_NOTE]);
      assert.ok((await p.textContent("#cf-summary")).endsWith("Executive Sedan, 400.0 miles and 7 h."), await p.textContent("#cf-summary"));
      await p.waitForTimeout(300);
      [value, shifts] = await cls(p);
      assert.equal(value, 0, shifts.join(" | "));
      assert.deepEqual([p.errors, p.failed], [[], []]);
      await p.close();
    });
    await check(`B262 at ${width} the all-in note is in view before Stripe: JFK Terminal 4 to 350 5th Ave in the Business Premium SUV shows Fare and Service fee with no Tolls line and "Tolls and airport fees are included." visible on the vehicle step and on step 2, and the $185 Business SUV and the $170 Executive Sedan show their Tolls line without the same in every class hint`, async () => {
      const p = await open(ctx, G, "/book");
      await trip(p);
      await view(p);
      await priced(p);
      const seen = () => p.evaluate(() => [...document.querySelectorAll("#price-notes>li")].filter((e) => e.checkVisibility()).map((e) => e.querySelector("span").textContent));
      const hint = () => p.evaluate(() => [...document.querySelectorAll("#price-lines .bk-hint--same")].length);
      assert.deepEqual([(await panel(p)).lines.map(([l]) => l), await hint()], [["Fare", L_FEES, L_TOLLS], 0], "the Business SUV at $185 keeps its tolls line, and no hint says the tolls are the same in every class");
      await p.click('label[for="bk-c-sedan"]');
      await priced(p);
      await settle(p, 400);
      assert.deepEqual([(await panel(p)).lines.map(([l]) => l), await hint()], [["Fare", L_FEES, L_TOLLS], 0], "the owner's $170 Executive Sedan keeps its tolls line like the Business SUV");
      await p.click('label[for="bk-c-premium"]');
      await priced(p);
      await settle(p, 400);
      assert.deepEqual((await panel(p)).lines.map(([l]) => l), ["Fare", L_FEES]);
      assert.ok((await seen()).includes(NOTES.flatTolled), `vehicle step: ${JSON.stringify(await seen())}`);
      await next(p);
      await priced(p);
      await settle(p, 400);
      assert.ok((await seen()).includes(NOTES.flatTolled), `step 2: ${JSON.stringify(await seen())}`);
      assert.ok((await seen()).some((t) => t.endsWith("stops added during the ride and parking are charged to your card after the ride.")), JSON.stringify(await seen()));
      const [value, shifts] = await cls(p);
      assert.equal(value, 0, shifts.join(" | "));
      assert.deepEqual([p.errors, p.failed], [[], []]);
      await p.close();
    });
    await check(`B263 at ${width} Electric Class chosen on a trip of 400 miles, 806 6th Street, Secaucus to Niagara Falls, reads Too far for an electric car in the price box and the bar, offers Choose another car and no Email or WhatsApp request, the fix picks the Business SUV at its price, and CLS stays 0`, async () => {
      const p = await open(ctx, G, "/book");
      await typedRow(p, "from", "806 6th Street, Secaucus, NJ", "Outside New York City");
      await typedRow(p, "to", "Niagara Falls, NY 14303", "Outside New York City");
      await pickDate(p, "#bk-date-btn", DATE);
      await setTime(p, "09:00");
      await view(p);
      await priced(p);
      await settle(p, 600);
      await p.click('label[for="bk-c-electric"]');
      await p.waitForFunction(() => document.getElementById("bk-bar-q").textContent === "Too far for an electric car");
      await settle(p, 600);
      const state = await p.evaluate(() => Object.fromEntries(["q-mail", "q-wa", "bk-bar-mail", "bk-fix", "bk-bar-fix", "bk-bar-go", "q-body", "q-electric-range"].map((id) => [id, document.getElementById(id).checkVisibility()])));
      assert.deepEqual([state["q-mail"], state["q-wa"], state["bk-bar-mail"], state["bk-bar-go"], state["q-body"], state["q-electric-range"]], [false, false, false, false, false, true], JSON.stringify(state));
      const fix = state["bk-bar-fix"] ? "#bk-bar-fix" : "#bk-fix";
      assert.ok(state["bk-bar-fix"] || state["bk-fix"], JSON.stringify(state));
      assert.equal(await p.textContent(fix), "Choose another car");
      assert.ok(!(await p.textContent("#bk-side")).includes("We'll send you a price"));
      let [value, shifts] = await cls(p);
      assert.equal(value, 0, shifts.join(" | "));
      await p.click(fix);
      await priced(p);
      assert.deepEqual([await p.isChecked("#bk-c-suv"), (await panel(p)).total], [true, "$1,989.00"]);
      [value, shifts] = await cls(p);
      assert.equal(value, 0, shifts.join(" | "));
      assert.deepEqual([p.errors, p.failed], [[], []]);
      await p.close();
    });
    await check(`B264 at ${width} a New Jersey town typed with its state after a space, Montclair NJ, reads Outside New York City and is priced with the $20 New York to New Jersey amount, the same as Montclair, NJ`, async () => {
      const p = await open(ctx, G, "/book");
      await typedRow(p, "from", "350 5th Ave, New York, NY 10118", "Manhattan");
      await typedRow(p, "to", "Montclair NJ", "Outside New York City");
      await pickDate(p, "#bk-date-btn", DATE);
      await setTime(p, "10:00");
      await view(p);
      await priced(p);
      assert.equal((await cards(p))[0], cash(allInTotal("suv", 168, ["NY", "NJ"])));
      assert.equal(allInTotal("suv", 168, ["NY", "NJ"]), allInTotal("suv", 168, ["NY"]) + 2000);
      assert.equal((await panel(p)).total, "$209.40");
      assert.deepEqual([await p.isVisible("#quote .bk-q.is-on"), p.errors, p.failed], [false, [], []]);
      await p.close();
    });
    await check(`B191 at ${width} a trip to British Columbia typed with its province and postal code reads Outside the United States on its typed row and its field, then shows only the outside-us request with its text, no price, the request bar line and the end named in the WhatsApp message, with CLS 0`, async () => {
      const p = await open(ctx, G, "/book");
      await typedRow(p, "from", "806 6th Street, Secaucus, NJ", "Outside New York City");
      await typedRow(p, "to", "Vancouver, BC V6B 1A1", "Outside the United States");
      assert.equal(await p.textContent("#bk-to-area"), "Outside the United States");
      await pickDate(p, "#bk-date-btn", DATE);
      await setTime(p, "09:00");
      await p.click("#bk-view");
      await p.waitForSelector("#q-outside-us", { state: "visible" });
      await settle(p, 600);
      const b = await reqBar(p);
      assert.deepEqual([await p.textContent("#q-outside-us p"), await p.evaluate(() => [...document.querySelectorAll("#quote .bk-q")].filter((e) => e.getClientRects().length).map((e) => e.id)), await p.isHidden("#price"), b.isq, b.line, b.fix, b.qline], [REASONS["outside-us"].text, ["q-outside-us"], true, true, "We'll send you a price", "", "Price on request for this trip."]);
      assert.equal(REASONS["outside-us"].text, "For trips that start or end outside the United States, we'll send you a price.");
      assert.deepEqual((await cards(p)).filter((t) => /\$|\d/.test(t)), []);
      assert.ok(b.wa.includes("\nDrop-off: Vancouver, BC V6B 1A1 (Outside the United States)\n"), b.wa);
      const [value, shifts] = await cls(p);
      assert.equal(value, 0, shifts.join(" | "));
      assert.deepEqual([p.errors, p.failed], [[], []]);
      await p.close();
    });
    await check(`B252 at ${width} Long Island MacArthur (ISP), picked from the list, to 350 5th Ave shows every car priced by distance, $310.30 in the Business SUV with the route's $6.94 of tolls and $564.20 in the VIP First Class SUV, no request block and no meet and greet, and pays that total to the confirmation`, async () => {
      const p = await open(ctx, G, "/book");
      await place(p, "from", "islip", "Long Island MacArthur (ISP)");
      await typedRow(p, "to", "350 5th Ave, New York, NY 10118", "Manhattan");
      await pickDate(p, "#bk-date-btn", DATE);
      await setTime(p, "10:00");
      await view(p);
      await priced(p);
      await settle(p, 600);
      assert.deepEqual((await cards(p)).slice(0, 6).map((c) => /^\$\d/.test(c)), [true, true, true, true, true, true]);
      assert.deepEqual([(await cards(p))[0], (await cards(p))[2]], ["$310.30", "$564.20"]);
      const suv = fixPrice({ tolls: 0 }, 31030);
      assert.deepEqual(await panel(p), { lines: [["Fare", cash(suv.fare)], [L_FEES, cash(suv.fee)]], total: "$310.30", notes: ALL_IN_AIRPORT });
      assert.deepEqual([await p.isVisible("#quote .bk-q.is-on"), await p.isVisible("#bk-next"), await p.isVisible("#bk-meet")], [false, true, false]);
      await next(p);
      await details(p);
      await Promise.all([p.waitForURL(/\/booking-confirmed/), payTip(p)]);
      await p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
      assert.equal(await p.textContent("#cf-total"), "$310.30");
      assert.deepEqual([p.errors, p.failed], [[], []]);
      await p.close();
    });
    await check(`B270 at ${width} the owner's Hamptons trip, The Plaza Hotel to 14 Wainscott Main St, Wainscott, NY 11975, shows $620.10 in the Business SUV, Fare $553.66 and Service fee $66.44, the all-in classes by their Hamptons factor and Electric Class and the Sprinters by theirs, and pays that total to the confirmation`, async () => {
      const { HAMPTONS_FACTOR, ALL_IN_HAMPTONS_FACTOR } = await api("_rates.mjs");
      const { distanceFare, feeOf } = await api("_trip.mjs");
      const hamptons = (key) => { if (AIN(key)) return cash(allInTotal(rateKey(key), 987, ["NY"], ALL_IN_HAMPTONS_FACTOR)); const fare = Math.round(distanceFare(key, 987, 139) * HAMPTONS_FACTOR); return cash(fare + feeOf(fare)); };
      const p = await open(ctx, G, "/book");
      await typedRow(p, "from", "The Plaza Hotel, 768 5th Ave, New York, NY 10019", "Manhattan");
      await typedRow(p, "to", "14 Wainscott Main St, Wainscott, NY 11975", "Outside New York City");
      await pickDate(p, "#bk-date-btn", DATE);
      await setTime(p, "10:50");
      await view(p);
      await priced(p);
      await settle(p, 600);
      assert.deepEqual((await cards(p)).filter((_, i) => i < 6 || i === CARD_KEYS.indexOf("sprinter-executive")), [...CLASS_KEYS.slice(0, 6).map(hamptons), hamptons("sprinter-executive")]);
      assert.equal((await cards(p))[0], "$620.10");
      assert.deepEqual(await panel(p), { lines: [["Fare", "$553.66"], [L_FEES, "$66.44"]], total: "$620.10", notes: ALL_IN_NOTE });
      assert.deepEqual([await p.isVisible("#quote .bk-q.is-on"), await p.isVisible("#bk-next")], [false, true]);
      await next(p);
      await details(p);
      await Promise.all([p.waitForURL(/\/booking-confirmed/), payTip(p)]);
      await p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
      assert.equal(await p.textContent("#cf-total"), "$620.10");
      assert.deepEqual([p.errors, p.failed], [[], []]);
      await p.close();
    });
    await check(`B271 at ${width} Manhattan to Newark keeps the Business SUV fixed total with $22.50 of tolls inside, Fare $149.55, Service fee $17.95 and Tolls $22.50 for the owner's $190.00, the Business Premium SUV and Executive Sedan at the owner's $225.00 and $175.00, and First Class is priced on its route at $311.60 with the all-in note`, async () => {
      const p = await open(ctx, G, "/book");
      await typedRow(p, "from", "350 5th Ave, New York, NY 10118", "Manhattan");
      await place(p, "to", "newark", "Newark Liberty (EWR)");
      await pickDate(p, "#bk-date-btn", DATE);
      await setTime(p, "10:00");
      await view(p);
      await priced(p);
      await settle(p, 600);
      assert.deepEqual((await cards(p)).slice(0, 6), ["$190.00", "$225.00", "$350.00", "$311.60", "$175.00", "$250.00"], "the owner's Newark prices in the Business SUV, Business Premium SUV and Executive Sedan, the VIP First Class SUV and Electric Class at their Newark totals and First Class priced on the 16.8 mile route");
      assert.deepEqual((await panel(p)).lines, [["Fare", "$149.55"], [L_FEES, "$17.95"], ["Tolls", "$22.50"]]);
      assert.equal((await panel(p)).total, "$190.00");
      await p.click('label[for="bk-c-first"]');
      await p.waitForFunction((t) => document.getElementById("price-total").textContent.includes(t) && !document.getElementById("price-total").getAttribute("aria-busy"), "$311.60");
      await priced(p);
      const first = await panel(p);
      assert.deepEqual([first.total, first.notes, first.lines.map(([label]) => label).slice(0, 2)], ["$311.60", ALL_IN_AIRPORT, ["Fare", L_FEES]]);
      assert.deepEqual([p.errors, p.failed], [[], []]);
      await p.close();
    });
    await check(`B251 at ${width} on a trip of 75 miles or more, picking another car moves the summary, the bar and the price box to that car's price, and picking the Executive Luxury Sprinter shows its own price with Continue`, async () => {
      const NAMES = { suv: "Business SUV", first: "First Class", sedan: "Executive Sedan" };
      const p = await open(ctx, G, "/book");
      await typedRow(p, "from", "806 6th Street, Secaucus, NJ", "Outside New York City");
      await typedRow(p, "to", "Niagara Falls, NY 14303", "Outside New York City");
      await pickDate(p, "#bk-date-btn", DATE);
      await setTime(p, "09:00");
      await view(p);
      await priced(p);
      await settle(p, 600);
      assert.equal(await p.textContent("#bk-bar-name"), NAMES.suv);
      assert.equal((await cards(p))[CARD_KEYS.indexOf("electric")], "Too far for this car", "Electric Class is off at 400 miles");
      for (const cls of ["first", "sedan", "suv"]) {
        await p.click(`label[for="bk-c-${cls}"]`);
        await p.waitForFunction(([n, t]) => document.getElementById("bk-bar-name").textContent === n && document.getElementById("bk-choice").textContent.startsWith(n) && document.getElementById("price-total").textContent.includes(t), [NAMES[cls], cash(OWNER_TOTALS[cls])]);
        await priced(p);
        assert.deepEqual([(await panel(p)).total, await p.isVisible("#price"), await p.isVisible("#bk-next"), await p.isVisible("#quote .bk-q.is-on")], [cash(OWNER_TOTALS[cls]), true, true, false], cls);
        await p.waitForFunction((n) => decodeURIComponent(document.getElementById("q-wa").getAttribute("href")).split("\n").includes(`Vehicle: ${n}`), NAMES[cls], { timeout: 10000 });
        assert.ok((await waText(p, "#q-wa")).includes(`\nTotal shown: ${cash(OWNER_TOTALS[cls])}`), cls);
      }
      await p.click('label[for="bk-c-sprinter-executive"]');
      await p.waitForFunction((t) => document.getElementById("price-total").textContent.includes(t) && !document.getElementById("price-total").getAttribute("aria-busy"), cash(OWNER_TOTALS.sprinter));
      assert.deepEqual([await p.isVisible("#price"), await p.isVisible("#bk-next"), await p.isVisible("#quote .bk-q.is-on")], [true, true, false]);
      await p.waitForFunction(() => /Executive Luxury Sprinter/.test(decodeURIComponent(document.getElementById("q-wa").getAttribute("href"))), null, { timeout: 10000 });
      assert.ok((await waText(p, "#q-wa")).includes(`\nTotal shown: ${cash(OWNER_TOTALS.sprinter)}`));
      assert.deepEqual([p.errors, p.failed], [[], []]);
      await p.close();
    });
    const farCards = (tenths) => [...["suv", "premium", "vip", "first", "sedan"].map((c) => cash(allIn(c, tenths).total)), "Too far for this car"];
    await check(`B280 at ${width} 350 5th Ave to the CN Tower in Toronto, picked from the list, 491.3 miles and 526 minutes, shows the all-in classes at True North minus $10, $2,402.68 in the Business SUV with the route's $8.75 of tolls inside, Electric Class off and the Sprinters on the long-distance card, no request block, CLS 0, and pays that total to the confirmation`, async () => {
      const p = await open(ctx, G, "/book");
      await typedRow(p, "from", "350 5th Ave, New York, NY 10118", "Manhattan");
      await place(p, "to", "cn tow", "CN Tower");
      await p.waitForFunction(() => /^v1\./.test(document.getElementById("bk-to-ticket").value));
      await pickDate(p, "#bk-date-btn", DATE);
      await setTime(p, "10:00");
      await view(p);
      await priced(p);
      await settle(p, 600);
      assert.deepEqual(await cards(p), [...farCards(4913), "$6,604.65", "$6,604.65", "$7,530.02", "$5,380.25", "$8,144.98", "$8,449.51"]);
      assert.deepEqual(farCards(4913).slice(0, 5), ["$2,402.68", "$2,780.65", "$4,383.33", "$3,329.45", "$2,250.85"]);
      assert.deepEqual([await p.isVisible("#price-busy"), await p.textContent("#price-busy")], [false, ""], "the Business SUV has no Canada line");
      const toronto = allIn("suv", 4913, ["NY"]);
      assert.deepEqual(await panel(p), { lines: [["Fare", cash(toronto.fare)], [L_FEES, cash(toronto.fee)]], total: "$2,402.68", notes: ALL_IN_NOTE });
      assert.deepEqual([await p.isVisible("#quote .bk-q.is-on"), await p.isVisible("#bk-next"), await p.isVisible("#bk-meet")], [false, true, false]);
      let [value, shifts] = await cls(p);
      assert.equal(value, 0, shifts.join(" | "));
      await next(p);
      await details(p);
      await priced(p);
      assert.ok((await waText(p, "#q-wa")).includes(`\nTotal shown: ${"$2,402.68"}\n`));
      await Promise.all([p.waitForURL(/\/booking-confirmed/), payTip(p)]);
      await p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
      assert.deepEqual(await p.$$eval("#cf-lines tr", (r) => r.map((x) => [x.cells[0].textContent, x.cells[1].textContent])), [["Fare", cash(toronto.fare)], [L_FEES, cash(toronto.fee)]]);
      assert.equal(await p.textContent("#cf-total"), "$2,402.68");
      assert.ok((await p.textContent("#cf-summary")).endsWith("Business SUV, 491.3 miles and 8 h 46 min."), await p.textContent("#cf-summary"));
      [value, shifts] = await cls(p);
      assert.equal(value, 0, shifts.join(" | "));
      assert.deepEqual([p.errors, p.failed], [[], []]);
      await p.close();
    });
    await check(`B281 at ${width} 350 5th Ave to 1 Place Ville Marie in Montreal, typed and not picked, reads Outside New York City on its typed row, shows every card priced, and the Executive Sedan pays $1,694.65 with the route's $7.17 of tolls inside to the confirmation`, async () => {
      const p = await open(ctx, G, "/book");
      await typedRow(p, "from", "350 5th Ave, New York, NY 10118", "Manhattan");
      await typedRow(p, "to", "1 Place Ville Marie, Montreal, QC H3B 2B6", "Outside New York City");
      await pickDate(p, "#bk-date-btn", DATE);
      await setTime(p, "10:00");
      await view(p);
      await priced(p);
      await settle(p, 600);
      assert.deepEqual((await cards(p)).map((c) => /^\$\d/.test(c)), Array(12).fill(true));
      assert.deepEqual([(await cards(p))[0], cash(allIn("suv", 3677).total)], ["$1,815.58", "$1,815.58"]);
      await p.click('label[for="bk-c-sedan"]');
      await p.waitForFunction((t) => document.getElementById("price-total").textContent.includes(t) && !document.getElementById("price-total").getAttribute("aria-busy"), "$1,694.65");
      assert.deepEqual((await panel(p)).lines.map(([label]) => label), ["Fare", L_FEES], "the route's $7.17 of tolls are inside the Executive Sedan price");
      assert.equal(await p.isVisible("#quote .bk-q.is-on"), false);
      await next(p);
      await details(p);
      await priced(p);
      await Promise.all([p.waitForURL(/\/booking-confirmed/), payTip(p)]);
      await p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
      assert.equal(await p.textContent("#cf-total"), "$1,694.65");
      assert.ok((await p.textContent("#cf-summary")).endsWith("Executive Sedan, 367.7 miles and 5 h 59 min."), await p.textContent("#cf-summary"));
      assert.deepEqual([p.errors, p.failed], [[], []]);
      await p.close();
    });
    await check(`B282 at ${width} a trip from Toronto to Montreal, both in Canada, shows only the outside-us request with no price, while a stop in Ontario on a trip from New York City gets no request hint`, async () => {
      let p = await open(ctx, G, "/book");
      await typedRow(p, "from", "CN Tower, 290 Bremner Blvd, Toronto, ON M5V 3L9", "Outside New York City");
      await typedRow(p, "to", "1 Place Ville Marie, Montreal, QC H3B 2B6", "Outside New York City");
      await pickDate(p, "#bk-date-btn", DATE);
      await setTime(p, "10:00");
      await p.click("#bk-view");
      await p.waitForSelector("#q-outside-us", { state: "visible" });
      await settle(p, 600);
      assert.deepEqual([await p.textContent("#q-outside-us p"), await p.isHidden("#price")], [REASONS["outside-us"].text, true]);
      assert.deepEqual((await cards(p)).filter((t) => /\$|\d/.test(t)), []);
      assert.deepEqual([p.errors, p.failed], [[], []]);
      await p.close();
      p = await open(ctx, G, "/book");
      await typedRow(p, "from", "350 5th Ave, New York, NY 10118", "Manhattan");
      await typedRow(p, "to", "1 Place Ville Marie, Montreal, QC H3B 2B6", "Outside New York City");
      await p.click("#bk-addstop");
      await typedRow(p, "stop1", "CN Tower, 290 Bremner Blvd, Toronto, ON M5V 3L9", "Outside New York City");
      await settle(p, 600);
      assert.equal(await p.isVisible("#bk-stop1-h"), false, "a stop in Ontario is priced over the route");
      await typedRow(p, "stop1", "Vancouver, BC V6B 1A1", "Outside the United States");
      await p.waitForFunction(() => !document.getElementById("bk-stop1-h").hidden);
      assert.equal((await p.textContent("#bk-stop1-h")).trim(), "With this stop, we'll send you a price.");
      assert.deepEqual([p.errors, p.failed], [[], []]);
      await p.close();
    });
    await check(`B284 at ${width} to the CN Tower, First Class and the Executive Luxury Sprinter are priced with the Canada line in the price box and no request, the Business SUV is priced with no line, and Toronto, Canada typed with no province reads Province needed and asks for the province`, async () => {
      let p = await open(ctx, G, "/book");
      await typedRow(p, "from", "350 5th Ave, New York, NY 10118", "Manhattan");
      await typedRow(p, "to", "CN Tower, 290 Bremner Blvd, Toronto, ON M5V 3L9", "Outside New York City");
      await pickDate(p, "#bk-date-btn", DATE);
      await setTime(p, "10:00");
      await view(p);
      await priced(p);
      for (const [card, total] of [["first", "$3,329.45"], ["sprinter-executive", "$5,380.25"]]) {
        await p.click(`label[for="bk-c-${card}"]`);
        await p.waitForFunction((t) => document.getElementById("price-total").textContent.includes(t) && !document.getElementById("price-total").getAttribute("aria-busy") && !document.getElementById("price-busy").hidden, total);
        assert.deepEqual([await p.textContent("#price-busy"), await p.isVisible("#price"), await p.isVisible("#bk-next"), await p.isVisible("#quote .bk-q.is-on")], [CANADA_SWAP, true, true, false], card);
      }
      await p.click('label[for="bk-c-suv"]');
      await p.waitForFunction((t) => document.getElementById("price-total").textContent.includes(t) && !document.getElementById("price-total").getAttribute("aria-busy"), "$2,402.68");
      assert.deepEqual([await p.isVisible("#quote .bk-q.is-on"), await p.isVisible("#price-busy")], [false, false]);
      assert.deepEqual([p.errors, p.failed], [[], []]);
      await p.close();
      p = await open(ctx, G, "/book");
      await typedRow(p, "from", "350 5th Ave, New York, NY 10118", "Manhattan");
      await typedRow(p, "to", "Toronto, Canada", "Province needed");
      await pickDate(p, "#bk-date-btn", DATE);
      await setTime(p, "10:00");
      await p.click("#bk-view");
      await p.waitForSelector("#q-canada-province", { state: "visible" });
      await settle(p, 600);
      assert.ok([REASONS["canada-province"].text, REASONS["canada-province"].google].includes((await p.textContent("#q-canada-province p")).trim()), await p.textContent("#q-canada-province p"));
      assert.deepEqual([await p.isHidden("#price"), await p.isVisible("#q-outside-us")], [true, false]);
      assert.deepEqual([p.errors, p.failed], [[], []]);
      await p.close();
    });
    const LINE_CARDS = [["suv", ""], ["premium", ""], ["first", CANADA_SWAP], ["sedan", ""], ...SPRINTERS.map((card) => [card, CANADA_SWAP])];
    const lineIs = (p, card, want) => p.waitForFunction(([c, w]) => document.getElementById(`bk-c-${c}`).checked && !document.getElementById("price").hidden && !document.getElementById("price-total").getAttribute("aria-busy") && document.getElementById("price-busy").textContent === w && document.getElementById("price-busy").hidden === !w, [card, want]);
    const dropOff = (days, time) => `About ${new Date(Date.parse(`${DATE}T12:00:00Z`) + days * 864e5).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short" })} ${time}`;
    const payTo = async (p) => {
      await next(p);
      await details(p);
      await priced(p);
      await Promise.all([p.waitForURL(/\/booking-confirmed/), payTip(p)]);
      await p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent) && document.querySelectorAll("#cf-notes li").length > 0);
      return { total: await p.textContent("#cf-total"), summary: await p.textContent("#cf-summary"), notes: await p.$$eval("#cf-notes li", (l) => l.map((x) => x.textContent)), route: await p.$$eval("#cf-route li", (l) => l.map((x) => x.textContent)) };
    };
    for (const [id, from, total, miles, minutes, drive] of [["B285", ["jfk t4", "John F. Kennedy (JFK), Terminal 4"], [...farCards(5121), "$6,895.11", "$6,895.11", "$7,859.77", "$5,618.73", "$8,500.81", "$8,818.25"], "512.1", 551, "9 h 11 min"], ["B286", ["lga", "LaGuardia (LGA)"], [...farCards(5007), "$6,716.12", "$6,716.12", "$7,657.11", "$5,471.01", "$8,282.45", "$8,592.16"], "500.7", 529, "8 h 49 min"]]) {
      await check(`${id} at ${width} ${from[1]} to the CN Tower picked from the list, ${miles} miles and ${minutes} minutes, over the old 500 mile limit, prices every card but Electric Class, which is off at 400 miles, with no request, the price box of First Class and each Sprinter shows the Canada line and the Executive Sedan, Business SUV and Business Premium SUV show none, and the White Limo Sprinter pays to the confirmation with the line first`, async () => {
        const p = await open(ctx, G, "/book");
        await place(p, "from", ...from);
        await place(p, "to", "cn tow", "CN Tower");
        await p.waitForFunction(() => /^v1\./.test(document.getElementById("bk-to-ticket").value));
        await pickDate(p, "#bk-date-btn", DATE);
        await setTime(p, "10:00");
        await view(p);
        await priced(p);
        await settle(p, 600);
        assert.deepEqual(await cards(p), total);
        for (const [card, want] of LINE_CARDS) {
          await p.click(`label[for="bk-c-${card}"]`);
          await lineIs(p, card, want);
          assert.deepEqual([await p.isVisible("#price-busy"), await p.isVisible("#bk-next"), await p.isVisible("#quote .bk-q.is-on"), await overflow(p)], [Boolean(want), true, false, 0], card);
        }
        const done = await payTo(p);
        assert.deepEqual([done.notes[0], done.summary.endsWith(`White Limo Sprinter, ${miles} miles and ${drive}.`)], [CANADA_SWAP, true], done.summary);
        assert.deepEqual([p.errors, p.failed], [[], []]);
        await p.close();
      });
    }
    await check(`B287 at ${width} the Canada line never shows on a US trip: Midtown to Willis Tower in Chicago, 790.4 miles and 760 minutes, and to the Georgia Aquarium in Atlanta, 868.5 miles and 795 minutes, price all 10 cards with no request and no line on any card, the route note reads the drive in hours and minutes, and First Class pays to Chicago with no Canada line on the confirmation`, async () => {
      for (const [to, total, note] of [["233 S Wacker Dr, Chicago, IL 60606", [...farCards(7904), "$10,462.27", "$10,462.27", "$11,920.25", "$8,532.80", "$12,889.41", "$13,369.73"], "790.4 miles, about 12 h 40 min by car."], ["225 Baker St NW, Atlanta, GA 30313", [...farCards(8685), "$11,355.44", "$11,355.44", "$12,945.77", "$9,250.63", "$14,003.03", "$14,527.21"], "868.5 miles, about 13 h 15 min by car."]]) {
        const p = await open(ctx, G, "/book");
        await typedRow(p, "from", "350 5th Ave, New York, NY 10118", "Manhattan");
        await typedRow(p, "to", to, "Outside New York City");
        await pickDate(p, "#bk-date-btn", DATE);
        await setTime(p, "10:00");
        await view(p);
        await priced(p);
        await settle(p, 600);
        assert.deepEqual(await cards(p), total, to);
        assert.ok((await p.textContent("#bk-route-n")).startsWith(note), await p.textContent("#bk-route-n"));
        for (const [card] of LINE_CARDS) {
          await p.click(`label[for="bk-c-${card}"]`);
          await lineIs(p, card, "");
          assert.equal(await p.isVisible("#quote .bk-q.is-on"), false, card);
        }
        if (to.includes("Chicago")) {
          await p.click('label[for="bk-c-first"]');
          await lineIs(p, "first", "");
          const done = await payTo(p);
          assert.deepEqual([done.total, done.summary.endsWith("First Class, 790.4 miles and 12 h 40 min."), done.notes.includes(CANADA_SWAP)], [cash(allIn("first", 7904).total), true, false], done.summary);
        }
        assert.deepEqual([p.errors, p.failed], [[], []]);
        await p.close();
      }
    });
    await check(`B288 at ${width} Midtown to Griffith Observatory in Los Angeles, 2,790.6 miles and 2,465 minutes, prices all 10 cards, the route note and the drop-off read 41 h 5 min and the day of arrival, and the Business SUV pays True North minus $10 to a confirmation that keeps the miles, the hours and the arrival day`, async () => {
      const p = await open(ctx, G, "/book");
      await typedRow(p, "from", "350 5th Ave, New York, NY 10118", "Manhattan");
      await typedRow(p, "to", "2800 E Observatory Rd, Los Angeles, CA 90027", "Outside New York City");
      await pickDate(p, "#bk-date-btn", DATE);
      await setTime(p, "10:00");
      await view(p);
      await priced(p);
      await settle(p, 600);
      assert.deepEqual(await cards(p), [...farCards(27906), "$36,088.30", "$36,088.30", "$41,144.21", "$29,396.74", "$44,505.61", "$46,172.51"]);
      assert.ok((await p.textContent("#bk-route-n")).startsWith("2,790.6 miles, about 41 h 5 min by car."), await p.textContent("#bk-route-n"));
      await p.waitForFunction(() => /^About /.test(document.querySelector("#bk-route .bk-route__z")?.textContent || ""));
      assert.equal((await p.textContent("#bk-route .bk-route__z")).trim(), dropOff(2, "3:05 AM"));
      assert.deepEqual([(await panel(p)).total, await p.isVisible("#price-busy"), await overflow(p)], [cash(allIn("suv", 27906).total), false, 0]);
      const done = await payTo(p);
      assert.deepEqual([done.total, done.summary.endsWith("Business SUV, 2,790.6 miles and 41 h 5 min."), done.notes.includes(CANADA_SWAP)], [cash(allIn("suv", 27906).total), true, false], done.summary);
      assert.ok(done.route.at(-1).startsWith(dropOff(2, "3:05 AM")), done.route.at(-1));
      assert.deepEqual([p.errors, p.failed], [[], []]);
      await p.close();
    });
    await ctx.close();
  }
  const ctx = await context(G, { viewport: { width: 390, height: 844 }, javaScriptEnabled: false });
  await check("B283 without javascript a trip from 350 5th Ave to the CN Tower in Toronto typed in full pays True North minus $10 for 491.3 miles with $8.75 of tolls inside", async () => {
    const p = await open(ctx, G, "/book");
    await p.fill("#bk-from", "350 5th Ave, New York, NY 10118");
    await p.fill("#bk-to", "CN Tower, 290 Bremner Blvd, Toronto, ON M5V 3L9");
    await p.fill("#bk-date", DATE);
    await setTime(p, "10:00");
    await details(p);
    await Promise.all([p.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/, { waitUntil: "commit" }), payTip(p)]);
    const session = await (await fetch(`${G.base}/api/book?session_id=${new URL(p.url()).searchParams.get("session_id")}`)).json();
    assert.deepEqual([session.lines.map((l) => [l.label, l.cents]), session.total_cents, session.notes, session.summary.endsWith(". Business SUV, 491.3 miles and 8 h 46 min.")], [[["Fare", allIn("suv", 4913, ["NY"]).fare], [L_FEES, allIn("suv", 4913, ["NY"]).fee]], 240268, [NOTES.flatTolled, POLICY.later.waiting], true]);
    await p.close();
  });
  await check("B192 without javascript a trip to British Columbia lands on the outside-us request with its static text and WhatsApp to reserve, and the owner's trip to Niagara Falls, NY pays True North minus $10 for 400.0 miles", async () => {
    const p = await open(ctx, G, "/book");
    const fill = async (from, to) => {
      await p.fill("#bk-from", from);
      await p.fill("#bk-to", to);
      await p.fill("#bk-date", DATE);
      await setTime(p, "09:00");
      await details(p);
    };
    await fill("806 6th Street, Secaucus, NJ", "Vancouver, BC V6B 1A1");
    await Promise.all([p.waitForURL(/\/book#q-outside-us$/), payTip(p)]);
    assert.deepEqual([await p.isVisible("#q-outside-us"), await p.textContent("#q-outside-us p"), await p.isVisible("#q-wa")], [true, REASONS["outside-us"].text, true]);
    await p.goto(`${G.base}/book`, { waitUntil: "load" });
    await fill("806 6th Street, Secaucus, NJ", "Niagara Falls, NY 14303");
    await Promise.all([p.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/, { waitUntil: "commit" }), payTip(p)]);
    const session = await (await fetch(`${G.base}/api/book?session_id=${new URL(p.url()).searchParams.get("session_id")}`)).json();
    assert.deepEqual([session.lines.map((l) => [l.label, l.cents]), session.total_cents, session.notes, session.summary.endsWith(". Business SUV, 400.0 miles and 7 h.")], [[["Fare", 177589], [L_FEES, 21311]], 198900, [NOTES.flatTolled, POLICY.later.waiting], true]);
    assert.equal(177589 + 21311, session.total_cents);
    await p.close();
  });
  await ctx.close();
}

{
  const { CHILD_SEAT_CENTS } = await api("_rates.mjs");
  const { ERRORS } = await api("_copy.mjs");
  const SEAT = (n) => `Child seats (${n} x ${cash(CHILD_SEAT_CENTS)})`;
  const BOTH = (n) => `Child seats (${n} x ${cash(CHILD_SEAT_CENTS)}, both rides)`;
  const rowsNow = (p) => p.evaluate(() => [...document.querySelectorAll("#price-lines tr:not(.bk-hint)")].map((tr) => [tr.cells[0].textContent, tr.cells[1].textContent]));
  const plus = (list, cents) => list.map((c) => cash(Math.round(Number(c.replace(/[$,]/g, "")) * 100) + cents));
  const FEWER = '#bk-pax-f [aria-label="Fewer passengers"]';
  const NAMED = { toddler: "child", infant: "infant", booster: "booster" };
  const MORE = (type) => `#bk-kids [aria-label="More ${NAMED[type]} seats"]`;
  const FEWER_SEAT = (type) => `#bk-kids [aria-label="Fewer ${NAMED[type]} seats"]`;
  const seats = async (p, type, n) => {
    const shut = !(await p.evaluate(() => document.getElementById("bk-xr-kids-d").open));
    if (shut) await p.click("#bk-xr-kids-b");
    for (let i = 0; i < 13; i++) {
      const v = +(await p.inputValue(`#bk-k-${type}`));
      if (v === n) break;
      await p.click(v < n ? MORE(type) : FEWER_SEAT(type));
    }
    if (+(await p.inputValue(`#bk-k-${type}`)) !== n) throw new Error(`the ${type} stepper did not reach ${n}`);
    if (shut) await p.click("#bk-xr-kids-d .bk-xr__done");
  };
  const steppers = (p) => p.$$eval("#bk-kids .bk-stepper", (list) => list.map((x) => [x.getAttribute("aria-labelledby"), document.getElementById(x.getAttribute("aria-labelledby")).textContent, x.querySelector("output").textContent, x.firstChild.getAttribute("aria-label"), x.firstChild.getAttribute("aria-disabled"), x.lastChild.getAttribute("aria-label"), x.lastChild.getAttribute("aria-disabled")]));
  for (const [width, height] of [[390, 844], [1440, 900]]) {
    const ctx = await context(P, { viewport: { width, height } });
    const FIRST_FARE = AIRPORT_FARES["sprinter-executive"].jfk;
    const FIRST_TOTAL = AIRPORT_TOTALS["sprinter-executive"].jfk;
    const FIRST_FEE = percentCents(FIRST_FARE, FEE_PERCENT);
    const FIRST_LINES = [["Fare", cash(FIRST_FARE)], [L_FEES, cash(FIRST_FEE)], [L_TOLLS, cash(FIRST_TOTAL - FIRST_FARE - FIRST_FEE)]];
    await check(`B193 at ${width} child seats on a one way airport trip in the Executive Luxury Sprinter: the Child seats row of step 1 sits between Bags and Dogs above the cars and reads None, its ${width < 1024 ? "bottom sheet" : "popover"} holds the seat counts with the price per seat from the answer, each count has the stepper of the passenger count, a press on More takes the pending seat line into its row at once, the panel, the total and the sheet's own total add the seats once, the row reads the counts, the WhatsApp and email messages list each type, a seat that would leave no adult adds a passenger, back at one seat per passenger More is off and a press on it shows the seat message without moving focus or changing a count, the next press clears it, more seats than passengers from the server keep Continue from moving on until fixed, the cards include the seats and Fewer passengers stops at the seat count, step 2 shows no seat counts, CLS 0 from more than 500 ms after the last typing through the seat message, and the confirmation keeps the seat row from the skeleton to the receipt`, async () => {
      const p = await open(ctx, P, "/book");
      await trip(p);
      await view(p);
      await priced(p);
      await plain(p);
      assert.deepEqual([await p.isVisible("#bk-kids"), await p.isVisible("#bk-xr-kids-b"), await p.textContent("#bk-xr-kids-v"), await cards(p)], [false, true, "None", JFK_CARDS], "the seats wait behind their row, the cards keep their prices");
      const at = await p.evaluate(() => ["bk-pax-f", "bk-xr-bags-b", "bk-xr-kids-b", "bk-xr-pets-b", "bk-cards"].map((i) => { const r = document.getElementById(i).getBoundingClientRect(); return [Math.round(r.top), Math.round(r.left)]; }));
      if (width < 1024) assert.ok(at.every(([y], i) => !i || y > at[i - 1][0]), `step 1 order ${JSON.stringify(at)}`);
      else assert.ok(at[1][0] > at[0][0] && at[1][0] === at[2][0] && at[2][0] === at[3][0] && at[1][1] < at[2][1] && at[2][1] < at[3][1] && at[4][0] > at[3][0], `Bags, Child seats and Dogs side by side under the passengers, above the cars: ${JSON.stringify(at)}`);
      await pax(p, 4);
      await priced(p);
      await p.click('label[for="bk-c-sprinter-executive"]');
      await priced(p);
      assert.equal(await p.getAttribute(FEWER, "aria-disabled"), "false");
      await next(p);
      await details(p);
      await priced(p);
      assert.deepEqual([await p.isVisible("#bk-kids"), await p.isVisible("#bk-xr-kids-b")], [false, false], "step 2 shows no seat counts");
      await p.click("#bk-back");
      await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
      await priced(p);
      await p.click("#bk-xr-kids-b");
      await p.waitForFunction(() => document.getElementById("bk-xr-kids-d").open);
      assert.deepEqual([await p.textContent("#bk-kids legend"), await p.isVisible("#bk-kids"), await p.isVisible("#bk-kids-n"), await p.isVisible("#e-child_seats"), await p.isVisible("#bk-kids-h"), await p.getAttribute("#bk-xr-kids-b", "aria-expanded"), await p.evaluate(() => document.getElementById("bk-xr-kids-d").matches(":modal"))], [`Child seats ${cash(CHILD_SEAT_CENTS)} each`, true, false, false, true, "true", width < 1024]);
      assert.deepEqual([CHILD_SEAT_CENTS, await p.textContent("#bk-kids-p")], [2000, "$20.00 each"], "the booking extras show the seat price of $20");
      assert.deepEqual(await p.$$eval("#bk-kids select", (s) => s.map((x) => [x.name, x.value, getComputedStyle(x).display])), [["toddler_seats", "0", "none"], ["infant_seats", "0", "none"], ["booster_seats", "0", "none"]]);
      assert.deepEqual(await steppers(p), [["bk-k-toddler-l", "Child seat, Forward or rear-facing", "0", "Fewer child seats", "true", "More child seats", "false"], ["bk-k-infant-l", "Infant seat, Rear-facing", "0", "Fewer infant seats", "true", "More infant seats", "false"], ["bk-k-booster-l", "Booster seat", "0", "Fewer booster seats", "true", "More booster seats", "false"]]);
      assert.deepEqual([await p.getByRole("group", { name: /^Child seat\s*,\s+Forward or rear-facing$/ }).count(), await p.getByRole("group", { name: /^Infant seat\s*,\s+Rear-facing$/ }).count(), await p.getByRole("group", { name: "Booster seat", exact: true }).count(), await p.getByRole("dialog", { name: `Child seats ${cash(CHILD_SEAT_CENTS)} each` }).count()], [1, 1, 1, 1], "a screen reader hears a pause between each seat name and which way it faces, and the sheet is named by its title");
      assert.deepEqual([await p.getAttribute("#bk-pax-f .bk-stepper", "aria-labelledby"), await p.getAttribute("#bk-pax-f .bk-stepper", "aria-describedby"), await p.$$eval("#bk-kids .bk-stepper", (l) => l.map((x) => [x.getAttribute("role"), x.getAttribute("aria-describedby")]))], ["bk-pax-l bk-pax-h", null, [["group", "bk-kids-h bk-kids-l"], ["group", "bk-kids-h bk-kids-l"], ["group", "bk-kids-h bk-kids-l"]]], "each seat count group is named by its label and described by the seat hint, as its select was");
      assert.deepEqual([await p.textContent("#bk-xr-kids-d .bk-xr__car"), await p.textContent("#bk-xr-kids-d .bk-xr__sum")], ["Executive Luxury Sprinter", cash(FIRST_TOTAL)], "the sheet shows the car and its live total");
      assert.deepEqual((await panel(p)).lines, FIRST_LINES);
      await settle(p, 700);
      await p.route("**/api/book", async (route) => { await new Promise((r) => setTimeout(r, 900)); await route.continue().catch(() => {}); });
      await p.evaluate(() => ((window.__cls = 0), (window.__shifts = [])));
      await p.evaluate(() => { window.__said = []; document.querySelectorAll("#bk-kids output").forEach((o, i) => new MutationObserver(() => window.__said.push(i)).observe(o, { childList: true, characterData: true, subtree: true })); });
      await p.click(MORE("infant"));
      assert.deepEqual((await rowsNow(p)).at(-1), [SEAT(1), "..."], "the pending seat line takes its row at once");
      await priced(p);
      assert.deepEqual(await p.evaluate(() => [...new Set(window.__said)]), [1], "only the count that changed is written, so the other live regions stay quiet");
      assert.deepEqual(await panel(p), { lines: [...FIRST_LINES, [SEAT(1), cash(CHILD_SEAT_CENTS)]], total: cash(FIRST_TOTAL + CHILD_SEAT_CENTS), notes: NOTES.included + POLICY.later.airport });
      await p.waitForFunction((t) => document.querySelector("#bk-xr-kids-d .bk-xr__sum").textContent === t, cash(FIRST_TOTAL + CHILD_SEAT_CENTS));
      assert.deepEqual([(await panel(p)).lines.at(-1), (await panel(p)).total], [["Child seats (1 x $20.00)", "$20.00"], cash(FIRST_TOTAL + 2000)], "the priced quote adds $20 for one seat");
      await p.unroute("**/api/book");
      await seats(p, "booster", 2);
      await priced(p);
      await settle(p, 700);
      assert.deepEqual((await panel(p)).lines.at(-1), [SEAT(3), cash(3 * CHILD_SEAT_CENTS)]);
      assert.equal(await p.$eval("#bk-tot-v", (x) => x.firstChild.textContent), cash(FIRST_TOTAL + 3 * CHILD_SEAT_CENTS));
      assert.equal(await p.textContent("#bk-xr-kids-v"), "1 infant, 2 booster", "the row reads the counts");
      const wa = await waText(p, "#q-wa"), mail = decodeURIComponent((await p.getAttribute("#q-mail", "href")).split("&body=")[1] || "");
      for (const t of [wa, mail]) assert.ok(t.endsWith(`\nPassengers: 4\nVehicle: Executive Luxury Sprinter\nInfant seats: 1\nBooster seats: 2\nTotal shown: ${cash(FIRST_TOTAL + 3 * CHILD_SEAT_CENTS)}`), t);
      assert.deepEqual((await steppers(p)).map((x) => [x[2], x[4], x[6]]), [["0", "true", "false"], ["1", "false", "false"], ["2", "false", "false"]], "More stays on up to one seat per passenger");
      await p.click(MORE("toddler"));
      assert.deepEqual([await p.inputValue("#bk-pax"), await p.textContent("#bk-pax-f output"), await p.textContent("#bk-xr-kids-d .bk-xr__tot > .sr-only")], ["5", "5 passengers", "Changed to 5 passengers for 4 child seats."], "a seat for the fourth passenger would leave no adult, so it adds a fifth passenger and the sheet says so");
      await priced(p);
      assert.deepEqual([(await cards(p)).slice(6), await p.inputValue("#bk-k-toddler"), (await steppers(p)).map((x) => x[6]), (await panel(p)).total], [plus(JFK_CARDS.slice(6), 4 * CHILD_SEAT_CENTS), "1", ["false", "false", "false"], cash(FIRST_TOTAL + 4 * CHILD_SEAT_CENTS)], "every Sprinter takes the 4 children with the adult at its total plus the 4 seats, and More stays on");
      await p.click("#bk-xr-kids-d .bk-xr__done");
      await pax(p, 4);
      await p.waitForSelector("#q-adult", { state: "visible" });
      assert.deepEqual([(await cards(p)).slice(6), await p.inputValue("#bk-k-toddler"), (await steppers(p)).map((x) => x[6]), await p.getAttribute(FEWER, "aria-disabled")], [Array(6).fill("Needs an adult"), "1", ["true", "true", "true"], "true"], "back at 4 passengers a seat for every passenger leaves no adult, so every Sprinter needs one, More is off at one seat per passenger and Fewer passengers stops at the seats");
      await p.click("#bk-xr-kids-b");
      await p.waitForFunction(() => document.getElementById("bk-xr-kids-d").open);
      await settle(p, 700);
      await p.click(FEWER_SEAT("toddler"));
      await priced(p);
      await settle(p, 700);
      let [value, shifts] = await cls(p);
      assert.equal(value, 0, shifts.join(" | "));
      await p.evaluate(() => { const s = document.getElementById("bk-k-toddler"); s.value = "12"; s.dispatchEvent(new Event("change", { bubbles: true })); });
      await p.waitForSelector("#e-child_seats", { state: "visible" });
      assert.deepEqual([await p.textContent("#e-child_seats"), await p.getAttribute("#bk-kids", "aria-invalid"), await p.getAttribute("#bk-kids", "aria-describedby"), await p.inputValue("#bk-pax")], [ERRORS.child_seats.text, "true", "e-child_seats", "14"], "15 seats add passengers only up to the 14 the largest car seats, and the server keeps the limit");
      await p.click("#bk-xr-kids-d .bk-xr__done");
      assert.equal(await p.evaluate(() => document.getElementById("bk-xr-kids-d").open), false);
      assert.deepEqual([await p.isVisible("#bk-next"), await p.getAttribute("#book-form", "data-step"), await p.isVisible("#e-child_seats")], [false, "options", false], "with more seats than passengers no car fits, so there is no Continue");
      await p.click("#bk-xr-kids-b");
      await p.waitForFunction(() => document.getElementById("bk-xr-kids-d").open);
      await p.waitForSelector("#e-child_seats", { state: "visible" });
      await p.click(FEWER_SEAT("toddler"));
      await p.waitForSelector("#e-child_seats", { state: "hidden" });
      await seats(p, "toddler", 0);
      await priced(p);
      assert.deepEqual([await p.getAttribute("#bk-kids", "aria-invalid"), (await panel(p)).total], [null, cash(FIRST_TOTAL + 3 * CHILD_SEAT_CENTS)]);
      await p.click("#bk-xr-kids-d .bk-xr__done");
      await pax(p, 4);
      await priced(p);
      await settle(p, 400);
      assert.deepEqual(await cards(p), ["Fits 2 with 1 adult", "Fits 2 with 1 adult", "Fits 2 with 1 adult", "Seats 3", "Seats 3", "Seats 3", ...plus(JFK_CARDS.slice(6), 3 * CHILD_SEAT_CENTS)], "every Sprinter takes 3 children with 1 adult and includes the seats, the SUVs take 2 with 1 adult, and First Class and the sedans seat 3");
      await p.click(FEWER, { force: true });
      await settle(p, 300);
      assert.deepEqual([await p.getAttribute(FEWER, "aria-disabled"), await p.inputValue("#bk-pax"), await p.textContent("#bk-pax-f output")], ["true", "3", "3 passengers"], "children count as passengers, so the count cannot drop below the seats");
      await p.waitForSelector("#q-adult", { state: "visible" });
      await pax(p, 4);
      await priced(p);
      await next(p);
      await priced(p);
      assert.deepEqual([await p.inputValue("#bk-k-infant"), await p.inputValue("#bk-k-booster"), (await panel(p)).lines.at(-1), (await steppers(p)).map((x) => x[2]), await p.isVisible("#bk-kids")], ["1", "2", [SEAT(3), cash(3 * CHILD_SEAT_CENTS)], ["0", "1", "2"], false]);
      await p.route("**/api/book?session_id=*", async (route) => { await new Promise((r) => setTimeout(r, 900)); await route.continue().catch(() => {}); });
      await p.evaluate(() => ((window.__cls = 0), (window.__shifts = [])));
      await Promise.all([p.waitForURL(/\/booking-confirmed/), payTip(p)]);
      assert.deepEqual(await p.$$eval("#cf-lines tr", (r) => r.map((x) => x.cells[0].textContent)), ["Fare", "Service fee", "Tolls", SEAT(3)], "the skeleton already has the seat row");
      await p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
      await p.waitForTimeout(300);
      assert.deepEqual(await p.$$eval("#cf-lines tr", (r) => r.map((x) => [x.cells[0].textContent, x.cells[1].textContent])), [...FIRST_LINES, [SEAT(3), cash(3 * CHILD_SEAT_CENTS)]]);
      assert.equal(await p.textContent("#cf-total"), cash(FIRST_TOTAL + 3 * CHILD_SEAT_CENTS));
      [value, shifts] = await cls(p);
      assert.equal(value, 0, shifts.join(" | "));
      assert.deepEqual([p.errors, p.failed], [[], []]);
      await p.close();
    });
    await ctx.close();
  }
  {
    const ctx = await context(P, { viewport: { width: 390, height: 844 } });
    await check("B194 at 390 child seats are charged once per ride on a round trip and once on an hourly booking with the most seats its car takes, and a restored step 1 keeps its seat counts, their line and the Child seats row", async () => {
      const p = await open(ctx, P, "/book");
      await trip(p);
      await addReturn(p);
      await pickDate(p, "#bk-rdate-btn", RDATE);
      await setTime(p, "18:00", "#bk-rtime");
      await view(p);
      await priced(p);
      await plain(p);
      await pax(p, 3);
      await priced(p);
      await seats(p, "toddler", 2);
      await priced(p);
      await settle(p, 400);
      assert.deepEqual(await panel(p), { lines: [["Fare", cash(2 * FARE)], [L_FEES, cash(2 * FEE)], [L_TOLLS, cash(2 * TOLLS)], [BOTH(2), cash(2 * 2 * CHILD_SEAT_CENTS)]], total: cash(2 * TOTAL + 2 * 2 * CHILD_SEAT_CENTS), notes: NOTES.included + POLICY.later.airport });
      assert.equal(await p.$eval("#price-total", (td) => td.previousElementSibling.textContent), "Total, both rides");
      await settle(p, 400);
      await p.reload({ waitUntil: "load" });
      await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
      await priced(p);
      await settle(p, 400);
      assert.deepEqual([await p.inputValue("#bk-k-toddler"), (await panel(p)).lines.at(-1), (await steppers(p)).map((x) => [x[2], x[6]]), await p.textContent("#bk-xr-kids-v"), await p.isVisible("#bk-xr-kids-b")], ["2", [BOTH(2), cash(2 * 2 * CHILD_SEAT_CENTS)], [["2", "false"], ["0", "false"], ["0", "false"]], "2 child seats", true], "a restored step 1 shows the counts on the steppers and on the Child seats row, with More on while 1 adult rides with the 2 children");
      const q = await open(ctx, P, "/book");
      await hourlyTrip(q);
      await plain(q);
      await pax(q, 5);
      await priced(q);
      for (const [type, n] of [["infant", 1], ["toddler", 1], ["booster", 1]]) await seats(q, type, n);
      await priced(q);
      await settle(q, 400);
      const { fare, fee: hourFee } = hourlyPrice("suv-suburban", 3);
      assert.deepEqual(await panel(q), { lines: [["Fare, 3 hours", cash(fare)], [L_FEES, cash(hourFee)], [SEAT(3), cash(3 * CHILD_SEAT_CENTS)]], total: cash(hourly("suv-suburban") + 3 * CHILD_SEAT_CENTS), notes: POLICY.later.hourly });
      assert.ok((await waText(q, "#q-wa")).includes("\nChild seats: 1\nInfant seats: 1\nBooster seats: 1\n"));
      assert.deepEqual((await steppers(q)).map((x) => x[6]), ["true", "true", "true"], "a Business SUV with 2 adults and 3 children takes 3 child seats, so every More is off");
      assert.deepEqual([p.errors, q.errors], [[], []]);
      await p.close();
      await q.close();
    });
    await ctx.close();
  }
  {
    const ctx = await context(P, { viewport: { width: 390, height: 844 }, javaScriptEnabled: false });
    const { REASONS: REASONS_COPY } = await api("_copy.mjs");
    await check("B195 without javascript the booking form asks the child, infant and booster seat counts with the hint and a link to the price, more seats than passengers lands on the seat message, more seats than the Business SUV takes lands on its request block, 1 adult with 3 children on the one adult block, and a booking with seats, 2 adults and 3 children included, pays the seat line once with the total", async () => {
      const p = await open(ctx, P, "/book");
      const fill = async (pax, seats) => {
        await p.fill("#bk-from", "John F. Kennedy (JFK)");
        await p.fill("#bk-to", "350 5th Ave, New York, NY 10118");
        await p.fill("#bk-date", DATE);
        await setTime(p, "09:00");
        await p.selectOption("#bk-pax", pax);
        for (const [id, n] of Object.entries(seats)) await p.selectOption(`#bk-k-${id}`, n);
        await details(p);
      };
      assert.deepEqual([await p.isVisible("#bk-kids"), (await p.textContent("#bk-kids legend")).trim(), await p.isVisible("#bk-kids-h"), await p.isVisible("#bk-kids-n"), await p.getAttribute("#bk-kids-n a", "href"), await p.isVisible("#e-child_seats")], [true, "Child seats", true, true, "/rates#add-ons", false]);
      await fill("2", { infant: "2", booster: "1" });
      await Promise.all([p.waitForURL(/\/book#e-child_seats$/), payTip(p)]);
      assert.deepEqual([await p.isVisible("#e-child_seats"), await p.textContent("#e-child_seats")], [true, ERRORS.child_seats.text]);
      await p.goto(`${P.base}/book`, { waitUntil: "load" });
      await fill("3", { infant: "1", toddler: "1", booster: "1" });
      await Promise.all([p.waitForURL(/\/book#q-adult$/), payTip(p)]);
      assert.deepEqual([await p.isVisible("#q-adult"), (await p.textContent("#q-adult p")).trim()], [true, REASONS_COPY.adult.text], "a Business SUV with 3 children and no adult lands on its request block");
      await p.goto(`${P.base}/book`, { waitUntil: "load" });
      await fill("6", { infant: "1" });
      await Promise.all([p.waitForURL(/\/book#q-child-seats$/), payTip(p)]);
      assert.deepEqual([await p.isVisible("#q-child-seats"), (await p.textContent("#q-child-seats p")).trim()], [true, REASONS_COPY["child-seats"].text], "a Business SUV with 6 passengers takes no child seat, so 1 lands on its request block");
      await p.goto(`${P.base}/book`, { waitUntil: "load" });
      await fill("4", { infant: "1", toddler: "1", booster: "1" });
      await Promise.all([p.waitForURL(/\/book#q-one-adult$/), payTip(p)]);
      assert.deepEqual([await p.isVisible("#q-one-adult"), (await p.textContent("#q-one-adult p")).trim()], [true, REASONS_COPY["one-adult"].text], "a Business SUV with 1 adult and 3 children lands on the one adult block");
      await p.goto(`${P.base}/book`, { waitUntil: "load" });
      await fill("4", { infant: "1", booster: "1" });
      await Promise.all([p.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/, { waitUntil: "commit" }), payTip(p)]);
      const session = await (await fetch(`${P.base}/api/book?session_id=${new URL(p.url()).searchParams.get("session_id")}`)).json();
      assert.deepEqual([session.lines.map((l) => [l.label, l.cents]), session.total_cents], [[["Fare", FARE], [L_FEES, FEE], [L_TOLLS, TOLLS], [SEAT(2), 2 * CHILD_SEAT_CENTS]], TOTAL + 2 * CHILD_SEAT_CENTS], "without JavaScript the JFK pickup keeps the Curbside pickup it opens on");
      await p.goto(`${P.base}/book`, { waitUntil: "load" });
      await fill("5", { infant: "1", toddler: "1", booster: "1" });
      await Promise.all([p.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/, { waitUntil: "commit" }), payTip(p)]);
      const three = await (await fetch(`${P.base}/api/book?session_id=${new URL(p.url()).searchParams.get("session_id")}`)).json();
      assert.deepEqual([three.lines.map((l) => [l.label, l.cents]), three.total_cents], [[["Fare", FARE], [L_FEES, FEE], [L_TOLLS, TOLLS], [SEAT(3), 3 * CHILD_SEAT_CENTS]], TOTAL + 3 * CHILD_SEAT_CENTS], "2 adults and 3 children pay 3 child seats in a Business SUV without JavaScript");
      await p.close();
    });
    await ctx.close();
  }
  for (const [width, height] of [[390, 844], [1440, 900]]) {
    const ctx = await context(G, { viewport: { width, height } });
    const typed = async (p, end, text) => {
      await type(p, end, text);
      await p.waitForFunction((e) => document.querySelector(`#bk-${e}-list [data-kind="typed"]`), end);
      await p.keyboard.press("Escape");
    };
    const ends = {
      "outside-hourly": async (p) => {
        await p.click('label[for="bk-hour"]');
        await typed(p, "from", "806 6th Street, Secaucus, NJ");
      },
      "outside-us": async (p) => {
        await typed(p, "from", "806 6th Street, Secaucus, NJ");
        await typed(p, "to", "Vancouver, BC V6B 1A1");
      },
    };
    for (const [what, pick] of [["an hourly booking typed outside New York City and not picked", "outside-hourly"], ["a trip outside the United States", "outside-us"]]) {
      await check(`B196 at ${width} ${what} that our dispatch team prices asks the child, infant and booster seat counts on the Child seats row of step 1, above the cars and the request text and its notes, and both the WhatsApp and the email text list each chosen type, with CLS 0`, async () => {
        const p = await open(ctx, G, "/book");
        await ends[pick](p);
        await pickDate(p, "#bk-date-btn", DATE);
        await setTime(p, "09:00");
        await p.click("#bk-view");
        await settle(p, 600);
        await p.waitForSelector(`#q-${pick}`, { state: "visible" });
        await pax(p, pick === "outside-us" ? 3 : 8);
        await settle(p, 300);
        await p.waitForSelector(`#q-${pick}`, { state: "visible" });
        await settle(p, 600);
        assert.deepEqual([await p.getAttribute("#book-form", "data-step"), await p.isVisible("#bk-xr-kids-b"), await p.isVisible("#bk-xr-pets-b"), await p.evaluate(() => document.getElementById("bk-kids").parentElement.id), await p.evaluate(() => document.getElementById("bk-pets").parentElement.id)], ["options", true, true, "bk-xr-kids-d", "bk-xr-pets-d"]);
        const ys = await p.evaluate((q) => ["#bk-xr-kids-b", "#bk-cards", `#q-${q} p`, "#bk-qnotes"].map((s) => Math.round(document.querySelector(s).getBoundingClientRect().top)), pick);
        assert.ok(ys.every((y, i) => !i || y > ys[i - 1]), `seats row, cars, request text, notes ${ys}`);
        assert.equal(await p.textContent("#bk-qnotes-h"), "For example each child's age, weight and height, your dog's size or large luggage.");
        await settle(p, 700);
        await p.evaluate(() => ((window.__cls = 0), (window.__shifts = [])));
        await seats(p, "infant", 1);
        await seats(p, "booster", 2);
        await settle(p, 900);
        const lines = "\nInfant seats: 1\nBooster seats: 2\n";
        const wa = await waText(p, "#q-wa"), mail = decodeURIComponent((await p.getAttribute("#q-mail", "href")).split("&body=")[1] || "");
        for (const t of [wa, mail]) assert.ok(t.includes(lines) || t.endsWith(lines.slice(0, -1)), t);
        assert.ok(!wa.includes("Child seats:"), wa);
        const [value, shifts] = await cls(p);
        assert.equal(value, 0, shifts.join(" | "));
        assert.deepEqual([p.errors, p.failed], [[], []]);
        await p.close();
      });
    }
    await ctx.close();
  }
  {
    const ctx = await context(Q, { viewport: { width: 390, height: 844 } });
    await check("B196 at 390 with payments paused the prices show with the paused request on step 1, the seat counts sit behind the Child seats row, and the WhatsApp and email texts list the seats with a total that includes them", async () => {
      const p = await open(ctx, Q, "/book");
      await trip(p);
      await view(p);
      await p.waitForSelector("#q-paused", { state: "visible" });
      await settle(p, 600);
      await plain(p);
      assert.deepEqual([await p.isVisible("#bk-xr-kids-b"), await p.evaluate(() => document.getElementById("bk-kids").parentElement.id), await p.isVisible("#bk-next")], [true, "bk-xr-kids-d", false]);
      await pax(p, 3);
      await settle(p, 600);
      await seats(p, "toddler", 1);
      await seats(p, "booster", 1);
      await settle(p, 900);
      const total = cash(TOTAL + 2 * CHILD_SEAT_CENTS);
      assert.equal(await p.$eval("#price-total", (x) => (x.firstChild || {}).textContent || ""), total);
      const wa = await waText(p, "#q-wa"), mail = decodeURIComponent((await p.getAttribute("#q-mail", "href")).split("&body=")[1] || "");
      for (const t of [wa, mail]) assert.ok(t.endsWith(`\nPassengers: 3\nVehicle: Business SUV\nChild seats: 1\nBooster seats: 1\nTotal shown: ${total}`), t);
      assert.deepEqual(p.errors, []);
      await p.close();
    });
    await ctx.close();
  }
  {
    const ctx = await context(P, { viewport: { width: 1440, height: 900 }, forcedColors: "active" });
    await check("B196 forced colors: each seat count stepper button has a CanvasText border, and a button that is off is drawn in GrayText", async () => {
      const p = await open(ctx, P, "/book");
      await trip(p);
      await view(p);
      await priced(p);
      await next(p);
      await priced(p);
      const look = await p.$$eval("#bk-kids .bk-stepper button", (b) => b.map((x) => { const c = getComputedStyle(x); return [x.getAttribute("aria-disabled"), c.borderTopStyle, c.borderTopWidth, c.color, c.borderTopColor]; }));
      const system = await p.evaluate(() => ["CanvasText", "GrayText"].map((k) => { const e = document.createElement("i"); e.style.color = k; document.body.append(e); const c = getComputedStyle(e).color; e.remove(); return c; }));
      assert.notEqual(system[0], system[1]);
      assert.deepEqual(look.map((x) => x[0]), ["true", "false", "true", "false", "true", "false"], "Fewer is off at 0 and More can be pressed");
      for (const [off, style, width, color, border] of look) assert.deepEqual([style, width, off === "true" ? [color, border] : border], ["solid", "1px", off === "true" ? [system[1], system[1]] : system[0]], JSON.stringify(look));
      assert.deepEqual(p.errors, []);
      await p.close();
    });
    await ctx.close();
  }
  {
    const ctx = await context(P, { viewport: { width: 390, height: 844 }, javaScriptEnabled: false });
    await check("B197 without javascript a trip with no end in New York City and no route lands on the request without the by the hour sentence, which that pickup cannot book, and a pickup in New York City keeps it", async () => {
      const p = await open(ctx, P, "/book");
      const send = async (from, to) => {
        await p.goto(`${P.base}/book`, { waitUntil: "load" });
        await p.fill("#bk-from", from);
        await p.fill("#bk-to", to);
        await p.fill("#bk-date", DATE);
        await setTime(p, "09:00");
        await details(p);
        await Promise.all([p.waitForURL(/\/book#q-no-airport/), payTip(p)]);
        return [new URL(p.url()).hash, await p.evaluate(() => [...document.querySelectorAll("#quote .bk-q")].filter((e) => e.getClientRects().length).map((e) => [e.id, e.querySelector("p").textContent]))];
      };
      assert.deepEqual(await send("806 6th Street, Secaucus, NJ", "Niagara Falls, NY 14303"), ["#q-no-airport-short", [["q-no-airport-short", REASONS["no-airport"].short]]]);
      assert.deepEqual(await send("277 Bedford Ave, Brooklyn, NY 11211", "Greenwich, CT 06830"), ["#q-no-airport", [["q-no-airport", REASONS["no-airport"].text]]]);
      assert.equal(REASONS["no-airport"].short, "We can't price this trip online. We'll send you a price.");
      assert.equal(await p.isVisible("#q-wa"), true);
      await p.close();
    });
    await ctx.close();
  }
}

{
  const { SMALL_DOG_CENTS, LARGE_DOG_CENTS, CHILD_SEAT_CENTS } = await api("_rates.mjs");
  const { ERRORS } = await api("_copy.mjs");
  const CENTS = { small: SMALL_DOG_CENTS, large: LARGE_DOG_CENTS };
  const DOG = (size, n) => `${size === "small" ? "Small" : "Large"} dog (${n} x ${cash(CENTS[size])})`;
  const MORE_DOG = (size) => `#bk-pets [aria-label="More ${size} dogs"]`;
  const FEWER_DOG = (size) => `#bk-pets [aria-label="Fewer ${size} dogs"]`;
  const rowsNow = (p) => p.evaluate(() => [...document.querySelectorAll("#price-lines tr:not(.bk-hint)")].map((tr) => [tr.cells[0].textContent, tr.cells[1].textContent]));
  const plus = (list, cents) => list.map((c) => cash(Math.round(Number(c.replace(/[$,]/g, "")) * 100) + cents));
  const dogs = async (p, size, n) => {
    const shut = !(await p.evaluate(() => document.getElementById("bk-xr-pets-d").open));
    if (shut) await p.click("#bk-xr-pets-b");
    for (let i = 0; i < 5; i++) {
      const v = +(await p.inputValue(`#bk-d-${size}`));
      if (v === n) break;
      await p.click(v < n ? MORE_DOG(size) : FEWER_DOG(size));
    }
    if (+(await p.inputValue(`#bk-d-${size}`)) !== n) throw new Error(`the ${size} dog stepper did not reach ${n}`);
    if (shut) await p.click("#bk-xr-pets-d .bk-xr__done");
  };
  const dogSteppers = (p) => p.$$eval("#bk-pets .bk-stepper", (list) => list.map((x) => [x.getAttribute("aria-labelledby"), document.getElementById(x.getAttribute("aria-labelledby")).textContent, x.querySelector("output").textContent, x.firstChild.getAttribute("aria-label"), x.firstChild.getAttribute("aria-disabled"), x.lastChild.getAttribute("aria-label"), x.lastChild.getAttribute("aria-disabled")]));
  const LEGEND = `Dogs ${cash(SMALL_DOG_CENTS)} small, ${cash(LARGE_DOG_CENTS)} large`;
  const HINT = "Charged once per trip. Service animals ride free.";
  for (const [width, height] of [[390, 844], [1440, 900]]) {
    const ctx = await context(P, { viewport: { width, height } });
    await check(`B211 at ${width} dogs on a one way airport trip: the Dogs row of step 1 closes the passengers and luggage card above the cars, its ${width < 1024 ? "bottom sheet" : "popover"} holds the dog counts with both prices from the answer in a one line legend, each count has a stepper of ${width < 1024 ? 44 : 40} px buttons named by its label and described by the dogs hint, the keyboard reaches and presses them, a press on More takes the pending dog line into its row at once, the panel, the total, the cards and the messages add each dog once, More is off at 3 and a press on it shows the dogs message without moving focus or changing a count, the next change clears it, CLS 0 from more than 500 ms after the last typing through the dogs message, and the confirmation keeps both dog rows from the skeleton to the receipt`, async () => {
      const p = await open(ctx, P, "/book");
      await trip(p);
      await view(p);
      await priced(p);
      await plain(p);
      assert.deepEqual([await p.isVisible("#bk-pets"), await p.isVisible("#bk-xr-pets-b"), await p.textContent("#bk-xr-pets-v")], [false, true, "None"], "the dogs wait behind their row on step 1");
      await p.click("#bk-xr-pets-b");
      await p.waitForFunction(() => document.getElementById("bk-xr-pets-d").open);
      assert.deepEqual([await p.textContent("#bk-pets legend"), await p.isVisible("#bk-pets"), await p.isVisible("#bk-pets-n"), await p.isVisible("#e-dogs"), await p.isVisible("#bk-pets-h"), await p.textContent("#bk-pets-h")], [LEGEND, true, false, false, true, HINT]);
      const petsLegend = await p.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.querySelector("#bk-pets legend")); const y = [...r.getClientRects()].filter((x) => x.width).map((x) => x.top + x.height / 2); return y.length > 0 && Math.max(...y) - Math.min(...y) <= 8; });
      assert.equal(petsLegend, true, "the legend with both prices stays on one line");
      assert.deepEqual(await p.$$eval("#bk-pets select", (s) => s.map((x) => [x.name, x.value, getComputedStyle(x).display])), [["small_dogs", "0", "none"], ["large_dogs", "0", "none"]]);
      assert.deepEqual(await dogSteppers(p), [["bk-d-small-l", "Small dog", "0", "Fewer small dogs", "true", "More small dogs", "false"], ["bk-d-large-l", "Large dog", "0", "Fewer large dogs", "true", "More large dogs", "false"]]);
      assert.deepEqual(await p.$$eval("#bk-pets .bk-stepper", (l) => l.map((x) => [x.getAttribute("role"), x.getAttribute("aria-describedby"), x.querySelector("output").getAttribute("aria-live")])), [["group", "bk-pets-h", "polite"], ["group", "bk-pets-h", "polite"]], "each dog count group is named by its label and described by the pets hint, as its select was");
      const sizes = await p.$$eval("#bk-pets .bk-stepper button", (b) => b.map((x) => { const r = x.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }));
      assert.ok(sizes.length === 4 && sizes.every(([w, h]) => w >= (width < 1024 ? 44 : 40) && h >= (width < 1024 ? 44 : 40)), JSON.stringify(sizes));
      assert.equal(await p.evaluate(() => document.getElementById("bk-pets").getBoundingClientRect().right <= document.documentElement.clientWidth), true);
      assert.equal(await p.evaluate(() => document.activeElement.id), "bk-xr-pets-d", "the sheet takes focus when it opens");
      await p.keyboard.press("Tab");
      assert.equal(await p.evaluate(() => document.activeElement.getAttribute("aria-label")), "Fewer small dogs", "Tab goes from the sheet to its first count");
      await p.keyboard.press("Tab");
      assert.equal(await p.evaluate(() => document.activeElement.getAttribute("aria-label")), "More small dogs");
      await settle(p, 700);
      await p.route("**/api/book", async (route) => { await new Promise((r) => setTimeout(r, 900)); await route.continue().catch(() => {}); });
      await p.evaluate(() => ((window.__cls = 0), (window.__shifts = [])));
      await p.evaluate(() => { window.__said = []; document.querySelectorAll("#bk-pets output").forEach((o, i) => new MutationObserver(() => window.__said.push(i)).observe(o, { childList: true, characterData: true, subtree: true })); });
      await p.keyboard.press("Enter");
      assert.deepEqual((await rowsNow(p)).at(-1), [DOG("small", 1), "..."], "the pending dog line takes its row at once");
      assert.equal(await p.inputValue("#bk-d-small"), "1");
      await priced(p);
      assert.deepEqual(await p.evaluate(() => [...new Set(window.__said)]), [0], "only the count that changed is written, so the other live region stays quiet");
      assert.deepEqual(await panel(p), { lines: [...AIRPORT_LINES, [DOG("small", 1), cash(SMALL_DOG_CENTS)]], total: cash(TOTAL + SMALL_DOG_CENTS), notes: NOTES.included + POLICY.later.airport });
      await p.unroute("**/api/book");
      await dogs(p, "large", 2);
      await priced(p);
      await settle(p, 700);
      assert.deepEqual((await panel(p)).lines.slice(-2), [[DOG("small", 1), cash(SMALL_DOG_CENTS)], [DOG("large", 2), cash(2 * LARGE_DOG_CENTS)]]);
      assert.equal(await p.$eval("#bk-tot-v", (x) => x.firstChild.textContent), cash(TOTAL + SMALL_DOG_CENTS + 2 * LARGE_DOG_CENTS));
      const wa = await waText(p, "#q-wa"), mail = decodeURIComponent((await p.getAttribute("#q-mail", "href")).split("&body=")[1] || "");
      for (const t of [wa, mail]) assert.ok(t.endsWith(`\nVehicle: Business SUV\nSmall dogs: 1\nLarge dogs: 2\nTotal shown: ${cash(TOTAL + SMALL_DOG_CENTS + 2 * LARGE_DOG_CENTS)}`), t);
      assert.equal(await p.textContent("#bk-xr-pets-v"), "1 small, 2 large", "the row reads the counts");
      await dogs(p, "large", 3);
      await priced(p);
      assert.deepEqual((await dogSteppers(p)).map((x) => [x[2], x[4], x[6]]), [["1", "false", "false"], ["3", "false", "true"]], "More is off at 3 dogs of a size");
      await p.focus(MORE_DOG("large"));
      await p.keyboard.press("Enter");
      await p.waitForSelector("#e-dogs", { state: "visible" });
      assert.deepEqual([await p.textContent("#e-dogs"), await p.getAttribute("#bk-pets", "aria-invalid"), await p.getAttribute("#bk-pets", "aria-describedby"), await p.evaluate(() => document.activeElement.getAttribute("aria-label")), await p.inputValue("#bk-d-large"), await p.textContent("#bk-status"), await p.isVisible("#e-child_seats")], [ERRORS.dogs.text, "true", "e-dogs", "More large dogs", "3", ERRORS.dogs.text, false]);
      await settle(p, 700);
      await p.click(FEWER_DOG("large"));
      assert.deepEqual([await p.isVisible("#e-dogs"), await p.getAttribute("#bk-pets", "aria-invalid"), await p.inputValue("#bk-d-large")], [false, null, "2"], "the next press clears the dogs message in the same task");
      await priced(p);
      await settle(p, 700);
      const [value, shifts] = await cls(p);
      assert.equal(value, 0, shifts.join(" | "));
      await p.evaluate(() => { const s = document.getElementById("bk-d-small"); s.add(new Option("4", "4")); s.value = "4"; s.dispatchEvent(new Event("change", { bubbles: true })); });
      await p.waitForSelector("#e-dogs", { state: "visible" });
      assert.deepEqual([await p.textContent("#e-dogs"), await p.getAttribute("#bk-pets", "aria-invalid")], [ERRORS.dogs.text, "true"], "the server keeps the limit");
      await p.evaluate(() => { const s = document.getElementById("bk-d-small"); s.value = "1"; s.lastElementChild.remove(); s.dispatchEvent(new Event("change", { bubbles: true })); });
      await priced(p);
      await p.waitForSelector("#e-dogs", { state: "hidden" });
      await p.click("#bk-xr-pets-d .bk-xr__done");
      await settle(p, 400);
      assert.deepEqual(await cards(p), plus(JFK_CARDS, SMALL_DOG_CENTS + 2 * LARGE_DOG_CENTS), "every card total includes the dogs");
      await next(p);
      await details(p);
      await priced(p);
      assert.equal(await p.isVisible("#bk-pets"), false, "step 2 shows no dog counts");
      await p.route("**/api/book?session_id=*", async (route) => { await new Promise((r) => setTimeout(r, 900)); await route.continue().catch(() => {}); });
      await p.evaluate(() => ((window.__cls = 0), (window.__shifts = [])));
      await Promise.all([p.waitForURL(/\/booking-confirmed/), payTip(p)]);
      assert.deepEqual(await p.$$eval("#cf-lines tr", (r) => r.map((x) => x.cells[0].textContent)), ["Fare", "Service fee", "Tolls", DOG("small", 1), DOG("large", 2)], "the skeleton already has both dog rows");
      await p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
      await p.waitForTimeout(300);
      assert.deepEqual(await p.$$eval("#cf-lines tr", (r) => r.map((x) => [x.cells[0].textContent, x.cells[1].textContent])), [...AIRPORT_LINES, [DOG("small", 1), cash(SMALL_DOG_CENTS)], [DOG("large", 2), cash(2 * LARGE_DOG_CENTS)]]);
      assert.equal(await p.textContent("#cf-total"), cash(TOTAL + SMALL_DOG_CENTS + 2 * LARGE_DOG_CENTS));
      const [after, moved] = await cls(p);
      assert.equal(after, 0, moved.join(" | "));
      assert.deepEqual([p.errors, p.failed], [[], []]);
      await p.close();
    });
    await ctx.close();
  }
  {
    const ctx = await context(P, { viewport: { width: 390, height: 844 } });
    await check("B212 at 390 dogs are charged once on a round trip and once on an hourly booking, with child seats beside them, and a restored step 1 keeps the dog counts, their lines and the Dogs row", async () => {
      const p = await open(ctx, P, "/book");
      await trip(p);
      await addReturn(p);
      await pickDate(p, "#bk-rdate-btn", RDATE);
      await setTime(p, "18:00", "#bk-rtime");
      await view(p);
      await priced(p);
      await plain(p);
      await dogs(p, "small", 2);
      await priced(p);
      await dogs(p, "large", 1);
      await priced(p);
      await settle(p, 400);
      assert.deepEqual(await panel(p), { lines: [["Fare", cash(2 * FARE)], [L_FEES, cash(2 * FEE)], [L_TOLLS, cash(2 * TOLLS)], [DOG("small", 2), cash(2 * SMALL_DOG_CENTS)], [DOG("large", 1), cash(LARGE_DOG_CENTS)]], total: cash(2 * TOTAL + 2 * SMALL_DOG_CENTS + LARGE_DOG_CENTS), notes: NOTES.included + POLICY.later.airport });
      await settle(p, 400);
      await p.reload({ waitUntil: "load" });
      await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
      await priced(p);
      await settle(p, 400);
      assert.deepEqual([await p.inputValue("#bk-d-small"), await p.inputValue("#bk-d-large"), (await panel(p)).lines.slice(-2), (await dogSteppers(p)).map((x) => [x[2], x[4], x[6]]), await p.textContent("#bk-xr-pets-v")], ["2", "1", [[DOG("small", 2), cash(2 * SMALL_DOG_CENTS)], [DOG("large", 1), cash(LARGE_DOG_CENTS)]], [["2", "false", "false"], ["1", "false", "false"]], "2 small, 1 large"], "a restored step 1 shows the counts on the steppers and on the Dogs row");
      const q = await open(ctx, P, "/book");
      await hourlyTrip(q);
      await plain(q);
      await pax(q, 2);
      await priced(q);
      await q.click("#bk-xr-kids-b");
      await q.click('#bk-kids [aria-label="More child seats"]');
      await q.click("#bk-xr-kids-d .bk-xr__done");
      await priced(q);
      await dogs(q, "large", 2);
      await priced(q);
      await settle(q, 400);
      const { fare, fee: hourFee } = hourlyPrice("suv-suburban", 3);
      assert.deepEqual(await panel(q), { lines: [["Fare, 3 hours", cash(fare)], [L_FEES, cash(hourFee)], [`Child seats (1 x ${cash(CHILD_SEAT_CENTS)})`, cash(CHILD_SEAT_CENTS)], [DOG("large", 2), cash(2 * LARGE_DOG_CENTS)]], total: cash(hourly("suv-suburban") + CHILD_SEAT_CENTS + 2 * LARGE_DOG_CENTS), notes: POLICY.later.hourly });
      assert.ok((await waText(q, "#q-wa")).includes("\nChild seats: 1\nLarge dogs: 2\n"));
      assert.deepEqual([p.errors, q.errors], [[], []]);
      await p.close();
      await q.close();
    });
    await ctx.close();
  }
  {
    const ctx = await context(P, { viewport: { width: 390, height: 844 }, javaScriptEnabled: false });
    await check("B213 without javascript the booking form asks the small and large dog counts, 0 to 3, with the hint and a link to the price, a dogs answer from the server lands on its message, and a booking with dogs pays each dog line once with the total", async () => {
      const p = await open(ctx, P, "/book");
      assert.deepEqual([await p.isVisible("#bk-pets"), (await p.textContent("#bk-pets legend")).trim(), await p.isVisible("#bk-pets-h"), await p.isVisible("#bk-pets-n"), await p.getAttribute("#bk-pets-n a", "href"), await p.isVisible("#e-dogs"), await p.$$eval("#bk-pets select", (s) => s.map((x) => [x.name, [...x.options].map((o) => o.value).join(" "), x.value]))], [true, "Dogs", true, true, "/rates#add-ons", false, [["small_dogs", "0 1 2 3", "0"], ["large_dogs", "0 1 2 3", "0"]]]);
      assert.deepEqual([await p.textContent("label[for=bk-d-small]"), await p.textContent("label[for=bk-d-large]")], ["Small dog", "Large dog"]);
      await p.goto(`${P.base}/book#e-dogs`, { waitUntil: "load" });
      assert.deepEqual([await p.isVisible("#e-dogs"), await p.textContent("#e-dogs")], [true, ERRORS.dogs.text]);
      await p.goto(`${P.base}/book`, { waitUntil: "load" });
      await p.fill("#bk-from", "John F. Kennedy (JFK)");
      await p.fill("#bk-to", "350 5th Ave, New York, NY 10118");
      await p.fill("#bk-date", DATE);
      await setTime(p, "09:00");
      await p.selectOption("#bk-d-small", "1");
      await p.selectOption("#bk-d-large", "3");
      await details(p);
      await Promise.all([p.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/, { waitUntil: "commit" }), payTip(p)]);
      const session = await (await fetch(`${P.base}/api/book?session_id=${new URL(p.url()).searchParams.get("session_id")}`)).json();
      assert.deepEqual([session.lines.map((l) => [l.label, l.cents]), session.total_cents], [[["Fare", FARE], [L_FEES, FEE], [L_TOLLS, TOLLS], [DOG("small", 1), SMALL_DOG_CENTS], [DOG("large", 3), 3 * LARGE_DOG_CENTS]], TOTAL + SMALL_DOG_CENTS + 3 * LARGE_DOG_CENTS], "without JavaScript the JFK pickup keeps the Curbside pickup it opens on");
      await p.close();
    });
    await ctx.close();
  }
  for (const [width, height] of [[390, 844], [1440, 900]]) {
    const ctx = await context(G, { viewport: { width, height } });
    await check(`B214 at ${width} a trip outside the United States that our dispatch team prices asks the dog counts on the Dogs row of step 1, after the child seats and above the cars, the request text and its notes, and both the WhatsApp and the email text list each chosen size, with CLS 0`, async () => {
      const p = await open(ctx, G, "/book");
      for (const [end, text] of [["from", "806 6th Street, Secaucus, NJ"], ["to", "Vancouver, BC V6B 1A1"]]) {
        await type(p, end, text);
        await p.waitForFunction((e) => document.querySelector(`#bk-${e}-list [data-kind="typed"]`), end);
        await p.keyboard.press("Escape");
      }
      await pickDate(p, "#bk-date-btn", DATE);
      await setTime(p, "09:00");
      await p.click("#bk-view");
      await settle(p, 600);
      await p.waitForSelector("#q-outside-us", { state: "visible" });
      await settle(p, 600);
      assert.deepEqual([await p.getAttribute("#book-form", "data-step"), await p.isVisible("#bk-xr-pets-b"), await p.evaluate(() => [document.getElementById("bk-pets").parentElement.id, document.getElementById("bk-xr-pets").previousElementSibling.id]), await p.textContent("#bk-pets legend")], ["options", true, ["bk-xr-pets-d", "bk-xr-kids"], LEGEND]);
      const ys = await p.evaluate(() => ["#bk-xr-pets-b", "#bk-cards", "#q-outside-us p", "#bk-qnotes"].map((s) => Math.round(document.querySelector(s).getBoundingClientRect().top)));
      assert.ok(ys.every((y, i) => !i || y > ys[i - 1]), `dogs row, cars, request text, notes ${ys}`);
      await settle(p, 700);
      await p.evaluate(() => ((window.__cls = 0), (window.__shifts = [])));
      await dogs(p, "small", 2);
      await dogs(p, "large", 1);
      await settle(p, 900);
      const lines = "\nSmall dogs: 2\nLarge dogs: 1";
      const wa = await waText(p, "#q-wa"), mail = decodeURIComponent((await p.getAttribute("#q-mail", "href")).split("&body=")[1] || "");
      for (const t of [wa, mail]) assert.ok(t.includes(`${lines}\n`) || t.endsWith(lines), t);
      const [value, shifts] = await cls(p);
      assert.equal(value, 0, shifts.join(" | "));
      assert.deepEqual([p.errors, p.failed], [[], []]);
      await p.close();
    });
    await ctx.close();
  }
  {
    const ctx = await context(P, { viewport: { width: 390, height: 844 }, forcedColors: "active" });
    await check("B214 forced colors: each dog count stepper button has a CanvasText border, and a button that is off is drawn in GrayText", async () => {
      const p = await open(ctx, P, "/book");
      await trip(p);
      await view(p);
      await priced(p);
      await next(p);
      await priced(p);
      const look = await p.$$eval("#bk-pets .bk-stepper button", (b) => b.map((x) => { const c = getComputedStyle(x); return [x.getAttribute("aria-disabled"), c.borderTopStyle, c.borderTopWidth, c.color, c.borderTopColor]; }));
      const system = await p.evaluate(() => ["CanvasText", "GrayText"].map((k) => { const e = document.createElement("i"); e.style.color = k; document.body.append(e); const c = getComputedStyle(e).color; e.remove(); return c; }));
      assert.deepEqual(look.map((x) => x[0]), ["true", "false", "true", "false"], "Fewer is off at 0 and More can be pressed");
      for (const [off, style, width, color, border] of look) assert.deepEqual([style, width, off === "true" ? [color, border] : border], ["solid", "1px", off === "true" ? [system[1], system[1]] : system[0]], JSON.stringify(look));
      assert.deepEqual(p.errors, []);
      await p.close();
    });
    await ctx.close();
  }
}

{
  const ctx = await context(G, { viewport: { width: 390, height: 844 } });
  await check("B221 with GOOGLE_MOCK by the hour from 1332 Clinton Street, Hoboken, NJ, picked from the list, 4 hours in a Business Premium SUV for 5 passengers at 5:40 PM shows $470.40 with the hourly lines and pays through to the confirmation", async () => {
    const p = await open(ctx, G, "/book");
    await p.click('label[for="bk-hour"]');
    await place(p, "from", "1332 clinton", "1332 Clinton Street");
    await p.waitForFunction(() => /^v1\./.test(document.getElementById("bk-from-ticket").value));
    await p.selectOption("#bk-hours", "4");
    await pickDate(p, "#bk-date-btn", DATE);
    await setTime(p, "17:40");
    await view(p);
    await priced(p);
    await pax(p, 5);
    await p.click('label[for="bk-c-premium"]');
    await p.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(hourly("premium", 4)));
    assert.deepEqual(await panel(p), { lines: [["Fare, 4 hours", "$420.00"], [L_FEES, "$50.40"]], total: cash(hourly("premium", 4)), notes: NOTES.hourly });
    assert.equal(await p.isVisible("#q-outside-hourly"), false);
    await next(p);
    assert.equal(await p.evaluate(() => document.querySelectorAll("[name=tip]:checked").length), 0, "no tip is chosen before the tip dialog");
    await details(p);
    const [post] = await Promise.all([p.waitForRequest((r) => r.url().endsWith("/api/book") && JSON.parse(r.postData() || "{}").action === "pay"), p.waitForURL(/\/booking-confirmed/), payTip(p)]);
    const sent = JSON.parse(post.postData());
    assert.deepEqual(["trip_type", "from_text", "hours", "class", "passengers", "time", "tip"].map((k) => sent[k]), ["hour", "1332 Clinton Street, Hoboken, NJ", "4", "premium", "5", "17:40", "0"]);
    assert.ok(!Object.keys(sent).some((k) => /lat|lng|near|location/.test(k)), Object.keys(sent).join(" "));
    await p.waitForSelector("#cf-receipt", { state: "visible" });
    assert.equal(await p.textContent("#cf-total"), cash(hourly("premium", 4)));
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await check("B222 with GOOGLE_MOCK by the hour from a pickup typed and not picked shows the hourly price request, and a pick in Stamford, CT, shows the price with the 12% service fee", async () => {
    const p = await open(ctx, G, "/book");
    await p.click('label[for="bk-hour"]');
    await pickDate(p, "#bk-date-btn", DATE);
    await setTime(p, "17:40");
    await place(p, "from", "1332 Clinton St, Hoboken, NJ 07030", "");
    await p.click("#bk-view");
    await p.waitForSelector("#q-outside-hourly", { state: "visible" });
    assert.equal((await p.textContent("#q-outside-hourly p")).trim(), "For this pickup, we'll send you a price.");
    assert.equal(await p.isVisible("#price"), false);
    assert.deepEqual(p.errors, []);
    await p.close();
    const q = await open(ctx, G, "/book");
    await q.click('label[for="bk-hour"]');
    await place(q, "from", "30 station pla", "30 Station Place");
    await q.waitForFunction(() => /^v1\./.test(document.getElementById("bk-from-ticket").value));
    await q.selectOption("#bk-hours", "4");
    await pickDate(q, "#bk-date-btn", DATE);
    await setTime(q, "17:40");
    await view(q);
    await priced(q);
    await plain(q);
    await pax(q, 5);
    await q.click('label[for="bk-c-premium"]');
    await q.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(hourly("premium", 4)));
    assert.deepEqual(await panel(q), { lines: [["Fare, 4 hours", "$420.00"], [L_FEES, "$50.40"]], total: cash(hourly("premium", 4)), notes: NOTES.hourly });
    assert.equal(await q.isVisible("#q-outside-hourly"), false);
    assert.deepEqual(q.errors, []);
    await q.close();
  });
  await check("B223 with GOOGLE_MOCK by the hour from Newark Liberty (EWR) for a 10-hour day in a Business SUV offers meet and greet inside the terminal, shows $1,064.00 and $1,089.00 with it, and pays through to the confirmation", async () => {
    const p = await open(ctx, G, "/book");
    await p.click('label[for="bk-hour"]');
    await place(p, "from", "newark", "Newark Liberty (EWR)");
    await p.selectOption("#bk-hours", "10");
    await pickDate(p, "#bk-date-btn", DATE);
    await setTime(p, "09:00");
    await view(p);
    await priced(p);
    await p.click('label[for="bk-c-suv"]');
    await p.check("#bk-meet-no");
    await p.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(hourly("suv-suburban", 10)));
    assert.deepEqual(await panel(p), { lines: [["Fare, 10 hours", "$950.00"], [L_FEES, "$114.00"]], total: cash(hourly("suv-suburban", 10)), notes: NOTES.hourly });
    assert.equal(await p.isVisible("#bk-meet-f"), true);
    assert.deepEqual(await p.evaluate(() => [document.getElementById("bk-meet").parentNode.querySelector(".bk-mrow__t").textContent, document.getElementById("bk-meet-bc").textContent, document.getElementById("bk-meet-p").textContent]), ["Inside pickup", "Your driver waits inside near baggage claim with a name sign. ", "+$25.00"]);
    await p.check("#bk-meet");
    await p.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(hourly("suv-suburban", 10) + MEET_AND_GREET));
    assert.deepEqual((await panel(p)).lines, [...[["Fare, 10 hours", "$950.00"], [L_FEES, "$114.00"]], ["Meet and greet", "$25.00"]]);
    assert.equal(await p.evaluate(() => document.querySelectorAll("[name=tip]:checked").length), 0, "no tip is chosen before the tip dialog");
    await next(p);
    await details(p);
    const [post] = await Promise.all([p.waitForRequest((r) => r.url().endsWith("/api/book") && JSON.parse(r.postData() || "{}").action === "pay"), p.waitForURL(/\/booking-confirmed/), payTip(p)]);
    const sent = JSON.parse(post.postData());
    assert.deepEqual(["trip_type", "from_text", "from_id", "hours", "class", "meet", "tip"].map((k) => sent[k]), ["hour", "Newark Liberty (EWR)", "ewr", "10", "suv", "1", "0"]);
    await p.waitForSelector("#cf-receipt", { state: "visible" });
    assert.equal(await p.textContent("#cf-total"), cash(hourly("suv-suburban", 10) + MEET_AND_GREET));
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await check("B224 with GOOGLE_MOCK by the hour from Teterboro (TEB) offers meet and greet in the FBO lobby, and a Westchester address picked from the list shows the same 12% service fee in the price", async () => {
    const p = await open(ctx, G, "/book");
    await p.click('label[for="bk-hour"]');
    await place(p, "from", "teterboro", "Teterboro (TEB)");
    await p.selectOption("#bk-hours", "4");
    await pickDate(p, "#bk-date-btn", DATE);
    await setTime(p, "09:00");
    await view(p);
    await priced(p);
    await p.click('label[for="bk-c-suv"]');
    await p.check("#bk-meet-no");
    await p.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(hourly("suv-suburban", 4)));
    assert.equal(await p.isVisible("#bk-meet-f"), true);
    assert.deepEqual(await p.evaluate(() => [document.getElementById("bk-meet").parentNode.querySelector(".bk-mrow__t").textContent, document.getElementById("bk-meet-bc").textContent]), ["Inside pickup", "Your driver waits in the FBO lobby with a name sign. "]);
    await p.check("#bk-meet");
    await p.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(hourly("suv-suburban", 4) + MEET_AND_GREET));
    assert.deepEqual(p.errors, []);
    await p.close();
    const q = await open(ctx, G, "/book");
    await q.click('label[for="bk-hour"]');
    await place(q, "from", "2 popham", "2 Popham Road");
    await q.waitForFunction(() => /^v1\./.test(document.getElementById("bk-from-ticket").value));
    await q.selectOption("#bk-hours", "4");
    await pickDate(q, "#bk-date-btn", DATE);
    await setTime(q, "09:00");
    await view(q);
    await priced(q);
    await plain(q);
    await q.click('label[for="bk-c-suv"]');
    await q.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(hourly("suv-suburban", 4)));
    assert.deepEqual(await panel(q), { lines: [["Fare, 4 hours", "$380.00"], [L_FEES, "$45.60"]], total: cash(hourly("suv-suburban", 4)), notes: NOTES.hourly });
    await next(q);
    assert.equal(await q.isVisible("#bk-meet-f"), false);
    assert.deepEqual(q.errors, []);
    await q.close();
  });
  await ctx.close();
}

{
  const { CHILD_SEAT_CENTS } = await api("_rates.mjs");
  const { REASONS, HEADINGS, CHILD_LIMITS } = await api("_copy.mjs");
  const NAMED = { toddler: "child", infant: "infant", booster: "booster" };
  const more = (type) => `#bk-kids [aria-label="More ${NAMED[type]} seats"]`;
  const FEWER_SEATS = (type) => `#bk-kids [aria-label="Fewer ${NAMED[type]} seats"]`;
  const state = (p) => p.evaluate(() => ({
    cards: [...document.querySelectorAll(".bk-card")].map((l) => [l.firstChild.dataset.v || l.firstChild.value, l.classList.contains("is-small"), (l.querySelector(".bk-card__price .bk-fig") || {}).textContent]),
    blocks: [...document.querySelectorAll("#quote .bk-q")].filter((e) => e.getClientRects().length).map((e) => [e.id, e.querySelector("h3").textContent, e.querySelector("p").textContent]),
    shown: ["price", "q-mail", "q-wa", "q-fix"].map((id) => document.getElementById(id).checkVisibility()),
    fix: document.getElementById("q-fix").textContent,
    bar: document.getElementById("bk-bar-q").textContent,
    picked: document.querySelector("[name=class]:checked").value,
    wide: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  }));
  const block = (r) => [[`q-${r}`, HEADINGS[REASONS[r].group], REASONS[r].text]];
  const fixBlock = (r) => [[`q-${r}`, HEADINGS[REASONS[r].group], REASONS[r].text.replace(/,? or send (us )?the trip( for a price)?\./, ".")]];
  const vans = (extra) => JFK_CARDS.slice(6).map((c, i) => [SPRINTERS[i], false, cash(Math.round(Number(c.replace(/[$,]/g, "")) * 100) + extra)]);
  const at = (cls, extra) => [cls, false, cash(START_OF(cls, "jfk") + extra)];
  const settledCards = async (p) => { await p.waitForFunction(() => !document.querySelector(".bk-card__price .bk-sk") && !document.getElementById("price-total").getAttribute("aria-busy") && !document.getElementById("bk-wait").textContent.startsWith("Finding")); await p.waitForTimeout(400); };
  const KID_REASONS = /^(Needs an adult|Fits \d child seats?|Fits \d with 1 adult|No room for child seats)$/;
  const rows = (p) => p.$$eval(".bk-card", (ls, re) => ls.filter((l) => new RegExp(re).test((l.querySelector(".bk-card__price .bk-fig") || {}).textContent || "")).map((l) => {
    const c = l.querySelector(".bk-card__price"), n = l.querySelector(".bk-card__name"), walk = document.createTreeWalker(n, NodeFilter.SHOW_TEXT), r = document.createRange();
    let whole = true;
    for (let t = walk.nextNode(); t; t = walk.nextNode()) for (const m of t.textContent.matchAll(/\S+/g)) { r.setStart(t, m.index); r.setEnd(t, m.index + m[0].length); whole &&= r.getClientRects().length === 1; }
    return [l.firstChild.value, c.classList.contains("is-q"), c.classList.contains("is-fit"), n.getBoundingClientRect().width >= 120, whole];
  }), KID_REASONS.source);
  const ownRow = (cls) => [cls, true, false, true, true];
  const said = (p) => p.evaluate(() => { const t = document.querySelector("#bk-xr-kids-d .bk-xr__tot"), s = t.querySelector(":scope > .sr-only"); return [document.getElementById("bk-pax").value, document.querySelector("#bk-pax-f output").textContent, t.getAttribute("aria-live"), s ? s.textContent : ""]; });
  const moreOff = (p) => p.$$eval("#bk-kids .bk-stepper", (l) => l.map((x) => x.lastChild.getAttribute("aria-disabled")));
  for (const [width, height] of [[320, 700], [390, 844], [1440, 900]]) {
    const ctx = await context(P, { viewport: { width, height } });
    await check(`B225 at ${width} the child seat limits per class: the Executive Sedan, Electric Class and First Class take 1 child seat, a Business SUV or Business Premium SUV needs an adult and takes up to 3, or 2 with only 1 adult, 3 with 2 adults and 3 children and none with 6 passengers, a card over its limit turns off with a short reason, the chosen one shows its request block with Email and WhatsApp and Show cars that fit, and the short limits are stated in the seats sheet, the full rules in the request block`, async () => {
      const p = await open(ctx, P, "/book");
      await trip(p);
      await view(p);
      await priced(p);
      await plain(p);
      await pax(p, 2);
      await p.click('label[for="bk-c-sedan"]');
      await priced(p);
      await p.click("#bk-xr-kids-b");
      assert.deepEqual([await p.isVisible("#bk-kids-l"), (await p.textContent("#bk-kids-l")).trim()], [true, "An Executive Sedan, Electric Class or First Class takes 1 child seat, an SUV up to 3, none with 6 passengers."]);
      await p.click(more("infant"));
      await priced(p);
      assert.equal((await panel(p)).total, cash(START_OF("sedan", "jfk") + CHILD_SEAT_CENTS), "an Executive Sedan takes 1 child seat");
      await p.click(more("booster"));
      await p.waitForSelector("#q-child-seats", { state: "visible" });
      let s = await state(p);
      assert.deepEqual([await p.inputValue("#bk-pax"), s.blocks, s.shown, s.fix, s.bar, s.wide], ["3", fixBlock("child-seats"), [false, false, false, true], "Show cars that fit", "Too many child seats for this car", 0], "the second seat makes 3 passengers, and an SUV takes 2 children with 1 adult, so Show cars that fit takes the place of Email and WhatsApp");
      assert.equal(await p.textContent("#bk-xr-kids-d .bk-xr__sum"), "Too many child seats for this car", "the open sheet says why the car is off");
      assert.ok(REASONS["child-seats"].text.startsWith(CHILD_LIMITS.sedan.replace(/ car takes 1 child seat\.$/, " takes 1 child seat, an SUV up to 3, ")) && REASONS["child-seats"].text === `${(await p.textContent("#bk-kids-l")).trim()} Choose another car or send the trip.`, "the request block states the limits");
      await p.click("#bk-xr-kids-d .bk-xr__done");
      await pax(p, 2);
      await settledCards(p);
      s = await state(p);
      assert.deepEqual([s.blocks, s.shown, s.fix, s.bar, s.wide], [block("child-seats"), [false, true, true, false], "Show cars that fit", "Too many child seats for this car", 0], "back at 2 passengers the 2 child seats leave no adult, so no car takes them");
      assert.deepEqual(s.cards, [["suv", true, "Needs an adult"], ["premium", true, "Needs an adult"], ["vip", true, "Needs an adult"], ["first", true, "Fits 1 child seat"], ["sedan", true, "Fits 1 child seat"], ["electric", true, "Fits 1 child seat"], ...SPRINTERS.map((v) => [v, true, "Needs an adult"])], "2 passengers with 2 child seats, so no adult, and every Sprinter needs one too");
      assert.equal(await p.getByRole("radio", { name: "Executive Sedan Fits 1 child seat", exact: true }).count(), 1);
      assert.equal(await p.getByRole("radio", { name: "First Class Fits 1 child seat", exact: true }).count(), 1);
      if (await p.isVisible("#bk-sx")) await p.click("#bk-sx");
      assert.deepEqual(await rows(p), [...["suv", "premium", "vip", "first", "sedan", "electric"].map(ownRow), ...Array(6).fill(ownRow("sprinter"))], "a child seat reason sits on its own row under a name that keeps its words whole, the Sprinters too");
      await pax(p, 3);
      await settledCards(p);
      s = await state(p);
      assert.deepEqual(s.cards, [at("suv", 2 * CHILD_SEAT_CENTS), at("premium", 2 * CHILD_SEAT_CENTS), at("vip", 2 * CHILD_SEAT_CENTS), ["first", true, "Fits 1 child seat"], ["sedan", true, "Fits 1 child seat"], ["electric", true, "Fits 1 child seat"], ...vans(2 * CHILD_SEAT_CENTS)], "1 adult and 2 children fit an SUV");
      assert.deepEqual([s.picked, s.blocks], ["sedan", fixBlock("child-seats")]);
      await p.click("#q-fix");
      await priced(p);
      assert.deepEqual([(await state(p)).picked, (await panel(p)).total], ["suv", cash(START_OF("suv", "jfk") + 2 * CHILD_SEAT_CENTS)], "Show cars that fit picks the first car that takes the seats");
      await pax(p, 4);
      await priced(p);
      await p.click('label[for="bk-c-sprinter-executive"]');
      await priced(p);
      await p.click("#bk-xr-kids-b");
      await p.click(more("toddler"));
      await priced(p);
      await p.click("#bk-xr-kids-d .bk-xr__done");
      await p.click('label[for="bk-c-suv"]');
      await p.waitForSelector("#q-one-adult", { state: "visible" });
      s = await state(p);
      assert.deepEqual([s.blocks, s.shown, s.bar], [fixBlock("one-adult"), [false, false, false, true], "Too many child seats for 1 adult"]);
      await settledCards(p);
      s = await state(p);
      assert.deepEqual(s.cards, [["suv", true, "Fits 2 with 1 adult"], ["premium", true, "Fits 2 with 1 adult"], ["vip", true, "Fits 2 with 1 adult"], ["first", true, "Seats 3"], ["sedan", true, "Seats 3"], ["electric", true, "Seats 3"], ...vans(3 * CHILD_SEAT_CENTS)], "1 adult and 3 children");
      assert.deepEqual(await rows(p), ["suv", "premium", "vip"].map(ownRow));
      assert.deepEqual(await p.$$eval("#bk-p-first, #bk-p-sedan", (c) => c.map((x) => [x.classList.contains("is-fit"), x.classList.contains("is-q")])), [[true, false], [true, false]], "a short seat count keeps its place by the name");
      await pax(p, 5);
      await settledCards(p);
      s = await state(p);
      assert.deepEqual([s.picked, s.blocks, s.cards.slice(0, 3), (await panel(p)).total, await p.isVisible("#bk-next")], ["suv", [], [at("suv", 3 * CHILD_SEAT_CENTS), at("premium", 3 * CHILD_SEAT_CENTS), at("vip", 3 * CHILD_SEAT_CENTS)], cash(START_OF("suv", "jfk") + 3 * CHILD_SEAT_CENTS), true], "2 adults and 3 children take 3 child seats in an SUV");
      await pax(p, 6);
      await settledCards(p);
      s = await state(p);
      assert.deepEqual([s.picked, s.blocks, s.cards.slice(0, 3)], ["suv", fixBlock("child-seats"), [["suv", true, "No room for child seats"], ["premium", true, "No room for child seats"], ["vip", true, "No room for child seats"]]], "6 passengers take no child seat in an SUV");
      assert.deepEqual(await rows(p), ["suv", "premium", "vip"].map(ownRow), "No room for child seats sits on its own row like the other seat reasons");
      await pax(p, 7);
      await settledCards(p);
      assert.deepEqual((await state(p)).cards.slice(0, 3), [["suv", true, "Seats 6"], ["premium", true, "Seats 6"], ["vip", true, "Seats 6"]], "never more passengers than the car seats");
      assert.deepEqual(p.errors, []);
      await p.close();
    });
    await ctx.close();
  }
  for (const [width, height] of [[390, 844], [1440, 900]]) {
    const ctx = await context(P, { viewport: { width, height } });
    await check(`B260 at ${width} the owner's First Class case, 3 passengers with 3 child seats: First Class takes 1 child seat, so from the second seat its card reads Fits 1 child seat with no price, the third seat makes 4 passengers, more than First Class seats, and back at 3 passengers the price box, Continue and the pay button go, the block and the bar say why, no car is offered since every car needs an adult, a fourth passenger moves the 3 children to the Executive Luxury Sprinter at its JFK total plus the seats, and First Class with 1 seat is priced at its total plus one seat`, async () => {
      const p = await open(ctx, P, "/book");
      await trip(p);
      await view(p);
      await priced(p);
      await plain(p);
      await pax(p, 3);
      await p.click('label[for="bk-c-first"]');
      await priced(p);
      await p.click("#bk-xr-kids-b");
      await p.click(more("toddler"));
      await priced(p);
      assert.deepEqual([(await panel(p)).total, await p.textContent("#bk-xr-kids-d .bk-xr__sum")], [cash(START_OF("first", "jfk") + CHILD_SEAT_CENTS), cash(START_OF("first", "jfk") + CHILD_SEAT_CENTS)], "First Class with 1 child seat is priced");
      for (let i = 0; i < 2; i++) await p.click(more("toddler"));
      await p.waitForSelector("#q-seats", { state: "visible" });
      assert.deepEqual([await p.inputValue("#bk-k-toddler"), await p.inputValue("#bk-pax"), await p.textContent("#bk-xr-kids-d .bk-xr__sum")], ["3", "4", "Too small for 4 passengers"], "the third seat makes 4 passengers, more than First Class seats");
      await p.click("#bk-xr-kids-d .bk-xr__done");
      await pax(p, 3);
      await p.waitForSelector("#q-child-seats", { state: "visible" });
      assert.equal(await p.inputValue("#bk-k-toddler"), "3");
      assert.equal(await p.textContent("#bk-xr-kids-d .bk-xr__sum"), "Too many child seats for this car");
      await settledCards(p);
      const s = await state(p);
      assert.deepEqual(s.cards, [["suv", true, "Needs an adult"], ["premium", true, "Needs an adult"], ["vip", true, "Needs an adult"], ["first", true, "Fits 1 child seat"], ["sedan", true, "Fits 1 child seat"], ["electric", true, "Fits 1 child seat"], ...SPRINTERS.map((v) => [v, true, "Needs an adult"])]);
      assert.deepEqual([s.picked, s.blocks, s.shown, s.bar, await p.isVisible("#bk-next")], ["first", block("child-seats"), [false, true, true, false], "Too many child seats for this car", false], "no price, no way to pay and no car to show for 3 children with no adult");
      assert.ok(!(await cards(p)).some((t) => /\$/.test(t)), "no card shows a price for 3 children with no adult");
      await pax(p, 4);
      await priced(p);
      assert.deepEqual([await p.evaluate(() => document.querySelector("[name=class]:checked").dataset.v), (await panel(p)).total, await p.isVisible("#bk-next")], ["sprinter-executive", cash(AIRPORT_TOTALS["sprinter-executive"].jfk + 3 * CHILD_SEAT_CENTS), true], "with an adult the stepper picks the Executive Luxury Sprinter, the first car that seats 4 with 3 child seats");
      assert.deepEqual([p.errors, p.failed], [[], []]);
      await p.close();
    });
    await check(`B261 at ${width} a Business SUV or Business Premium SUV takes at most SEATS_BY_PASSENGERS child seats for the passenger count: 2 adults and 3 children book 3 child seats at the car's total plus 3 seats, More turns off at 3 seats and a press on it says how many the car takes, 1 adult with the 3 children turns both SUVs off with Fits 2 with 1 adult, 6 passengers turn them off with No room for child seats and Show cars that fit, the Sprinter takes the seats the SUV cannot, and 6 passengers with no seat book the SUV`, async () => {
      const p = await open(ctx, P, "/book");
      await trip(p);
      await view(p);
      await priced(p);
      await plain(p);
      await pax(p, 5);
      await priced(p);
      await p.click("#bk-xr-kids-b");
      for (const type of ["infant", "toddler", "booster"]) { await p.click(more(type)); await priced(p); }
      assert.deepEqual([await p.inputValue("#bk-k-infant"), await p.inputValue("#bk-k-toddler"), await p.inputValue("#bk-k-booster"), (await panel(p)).total], ["1", "1", "1", cash(START_OF("suv", "jfk") + 3 * CHILD_SEAT_CENTS)], "2 adults and 3 children book 3 child seats in a Business SUV");
      assert.deepEqual(await p.$$eval("#bk-kids .bk-stepper", (l) => l.map((x) => x.lastChild.getAttribute("aria-disabled"))), ["true", "true", "true"], "every More is off at the 3 seats a Business SUV takes with 5 passengers");
      await p.click(more("booster"), { force: true });
      await p.waitForSelector("#e-child_seats", { state: "visible" });
      assert.deepEqual([await p.textContent("#e-child_seats"), await p.inputValue("#bk-k-booster"), await p.textContent("#bk-status")], ["A Business SUV with 5 passengers takes up to 3 child seats.", "1", "A Business SUV with 5 passengers takes up to 3 child seats."]);
      await p.click(FEWER_SEATS("booster"));
      await priced(p);
      assert.equal(await p.isVisible("#e-child_seats"), false, "the next change clears the message");
      await p.click(more("booster"));
      await priced(p);
      await p.click("#bk-xr-kids-d .bk-xr__done");
      await p.click('label[for="bk-c-premium"]');
      await priced(p);
      assert.deepEqual([(await panel(p)).total, await p.isVisible("#bk-next")], [cash(START_OF("premium", "jfk") + 3 * CHILD_SEAT_CENTS), true], "2 adults and 3 children book 3 child seats in a Business Premium SUV");
      await pax(p, 4);
      await settledCards(p);
      let s = await state(p);
      assert.deepEqual([s.picked, s.blocks, s.cards.slice(0, 3), s.bar], ["premium", fixBlock("one-adult"), [["suv", true, "Fits 2 with 1 adult"], ["premium", true, "Fits 2 with 1 adult"], ["vip", true, "Fits 2 with 1 adult"]], "Too many child seats for 1 adult"], "1 adult with 3 children");
      await pax(p, 6);
      await settledCards(p);
      s = await state(p);
      assert.deepEqual([s.picked, s.blocks, s.cards.slice(0, 3), s.fix], ["premium", fixBlock("child-seats"), [["suv", true, "No room for child seats"], ["premium", true, "No room for child seats"], ["vip", true, "No room for child seats"]], "Show cars that fit"], "6 passengers leave no room for a child seat");
      await p.click("#q-fix");
      await priced(p);
      assert.deepEqual([await p.evaluate(() => document.querySelector("[name=class]:checked").dataset.v), (await panel(p)).total], ["sprinter-executive", cash(AIRPORT_TOTALS["sprinter-executive"].jfk + 3 * CHILD_SEAT_CENTS)], "the Sprinter takes the child seats");
      await p.click("#bk-xr-kids-b");
      for (const type of ["infant", "toddler", "booster"]) { await p.click(FEWER_SEATS(type)); await priced(p); }
      await p.click("#bk-xr-kids-d .bk-xr__done");
      await p.click('label[for="bk-c-suv"]');
      await priced(p);
      assert.deepEqual([(await panel(p)).total, await p.isVisible("#bk-next")], [cash(START_OF("suv", "jfk")), true], "6 passengers with no child seat book the Business SUV");
      assert.deepEqual([p.errors, p.failed], [[], []]);
      await p.close();
    });
    await check(`B335 at ${width} a child seat counts its child as a passenger: with 1 passenger a seat makes 2 passengers, the Business SUV keeps its price with the seat and the ${width < 1024 ? "sheet" : "popover"} says what changed in one sentence, the third seat makes 4, where a Business SUV takes 2 children with 1 adult and More turns off, a seat less keeps the passengers, and fewer passengers than the seats and an adult bring back Every car needs an adult`, async () => {
      const p = await open(ctx, P, "/book");
      await trip(p);
      await view(p);
      await priced(p);
      await plain(p);
      await p.click("#bk-xr-kids-b");
      await p.waitForFunction(() => document.getElementById("bk-xr-kids-d").open);
      assert.deepEqual([await p.evaluate(() => document.getElementById("bk-xr-kids-d").matches(":modal")), await said(p)], [width < 1024, ["1", "1 passenger", "polite", ""]]);
      await p.click(more("toddler"));
      assert.deepEqual(await said(p), ["2", "2 passengers", "polite", "Changed to 2 passengers for 1 child seat."], "the seat raises the passengers at once and the live total of the open sheet says so");
      await priced(p);
      await p.waitForFunction((t) => document.querySelector("#bk-xr-kids-d .bk-xr__sum").textContent === t, cash(START_OF("suv", "jfk") + CHILD_SEAT_CENTS));
      let s = await state(p);
      assert.deepEqual([s.picked, s.blocks, s.shown[0], s.bar, (await panel(p)).total, await p.isVisible("#q-adult")], ["suv", [], true, "", cash(START_OF("suv", "jfk") + CHILD_SEAT_CENTS), false], "1 adult and 1 child book the Business SUV at its total plus the seat");
      assert.match(await p.locator("#bk-xr-kids-d").ariaSnapshot(), /Changed to 2 passengers for 1 child seat\./, "the sentence is in the accessibility tree of the open sheet");
      await p.click(more("toddler"));
      assert.deepEqual(await said(p), ["3", "3 passengers", "polite", "Changed to 3 passengers for 2 child seats."]);
      await priced(p);
      assert.equal((await panel(p)).total, cash(START_OF("suv", "jfk") + 2 * CHILD_SEAT_CENTS), "1 adult and 2 children book the Business SUV");
      await p.click(more("toddler"));
      assert.deepEqual(await said(p), ["4", "4 passengers", "polite", "Changed to 4 passengers for 3 child seats."], "1 passenger and 3 child seats make 4 passengers");
      await p.waitForSelector("#q-one-adult", { state: "visible" });
      await settledCards(p);
      s = await state(p);
      assert.deepEqual([s.picked, s.blocks, s.bar, await p.textContent("#bk-xr-kids-d .bk-xr__sum"), await moreOff(p)], ["suv", fixBlock("one-adult"), "Too many child seats for 1 adult", "Too many child seats for 1 adult", ["true", "true", "true"]], "a Business SUV takes 2 children with 1 adult, and More turns off at the 3 seats it takes");
      assert.deepEqual(s.cards, [["suv", true, "Fits 2 with 1 adult"], ["premium", true, "Fits 2 with 1 adult"], ["vip", true, "Fits 2 with 1 adult"], ["first", true, "Seats 3"], ["sedan", true, "Seats 3"], ["electric", true, "Seats 3"], ...vans(3 * CHILD_SEAT_CENTS)], "1 adult and 3 children");
      await p.click(FEWER_SEATS("toddler"));
      assert.deepEqual(await said(p), ["4", "4 passengers", "polite", ""], "a seat less keeps the passengers and clears the sentence");
      await priced(p);
      assert.equal((await panel(p)).total, cash(START_OF("suv", "jfk") + 2 * CHILD_SEAT_CENTS), "2 adults and 2 children book the Business SUV");
      await p.click("#bk-xr-kids-d .bk-xr__done");
      await pax(p, 2);
      await p.waitForSelector("#q-adult", { state: "visible" });
      await settledCards(p);
      s = await state(p);
      assert.deepEqual([...(await said(p)), await p.inputValue("#bk-k-toddler"), s.picked, s.blocks, s.bar, await p.textContent("#bk-xr-kids-d .bk-xr__sum"), await p.getAttribute('#bk-pax-f [aria-label="Fewer passengers"]', "aria-disabled")], ["2", "2 passengers", "polite", "", "2", "suv", block("adult"), "Every car needs an adult", "Every car needs an adult", "true"], "2 passengers with 2 child seats bring back Every car needs an adult with no passenger added, and the count stops at the seats");
      assert.deepEqual(s.cards, [["suv", true, "Needs an adult"], ["premium", true, "Needs an adult"], ["vip", true, "Needs an adult"], ["first", true, "Fits 1 child seat"], ["sedan", true, "Fits 1 child seat"], ["electric", true, "Fits 1 child seat"], ...SPRINTERS.map((v) => [v, true, "Needs an adult"])]);
      assert.deepEqual([p.errors, p.failed], [[], []]);
      await p.close();
    });
    await check(`B336 at ${width} child seats add passengers only up to the 14 the largest car seats: in the Executive Luxury Sprinter with 13 passengers and 12 child seats the 13th seat makes 14 passengers at the Sprinter's total plus the seats, and the 14th leaves 14 passengers with no adult, so Every car needs an adult, More turns off and the passenger count stays at 14`, async () => {
      const p = await open(ctx, P, "/book");
      await trip(p);
      await view(p);
      await priced(p);
      await plain(p);
      await p.click('label[for="bk-c-sprinter-executive"]');
      await priced(p);
      await pax(p, 13);
      await priced(p);
      await p.click("#bk-xr-kids-b");
      await p.waitForFunction(() => document.getElementById("bk-xr-kids-d").open);
      await p.evaluate(() => { const s = document.getElementById("bk-k-toddler"); s.value = "12"; s.dispatchEvent(new Event("change", { bubbles: true })); });
      await priced(p);
      assert.deepEqual([await said(p), (await panel(p)).total], [["13", "13 passengers", "polite", ""], cash(AIRPORT_TOTALS["sprinter-executive"].jfk + 12 * CHILD_SEAT_CENTS)], "12 seats with 13 passengers keep an adult, so the count stays");
      await p.click(more("toddler"));
      assert.deepEqual(await said(p), ["14", "14 passengers", "polite", "Changed to 14 passengers for 13 child seats."]);
      await priced(p);
      assert.equal((await panel(p)).total, cash(AIRPORT_TOTALS["sprinter-executive"].jfk + 13 * CHILD_SEAT_CENTS), "13 children and an adult book the Executive Luxury Sprinter");
      await p.click(more("toddler"));
      await p.waitForSelector("#q-adult", { state: "visible" });
      assert.deepEqual([...(await said(p)), await p.inputValue("#bk-k-toddler"), await moreOff(p), await p.textContent("#bk-bar-q"), await p.textContent("#bk-xr-kids-d .bk-xr__sum"), await p.getAttribute('#bk-pax-f [aria-label="Fewer passengers"]', "aria-disabled"), await p.getAttribute('#bk-pax-f [aria-label="More passengers"]', "aria-disabled")], ["14", "14 passengers", "polite", "", "14", ["true", "true", "true"], "Every car needs an adult", "Every car needs an adult", "true", "true"], "no car seats a 15th passenger, so 14 children leave no adult");
      assert.deepEqual([p.errors, p.failed], [[], []]);
      await p.close();
    });
    await ctx.close();
  }
}

{
  const { CHILD_SEAT_CENTS, SMALL_DOG_CENTS } = await api("_rates.mjs");
  const ctx = await context(P, { viewport: { width: 390, height: 844 } });
  await check("B227 at 390 on step 1 the Child seats row sits above the first car inside the first screen, its bottom sheet opens over a backdrop with the counts, the car and the live total and Done, Escape and a tap on the backdrop close it with focus back on the row, a seat with 1 passenger makes 2 passengers and the sheet shows the total with the seat and speaks the change, and a seat shows on the row at once", async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    await plain(p);
    await p.evaluate(() => scrollTo(0, 0));
    await p.waitForTimeout(200);
    const r = await p.evaluate(() => { const k = document.getElementById("bk-xr-kids-b").getBoundingClientRect(), c = document.querySelector(".bk-card").getBoundingClientRect(); return [Math.round(k.top), Math.round(k.bottom), Math.round(c.top), innerHeight, document.getElementById("bk-xr-kids-b").textContent.trim()]; });
    assert.ok(r[0] > 0 && r[1] <= r[2] && r[1] <= r[3], `the row above the first car on the first screen: ${JSON.stringify(r)}`);
    assert.equal(r[4], "Child seats, None");
    await p.click("#bk-xr-kids-b");
    await p.waitForFunction(() => document.getElementById("bk-xr-kids-d").open);
    const d = await p.evaluate(() => { const e = document.getElementById("bk-xr-kids-d"), b = e.getBoundingClientRect(); return [e.matches(":modal"), Math.round(b.left), Math.round(b.right), Math.round(b.bottom), innerWidth, innerHeight, getComputedStyle(e, "::backdrop").backgroundColor, document.activeElement.id, document.getElementById("bk-xr-kids-b").getAttribute("aria-expanded"), e.querySelector(".bk-xr__car").textContent, e.querySelector(".bk-xr__sum").textContent]; });
    assert.deepEqual(d, [true, 0, 390, 844, 390, 844, "rgba(15, 19, 25, 0.45)", "bk-xr-kids-d", "true", "Business SUV", cash(TOTAL)], "a modal sheet at the foot of the window with the car and its total");
    await p.keyboard.press("Escape");
    await p.waitForFunction(() => !document.getElementById("bk-xr-kids-d").open);
    assert.deepEqual([await p.evaluate(() => document.activeElement.id), await p.getAttribute("#bk-xr-kids-b", "aria-expanded")], ["bk-xr-kids-b", "false"], "Escape closes it and focus returns to the row");
    await p.click("#bk-xr-kids-b");
    await p.waitForFunction(() => document.getElementById("bk-xr-kids-d").open);
    await p.click('#bk-kids [aria-label="More child seats"]');
    await p.waitForFunction((t) => document.querySelector("#bk-xr-kids-d .bk-xr__sum").textContent === t, cash(TOTAL + CHILD_SEAT_CENTS));
    assert.deepEqual(await p.evaluate(() => { const t = document.querySelector("#bk-xr-kids-d .bk-xr__tot"); return [t.getAttribute("aria-live"), t.checkVisibility(), t.textContent, document.getElementById("bk-pax").value]; }), ["polite", true, `Business SUV${cash(TOTAL + CHILD_SEAT_CENTS)}Changed to 2 passengers for 1 child seat.`, "2"], "a seat with 1 passenger makes 2 passengers, and the open sheet shows the total with the seat and speaks the change");
    await p.click('#bk-kids [aria-label="Fewer child seats"]');
    await p.waitForFunction((t) => document.querySelector("#bk-xr-kids-d .bk-xr__sum").textContent === t, cash(TOTAL));
    await p.keyboard.press("Escape");
    await p.waitForFunction(() => !document.getElementById("bk-xr-kids-d").open);
    await pax(p, 2);
    await priced(p);
    await p.click("#bk-xr-kids-b");
    await p.waitForFunction(() => document.getElementById("bk-xr-kids-d").open);
    await p.click('#bk-kids [aria-label="More child seats"]');
    assert.equal(await p.textContent("#bk-xr-kids-v"), "1 child seat", "the row reads the seat at once");
    await p.waitForFunction((t) => document.querySelector("#bk-xr-kids-d .bk-xr__sum").textContent === t, cash(TOTAL + CHILD_SEAT_CENTS));
    await p.mouse.click(195, 20);
    await p.waitForFunction(() => !document.getElementById("bk-xr-kids-d").open);
    assert.equal(await p.evaluate(() => document.activeElement.id), "bk-xr-kids-b", "a tap on the backdrop closes it");
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await check("B228 a trip restored with seats, a dog and bags, and a reload of it, show each count on its row of step 1 and in the price, so nothing chosen hides behind a closed row", async () => {
    const p = await open(ctx, P, "/rates");
    await p.evaluate((s) => sessionStorage.setItem("nlr-book", JSON.stringify(s)), { v: 1, fields: { ...JFK_TRIP, passengers: "2", toddler_seats: "1", small_dogs: "1", large_bags: "2" }, stops: 0, return: false, step: "options" });
    await p.goto(`${P.base}/book#options`, { waitUntil: "load" });
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
    await priced(p);
    assert.deepEqual(await p.evaluate(() => ["bags", "kids", "pets"].map((k) => document.getElementById(`bk-xr-${k}-v`).textContent)), ["2 large bags", "1 child seat", "1 small dog"]);
    assert.deepEqual([(await panel(p)).total, await p.evaluate(() => document.querySelectorAll("[name=tip]:checked").length), await p.isChecked("#bk-meet-no")], [cash(TOTAL + CHILD_SEAT_CENTS + SMALL_DOG_CENTS), 0, true], "a saved trip opens with no tip chosen and on Curbside pickup");
    await p.reload({ waitUntil: "load" });
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
    await priced(p);
    assert.deepEqual(await p.evaluate(() => ["bags", "kids", "pets"].map((k) => [document.getElementById(`bk-xr-${k}-v`).textContent, document.getElementById(`bk-xr-${k}-b`).classList.contains("is-set")])), [["2 large bags", true], ["1 child seat", true], ["1 small dog", true]], "a restored step 1 shows every count on its row");
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await check("B229 at 390 the fixed bar shows Continue while the one in the summary card is out of view and steps aside while it is in view, now that the pay block sits in the summary card", async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    await p.evaluate(() => scrollTo(0, 0));
    await p.waitForFunction(() => !document.getElementById("bk-bar").classList.contains("is-off"));
    assert.deepEqual([await p.isVisible("#bk-bar-go"), (await p.textContent("#bk-bar-go")).trim(), await p.evaluate(() => document.getElementById("bk-side").contains(document.getElementById("bk-next")))], [true, "Continue", true]);
    await p.evaluate(() => document.getElementById("bk-next").scrollIntoView({ block: "center" }));
    await p.waitForFunction(() => document.getElementById("bk-bar").classList.contains("is-off"));
    assert.equal(await p.isVisible("#bk-bar-go"), false);
    await p.evaluate(() => scrollTo(0, 0));
    await p.waitForFunction(() => !document.getElementById("bk-bar").classList.contains("is-off"));
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await ctx.close();
}
{
  const ctx = await context(P, { viewport: { width: 1440, height: 900 } });
  const gold = (p) => p.evaluate(() => ["bk-next", "bk-submit", "bk-bar-go", "q-mail"].filter((i) => { const e = document.getElementById(i); return e.checkVisibility() && getComputedStyle(e).backgroundColor === getComputedStyle(document.getElementById("bk-next").checkVisibility() ? document.getElementById("bk-next") : document.getElementById("bk-submit")).backgroundColor; }));
  await check("B230 at 1440 the Bags, Child seats and Dogs rows show their values in the first screen with no tap, one click opens a popover under its row with the steppers, its total and Done, a click outside, Tab out of it or Escape closes it, one popover opens at a time, and each step shows exactly one gold action button with the bar hidden", async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    await plain(p);
    await p.evaluate(() => scrollTo(0, 0));
    assert.deepEqual(await p.evaluate(() => ["bags", "kids", "pets"].map((k) => { const b = document.getElementById(`bk-xr-${k}-b`).getBoundingClientRect(); return [b.top > 0 && b.bottom <= innerHeight, document.getElementById(`bk-xr-${k}-v`).textContent]; })), [[true, "None"], [true, "None"], [true, "None"]]);
    assert.deepEqual([await gold(p), await p.evaluate(() => getComputedStyle(document.getElementById("bk-bar")).display)], [["bk-next"], "none"], "one gold Continue on step 1, no bar");
    await p.click("#bk-xr-kids-b");
    const pop = await p.evaluate(() => { const e = document.getElementById("bk-xr-kids-d"), b = e.getBoundingClientRect(), r = document.getElementById("bk-xr-kids-b").getBoundingClientRect(); return [e.open, e.matches(":modal"), Math.round(b.top - r.bottom), Math.round(b.left - r.left), b.right <= innerWidth, b.bottom <= innerHeight, e.querySelector(".bk-xr__sum").textContent, [...e.querySelectorAll(".bk-stepper button")].every((x) => x.checkVisibility())]; });
    assert.deepEqual(pop, [true, false, 8, 0, true, true, cash(TOTAL), true], "a popover 8 px under its row with the steppers and the total");
    await p.mouse.click(1200, 860);
    await p.waitForFunction(() => !document.getElementById("bk-xr-kids-d").open);
    assert.equal(await p.getAttribute("#bk-xr-kids-b", "aria-expanded"), "false", "a click outside closes it");
    await p.click("#bk-xr-kids-b");
    await p.click("#bk-xr-pets-b");
    assert.deepEqual(await p.evaluate(() => ["kids", "pets"].map((k) => document.getElementById(`bk-xr-${k}-d`).open)), [false, true], "one popover at a time");
    const right = await p.evaluate(() => { const b = document.getElementById("bk-xr-pets-d").getBoundingClientRect(), r = document.getElementById("bk-xr-pets-b").getBoundingClientRect(); return Math.round(r.right - b.right); });
    assert.equal(right, 0, "the Dogs popover lines up with the right edge of its row");
    await p.keyboard.press("Escape");
    await p.waitForFunction(() => !document.getElementById("bk-xr-pets-d").open);
    assert.equal(await p.evaluate(() => document.activeElement.id), "bk-xr-pets-b", "Escape closes it and focus returns to the row");
    await p.click("#bk-xr-bags-b");
    await p.focus("#bk-next");
    await p.waitForFunction(() => !document.getElementById("bk-xr-bags-d").open);
    assert.equal(await p.getAttribute("#bk-xr-bags-b", "aria-expanded"), "false", "moving focus out of the popover closes it");
    await next(p);
    await priced(p);
    assert.deepEqual([await gold(p), await p.evaluate(() => getComputedStyle(document.getElementById("bk-bar")).display)], [["bk-submit"], "none"], "one gold Book and pay online on step 2, no bar");
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await ctx.close();
}
for (const [width, height] of [[1440, 900], [390, 844]]) {
  const ctx = await context(P, { viewport: { width, height }, forcedColors: "active" });
  await check(`B230 forced colors at ${width}: ${width >= 1024 ? "the three rows show a button outline, the open one a thicker Highlight outline, and the open popover" : "the open bottom sheet"} has its own edge, since forced colors drop shadows`, async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    const edge = (id) => p.evaluate((i) => { const s = getComputedStyle(document.getElementById(i)); return [s.borderTopWidth, s.borderTopStyle]; }, id);
    if (width >= 1024) assert.deepEqual(await Promise.all(["bags", "kids", "pets"].map((k) => edge(`bk-xr-${k}-b`))), Array(3).fill(["1px", "solid"]), "each closed row has an outline");
    await p.click("#bk-xr-kids-b");
    await p.waitForFunction(() => document.getElementById("bk-xr-kids-d").open);
    const d = await edge("bk-xr-kids-d");
    assert.ok(parseFloat(d[0]) > 0 && d[1] === "solid", `the open ${width >= 1024 ? "popover" : "sheet"} has an edge: ${d}`);
    if (width >= 1024) assert.deepEqual([await edge("bk-xr-kids-b"), await edge("bk-xr-bags-b")], [["2px", "solid"], ["1px", "solid"]], "the open row is marked");
    else assert.deepEqual(await p.evaluate(() => { const s = getComputedStyle(document.getElementById("bk-xr-kids-d")); return [s.borderBottomWidth, s.borderLeftWidth]; }), ["0px", "0px"], "the sheet has only a top edge");
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await ctx.close();
}
for (const [label, days, time] of [["under 24 hours", 0, null], ["3 days", 3, "12:40"]]) {
  const ctx = await context(P, { viewport: { width: 390, height: 844 } });
  await check(`B231 a pickup ${label} away: on step 2 Cancellation and terms ${days ? "stays closed until pressed" : "opens by itself"}, with every cancellation charge and how to change inside`, async () => {
    const later = days ? { date: nyDate(days), time } : (() => { const d = new Date(Date.now() + 6 * 36e5); const p2 = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(d).map((x) => [x.type, x.value])); return { date: `${p2.year}-${p2.month}-${p2.day}`, time: `${p2.hour}:${String(Math.floor(+p2.minute / 10) * 10).padStart(2, "0")}` }; })();
    const p = await open(ctx, P, "/rates");
    await p.evaluate((s) => sessionStorage.setItem("nlr-book", JSON.stringify(s)), { v: 1, fields: { ...JFK_TRIP, date: later.date, time: later.time }, stops: 0, return: false, step: "options" });
    await p.goto(`${P.base}/book#options`, { waitUntil: "load" });
    await priced(p);
    await next(p);
    await priced(p);
    const open1 = await p.evaluate(() => document.getElementById("bk-terms").open);
    assert.equal(open1, !days, `open: ${open1}`);
    const text = (await p.textContent("#bk-terms")).replace(/\s+/g, " ");
    for (const w of ["25%", "50%", "the full price", "24 hours", "To change or cancel"]) assert.ok(text.includes(w), w);
    if (days) {
      await p.click("#bk-terms > summary");
      assert.equal(await p.evaluate(() => document.getElementById("bk-terms").open), true);
    }
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await ctx.close();
}
{
  const ctx = await context(P, { viewport: { width: 390, height: 844 } });
  await check("B232 a seat count the server turns down while paying from step 2 takes the rider back to step 1 with the Child seats sheet open on its message and focus on its first count, and the trip never pays", async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    await next(p);
    await details(p);
    await priced(p);
    await p.evaluate(() => { document.getElementById("bk-k-infant").value = "1"; const s = document.getElementById("bk-k-toddler"); s.value = "14"; s.dispatchEvent(new Event("change", { bubbles: true })); });
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options" && document.getElementById("bk-xr-kids-d").open, null, { timeout: 8000 });
    assert.deepEqual([await p.isVisible("#e-child_seats"), await p.evaluate(() => document.activeElement.getAttribute("aria-label")), new URL(p.url()).pathname], [true, "Fewer child seats", "/book"]);
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await ctx.close();
}
for (const [width, height] of [[320, 640], [360, 740]]) {
  const ctx = await context(P, { viewport: { width, height } });
  await check(`B233 at ${width} Email and WhatsApp stay off step 1 and step 2 while the trip can be paid, and for more bags than any car takes they stack at full width, each one line and 44 px tall, and each included item reads as one sentence from the left${width < 360 ? ", the long one wrapping once" : " on one line"}`, async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    const alt = () => p.evaluate(() => { const a = document.getElementById("q-wa").getBoundingClientRect(), b = document.getElementById("q-mail").getBoundingClientRect(); return [Math.round(a.height), Math.round(b.height), a.top > b.top, Math.round(a.width) === Math.round(b.width)]; });
    assert.deepEqual(await alt(), [0, 0, false, true], "step 1");
    const incl = await p.evaluate(() => [...document.querySelectorAll("#bk-incl > li")].filter((l) => l.offsetHeight).map((l) => [l.offsetHeight, Math.round(l.querySelector("svg").getBoundingClientRect().left - l.getBoundingClientRect().left)]));
    assert.deepEqual(incl, (width < 360 ? [20, 40, 20, 20, 20] : [20, 20, 20, 20, 20]).map((h) => [h, 0]), `each item starts with its icon at the left: ${JSON.stringify(incl)}`);
    if (width < 360) {
      const wrap = await p.evaluate(() => { const l = document.querySelectorAll("#bk-incl > li")[1], s = l.querySelector("small"); return [l.textContent, Math.round([...s.getClientRects()].at(-1).left - l.getBoundingClientRect().left)]; });
      assert.deepEqual(wrap, ["15 minutes of free waiting at other pickups", 0], "the long item wraps back to the left edge");
    }
    await next(p);
    await priced(p);
    assert.deepEqual(await alt(), [0, 0, false, true], "step 2");
    assert.equal(await overflow(p), 0);
    await p.click("#bk-back");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
    await p.evaluate(() => { const s = document.getElementById("bk-bags-large"); s.value = "11"; s.dispatchEvent(new Event("change", { bubbles: true })); });
    await p.waitForFunction(() => document.getElementById("q-too-many-bags").classList.contains("is-on") && !document.getElementById("q-mail").classList.contains("btn--ghost"));
    assert.deepEqual(await alt(), [44, 44, true, true], "more bags than any car takes");
    assert.equal(await overflow(p), 0);
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await ctx.close();
}
for (const [width, height] of [[1024, 768], [1440, 900]]) {
  const ctx = await context(P, { viewport: { width, height } });
  await check(`B234 at ${width} the Bags, Child seats and Dogs boxes are the same height with each name on one line and nothing cut off, and Passengers and luggage stays on one line`, async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    const one = (e) => { const r = document.createRange(); r.selectNodeContents(e); return new Set([...r.getClientRects()].map((q) => Math.round(q.top))).size; };
    const r = await p.evaluate((f) => { const one = eval(f); return { rows: ["bags", "kids", "pets"].map((k) => { const b = document.getElementById(`bk-xr-${k}-b`); return [b.offsetHeight, one(b.querySelector(".bk-xr__t")), b.scrollWidth <= b.clientWidth]; }), head: one(document.querySelector(".bk-party__h")) }; }, one.toString());
    assert.deepEqual(r, { rows: Array(3).fill([60, 1, true]), head: 1 }, JSON.stringify(r));
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await ctx.close();
}
const ROW_CLEAR = (k) => {
  if (k > 1) for (const [e, f, l] of [...document.querySelectorAll("#bk-party, #bk-party *")].map((e) => { const s = getComputedStyle(e); return [e, parseFloat(s.fontSize), s.lineHeight]; })) {
    e.style.fontSize = `${f * k}px`;
    if (l !== "normal") e.style.lineHeight = `${parseFloat(l) * k}px`;
  }
  const box = (e) => e.getBoundingClientRect();
  const text = (e) => { const r = document.createRange(); r.selectNodeContents(e); return [...r.getClientRects()].filter((q) => q.width > 0); };
  const meet = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
  const within = (a, b) => a.left > b.left - 0.5 && a.right < b.right + 0.5 && a.top > b.top - 0.5 && a.bottom < b.bottom + 0.5;
  const card = box(document.getElementById("bk-party")), bad = [], fit = [];
  const heights = ["bags", "kids", "pets"].map((id) => {
    const b = document.getElementById(`bk-xr-${id}-b`), t = b.querySelector(".bk-xr__t"), v = b.querySelector(".bk-xr__v"), icons = [...b.querySelectorAll(":scope > svg")].map(box), row = box(b), T = box(t), V = box(v);
    if (meet(T, V) || !(V.left > T.right - 0.5 || V.top > T.bottom - 0.5)) bad.push(`${id}: the value is not beside or under the name`);
    for (const [n, e] of [["name", t], ["value", v]]) for (const q of text(e)) {
      if (!within(q, row) || !within(q, box(e))) bad.push(`${id}: the ${n} is cut or leaves the row`);
      if (icons.some((i) => meet(q, i))) bad.push(`${id}: the ${n} runs into an icon`);
    }
    if (b.scrollWidth > b.clientWidth || v.scrollWidth > v.clientWidth) bad.push(`${id}: the row is cut`);
    if (!within(row, card)) bad.push(`${id}: the row leaves the card`);
    return Math.round(row.height);
  });
  const f = document.getElementById("bk-pax-f"), s = f.querySelector(".bk-stepper"), o = s.querySelector("output");
  if (meet(box(f.querySelector("label")), box(s))) bad.push("passengers: the name and the count meet");
  for (const q of text(o)) if (!within(q, box(o)) || [...s.querySelectorAll("button")].some((x) => meet(q, box(x)))) bad.push("passengers: the count is cut or runs into a button");
  if (!within(box(s), card)) fit.push("passengers: the stepper leaves the card");
  if (document.documentElement.scrollWidth > document.documentElement.clientWidth) fit.push("the page scrolls sideways");
  return { bad: [...new Set(bad)], fit, heights };
};
for (const [name, b] of ENGINES) {
  for (const width of [320, 390, 1440]) {
    const ctx = await engineContext(b, P, { viewport: { width, height: width < 1024 ? 844 : 900 }, reducedMotion: "reduce" });
    await check(`B316 ${name} at ${width}: with all three child seat types, 14 suitcases of each size, 3 small and 3 large dogs and 14 passengers, at 100% and 200% text, the Bags, Child seats and Dogs rows show each value whole beside or under its name, never over it, an icon or the edge of the row, ${width < 1024 ? "" : "the three boxes keep one height, "}the Passengers count stays whole and clear of its name, and at 100% text nothing leaves the card`, async () => {
      const p = await open(ctx, P, "/rates");
      await p.evaluate((s) => sessionStorage.setItem("nlr-book", JSON.stringify(s)), { v: 1, fields: { ...JFK_TRIP, passengers: "14", toddler_seats: "1", infant_seats: "1", booster_seats: "1", large_bags: "14", medium_bags: "14", small_bags: "14", small_dogs: "3", large_dogs: "3" }, stops: 0, return: false, step: "options" });
      await p.goto(`${P.base}/book#options`, { waitUntil: "load" });
      await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options" && document.getElementById("bk-xr-kids-v").textContent !== "None");
      await p.evaluate(() => document.fonts.ready);
      assert.deepEqual(await p.evaluate(() => [document.getElementById("bk-pax-f").querySelector("output").textContent, ...["bags", "kids", "pets"].map((k) => document.getElementById(`bk-xr-${k}-v`).textContent)]), ["14 passengers", "14 large, 14 medium, 14 small", "1 child, 1 infant, 1 booster", "3 small, 3 large"]);
      for (const scale of [1, 2]) {
        const r = await p.evaluate(ROW_CLEAR, scale);
        assert.deepEqual(r.bad, [], `${scale * 100}% text: ${JSON.stringify(r)}`);
        if (scale === 1) assert.deepEqual(r.fit, [], `100% text: ${JSON.stringify(r)}`);
        if (width >= 1024) assert.equal(new Set(r.heights).size, 1, `${scale * 100}% text, one height: ${JSON.stringify(r)}`);
      }
      assert.deepEqual(p.errors, []);
      await p.close();
    });
    await ctx.close();
  }
}
for (const [width, height] of [[1024, 768], [1440, 900]]) {
  const ctx = await context(P, { viewport: { width, height }, javaScriptEnabled: false });
  await check(`B235 at ${width} without JavaScript the pay block sits beside the details, below the name field, not at the top before the trip`, async () => {
    const p = await open(ctx, P, "/book");
    const r = await p.evaluate(() => ["bk-submit", "bk-name", "bk-from", "bk-side"].map((i) => Math.round(document.getElementById(i).getBoundingClientRect().top + scrollY)));
    assert.ok(r[0] > r[1] && r[1] > r[2], `Book and pay online after the name and the pickup: ${JSON.stringify(r)}`);
    assert.ok(await p.evaluate(() => { const s = document.getElementById("bk-side").getBoundingClientRect(), d = document.getElementById("bk-det-h").getBoundingClientRect(); return s.left > d.right && s.bottom > d.top; }), "beside the details section");
    await p.close();
  });
  await ctx.close();
}
for (const [width, height] of [[390, 844], [1440, 900]]) {
  const ctx = await context(P, { viewport: { width, height } });
  await check(`B236 at ${width} a child seat count the server turns down on the pay press goes back to step 1 the way Change does, so the address reads #options, the Child seats ${width < 1024 ? "sheet" : "popover"} opens on its message with focus on its first count, and a reload stays on step 1`, async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    await next(p);
    await details(p);
    await priced(p);
    assert.equal(await p.evaluate(() => location.hash), "#details");
    let pays = 0;
    await p.route("**/api/book", (r) => (JSON.parse(r.request().postData() || "{}").action === "pay" && !pays++ ? r.fulfill({ status: 422, contentType: "application/json", body: JSON.stringify({ kind: "invalid", code: "child_seats", field: "child_seats" }) }) : r.continue()));
    await payTip(p);
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options" && document.getElementById("bk-xr-kids-d").open && location.hash === "#options", null, { timeout: 8000 });
    await p.waitForFunction(() => document.activeElement && document.activeElement.getAttribute("aria-label") === "Fewer child seats");
    assert.deepEqual([pays, await p.isVisible("#e-child_seats"), await p.getAttribute("#bk-xr-kids-b", "aria-expanded"), new URL(p.url()).pathname], [1, true, "true", "/book"]);
    await p.keyboard.press("Escape");
    await p.waitForFunction(() => !document.getElementById("bk-xr-kids-d").open);
    assert.equal(await p.evaluate(() => location.hash), "#options", "closing the sheet keeps step 1 in the address");
    await p.unroute("**/api/book");
    await p.reload({ waitUntil: "load" });
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
    await priced(p);
    assert.deepEqual([await p.evaluate(() => [document.getElementById("book-form").dataset.step, location.hash])], [["options", "#options"]], "a reload stays on step 1");
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await ctx.close();
}
for (const width of [390, 1440]) {
  const ctx = await context(P, { viewport: { width, height: width === 390 ? 844 : 900 } });
  await check(`B237 at ${width} the tip in its dialog (owner requests 1 and 9): step 1 and the payment step show no tip and the price box and the cards stay at the ride price, Book and pay online opens the dialog with Add a tip?, the short optional line and nothing chosen, 25% shows its figure and the total with it and adds its line to the price box while the cards stay at the ride price, Custom amount adds a typed amount, No tip takes the line out, and with 25% and Inside pickup chosen the pay post and the Stripe receipt carry both`, async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    assert.deepEqual([await p.isVisible("#bk-tip"), await p.evaluate(() => document.querySelectorAll("[name=tip]:checked").length)], [false, 0], "no tip on step 1 and none chosen");
    assert.deepEqual(await panel(p), { lines: AIRPORT_LINES, total: cash(TOTAL), notes: NOTES.included + POLICY.later.airport }, "no gratuity and no meet and greet on the first view");
    assert.deepEqual(await cards(p), JFK_CARDS, "the cards stay at the ride price");
    if (width === 390) assert.equal(await p.textContent("#bk-bar-total"), `${cash(TOTAL)} total`);
    await p.check("#bk-meet");
    await p.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(TOTAL + MEET_AND_GREET));
    await next(p);
    assert.deepEqual([await p.isVisible("#bk-tip"), await p.isVisible("#bk-meet-f"), await p.isVisible("#bk-sign-f"), await p.evaluate(() => document.getElementById("bk-det").querySelectorAll("[name=meet], [name=sign]").length)], [false, false, false, 0], "the payment step shows no tip, pickup or sign name");
    assert.deepEqual(await panel(p), { lines: [...AIRPORT_LINES, ["Meet and greet", cash(MEET_AND_GREET)]], total: cash(TOTAL + MEET_AND_GREET), notes: NOTES.included + POLICY.later.airport });
    await details(p);
    await p.click("#bk-submit");
    await p.waitForSelector("#bk-tipd[open]");
    assert.deepEqual([await p.textContent("#bk-tipd-h"), await p.textContent("#bk-tipd-p"), await p.evaluate(() => document.querySelectorAll("[name=tip]:checked").length), await dialogTotal(p)], ["Add a tip?", "Optional, 100% goes to your driver.", 0, `Total ${cash(TOTAL + MEET_AND_GREET)}`], "the owner's words, no tip chosen for the rider and the total without a tip");
    await p.check("#bk-t-25");
    assert.deepEqual([await p.textContent('label[for="bk-t-25"]'), await dialogTotal(p), await cards(p)], ["25%", `Total ${cash(PICKED)}`, JFK_CARDS], "25% shows no figure, the total holds its tip, and the cards keep the ride price");
    assert.deepEqual(await panel(p), { lines: PICKED_LINES, total: cash(PICKED), notes: NOTES.included + POLICY.later.airport }, "25% adds its line to the price box, with the total");
    await p.click('label[for="bk-t-custom"]');
    await p.fill("#bk-tipamt", "40");
    await p.waitForFunction((t) => document.getElementById("bk-tipd-t").textContent.endsWith(t), cash(TOTAL + MEET_AND_GREET + 4000));
    assert.deepEqual([(await panel(p)).lines.at(-1), (await panel(p)).total], [["Tip", "$40.00"], cash(TOTAL + MEET_AND_GREET + 4000)], "Custom amount adds the typed amount as its line");
    await p.click('label[for="bk-t-0"]');
    await p.waitForFunction((t) => document.getElementById("bk-tipd-t").textContent.endsWith(t), cash(TOTAL + MEET_AND_GREET));
    assert.equal(await p.isVisible("#bk-tipamt"), false, "No tip hides the amount and shows the ride price");
    assert.deepEqual(await panel(p), { lines: [...AIRPORT_LINES, ["Meet and greet", cash(MEET_AND_GREET)]], total: cash(TOTAL + MEET_AND_GREET), notes: NOTES.included + POLICY.later.airport }, "No tip takes the tip line out");
    await p.click('label[for="bk-t-25"]');
    const [req] = await Promise.all([p.waitForRequest((r) => r.url().endsWith("/api/book") && JSON.parse(r.postData() || "{}").action === "pay"), p.waitForURL(/\/booking-confirmed/), p.click("#bk-tipd-go")]);
    const body = JSON.parse(req.postData());
    assert.deepEqual([body.tip, body.meet, "tip_amount" in body, body.sign, body.shown_cents], ["25", "1", false, ME.name, PICKED]);
    await p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
    assert.deepEqual(await p.evaluate(() => [[...document.querySelectorAll("#cf-lines tr")].map((tr) => [tr.cells[0].textContent, tr.cells[1].textContent]), document.getElementById("cf-total").textContent]), [PICKED_LINES, cash(PICKED)], "the Stripe session holds the meet and greet and the 25% gratuity lines the rider chose");
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await check(`B237 at ${width} the tip on step 1 (owner request, back beside the dialog): nothing chosen on the first view right after the cards with the short optional line, no Tip line and the total at the ride price, 25% adds its line while the cards stay at the ride price, Custom amount adds a typed amount, No tip takes the line out, the payment step keeps the chosen tip in the price box with no tip control of its own, and with 25% and Inside pickup chosen Book and pay online opens the dialog on 25%, and the pay post and the Stripe receipt carry both`, async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    assert.deepEqual([await p.isVisible("#bk-tip-f"), await p.evaluate(() => document.querySelectorAll("[name=tip_form]:checked, [name=tip]:checked").length), await p.textContent("#bk-tip-f legend"), await p.textContent("#bk-tip-h")], [true, 0, "Add a tip?", "Optional, 100% goes to your driver."], "the tip shows on step 1 with nothing chosen and the short optional line");
    assert.deepEqual(await panel(p), { lines: AIRPORT_LINES, total: cash(TOTAL), notes: NOTES.included + POLICY.later.airport }, "no tip and no meet and greet on the first view");
    assert.deepEqual(await cards(p), JFK_CARDS, "the cards stay at the ride price");
    if (width === 390) assert.equal(await p.textContent("#bk-bar-total"), `${cash(TOTAL)} total`);
    assert.ok(await p.evaluate((w) => { const r = (i) => document.getElementById(i).getBoundingClientRect(), c = r("bk-cards"), t = r("bk-tip-f"), m = r("bk-meet-f"), n = r("bk-next"), s = r("bk-side"); return c.bottom <= t.top && (w === 390 ? m.bottom <= c.top && t.bottom <= n.top : t.bottom <= m.top && t.right <= s.left); }, width), "the tip sits right after the cards and before Continue, with Where we meet above the cards on phones");
    await p.click('label[for="bk-ti-25"]');
    await p.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(TOTAL + TIP25));
    assert.deepEqual((await panel(p)).lines, [...AIRPORT_LINES, [L_TIP25, cash(TIP25)]], "25% adds its line");
    assert.deepEqual(await cards(p), JFK_CARDS, "the cards stay at the ride price, without the tip");
    if (width === 390) assert.equal(await p.textContent("#bk-bar-total"), `${cash(TOTAL + TIP25)} total`);
    await p.click('label[for="bk-ti-custom"]');
    await p.fill("#bk-tip-amt", "40");
    await p.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(TOTAL + 4000));
    assert.deepEqual((await panel(p)).lines.at(-1), ["Tip", "$40.00"]);
    await p.click('label[for="bk-ti-0"]');
    await p.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(TOTAL));
    assert.deepEqual([(await panel(p)).lines, await p.isVisible("#bk-tip-amt")], [AIRPORT_LINES, false], "No tip takes the tip line out");
    await p.click('label[for="bk-ti-25"]');
    await p.check("#bk-meet");
    await p.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(PICKED));
    await next(p);
    assert.deepEqual([await p.isVisible("#bk-tip-f"), await p.isVisible("#bk-tip"), await p.isVisible("#bk-meet-f"), await p.isVisible("#bk-sign-f")], [false, false, false, false], "the payment step shows no tip control, pickup or sign name");
    assert.deepEqual(await panel(p), { lines: PICKED_LINES, total: cash(PICKED), notes: NOTES.included + POLICY.later.airport }, "the price box keeps the tip chosen on step 1");
    await details(p);
    await p.click("#bk-submit");
    await p.waitForSelector("#bk-tipd[open]");
    assert.deepEqual([await p.evaluate(() => [...document.querySelectorAll("[name=tip]:checked")].map((x) => x.value)), await dialogTotal(p)], [["25"], `Total ${cash(PICKED)}`], "Book and pay online opens the dialog on the tip chosen on step 1, with the total");
    const [req] = await Promise.all([p.waitForRequest((r) => r.url().endsWith("/api/book") && JSON.parse(r.postData() || "{}").action === "pay"), p.waitForURL(/\/booking-confirmed/), p.click("#bk-tipd-go")]);
    const body = JSON.parse(req.postData());
    assert.deepEqual([body.tip, body.meet, "tip_amount" in body, "tip_form" in body, body.sign, body.shown_cents], ["25", "1", false, false, ME.name, PICKED]);
    await p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
    assert.deepEqual(await p.evaluate(() => [[...document.querySelectorAll("#cf-lines tr")].map((tr) => [tr.cells[0].textContent, tr.cells[1].textContent]), document.getElementById("cf-total").textContent]), [PICKED_LINES, cash(PICKED)], "the Stripe session holds the meet and greet and the 25% tip lines the rider chose");
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await check(`B238 at ${width} the pickup at an airport (owner request): Inside pickup first with its meet and greet price and the parking note, Curbside pickup included and chosen with no sign name, Inside pickup adds its line and the sign name on step 1 and stays chosen when the pickup changes and comes back, a pickup away from the airport has no pickup choice, a reload keeps Inside pickup with no tip, and Curbside takes the line out again`, async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    assert.deepEqual(await p.$$eval("#bk-meet-f .bk-mrow", (l) => l.map((x) => [x.querySelector("input").id, x.querySelector("input").checked, x.querySelector(".bk-mrow__t").textContent, x.querySelector(".bk-mrow__p").textContent, x.querySelector(".bk-mrow__s").textContent])), [
      ["bk-meet", false, "Inside pickup", `+${cash(MEET_AND_GREET)}`, "Meet and greet. Your driver waits inside near baggage claim with a name sign. Airport parking is charged after the ride."],
      ["bk-meet-no", true, "Curbside pickup", "Included", "Your driver confirms the exact spot by phone or WhatsApp once you have your bags."],
    ]);
    assert.deepEqual([await p.isVisible("#bk-sign-f"), await p.isVisible("#bk-signcard"), (await panel(p)).lines], [false, false, AIRPORT_LINES], "Curbside pickup, the default, has no sign name and no meet and greet");
    await p.check("#bk-meet");
    await p.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(TOTAL + MEET_AND_GREET));
    assert.deepEqual([(await panel(p)).lines, await p.isVisible("#bk-sign-f"), await p.isVisible("#bk-signcard"), await p.textContent("#bk-sign-h")], [[...AIRPORT_LINES, ["Meet and greet", cash(MEET_AND_GREET)]], true, false, "Your driver holds a sign with this name inside the terminal. Leave it blank to use the rider's name."]);
    await p.click("#bk-edit");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "search");
    await place(p, "from", "350 5th Ave, New York, NY 10118");
    await place(p, "to", "jfk", "John F. Kennedy (JFK), Terminal 4");
    await view(p);
    await priced(p);
    assert.deepEqual([await p.isVisible("#bk-meet-f"), await p.isChecked("#bk-meet-no"), (await panel(p)).lines.some(([l]) => l === "Meet and greet")], [false, true, false], "a city pickup has no pickup choice and no meet and greet");
    await p.click("#bk-edit");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "search");
    await place(p, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await place(p, "to", "350 5th Ave, New York, NY 10118");
    await view(p);
    await priced(p);
    assert.deepEqual([await p.isVisible("#bk-meet-f"), await p.isChecked("#bk-meet"), await p.textContent("#price-total")], [true, true, cash(TOTAL + MEET_AND_GREET)], "the rider's Inside pickup comes back with the airport pickup");
    await p.waitForTimeout(400);
    await p.reload({ waitUntil: "load" });
    await priced(p);
    assert.deepEqual([await p.getAttribute("#book-form", "data-step"), await p.isChecked("#bk-meet"), await p.evaluate(() => document.querySelectorAll("[name=tip]:checked").length), await p.textContent("#price-total")], ["options", true, 0, cash(TOTAL + MEET_AND_GREET)], "a reload keeps Inside pickup, with no tip");
    await p.check("#bk-meet-no");
    await p.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(TOTAL));
    assert.equal(await p.isVisible("#bk-sign-f"), false);
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await check(`B239 at ${width} the homepage shows Instant booking, Upfront fixed pricing. No surprises., Tips optional, 100% to your chauffeur and Extra luggage welcome in the hero, ${width === 390 ? "above the booking card with Book your ride still on the first screen" : "one per line under the headline and its gold rule, above the booking bar, on the first screen, with their lines kept for screen readers"}, with their lines, and CLS 0`, async () => {
    const p = await open(ctx, P, "/");
    await p.waitForTimeout(600);
    const m = await p.evaluate(() => {
      const l = document.querySelector(".hero .hero__promise"), r = l.getBoundingClientRect(), s = document.getElementById("bk-search").getBoundingClientRect(), v = document.getElementById("bk-view").getBoundingClientRect();
      const q = l.querySelector("p"), c = getComputedStyle(q);
      return { items: [...l.children].map((li) => [li.querySelector("b").textContent, li.querySelector("span")?.textContent ?? null, li.querySelector("svg").getBoundingClientRect().width > 0]), top: Math.round(r.top), bottom: Math.round(r.bottom), search: [Math.round(s.top), Math.round(s.bottom)], view: Math.round(v.bottom), h: innerHeight, inHero: document.querySelector(".hero").contains(l), svc: Math.round(document.querySelector(".hero__tags--svc").getBoundingClientRect().bottom), h1: Math.round(document.querySelector(".hero > h1").getBoundingClientRect().bottom), lines: [...l.querySelectorAll("p")].map((x) => x.getBoundingClientRect().height), lh: parseFloat(c.lineHeight), fs: parseFloat(c.fontSize), spans: [...l.querySelectorAll("span")].map((x) => x.getBoundingClientRect().width) };
    });
    assert.deepEqual(m.items, [["Instant booking", "Pay online and get your booking reference right away.", true], ["Upfront fixed pricing. No surprises.", "Compare car prices before you book.", true], ["Tips optional, 100% to your chauffeur", null, true], ["Extra luggage welcome", null, true]]);
    assert.ok(m.inHero && (await p.isVisible(".hero__promise")));
    if (width === 390) assert.ok(m.bottom <= m.search[0] && m.top < m.h && m.view <= m.h - 16, JSON.stringify(m));
    else assert.ok(m.top >= m.svc && m.top - m.h1 >= 16 && m.bottom <= m.search[0] && m.bottom < m.h && m.fs >= 15 && m.lines.every((x) => x <= Math.ceil(m.lh)) && m.spans.every((x) => x <= 1), JSON.stringify(m));
    const [value, shifts] = await cls(p);
    assert.equal(value, 0, shifts.join(" | "));
    await p.close();
  });
  await check(`B240 at ${width} Your trip on step 2 has, at an airport pickup, a Pickup row with Change, which goes back to step 1 with the chosen option focused and its choices in view, a new choice shows on step 2 with the new total, there is no Tip row since the tip is chosen in its dialog, and a city pickup has no Pickup row`, async () => {
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    await next(p);
    const rows = () => p.$$eval("#bk-check-rows > div", (d) => d.map((x) => [x.querySelector("dt").textContent, x.querySelector("dd").textContent, (x.querySelector("button") || {}).textContent || ""]).slice(-1));
    const tipRow = () => p.$$eval("#bk-check-rows dt", (o) => o.some((x) => /^(Tip|Gratuity)$/.test(x.textContent)));
    const back = async (c, box, id) => {
      await p.click(`#bk-check-rows button[data-c="${c}"]`);
      await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
      await p.waitForFunction(([b, i]) => {
        const r = document.getElementById(b).getBoundingClientRect(), top = document.querySelector(".site-header").getBoundingClientRect().bottom, bar = document.getElementById("bk-bar").getBoundingClientRect();
        return document.activeElement.id === i && r.top >= top && r.bottom <= (bar.top > 0 && bar.top < innerHeight ? bar.top : innerHeight);
      }, [box, id], { timeout: 6000 });
    };
    assert.deepEqual([await rows(), await tipRow()], [[["Pickup", "Curbside pickup", "Change pickup"]], false], "the rows follow the default, with no Tip row");
    await back("pickup", "bk-meet-f", "bk-meet-no");
    await p.check("#bk-meet");
    await p.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(TOTAL + MEET_AND_GREET));
    await next(p);
    assert.deepEqual([await rows(), (await panel(p)).total, await tipRow()], [[["Pickup", "Inside pickup", "Change pickup"]], cash(TOTAL + MEET_AND_GREET), false]);
    await back("pickup", "bk-meet-f", "bk-meet");
    await p.check("#bk-meet-no");
    await p.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(TOTAL));
    await next(p);
    assert.deepEqual([await rows(), (await panel(p)).total], [[["Pickup", "Curbside pickup", "Change pickup"]], cash(TOTAL)]);
    assert.deepEqual(p.errors, []);
    await p.close();
    const q = await open(ctx, P, "/book");
    await trip(q, { from: ["350 5th Ave, New York, NY 10118"], to: ["jfk", "John F. Kennedy (JFK), Terminal 4"] });
    await view(q);
    await priced(q);
    await next(q);
    assert.deepEqual(await q.$$eval("#bk-check-rows dt", (o) => o.map((x) => x.textContent)), ["When", "Passengers", "Car"], "a city pickup has no Pickup row");
    assert.deepEqual(q.errors, []);
    await q.close();
  });
  await ctx.close();
}
for (const width of [390, 1440]) {
  const ctx = await context(P, { viewport: { width, height: width === 390 ? 844 : 900 } });
  await check(`B242 at ${width} the owner's defaults, Curbside pickup and no tip chosen, hold on the first view of /book and of the JFK page, after Edit trip with a pickup away from the airport and back, on a reload of step 1 and on a deep link, Your trip shows Curbside pickup with no Tip row, and with No tip in the dialog the pay post and the Stripe receipt carry no tip or meet and greet`, async () => {
    const state = (p) => p.evaluate(() => [[...document.querySelectorAll("[name=tip]:checked, [name=tip_form]:checked")].map((x) => x.value), document.getElementById("bk-meet").checked, document.getElementById("bk-meet-no").checked, (document.getElementById("price-total").firstChild || {}).textContent]);
    const want = [[], false, true, cash(TOTAL)];
    const p = await open(ctx, P, "/book");
    assert.deepEqual([await p.isChecked("#bk-meet"), await p.isChecked("#bk-meet-no"), await p.getAttribute("#bk-tip", "data-d"), await p.evaluate(() => document.querySelectorAll("[name=tip]:checked, [name=tip_form]:checked").length)], [false, true, null, 0], "the page loads on Curbside pickup with no tip chosen, in the dialog or on step 1");
    await trip(p);
    await view(p);
    await priced(p);
    assert.deepEqual(await state(p), want, "the first view");
    assert.deepEqual(await panel(p), { lines: AIRPORT_LINES, total: cash(TOTAL), notes: NOTES.included + POLICY.later.airport });
    await p.click("#bk-edit");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "search");
    await place(p, "from", "350 5th Ave, New York, NY 10118");
    await place(p, "to", "jfk", "John F. Kennedy (JFK), Terminal 4");
    await view(p);
    await priced(p);
    assert.equal(await p.isVisible("#bk-meet-f"), false);
    await p.click("#bk-edit");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "search");
    await place(p, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await place(p, "to", "350 5th Ave, New York, NY 10118");
    await view(p);
    await priced(p);
    assert.deepEqual([await p.isVisible("#bk-meet-f"), ...(await state(p))], [true, ...want], "after Edit trip and an airport pickup again");
    await p.waitForTimeout(400);
    await p.reload({ waitUntil: "load" });
    await priced(p);
    assert.deepEqual([await p.getAttribute("#book-form", "data-step"), ...(await state(p))], ["options", ...want], "a restored step 1");
    await next(p);
    assert.deepEqual(await p.$$eval("#bk-check-rows > div", (d) => [d.map((x) => [x.querySelector("dt").textContent, x.querySelector("dd").textContent]).at(-1), d.some((x) => /^(Tip|Gratuity)$/.test(x.querySelector("dt").textContent))]), [["Pickup", "Curbside pickup"], false], "Your trip shows Curbside pickup and no Tip row");
    await details(p);
    const [req] = await Promise.all([p.waitForRequest((r) => r.url().endsWith("/api/book") && JSON.parse(r.postData() || "{}").action === "pay"), p.waitForURL(/\/booking-confirmed/), payTip(p)]);
    const body = JSON.parse(req.postData());
    assert.deepEqual([body.tip, body.meet, "tip_amount" in body, body.shown_cents], ["0", "", false, TOTAL]);
    await p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
    assert.deepEqual(await p.evaluate(() => [[...document.querySelectorAll("#cf-lines tr")].map((tr) => [tr.cells[0].textContent, tr.cells[1].textContent]), document.getElementById("cf-total").textContent]), [AIRPORT_LINES, cash(TOTAL)], "the Stripe session holds only the ride lines");
    assert.equal(await p.textContent("#cf-day span"), "Once you have your bags, your driver calls or messages you with the exact spot.");
    assert.deepEqual(p.errors, []);
    await p.close();
    const j = await open(ctx, P, "/locations/jfk-airport");
    assert.deepEqual([await j.isChecked("#bk-meet"), await j.isChecked("#bk-meet-no"), await j.evaluate(() => document.querySelectorAll("[name=tip]:checked, [name=tip_form]:checked").length)], [false, true, 0]);
    await place(j, "to", "350 5th Ave, New York, NY 10118");
    await pickDate(j, "#bk-date-btn", DATE);
    await setTime(j, "12:40");
    await view(j);
    await priced(j);
    assert.deepEqual(await state(j), want, "the JFK page");
    assert.deepEqual(j.errors, []);
    await j.close();
    const d = await open(ctx, P, `/book?trip-type=one&pickup=JFK+Airport&dropoff=350+5th+Ave%2C+New+York%2C+NY+10118&date=${DATE}&time=12%3A40`);
    await view(d);
    await priced(d);
    assert.deepEqual(await state(d), want, "a deep link");
    assert.deepEqual(d.errors, []);
    await d.close();
  });
  await check(`B243 at ${width} a rider's own pickup comes back on the trip restored in the same tab and a tip never does: Inside pickup, then View, on /book, the homepage and the JFK page, and Curbside pickup on /book after 10% was chosen in the tip dialog, with the total, the messages and Your trip to match`, async () => {
    const state = (p) => p.evaluate(() => [[...document.querySelectorAll("[name=tip]:checked")].map((x) => x.value), document.getElementById("bk-meet").checked, document.getElementById("bk-meet-no").checked, (document.getElementById("price-total").firstChild || {}).textContent]);
    const rows = (p) => p.$$eval("#bk-check-rows > div", (d) => d.map((x) => [x.querySelector("dt").textContent, x.querySelector("dd").textContent]).slice(-1));
    const INSIDE = TOTAL + MEET_AND_GREET, INSIDE_LINES = [...AIRPORT_LINES, ["Meet and greet", cash(MEET_AND_GREET)]];
    const p = await open(ctx, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    await picked(p);
    await p.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(INSIDE));
    assert.deepEqual(await state(p), [[], true, false, cash(INSIDE)]);
    await p.waitForTimeout(400);
    await p.goto(`${P.base}/book`, { waitUntil: "load" });
    assert.deepEqual([await p.isVisible("#restored"), await p.getAttribute("#book-form", "data-step")], [true, "search"], "the restored trip notice");
    await view(p);
    await priced(p);
    assert.deepEqual(await state(p), [[], true, false, cash(INSIDE)], "View on the restored trip keeps Inside pickup");
    assert.deepEqual((await panel(p)).lines, INSIDE_LINES);
    await next(p);
    assert.deepEqual(await rows(p), [["Pickup", "Inside pickup"]]);
    for (const path of ["/", "/locations/jfk-airport"]) {
      await p.goto(`${P.base}${path}`, { waitUntil: "load" });
      await Promise.all([p.waitForURL(/\/book#options$/), p.click("#bk-view")]);
      await priced(p);
      assert.deepEqual(await state(p), [[], true, false, cash(INSIDE)], `View on ${path} keeps Inside pickup`);
      assert.deepEqual([(await panel(p)).lines, await p.isVisible("#bk-sign-f")], [INSIDE_LINES, true]);
      await p.waitForTimeout(400);
    }
    assert.deepEqual(p.errors, []);
    await p.close();
    const q = await open(ctx, P, "/book");
    await trip(q);
    await view(q);
    await priced(q);
    await next(q);
    await priced(q);
    await details(q);
    await q.click("#bk-submit");
    await q.waitForSelector("#bk-tipd[open]");
    await q.check("#bk-t-10");
    await q.waitForTimeout(400);
    await q.goto(`${P.base}/book`, { waitUntil: "load" });
    await view(q);
    await priced(q);
    assert.deepEqual(await state(q), [[], false, true, cash(TOTAL)], "Curbside pickup comes back, and the 10% chosen in the dialog does not");
    assert.ok(!(await waText(q, CHROME_WA)).includes("Gratuity") && (await waText(q, CHROME_WA)).endsWith(`Total shown: ${cash(TOTAL)}`), "the WhatsApp text carries no tip and the ride price");
    await next(q);
    assert.deepEqual(await rows(q), [["Pickup", "Curbside pickup"]]);
    await q.click("#bk-submit");
    await q.waitForSelector("#bk-tipd[open]");
    assert.equal(await q.evaluate(() => document.querySelectorAll("[name=tip]:checked").length), 0, "the dialog opens with nothing chosen");
    await q.keyboard.press("Escape");
    await q.waitForFunction(() => !document.getElementById("bk-tipd").open);
    await q.goto(`${P.base}/`, { waitUntil: "load" });
    await Promise.all([q.waitForURL(/\/book#options$/), q.click("#bk-view")]);
    await priced(q);
    assert.deepEqual(await state(q), [[], false, true, cash(TOTAL)], "the homepage keeps Curbside pickup with no tip");
    assert.deepEqual(q.errors, []);
    await q.close();
  });
  await ctx.close();
}
const SUMX = (p) => p.evaluate(() => ["bk-edit", "bk-sstop"].map((id) => {
  const e = document.getElementById(id), r = e.getBoundingClientRect(), a = getComputedStyle(e, "::after"), v = !!e.getClientRects().length;
  return { id, v, in: e.closest("#bk-sum") ? "sum" : "", tag: e.tagName, cls: e.className, text: e.textContent, top: Math.round(r.top), h: v ? Math.round(r.height - (parseFloat(a.top) || 0) - (parseFloat(a.bottom) || 0)) : 0 };
}));
const LANDED = (f) => document.getElementById("book-form").dataset.step === "search" && (f === "bk-rdate-btn" ? ((k) => !k.hidden && k.previousElementSibling.id === f && !!document.activeElement.dataset.day && k.contains(document.activeElement))(document.getElementById("bk-cal")) : document.activeElement.id === f);
for (const [name, b] of ENGINES) {
  for (const width of [390, 1440]) {
    const touch = width < 1024;
    const ctx = await engineContext(b, P, { viewport: { width, height: touch ? 844 : 900 }, reducedMotion: "reduce", ...(touch && { hasTouch: true, isMobile: name !== "firefox" }) });
    await check(`B241 ${name} at ${width}: on the vehicle step of a one way trip Add stop sits beside Edit trip in the trip line, as a link button that does not move, and the removed Add return trip is gone`, async () => {
      for (const path of ["/", "/book", "/locations/jfk-airport", "/locations/laguardia-airport", "/locations/newark-airport", "/locations/teterboro-airport"]) {
        const p = await open(ctx, P, path);
        await stepTwo(p);
        assert.equal(new URL(p.url()).pathname, "/book", path);
        const s = await SUMX(p);
        assert.deepEqual(s.map((x) => [x.id, x.v, x.in, x.tag, x.cls, x.text]), [["bk-edit", true, "sum", "BUTTON", "lnk-btn bk-js-only is-shown", "Edit trip"], ["bk-sstop", true, "sum", "BUTTON", "lnk-btn", "Add stop"]], path);
        assert.equal(await p.$("#bk-sret"), null, path);
        assert.equal(new Set(s.map((x) => x.top)).size, 1, `${path}: the two links share one row`);
        if (touch) assert.ok(s.every((x) => x.h >= 44), `${path}: touch targets ${s.map((x) => x.h)}`);
        assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll("#bk-sum>.bk-chip")].flatMap((c) => { const r = c.getBoundingClientRect(), o = []; for (let y = r.bottom - 8; y < r.bottom; y++) for (let x = r.left + 2; x < r.right - 2; x += 4) { const e = document.elementFromPoint(x, y); e && e.closest(".bk-chip") != c && o.push(e.id || e.className); } return o; })), [], `${path}: a tap on the bottom of the route or date button opens that button, not a link`);
        assert.deepEqual([await p.getByRole("button", { name: "Add stop", exact: true }).count(), await p.isVisible("#bk-addstop"), await p.$("#bk-addret")], [1, false, null], path);
        const at = () => p.evaluate(() => ["bk-sstop", "bk-opt-h"].map((id) => Math.round(document.getElementById(id).getBoundingClientRect().top + scrollY)));
        const a = await at();
        await p.waitForTimeout(800);
        assert.deepEqual(await at(), a, `${path}: the links and the heading stay put`);
        assert.deepEqual(p.errors, [], path);
        await p.close();
      }
    });
    await check(`B241 ${name} at ${width}: Add stop on the vehicle step reopens the trip form with the new stop field focused, and the keyboard works the same`, async () => {
      const p = await open(ctx, P, "/book");
      await stepTwo(p);
      await p.click("#bk-sstop");
      await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "search" && document.activeElement.id === "bk-stop1");
      assert.deepEqual([await p.isVisible("#bk-stop1"), await p.isVisible("#bk-stop2"), await p.isVisible("#bk-addstop")], [true, false, true]);
      await place(p, "stop1", "277 Bedford Ave, Brooklyn, NY 11211");
      await p.click("#bk-view");
      await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
      assert.match(await p.textContent("#bk-sum"), /Terminal 4 to 277 Bedford Ave, Brooklyn to 350 5th Ave/);
      assert.deepEqual([await p.isVisible("#bk-sstop"), await p.$("#bk-sret")], [true, null], "one stop still leaves room for a second, and the removed Add return trip stays gone");
      await p.focus("#bk-sstop");
      await p.keyboard.press("Enter");
      await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "search" && document.activeElement.id === "bk-stop2");
      assert.deepEqual([await p.isVisible("#bk-stop2"), await p.isVisible("#bk-addstop")], [true, false]);
      await place(p, "stop2", "350 5th Ave, New York, NY 10118");
      await place(p, "to", "277 Bedford Ave, Brooklyn, NY 11211");
      await p.click("#bk-view");
      await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
      assert.deepEqual([await p.isVisible("#bk-edit"), await p.isVisible("#bk-sstop"), await p.$("#bk-sret")], [true, false, null], "two stops hide Add stop, as in the trip form");
      assert.deepEqual(p.errors, []);
      await p.close();
    });
    await check(`B241 ${name} at ${width}: Add the return trip in the price box on the vehicle step reopens the trip form on Return with the return block open and focus in the return date's calendar, then the trip line shows the return and the link hides`, async () => {
      const p = await open(ctx, P, "/book");
      await stepTwo(p);
      await p.focus("#bk-ar");
      await p.keyboard.press(name === "webkit" ? "Enter" : "Space");
      await p.waitForFunction(LANDED, "bk-rdate-btn");
      assert.deepEqual([await p.isVisible("#bk-ret-f"), await p.$("#bk-addret"), await p.isChecked("#bk-return")], [true, null, true], "the return block opens on the Return tab");
      await pickDate(p, "#bk-rdate-btn", RDATE);
      await setTime(p, "18:00", "#bk-rtime");
      await p.click("#bk-view");
      await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
      assert.match(await p.textContent("#bk-sum"), new RegExp(`Return: ${shortDate(RDATE)}, 6:00 PM`));
      assert.deepEqual([await p.isVisible("#bk-edit"), await p.isVisible("#bk-sstop"), await p.isVisible("#bk-ar")], [true, true, false]);
      assert.deepEqual(p.errors, []);
      await p.close();
    });
    await check(`B241 ${name} at ${width}: Back after Add stop or Add the return trip with nothing typed brings the one way vehicles back with the same price, no new price request`, async () => {
      const p = await open(ctx, P, "/book");
      await stepTwo(p);
      await priced(p);
      const price = await p.textContent("#price-total"), sum = await p.textContent("#bk-sum");
      let posts = 0;
      p.on("request", (r) => r.method() === "POST" && new URL(r.url()).pathname.startsWith("/api/") && posts++);
      for (const [link, focus] of [["#bk-sstop", "bk-stop1"], ["#bk-ar", "bk-rdate-btn"], ["#bk-sstop", "bk-stop1"]]) {
        await p.click(link);
        await p.waitForFunction(LANDED, focus);
        await p.goBack();
        await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options" && location.hash === "#options");
        await priced(p);
        assert.deepEqual([await p.textContent("#price-total"), await p.textContent("#bk-sum"), await p.isVisible("#bk-sstop"), await p.isVisible("#bk-ar"), await p.isChecked("#bk-return"), await p.evaluate(() => document.getElementById("bk-stop1").value), posts], [price, sum, true, true, false, "", 0], link);
      }
      await p.click("#bk-sstop");
      await p.waitForFunction(() => document.activeElement.id === "bk-stop1");
      await place(p, "stop1", "277 Bedford Ave, Brooklyn, NY 11211");
      await p.goBack();
      await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
      assert.match(await p.textContent("#bk-sum"), /Terminal 4 to 277 Bedford Ave, Brooklyn to 350 5th Ave/, "a stop that was filled in is kept");
      assert.deepEqual(p.errors, []);
      await p.close();
    });
    await check(`B241 ${name} at ${width}: by the hour the vehicle step keeps only Edit trip`, async () => {
      const p = await open(ctx, P, "/book");
      await stepTwo(p, { hour: true, from: ["350 5th Ave, New York, NY 10118"] });
      assert.deepEqual((await SUMX(p)).map((x) => x.v), [true, false]);
      await p.click("#bk-edit");
      await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "search");
      await p.click('label[for="bk-one"]');
      await place(p, "to", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
      await p.click("#bk-view");
      await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
      assert.deepEqual((await SUMX(p)).map((x) => x.v), [true, true], "switching to one way brings Add stop back");
      assert.deepEqual(p.errors, []);
      await p.close();
    });
    await ctx.close();
  }
}
const FXD = DATE, FXF = (o) => ({ airline: "United Airlines", number: "UA 123", origin: { city: "Chicago", iata: "ORD" }, destination: { city: "Newark", iata: "EWR" }, terminal: "C", scheduled: `${FXD} 12:30`, estimated: "", status: "Expected", updated: "", ...o });
const FXA = { UA123: FXF(), DL400: FXF({ airline: "Delta", number: "DL 400", origin: { city: "Atlanta", iata: "ATL" }, destination: { city: "New York", iata: "LGA" } }), UA9: FXF({ number: "UA 9", origin: { city: "Newark", iata: "EWR" }, destination: { city: "Milan", iata: "MXP" }, terminal: "1" }) };
const fxRoute = async (p) => {
  p.fx = [];
  await p.route("**/api/flight", (route) => {
    const d = JSON.parse(route.request().postData() || "{}"), f = FXA[d.number];
    if (d.probe || !f) return route.continue();
    p.fx.push(d.airport);
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ kind: d.airport === f.destination.iata ? "ok" : "elsewhere", flight: f }) });
  });
};
const fxFlight = async (p, number) => {
  await p.fill("#bk-flight", number);
  await p.locator("#bk-flight").press("Tab");
};
const fxBox = (p, sel) => p.evaluate((s) => { const e = document.querySelector(s); if (!e || !e.getClientRects().length) return null; const c = getComputedStyle(e), i = getComputedStyle(e, "::before"); return { text: e.textContent, buttons: [...e.querySelectorAll("button")].map((b) => b.textContent), bg: c.backgroundColor, icon: (i.maskImage || i.webkitMaskImage || "").includes("svg") && i.width === "20px", inside: e.getBoundingClientRect().right <= innerWidth + 0.5 }; }, sel);
const FX_EWR = "UA 123 lands at Newark (EWR), not JFK.";
const FX_PAY = `${FX_EWR} Check the pickup before you pay.`;
const fxSeen = (p) => p.evaluate(() => [...document.querySelectorAll(".bk-flw")].filter((e) => e.getClientRects().length).length);
const fxFrom = (p) => p.evaluate(() => [document.getElementById("bk-from").value, document.getElementById("bk-from-id").value]);
for (const [name, b] of ENGINES) {
  for (const width of [390, 1440]) {
    const ctx = await engineContext(b, G, { viewport: { width, height: width === 390 ? 844 : 900 }, reducedMotion: "reduce" });
    await check(`B244 ${name} at ${width}: a flight that lands at Newark while the pickup is JFK shows the warning box with the icon, Change pickup to Newark (EWR) and Keep JFK, and a flight that lands at the chosen airport shows none`, async () => {
      const p = await open(ctx, G, "/book");
      await fxRoute(p);
      await trip(p);
      await fxFlight(p, "UA123");
      await p.waitForSelector("#bk-flight-status .bk-flw");
      const box = await fxBox(p, "#bk-flight-status .bk-flw");
      assert.deepEqual([box.text, box.buttons, box.icon, box.inside], [`${FX_EWR}Change pickup to Newark (EWR)Keep JFK`, ["Change pickup to Newark (EWR)", "Keep JFK"], true, true], JSON.stringify(box));
      assert.notEqual(box.bg, "rgba(0, 0, 0, 0)");
      assert.deepEqual(p.fx, ["JFK"]);
      assert.deepEqual(await fxFrom(p), ["JFK Terminal 4", "jfk-t4"], "the warning alone leaves the pickup as it is");
      assert.equal(await p.getAttribute("#bk-flight-status", "aria-live"), "polite");
      await fxFlight(p, "EK201");
      await p.waitForFunction(() => /EK 201 from Dubai lands 2:55 PM at Terminal 4\./.test(document.getElementById("bk-flight-status").textContent));
      assert.equal(await fxSeen(p), 0, "a flight that lands at JFK shows no warning");
      await view(p);
      await priced(p);
      await next(p);
      assert.deepEqual([await fxBox(p, "#bk-flw"), await fxBox(p, "#bk-flw-p")], [null, null], "and none on step 2");
      assert.deepEqual(p.errors, []);
      await p.close();
    });
    await check(`B315 ${name} at ${width}: on the trip options, a flight from Dubai says only the free waiting after an international landing, from Chicago only the domestic one, and a flight with no origin country keeps both`, async () => {
      const p = await open(ctx, G, "/book");
      await p.route("**/api/flight", (route) => {
        const d = JSON.parse(route.request().postData() || "{}");
        const f = { EK207: ["Dubai", "DXB", 60], UA207: ["Chicago", "ORD", 45], LH207: ["Frankfurt", "FRA", 0] }[d.number];
        if (d.probe || !f) return route.continue();
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ kind: "ok", flight: { airline: "Airline", number: `${d.number.slice(0, 2)} 207`, origin: { city: f[0], iata: f[1] }, destination: { city: "New York", iata: "JFK" }, terminal: "4", ...(f[2] && { wait: f[2] }), scheduled: `${DATE} 14:55`, estimated: "", status: "Expected", updated: "" } }) });
      });
      await trip(p);
      const said = {};
      for (const number of ["EK201", "EK207", "UA207", "LH207"]) {
        if (number !== "EK201") {
          await p.click("#bk-edit");
          await p.waitForFunction(() => document.getElementById("book-form").dataset.step !== "options");
        }
        await fxFlight(p, number);
        await p.waitForFunction((n) => document.getElementById("bk-flight-status").textContent.startsWith(`${n.slice(0, 2)} ${n.slice(2)} from`), number);
        await view(p);
        await priced(p);
        await p.waitForFunction(() => !document.getElementById("bk-arrive").hidden);
        said[number] = await p.textContent("#bk-arrive span");
      }
      assert.deepEqual(said, { EK201: "You get 60 minutes of free waiting after it lands.", EK207: "You get 60 minutes of free waiting after it lands.", UA207: "You get 45 minutes of free waiting after it lands.", LH207: "You get 45 minutes of free waiting after a domestic landing and 60 minutes after an international landing." });
      assert.deepEqual(p.errors, []);
      await p.close();
    });
    await check(`B245 ${name} at ${width}: Change pickup switches the pickup to the airport and terminal the flight lands at, the flight answer then matches, and the price is the new airport's`, async () => {
      const p = await open(ctx, G, "/book");
      await fxRoute(p);
      await trip(p);
      await fxFlight(p, "DL400");
      await p.waitForSelector("#bk-flight-status .bk-flw");
      assert.equal(await p.textContent("#bk-flight-status .bk-flw"), "DL 400 lands at LaGuardia (LGA), not JFK.Change pickup to LaGuardia (LGA)Keep JFK");
      await p.click("#bk-flight-status .bk-flw button:has-text('Change pickup')");
      await p.waitForFunction(() => /^DL 400 from Atlanta lands 12:30 PM at Terminal C\./.test(document.getElementById("bk-flight-status").textContent));
      assert.deepEqual(await fxFrom(p), ["LGA Terminal C", "lga-tc"]);
      assert.equal(await p.textContent("#bk-status"), "Pickup set to LaGuardia (LGA).");
      assert.deepEqual(p.fx, ["JFK", "LGA"]);
      assert.equal(await fxSeen(p), 0);
      await view(p);
      await priced(p);
      assert.equal((await panel(p)).total, cash(allIn("suv", 168).total));
      assert.notEqual(allIn("suv", 168).total, START_OF("suv", "jfk"));
      await next(p);
      assert.deepEqual([await fxBox(p, "#bk-flw"), await fxBox(p, "#bk-flw-p")], [null, null]);
      assert.deepEqual(p.errors, []);
      await p.close();
    });
    await check(`B246 ${name} at ${width}: Keep JFK leaves the pickup and the price, says the pickup stays, and step 2 shows no reminder, also after a reload`, async () => {
      const p = await open(ctx, G, "/book");
      await fxRoute(p);
      await trip(p);
      await fxFlight(p, "UA123");
      await p.waitForSelector("#bk-flight-status .bk-flw");
      await p.click("#bk-flight-status .bk-flw button:has-text('Keep JFK')");
      assert.deepEqual([await p.textContent("#bk-flight-status"), await p.textContent("#bk-status"), await fxFrom(p)], ["UA 123 lands at Newark (EWR). Pickup stays at JFK.", "Pickup stays at JFK.", ["JFK Terminal 4", "jfk-t4"]]);
      assert.equal(await p.evaluate(() => document.activeElement.id), "bk-flight");
      await view(p);
      await priced(p);
      assert.equal((await panel(p)).total, cash(RLEG().total));
      await next(p);
      assert.deepEqual([await fxBox(p, "#bk-flw"), await fxBox(p, "#bk-flw-p")], [null, null]);
      assert.equal(await p.evaluate(() => JSON.parse(sessionStorage.getItem("nlr-book")).fx.x), 1);
      await p.waitForTimeout(400);
      await p.reload({ waitUntil: "load" });
      await p.waitForFunction(() => document.getElementById("book-form").dataset.step !== "search" && !document.getElementById("price").hidden);
      if ((await p.getAttribute("#book-form", "data-step")) !== "details") await next(p);
      await p.waitForTimeout(300);
      assert.deepEqual([await fxBox(p, "#bk-flw"), await fxBox(p, "#bk-flw-p")], [null, null], "the choice holds after a reload");
      assert.deepEqual(p.errors, []);
      await p.close();
    });
    await check(`B247 ${name} at ${width}: with the warning unresolved the rider still continues and pays with JFK, and step 2 shows the warning under the flight number and a reminder by the pay button, with no new keys in the pay post`, async () => {
      const p = await open(ctx, G, "/book");
      await fxRoute(p);
      await trip(p);
      await fxFlight(p, "UA123");
      await p.waitForSelector("#bk-flight-status .bk-flw");
      await view(p);
      await priced(p);
      await next(p);
      const field = await fxBox(p, "#bk-flw"), pay = await fxBox(p, "#bk-flw-p");
      assert.deepEqual([field.text, field.buttons, field.icon, field.inside], [`${FX_EWR}Change pickup to Newark (EWR)Keep JFK`, ["Change pickup to Newark (EWR)", "Keep JFK"], true, true], JSON.stringify(field));
      assert.deepEqual([pay.text, pay.buttons, pay.icon, pay.inside], [FX_PAY, [], true, true], JSON.stringify(pay));
      assert.ok(await p.evaluate(() => document.getElementById("bk-dflight-f").contains(document.getElementById("bk-flw")) && document.getElementById("bk-flw-p").nextElementSibling === document.getElementById("bk-go")), "under the flight number and right above the pay button");
      await details(p);
      const [req] = await Promise.all([p.waitForRequest((r) => r.url().endsWith("/api/book") && JSON.parse(r.postData() || "{}").action === "pay"), p.waitForURL(/\/booking-confirmed/), payTip(p)]);
      const body = JSON.parse(req.postData());
      assert.deepEqual([body.from_id, body.from_text, body.flight], ["jfk-t4", "JFK Terminal 4", "UA123"]);
      assert.deepEqual(Object.keys(body).filter((k) => /fx|mismatch|lands|airport/i.test(k)), []);
      await p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
      assert.equal(await p.textContent("#cf-total"), cash(RLEG().total));
      assert.deepEqual(p.errors, []);
      await p.close();
    });
    await check(`B248 ${name} at ${width}: the step 2 warning shows only while unresolved: Keep there hides both, a new flight number hides them, and Change there goes back to step 1 with the new airport's price and Trip updated`, async () => {
      const p = await open(ctx, G, "/book");
      await fxRoute(p);
      await trip(p);
      await fxFlight(p, "UA123");
      await p.waitForSelector("#bk-flight-status .bk-flw");
      await view(p);
      await priced(p);
      await next(p);
      await p.click("#bk-flw button:has-text('Keep JFK')");
      assert.deepEqual([await fxBox(p, "#bk-flw"), await fxBox(p, "#bk-flw-p"), await p.textContent("#bk-status"), await p.evaluate(() => document.activeElement.id)], [null, null, "Pickup stays at JFK.", "bk-dflight"]);
      await p.close();
      const q = await open(ctx, G, "/book");
      await fxRoute(q);
      await trip(q);
      await fxFlight(q, "DL400");
      await q.waitForSelector("#bk-flight-status .bk-flw");
      await view(q);
      await priced(q);
      await next(q);
      assert.equal((await fxBox(q, "#bk-flw-p")).text, "DL 400 lands at LaGuardia (LGA), not JFK. Check the pickup before you pay.");
      await q.fill("#bk-dflight", "DL4000");
      assert.deepEqual([await fxBox(q, "#bk-flw"), await fxBox(q, "#bk-flw-p")], [null, null], "another flight number is not the one the warning was about");
      await q.fill("#bk-dflight", "DL400");
      await q.waitForSelector("#bk-flw:not([hidden])");
      await q.click("#bk-flw button:has-text('Change pickup')");
      await q.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
      await priced(q);
      await q.waitForFunction(() => document.getElementById("bk-from-id").value === "lga-tc");
      await priced(q);
      assert.equal((await panel(q)).total, cash(allIn("suv", 168).total));
      await next(q);
      assert.notEqual(RLEG().total, allIn("suv", 168).total);
      await q.waitForSelector("#bk-upd");
      assert.equal(await q.textContent("#bk-upd"), `Trip updated. The total is now ${cash(allIn("suv", 168).total)}.`);
      assert.deepEqual([await fxBox(q, "#bk-flw"), await fxBox(q, "#bk-flw-p")], [null, null]);
      assert.match(await q.textContent("#bk-check-route"), /LGA Terminal C/);
      assert.deepEqual(q.errors, []);
      await q.close();
    });
    await check(`B249 ${name} at ${width}: a flight that lands where the site does not pick up says so with only Keep JFK, and the homepage form shows the same warning and switches the pickup`, async () => {
      const p = await open(ctx, G, "/book");
      await fxRoute(p);
      await trip(p);
      await fxFlight(p, "UA9");
      await p.waitForSelector("#bk-flight-status .bk-flw");
      const box = await fxBox(p, "#bk-flight-status .bk-flw");
      assert.deepEqual([box.text, box.buttons], ["UA 9 lands at Milan (MXP), not JFK. Check the flight number, or enter that airport as the pickup.Keep JFK", ["Keep JFK"]]);
      assert.deepEqual(await fxFrom(p), ["JFK Terminal 4", "jfk-t4"]);
      await p.close();
      const h = await open(ctx, G, "/");
      await fxRoute(h);
      await trip(h);
      await fxFlight(h, "UA123");
      await h.waitForSelector("#bk-flight-status .bk-flw");
      assert.equal(await h.textContent("#bk-flight-status .bk-flw"), `${FX_EWR}Change pickup to Newark (EWR)Keep JFK`);
      assert.ok((await fxBox(h, "#bk-flight-status .bk-flw")).inside);
      await h.click("#bk-flight-status .bk-flw button:has-text('Change pickup')");
      await h.waitForFunction(() => /^UA 123 from Chicago lands 12:30 PM at Terminal C\./.test(document.getElementById("bk-flight-status").textContent));
      assert.deepEqual(await fxFrom(h), ["EWR Terminal C", "ewr-tc"]);
      assert.deepEqual(h.errors, []);
      await h.close();
    });
    await check(`B250 ${name} at ${width}: with no flight on step 1, a flight number typed first on step 2 is looked up, shows the warning and the pay reminder there, and Change pickup sets the airport it lands at and its price`, async () => {
      const p = await open(ctx, G, "/book");
      const calls = [];
      p.on("request", (r) => r.url().endsWith("/api/flight") && !JSON.parse(r.postData() || "{}").probe && calls.push(JSON.parse(r.postData()).airport));
      await trip(p, { from: ["lga", "LaGuardia (LGA), Terminal B"] });
      await view(p);
      await priced(p);
      assert.equal((await panel(p)).total, cash(allIn("suv", 168).total));
      await next(p);
      await p.waitForSelector("#bk-flw", { state: "attached" });
      assert.deepEqual(await p.evaluate(() => { const a = document.getElementById("bk-flw"); return [a.getAttribute("aria-live"), a.textContent, a.getClientRects().length]; }), ["polite", "", 0], "the warning region is there and empty before the lookup");
      assert.deepEqual([await fxBox(p, "#bk-flw"), await fxBox(p, "#bk-flw-p")], [null, null]);
      await p.fill("#bk-dflight", "EK201");
      await p.locator("#bk-dflight").press("Tab");
      await p.waitForSelector("#bk-flw.bk-flw");
      const field = await fxBox(p, "#bk-flw"), pay = await fxBox(p, "#bk-flw-p");
      assert.deepEqual([field.text, field.buttons, field.icon, field.inside], ["EK 201 lands at JFK, not LaGuardia (LGA).Change pickup to JFKKeep LaGuardia (LGA)", ["Change pickup to JFK", "Keep LaGuardia (LGA)"], true, true], JSON.stringify(field));
      assert.deepEqual([pay.text, pay.icon, pay.inside], ["EK 201 lands at JFK, not LaGuardia (LGA). Check the pickup before you pay.", true, true], JSON.stringify(pay));
      assert.deepEqual(calls, ["LGA"]);
      await p.click("#bk-flw button:has-text('Change pickup')");
      await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
      await p.waitForFunction(() => document.getElementById("bk-from-id").value === "jfk-t4");
      await priced(p);
      assert.equal((await panel(p)).total, cash(RLEG().total));
      assert.notEqual(START_OF("suv", "jfk"), allIn("suv", 168).total);
      await next(p);
      assert.deepEqual([await fxBox(p, "#bk-flw"), await fxBox(p, "#bk-flw-p")], [null, null]);
      assert.deepEqual(p.errors, []);
      await p.close();
    });
    await ctx.close();
  }
}
{
  const picked = (p) => p.evaluate(() => { const i = document.querySelector("#book-form [name=class]:checked"); return i.dataset.v || i.value; });
  const COPY = await api("_copy.mjs");
  await check("B300 the Sprinter the passenger stepper picked for 7 passengers gives way to the rider's own car when the count fits it again, at that car's price, while a Sprinter the rider chose stays", async () => {
    for (const width of [390, 1440]) {
      const c = await context(P, { viewport: { width, height: width === 390 ? 844 : 900 } });
      const p = await open(c, P, "/book");
      await trip(p);
      await view(p);
      await priced(p);
      const own = (await panel(p)).total;
      assert.equal(await picked(p), "suv");
      await pax(p, 7);
      await p.waitForFunction(() => document.querySelector("#book-form [name=class]:checked").dataset.v === "sprinter-executive");
      await priced(p);
      assert.equal((await panel(p)).total, cash(AIRPORT_TOTALS["sprinter-executive"].jfk));
      await pax(p, 6);
      await p.waitForFunction(() => document.querySelector("#book-form [name=class]:checked").value === "suv");
      assert.ok((await p.textContent("#bk-wait")).startsWith("Changed to Business SUV for 6 passengers."), await p.textContent("#bk-wait"));
      await pax(p, 1);
      await priced(p);
      assert.deepEqual([await picked(p), (await panel(p)).total], ["suv", own], `${width}: back to the Business SUV at its own price`);
      await p.click('label[for="bk-c-first"]');
      await priced(p);
      await pax(p, 4);
      await p.waitForFunction(() => document.querySelector("#book-form [name=class]:checked").value !== "first");
      await priced(p);
      await pax(p, 2);
      await p.waitForFunction(() => document.querySelector("#book-form [name=class]:checked").value === "first");
      await priced(p);
      assert.equal(await picked(p), "first", `${width}: the rider's last click wins`);
      await p.click('label[for="bk-c-sprinter-limo"]');
      await priced(p);
      await pax(p, 1);
      await priced(p);
      await p.waitForTimeout(300);
      assert.equal(await picked(p), "sprinter-limo", `${width}: a Sprinter the rider chose stays`);
      assert.deepEqual(p.errors, []);
      await c.close();
    }
  });

  await check("B301 a pickup before the flight lands keeps its warning with Set pickup on the options and details steps at 390 and 1440, the rider can still pay for it, and the button moves the pickup and clears the warning", async () => {
    for (const width of [390, 1440]) {
      const c = await context(G, { viewport: { width, height: width === 390 ? 844 : 900 } });
      const p = await open(c, G, "/book");
      await trip(p, { time: "14:00" });
      await p.fill("#bk-flight", "EK201");
      await p.locator("#bk-flight").press("Tab");
      await p.waitForSelector("#bk-flight-status .bk-flc");
      await view(p);
      await priced(p);
      await p.waitForSelector("#bk-lw:not([hidden])");
      const box = () => p.evaluate(() => { const w = document.getElementById("bk-lw"); return [w.hidden, w.checkVisibility(), w.textContent, w.className, w.getAttribute("aria-live"), w.nextElementSibling.id]; });
      assert.deepEqual(await box(), [false, true, "This pickup is before your flight lands. EK 201 lands 2:55 PM.Set pickup to 3:00 PM", "bk-flw bk-flw--p", "polite", "bk-go"], `${width}: options step`);
      await next(p);
      assert.deepEqual((await box()).slice(0, 3), [false, true, "This pickup is before your flight lands. EK 201 lands 2:55 PM.Set pickup to 3:00 PM"], `${width}: details step`);
      if (width === 390) {
        await details(p);
        await Promise.all([p.waitForURL(/\/booking-confirmed/), payTip(p)]);
        await p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
      } else {
        await p.click("#bk-lw button");
        await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options" && document.getElementById("bk-time").value === "15:00");
        await priced(p);
        assert.equal(await p.evaluate(() => document.getElementById("bk-lw").hidden), true, "the pickup is after the landing now");
        assert.equal(await p.textContent("#bk-status"), "Pickup time set to 3:00 PM.");
      }
      assert.deepEqual(p.errors, []);
      await c.close();
    }
  });

  await check("B302 a busy price answer shows the short busy line with Try again, which prices once the server answers, and a price request that hangs shows its own line after 8 seconds instead of 42", async () => {
    const c = await context(P);
    const p = await open(c, P, "/book");
    await trip(p);
    await p.route("**/api/book", (r) => (/"action":"(options|quote)"/.test(r.request().postData() || "") ? r.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ kind: "error", code: "busy", group: "phone", heading: HEADINGS.phone, text: COPY.ERROR_BLOCK.busy }) }) : r.continue()));
    await p.click("#bk-view");
    await p.waitForFunction(() => document.getElementById("q-error").classList.contains("is-on"));
    assert.deepEqual([await p.textContent("#q-error p"), await p.isVisible("#q-retry")], ["Prices are busy right now. Try again in a minute.", true]);
    await p.unroute("**/api/book");
    await p.click("#q-retry");
    await priced(p);
    assert.equal(await p.evaluate(() => document.getElementById("q-error").classList.contains("is-on")), false);
    let held = 0;
    await p.route("**/api/book", (r) => (/"action":"(options|quote)"/.test(r.request().postData() || "") ? (held++, undefined) : r.continue()));
    const t0 = Date.now();
    await pax(p, 2);
    await p.waitForFunction(() => document.getElementById("q-error").classList.contains("is-on") && document.querySelector("#q-error p").textContent === "Prices didn't load. Try again, or send us the trip.", null, { timeout: 15000 });
    const took = Date.now() - t0;
    assert.ok(took >= 7500 && took < 12000, `${took} ms`);
    assert.deepEqual([held, await p.isVisible("#q-retry")], [1, true], "a timeout is not retried behind the rider's back");
    await p.unroute("**/api/book");
    await c.close();
  });

  await check("B303 when address search is busy the list says so and asks for the full address with the ZIP code, in the list and the status", async () => {
    const c = await context(G);
    const p = await open(c, G, "/book");
    await p.route("**/api/places", (r) => (JSON.parse(r.request().postData() || "{}").action === "suggest" ? r.fulfill({ status: 429, contentType: "application/json", body: '{"kind":"busy"}' }) : r.continue()));
    await type(p, "to", "the edition hotel");
    await p.waitForFunction(() => document.getElementById("bk-status").textContent === "Address search is busy. Type the full address with the ZIP code.");
    assert.equal(await p.textContent("#bk-to-list .bk-grp__label[role=note]"), "Address search is busy. Type the full address with the ZIP code.");
    assert.deepEqual((await rows(p, "to")).map((r) => r[0]), ["typed"]);
    await p.unroute("**/api/places");
    await c.close();
  });

  await check("B304 the WhatsApp and email messages of a round trip say Round trip above the Return line, and a one way trip says One way", async () => {
    const c = await context(P);
    const p = await open(c, P, "/book");
    await trip(p);
    await p.waitForTimeout(400);
    assert.ok((await waText(p, CHROME_WA)).includes("\nTrip: One way\n"));
    await addReturn(p);
    await pickDate(p, "#bk-rdate-btn", RDATE);
    await setTime(p, "18:00", "#bk-rtime");
    await p.waitForFunction((s) => decodeURIComponent(document.querySelector(s).getAttribute("href")).includes("Trip: Round trip"), CHROME_WA);
    const text = await waText(p, CHROME_WA);
    assert.ok(text.includes("\nTrip: Round trip\n") && !text.includes("One way") && text.includes(`\nReturn: ${new Date(`${RDATE}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}, 6:00 PM\n`), text);
    await c.close();
  });

  await check("B305 a typed tip takes thousands commas, refuses cents and a misplaced comma like 1,5, and asks once before a tip larger than the ride price, then Continue to payment goes on and pays the typed amount", async () => {
    const c = await context(P);
    const p = await open(c, P, "/book");
    const sent = posts(p);
    const ASK = "That's more than the ride price. Press Continue to payment again to keep it.";
    const paid = () => sent.filter((b) => b.action === "pay").length;
    await trip(p);
    await view(p);
    await priced(p);
    await next(p);
    await priced(p);
    await details(p);
    await p.click("#bk-submit");
    await p.waitForSelector("#bk-tipd[open]");
    await p.click('label[for="bk-t-custom"]');
    await p.fill("#bk-tipamt", "1,000");
    await p.waitForFunction((t) => document.getElementById("bk-tipd-t").textContent.endsWith(t), cash(TOTAL + 100000));
    await p.click("#bk-tipd-go");
    await p.waitForTimeout(400);
    assert.deepEqual([await p.evaluate(() => document.getElementById("bk-tipd").open), await p.textContent("#bk-tipamt-h"), await p.evaluate(() => document.activeElement.id), await p.textContent("#bk-tipd-s"), paid()], [true, ASK, "bk-tipamt", ASK, 0]);
    await p.fill("#bk-tipamt", "1000.50");
    await p.click("#bk-tipd-go");
    await p.waitForSelector("#e-tip_amount", { state: "visible" });
    assert.deepEqual([await p.evaluate(() => document.getElementById("bk-tipd").open), paid()], [true, 0], "cents are refused, never cut");
    await p.fill("#bk-tipamt", "1,5");
    await p.click("#bk-tipd-go");
    await p.waitForSelector("#e-tip_amount", { state: "visible" });
    assert.deepEqual([await p.evaluate(() => document.getElementById("bk-tipd").open), (await p.textContent("#bk-tipd-t")).includes(cash(TOTAL + 1500)), paid()], [true, false, 0], "1,5 is refused, never read as $15");
    await p.fill("#bk-tipamt", "1,000");
    await p.waitForFunction((t) => document.getElementById("bk-tipd-t").textContent.endsWith(t), cash(TOTAL + 100000));
    assert.equal(await p.textContent("#bk-tipamt-h"), TIP_HINT);
    await p.click("#bk-tipd-go");
    await p.waitForFunction((t) => document.getElementById("bk-tipamt-h").textContent === t, ASK);
    const [req] = await Promise.all([p.waitForRequest((r) => r.url().endsWith("/api/book") && JSON.parse(r.postData() || "{}").action === "pay"), p.waitForURL(/\/booking-confirmed/), p.click("#bk-tipd-go")]);
    const body = JSON.parse(req.postData());
    assert.deepEqual([body.tip, body.tip_amount, body.shown_cents], ["custom", "1000", TOTAL + 100000]);
    await c.close();
  });

  await check("B306 the screen reader status drops a pickup time message once the date or time no longer causes it", async () => {
    const c = await context(P);
    const p = await open(c, P, "/book");
    await trip(p);
    await p.evaluate(() => { document.getElementById("bk-status").textContent = "Book First Class at least 90 minutes ahead."; });
    await setTime(p, "13:00");
    await p.waitForFunction(() => document.getElementById("bk-status").textContent !== "Book First Class at least 90 minutes ahead.");
    await p.evaluate(() => { document.getElementById("bk-status").textContent = "Book a Sprinter at least 3 hours ahead."; });
    await view(p);
    await priced(p);
    assert.notEqual(await p.textContent("#bk-status"), "Book a Sprinter at least 3 hours ahead.");
    await c.close();
  });

  await check("B307 a seat with 1 passenger adds a passenger, and back at 1 passenger a party of children only needs an adult in every car, the Sprinters included, so every card says Needs an adult and the trip asks for an adult", async () => {
    const c = await context(P);
    const p = await open(c, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    await p.click("#bk-xr-kids-b");
    await p.click('#bk-kids [aria-label="More infant seats"]');
    await p.click("#bk-xr-kids-d .bk-xr__done");
    await priced(p);
    assert.deepEqual([await p.inputValue("#bk-pax"), await p.isVisible("#q-adult")], ["2", false], "an infant seat with 1 passenger makes 2 passengers, so the trip has an adult");
    await pax(p, 1);
    await p.waitForSelector("#q-adult", { state: "visible" });
    await p.waitForTimeout(400);
    assert.deepEqual(await cards(p), Array(12).fill("Needs an adult"));
    assert.equal((await p.textContent("#q-adult p")).trim(), REASONS.adult.text);
    assert.equal(REASONS.adult.text, "Every car needs at least 1 adult on board. Children count as passengers. Add an adult, or send us the trip.");
    assert.equal(await p.isVisible("#q-fix"), false, "no car to show");
    await pax(p, 2);
    await priced(p);
    assert.equal(await p.isVisible("#q-adult"), false);
    await c.close();
  });

  await check("B308 on a phone where the browser has no requestSubmit and pay2.js has not loaded, the bar's pay button opens the tip dialog like the main button, and Continue to payment posts the form", async () => {
    const c = await context(P);
    await c.addInitScript(() => { delete HTMLFormElement.prototype.requestSubmit; });
    await c.route(/\/assets\/pay2\.[A-Za-z0-9_-]+\.js$/, (r) => r.abort());
    const p = await open(c, P, "/book");
    await place(p, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await place(p, "to", "350 5th Ave, New York, NY 10118");
    await p.waitForSelector("#bk-date", { state: "visible" });
    await p.fill("#bk-date", DATE);
    await p.selectOption("#bk-time", "12:40");
    await view(p);
    await priced(p);
    await next(p);
    await details(p);
    assert.equal(await p.evaluate(() => typeof HTMLFormElement.prototype.requestSubmit), "undefined");
    await p.evaluate(() => document.getElementById("bk-bar-go").click());
    await p.waitForSelector("#bk-tipd[open]");
    assert.equal(await p.evaluate(() => document.querySelectorAll("[name=tip]:checked").length), 0);
    await p.check("#bk-t-0");
    await Promise.all([p.waitForURL(/\/booking-confirmed/), p.click("#bk-tipd-go")]);
    assert.deepEqual(p.errors.filter((e) => /requestSubmit/.test(e)), []);
    await c.close();
  });

  await check("B309 the confirmation of a round trip with a return flight says the return flight is tracked, and one without says nothing about it", async () => {
    for (const flight of ["B6 1234", ""]) {
      const c = await context(P);
      const p = await open(c, P, "/book");
      await trip(p, { from: ["350 5th Ave, New York, NY 10118"], to: ["jfk t4", "John F. Kennedy (JFK), Terminal 4"] });
      await addReturn(p);
      await pickDate(p, "#bk-rdate-btn", RDATE);
      await setTime(p, "18:00", "#bk-rtime");
      if (flight) await p.fill("#bk-rflight", flight);
      await view(p);
      await priced(p);
      await next(p);
      await details(p);
      await Promise.all([p.waitForURL(/\/booking-confirmed/), payTip(p)]);
      await p.waitForSelector("#cf-day", { state: "visible" });
      const day = await p.textContent("#cf-day span");
      assert.equal(day.includes("We track your return flight. On the return, once you have your bags"), Boolean(flight), day);
      await c.close();
    }
  });
  await check("B310 the confirmation link opened in a new tab or on another device shows the whole trip from the session: the route, When, Return, Return flight and Car, the day text and Add to calendar and Share, the same rows as the booking tab", async () => {
    const c = await context(P);
    const p = await open(c, P, "/book");
    await trip(p, { from: ["350 5th Ave, New York, NY 10118"], to: ["jfk t4", "John F. Kennedy (JFK), Terminal 4"] });
    await addReturn(p);
    await pickDate(p, "#bk-rdate-btn", RDATE);
    await setTime(p, "18:00", "#bk-rtime");
    await p.fill("#bk-rflight", "B6 1234");
    await view(p);
    await priced(p);
    await next(p);
    await details(p);
    await Promise.all([p.waitForURL(/\/booking-confirmed/), payTip(p)]);
    await p.waitForSelector("#cf-day", { state: "visible" });
    await p.waitForFunction(() => document.getElementById("cf").classList.contains("is-paid"));
    const read = (x) => x.evaluate(() => ({ route: [...document.querySelectorAll("#cf-route li")].map((li) => li.textContent), rows: [...document.querySelectorAll("#cf-rows > div")].map((r) => [r.querySelector("dt").textContent, r.querySelector("dd").textContent]), day: document.querySelector("#cf-day span").textContent, shown: ["trip", "day", "acts", "gcal", "share", "ics"].map((k) => !document.getElementById("cf-" + k).hidden && getComputedStyle(document.getElementById("cf-" + k)).display !== "none"), ref: document.getElementById("cf-ref").textContent }));
    const here = await read(p);
    const id = await p.evaluate(() => JSON.parse(sessionStorage.getItem("nlr-cf")).id);
    const c2 = await context(P, { viewport: { width: 1440, height: 900 } });
    const q = await open(c2, P, `/booking-confirmed?session_id=${id}`);
    await q.waitForFunction(() => document.getElementById("cf").classList.contains("is-paid"));
    const there = await read(q);
    assert.deepEqual(there.rows.map((r) => r[0]), ["When", "Return", "Return flight", "Car"]);
    assert.deepEqual(there, here);
    assert.deepEqual(there.shown, [true, true, true, true, true, true]);
    assert.ok(there.day.includes("We track your return flight."), there.day);
    assert.match(new URL(await q.getAttribute("#cf-gcal", "href")).searchParams.get("details"), /\nReturn: /);
    assert.deepEqual(q.errors, []);
    await c.close();
    await c2.close();
  });
  await check("B311 the price box leads with the fixed total: on the options step only Total shows with the included note, at 1440 too, Price details, a quiet text button at the start of the price group above Total, opens, without moving, the Fare, Service fee and Tolls lines between it and Total and closes them again, the Your price heading names the box for screen readers on the options step and shows on the details step, which shows every line with no toggle, and a one way card shows its price with no ride price label", async () => {
    for (const width of [390, 1440]) {
      const c = await context(P, { viewport: { width, height: width === 390 ? 844 : 900 } });
      const p = await open(c, P, "/book");
      await trip(p);
      await view(p);
      await priced(p);
      const box = () => p.evaluate(() => ({ lines: getComputedStyle(document.getElementById("price-lines")).display, total: document.getElementById("price-total").textContent, more: [document.getElementById("price-more").checkVisibility(), document.getElementById("price-more").getAttribute("aria-expanded"), document.getElementById("price-more").textContent], note: [...document.querySelectorAll("#price-notes li")].filter((l) => l.checkVisibility()).map((l) => l.textContent.replace(" (opens in a new tab)", "")) }));
      const start = await box();
      assert.deepEqual([start.lines, start.total, start.more], ["none", cash(TOTAL), [true, "false", "Price details"]], `${width}`);
      assert.equal(start.note[0], NOTES.included, `${width}: the included note stays in view`);
      assert.deepEqual((await panel(p)).lines, AIRPORT_LINES);
      const spot = () => p.evaluate(() => { const b = document.getElementById("price-more").getBoundingClientRect(), h = document.getElementById("price-h").getBoundingClientRect(), t = document.getElementById("price-total").getBoundingClientRect(), l = document.querySelector("#price .bk-lines tfoot th").getBoundingClientRect(), m = getComputedStyle(document.getElementById("price-more")); return [Math.round(b.top + scrollY), Math.abs(b.left - l.left) <= 1, b.bottom <= t.top, Math.round(t.top + scrollY), document.getElementById("price-more").parentElement === document.getElementById("price-h").parentElement, h.width <= 1 && h.height <= 1, m.textDecorationLine === "none" && m.fontSize === "14px" && m.fontWeight === "500"]; });
      const shut = await spot();
      assert.deepEqual(shut.slice(1, 3).concat(shut.slice(4)), [true, true, true, true, true], `${width}: Price details is a quiet text button at the start of the price group above Total, beside the Your price heading kept for screen readers: ${JSON.stringify(shut)}`);
      assert.equal(await p.getByRole("region", { name: "Your price" }).count(), 1, `${width}: the price box is named by Your price`);
      await p.click("#price-more");
      const opened = await spot();
      assert.ok(opened[0] === shut[0] && opened[3] > shut[3], `${width}: the lines open between the heading and Total and the toggle stays under the finger: ${JSON.stringify([shut, opened])}`);
      assert.deepEqual([(await box()).lines, (await box()).more[1]], ["table-row-group", "true"]);
      assert.ok(await p.isVisible("#price-lines tr:first-child"));
      await p.click("#price-more");
      assert.equal((await box()).lines, "none");
      assert.deepEqual(await scopes(p), Array(12).fill(""));
      await next(p);
      const det = await box();
      assert.deepEqual([det.lines, det.more[0]], ["table-row-group", false], `${width}: details step`);
      assert.ok(await p.evaluate(() => { const h = document.getElementById("price-h").getBoundingClientRect(); return h.width > 40 && h.height >= 20; }), `${width}: the details step shows the Your price heading`);
      assert.deepEqual(p.errors, []);
      await c.close();
    }
  });

  await check("B312 every Sprinter is its own card from the start (owner request): the six classes and the five Sprinters show at their prices with no 4 more Sprinters row and no Sprinter picker, 9 passengers keep all five, and a Sprinter chosen in the link is checked and shown", async () => {
    const shown = (p) => p.$$eval(".bk-card", (l) => l.filter((x) => x.checkVisibility()).map((x) => x.getAttribute("for").slice(5)));
    const c = await context(P);
    const p = await open(c, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    assert.deepEqual(await shown(p), CARD_KEYS);
    assert.deepEqual(await cards(p), JFK_CARDS);
    assert.deepEqual([await p.$("#bk-sx"), await p.isVisible("#bk-sprinter")], [null, false]);
    await c.close();
    const c2 = await context(P, { viewport: { width: 1440, height: 900 } });
    const q = await open(c2, P, "/book");
    await trip(q);
    await view(q);
    await priced(q);
    await pax(q, 9);
    await priced(q);
    assert.deepEqual(await shown(q), CARD_KEYS);
    assert.equal(await q.$("#bk-sx"), null);
    const r = await open(c2, P, `/book?trip-type=one&pickup=${encodeURIComponent("350 5th Ave, New York, NY 10118")}&dropoff=LGA&date=${DATE}&time=12:40&class=sprinter&sprinter=sprinter-white-limo`);
    await view(r);
    await priced(r);
    assert.equal(await r.evaluate(() => document.getElementById("bk-c-sprinter-white-limo").checked), true);
    assert.ok(await r.evaluate(() => document.getElementById("bk-c-sprinter-white-limo").parentNode.checkVisibility()));
    assert.deepEqual([...q.errors, ...r.errors], []);
    await c2.close();
  });

  await check("B313 one price request per burst of stepper taps: four quick taps on More passengers send one options request after the last tap, and the total keeps its amount while it waits", async () => {
    const c = await context(P);
    const p = await open(c, P, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    await p.waitForTimeout(400);
    const before = c.api.filter((u) => u.endsWith("/api/book")).length;
    const totals = [];
    for (let i = 0; i < 4; i++) {
      await p.click('#bk-pax-f [aria-label="More passengers"]');
      totals.push(await p.textContent("#price-total"));
      await p.waitForTimeout(200);
    }
    await priced(p);
    await p.waitForTimeout(600);
    assert.equal(c.api.filter((u) => u.endsWith("/api/book")).length - before, 1);
    assert.deepEqual(totals, Array(4).fill(cash(TOTAL)));
    assert.equal(await p.inputValue("#bk-pax"), "5");
    await c.close();
  });

  await check("B314 a route row on a location page opens /book with its airport filled in: JFK to Midtown Manhattan fills the pickup and The Bronx to LaGuardia the drop-off, both as the listed airport", async () => {
    const c = await context(P);
    for (const [page, row, end, label, id] of [["/locations/jfk-airport", "JFK to Midtown Manhattan", "from", "John F. Kennedy (JFK)", "jfk"], ["/locations/bronx", "The Bronx to LaGuardia", "to", "LaGuardia (LGA)", "lga"]]) {
      const p = await open(c, P, page);
      await Promise.all([p.waitForURL(/\/book(\?|#|$)/), p.locator("a.ledger__row", { hasText: row }).click()]);
      await p.waitForFunction((e) => document.getElementById(`bk-${e}`).value !== "", end);
      assert.deepEqual([await p.inputValue(`#bk-${end}`), await p.evaluate((e) => document.querySelector(`[name=${e}_id]`).value, end)], [label, id], row);
      assert.deepEqual(p.errors, []);
      await p.close();
    }
    await c.close();
  });
}
const CARD_FIT = () => {
  const g = document.createRange(), overlap = [], broken = [];
  const hit = (a, b) => a.width && b.width && a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
  for (const c of document.querySelectorAll(".bk-card")) {
    const n = c.querySelector(".bk-card__note"), s = c.querySelector(".bk-scope");
    if (n && s && s.textContent.trim() && hit(n.getBoundingClientRect(), s.getBoundingClientRect())) overlap.push(c.getAttribute("for"));
    const name = c.querySelector(".bk-card__name"), t = name.firstChild;
    for (const m of t.data.matchAll(/[^\s-]+-?/g)) {
      const tops = new Set();
      for (let i = 0; i < m[0].length; i++) {
        g.setStart(t, m.index + i);
        g.setEnd(t, m.index + i + 1);
        const q = g.getBoundingClientRect();
        if (q.width) tops.add(Math.round(q.top));
      }
      if (tops.size > 1) broken.push(`${name.textContent}: ${m[0]}`);
    }
  }
  return { overlap, broken };
};
for (const [name, b] of ENGINES) {
  for (const [width, height] of [[412, 839], [1280, 800]]) {
    const ctx = await engineContext(b, G, { viewport: { width, height }, reducedMotion: "reduce" });
    await check(`B317 ${name} at ${width}: a return pickup set before the first ride arrives shows its warning in a gold box with Change the return time ${width < 1024 ? "and in the bottom bar above Continue" : "above Continue"}, the first Continue stays on the vehicle step, says to press Continue again to keep it and brings the warning into view, the second goes on, the details step shows the warning right above Book and pay online and Tab reaches it after the price and before Book and pay online, and Change the return time opens the return date and takes the warning back above the price`, async () => {
      const WARN = "Your return pickup is before your first ride arrives.";
      const KEEP = `${WARN} Press Continue again to keep it.`;
      const p = await open(ctx, G, "/book");
      await trip(p, { time: "10:00" });
      await addReturn(p);
      await pickDate(p, "#bk-rdate-btn", DATE);
      await setTime(p, "10:20", "#bk-rtime");
      await view(p);
      await priced(p);
      await p.waitForFunction(() => !document.getElementById("bk-qline").hidden);
      const line = () => p.evaluate(() => { const l = document.getElementById("bk-qline"), r = l.getBoundingClientRect(), h = document.querySelector(".site-header").getBoundingClientRect(), bar = document.getElementById("bk-bar"), g = bar.getBoundingClientRect(), floor = getComputedStyle(bar).position === "fixed" && g.height ? g.top : innerHeight; return { text: l.firstChild.data.trim(), button: l.querySelector("button")?.textContent, gold: getComputedStyle(l).backgroundColor, seen: r.top >= h.bottom - 0.5 && r.bottom <= floor + 0.5, bottom: r.bottom }; });
      const bar = () => p.evaluate(() => { const q = document.getElementById("bk-bar-q"), r = q.getBoundingClientRect(), g = document.getElementById("bk-bar-go").getBoundingClientRect(); return { text: q.textContent, shown: getComputedStyle(q).display !== "none" && r.height > 0, above: r.bottom <= g.top + 0.5, seen: r.top >= 0 && g.bottom <= innerHeight }; });
      const s1 = await line();
      assert.deepEqual([s1.text, s1.button], [WARN, "Change the return time"]);
      assert.notEqual(s1.gold, "rgba(0, 0, 0, 0)", "the warning sits in a gold box");
      if (width < 1024) assert.deepEqual(await bar(), { text: WARN, shown: true, above: true, seen: true }, "the bottom bar shows the warning above Continue");
      else assert.ok(s1.seen && s1.bottom <= (await p.evaluate(() => document.getElementById("bk-next").getBoundingClientRect().top)), "the warning shows above Continue");
      const go = width < 1024 ? "#bk-bar-go" : "#bk-next";
      await p.click(go);
      await p.waitForFunction((t) => document.getElementById("bk-status").textContent === t, KEEP);
      await p.waitForTimeout(600);
      const s2 = await line();
      assert.deepEqual([await p.getAttribute("#book-form", "data-step"), s2.text, s2.seen], ["options", KEEP, true], "the first Continue stays and brings the warning into view");
      if (width < 1024) assert.equal((await bar()).text, KEEP);
      await p.click(width < 1024 && !(await p.isVisible("#bk-bar-go")) ? "#bk-next" : go);
      await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
      await priced(p);
      const s3 = await p.evaluate(() => { const l = document.getElementById("bk-qline"), r = l.getBoundingClientRect(), s = document.getElementById("bk-submit").getBoundingClientRect(), between = [...l.parentNode.children].filter((e) => e !== l && e.getClientRects().length && e.getBoundingClientRect().top >= r.bottom - 0.5 && e.getBoundingClientRect().bottom <= s.top + 0.5 && !e.contains(document.getElementById("bk-submit"))); return { text: l.hidden ? null : l.firstChild.data.trim(), gap: Math.round(s.top - r.bottom), between: between.map((e) => e.id || e.className) }; });
      assert.deepEqual([s3.text, s3.gap >= 0 && s3.gap <= 32, s3.between], [WARN, true, []], `the details step shows the warning right above Book and pay online: ${JSON.stringify(s3)}`);
      await p.focus("#bk-notes-add");
      const tabs = [];
      for (let i = 0; i < 25 && tabs.at(-1)?.[0] !== "bk-submit"; i++) {
        await p.keyboard.press(name === "webkit" ? "Alt+Tab" : "Tab");
        tabs.push(await p.evaluate(() => { const e = document.activeElement, s = document.getElementById("bk-side"); return [e.id || e.textContent.trim(), s.contains(e) ? Math.round(e.getBoundingClientRect().top - s.getBoundingClientRect().top) : null]; }));
      }
      const side = tabs.filter(([, y]) => y !== null), tabbed = side.map((x) => x.join("@")).join(" ");
      assert.deepEqual(side.slice(-2).map(([id]) => id), ["Change the return time", "bk-submit"], `Tab reaches Change the return time after the price and before Book and pay online: ${tabbed}`);
      assert.deepEqual(side.slice(1).filter(([, y], i) => y < side[i][1] - 4).map(([id]) => id), [], `in the side card every Tab lands at or below the last one: ${tabbed}`);
      await p.click("#bk-qline button");
      await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "search" && !document.getElementById("bk-cal").hidden);
      assert.equal(await p.evaluate(() => document.getElementById("bk-cal").previousElementSibling.id), "bk-rdate-btn", "Change the return time opens the return date");
      assert.equal(await p.evaluate(() => document.getElementById("bk-qline").nextElementSibling.id), "bk-result", "off the details step the warning sits above the price again");
      assert.deepEqual(p.errors, []);
      await p.close();
    });
    await ctx.close();
  }
  const sctx = await engineContext(b, G, { viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  await sctx.route("https://checkout.stripe.com/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>Stripe</title><p>Stripe stub</p>" }));
  await check(`B318 ${name}: back from the Stripe page, by the browser's Back and by Stripe's link to /book#resume, the details step shows the drop-off time in Your trip and the miles line again, as before payment`, async () => {
    const p = await open(sctx, G, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    await next(p);
    await priced(p);
    await details(p);
    const seen = () => p.evaluate(() => [(document.querySelector("#bk-check-route .bk-route__z") || {}).textContent || "", document.getElementById("bk-route-n").hidden ? null : document.getElementById("bk-route-n").textContent]);
    const back = () => p.waitForFunction(() => document.getElementById("book-form")?.dataset.step === "details" && /^About /.test((document.querySelector("#bk-check-route .bk-route__z") || {}).textContent || "") && !document.getElementById("bk-route-n").hidden, null, { timeout: 8000 });
    const before = await seen();
    assert.deepEqual(before, ["About 1:25 PM", DRIVE_N]);
    await p.route("**/api/book", async (r) => {
      if (JSON.parse(r.request().postData() || "{}").action !== "pay") return r.continue().catch(() => {});
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ kind: "pay", ref: "12345678", url: "https://checkout.stripe.com/c/pay/cs_test_routeback318" }) });
    });
    await Promise.all([p.waitForURL(/checkout\.stripe\.com/), payTip(p)]);
    await p.goBack({ waitUntil: "load" });
    await back();
    assert.deepEqual(await seen(), before, "after the browser's Back");
    await p.goto(`${G.base}/book#resume`, { waitUntil: "load" });
    await back();
    assert.deepEqual(await seen(), before, "after Stripe's link back to /book#resume");
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await sctx.close();
  for (const width of [280, 320]) {
    const ctx = await engineContext(b, G, { viewport: { width, height: 800 }, reducedMotion: "reduce" });
    await check(`B319 ${name} at ${width}: on a round trip and an hourly trip no Sprinter card's note runs over its both rides or hours line and no car name breaks inside a word`, async () => {
      for (const kind of ["round", "hourly"]) {
        const p = await open(ctx, G, "/book");
        if (kind === "hourly") {
          await p.click('label[for="bk-hour"]');
          await trip(p, { to: null });
          await p.selectOption("#bk-hours", "4");
        } else {
          await trip(p);
          await addReturn(p);
          await pickDate(p, "#bk-rdate-btn", RDATE);
          await setTime(p, "18:00", "#bk-rtime");
        }
        await view(p);
        await priced(p);
        const lines = await scopes(p);
        assert.ok(lines.some((x) => x), `${kind}: the cards carry a scope line`);
        assert.deepEqual(await p.evaluate(CARD_FIT), { overlap: [], broken: [] }, kind);
        assert.deepEqual(p.errors, []);
        await p.close();
      }
    });
    await ctx.close();
  }
  const tctx = await engineContext(b, G, { viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  await check(`B320 ${name}: at 390 Tab on the vehicle step reaches Where we meet and the sign name before the cards and the tip, in the order a phone draws them, so no Tab jumps back up the page, at 1440 they follow the cards and the tip in the markup as on the screen, and turning back to 390 puts them before the cards again, and while the sign name has focus a turn waits until focus leaves, with no page error`, async () => {
    const p = await open(tctx, G, "/book");
    await trip(p);
    await view(p);
    await priced(p);
    await p.check("#bk-meet");
    await priced(p);
    await p.focus("#bk-opt-h");
    const seq = [];
    for (let i = 0; i < 40 && seq.at(-1)?.[0] !== "bk-next"; i++) {
      await p.keyboard.press(name === "webkit" ? "Alt+Tab" : "Tab");
      seq.push(await p.evaluate(() => { const e = document.activeElement; return [e.id || e.tagName, Math.round(e.getBoundingClientRect().top + scrollY)]; }));
    }
    const ids = seq.map(([id]) => id);
    assert.deepEqual(["bk-xr-pets-b", "bk-meet", "bk-sign", "bk-c-suv", "bk-ti-0", "bk-next"].map((id) => ids.indexOf(id)).every((v, i, a) => v >= 0 && (!i || v > a[i - 1])), true, ids.join(" "));
    assert.deepEqual(seq.slice(1).filter(([, y], i) => y < seq[i][1] - 4).map(([id]) => id), [], `every Tab lands at or below the last one: ${seq.map((x) => x.join("@")).join(" ")}`);
    const order = () => p.evaluate(() => [...document.getElementById("bk-opts").children].map((e) => e.id).filter((id) => ["bk-meet-f", "bk-sign-f", "bk-cards", "bk-tip-f"].includes(id)));
    assert.deepEqual(await order(), ["bk-meet-f", "bk-sign-f", "bk-cards", "bk-tip-f"]);
    await p.setViewportSize({ width: 1440, height: 900 });
    await p.waitForTimeout(300);
    assert.deepEqual(await order(), ["bk-cards", "bk-tip-f", "bk-meet-f", "bk-sign-f"]);
    assert.ok(await p.evaluate(() => document.getElementById("bk-meet-f").getBoundingClientRect().top > document.getElementById("bk-coach-large").getBoundingClientRect().bottom && document.getElementById("bk-meet-f").getBoundingClientRect().top >= document.getElementById("bk-tip-f").getBoundingClientRect().bottom), "at 1440 Where we meet is drawn after the cards and the tip");
    await p.setViewportSize({ width: 390, height: 844 });
    await p.waitForTimeout(300);
    assert.deepEqual(await order(), ["bk-meet-f", "bk-sign-f", "bk-cards", "bk-tip-f"]);
    const sign = () => p.evaluate(() => [document.activeElement.id, document.getElementById("bk-sign").value]);
    for (const [width, height, typed, before, after] of [[1440, 900, "Ana", ["bk-meet-f", "bk-sign-f", "bk-cards", "bk-tip-f"], ["bk-cards", "bk-tip-f", "bk-meet-f", "bk-sign-f"]], [390, 844, "Ana Lopez", ["bk-cards", "bk-tip-f", "bk-meet-f", "bk-sign-f"], ["bk-meet-f", "bk-sign-f", "bk-cards", "bk-tip-f"]]]) {
      await p.focus("#bk-sign");
      await p.keyboard.press("End");
      await p.keyboard.type(typed.slice((await p.inputValue("#bk-sign")).length));
      await p.setViewportSize({ width, height });
      await p.waitForTimeout(300);
      assert.deepEqual(p.errors, [], `at ${width} with the sign name in focus`);
      assert.deepEqual([await sign(), await order()], [["bk-sign", typed], before], `at ${width} with the sign name in focus`);
      await p.keyboard.press(name === "webkit" ? "Alt+Tab" : "Tab");
      await p.waitForTimeout(300);
      assert.deepEqual(await order(), after, `at ${width} once focus leaves the sign name`);
    }
    assert.deepEqual(p.errors, []);
    await p.close();
  });
  await tctx.close();
}
{
  const { signTicket } = await api("_ticket.mjs");
  const { vipLines } = await import("./vip-lib.mjs");
  const FIELD = "Morristown Municipal Airport, Airport Road, Morristown, NJ";
  const keep = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  for (const k of ENV_KEYS) delete process.env[k];
  process.env.GOOGLE_MOCK = "true";
  const ticket = signTicket("mock-morristown-airport", "airport-other", FIELD, Date.now(), 0, "NJ");
  for (const k of ENV_KEYS) keep[k] === undefined ? delete process.env[k] : (process.env[k] = keep[k]);
  const COURT = "100 Court St, Brooklyn, NY 11201", FIFTH = "350 5th Ave, New York, NY 10118", GARDEN = "300 Garden St, Hoboken, NJ 07030", HUDSON = "30 Hudson St, Jersey City, NJ 07302", FBO = "1 Airport Rd, Morristown, NJ 07960";
  const JFK = ["jfk", "John F. Kennedy (JFK)"], LGA = ["lga", "LaGuardia (LGA)"], EWR = ["ewr", "Newark Liberty (EWR)"], SQUARE = ["1535 Broadway, New York, NY 10036"];
  const shownLines = (total, tolls = 0) => vipLines(total, tolls).map((line) => [line.label, cash(line.cents)]);
  const morristown = async (p, end) => {
    await p.route("**/api/places", async (r) => {
      const body = JSON.parse(r.request().postData());
      if (body.action === "suggest" && /^morristown/i.test(body.input)) {
        const res = await r.fetch();
        const j = await res.json();
        return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...j, kind: "ok", google: true, items: [{ id: "mock-morristown-airport", main: "Morristown Municipal Airport", secondary: "Airport Road, Morristown, NJ, USA", types: ["airport"], mainMatches: [[0, 10]], proof: "A".repeat(43) }] }) });
      }
      if (body.action === "pick" && body.id === "mock-morristown-airport") return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ kind: "ok", zone: "airport-other", area: "Another airport", airport: true, ticket, map: true }) });
      return r.continue();
    });
    await type(p, end, "Morristown Municipal");
    await p.click(`#bk-${end}-list [role=option][data-kind="google"]`);
    await p.waitForFunction((e) => /^v1\./.test(document.getElementById(`bk-${e}-ticket`).value), end);
  };
  const choose = async (p, total) => {
    await p.click('label[for="bk-c-vip"]');
    await p.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t && !document.getElementById("price-total").getAttribute("aria-busy"), total);
  };
  const pays = async (p, total, lines) => {
    await next(p);
    await details(p);
    await priced(p);
    const bodies = [];
    p.on("request", (r) => r.method() === "POST" && r.url().endsWith("/api/book") && bodies.push(JSON.parse(r.postData() || "{}")));
    await Promise.all([p.waitForURL(/\/booking-confirmed/), payTip(p)]);
    assert.equal(bodies.find((b) => b.action === "pay").class, "vip");
    await p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
    assert.deepEqual([await p.$$eval("#cf-lines tr", (r) => r.map((x) => [x.cells[0].textContent, x.cells[1].textContent])), await p.textContent("#cf-total")], [lines, total]);
  };
  for (const [width, height] of [[390, 844], [1440, 900]]) {
    const ctx = await context(G, { viewport: { width, height } });
    for (const [tag, name, from, to, total, tolls, notes] of [
      ["B337", "Brooklyn to JFK", [COURT], JFK, 35000, 1276, NOTES.included + POLICY.later.airport],
      ["B338", "Hoboken to Newark", [GARDEN], EWR, 35000, 0, ALL_IN_AIRPORT],
      ["B339", "Times Square to 1 Airport Rd, Morristown", SQUARE, [FBO], 40000, 0, ALL_IN_NOTE],
      ["B340", "350 5th Ave to 277 Bedford Ave", [FIFTH], ["277 Bedford Ave, Brooklyn, NY 11211"], 28931, 0, ALL_IN_NOTE],
    ]) {
      await check(`${tag} at ${width} ${name} costs ${cash(total)} in the VIP First Class SUV: every card has a price and none says Price on request, the lines and notes are the ones of that price, no request shows, CLS stays 0, and it pays that total through to the confirmation`, async () => {
        const p = await open(ctx, G, "/book");
        await trip(p, { from, to, time: "14:00" });
        await view(p);
        await priced(p);
        await settle(p, 400);
        const shown = await cards(p);
        assert.deepEqual([shown.map((c) => /^\$\d/.test(c)), shown[2]], [Array(12).fill(true), cash(total)], shown.join(" | "));
        assert.ok(!(await p.evaluate(() => document.getElementById("bk-cards").innerText)).includes("Price on request"));
        await choose(p, cash(total));
        assert.deepEqual(await panel(p), { lines: shownLines(total, tolls), total: cash(total), notes });
        assert.deepEqual([await p.isVisible("#quote .bk-q.is-on"), await p.isVisible("#bk-next"), await overflow(p)], [false, true, 0]);
        const [value, shifts] = await cls(p);
        assert.equal(value, 0, shifts.join(" | "));
        await pays(p, cash(total), shownLines(total, tolls));
        assert.deepEqual([p.errors, p.failed], [[], []]);
        await p.close();
      });
    }
    await check(`B341 at ${width} the VIP First Class SUV shows from the first frame of the vehicle step the notes of the price that comes, with no change when it arrives, on eleven trips: Brooklyn and Jersey City to JFK, Hoboken to Newark, Times Square to Morristown Airport picked from the list and to its street address, JFK to LaGuardia, a city ride, Philadelphia, a JFK pickup with a stop and its Extra stop line, a round trip to JFK, and a round trip whose return runs from JFK to Hoboken`, async () => {
      const back = async (p) => {
        await addReturn(p);
        await pickDate(p, "#bk-rdate-btn", RDATE);
        await setTime(p, "18:00", "#bk-rtime");
      };
      const trips = [
        ["Brooklyn to JFK", [COURT], JFK],
        ["Hoboken to Newark", [GARDEN], EWR],
        ["Jersey City to JFK", null, JFK, async (p) => { await type(p, "from", HUDSON); await p.waitForFunction(() => document.querySelector('#bk-from-list [data-kind="typed"] .bk-opt__area')?.textContent === "Outside New York City"); await p.keyboard.press("Escape"); }],
        ["Times Square to Morristown Airport", SQUARE, null, (p) => morristown(p, "to")],
        ["Times Square to 1 Airport Rd", SQUARE, [FBO]],
        ["JFK to LaGuardia", JFK, LGA],
        ["a city ride", [FIFTH], ["277 Bedford Ave, Brooklyn, NY 11211"]],
        ["Philadelphia", [FIFTH], ["1500 Market St, Philadelphia, PA 19102"]],
        ["a JFK pickup with a stop", JFK, [FIFTH], async (p) => { await p.click("#bk-addstop"); await place(p, "stop1", "277 Bedford Ave, Brooklyn, NY 11211"); }],
        ["a round trip to JFK", [FIFTH], JFK, null, back],
        ["a round trip with its own return", [FIFTH], JFK, null, async (p) => { await back(p); await p.click("#bk-ret-edit"); await place(p, "rfrom", ...JFK); await place(p, "rto", "1332 clinton", "1332 Clinton Street"); }],
      ];
      const seen = [];
      for (const [name, from, to, ends, after] of trips) {
        const p = await open(ctx, G, "/book?class=vip");
        if (from) await place(p, "from", ...from);
        if (to) await place(p, "to", ...to);
        if (ends) await ends(p);
        await pickDate(p, "#bk-date-btn", DATE);
        await setTime(p, "14:00");
        if (after) await after(p);
        const answers = [];
        await p.route("**/api/book", async (route) => {
          const body = JSON.parse(route.request().postData() || "{}");
          const res = await route.fetch();
          const answer = await res.json();
          if (body.action === "options" && body.class === "vip") answers.push(answer);
          await new Promise((r) => setTimeout(r, 700));
          await route.fulfill({ response: res, json: answer }).catch(() => {});
        });
        await p.evaluate(() => {
          window.__seen = [];
          const look = () => {
            const box = document.getElementById("price-notes"), total = document.getElementById("price-total");
            if (document.getElementById("book-form").dataset.step === "options" && !document.getElementById("price").hidden) {
              const c = box.cloneNode(true);
              c.querySelectorAll(".sr-only").forEach((x) => x.remove());
              const now = JSON.stringify([/\d/.test((total.firstChild || {}).textContent || "") && !total.getAttribute("aria-busy") ? "priced" : "loading", c.textContent]);
              if (window.__seen.at(-1) !== now) window.__seen.push(now);
            }
            requestAnimationFrame(look);
          };
          look();
        });
        await p.click("#bk-view");
        await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
        await priced(p);
        await settle(p, 300);
        assert.equal(await p.evaluate(() => document.querySelector("[name=class]:checked").value), "vip", name);
        assert.ok(answers.length >= 1 && answers.every((a) => a.price), `${name} ${JSON.stringify(answers).slice(0, 300)}`);
        const want = answers.at(-1).price.notes.join("");
        const states = (await p.evaluate(() => window.__seen)).map((x) => JSON.parse(x));
        assert.deepEqual(states, [["loading", want], ["priced", want]], name);
        const box = await panel(p);
        assert.deepEqual([box.notes, box.total], [want, cash(answers.at(-1).price.total_cents)], name);
        assert.deepEqual(box.lines.filter(([label]) => label === "Extra stop"), name === "a JFK pickup with a stop" ? [["Extra stop", "$20.00"]] : [], name);
        const [value, shifts] = await cls(p);
        if (after) assert.ok(value < 0.001 && shifts.every((x) => x === "bk-policy,price-notes"), `${name} moves only for the ride by ride line every car gets: ${value} ${shifts.join(" | ")}`);
        else assert.equal(value, 0, `${name} ${shifts.join(" | ")}`);
        assert.deepEqual([p.errors, p.failed], [[], []], name);
        seen.push(box.total);
        await p.close();
      }
      assert.deepEqual(seen, ["$350.00", "$350.00", "$350.00", "$400.00", "$400.00", "$351.78", "$289.31", "$952.61", "$371.78", "$700.00", "$700.00"]);
    });
    await ctx.close();
  }
  for (const width of [360, 375, 390, 393, 412, 430]) {
    const ctx = await context(G, { viewport: { width, height: 844 } });
    await check(`B342 at ${width} the vehicle step loads with CLS 0 and the VIP First Class SUV card keeps its height when its price takes over 500 ms, for a New Jersey, a Brooklyn, a Queens and a Manhattan pickup to JFK`, async () => {
      for (const [from, total] of [["Secaucus, NJ 07094", "$413.76"], [COURT, "$350.00"], ["30-30 Steinway St, Astoria, NY 11103", "$350.00"], [FIFTH, "$350.00"]]) {
        const p = await open(ctx, G, "/book");
        await type(p, "from", from);
        await p.waitForTimeout(400);
        await p.keyboard.press("Escape");
        await place(p, "to", ...JFK);
        await pickDate(p, "#bk-date-btn", DATE);
        await setTime(p, "14:00");
        await p.route("**/api/book", async (route) => { if (route.request().method() === "POST") await new Promise((r) => setTimeout(r, 700)); await route.continue().catch(() => {}); });
        await p.click("#bk-view");
        await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options" && document.querySelector("#bk-p-vip .bk-sk"));
        const tall = () => p.evaluate(() => Math.round(document.querySelector('label[for="bk-c-vip"]').getBoundingClientRect().height));
        const loading = await tall();
        await priced(p);
        await settle(p, 400);
        assert.deepEqual([await p.textContent("#bk-p-vip .bk-fig"), await tall(), await overflow(p)], [total, loading, 0], from);
        const [value, shifts] = await cls(p);
        assert.equal(value, 0, `${from} ${shifts.join(" | ")}`);
        assert.deepEqual([p.errors, p.failed], [[], []], from);
        await p.close();
      }
    });
    await ctx.close();
  }
}

for (const [name, b] of ENGINES.slice(1)) await b.close();

await browser.close();
if (failures) {
  console.error(`\n${failures} book browser assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll book browser tests passed");
process.exit(0);
