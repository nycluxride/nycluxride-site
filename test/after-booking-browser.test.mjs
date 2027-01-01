import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
for (const k of ["BOOKING_REF_SECRET", "STRIPE_SECRET_KEY", "VERCEL_ENV", "NODE_ENV"]) delete process.env[k];
const { payLetter } = await import(pathToFileURL(join(ROOT, "api", "_price-steps.mjs")).href);
const ENV_KEYS = ["BOOK_MOCK", "PAYMENTS_ENABLED", "PAY_BLACKOUT_DATES", "STRIPE_SECRET_KEY", "VERCEL_ENV", "NODE_ENV", "GOOGLE_MOCK", "FLIGHT_MOCK", "MAP_MOCK", "DISCOUNT_CODES", "CODES_MOCK", "PRICES_LIVE", "SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY", "BOOKING_REF_SECRET"];
const nyDate = (days) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + days * 864e5));
const TRIP = { trip_type: "one", from_text: "John F. Kennedy (JFK), Terminal 4", from_id: "jfk-t4", to_text: "350 5th Ave, New York, NY 10118", date: nyDate(4), time: "12:40", passengers: "2", action: "", class: "suv", rider: "me", name: "Ana Lopez", email: "ana.lopez@example.com", phone: "+1 212 555 0100", reach: "phone", tip: "20" };
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const ENGINES = { chromium, webkit };
const RUN = process.env.ENGINE ? [process.env.ENGINE] : ["chromium", "webkit"];
const LINKS = ["cf-gcal", "cf-share", "cf-wa", "cf-print"];
const TEB = "Teterboro (TEB)";
const TOWER = "67 Tower Road, West Harrison, NY 10604";
const TOWER_NAMED = "67 Tower Road, Westchester County Airport, West Harrison, NY 10604";
const PHILLY = "1500 Market St, Philadelphia, PA 19102";
const LGA_B = "LaGuardia (LGA), Terminal B";
const LOBBY = "Your driver meets you in the lobby or at the aircraft, subject to airport access and rules.";
const LOBBY_SIGN = "Your driver meets you in the lobby or at the aircraft with a name sign, subject to airport access and rules.";
const BACK_LOBBY = "On the return, your driver meets you in the lobby or at the aircraft, subject to airport access and rules.";
const FORM_LOBBY = "Meet and greet. Your driver waits in the FBO lobby with a name sign. Airport parking is charged after the ride.";
const CURB = "Your driver confirms the exact spot by phone or WhatsApp once you have your bags.";

function freePort() {
  return new Promise((resolve) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

async function serve() {
  const port = await freePort();
  const clean = { ...process.env };
  for (const k of ENV_KEYS) delete clean[k];
  const child = spawn(process.execPath, [join(ROOT, "scripts", "serve.mjs"), String(port)], { cwd: ROOT, env: { ...clean, BOOK_MOCK: "true", PAYMENTS_ENABLED: "true", GOOGLE_MOCK: "true", TRACK_DEV_KEY: "on" }, stdio: ["ignore", "pipe", "pipe"] });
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

const S = await serve();
process.on("exit", () => S.child.kill());
const browsers = {};
for (const name of RUN) browsers[name] = await ENGINES[name].launch();

async function paid(seq) {
  const res = await fetch(`${S.base}/api/book`, { method: "POST", body: new URLSearchParams({ ...TRIP, nonce: `nonce-after-booking-${String(seq).padStart(6, "0")}` }), headers: { accept: "text/html", origin: S.base }, redirect: "manual" });
  const sid = new URL(res.headers.get("location"), S.base).searchParams.get("session_id");
  const answer = await (await fetch(`${S.base}/api/book?session_id=${sid}`, { headers: { accept: "application/json", "sec-fetch-site": "same-origin" } })).json();
  assert.match(answer.ref, /^[1-9]\d{7}$/);
  return { sid, answer, saved: JSON.stringify({ ...answer.trip, sid }) };
}

async function context(engine, width, session) {
  const phone = width < 600;
  const ctx = await browsers[engine].newContext({ viewport: { width, height: phone ? 844 : 900 }, reducedMotion: "reduce", ...(phone && { isMobile: true, hasTouch: true }) });
  await ctx.route((url) => !url.href.startsWith(S.base), (route) => route.fulfill({ status: 204, body: "" }));
  await ctx.route("**/api/portal", (route) => {
    const body = JSON.parse(route.request().postData() || "{}");
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ kind: "ok", data: body.op === "rider-car" ? { state: "wait" } : { ref: String(body.token).split(".")[1], on: true, open: true } }) });
  });
  if (session) await ctx.route(/\/api\/book\?session_id=/, session);
  await ctx.addInitScript(() => {
    window.__cls = 0;
    try {
      new PerformanceObserver((list) => list.getEntries().forEach((e) => e.hadRecentInput || (window.__cls += e.value))).observe({ type: "layout-shift", buffered: true });
    } catch {}
  });
  return ctx;
}

async function open(ctx, path, saved) {
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  if (saved) {
    await page.goto(`${S.base}/robots.txt`);
    await page.evaluate((s) => sessionStorage.setItem("nlr-book", s), saved);
  }
  await page.goto(`${S.base}${path}`, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready.then(() => 0));
  return page;
}

const state = (page, name) => page.waitForFunction((c) => document.getElementById("cf").classList.contains(c), name);
const box = (page, id) => page.evaluate((i) => { const r = document.getElementById(i).getBoundingClientRect(); return { top: Math.round(r.top + scrollY), bottom: Math.round(r.bottom + scrollY), height: Math.round(r.height) }; }, id);
const drawn = (page, ids) => page.evaluate((list) => list.filter((i) => document.getElementById(i).checkVisibility({ visibilityProperty: true })), ids);
const taps = (page, ids) => page.evaluate((list) => list.map((id) => {
  const e = document.getElementById(id);
  e.scrollIntoView({ block: "center", behavior: "instant" });
  const r = e.getBoundingClientRect();
  const own = (y) => { const t = document.elementFromPoint(r.left + r.width / 2, y); return Boolean(t && (t === e || e.contains(t))); };
  return [id, Math.round(r.height), own(r.top + 1), own(r.bottom - 1)];
}), ids);

const bookLink = (fields) => `/book?${new URLSearchParams(Object.fromEntries(Object.entries(fields).filter(([, v]) => v)))}`;
const oneTrip = (pickup, dropoff) => bookLink({ "trip-type": "one", pickup, dropoff, date: TRIP.date, time: TRIP.time });
const setDate = (page, id, day, time) => page.evaluate(([i, d, t]) => {
  for (const [k, v] of [["date", d], ["time", t]]) {
    const e = document.getElementById(`bk-${i}${k}`);
    e.value = v;
    e.dispatchEvent(new Event("change", { bubbles: true }));
  }
}, [id, day, time]);
async function sharing(ctx) {
  await ctx.addInitScript(() => Object.defineProperty(navigator, "share", { configurable: true, value: (o) => { window.__share = o.text; return Promise.resolve(); } }));
}
async function book(page, { view = true, typed = "", inside = false, guest = "" } = {}) {
  if (typed) {
    await page.fill("#bk-from", "");
    await page.click("#bk-from");
    await page.keyboard.type(typed);
    await page.locator("#bk-from-list [role=option][data-kind=typed]").filter({ hasText: "Airport" }).click();
    await page.waitForFunction(() => document.getElementById("bk-from-area").textContent);
  }
  if (view) await page.click("#bk-view");
  await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "options" && !document.getElementById("price").hidden && /\d/.test((document.getElementById("price-total").firstChild || {}).textContent || "") && !document.getElementById("price-total").getAttribute("aria-busy") && !document.getElementById("bk-wait").textContent.startsWith("Finding"));
  const rows = await page.evaluate(() => ["bk-meet", "bk-meet-no"].map((i) => document.querySelector(`label[for=${i}] .bk-mrow__s`).textContent.trim()));
  if (inside) {
    await page.click('label[for="bk-meet"]');
    await page.waitForFunction(() => /Meet and greet/.test(document.getElementById("price-lines").textContent) && !document.getElementById("price-total").getAttribute("aria-busy"));
  }
  await page.click("#bk-next");
  await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
  for (const k of ["name", "email", "phone"]) await page.fill(`#bk-${k}`, TRIP[k]);
  if (guest) {
    await page.click('label[for="bk-r-other"]');
    await page.fill("#bk-pname", guest);
    await page.fill("#bk-pphone", "+1 212 555 0133");
  }
  await page.click("#bk-submit");
  await page.waitForSelector("#bk-tipd[open]");
  await page.check("#bk-t-0");
  await page.click("#bk-tipd-go");
  await page.waitForURL(/\/booking-confirmed/);
  await state(page, "is-paid");
  return rows;
}
async function told(page) {
  const seen = await page.evaluate(() => ({ day: document.querySelector("#cf-day span").textContent, route: [...document.querySelectorAll("#cf-route .bk-route__p")].map((e) => [...e.childNodes].filter((n) => n.nodeName !== "SMALL").map((n) => n.textContent).join("")), rows: [...document.querySelectorAll("#cf-rows > div")].map((r) => [r.querySelector("dt").textContent, r.querySelector("dd").textContent]), gcal: new URL(document.getElementById("cf-gcal").href).searchParams.toString() }));
  assert.ok(!/undefined|null/.test(JSON.stringify(seen)), JSON.stringify(seen));
  const guest = (text) => text.replace(/(\n|\\n)Passenger: .*?(?=\1|$)/, "");
  const google = new URLSearchParams(seen.gcal);
  seen.gcal = [google.get("text"), google.get("dates").split("/")[0], google.get("location"), guest(google.get("details"))];
  seen.rows = seen.rows.filter(([k]) => k !== "Passenger");
  await page.click("#cf-share");
  const share = await page.waitForFunction(() => window.__share).then((h) => h.jsonValue());
  const [file] = await Promise.all([page.waitForEvent("download"), page.click("#cf-ics")]);
  return { ...seen, share, ics: readFileSync(await file.path(), "utf8").replace(/\r\n /g, "").replace(/(DTSTAMP|DTEND):\w+/g, "$1").split("\r\n").map(guest) };
}
async function newTab(ctx, page) {
  const id = await page.evaluate(() => JSON.parse(sessionStorage.getItem("nlr-cf")).id);
  const other = await open(ctx, `/booking-confirmed?session_id=${id}`);
  await state(other, "is-paid");
  const seen = await told(other);
  assert.deepEqual(other.errors, []);
  await other.close();
  return seen;
}

let seq = 0;
for (const engine of RUN) for (const width of [390, 1440]) {
  const tag = `${engine} ${width}`;

  await check(`AB1 ${tag}: the amount paid sits right under the reference on the first screen, holds its line while the page waits and equals the receipt's total, and nothing above the receipt moves`, async () => {
    const trip = await paid(++seq);
    const ctx = await context(engine, width, async (route) => { await new Promise((r) => setTimeout(r, 900)); await route.continue(); });
    const page = await open(ctx, `/booking-confirmed?session_id=${trip.sid}`, trip.saved);
    await state(page, "is-wait");
    const before = [await box(page, "cf-refrow"), await box(page, "cf-paid"), await box(page, "cf-trip"), await box(page, "cf-next")];
    assert.deepEqual([await page.locator("#cf-amt .bk-sk").count(), (await page.textContent("#cf-paid")).trim().startsWith("Paid")], [1, true]);
    await state(page, "is-paid");
    await page.waitForFunction(() => !document.getElementById("cf-track").classList.contains("is-wait"));
    assert.deepEqual([await box(page, "cf-refrow"), await box(page, "cf-paid"), await box(page, "cf-trip"), await box(page, "cf-next")], before);
    const total = `$${(trip.answer.total_cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;
    assert.deepEqual([await page.textContent("#cf-paid"), await page.textContent("#cf-amt"), await page.textContent("#cf-total")], [`Paid ${total}`, total, total]);
    assert.ok(before[1].top - before[0].bottom >= 8 && before[1].top - before[0].bottom <= 12, JSON.stringify(before));
    assert.ok(before[1].bottom < (width < 600 ? 664 : 700), `the amount ends at ${before[1].bottom}`);
    assert.deepEqual(await page.evaluate(() => {
      const at = (n) => { const r = document.createRange(); r.selectNode(n); return r.getBoundingClientRect(); };
      const ref = document.getElementById("cf-refrow"), amt = document.getElementById("cf-paid"), word = at(amt.firstChild);
      return [Math.round(word.left - at(ref.firstElementChild.firstChild).left), Math.round(document.getElementById("cf-amt").getBoundingClientRect().left - word.right)];
    }), [0, 12], "Paid lines up with Reference, with the pill's 12px gap before the figure");
    assert.equal(await page.evaluate(() => window.__cls), 0);
    assert.deepEqual(page.errors, []);
    await ctx.close();
  });

  await check(`AB2 ${tag}: a check that fails says so where the reference shows, on the first screen, with no pill, no amount, no receipt and no empty band, and Try again brings the reference, the amount and the receipt back with the focus on the heading`, async () => {
    const trip = await paid(++seq);
    let down = true;
    const ctx = await context(engine, width, (route) => (down ? route.abort() : route.continue()));
    const page = await open(ctx, `/booking-confirmed?session_id=${trip.sid}`, trip.saved);
    await state(page, "is-wait");
    const slot = await box(page, "cf-refrow");
    const was = await box(page, "cf-trip");
    await state(page, "is-fail");
    const fail = await box(page, "cf-fail");
    const now = await box(page, "cf-trip");
    assert.equal(fail.top, slot.top);
    assert.equal(now.top - fail.bottom, width < 600 ? 20 : 24, "the trip follows the message");
    assert.ok(fail.bottom < 664, `the message ends at ${fail.bottom}`);
    if (width > 600) assert.deepEqual(now, was, "the message takes the room of the reference and the amount");
    else assert.ok(now.top - was.top <= 40, `the trip moves ${now.top - was.top}px`);
    assert.deepEqual(await drawn(page, ["cf-refrow", "cf-paid", "cf-receipt", "cf-fail", "cf-retry", "cf-trip", "cf-next", "cf-help"]), ["cf-fail", "cf-retry", "cf-trip", "cf-next", "cf-help"]);
    const cls = await page.evaluate(() => window.__cls);
    assert.ok(cls < (width < 600 ? 0.05 : 0.001), `CLS ${cls}`);
    down = false;
    await page.click("#cf-retry");
    await state(page, "is-paid");
    assert.deepEqual(await drawn(page, ["cf-refrow", "cf-paid", "cf-receipt", "cf-fail"]), ["cf-refrow", "cf-paid", "cf-receipt"]);
    assert.deepEqual([await page.textContent("#cf-ref"), await page.textContent("#cf-amt"), await page.evaluate(() => document.activeElement.id)], [trip.answer.ref, await page.textContent("#cf-total"), "cf-h"]);
    assert.deepEqual(page.errors, []);
    await ctx.close();
  });

  await check(`AB7 ${tag}: when Try again after a failed check finds no such payment, the failed message and its button go and only the not found page shows`, async () => {
    const trip = await paid(++seq);
    let down = true;
    const ctx = await context(engine, width, (route) => (down ? route.abort() : route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ kind: "unknown" }) })));
    const page = await open(ctx, `/booking-confirmed?session_id=${trip.sid}`, trip.saved);
    await state(page, "is-fail");
    assert.deepEqual(await drawn(page, ["cf-fail", "cf-retry", "cf-missing"]), ["cf-fail", "cf-retry"]);
    down = false;
    await page.click("#cf-retry");
    await state(page, "is-miss");
    await page.waitForFunction(() => !document.getElementById("cf-retry").hasAttribute("aria-busy"));
    assert.deepEqual(await drawn(page, ["cf-h", "cf-refrow", "cf-paid", "cf-fail", "cf-retry", "cf-missing", "cf-trip", "cf-next", "cf-policy", "cf-acts", "cf-quiet", "cf-receipt", "cf-help"]), ["cf-h", "cf-missing", "cf-help"]);
    assert.equal((await page.textContent("#cf-h")).trim(), await page.getAttribute("#cf-h", "data-missing"));
    assert.deepEqual(page.errors, []);
    await ctx.close();
  });

  await check(`AB3 ${tag}: ${width < 600 ? "each link under Add to calendar owns its whole 44px, the rows are 4px apart, and Track your driver, Turn off tracking and Try again are 44px tall" : "the links keep 24px on a mouse and nothing covers them"}`, async () => {
    const trip = await paid(++seq);
    const ctx = await context(engine, width);
    const page = await open(ctx, `/booking-confirmed?session_id=${trip.sid}`, trip.saved);
    await state(page, "is-paid");
    await page.waitForFunction(() => !document.getElementById("cf-track-a").hidden && !document.getElementById("cf-track").classList.contains("is-wait"));
    const tall = width < 600 ? 44 : 24;
    assert.deepEqual(await taps(page, LINKS), LINKS.map((id) => [id, tall, true, true]));
    const [first, second] = [await box(page, "cf-gcal"), await box(page, "cf-wa")];
    assert.equal(second.top - first.bottom, width < 600 ? 4 : 8);
    assert.deepEqual(await taps(page, ["cf-track-a", "cf-track-b"]), ["cf-track-a", "cf-track-b"].map((id) => [id, width < 600 ? 44 : 32, true, true]));
    await page.route(/\/api\/book\?session_id=/, (route) => route.abort());
    await page.evaluate(() => sessionStorage.removeItem("nlr-cf"));
    await page.goto(`${S.base}/booking-confirmed?session_id=${trip.sid}`, { waitUntil: "load" });
    await state(page, "is-fail");
    assert.deepEqual(await taps(page, ["cf-retry"]), [["cf-retry", width < 600 ? 44 : 32, true, true]]);
    await ctx.close();
  });

  await check(`AB4 ${tag}: the amount and the failed message show on no other view: a payment not found, another tab, the car page and the tracking page`, async () => {
    const trip = await paid(++seq);
    const ctx = await context(engine, width);
    for (const [path, ready] of [["?session_id=cs_mock_19999999", "is-miss"], [`?car=${trip.answer.car}`, "is-car"], [`?tracking=${trip.answer.tracking}`, "is-track"]]) {
      const page = await open(ctx, `/booking-confirmed${path}`);
      await state(page, ready);
      assert.deepEqual(await drawn(page, ["cf-refrow", "cf-paid", "cf-fail", "cf-receipt"]), [], path);
      assert.deepEqual(page.errors, []);
      await page.close();
    }
    const other = await context(engine, width);
    const page = await open(other, "/booking-confirmed");
    await state(page, "is-none");
    assert.deepEqual(await drawn(page, ["cf-refrow", "cf-paid", "cf-fail", "cf-receipt"]), []);
    await other.close();
    await ctx.close();
  });

  const seesMe = (text) => text.replace("meets you", "meets them");
  for (const [name, path, how, want, form] of [
    ["a pickup at Teterboro with Inside pickup", oneTrip(TEB, TRIP.to_text), { inside: true }, LOBBY_SIGN, [FORM_LOBBY, LOBBY]],
    ["a pickup at Teterboro with Curbside pickup", oneTrip(TEB, TRIP.to_text), {}, LOBBY, [FORM_LOBBY, LOBBY]],
    ["a pickup at 67 Tower Road, typed and not picked, for someone else with Inside pickup", oneTrip(TEB, TRIP.to_text), { typed: TOWER, inside: true, guest: "Ben Ortiz" }, seesMe(LOBBY_SIGN), [FORM_LOBBY, LOBBY]],
    ["a return that starts at 67 Tower Road", bookLink({ action: "options", trip_type: "return", from_text: TRIP.to_text, to_text: TOWER, date: TRIP.date, time: TRIP.time, return_date: nyDate(6), return_time: "18:00" }), { view: false }, `Your driver comes to the pickup address. You get 15 minutes of free waiting from the pickup time. ${BACK_LOBBY}`, null],
    ["a pickup at JFK with Curbside pickup, which keeps its words", oneTrip("John F. Kennedy (JFK), Terminal 4", TRIP.to_text), {}, "Once you have your bags, your driver calls or messages you with the exact spot.", ["Meet and greet. Your driver waits inside near baggage claim with a name sign. Airport parking is charged after the ride.", CURB]],
  ]) await check(`AB8 ${tag}: the vehicle step and On the day name the same meeting place as the booking email, the lobby or the aircraft for a private terminal, in the tab that paid and in a new tab, and a typed private terminal carries its airport's name, for ${name}`, async () => {
    const ctx = await context(engine, width);
    await sharing(ctx);
    const page = await open(ctx, path);
    const rows = await book(page, how);
    const here = await told(page);
    assert.equal(here.day, want);
    if (form) assert.deepEqual(rows, form);
    if (/67 Tower/.test(name)) assert.ok(here.route.join("|").includes(TOWER_NAMED) && here.share.includes(TOWER_NAMED) && here.ics.join("|").includes(TOWER_NAMED.replace(/,/g, "\\,")), here.route.join("|"));
    assert.deepEqual(await newTab(ctx, page), here, "a new tab");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
    assert.deepEqual(page.errors, []);
    await ctx.close();
  });

  const base = { action: "options", trip_type: "return", from_text: TEB, to_text: TRIP.to_text, date: TRIP.date, time: TRIP.time, return_date: nyDate(6), return_time: "18:00" };
  const typed = async (page) => {
    await page.fill("#bk-to", TRIP.to_text);
    await page.keyboard.press("Escape");
    await page.click('label[for="bk-return"]');
    await setDate(page, "r", nyDate(6), "18:00");
    if (!(await page.isVisible("#bk-rfrom"))) await page.click("#bk-ret-edit");
    await page.fill("#bk-rfrom", "");
    await page.keyboard.press("Escape");
    await page.fill("#bk-rto", LGA_B);
    await page.keyboard.press("Escape");
  };
  const retyped = (from, to) => async (page) => {
    await page.fill("#bk-to", TRIP.to_text);
    await page.keyboard.press("Escape");
    await page.click('label[for="bk-return"]');
    await setDate(page, "r", nyDate(6), "18:00");
    if (!(await page.isVisible("#bk-rfrom"))) await page.click("#bk-ret-edit");
    for (const [id, text] of [["bk-rfrom", from], ["bk-rto", to]]) {
      await page.fill(`#${id}`, "somewhere");
      await page.fill(`#${id}`, text);
      await page.keyboard.press("Escape");
    }
  };
  for (const [name, path, fill, from, to] of [
    ["a link with both ends of the return", bookLink({ ...base, return_from_text: PHILLY, return_to_text: LGA_B }), null, PHILLY, LGA_B],
    ["a link with only the return drop-off", bookLink({ ...base, return_to_text: LGA_B }), null, TRIP.to_text, LGA_B],
    ["a typed return drop-off with the return pickup left empty", bookLink({ pickup: TEB, date: TRIP.date, time: TRIP.time }), typed, TRIP.to_text, LGA_B],
    ["a plain return, which names its pickup alone", bookLink(base), null, TRIP.to_text, ""],
    ["a return with Change opened and both ends left empty, which is a plain return", bookLink({ pickup: TEB, date: TRIP.date, time: TRIP.time }), retyped("", ""), TRIP.to_text, ""],
    ["a return with Change opened and the same two ends typed again, which is a plain return", bookLink({ pickup: TEB, date: TRIP.date, time: TRIP.time }), retyped(TRIP.to_text, TEB), TRIP.to_text, ""],
  ]) await check(`AB9 ${tag}: the tab that paid and a new tab name the same return, on the page, in the calendar file, in the Google link and in Share, for ${name}`, async () => {
    const ctx = await context(engine, width);
    await sharing(ctx);
    const page = await open(ctx, path);
    if (fill) await fill(page);
    await book(page, { view: Boolean(fill) });
    const here = await told(page);
    assert.ok(here.rows.find(([k]) => k === "Return")[1].endsWith(`From ${from}${to && ` to ${to}`}`), JSON.stringify(here.rows));
    const events = here.ics.join("\n").split("BEGIN:VEVENT").slice(1);
    assert.equal(events.length, 2);
    assert.ok(events[1].includes(`LOCATION:${from.replace(/,/g, "\\,")}\n`) && events[1].includes(`Drop-off: ${(to || TEB).replace(/,/g, "\\,")}`), events[1]);
    assert.deepEqual(await newTab(ctx, page), here, "a new tab");
    assert.deepEqual(page.errors, []);
    await ctx.close();
  });

  await check(`AB5 ${tag}: the page after a paid pay link names the receipt, the site's phone number and WhatsApp, and leads back to the site, with no script`, async () => {
    const ctx = await context(engine, width);
    const page = await open(ctx, "/portal/paid");
    assert.deepEqual((await page.locator(".paid").innerText()).split(/\n+/).map((t) => t.trim()).filter(Boolean), ["NYC LUX RIDE", "Payment received", "Thank you. Stripe emails your receipt with your reference.", "Questions? Call or text +1 (646) 775-0556, or message us on WhatsApp.", "Back to nycluxride.com"]);
    assert.deepEqual(await page.$$eval("a", (a) => a.map((x) => [x.textContent, x.getAttribute("href"), x.target, x.rel])), [["+1 (646) 775-0556", "tel:+16467750556", "", ""], ["WhatsApp", "https://wa.me/16467750556", "_blank", "noopener"], ["Back to nycluxride.com", "/", "", ""]]);
    assert.deepEqual(await page.evaluate(() => [Math.round(document.querySelector(".paid__home").getBoundingClientRect().height), document.scripts.length, document.documentElement.scrollWidth - innerWidth]), [44, 0, 0]);
    assert.deepEqual(await page.evaluate(() => [[...document.querySelectorAll(".paid a")].map((e) => getComputedStyle(e).textUnderlineOffset), (() => { const r = document.createRange(); r.selectNodeContents(document.querySelector(".paid__lead")); const w = [...r.getClientRects()].map((x) => x.width); return w.length < 2 || w.at(-1) > w[0] / 2; })()]), [["4px", "4px", "4px"], true], "one underline for the three links and no word alone on a line");
    if (width < 600) {
      await page.setViewportSize({ width: 320, height: 640 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
      assert.equal(await page.evaluate(() => document.querySelector('a[href^="tel:"]').getClientRects().length), 1, "the number stays on one line");
    }
    assert.deepEqual(page.errors, []);
    await ctx.close();
  });
}

for (const engine of RUN) await check(`AB6 ${engine}: the pay email's button is 44px tall and nothing runs off the side at 320, 390 and 600`, async () => {
  const { html } = payLetter({ to: "ana.lopez@example.com", name: "Ana Lopez", test: false, ref: "36000001", ride: "Mon, Dec 21, 12:40 PM from JFK. Reference 36000001.", price: 157800, paid: 25000, owed: 132800, url: "https://checkout.stripe.com/c/pay/cs_test_abc", payment: 17, until: "2026-12-10T03:30:00.000Z" });
  const ctx = await browsers[engine].newContext({ viewport: { width: 390, height: 800 } });
  await ctx.route(() => true, (route) => route.fulfill({ status: 204, body: "" }));
  const page = await ctx.newPage();
  await page.setContent(html, { waitUntil: "load" });
  for (const width of [320, 390, 600]) {
    await page.setViewportSize({ width, height: 800 });
    assert.deepEqual(await page.evaluate(() => { const a = document.querySelector('a[href^="https://checkout.stripe.com/"]'); const r = a.getBoundingClientRect(); return [a.textContent, Math.round(r.height), r.left, document.documentElement.scrollWidth - innerWidth]; }), ["Pay $1,328.00", 44, 16, 0], `at ${width}`);
  }
  await ctx.close();
});

for (const b of Object.values(browsers)) await b.close();
S.child.kill();
if (failures) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log("\nAll after booking checks passed");
process.exit(0);
