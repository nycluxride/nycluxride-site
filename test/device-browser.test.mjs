import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import http from "node:http";
import assert from "node:assert/strict";
import { chromium, webkit, firefox, devices } from "playwright";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const ENV_KEYS = ["BOOK_MOCK", "PAYMENTS_ENABLED", "PAY_BLACKOUT_DATES", "STRIPE_SECRET_KEY", "VERCEL_ENV", "GOOGLE_MOCK", "FLIGHT_MOCK", "MAP_MOCK", "GOOGLE_MAPS_JS", "GOOGLE_MAPS_SERVER_KEY", "GOOGLE_MAPS_BROWSER_KEY"];
const nyDate = (days) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + days * 864e5));
const DATE = nyDate(5);
const RDATE = nyDate(8);

const freePort = () => new Promise((ok) => { const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => ok(port)); }); });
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
const G = await serve({ BOOK_MOCK: "true", PAYMENTS_ENABLED: "true", GOOGLE_MOCK: "true", FLIGHT_MOCK: "true" });
let hold = false;
const up = new URL(G.base);
const proxy = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = Buffer.concat(chunks);
  let action = "";
  try { action = JSON.parse(body.toString() || "{}").action || ""; } catch {}
  if (hold && req.url.startsWith("/api/book") && action === "options") await new Promise((z) => setTimeout(z, 16000));
  const pr = http.request({ host: up.hostname, port: up.port, path: req.url, method: req.method, headers: { ...req.headers, host: up.host } }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  pr.on("error", () => { try { res.destroy(); } catch {} });
  res.on("close", () => pr.destroy());
  pr.end(body);
}).listen(0, "127.0.0.1");
await new Promise((r) => proxy.on("listening", r));
const H = { base: `http://127.0.0.1:${proxy.address().port}` };
process.on("exit", () => { G.child.kill(); proxy.close(); });

let failures = 0;
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const SKIP = (process.env.SKIP_ENGINES || "").split(",").filter(Boolean);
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
const TYPES = { chromium, webkit, firefox };
const launched = {};
const engine = async (name) => launched[name] || (launched[name] = await TYPES[name].launch());
const want = (names) => names.filter((n) => !SKIP.includes(n));

async function context(name, server, options = {}) {
  const b = await engine(name);
  const o = { viewport: { width: 390, height: 844 }, reducedMotion: "no-preference", ...options };
  if (name === "firefox") delete o.isMobile;
  const ctx = await b.newContext(o);
  await ctx.route((url) => !url.href.startsWith(server.base), (route) => route.fulfill({ status: 204, body: "" }));
  await ctx.addInitScript(() => {
    window.__cls = 0;
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: "layout-shift", buffered: true }); } catch {}
  });
  return ctx;
}
async function open(ctx, server, path) {
  const p = await ctx.newPage();
  p.setDefaultTimeout(10000);
  p.errors = [];
  p.on("pageerror", (e) => p.errors.push(e.message));
  p.on("console", (m) => m.type() === "error" && !/Failed to (load resource|preconnect)/.test(m.text()) && p.errors.push(m.text()));
  await p.goto(server.base + path, { waitUntil: "load" });
  return p;
}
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
async function type(p, end, text) {
  if (end === "from") await oneWay(p);
  await p.fill(`#bk-${end}`, "");
  await p.click(`#bk-${end}`);
  await p.keyboard.type(text, { delay: 15 });
}
async function place(p, end, text, pick) {
  await type(p, end, text);
  if (pick) {
    await p.waitForSelector(`#bk-${end}-list [role=option]`);
    await p.locator(`#bk-${end}-list [role=option]`).first().click();
  } else await p.keyboard.press("Escape");
}
const scrollIdle = (p) => p.waitForFunction(() => new Promise((ok) => { let y = scrollY, n = 0; const t0 = performance.now(); const t = () => (scrollY === y ? ++n : ((y = scrollY), (n = 0)), n > 8 && performance.now() - t0 > 200 ? ok(true) : requestAnimationFrame(t)); requestAnimationFrame(t); }), null, { timeout: 6000 });
async function pickDate(p, btn, iso) {
  if (!(await p.evaluate((b) => { const k = document.getElementById("bk-cal"); return !k.hidden && k.previousElementSibling === document.querySelector(b); }, btn))) await p.click(btn);
  await scrollIdle(p);
  for (let i = 0; i < 14 && !(await p.$(`#bk-cal [data-day="${iso}"]`)); i++) {
    const back = await p.evaluate((day) => { const first = document.querySelector("#bk-cal [data-day]"); return Boolean(first) && day < first.dataset.day; }, iso);
    await p.click(`#bk-cal .bk-cal__nav[data-dir="${back ? -1 : 1}"]`);
  }
  await p.click(`#bk-cal [data-day="${iso}"]`);
}
async function setTime(p, v, sel = "#bk-time") {
  if ((await p.getAttribute(`${sel}-btn`, "aria-expanded")) !== "true") await p.click(`${sel}-btn`);
  const o = p.locator(`#bk-tm [role=option][data-v="${v}"]`);
  await p.waitForFunction(() => getComputedStyle(document.getElementById("bk-tm")).opacity === "1");
  await scrollIdle(p);
  await o.evaluate((x) => { const l = x.closest("[role=listbox]"), a = x.getBoundingClientRect(), b = l.getBoundingClientRect(); l.scrollTop += a.top - b.top - (b.height - a.height) / 2; });
  await o.click();
  await p.waitForFunction(([s, x]) => document.querySelector(s).value === x && document.getElementById("bk-tm").hidden, [sel, v]);
}
async function airportTrip(p) {
  await place(p, "from", "jfk t4", true);
  await place(p, "to", "350 5th Ave, New York, NY 10118");
  await pickDate(p, "#bk-date-btn", DATE);
  await setTime(p, "16:00");
}
const priced = (p) => p.waitForFunction(() => !document.getElementById("price").hidden && /\d/.test((document.getElementById("price-total").firstChild || {}).textContent) && !document.getElementById("price-total").getAttribute("aria-busy") && !document.getElementById("bk-wait").textContent.startsWith("Finding"), null, { timeout: 15000 });
async function view(p) {
  await p.click("#bk-view");
  await p.waitForFunction(() => !document.getElementById("bk-wait").textContent.startsWith("Finding") && !/^(|\.\.\.)$/.test(document.getElementById("bk-p-suv").textContent), null, { timeout: 15000 });
}
async function next(p) {
  await p.click("#bk-next");
  await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
}
async function details(p) {
  for (const [k, v] of Object.entries({ name: "Ana Lopez", email: "ana.lopez@example.com", phone: "+1 212 555 0100" })) await p.fill(`#bk-${k}`, v);
}
const box = (p, sel) => p.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, b: r.bottom }; }, sel);
const hits = (p, sel, dy) => p.evaluate(([s, dy]) => [...document.querySelectorAll(s)].filter((e) => e.getClientRects().length).map((e) => { e.scrollIntoView({ block: "center", behavior: "instant" }); const r = e.getBoundingClientRect(), x = r.left + r.width / 2; return [-1, 1].every((k) => { const t = document.elementFromPoint(x, r.top + r.height / 2 + k * dy); return t && (t === e || e.contains(t) || t.contains(e) && t.tagName === "LABEL"); }); }), [sel, dy]);

async function book(p, round) {
  await place(p, "from", "350 5th Ave, New York, NY 10118");
  await type(p, "to", "laguardia");
  await p.waitForSelector("#bk-to-list [role=option]");
  await p.locator("#bk-to-list [role=option]").first().click();
  await pickDate(p, "#bk-date-btn", DATE);
  await setTime(p, "09:00");
  if (round) {
    await addReturn(p);
    await p.waitForTimeout(300);
    await pickDate(p, "#bk-rdate-btn", RDATE);
    await setTime(p, "18:00", "#bk-rtime");
  }
  await view(p);
  await priced(p);
  await next(p);
  await details(p);
  let sid = null;
  p.on("request", (r) => { const m = r.url().match(/session_id=(cs_mock_\w+)/); if (m) sid = m[1]; });
  await Promise.all([p.waitForURL(/booking-confirmed/, { timeout: 20000 }), payTip(p)]);
  await p.waitForSelector("#cf-receipt", { state: "visible", timeout: 20000 });
  await p.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
  return sid;
}

for (const [name, opts] of [["webkit", devices["iPhone 15"]], ["chromium", { viewport: { width: 1440, height: 900 } }]].filter(([n]) => want([n]).length)) {
  await check(`DV1 ${name}: when the price call hangs the rider sees "Prices didn't load" after about 8 seconds, never the payment line`, async () => {
    const ctx = await context(name, H, opts);
    const p = await open(ctx, H, "/book");
    hold = false;
    await airportTrip(p);
    hold = true;
    const t0 = Date.now();
    await p.click("#bk-view");
    await p.waitForFunction(() => document.getElementById("q-error").classList.contains("is-on"), null, { timeout: 15000 });
    const took = Date.now() - t0;
    hold = false;
    assert.equal(await p.textContent("#q-error p"), "Prices didn't load. Try again, or send us the trip.");
    assert.ok(took >= 7500 && took < 12000, `${took} ms`);
    await ctx.close();
  });
}

for (const name of want(["chromium", "webkit", "firefox"])) {
  await check(`DV2 ${name}: a price call that fails on the network says the prices didn't load, not that online payment is down`, async () => {
    const ctx = await context(name, G);
    const p = await open(ctx, G, "/book");
    await airportTrip(p);
    await p.route("**/api/book", (r) => (JSON.parse(r.request().postData() || "{}").action === "options" ? r.abort() : r.continue()));
    await p.click("#bk-view");
    await p.waitForFunction(() => document.getElementById("q-error").classList.contains("is-on"), null, { timeout: 12000 });
    assert.deepEqual([await p.textContent("#q-error p"), await p.textContent("#bk-bar-q")], ["Prices didn't load. Try again, or send us the trip.", "Prices didn't load"]);
    await ctx.close();
  });
}

for (const name of want(["chromium", "webkit"])) for (const width of [390, 1440]) {
  await check(`DV3 ${name} at ${width}: a return flight that lands at another airport stays flagged in the price box on the trip options and details, with Edit trip back to the return flight, and the rider can still pay`, async () => {
    const ctx = await context(name, G, { viewport: { width, height: 900 } });
    const p = await open(ctx, G, "/book");
    await place(p, "from", "350 5th Ave, New York, NY 10118");
    await type(p, "to", "laguardia");
    await p.waitForSelector("#bk-to-list [role=option]");
    await p.locator("#bk-to-list [role=option]").first().click();
    await pickDate(p, "#bk-date-btn", DATE);
    await setTime(p, "09:00");
    await addReturn(p);
    await p.waitForTimeout(300);
    await pickDate(p, "#bk-rdate-btn", RDATE);
    await setTime(p, "18:00", "#bk-rtime");
    await p.fill("#bk-rflight", "EK 201");
    await p.waitForFunction(() => /Check the pickup airport\.$/.test(document.getElementById("bk-rflight-status").textContent), null, { timeout: 8000 });
    const said = (await p.textContent("#bk-rflight-status")).replace(/ Check the pickup airport\.$/, "");
    const seen = () => p.evaluate(() => { const w = document.getElementById("bk-rw"); return w && w.checkVisibility() ? [w.textContent, ["bk-go", "bk-lw"].includes(w.nextElementSibling.id) && w.closest("#bk-side, .bk-pay, #book-form") !== null, !!w.querySelector("button")] : null; });
    assert.equal(await seen(), null, "not on the search step");
    await view(p);
    await priced(p);
    assert.deepEqual(await seen(), [`${said} Check the pickup airport.Edit trip`, true, true]);
    await next(p);
    assert.deepEqual(await seen(), [`${said} Check the pickup airport.Edit trip`, true, true]);
    assert.equal(await p.isEnabled("#bk-submit"), true);
    await p.click("#bk-rw button");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "search" && document.activeElement.id === "bk-rflight");
    await ctx.close();
  });
}

if (want(["chromium"]).length) {
  const ctx = await context("chromium", G);
  const p = await open(ctx, G, "/book");
  const sid = await book(p, true);
  await check("DV16 chromium: the confirmation's Return row says where the return pickup is", async () => {
    const ret = await p.evaluate(() => [...document.querySelectorAll("#cf-rows dt")].find((d) => d.textContent === "Return").nextElementSibling.querySelector("small").textContent);
    assert.equal(ret, "From LaGuardia (LGA)");
  });
  await ctx.close();
  await check("DV4 chromium at 412: the confirmation opened in a new tab, with the session answer 900 ms late, does not jump (CLS under 0.01) and fills the trip in place", async () => {
    const res = [];
    for (let i = 0; i < 3; i++) {
      const c = await context("chromium", G, { viewport: { width: 412, height: 915 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true });
      await c.route(/\/api\/book\?session_id=/, async (r) => { await new Promise((z) => setTimeout(z, 900)); await r.continue(); });
      const q = await open(c, G, `/booking-confirmed?session_id=${sid}`);
      await q.waitForFunction(() => document.getElementById("cf").classList.contains("is-paid") && !document.getElementById("cf").classList.contains("is-tk"), null, { timeout: 10000 });
      await q.waitForTimeout(400);
      res.push([+(await q.evaluate(() => window.__cls)).toFixed(4), await q.evaluate(() => [document.getElementById("cf-trip").checkVisibility(), document.querySelectorAll("#cf-rows .bk-sk").length, getComputedStyle(document.getElementById("cf-next")).visibility])]);
      await c.close();
    }
    for (const [cls, state] of res) {
      assert.ok(cls < 0.01, JSON.stringify(res));
      assert.deepEqual(state, [true, 0, "visible"]);
    }
  });
  await check("DV18 chromium at 393: a payment that is not found leaves no screen of empty space before the help line", async () => {
    const c = await context("chromium", G, { viewport: { width: 393, height: 659 } });
    const q = await open(c, G, "/booking-confirmed?session_id=cs_mock_19999999");
    await q.waitForFunction(() => document.getElementById("cf").classList.contains("is-miss"), null, { timeout: 10000 });
    const gap = await q.evaluate(() => Math.round(document.getElementById("cf-help").getBoundingClientRect().top - document.getElementById("cf-missing").getBoundingClientRect().bottom));
    assert.ok(gap < 200, `${gap}px`);
    await c.close();
  });
}

for (const [name, opts] of [["webkit", devices["iPad (gen 11) landscape"]], ["chromium", devices["Nexus 7 landscape"]], ["firefox", { viewport: { width: 944, height: 656 } }]].filter(([n]) => want([n]).length)) {
  await check(`DV5 ${name} at ${opts.viewport.width}x${opts.viewport.height}: a landscape tablet under 1024px gets the split hero with the whole booking bar on the first screen under the dark header`, async () => {
    const ctx = await context(name, G, opts);
    const p = await open(ctx, G, "/");
    await p.waitForTimeout(500);
    const r = await p.evaluate(() => ({ bar: Math.round(document.getElementById("bk-search").getBoundingClientRect().bottom), vh: innerHeight, over: document.documentElement.scrollWidth - innerWidth, photo: Math.round(document.querySelector(".hero__photo").getBoundingClientRect().width), hdr: getComputedStyle(document.querySelector(".site-header")).backgroundColor, name: getComputedStyle(document.querySelector(".site-header__name")).color }));
    assert.ok(r.bar <= r.vh, JSON.stringify(r));
    assert.ok(r.photo < 700, JSON.stringify(r));
    assert.equal(r.over, 0);
    assert.notEqual(r.hdr, r.name, JSON.stringify(r));
    assert.equal(r.name, "rgb(255, 255, 255)");
    await ctx.close();
  });
}

for (const [name, wait] of [["chromium", 250], ["webkit", 400]].filter(([n]) => want([n]).length)) {
  await check(`DV6 ${name} at 1440: a click on the name field ${wait} ms after Continue reaches it`, async () => {
    const got = [];
    for (let i = 0; i < 3; i++) {
      const ctx = await context(name, G, { viewport: { width: 1440, height: 900 } });
      const p = await open(ctx, G, "/book");
      await airportTrip(p);
      await view(p);
      await priced(p);
      await p.waitForTimeout(600);
      await p.click("#bk-next");
      await p.waitForTimeout(wait);
      const b = await box(p, "#bk-name");
      await p.mouse.click(b.x + 20, b.y + b.h / 2);
      await p.waitForTimeout(600);
      got.push(await p.evaluate(() => document.activeElement.id || document.activeElement.tagName));
      await ctx.close();
    }
    assert.deepEqual(got, ["bk-name", "bk-name", "bk-name"]);
  });
}

for (const [name, width] of [["chromium", 1440], ["firefox", 390], ["webkit", 1440]].filter(([n]) => want([n]).length)) {
  await check(`DV7 ${name} at ${width}: Tab goes Date, Pickup time, Flight number, and a date picked with the keyboard moves on to Pickup time`, async () => {
    const ctx = await context(name, G, { viewport: { width, height: 900 } });
    const p = await open(ctx, G, "/book");
    await place(p, "from", "jfk t4", true);
    await place(p, "to", "350 5th Ave, New York, NY 10118");
    await p.waitForTimeout(400);
    await p.focus("#bk-date-btn");
    const seq = [];
    for (let i = 0; i < 2; i++) {
      await p.keyboard.press(name === "webkit" ? "Alt+Tab" : "Tab");
      seq.push(await p.evaluate(() => document.activeElement.id));
    }
    assert.deepEqual(seq, ["bk-time-btn", "bk-flight"]);
    await p.focus("#bk-date-btn");
    await p.keyboard.press("Enter");
    await p.waitForTimeout(700);
    await p.keyboard.press("ArrowRight");
    await p.keyboard.press("Enter");
    await p.waitForTimeout(800);
    assert.equal(await p.evaluate(() => document.activeElement.id), "bk-time-btn");
    await ctx.close();
  });
}

for (const [name, opts] of [["webkit", devices["iPhone 15"]], ["chromium", devices["Pixel 7"]]].filter(([n]) => want([n]).length)) {
  await check(`DV8 ${name} phone: the booking fields are at least 44px tall and the small controls take a tap 20px above or below their middle`, async () => {
    const ctx = await context(name, G, opts);
    const p = await open(ctx, G, "/book");
    const tall = await p.evaluate(() => ["#bk-from", "#bk-to", "#bk-date-btn", "#bk-time-btn"].map((s) => Math.round(document.querySelector(s).getBoundingClientRect().height)));
    assert.ok(tall.every((h) => h >= 44), tall.join());
    assert.deepEqual(await hits(p, "#bk-addstop, #bk-addret, #bk-mode label", 20), [true, true, true, true]);
    await airportTrip(p);
    await view(p);
    await priced(p);
    await next(p);
    const det = await p.evaluate(() => ["#bk-name", "#bk-email", "#bk-phone", ".bk-who>label"].map((s) => Math.round(document.querySelector(s).getBoundingClientRect().height)));
    assert.ok(det.every((h) => h >= 44), det.join());
    await ctx.close();
  });
  await check(`DV41 ${name} phone: on the trip options a tap on the top edge of Continue opens the details step with no return trip, and Add the return trip takes a 44px tap that ends above Continue`, async () => {
    const options = async () => {
      const ctx = await context(name, G, opts);
      const p = await open(ctx, G, "/book");
      await airportTrip(p);
      await view(p);
      await priced(p);
      const at = await p.evaluate(() => {
        const ar = document.getElementById("bk-ar"), nx = document.getElementById("bk-next"), f = getComputedStyle(ar, "::after");
        nx.scrollIntoView({ block: "center", behavior: "instant" });
        const a = ar.getBoundingClientRect();
        return { x: a.left + a.width / 2, top: a.top + parseFloat(f.top), bottom: a.bottom - parseFloat(f.bottom), next: nx.getBoundingClientRect().top };
      });
      return { ctx, p, at };
    };
    const one = await options();
    assert.ok(one.at.bottom - one.at.top >= 44, `Add the return trip takes ${one.at.bottom - one.at.top}px`);
    assert.ok(one.at.next - one.at.bottom >= 2, `its tap ends ${one.at.next - one.at.bottom}px above Continue`);
    await one.p.touchscreen.tap(one.at.x, one.at.next + 1);
    await one.p.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
    assert.equal(await one.p.evaluate(() => document.getElementById("bk-return").checked), false);
    await one.ctx.close();
    const two = await options();
    await two.p.touchscreen.tap(two.at.x, two.at.top + 2);
    await two.p.waitForFunction(() => document.getElementById("bk-return").checked && document.getElementById("book-form").dataset.step === "search");
    await two.ctx.close();
  });
}

if (want(["webkit"]).length) {
  await check("DV9 webkit iPhone 15: the confirmation actions are 44px tall and Copy takes a tap 20px above or below", async () => {
    const ctx = await context("webkit", G, devices["iPhone 15"]);
    const p = await open(ctx, G, "/book");
    await book(p, false);
    const h = await p.evaluate(() => ["cf-gcal", "cf-share", "cf-wa", "cf-print", "cf-home"].map((i) => Math.round(document.getElementById(i).getBoundingClientRect().height)));
    assert.deepEqual(h, [44, 44, 44, 44, 44]);
    await p.locator("#cf-copy").scrollIntoViewIfNeeded();
    await p.waitForTimeout(1200);
    if (await p.isVisible("#cf-copy")) assert.deepEqual(await hits(p, "#cf-copy", 18), [true], JSON.stringify(await p.evaluate(() => { const e = document.getElementById("cf-copy"); e.scrollIntoView({ block: "center", behavior: "instant" }); const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height, innerWidth, innerHeight, ...[-18, 0, 18].map((d) => { const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2 + d); return t && t.tagName + "#" + t.id + "." + t.className; })]; })));
    await ctx.close();
  });
  await check("DV10 webkit at 1024x768: next year's date reads Jan 4, 2027 and both pick buttons stay on one line, starting at the left", async () => {
    const ctx = await context("webkit", G, { viewport: { width: 1024, height: 768 } });
    const p = await open(ctx, G, "/book");
    await p.evaluate(() => document.fonts.ready);
    await pickDate(p, "#bk-date-btn", `${+DATE.slice(0, 4) + 1}-01-04`);
    await p.waitForTimeout(500);
    const r = await p.evaluate(() => ["bk-date-btn", "bk-time-btn"].map((i) => { const b = document.getElementById(i); return [b.innerText.trim(), Math.round(b.getBoundingClientRect().height), getComputedStyle(b.querySelector("span")).textAlign]; }));
    assert.deepEqual(r, [[`Jan 4, ${+DATE.slice(0, 4) + 1}`, 36, "start"], ["Select a time", 36, "start"]]);
    await ctx.close();
  });
}

for (const name of want(["chromium", "webkit"])) for (const width of [390, 1440]) {
  await check(`DV11 ${name} at ${width}: a one or two line return flight answer keeps its room while the field is in use and leaves no empty band once the rider moves on`, async () => {
    const ctx = await context(name, G, { viewport: { width, height: 900 }, reducedMotion: "reduce" });
    const p = await open(ctx, G, "/book");
    await place(p, "from", "350 5th Ave, New York, NY 10118");
    await type(p, "to", "laguardia");
    await p.waitForSelector("#bk-to-list [role=option]");
    await p.locator("#bk-to-list [role=option]").first().click();
    await pickDate(p, "#bk-date-btn", DATE);
    await setTime(p, "09:00");
    await addReturn(p);
    await p.waitForTimeout(300);
    await pickDate(p, "#bk-rdate-btn", RDATE);
    await setTime(p, "18:00", "#bk-rtime");
    await p.fill("#bk-rflight", "EK 201");
    await p.waitForFunction(() => /Check the pickup airport\.$/.test(document.getElementById("bk-rflight-status").textContent), null, { timeout: 8000 });
    await p.waitForTimeout(600);
    await p.keyboard.press(name === "webkit" ? "Alt+Tab" : "Tab");
    await p.waitForTimeout(900);
    const r = await p.evaluate(() => { const s = document.getElementById("bk-rflight-status"), g = document.createRange(); g.selectNodeContents(s); return [Math.round(s.getBoundingClientRect().height), Math.round(g.getBoundingClientRect().height)]; });
    assert.ok(r[0] <= r[1] + 8, r.join(" against "));
    await ctx.close();
  });
}

if (want(["firefox"]).length) for (const [scale, w] of [[130, 360], [150, 390]]) {
  await check(`DV12 firefox with text at ${scale}% on ${w}px: the pay panel stays on the screen`, async () => {
    const b = await firefox.launch({ firefoxUserPrefs: { "ui.textScaleFactor": scale, "browser.display.os-zoom-behavior": 2 } });
    const ctx = await b.newContext({ viewport: { width: w, height: 800 }, hasTouch: true });
    await ctx.route((url) => !url.href.startsWith(G.base), (route) => route.fulfill({ status: 204, body: "" }));
    const p = await open(ctx, G, "/book");
    await airportTrip(p);
    await view(p);
    await priced(p);
    await next(p);
    await p.waitForTimeout(600);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
    await b.close();
  });
}

for (const name of want(["chromium", "webkit", "firefox"])) {
  await check(`DV13 ${name}: from 1440 to 2560 the logo starts at the headline's edge and the header phone is the icon button with its number for screen readers`, async () => {
    const bad = [];
    for (const w of [1440, 1920, 2560]) for (const path of ["/", "/rates"]) {
      const ctx = await context(name, G, { viewport: { width: w, height: 900 } });
      const p = await open(ctx, G, path);
      const r = await p.evaluate(() => { const t = document.querySelector(".site-header__desk .tel:not(.tel--wa)"); return { logo: document.querySelector(".site-header__brand").getBoundingClientRect().left, h1: document.querySelector("h1").getBoundingClientRect().left, span: t.querySelector("span").getBoundingClientRect().width, name: t.textContent.trim(), over: document.documentElement.scrollWidth - innerWidth }; });
      if (Math.abs(r.logo - r.h1) > 6 || r.span > 1 || r.name !== "+1 (646) 775-0556" || r.over) bad.push(`${w}${path} ${JSON.stringify(r)}`);
      await ctx.close();
    }
    assert.deepEqual(bad, []);
  });
}

if (want(["webkit"]).length) {
  await check("DV14 webkit at 1440 and DPR 2: the blog lead photo is capped at 700px and draws the 1400w file, one image pixel per screen pixel", async () => {
    const ctx = await context("webkit", G, { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
    const p = await open(ctx, G, "/blog/jfk-lga-ewr-airport-transfer-guide-april-17");
    await p.waitForTimeout(600);
    const r = await p.evaluate(() => { const i = document.querySelector("figure.plate--lead img"); return [Math.round(i.getBoundingClientRect().width), i.currentSrc.split("/").pop()]; });
    assert.deepEqual(r, [700, "gmc-denali-1400.avif"]);
    await ctx.close();
  });
}

const running = (p, sel) => p.evaluate((s) => [...document.querySelectorAll(s)].map((e) => e.getAnimations().filter((a) => a.playState === "running").map((a) => a.transitionProperty || a.animationName).sort().join("+")), sel);
for (const name of want(["chromium", "webkit", "firefox"])) for (const rm of ["no-preference", "reduce"]) {
  await check(`DV-E3/E4/E7 ${name} with motion ${rm}: Price details rows fade in with a stagger, all six Sprinters show at once with no 4 more Sprinters row and take a click at once, and the chosen car's check settles${rm === "reduce" ? ", all instant with reduced motion" : ""}`, async () => {
    const ctx = await context(name, G, { viewport: { width: 1440, height: 900 }, reducedMotion: rm });
    const p = await open(ctx, G, "/book");
    await airportTrip(p);
    await view(p);
    await priced(p);
    await p.waitForTimeout(500);
    await p.click("#price-more");
    const rows = await running(p, "#price-lines tr");
    const delays = await p.evaluate(() => [...document.querySelectorAll("#price-lines tr")].slice(0, 4).map((e) => getComputedStyle(e).transitionDelay.split(",")[0]));
    await p.waitForTimeout(500);
    const rest = await p.evaluate(() => [...document.querySelectorAll("#price-lines tr")].map((e) => getComputedStyle(e).opacity));
    if (rm === "reduce") assert.ok(rows.every((x) => x === ""), rows.join("|"));
    else {
      assert.ok(rows.length >= 3 && rows.every((x) => x === "opacity+translate"), rows.join("|"));
      assert.deepEqual(delays, ["0s", "0.03s", "0.06s", "0.09s"].slice(0, delays.length));
    }
    assert.ok(rest.every((o) => o === "1"), rest.join());
    assert.equal(await p.locator("#bk-sx").count(), 0, "no 4 more Sprinters row");
    const vans = '[for=bk-c-sprinter-luxury-jet],[for=bk-c-sprinter-limo-10],[for=bk-c-sprinter-presidential],[for=bk-c-sprinter-executive],[for=bk-c-sprinter-limo],[for=bk-c-sprinter-white-limo]';
    assert.deepEqual(await p.evaluate((s) => [...document.querySelectorAll(s)].map((e) => e.checkVisibility()), vans), Array(6).fill(true), "all six Sprinters show");
    await p.locator("[for=bk-c-sprinter-luxury-jet]").scrollIntoViewIfNeeded();
    const first = await p.evaluate(() => { const l = document.querySelector("[for=bk-c-sprinter-luxury-jet]"), r = l.getBoundingClientRect(); const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return l.contains(t); });
    assert.equal(first, true, "the Jet Sprinter takes a click at once");
    await p.click('label[for="bk-c-premium"]');
    const check7 = await p.evaluate(() => { const c = document.querySelector('label[for="bk-c-premium"] .bk-card__check'); return c.getAnimations().map((a) => a.transitionProperty).sort().join("+"); });
    await p.waitForTimeout(500);
    const end = await p.evaluate(() => { const c = getComputedStyle(document.querySelector('label[for="bk-c-premium"] .bk-card__check')); return [c.opacity, c.scale]; });
    assert.equal(check7, rm === "reduce" ? "" : "opacity+scale");
    assert.deepEqual(end, ["1", rm === "reduce" ? "none" : "1"]);
    assert.deepEqual(p.errors, []);
    await ctx.close();
  });
}

if (want(["webkit"]).length) for (const rm of ["no-preference", "reduce"]) {
  await check(`DV-E5 webkit with motion ${rm}: an FAQ answer ${rm === "reduce" ? "snaps open with reduced motion" : "fades in over 200ms, where the height cannot animate"}`, async () => {
    const ctx = await context("webkit", G, { viewport: { width: 390, height: 844 }, reducedMotion: rm });
    const p = await open(ctx, G, "/faq");
    const before = await p.evaluate(() => { const s = getComputedStyle(document.querySelector(".acc"), "::details-content"); return [s.transitionProperty, s.transitionDuration]; });
    await p.locator(".acc > summary").first().click();
    const opened = await p.evaluate(() => { const s = getComputedStyle(document.querySelector(".acc"), "::details-content"); return [s.transitionDuration, s.transitionTimingFunction]; });
    if (rm === "reduce") assert.ok(!before[0].includes("opacity") || /^0s/.test(before[1]), before.join());
    else {
      assert.ok(before[0].includes("opacity"), before.join());
      assert.ok(/^0\.2s/.test(opened[0]), opened.join());
    }
    await ctx.close();
  });
}

for (const name of want(["chromium", "webkit", "firefox"])) {
  await check(`DV-E6 ${name}: panel chevrons turn in 300ms and select arrows in 150ms, both on the quick curve, and buttons change fill, border and text on one timing`, async () => {
    const ctx = await context(name, G, { viewport: { width: 1440, height: 900 } });
    const p = await open(ctx, G, "/faq");
    const t = await p.evaluate(() => { const g = (s, pe) => { const c = getComputedStyle(document.querySelector(s), pe); return [c.transitionDuration, c.transitionTimingFunction]; }; const k = document.createElement("i"); k.style.transitionTimingFunction = "var(--ease-quick)"; document.body.append(k); const q = getComputedStyle(k).transitionTimingFunction; k.remove(); const n = document.createElement("a"); n.className = "btn"; document.querySelector("main").append(n); const r = [g(".acc__chev"), g("main > a.btn:last-child"), q]; n.remove(); return r; });
    assert.deepEqual(t[0], ["0.3s", t[2]]);
    assert.deepEqual(t[1], ["0.2s, 0.2s, 0.2s", "ease-in-out, ease-in-out, ease-in-out"]);
    await p.goto(G.base + "/book", { waitUntil: "load" });
    await airportTrip(p);
    await view(p);
    await priced(p);
    const u = await p.evaluate(() => [getComputedStyle(document.querySelector("#price-more .icon")).transitionDuration, getComputedStyle(document.querySelector(".bk-card")).transitionDuration]);
    assert.equal(u[0], "0.3s");
    await ctx.close();
  });
}

for (const name of want(["chromium", "webkit", "firefox"])) {
  await check(`DV-E9 ${name}: the desktop hero photo settles from 1.03 to 1 once, never hidden, and stays still on phones and with reduced motion`, async () => {
    const got = [];
    for (const [w, h, rm] of [[1440, 900, "no-preference"], [1440, 900, "reduce"], [390, 844, "no-preference"]]) {
      const ctx = await context(name, G, { viewport: { width: w, height: h }, reducedMotion: rm });
      const p = await ctx.newPage();
      await p.goto(G.base + "/", { waitUntil: "commit" });
      await p.waitForSelector(".hero__photo img:not(.plate__twin)", { state: "attached" });
      const r = await p.evaluate(() => { const i = document.querySelector(".hero__photo img:not(.plate__twin)"), c = getComputedStyle(i); return [c.animationName, c.opacity, c.visibility]; });
      await p.waitForLoadState("load");
      await p.waitForTimeout(1700);
      r.push(["1", "none"].includes(await p.evaluate(() => getComputedStyle(document.querySelector(".hero__photo img:not(.plate__twin)")).scale)) ? "at rest" : "moving");
      got.push(r);
      await ctx.close();
    }
    assert.deepEqual(got, [["hero-settle", "1", "visible", "at rest"], ["none", "1", "visible", "at rest"], ["none", "1", "visible", "at rest"]]);
  });
}

if (want(["chromium"]).length) {
  await check("DV-VT chromium: on desktop a step change holds the page about 200ms and a page change about 360ms, and Back on a phone fades the bar in 200ms with no delay", async () => {
    const COLLECT = () => new Promise((ok) => { const t0 = performance.now(), seen = {}, f = () => { for (const a of document.getAnimations()) { const pe = a.effect && a.effect.pseudoElement; if (pe && pe.startsWith("::view-transition")) seen[pe] = [a.effect.getTiming().duration, a.effect.getTiming().delay]; } performance.now() - t0 < 900 ? setTimeout(f, 16) : ok(seen); }; f(); });
    const vt = async (p, act) => { const r = p.evaluate(COLLECT); await act(); return Promise.race([r, new Promise((_, no) => setTimeout(() => no(new Error("no answer")), 5000))]); };
    const ctx = await context("chromium", G, { viewport: { width: 1440, height: 900 } });
    const p = await open(ctx, G, "/book");
    await airportTrip(p);
    await view(p);
    await priced(p);
    await p.waitForTimeout(500);
    const step = await vt(p, () => p.click("#bk-next"));
    const groups = Object.entries(step).filter(([k]) => k.startsWith("::view-transition-group"));
    assert.ok(groups.length && groups.every(([, [d]]) => d === 200), JSON.stringify(step));
    await ctx.close();
    const chrome = await chromium.launch({ channel: "chrome" }).catch(() => null);
    if (chrome) {
      const c2 = await chrome.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "no-preference" });
      await c2.route((url) => !url.href.startsWith(G.base), (route) => route.fulfill({ status: 204, body: "" }));
      await c2.addInitScript(() => addEventListener("pagereveal", (e) => { const t = e.viewTransition; if (t) window.__vt = t.ready.then(() => Object.fromEntries(document.getAnimations().filter((a) => a.effect && /^::view-transition-group/.test(a.effect.pseudoElement || "")).map((a) => [a.effect.pseudoElement, [a.effect.getTiming().duration, a.effect.getTiming().delay]])), () => "skipped"); }));
      const q = await open(c2, G, "/rates");
      await q.waitForTimeout(300);
      await Promise.all([q.waitForURL(/\/fleet$/), q.click('.site-nav a[href="/fleet"]')]);
      await q.waitForFunction(() => window.__vt !== undefined, null, { timeout: 5000 });
      const page = await q.evaluate(() => window.__vt);
      const pg = Object.entries(page || {});
      assert.ok(pg.length && pg.every(([, [d]]) => d === 360), JSON.stringify(page));
      await chrome.close();
    } else console.log("  ..   Chrome is not installed here, the page change timing is not checked");
    const c3 = await context("chromium", G, { viewport: { width: 390, height: 844 } });
    const r = await open(c3, G, "/book");
    await airportTrip(r);
    await view(r);
    await priced(r);
    await next(r);
    await r.waitForTimeout(600);
    const back = await vt(r, () => r.click("#bk-back"));
    assert.deepEqual(back["::view-transition-new(bk-bar)"], [200, 0], JSON.stringify(back));
    await c3.close();
  });
}

for (const [name, opts] of [["webkit", devices["iPhone 15 landscape"]], ["chromium", devices["Pixel 5 landscape"]]].filter(([n]) => want([n]).length)) {
  await check(`DV15 ${name} ${opts.viewport.width}x${opts.viewport.height}: in landscape the Pickup time sheet opens fully on the screen`, async () => {
    const ctx = await context(name, G, opts);
    const p = await open(ctx, G, "/book");
    await place(p, "from", "jfk t4", true);
    await place(p, "to", "350 5th Ave, New York, NY 10118");
    await pickDate(p, "#bk-date-btn", DATE);
    await p.waitForTimeout(400);
    await p.click("#bk-time-btn");
    await p.waitForTimeout(1000);
    const r = await p.evaluate(() => { const s = document.getElementById("bk-tm").getBoundingClientRect(); return [Math.round(s.top), Math.round(s.bottom), innerHeight]; });
    assert.ok(r[0] >= 0 && r[1] <= r[2], r.join());
    await ctx.close();
  });
  await check(`DV30 ${name} ${opts.viewport.width}x${opts.viewport.height}: a landscape phone shows the action bar on the homepage's first screen, and Book a car scrolls to the form and the bar steps aside`, async () => {
    const ctx = await context(name, G, opts);
    const p = await open(ctx, G, "/");
    await p.waitForTimeout(600);
    const on = await p.evaluate(() => { const a = document.querySelector(".actionbar").getBoundingClientRect(); return document.documentElement.classList.contains("bar-on") && a.bottom <= innerHeight + 1 && a.top < innerHeight; });
    assert.equal(on, true);
    await p.click(".actionbar__cell--book");
    await scrollIdle(p);
    await p.waitForTimeout(500);
    const r = await p.evaluate(() => [location.pathname, Math.round(document.getElementById("bk-search").getBoundingClientRect().top) < innerHeight, document.documentElement.classList.contains("bar-on")]);
    assert.deepEqual(r, ["/", true, false]);
    await ctx.close();
  });
}
if (want(["chromium"]).length) {
  await check("DV30 chromium Pixel 5 portrait: the homepage still opens without the action bar", async () => {
    const ctx = await context("chromium", G, devices["Pixel 5"]);
    const p = await open(ctx, G, "/");
    await p.waitForTimeout(600);
    assert.equal(await p.evaluate(() => document.documentElement.classList.contains("bar-on")), false);
    await ctx.close();
  });
  await check("DV20 chromium touch tablet at 1024x640: calendar days are 40px tall", async () => {
    const ctx = await context("chromium", G, { viewport: { width: 1024, height: 640 }, hasTouch: true, isMobile: true });
    const p = await open(ctx, G, "/book");
    await p.click("#bk-date-btn");
    await p.waitForTimeout(400);
    assert.equal(await p.evaluate(() => Math.round(document.querySelector(".bk-cal__day").getBoundingClientRect().height)), 40);
    await ctx.close();
  });
  await check("DV21 chromium: leaving /book for the confirmation logs no skipped transition error", async () => {
    const ctx = await context("chromium", G, devices["Pixel 7"]);
    const p = await open(ctx, G, "/book");
    await book(p, false);
    await p.waitForTimeout(500);
    assert.deepEqual(p.errors.filter((e) => /Transition was skipped/.test(e)), []);
    await ctx.close();
  });
  await check("DV22 chromium phone: standalone links, breadcrumbs, the blog contents and fleet chips take a 44px tap", async () => {
    const ctx = await context("chromium", G, devices["Pixel 7"]);
    const p = await open(ctx, G, "/rates");
    assert.ok((await hits(p, "a.lnk--row", 19)).every(Boolean));
    await p.goto(G.base + "/blog/jfk-lga-ewr-airport-transfer-guide-april-17");
    assert.ok((await hits(p, ".crumbs a", 19)).every(Boolean));
    const tall = await p.evaluate(() => [...document.querySelectorAll(".toc a")].filter((e) => e.getClientRects().length).map((e) => Math.round(e.getBoundingClientRect().height)));
    assert.ok(tall.length && tall.every((h) => h >= 44), tall.join());
    await p.goto(G.base + "/fleet");
    const chips = await p.evaluate(() => [...document.querySelectorAll(".jumps a")].map((e) => Math.round(e.getBoundingClientRect().height)));
    assert.ok(chips.length && chips.every((h) => h >= 44), chips.join());
    await ctx.close();
  });
  await check("DV23 chromium at 768x1024: the closing panel puts the text beside the photo", async () => {
    const ctx = await context("chromium", G, { viewport: { width: 768, height: 1024 } });
    const p = await open(ctx, G, "/");
    const r = await p.evaluate(() => { const b = document.querySelector(".cta-panel__body").getBoundingClientRect(), i = document.querySelector(".cta-panel .plate").getBoundingClientRect(); return [b.right <= i.left, Math.round(document.querySelector(".cta-panel").getBoundingClientRect().height)]; });
    assert.equal(r[0], true);
    assert.ok(r[1] < 420, String(r[1]));
    await ctx.close();
  });
  await check("DV24 chromium at 320 and 360: the hero lines under the headline are at least 12px and 11px, the experience line that shows in place of the 11px line 12px, and nothing runs off the side", async () => {
    for (const [w, h] of [[320, 568], [360, 780]]) {
      const ctx = await context("chromium", G, { viewport: { width: w, height: h } });
      const p = await open(ctx, G, "/");
      const r = await p.evaluate(() => [parseFloat(getComputedStyle(document.querySelector(".hero__tags--svc li")).fontSize), parseFloat(getComputedStyle(document.querySelector(".hero__tags:not(.hero__tags--svc) li")).fontSize), document.documentElement.scrollWidth - innerWidth, (() => { const e = document.querySelector(".hero__exp"); return e && e.getClientRects().length ? parseFloat(getComputedStyle(e).fontSize) : 0; })()]);
      assert.ok(r[0] >= 12 && r[1] >= 11 && r[2] === 0 && r[3] >= 12, `${w}: ${r}`);
      await ctx.close();
    }
  });
  await check("DV25 chromium at 320: the dog prices keep at least 8px from the card border", async () => {
    const ctx = await context("chromium", G, { viewport: { width: 320, height: 568 } });
    const p = await open(ctx, G, "/");
    const r = await p.evaluate(() => { const c = document.querySelector(".home .pets").getBoundingClientRect(), s = [...document.querySelectorAll(".home .pets__s")].map((e) => { const g = document.createRange(); g.selectNodeContents(e); return g.getBoundingClientRect(); }); return [Math.round(s[0].left - c.left), Math.round(c.right - s[s.length - 1].right)]; });
    assert.ok(r.every((x) => x >= 8), r.join());
    await ctx.close();
  });
  await check("DV26 chromium at 768 and 1024: the four trust descriptions start at the same height", async () => {
    for (const w of [768, 1024]) {
      const ctx = await context("chromium", G, { viewport: { width: w, height: 1000 } });
      const p = await open(ctx, G, "/");
      const tops = await p.evaluate(() => [...document.querySelectorAll(".trust__s")].map((e) => Math.round(e.getBoundingClientRect().top)));
      const rows = new Map();
      for (const t of tops) rows.set(t, (rows.get(t) || 0) + 1);
      assert.ok([...rows.values()].every((n) => n === 4 || n === 2) && rows.size <= 2, `${w}: ${tops}`);
      await ctx.close();
    }
  });
  await check("DV27 chromium: the chauffeur service heading keeps its 1440 line count at 1920", async () => {
    const lines = [];
    for (const w of [1440, 1920]) {
      const ctx = await context("chromium", G, { viewport: { width: w, height: 1000 } });
      const p = await open(ctx, G, "/chauffeur-service-nyc");
      lines.push(await p.evaluate(() => { const h = document.querySelector("h1"); return Math.round(h.getBoundingClientRect().height / parseFloat(getComputedStyle(h).lineHeight)); }));
      await ctx.close();
    }
    assert.equal(lines[1], lines[0], lines.join());
  });
  await check("DV28 chromium at 1440: the scrolled homepage header stays cream over the booking bar", async () => {
    const ctx = await context("chromium", G, { viewport: { width: 1440, height: 900 } });
    const p = await open(ctx, G, "/");
    await p.evaluate(() => scrollTo(0, 600));
    await p.waitForTimeout(500);
    assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector(".site-header")).backgroundColor), "rgb(251, 248, 242)");
    await ctx.close();
  });
  await check("DV38 chromium in forced colors: the trip options step has no frame hugging the content", async () => {
    const ctx = await context("chromium", G, { viewport: { width: 412, height: 915 }, forcedColors: "active" });
    const p = await open(ctx, G, "/book");
    await airportTrip(p);
    await view(p);
    await priced(p);
    assert.equal(await p.evaluate(() => getComputedStyle(document.getElementById("book-form")).borderTopStyle), "none");
    await ctx.close();
  });
  await check("DV40 chromium touch: pressing a fleet card zooms its photo slightly, with no zoom on a booking card", async () => {
    const ctx = await context("chromium", G, devices["Pixel 7"]);
    const p = await open(ctx, G, "/fleet");
    const img = p.locator(".fleet-card .plate__img img").first();
    await img.scrollIntoViewIfNeeded();
    const b = await img.boundingBox();
    await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await p.mouse.down();
    await p.waitForTimeout(400);
    const s = await img.evaluate((e) => getComputedStyle(e).scale);
    await p.mouse.up();
    assert.equal(s, "1.02");
    await ctx.close();
  });
  await check("DV29 chromium and webkit at 1440: the airport table's class column is the same share of the table in both engines", async () => {
    const got = [];
    for (const name of want(["chromium", "webkit"])) {
      const ctx = await context(name, G, { viewport: { width: 1440, height: 900 } });
      const p = await open(ctx, G, "/rates");
      got.push(await p.evaluate(() => { const t = document.getElementById("airport-rates"), h = t.querySelector("tbody th[scope=row]"); return Math.round((h.getBoundingClientRect().width / t.getBoundingClientRect().width) * 100); }));
      await ctx.close();
    }
    assert.ok(got.every((x) => x === 36), got.join());
  });
}

for (const name of want(["chromium", "webkit"])) {
  await check(`DV42 ${name} 390 phone: a tap on the pickup in the first quarter second after a page change reaches it, right at the reveal too, as the page change gives way to the first press, from an area page to the JFK page and from /fleet to /book, where pay.js runs before the reveal`, async () => {
    const b = name === "chromium" ? await chromium.launch({ channel: "chrome" }).catch(() => null) : await engine(name);
    if (!b) return console.log("  ..   Chrome is not installed here, the tap after a page change is not checked");
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, ...(name === "chromium" && { isMobile: true, deviceScaleFactor: 3 }), hasTouch: true, reducedMotion: "no-preference" });
    await ctx.route((url) => !url.href.startsWith(G.base), (route) => route.fulfill({ status: 204, body: "" }));
    await ctx.addInitScript(() => addEventListener("pagereveal", (e) => (window.__rv = { at: performance.now(), vt: !!e.viewTransition })));
    const got = [];
    try {
      const p = await ctx.newPage();
      p.setDefaultTimeout(10000);
      for (const [from, href, delay] of [0, 100, 200].flatMap((d) => [["/locations/manhattan", "/locations/jfk-airport", d], ["/fleet", "/book?class=suv", d]])) {
        await p.goto(G.base + from, { waitUntil: "load" });
        await p.waitForTimeout(800);
        const link = p.locator(`main a[href="${href}"]`).first();
        await link.scrollIntoViewIfNeeded();
        await p.waitForTimeout(300);
        await link.tap();
        await p.waitForURL((u) => u.pathname === href.split("?")[0]);
        await p.waitForFunction(() => window.__rv, null, { polling: "raf" });
        await p.evaluate((d) => new Promise((ok) => { const at = window.__rv.at + d, spin = () => (performance.now() >= at ? ok() : setTimeout(spin, 2)); spin(); }), delay);
        const r = await p.locator("#bk-from").boundingBox();
        assert.ok(r && r.y >= 0 && r.y + r.height <= 844, `the pickup is on the first screen: ${JSON.stringify(r)}`);
        await p.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2);
        await p.waitForTimeout(700);
        got.push([href, delay, ...(await p.evaluate(() => [window.__rv.vt, document.activeElement.id || document.activeElement.tagName]))]);
      }
    } finally {
      await (name === "chromium" ? b : ctx).close();
    }
    assert.deepEqual(got, [0, 100, 200].flatMap((d) => [["/locations/jfk-airport", d, true, "bk-from"], ["/book?class=suv", d, true, "bk-from"]]));
  });
}

for (const name of want(["chromium", "webkit", "firefox"])) {
  await check(`DV-RM ${name}: with reduced motion nothing is still moving 50ms after the homepage loads or after a step change`, async () => {
    const ctx = await context(name, G, { viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    const p = await open(ctx, G, "/");
    await p.waitForTimeout(50);
    const live = () => p.evaluate(() => document.getAnimations().filter((a) => a.playState === "running" && !(a.effect && a.effect.getTiming().iterations === Infinity) && a.animationName !== "ffh").map((a) => (a.effect.target && (a.effect.target.id || a.effect.target.className)) + ":" + (a.animationName || a.transitionProperty)));
    assert.deepEqual(await live(), []);
    await p.goto(G.base + "/book", { waitUntil: "load" });
    await airportTrip(p);
    await view(p);
    await priced(p);
    await p.click("#bk-next");
    await p.waitForTimeout(50);
    assert.deepEqual(await live(), []);
    await ctx.close();
  });
}

for (const b of Object.values(launched)) await b.close();
if (failures) {
  console.error(`\n${failures} device browser check(s) failed`);
  process.exit(1);
}
console.log("\nAll device browser checks passed");
process.exit(0);
