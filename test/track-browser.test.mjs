import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import assert from "node:assert/strict";
import { chromium, webkit, request } from "playwright";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
for (const k of ["BOOKING_REF_SECRET", "STRIPE_SECRET_KEY", "VERCEL_ENV", "NODE_ENV"]) delete process.env[k];
process.env.TRACK_DEV_KEY = "on";
const { TRACKING } = await import(pathToFileURL(join(ROOT, "api", "_copy.mjs")).href);
const { trackToken, TRACK_TOKEN } = await import(pathToFileURL(join(ROOT, "api", "_tracking.mjs")).href);
const ENV_KEYS = ["BOOK_MOCK", "PAYMENTS_ENABLED", "PAY_BLACKOUT_DATES", "STRIPE_SECRET_KEY", "VERCEL_ENV", "NODE_ENV", "GOOGLE_MOCK", "FLIGHT_MOCK", "MAP_MOCK", "DISCOUNT_CODES", "CODES_MOCK", "PRICES_LIVE", "SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY", "BOOKING_REF_SECRET"];
const nyDate = (days) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + days * 864e5));
const DATE = nyDate(4);
const ME = { name: "Ana Lopez", email: "ana.lopez@example.com", phone: "+1 212 555 0100" };
const TRIP = { trip_type: "one", from_text: "John F. Kennedy (JFK), Terminal 4", from_id: "jfk-t4", to_text: "350 5th Ave, New York, NY 10118", date: DATE, time: "12:40", passengers: "2" };
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const ENGINES = { chromium, webkit };
const RUN = process.env.ENGINE ? [process.env.ENGINE] : ["chromium", "webkit"];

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
  const child = spawn(process.execPath, [join(ROOT, "scripts", "serve.mjs"), String(port)], { cwd: ROOT, env: { ...clean, BOOK_MOCK: "true", PAYMENTS_ENABLED: "true", GOOGLE_MOCK: "true", ...env }, stdio: ["ignore", "pipe", "pipe"] });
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

let failures = 0;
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

const S = await serve({ TRACK_DEV_KEY: "on" });
process.on("exit", () => S.child.kill());
const browsers = {};
for (const name of RUN) browsers[name] = await ENGINES[name].launch();
const API = await request.newContext();

const OK = (data) => ({ status: 200, body: { kind: "ok", data } });
const ERR = (status, code) => ({ status, body: { kind: "error", code } });

async function open(engine, width, answers, { clock = false, delay = 0 } = {}) {
  const ctx = await browsers[engine].newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, reducedMotion: "reduce" });
  ctx.asks = [];
  ctx.outside = [];
  ctx.gtagAt = [];
  await ctx.route((url) => !url.href.startsWith(S.base), (route) => {
    ctx.outside.push(`${route.request().url()} ${route.request().postData() || ""}`);
    route.fulfill({ status: 204, body: "" });
  });
  await ctx.route("**/assets/gtag.js", async (route) => {
    const real = await route.fetch();
    route.fulfill({ response: real, body: `window.__gtagAt=location.href;\n${await real.text()}` });
  });
  await ctx.route("**/api/portal", async (route) => {
    const body = JSON.parse(route.request().postData() || "{}");
    ctx.asks.push({ body, at: Date.now() });
    if (delay) await new Promise((r) => setTimeout(r, delay));
    const next = typeof answers === "function" ? answers(body, ctx.asks.length) : answers.shift() || ERR(500, "database");
    route.fulfill({ status: next.status, contentType: "application/json", body: JSON.stringify(next.body) });
  });
  await ctx.addInitScript(() => {
    window.__cls = 0;
    try {
      new PerformanceObserver((list) => list.getEntries().forEach((e) => e.hadRecentInput || (window.__cls += e.value))).observe({ type: "layout-shift", buffered: true });
    } catch {}
  });
  const page = await ctx.newPage();
  if (clock) await page.clock.install();
  page.setDefaultTimeout(10000);
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  return page;
}

let seq = 0;
async function paid() {
  const res = await API.post(`${S.base}/api/book`, { form: { ...TRIP, action: "", class: "suv", rider: "me", ...ME, reach: "phone", tip: "0", nonce: `nonce-track-browser-${String(++seq).padStart(6, "0")}` }, headers: { accept: "text/html", origin: S.base }, maxRedirects: 0 });
  assert.equal(res.status(), 303);
  const sid = new URL(res.headers().location, S.base).searchParams.get("session_id");
  assert.match(sid, /^cs_mock_[1-9]\d{7}$/);
  const ref = sid.slice(8);
  return { sid, ref, token: trackToken(ref, sid) };
}
const block = (page) => page.evaluate(() => {
  const g = (i) => document.getElementById(i);
  return { shown: !g("cf-track").hidden && g("cf-track").getClientRects().length > 0 && getComputedStyle(g("cf-track")).visibility === "visible", heading: g("cf-track-h").hidden ? "" : g("cf-track-h").textContent, text: g("cf-track-t").textContent, button: g("cf-track-b").hidden ? "" : g("cf-track-b").textContent, status: g("cf-track-s").textContent };
});
const seen = (page) => page.waitForFunction(() => { const s = document.getElementById("cf-track"); return !s.hidden && getComputedStyle(s).visibility === "visible"; });
const press = async (page) => {
  await page.focus("#cf-track-b");
  await page.keyboard.press("Enter");
};
const focus = (page) => page.evaluate(() => document.activeElement.id);
const order = (page) => page.evaluate(() => {
  const seen = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility === "visible";
  const all = ["cf-h", "cf-track-t", "cf-track-b", "cf-help", "cf-home"].map((i) => document.getElementById(i)).filter(seen);
  const top = [...all].sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map((e) => e.id);
  const tabs = [...document.querySelectorAll("#cf a[href], #cf button")].filter(seen).map((e) => e.id || e.closest("[id]").id);
  return [top, tabs];
});
async function paused(page) {
  await page.waitForFunction(() => document.getElementById("cf").classList.contains("is-paid"));
  for (let i = 0; i < 50 && !page.context().asks.length; i++) await page.waitForTimeout(100);
  await page.waitForTimeout(300);
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 50);
}
async function after(page, gap) {
  const n = page.context().asks.length;
  await page.clock.runFor(gap - 1000);
  await page.waitForTimeout(250);
  assert.equal(page.context().asks.length, n, `no read before ${gap} ms`);
  await page.clock.runFor(2000);
  for (let i = 0; i < 20 && page.context().asks.length === n; i++) await page.waitForTimeout(50);
  await page.waitForTimeout(250);
  assert.equal(page.context().asks.length, n + 1, `a read at ${gap} ms`);
}

for (const engine of RUN) for (const width of [390, 1440]) {
  const tag = `${engine} ${width}`;

  await check(`${tag}: once paid, the page reads the state with the session's token and shows Car location with the on line and Turn off tracking, a press turns it off and redraws with Turn on tracking while the status line says so and focus stays on the button, a second press turns it on, no request takes the token to another origin, and nothing shifts`, async () => {
    const trip = await paid();
    const page = await open(engine, width, (body) => OK({ ref: trip.ref, on: body.on ?? true, open: true }), { delay: 700 });
    const [answer] = await Promise.all([page.waitForResponse((r) => r.url().includes("/api/book?session_id=")).then((r) => r.json()), page.goto(`${S.base}/booking-confirmed?session_id=${trip.sid}`, { waitUntil: "load" })]);
    assert.match(answer.tracking, TRACK_TOKEN);
    assert.equal(answer.tracking, trip.token);
    await page.waitForFunction(() => document.getElementById("cf").classList.contains("is-paid"));
    await page.waitForTimeout(250);
    assert.deepEqual(await page.evaluate(() => [document.getElementById("cf-track").classList.contains("is-wait"), (window.__cls = 0)]), [true, 0], "the block keeps its place while the state loads");
    await seen(page);
    assert.deepEqual(await block(page), { shown: true, heading: TRACKING.title, text: TRACKING.on, button: TRACKING.turnOff, status: "" });
    assert.deepEqual(page.context().asks.map((a) => a.body), [{ op: "rider-tracking", token: trip.token }], "one read, with no on");
    assert.deepEqual((await order(page))[0], ["cf-h", "cf-help", "cf-home", "cf-track-t", "cf-track-b"], "after a payment Car location comes last, as before");
    await press(page);
    await page.waitForFunction((t) => document.getElementById("cf-track-b").textContent === t, TRACKING.turnOn);
    assert.deepEqual(await block(page), { shown: true, heading: TRACKING.title, text: TRACKING.off, button: TRACKING.turnOn, status: TRACKING.off });
    assert.equal(await focus(page), "cf-track-b");
    await press(page);
    await page.waitForFunction((t) => document.getElementById("cf-track-b").textContent === t, TRACKING.turnOff);
    assert.deepEqual(await block(page), { shown: true, heading: TRACKING.title, text: TRACKING.on, button: TRACKING.turnOff, status: TRACKING.on });
    assert.deepEqual(page.context().asks.map((a) => a.body), [{ op: "rider-tracking", token: trip.token }, { op: "rider-tracking", token: trip.token, on: false }, { op: "rider-tracking", token: trip.token, on: true }]);
    assert.deepEqual(page.context().outside.filter((x) => x.includes(trip.token.split(".")[2])), []);
    assert.equal(await page.evaluate(() => window.__cls), 0);
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });

  await check(`${tag}: a 404 right after payment reads again at 5, 15 and 30 seconds and shows nothing until it finds the booking, and after four 404s it stops with nothing shown`, async () => {
    const trip = await paid();
    const late = await open(engine, width, (body, n) => (n < 4 ? ERR(404, "unknown") : OK({ ref: trip.ref, on: true, open: true })), { clock: true });
    await late.goto(`${S.base}/booking-confirmed?session_id=${trip.sid}`, { waitUntil: "load" });
    await paused(late);
    assert.equal(late.context().asks.length, 1);
    for (const gap of [5000, 10000]) {
      await after(late, gap);
      assert.equal((await block(late)).shown, false);
    }
    await after(late, 15000);
    await seen(late);
    assert.deepEqual(await block(late), { shown: true, heading: TRACKING.title, text: TRACKING.on, button: TRACKING.turnOff, status: "" });
    await late.context().close();
    const never = await open(engine, width, () => ERR(404, "unknown"), { clock: true });
    await never.goto(`${S.base}/booking-confirmed?session_id=${trip.sid}`, { waitUntil: "load" });
    await paused(never);
    for (const gap of [5000, 10000, 15000]) await after(never, gap);
    await never.clock.runFor(120000);
    await never.waitForTimeout(300);
    assert.equal(never.context().asks.length, 4);
    assert.equal((await block(never)).shown, false);
    assert.deepEqual([...late.errors, ...never.errors], []);
    await never.context().close();
  });

  await check(`${tag}: a closed booking shows the closed line with no button, a limit answer to a press shows the limit line with focus on it, a failed press shows the failed line and keeps the button, a closed answer to a press closes it, and a 503 hides the block`, async () => {
    const trip = await paid();
    const shut = await open(engine, width, [OK({ ref: trip.ref, on: true, open: false })]);
    await shut.goto(`${S.base}/booking-confirmed?session_id=${trip.sid}`, { waitUntil: "load" });
    await seen(shut);
    assert.deepEqual(await block(shut), { shown: true, heading: TRACKING.title, text: `${TRACKING.on} ${TRACKING.closed}`, button: "", status: "" });
    await shut.context().close();
    const page = await open(engine, width, [OK({ ref: trip.ref, on: true, open: true }), ERR(500, "database"), ERR(409, "tracking-limit")]);
    await page.goto(`${S.base}/booking-confirmed?session_id=${trip.sid}`, { waitUntil: "load" });
    await seen(page);
    await page.click("#cf-track-b");
    await page.waitForFunction((t) => document.getElementById("cf-track-t").textContent === t, TRACKING.failed);
    assert.deepEqual(await block(page), { shown: true, heading: TRACKING.title, text: TRACKING.failed, button: TRACKING.turnOff, status: TRACKING.failed });
    await page.click("#cf-track-b");
    await page.waitForFunction((t) => document.getElementById("cf-track-t").textContent === t, TRACKING.limit);
    assert.deepEqual(await block(page), { shown: true, heading: TRACKING.title, text: TRACKING.limit, button: "", status: TRACKING.limit });
    assert.equal(await focus(page), "cf-track-t");
    assert.deepEqual(page.context().asks.map((a) => a.body.on), [undefined, false, false]);
    await page.context().close();
    const late = await open(engine, width, [OK({ ref: trip.ref, on: false, open: true }), ERR(409, "tracking-closed")]);
    await late.goto(`${S.base}/booking-confirmed?session_id=${trip.sid}`, { waitUntil: "load" });
    await seen(late);
    assert.deepEqual(await block(late), { shown: true, heading: TRACKING.title, text: TRACKING.off, button: TRACKING.turnOn, status: "" });
    await late.click("#cf-track-b");
    await late.waitForFunction(() => document.getElementById("cf-track-b").hidden);
    assert.deepEqual(await block(late), { shown: true, heading: TRACKING.title, text: `${TRACKING.off} ${TRACKING.closed}`, button: "", status: TRACKING.off });
    assert.equal(await focus(late), "cf-track-t");
    await late.context().close();
    const off = await open(engine, width, [ERR(503, "tracking-off")]);
    await off.goto(`${S.base}/booking-confirmed?session_id=${trip.sid}`, { waitUntil: "load" });
    await off.waitForFunction(() => document.getElementById("cf").classList.contains("is-paid"));
    await off.waitForTimeout(400);
    assert.equal(off.context().asks.length, 1);
    assert.equal((await block(off)).shown, false);
    assert.deepEqual([...shut.errors, ...page.errors, ...late.errors, ...off.errors], []);
    await off.context().close();
  });

  await check(`${tag}: the email link opens the block alone under "Car location for trip {ref}", keeps the token in session storage and out of the address before gtag.js runs, reads without changing anything, shows nothing from the earlier paid session, and a press still works`, async () => {
    const trip = await paid();
    const page = await open(engine, width, (body) => OK({ ref: trip.ref, on: body.on ?? true, open: true }), { delay: 700 });
    await page.goto(`${S.base}/booking-confirmed?session_id=${trip.sid}`, { waitUntil: "load" });
    await seen(page);
    page.context().asks.length = 0;
    await page.goto(`${S.base}/booking-confirmed?tracking=${trip.token}`, { waitUntil: "load" });
    await page.waitForTimeout(250);
    assert.deepEqual(await page.evaluate(() => [document.getElementById("cf-track").classList.contains("is-wait"), (window.__cls = 0)]), [true, 0], "the block keeps its place while the state loads");
    await seen(page);
    assert.deepEqual(await block(page), { shown: true, heading: "", text: TRACKING.on, button: TRACKING.turnOff, status: "" });
    assert.deepEqual(await order(page), [["cf-h", "cf-track-t", "cf-track-b", "cf-help", "cf-home"], ["cf-track-b", "cf-help", "cf-help", "cf-home"]], "the state and its button come right under the heading, on the screen and for the Tab key");
    assert.deepEqual(await page.evaluate(() => [document.getElementById("cf-track-b").getBoundingClientRect().bottom <= innerHeight, document.documentElement.scrollWidth <= innerWidth]), [true, true]);
    assert.deepEqual(await page.evaluate(() => [document.querySelector("h1").textContent, location.search, window.__gtagAt.includes("tracking"), sessionStorage.getItem("nlr-track")]), [TRACKING.page.replace("{ref}", trip.ref), "", false, trip.token]);
    assert.deepEqual(await page.evaluate(() => ["cf-receipt", "cf-trip", "cf-next", "cf-policy", "cf-noref", "cf-none", "cf-missing"].filter((i) => document.getElementById(i).getClientRects().length > 0)), []);
    assert.equal(await page.evaluate(() => document.querySelector(".bk-seal").hidden), true);
    assert.deepEqual(page.context().asks.map((a) => a.body), [{ op: "rider-tracking", token: trip.token }], "a read with no on, so the page never changes the state on load");
    await page.click("#cf-track-b");
    await page.waitForFunction((t) => document.getElementById("cf-track-b").textContent === t, TRACKING.turnOn);
    assert.deepEqual(await block(page), { shown: true, heading: "", text: TRACKING.off, button: TRACKING.turnOn, status: TRACKING.off });
    assert.deepEqual(page.context().outside.filter((x) => x.includes(trip.token.split(".")[2])), []);
    assert.equal(await page.evaluate(() => window.__cls), 0);
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });

  await check(`${tag}: on the email link a 404 shows the unknown line with no button, a failed read shows the failed line with no button, and a broken token shows the unknown line under Car location and sends nothing`, async () => {
    const trip = await paid();
    for (const [answer, line] of [[ERR(404, "unknown"), TRACKING.unknown], [ERR(500, "database"), TRACKING.failed]]) {
      const page = await open(engine, width, [answer]);
      await page.goto(`${S.base}/booking-confirmed?tracking=${trip.token}`, { waitUntil: "load" });
      await seen(page);
      assert.deepEqual(await block(page), { shown: true, heading: "", text: line, button: "", status: "" });
      assert.deepEqual((await order(page))[0], ["cf-h", "cf-track-t", "cf-help", "cf-home"], line);
      assert.equal(page.context().asks.length, 1);
      assert.deepEqual(page.errors, []);
      await page.context().close();
    }
    const page = await open(engine, width, []);
    await page.goto(`${S.base}/booking-confirmed?tracking=t1.${trip.ref}.short`, { waitUntil: "load" });
    await seen(page);
    assert.deepEqual(await block(page), { shown: true, heading: "", text: TRACKING.unknown, button: "", status: "" });
    assert.deepEqual(await page.evaluate(() => [document.querySelector("h1").textContent, location.search, sessionStorage.getItem("nlr-track")]), [TRACKING.title, "", null]);
    assert.deepEqual((await order(page))[0], ["cf-h", "cf-track-t", "cf-help", "cf-home"]);
    const gap = await page.evaluate(() => {
      const text = document.createRange();
      text.selectNodeContents(document.getElementById("cf-track-t"));
      return [Math.round(document.getElementById("cf-help").getBoundingClientRect().top - text.getBoundingClientRect().bottom), window.__cls];
    });
    assert.ok(gap[0] >= 16 && gap[0] <= 48, `${gap[0]} px between the line and the phone line`);
    assert.equal(gap[1], 0);
    assert.equal(page.context().asks.length, 0);
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });
}

for (const b of Object.values(browsers)) await b.close();
await API.dispose();
if (failures) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log("\nAll tracking browser checks passed");
process.exit(0);
