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
const { trackToken, carToken = () => "", CAR_TOKEN } = await import(pathToFileURL(join(ROOT, "api", "_tracking.mjs")).href);
const ENV_KEYS = ["BOOK_MOCK", "PAYMENTS_ENABLED", "PAY_BLACKOUT_DATES", "STRIPE_SECRET_KEY", "VERCEL_ENV", "NODE_ENV", "GOOGLE_MOCK", "FLIGHT_MOCK", "MAP_MOCK", "DISCOUNT_CODES", "CODES_MOCK", "PRICES_LIVE", "SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY", "BOOKING_REF_SECRET"];
const WWW = "https://www.nycluxride.com";
const MAPS = "https://maps.googleapis.com/maps/api/staticmap?size=640x360&scale=2&format=png";
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const REF = "34306185";
const MAC = "aB3dE5fG7hJ9kL1mN3pQ5rS7tU9vW1xY3zA5bC7dE9f";
const TOKEN = `c1.${REF}.${MAC}`;
const AT = "2026-12-23T20:12:00.000Z";
const NOW = new Date("2026-12-23T20:12:40.000Z");
const NONE = "The car's location isn't available right now.";
const nyDate = (days) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + days * 864e5));
const TRIP = { trip_type: "one", from_text: "John F. Kennedy (JFK), Terminal 4", from_id: "jfk-t4", to_text: "350 5th Ave, New York, NY 10118", date: nyDate(4), time: "12:40", passengers: "2" };
const ME = { name: "Ana Lopez", email: "ana.lopez@example.com", phone: "+1 212 555 0100" };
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
    console.error(`  FAIL ${name}\n       ${String(err.message).split("\n").slice(0, 14).join("\n       ")}`);
  } finally {
    for (const browser of Object.values(browsers)) for (const ctx of browser.contexts()) await ctx.close();
  }
}

const browsers = {};
const S = await serve({ TRACK_DEV_KEY: "on" });
process.on("exit", () => S.child.kill());
for (const name of RUN) browsers[name] = await ENGINES[name].launch();
const API = await request.newContext();

const OK = (data) => ({ status: 200, body: { kind: "ok", data: { ref: REF, ...data } } });
const ERR = (status, code) => ({ status, body: { kind: "error", code } });
const mapOf = (n) => ({ src: `${MAPS}&center=40.7592,-73.98${n}&zoom=15&signature=sig${n}=`, width: 640, height: 360 });
const live = (extra = {}) => OK({ state: "live", status: "on_the_way", driver: "Omar", at: AT, old: false, map: mapOf(57), ...extra });
const without = (answer, ...keys) => ({ ...answer, body: { ...answer.body, data: Object.fromEntries(Object.entries(answer.body.data).filter(([key]) => !keys.includes(key))) } });

async function open(engine, width, first, { clock = true, base = S.base } = {}) {
  const ctx = await browsers[engine].newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, reducedMotion: "reduce", timezoneId: "America/New_York", locale: "en-US" });
  Object.assign(ctx, { answer: first, asks: [], images: [], outside: [], mapDown: false, hold: null, still: null });
  await ctx.route((url) => !url.href.startsWith(S.base), async (route) => {
    const req = route.request();
    if (base === WWW && req.url().startsWith(`${WWW}/`)) {
      const real = await API.fetch(req.url().replace(WWW, S.base), { method: req.method(), maxRedirects: 0 });
      return route.fulfill({ response: real });
    }
    ctx.outside.push(`${req.url()} ${req.postData() || ""} ${JSON.stringify(req.headers())}`);
    if (!req.url().startsWith("https://maps.googleapis.com/")) return route.fulfill({ status: 204, body: "" });
    ctx.images.push(req.url());
    if (ctx.still) await ctx.still;
    return ctx.mapDown ? route.fulfill({ status: 403, body: "" }) : route.fulfill({ status: 200, contentType: "image/png", body: PIXEL });
  });
  await ctx.route("**/assets/gtag.js", async (route) => {
    const real = await API.fetch(`${S.base}/assets/gtag.js`);
    route.fulfill({ response: real, body: `window.__gtagAt=location.href;\n${await real.text()}` });
  });
  await ctx.route("**/api/portal", async (route) => {
    const body = JSON.parse(route.request().postData() || "{}");
    ctx.asks.push(body);
    if (ctx.hold) await ctx.hold;
    const next = typeof ctx.answer === "function" ? ctx.answer(body) : ctx.answer;
    if (next === "drop") return route.abort();
    return route.fulfill({ status: next.status, contentType: "application/json", body: JSON.stringify(next.body) });
  });
  await ctx.addInitScript(() => {
    window.__cls = 0;
    window.__lines = 0;
    const still = (node) => [...document.querySelectorAll("#cf-h, #cf-car, footer")].some((e) => e.contains(node));
    try {
      new PerformanceObserver((list) => list.getEntries().forEach((e) => e.hadRecentInput || ((window.__cls += e.value), (window.__lines += e.sources.filter((s) => still(s.node)).length)))).observe({ type: "layout-shift", buffered: true });
    } catch {}
  });
  const page = await ctx.newPage();
  if (clock) {
    await page.clock.install({ time: NOW });
    await page.clock.pauseAt(new Date(NOW.getTime() + 1000));
  }
  page.setDefaultTimeout(10000);
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  return page;
}

const asks = (page) => page.context().asks.length;
async function until(what, ok, ms = 4000) {
  const end = Date.now() + ms;
  while (!(await ok())) {
    if (Date.now() > end) throw new Error(`no ${what}`);
    await new Promise((r) => setTimeout(r, 25));
  }
}
const settle = (page, ms = 250) => new Promise((r) => setTimeout(r, ms));
async function answered(page, n) {
  await until(`call ${n}`, () => asks(page) >= n);
  await settle(page);
  assert.equal(asks(page), n, `${n} calls`);
}
async function visit(page, token = TOKEN, base = S.base) {
  await page.goto(`${base}/booking-confirmed?car=${token}`, { waitUntil: "load" });
}
async function first(page, token) {
  await visit(page, token);
  await answered(page, 1);
}
async function after(page, ms) {
  const n = asks(page);
  await page.clock.runFor(ms - 3000);
  await settle(page);
  assert.equal(asks(page), n, `no call 3 seconds before ${ms} ms`);
  await page.clock.runFor(3000);
  await answered(page, n + 1);
}
async function quiet(page, ms) {
  const n = asks(page);
  await page.clock.runFor(ms);
  await settle(page);
  assert.equal(asks(page), n, `no call in ${ms} ms`);
}
const view = (page) => page.evaluate(() => {
  const g = (i) => document.getElementById(i);
  const img = g("cf-car-i");
  const drawn = [...g("cf-car").querySelectorAll("*")].filter((e) => {
    const s = getComputedStyle(e);
    return e.getClientRects().length > 0 && (parseFloat(s.borderTopWidth) > 0 || s.backgroundColor !== "rgba(0, 0, 0, 0)");
  });
  return {
    shown: !g("cf-car").hidden && getComputedStyle(g("cf-car")).visibility === "visible",
    h1: document.querySelector("h1").textContent,
    title: document.title,
    line: g("cf-car-t").textContent,
    when: g("cf-car-w").textContent,
    status: g("cf-car-s").textContent,
    map: img && !img.hidden && img.getClientRects().length > 0 ? img.getAttribute("src") : null,
    src: img ? img.getAttribute("src") : null,
    boxes: drawn.map((e) => {
      const r = e.getBoundingClientRect();
      return [e.id, Math.round((r.width / r.height) * 100) / 100, r.width > 250];
    }),
  };
});
const rest = (page) => page.evaluate(() => ["cf-receipt", "cf-trip", "cf-next", "cf-policy", "cf-noref", "cf-none", "cf-missing", "cf-refrow", "cf-paid", "cf-fail", "cf-track", "cf-acts", "cf-quiet"].filter((i) => document.getElementById(i).getClientRects().length > 0));
const hide = (page, hidden) => page.evaluate((h) => {
  for (const [name, value] of [["hidden", h], ["visibilityState", h ? "hidden" : "visible"]]) Object.defineProperty(document, name, { configurable: true, get: () => value });
  document.dispatchEvent(new Event("visibilitychange"));
}, hidden);
const fine = (page) => assert.deepEqual(page.errors, []);

let seq = 0;
async function paid() {
  const res = await API.post(`${S.base}/api/book`, { form: { ...TRIP, action: "", class: "suv", rider: "me", ...ME, reach: "phone", tip: "0", nonce: `nonce-car-browser-${String(++seq).padStart(6, "0")}` }, headers: { accept: "text/html", origin: S.base }, maxRedirects: 0 });
  assert.equal(res.status(), 303);
  const sid = new URL(res.headers().location, S.base).searchParams.get("session_id");
  const ref = sid.slice(8);
  return { sid, ref, tracking: trackToken(ref, sid), car: carToken(ref, sid) };
}

for (const engine of RUN) for (const width of [390, 1440]) {
  const tag = `${engine} ${width}`;

  await check(`${tag}: 1 each answer shows its two lines, its map and its status line under Track your driver for trip {ref}, alone on the page, an answer with no map shows no box at all, and a broken token sends nothing`, async () => {
    const rows = [
      [OK({ state: "wait" }), "Your car shows here when your driver is on the way.", "", null],
      [live(), "Omar is on the way to the pickup.", "Updated 3:12 PM.", mapOf(57).src],
      [live({ status: "arrived" }), "Omar is at the pickup.", "Updated 3:12 PM.", mapOf(57).src],
      [live({ status: "onboard" }), "Ride in progress with Omar.", "Updated 3:12 PM.", mapOf(57).src],
      [live({ old: true }), "Omar is on the way to the pickup.", "Updated 3:12 PM. The car may have moved since.", mapOf(57).src],
      [without(live(), "map"), "Omar is on the way to the pickup.", "Updated 3:12 PM.", null],
      [without(live(), "at", "old", "map"), "Omar is on the way to the pickup.", NONE, null],
      [without(live(), "at", "old", "map", "driver"), "Your driver is on the way to the pickup.", NONE, null],
      [without(live({ status: "arrived" }), "at", "old", "map", "driver"), "Your driver is at the pickup.", NONE, null],
      [without(live({ status: "onboard" }), "at", "old", "map", "driver"), "Ride in progress with your driver.", NONE, null],
      [OK({ state: "none" }), NONE, "", null],
      [OK({ state: "off" }), "Tracking is off for this booking.", "", null],
      [OK({ state: "closed" }), "This booking is closed.", "", null],
      [OK({ state: "over" }), "This trip is over.", "", null],
      [ERR(404, "unknown"), "We can't find this booking. Call or WhatsApp us.", "", null],
      [ERR(503, "tracking-off"), "That didn't work. Try again.", "", null],
      [ERR(429, "slow-down"), "That didn't work. Try again.", "", null],
      ["drop", "That didn't work. Try again.", "", null],
    ];
    const page = await open(engine, width, rows[0][0]);
    for (const [answer, line, when, map] of rows) {
      Object.assign(page.context(), { answer, asks: [] });
      await first(page);
      if (map) await page.waitForFunction(() => !document.getElementById("cf-car-i").hidden);
      const label = JSON.stringify(answer).slice(0, 120);
      assert.deepEqual(await view(page), { shown: true, h1: `Track your driver for trip ${REF}`, title: `Track your driver for trip ${REF} | NYC LUX RIDE`, line, when, status: line, map, src: map, boxes: map ? [["cf-car-i", 1.78, true]] : [] }, label);
      assert.deepEqual(page.context().asks, [{ op: "rider-car", token: TOKEN }], label);
      assert.deepEqual(await rest(page), [], label);
    }
    assert.equal(await page.evaluate(() => document.querySelector(".bk-seal").getClientRects().length), 0);
    assert.ok(await page.evaluate(() => document.getElementById("cf-help").getClientRects().length > 0), "the helpline stays");
    page.context().asks = [];
    const fresh = await page.context().newPage();
    for (const token of [`c1.${REF}.short`, `t1.${REF}.${MAC}`, ""]) {
      await visit(fresh, token);
      await settle(fresh);
      const { line, when, h1, title, src, boxes } = await view(fresh);
      assert.deepEqual([line, when, h1, title, src, boxes], ["We can't find this booking. Call or WhatsApp us.", "", "Track your driver", "Track your driver | NYC LUX RIDE", null, []], token);
      assert.deepEqual(await fresh.evaluate(() => [location.search, sessionStorage.getItem("nlr-car")]), ["", null], token);
    }
    assert.deepEqual(page.context().asks, []);
    fine(page);
  });

  await check(`${tag}: 2 the map image has the answer's address, its words and its size, loads again only when the address changes, leaves with the live state, and one still loading or failed shows no box while the lines stay`, async () => {
    const page = await open(engine, width, live());
    const { images } = page.context();
    let load;
    page.context().still = new Promise((resolve) => (load = resolve));
    await first(page);
    await until("image", () => images.length === 1);
    let now = await view(page);
    assert.deepEqual([now.line, now.when, now.map, now.boxes], ["Omar is on the way to the pickup.", "Updated 3:12 PM.", null, []], "the image is still loading");
    load();
    page.context().still = null;
    await page.waitForFunction(() => !document.getElementById("cf-car-i").hidden);
    assert.deepEqual((await view(page)).boxes, [["cf-car-i", 1.78, true]]);
    assert.deepEqual(await page.evaluate(() => {
      const i = document.getElementById("cf-car-i");
      return [i.getAttribute("src"), i.alt, i.getAttribute("width"), i.getAttribute("height"), i.decoding, i.parentNode.id];
    }), [mapOf(57).src, "Map with your car's last location", "640", "360", "async", "cf-car-m"]);
    page.context().answer = live({ at: "2026-12-23T20:13:10.000Z" });
    await after(page, 60000);
    assert.deepEqual([images.length, (await view(page)).when], [1, "Updated 3:13 PM."]);
    page.context().answer = live({ at: "2026-12-23T20:14:10.000Z", map: mapOf(61) });
    await after(page, 60000);
    await until("second image", () => images.length === 2);
    assert.deepEqual(images, [mapOf(57).src, mapOf(61).src]);
    page.context().mapDown = true;
    page.context().answer = live({ at: "2026-12-23T20:15:10.000Z", map: mapOf(66) });
    await after(page, 60000);
    await page.waitForFunction(() => document.getElementById("cf-car-i").hidden);
    now = await view(page);
    assert.deepEqual([now.line, now.when, now.map, now.boxes], ["Omar is on the way to the pickup.", "Updated 3:15 PM.", null, []]);
    page.context().mapDown = false;
    await after(page, 60000);
    await page.waitForFunction(() => !document.getElementById("cf-car-i").hidden);
    page.context().answer = without(live(), "at", "old", "map", "driver");
    await after(page, 60000);
    now = await view(page);
    assert.deepEqual([now.map, now.src, now.when, now.boxes], [null, null, NONE, []], "Stop sharing takes the place away");
    page.context().answer = live();
    await after(page, 60000);
    await page.waitForFunction(() => !document.getElementById("cf-car-i").hidden);
    page.context().answer = OK({ state: "over" });
    await after(page, 60000);
    now = await view(page);
    assert.deepEqual([now.map, now.src, now.when, now.line, now.boxes], [null, null, "", "This trip is over.", []]);
    fine(page);
  });

  await check(`${tag}: 3 one call at load, then every 60 seconds in live and every 5 minutes in wait, none and off, none while hidden, also when an answer lands then, and one at once when back after 30 seconds or more, none after over, closed or a 404, a failed call keeps the last state and its pace, and the status line speaks only when the state or the step changes`, async () => {
    for (const state of ["wait", "none", "off"]) {
      const page = await open(engine, width, OK({ state }));
      await first(page);
      await after(page, 300000);
      await after(page, 300000);
      fine(page);
      await page.context().close();
    }
    for (const answer of [OK({ state: "over" }), OK({ state: "closed" }), ERR(404, "unknown")]) {
      const page = await open(engine, width, answer);
      await first(page);
      await quiet(page, 700000);
      await hide(page, true);
      await hide(page, false);
      await quiet(page, 1000);
      await page.context().close();
    }
    const page = await open(engine, width, live());
    await first(page);
    await page.evaluate(() => {
      window.__said = [];
      new MutationObserver(() => window.__said.push(document.getElementById("cf-car-s").textContent)).observe(document.getElementById("cf-car-s"), { childList: true, characterData: true, subtree: true });
    });
    await after(page, 60000);
    page.context().answer = live({ at: "2026-12-23T20:14:00.000Z", old: true });
    await after(page, 60000);
    assert.deepEqual(await page.evaluate(() => window.__said), [], "a new time is silent");
    page.context().answer = live({ status: "arrived" });
    await after(page, 60000);
    assert.deepEqual(await page.evaluate(() => window.__said), ["Omar is at the pickup."]);
    for (const answer of [ERR(503, "tracking-off"), ERR(502, "database"), ERR(429, "slow-down"), "drop"]) {
      page.context().answer = answer;
      await after(page, 60000);
      const { line, when, map } = await view(page);
      assert.deepEqual([line, when, map], ["Omar is at the pickup.", "Updated 3:12 PM.", mapOf(57).src], JSON.stringify(answer));
    }
    assert.deepEqual(await page.evaluate(() => window.__said), ["Omar is at the pickup."]);
    page.context().answer = live({ status: "arrived" });
    await hide(page, true);
    await quiet(page, 600000);
    const n = asks(page);
    await hide(page, false);
    await page.clock.runFor(900);
    await answered(page, n + 1);
    await hide(page, true);
    await page.clock.runFor(20000);
    await hide(page, false);
    await quiet(page, 1000);
    await after(page, 39000);
    const flying = asks(page);
    let land;
    page.context().hold = new Promise((resolve) => (land = resolve));
    await page.clock.runFor(60000);
    await until("a call in flight", () => asks(page) === flying + 1);
    await hide(page, true);
    land();
    page.context().hold = null;
    await settle(page);
    await quiet(page, 600000);
    await hide(page, false);
    await page.clock.runFor(900);
    await answered(page, flying + 2);
    fine(page);
    await page.context().close();
    const failing = await open(engine, width, ERR(503, "tracking-off"));
    await first(failing);
    failing.context().answer = live();
    await after(failing, 300000);
    assert.equal((await view(failing)).line, "Omar is on the way to the pickup.");
    fine(failing);
  });

  await check(`${tag}: 4 off, then live on the next call, shows the car again with no reload`, async () => {
    const page = await open(engine, width, OK({ state: "off" }));
    await first(page);
    await page.evaluate(() => (window.__same = 1));
    page.context().answer = live();
    await after(page, 300000);
    await page.waitForFunction(() => !document.getElementById("cf-car-i").hidden);
    const { line, map } = await view(page);
    assert.deepEqual([line, map, await page.evaluate(() => window.__same)], ["Omar is on the way to the pickup.", mapOf(57).src, 1]);
    await after(page, 60000);
    fine(page);
  });

  await check(`${tag}: 5 a reload, and back and forward from another page, keep the car view with no token in the address, a reload of the tracking view keeps Car location, a tab with no state still says it can't show a booking, and back to the paying tab shows its receipt`, async () => {
    const trip = await paid();
    const page = await open(engine, width, (body) => (body.op === "rider-car" ? live() : { status: 200, body: { kind: "ok", data: { ref: trip.ref, on: true, open: true } } }), { clock: false });
    const inCar = async (label) => {
      await page.waitForFunction(() => document.getElementById("cf-car-t")?.textContent);
      const { h1, line } = await view(page);
      assert.deepEqual([h1, line, await page.evaluate(() => location.search)], [`Track your driver for trip ${REF}`, "Omar is on the way to the pickup.", ""], label);
      assert.deepEqual(await rest(page), [], label);
    };
    await page.goto(`${S.base}/privacy-policy`, { waitUntil: "load" });
    await visit(page);
    await inCar("the link");
    await page.reload({ waitUntil: "load" });
    await inCar("a reload");
    await page.goBack({ waitUntil: "load" });
    await page.goForward({ waitUntil: "load" });
    await inCar("forward");
    await page.goto(`${S.base}/privacy-policy`, { waitUntil: "load" });
    await page.goBack({ waitUntil: "load" });
    await inCar("back");
    await page.goto(`${S.base}/privacy-policy`, { waitUntil: "load" });
    await page.goto(`${S.base}/booking-confirmed`, { waitUntil: "load" });
    assert.equal(await page.evaluate(() => document.querySelector("h1").textContent), "We can't show a booking in this tab");
    const other = await page.context().newPage();
    await other.goto(`${S.base}/booking-confirmed`, { waitUntil: "load" });
    assert.equal(await other.evaluate(() => document.querySelector("h1").textContent), "We can't show a booking in this tab");
    await other.goto(`${S.base}/booking-confirmed?tracking=${trip.tracking}`, { waitUntil: "load" });
    for (const label of ["the tracking link", "its reload"]) {
      await other.waitForFunction((t) => document.getElementById("cf-track-t").textContent === t, TRACKING.on);
      assert.deepEqual(await other.evaluate(() => [document.querySelector("h1").textContent, location.search, document.getElementById("cf-car").hidden, Boolean(document.getElementById("cf-track-a"))]), [`Car location for trip ${trip.ref}`, "", true, false], label);
      await other.reload({ waitUntil: "load" });
    }
    const pay = await page.context().newPage();
    await pay.goto(`${S.base}/booking-confirmed?session_id=${trip.sid}`, { waitUntil: "load" });
    await pay.waitForFunction(() => document.getElementById("cf").classList.contains("is-paid") && !document.getElementById("cf-track-a").hidden);
    await pay.click("#cf-track-a");
    await pay.waitForFunction(() => document.getElementById("cf-car-t")?.textContent);
    assert.deepEqual(await pay.evaluate(() => [document.querySelector("h1").textContent, location.search]), [`Track your driver for trip ${trip.ref}`, ""]);
    await pay.reload({ waitUntil: "load" });
    await pay.waitForFunction(() => document.getElementById("cf-car-t")?.textContent);
    assert.equal(await pay.evaluate(() => document.querySelector("h1").textContent), `Track your driver for trip ${trip.ref}`, "the paid session of the tab does not take the car view");
    await pay.goBack({ waitUntil: "load" });
    await pay.waitForFunction(() => document.getElementById("cf").classList.contains("is-paid"));
    assert.deepEqual(await pay.evaluate(() => [document.querySelector("h1").textContent, document.getElementById("cf-ref").textContent, document.getElementById("cf-car").hidden]), ["Your ride is booked", trip.ref, true]);
    for (const p of [page, other, pay]) assert.deepEqual(p.errors || [], []);
  });

  await check(`${tag}: 6 the token leaves the address before gtag.js runs, never reaches the Google tag, another origin or the map image, and the tab keeps only nlr-car`, async () => {
    const page = await open(engine, width, live({ driver: "Omar" }), { clock: false, base: WWW });
    await page.goto(`${WWW}/booking-confirmed?gclid=TESTGCLID&car=${TOKEN}`, { waitUntil: "load" });
    await page.waitForFunction(() => document.getElementById("cf-car-i") && !document.getElementById("cf-car-i").hidden);
    assert.deepEqual(await page.evaluate(() => [location.search, window.__gtagAt]), ["?gclid=TESTGCLID", `${WWW}/booking-confirmed?gclid=TESTGCLID`]);
    const layer = await page.evaluate(() => JSON.stringify([...window.nlrDataLayer].map((a) => [...a])));
    assert.ok(layer.includes(`"page_location":"${WWW}/booking-confirmed?gclid=TESTGCLID"`), layer);
    assert.ok(!layer.includes("c1."), layer);
    const { outside, images } = page.context();
    assert.ok(images.length === 1 && outside.length >= 2, JSON.stringify(outside).slice(0, 300));
    assert.deepEqual(outside.filter((x) => x.includes("c1.") || x.includes(MAC)), []);
    const kept = await page.evaluate(() => Object.fromEntries(Object.keys(sessionStorage).map((key) => [key, sessionStorage.getItem(key)])));
    assert.equal(kept["nlr-car"], TOKEN);
    assert.doesNotMatch(JSON.stringify(kept), /staticmap|Omar|40\.7/);
    assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).filter((key) => /car|track/.test(key))), []);
    fine(page);
  });

  await check(`${tag}: 7 a driver named with markup shows as that text and adds no element`, async () => {
    const name = "<img src=x onerror=alert(1)>";
    const page = await open(engine, width, live({ driver: name }));
    page.on("dialog", (d) => page.errors.push(d.message()));
    await first(page);
    const { line, status } = await view(page);
    assert.deepEqual([line, status], [`${name} is on the way to the pickup.`, `${name} is on the way to the pickup.`]);
    assert.equal(await page.evaluate(() => document.querySelectorAll("#cf-car-t *, #cf-car-s *, #cf-car-w *").length), 0);
    page.context().answer = live({ driver: "A$&$1" });
    await after(page, 60000);
    assert.equal((await view(page)).line, "A$&$1 is on the way to the pickup.");
    fine(page);
  });

  await check(`${tag}: 8 the heading and the first line never move from the empty page through wait, live, old, no place and over, Updated follows right under the first line, the map comes in 16 px under them, only the helpline and the link under it make room, the footer and the page length stay, and a long name keeps inside the page`, async () => {
    const page = await open(engine, width, OK({ state: "off" }));
    await first(page);
    const size = () => page.evaluate(() => Object.fromEntries(["#cf-h", "#cf-car-l", "#cf-car-i", "#cf-help", "#cf-home", "footer", "html"].map((i) => {
      const e = document.querySelector(i);
      const r = e.getBoundingClientRect();
      return [i, e.getClientRects().length > 0 ? [Math.round(r.top + scrollY), Math.round(r.height)] : null];
    })));
    const was = await size();
    assert.equal(was["#cf-car-i"], null);
    const tall = await page.evaluate(() => Math.round((document.getElementById("cf-car").getBoundingClientRect().width * 9) / 16));
    const under = was["#cf-car-l"][0] + was["#cf-car-l"][1] + 16;
    const words = () => page.evaluate(() => ["cf-car-t", "cf-car-w"].map((i) => {
      const r = document.createRange();
      r.selectNodeContents(document.getElementById(i));
      const l = [...r.getClientRects()];
      return l.length ? [Math.round(l[0].top + scrollY), Math.round(l.at(-1).bottom + scrollY)] : null;
    }));
    const [start] = await words();
    const lower = ([top, height]) => [top + tall + 16, height];
    let had = false;
    for (const [answer, gap] of [[OK({ state: "wait" }), 300000], [live(), 300000], [live({ old: true }), 60000], [live({ status: "onboard", map: mapOf(61) }), 60000], [without(live(), "at", "old", "map", "driver"), 60000], [live(), 60000], [OK({ state: "over" }), 60000]]) {
      const label = JSON.stringify(answer).slice(0, 100);
      const has = Boolean(answer.body.data.map);
      page.context().answer = answer;
      await after(page, gap);
      await page.waitForFunction((map) => document.getElementById("cf-car-i").hidden !== map, has);
      await page.waitForTimeout(150);
      assert.deepEqual(await size(), has ? { ...was, "#cf-car-i": [under, tall], "#cf-help": lower(was["#cf-help"]), "#cf-home": lower(was["#cf-home"]) } : was, label);
      const [line, when] = await words();
      assert.equal(line[0], start[0], `${label} the first line keeps its place`);
      if (when) assert.ok(when[0] - line[1] >= 8 && when[0] - line[1] <= 16 && when[1] <= was["#cf-car-l"][0] + was["#cf-car-l"][1], `${label} ${JSON.stringify([line, when])}`);
      const [shift, lines] = await page.evaluate(() => [window.__cls, window.__lines]);
      assert.equal(lines, 0, `${label} no shift takes the heading, a line or the footer`);
      if (has === had) assert.equal(shift, 0, `${label} nothing shifts while the map stays or stays away`);
      await page.evaluate(() => (window.__cls = 0));
      had = has;
    }
    fine(page);
    await page.context().close();
    const long = await open(engine, width, live({ driver: "Maximilianalexanderconstantinopolouswashington" }));
    await first(long);
    assert.equal(await long.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  });

  await check(`${tag}: 9 the paying tab's Car location block has Track your driver with the session's car link while tracking is on, hides it after Turn off tracking, shows it after Turn on tracking, and after a staff off says to call or WhatsApp us`, async () => {
    const trip = await paid();
    const page = await open(engine, width, (body) => ({ status: 200, body: { kind: "ok", data: { ref: trip.ref, on: body.on ?? true, open: true } } }), { clock: false });
    const [answer] = await Promise.all([page.waitForResponse((r) => r.url().includes("/api/book?session_id=")).then((r) => r.json()), page.goto(`${S.base}/booking-confirmed?session_id=${trip.sid}`, { waitUntil: "load" })]);
    assert.match(answer.car, CAR_TOKEN);
    assert.equal(answer.car, trip.car);
    await page.waitForFunction((t) => document.getElementById("cf-track-t").textContent === t, "During your ride, you and dispatch can see where your car is.");
    const link = () => page.evaluate(() => {
      const a = document.getElementById("cf-track-a");
      return [a.textContent, a.getAttribute("href"), a.hidden, getComputedStyle(a).visibility, document.getElementById("cf-track-b").textContent];
    });
    const href = `/booking-confirmed?car=${trip.car}`;
    assert.deepEqual(await link(), ["Track your driver", href, false, "visible", "Turn off tracking"]);
    const tall = await page.evaluate(() => document.getElementById("cf-track").getBoundingClientRect().height);
    await page.evaluate(() => (window.__cls = 0));
    for (const [text, state] of [["Turn on tracking", [true, "hidden"]], ["Turn off tracking", [false, "visible"]]]) {
      await page.focus("#cf-track-b");
      await page.keyboard.press("Enter");
      await page.waitForFunction((t) => document.getElementById("cf-track-b").textContent === t, text);
      assert.deepEqual(await link(), ["Track your driver", href, ...state, text]);
      assert.equal(await page.evaluate(() => document.getElementById("cf-track").getBoundingClientRect().height), tall);
    }
    assert.equal(await page.evaluate(() => window.__cls), 0);
    fine(page);
    await page.context().close();
    const held = await open(engine, width, (body) => (body.on ? ERR(409, "tracking-limit") : { status: 200, body: { kind: "ok", data: { ref: trip.ref, on: false, open: true } } }), { clock: false });
    await held.goto(`${S.base}/booking-confirmed?session_id=${trip.sid}`, { waitUntil: "load" });
    await held.waitForFunction((t) => document.getElementById("cf-track-b").textContent === t, "Turn on tracking");
    assert.equal(await held.evaluate(() => document.getElementById("cf-track-a").hidden), true);
    await held.click("#cf-track-b");
    await held.waitForFunction((t) => document.getElementById("cf-track-t").textContent === t, "To change tracking again, call or WhatsApp us.");
    assert.equal(await held.evaluate(() => document.getElementById("cf-track-a").hidden), true);
    const shut = await open(engine, width, { status: 200, body: { kind: "ok", data: { ref: trip.ref, on: true, open: false } } }, { clock: false });
    await shut.goto(`${S.base}/booking-confirmed?session_id=${trip.sid}`, { waitUntil: "load" });
    await shut.waitForFunction((t) => document.getElementById("cf-track-t").textContent.endsWith(t), TRACKING.closed);
    assert.equal(await shut.evaluate(() => document.getElementById("cf-track-a").hidden), true, "a closed booking has no car to follow");
    fine(held);
    fine(shut);
  });

  await check(`${tag}: 10 the driver's car and plate stand between the first line and Updated only while the answer has them, as plain text the status line does not repeat, an answer without them leaves no gap, a long one keeps inside the page, the heading and the first line never move, and what stands under them moves by the car's line alone`, async () => {
    const CAR = "Black 2026 Cadillac Escalade ESV, plate T123456C";
    const page = await open(engine, width, live());
    await first(page);
    const seen = () => page.evaluate(() => {
      const at = (e) => {
        const r = document.createRange();
        r.selectNodeContents(e);
        const l = [...r.getClientRects()];
        return l.length ? [Math.round(l[0].top + scrollY), Math.round(l.at(-1).bottom + scrollY)] : null;
      };
      const g = (i) => document.getElementById(i);
      return { car: g("cf-car-c").textContent, status: g("cf-car-s").textContent, kids: g("cf-car-c").children.length, lines: ["cf-car-t", "cf-car-c", "cf-car-w"].map((i) => at(g(i))), fixed: [at(document.querySelector("h1")), at(g("cf-car-t"))], under: ["cf-car-i", "cf-help"].map((i) => (g(i).getClientRects().length ? Math.round(g(i).getBoundingClientRect().top + scrollY) : 0)), foot: Math.round(document.querySelector("footer").getBoundingClientRect().top + scrollY), room: Math.round(g("cf-car-l").getBoundingClientRect().height), wide: document.documentElement.scrollWidth <= innerWidth };
    });
    const bare = await seen();
    assert.deepEqual([bare.car, bare.lines[1]], ["", null]);
    for (const [answer, car] of [[live({ car: CAR }), CAR], [live({ status: "arrived", car: "License plate T123456C" }), "License plate T123456C"], [without(live({ car: CAR }), "at", "old", "map"), CAR], [live({ car: "<b>Black</b> 2026 Volvo S90" }), "<b>Black</b> 2026 Volvo S90"], [live({ car: `Champagne Metallic 2026 ${"Mercedes-Benz".padEnd(30, "z")} ${"Longwheelbasemodel".padEnd(40, "z")}, plate T123456C` }), `Champagne Metallic 2026 ${"Mercedes-Benz".padEnd(30, "z")} ${"Longwheelbasemodel".padEnd(40, "z")}, plate T123456C`]]) {
      page.context().answer = answer;
      await after(page, 60000);
      const now = await seen();
      assert.deepEqual([now.car, now.kids, now.wide, now.fixed], [car, 0, true, bare.fixed], car);
      assert.ok(now.lines[1][0] >= now.lines[0][1] + 4 && now.lines[2][0] >= now.lines[1][1] - 2, `${car} ${JSON.stringify(now.lines)}`);
      assert.doesNotMatch(now.status, /2026|plate/);
      const more = now.room - bare.room;
      assert.ok(more >= 0 && more <= now.lines[1][1] - now.lines[1][0] + 8, `${car} takes ${more} px`);
      assert.equal(now.foot, bare.foot + more, car);
      if (now.under[0]) assert.deepEqual(now.under, bare.under.map((top) => top + more), car);
    }
    for (const answer of [live(), OK({ state: "over" })]) {
      page.context().answer = live({ car: CAR });
      await after(page, 60000);
      page.context().answer = answer;
      await after(page, 60000);
      const now = await seen();
      assert.deepEqual([now.car, now.lines[1], now.fixed[0], now.fixed[1][0], now.foot], ["", null, bare.fixed[0], bare.fixed[1][0], bare.foot]);
      if (answer.body.data.state === "live") assert.deepEqual(now.lines, bare.lines, "no gap stays behind");
    }
    fine(page);
  });
}

for (const b of Object.values(browsers)) await b.close();
await API.dispose();
if (failures) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log("\nAll car browser checks passed");
process.exit(0);
