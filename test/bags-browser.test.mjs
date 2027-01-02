import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import assert from "node:assert/strict";
import { chromium } from "playwright";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const { CLASSES, VEHICLES, MAX_BAGS, AIRPORT_TOTALS, AIRPORT_FARES, OWNER_FLATS, TIP_DEFAULT, CHILD_SEAT_CENTS, LUGGAGE_FITS, percentCents } = await import(pathToFileURL(join(ROOT, "api", "_rates.mjs")).href);
const { ERRORS, REASONS } = await import(pathToFileURL(join(ROOT, "api", "_copy.mjs")).href);
const ENV_KEYS = ["BOOK_MOCK", "PAYMENTS_ENABLED", "PAY_BLACKOUT_DATES", "STRIPE_SECRET_KEY", "VERCEL_ENV", "GOOGLE_MOCK", "FLIGHT_MOCK", "MAP_MOCK", "GOOGLE_MAPS_JS", "GOOGLE_MAPS_SERVER_KEY", "GOOGLE_MAPS_BROWSER_KEY", "GOOGLE_MAPS_SIGNING_SECRET"];
const DATE = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + 3 * 864e5));
const START = AIRPORT_TOTALS.suv.jfk + percentCents(AIRPORT_FARES.suv.jfk, String(TIP_DEFAULT));
const FIRST = OWNER_FLATS.first.jfk;
const NOTE = "Too many bags for this car. We accommodate and help with extra luggage. Choose a bigger car.";
const NONE = "Too many bags for any of our cars. We accommodate and help with extra luggage. Send us the trip.";
const NONE_BLOCK = "Too many bags for any of our cars. Send us the trip.";
const OFF = "Too many bags for this car";
const HINT = "Bags are free. We accommodate and help with extra luggage. See what fits in each car (opens in a new tab)";
const cash = (c) => "$" + (c / 100).toLocaleString("en-US", { minimumFractionDigits: 2 });
const ROOM = Object.fromEntries(Object.entries(CLASSES).map(([k, c]) => [k, (/^(\d+) large plus (\d+) small bags?$/.exec(c.bags) || []).slice(1).map(Number)]));
const ME = { name: "Ana Lopez", email: "ana.lopez@example.com", phone: "+1 212 555 0100" };
const TRIP = { action: "options", trip_type: "one", from_text: "John F. Kennedy (JFK), Terminal 4", from_id: "jfk-t4", to_text: "350 5th Ave, New York, NY 10118", date: DATE, time: "12:40", passengers: "2" };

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
      if ((await fetch(`${base}/robots.txt`)).ok) return { base, child, log: () => log };
    } catch {}
    await new Promise((r) => setTimeout(r, 50));
  }
  child.kill();
  throw new Error(`dev server did not start\n${log}`);
}

const P = await serve({ BOOK_MOCK: "true", PAYMENTS_ENABLED: "true" });
process.on("exit", () => P.child.kill());

const SPY = () => {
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

async function context(viewport, options = {}) {
  const ctx = await browser.newContext({ viewport, reducedMotion: "reduce", ...options });
  ctx.api = [];
  ctx.inflight = 0;
  ctx.on("request", (r) => r.url().startsWith(`${P.base}/api/book`) && ctx.inflight++);
  for (const e of ["requestfinished", "requestfailed"]) ctx.on(e, (r) => r.url().startsWith(`${P.base}/api/book`) && ctx.inflight--);
  await ctx.route((url) => !url.href.startsWith(P.base), (route) => route.fulfill({ status: 204, body: "" }));
  ctx.on("request", (r) => r.url().startsWith(`${P.base}/api/`) && ctx.api.push(r.url()));
  if (options.javaScriptEnabled !== false) await ctx.addInitScript(SPY);
  return ctx;
}

async function open(ctx, path) {
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/Failed to (load resource|preconnect)/.test(m.text()) && page.errors.push(m.text()));
  page.on("response", (r) => r.url().startsWith(P.base) && !r.url().includes("/api/") && r.status() >= 400 && page.errors.push(`${r.status()} ${r.url()}`));
  await page.goto(`${P.base}${path}`, { waitUntil: "load" });
  return page;
}

const quiet = async (page) => {
  await page.waitForTimeout(400);
  for (let i = 0; i < 80 && page.context().inflight > 0; i++) await page.waitForTimeout(100);
  await page.waitForFunction(() => !document.getElementById("price-total").getAttribute("aria-busy") && !document.getElementById("bk-wait").textContent.startsWith("Finding") && !document.querySelector(".bk-card__price .bk-sk"));
};
const offCards = (page) => page.$$eval(".bk-card", (o) => o.filter((l) => l.classList.contains("is-small")).map((l) => l.htmlFor.slice(5)));
const figOf = (page, card) => page.textContent(`#bk-p-${card} .bk-fig`);
const boxed = (page) => page.waitForFunction(() => !document.getElementById("price").hidden && /\d/.test((document.getElementById("price-total").firstChild || {}).textContent || "") && !document.getElementById("price-total").getAttribute("aria-busy") && !document.getElementById("bk-wait").textContent.startsWith("Finding"));
const priced = (page) => page.waitForFunction(() => /\$/.test(document.getElementById("bk-p-suv").textContent) && /\d/.test((document.getElementById("price-total").firstChild || {}).textContent || "") && !document.getElementById("price-total").getAttribute("aria-busy"));
async function options(ctx, extra = {}) {
  const page = await open(ctx, `/book?${new URLSearchParams({ ...TRIP, ...extra })}`);
  await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
  await priced(page);
  return page;
}
const counts = (page) => page.evaluate(() => ["large", "medium", "small"].map((k) => [document.getElementById(`bk-bags-${k}`).value, document.querySelector(`#bk-bags-${k}-l`).closest(".field").querySelector(".bk-stepper output").textContent]));
async function bags(page, large, small, medium = 0) {
  if (!(await page.evaluate(() => document.getElementById("bk-xr-bags-d").open))) await page.click("#bk-xr-bags-b");
  for (const [k, n] of [["large", large], ["medium", medium], ["small", small]]) {
    for (let i = 0; i < 30; i++) {
      const v = +(await page.inputValue(`#bk-bags-${k}`));
      if (v === n) break;
      await page.click(`[aria-label="${v < n ? "More" : "Fewer"} ${k} suitcases"]`);
    }
    assert.equal(+(await page.inputValue(`#bk-bags-${k}`)), n, `${k} suitcases stepper`);
  }
  await page.click("#bk-xr-bags-d .bk-xr__done");
}
const openBags = (page) => page.click("#bk-xr-bags-b").then(() => page.waitForFunction(() => document.getElementById("bk-xr-bags-d").open));
const doneBags = (page) => page.click("#bk-xr-bags-d .bk-xr__done");
const SPRINTER_CARDS = ["sprinter-presidential", "sprinter-executive"];
const FEW_BAGS = { "sprinter-luxury-jet": 3, "sprinter-limo-10": 4, "sprinter-limo": 4, "sprinter-white-limo": 4 };
const view = async (page, card) => {
  if (/^sprinter-(luxury-jet|presidential|limo|white-limo)$/.test(card) && (await page.isVisible("#bk-sx"))) await page.click("#bk-sx");
};
const pick = async (page, card) => {
  await view(page, card);
  return page.click(`label[for="bk-c-${card}"]`);
};
const noteShown = (page) => page.evaluate(() => { const n = document.getElementById("bk-bagfit"); return !n.hidden && n.offsetHeight > 0; });
const cls = (page) => page.evaluate(() => [window.__cls, window.__shifts]);
const waText = async (page) => decodeURIComponent((await page.getAttribute(".site-footer a[data-wa]", "href")).split("?text=")[1] || "");
async function waFor(page, part) {
  await page.waitForFunction((p) => decodeURIComponent(document.querySelector(".site-footer a[data-wa]").getAttribute("href")).includes(p), part).catch(() => {});
  const text = await waText(page);
  assert.ok(text.includes(part), `${part}\n${text}`);
  return text;
}
const layout = async (page) => {
  const closed = await page.evaluate(() => { const b = (i) => { const r = document.getElementById(i).getBoundingClientRect(); return { t: Math.round(r.top), b: Math.round(r.bottom), l: Math.round(r.left), r: Math.round(r.right), h: Math.round(r.height) }; }; return { head: b("bk-opt-h"), hint: b("bk-pax-h"), row: b("bk-xr-bags-b"), kids: b("bk-xr-kids-b"), cards: b("bk-cards"), party: b("bk-party"), value: document.getElementById("bk-xr-bags-v").textContent }; });
  await openBags(page);
  await page.waitForTimeout(300);
  const open = await page.evaluate(() => {
    const box = (e) => { const b = e.getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(b.right), t: Math.round(b.top), b: Math.round(b.bottom), w: Math.round(b.width), h: Math.round(b.height) }; };
    const $ = (i) => box(document.getElementById(i));
    return { sheet: $("bk-xr-bags-d"), modal: document.getElementById("bk-xr-bags-d").matches(":modal"), bags: $("bk-bags"), bagHint: $("bk-bags-h"), steppers: [...document.querySelectorAll("#bk-bags .bk-stepper")].map(box), fields: [...document.querySelectorAll("#bk-bags > .field")].map(box), labels: [...document.querySelectorAll("#bk-bags > .field > label")].map(box), buttons: [...document.querySelectorAll("#bk-bags .bk-stepper button")].map(box), done: box(document.querySelector("#bk-xr-bags-d .bk-xr__done")), vw: innerWidth, vh: innerHeight, scroll: document.documentElement.scrollWidth - document.documentElement.clientWidth };
  });
  await doneBags(page);
  return { ...closed, ...open };
};
function sheetRows(r, size) {
  const beside = r.vw >= 1024 ? r.row.t === r.kids.t && r.row.r < r.kids.l : r.row.b <= r.kids.t;
  assert.ok(r.head.b <= r.party.t && r.hint.b <= r.row.t && beside && r.party.b <= r.cards.t, `the Bags row sits under the Passengers hint, ${r.vw >= 1024 ? "beside" : "above"} Child seats, above the cars: ${JSON.stringify(r)}`);
  assert.equal(r.value, "None");
  assert.ok(r.fields[0].b <= r.fields[1].t && r.fields[1].b <= r.fields[2].t, "one row per size in the sheet");
  assert.ok(r.steppers.every((x) => Math.abs(x.r - r.steppers[0].r) <= 1), `the three steppers line up at the right edge: ${JSON.stringify(r.steppers)}`);
  assert.ok(r.labels.every((l, i) => Math.abs((l.t + l.b) / 2 - (r.steppers[i].t + r.steppers[i].b) / 2) <= 2 && l.r <= r.steppers[i].l), `each size name sits on the row of its stepper, clear of it: ${JSON.stringify(r.labels)}`);
  assert.ok(r.buttons.every((b) => b.w === size && b.h === size && b.l >= 0 && b.r <= r.vw), JSON.stringify(r.buttons));
  assert.ok(r.sheet.l >= 0 && r.sheet.r <= r.vw && r.sheet.b <= r.vh && r.done.b <= r.vh && r.bagHint.b <= r.done.t, `the sheet and its Done button are inside the window: ${JSON.stringify(r.sheet)}`);
  assert.ok(r.scroll <= 0, "no horizontal scroll");
}
const holds = (r, large, small, medium = 0) => large <= r.large && large + medium <= r.large + r.medium && large + medium + small <= r.large + r.medium + r.small;
const fits = (cls, large, small, medium = 0) => LUGGAGE_FITS[cls].some((r) => holds(r, large, small, medium));
const noteFor = (large, small, medium = 0) => (Object.keys(LUGGAGE_FITS).some((k) => fits(k, large, small, medium)) ? NOTE : NONE);
const status = (page) => page.textContent("#bk-status");
const frames = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
async function pickStill(page, cls) {
  const sel = `label[for="bk-c-${cls}"]`;
  await view(page, cls);
  await page.locator(sel).scrollIntoViewIfNeeded();
  const top = () => page.evaluate((s) => document.querySelector(s).getBoundingClientRect().top, sel);
  const before = await top();
  await page.click(sel);
  await frames(page);
  const after = await top();
  await quiet(page);
  const settled = await top();
  assert.ok(Math.abs(after - before) <= 1 && Math.abs(settled - before) <= 1, `${cls} card moved under the pointer: ${before} -> ${after} -> ${settled}`);
}
const noteIs = async (page, want) => {
  const got = await noteState(page);
  assert.deepEqual(Object.fromEntries(Object.keys(want).map((k) => [k, got[k]])), want, JSON.stringify(got));
};
const noteState = (page) => page.evaluate(() => { const n = document.getElementById("bk-bagfit"); return { shown: !n.hidden, keep: n.classList.contains("keep"), h: n.offsetHeight, after: (n.previousElementSibling || {}).htmlFor || n.parentNode.id }; });

for (const [width, height] of [[390, 844], [1440, 900]]) {
  const ctx = await context({ width, height });
  let page;
  await check(`BG1 ${width}: step 1 shows the Bags row reading None, and its ${width < 1024 ? "sheet" : "popover"} holds Large suitcase, Medium suitcase and Small suitcase or hand carry, each a stepper at 0 with Fewer off, named by its label with the hint that bags are free and a medium suitcase counts as a large one, no note, no horizontal scroll, and CLS 0 on load and on the way to step 1`, async () => {
    page = await options(ctx);
    await page.waitForTimeout(800);
    assert.deepEqual(await counts(page), [["0", "0"], ["0", "0"], ["0", "0"]]);
    assert.deepEqual([await page.isVisible("#bk-xr-bags-b"), (await page.textContent("#bk-xr-bags-b")).trim(), await page.getAttribute("#bk-xr-bags-b", "aria-expanded"), await page.isVisible("#bk-bags")], [true, "Bags, None", "false", false]);
    const [v0, s0] = await cls(page);
    assert.equal(v0, 0, s0.join(" | "));
    await openBags(page);
    assert.equal(await page.getAttribute("#bk-xr-bags-b", "aria-expanded"), "true");
    const s = await page.evaluate(() => [...document.querySelectorAll("#bk-bags .bk-stepper")].map((x) => [document.getElementById(x.getAttribute("aria-labelledby")).textContent, x.getAttribute("aria-describedby"), x.getAttribute("role"), x.firstChild.getAttribute("aria-label"), x.firstChild.ariaDisabled, x.lastChild.getAttribute("aria-label"), x.lastChild.ariaDisabled]));
    assert.deepEqual(s, [["Large suitcase", "bk-bags-h", "group", "Fewer large suitcases", "true", "More large suitcases", "false"], ["Medium suitcase", "bk-bags-h", "group", "Fewer medium suitcases", "true", "More medium suitcases", "false"], ["Small suitcase or hand carry", "bk-bags-h", "group", "Fewer small suitcases", "true", "More small suitcases", "false"]]);
    assert.deepEqual(await page.evaluate(() => [document.getElementById("bk-bags-large").offsetParent, document.getElementById("bk-bags-medium").offsetParent, document.getElementById("bk-bags-small").offsetParent, document.getElementById("bk-bags-h").textContent, document.getElementById("bk-bags-h").offsetHeight > 0]), [null, null, null, HINT, true]);
    assert.equal(await noteShown(page), false);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
    await doneBags(page);
    assert.deepEqual([await page.getAttribute("#bk-xr-bags-b", "aria-expanded"), await page.evaluate(() => document.activeElement.id)], ["false", "bk-xr-bags-b"], "Done closes it and focus returns to the row");
    assert.deepEqual(page.errors, []);
  });
  await check(`BG2 ${width}: the Bags row sits between the Passengers hint and the Child seats row, above the cars, and ${width < 1024 ? "opens a bottom sheet across the window" : "opens a popover under the row, beside the cars, with no backdrop"} where each size name sits on the row of its stepper, the steppers line up at the right edge and every stepper button is ${width < 1024 ? 44 : 40} px and inside the viewport`, async () => {
    const r = await layout(page);
    sheetRows(r, width < 1024 ? 44 : 40);
    if (width < 1024) assert.ok(r.modal && r.sheet.l === 0 && r.sheet.r === r.vw && r.sheet.b === r.vh, `a modal sheet at the foot of the window: ${JSON.stringify(r.sheet)}`);
    else assert.ok(!r.modal && Math.abs(r.sheet.l - r.row.l) <= 1 && r.sheet.t >= r.row.b && r.sheet.t - r.row.b <= 12, `a popover right under the Bags row: ${JSON.stringify([r.sheet, r.row])}`);
  });
  await check(`BG3 ${width}: each class holds the bags when a row of its LUGGAGE_FITS takes the large bags, the large and medium bags and all bags, a larger space taking a smaller bag: at its luggage the card stays priced with no note, one large or medium bag more or one bag more in all turns it off with Too many bags for this car and shows the note, the Executive Sedan and the Electric Class hold the sedan chart like First Class, the Presidential and the Executive Luxury Sprinter hold the Luxury Sprinter luggage, the Jet Sprinter 3 bags and each Limo Sprinter 4 in any mix of sizes, the note says so when no car holds the bags, a bag change asks the server for fresh prices, the note is spoken once in the status line and its words leave the status line when it hides`, async () => {
    let asked = 0;
    const cases = {
      suv: [[3, 2, false], [4, 0, true], [3, 3, true], [2, 3, false], [0, 6, false], [0, 7, true], [0, 2, false, 4], [1, 0, true, 4], [0, 0, false, 4], [0, 0, true, 5], [2, 0, false, 2], [2, 1, true, 2]],
      premium: [[3, 2, false], [4, 0, true], [1, 1, false, 3], [1, 2, true, 3], [0, 6, false], [0, 7, true]],
      vip: [[3, 2, false], [4, 0, true], [1, 1, false, 3], [1, 2, true, 3], [0, 6, false], [0, 7, true]],
      first: [[2, 1, false], [3, 0, true], [2, 2, true], [1, 1, false, 1], [1, 2, true, 1], [0, 2, false, 2], [0, 3, true, 2], [0, 4, false], [0, 5, true], [1, 0, false, 1], [2, 0, true, 1]],
      sedan: [[2, 1, false], [0, 4, false], [3, 0, true], [1, 3, true], [0, 2, false, 2], [1, 1, true, 2], [14, 14, true]],
      electric: [[2, 1, false], [0, 4, false], [3, 0, true], [1, 3, true], [0, 1, false, 2], [1, 1, true, 2]],
      sprinter: [[10, 2, false], [11, 0, true], [10, 3, true], [0, 12, false], [8, 4, false], [0, 13, (seats) => seats < 13], [0, 14, (seats) => seats < 14], [1, 12, true], [8, 2, false, 2], [10, 0, true, 1], [0, 0, false, 10], [0, 2, false, 10], [0, 0, true, 11]],
    };
    const few = Object.entries(FEW_BAGS).map(([card, n]) => ["sprinter", card, [[n, 0, false], [n + 1, 0, true], [0, n, false], [0, n + 1, true], [0, 0, false, n], [0, 0, true, n + 1], [1, n - 2, false, 1], [n, 1, true]]]);
    for (const [k, card, list] of [...Object.entries(cases).flatMap(([k, list]) => (k === "sprinter" ? SPRINTER_CARDS : [k]).map((card) => [k, card, list])), ...few]) {
      await bags(page, 0, 0);
      await quiet(page);
      await pick(page, card);
      await quiet(page);
      for (const [large, small, rule, medium = 0] of list) {
        const want = typeof rule === "function" ? rule(VEHICLES[card].seats) : rule;
        const before = ctx.api.length;
        await bags(page, large, small, medium);
        await quiet(page);
        asked += ctx.api.length - before;
        assert.equal(want, !fits(k === "sprinter" ? card : k, large, small, medium), `${card} ${large} ${medium} ${small} follows LUGGAGE_FITS`);
        assert.equal(await noteShown(page), want, `${k} ${large} large ${medium} medium ${small} small`);
        assert.equal((await offCards(page)).includes(card), want, `${card} ${large} large ${medium} medium ${small} small is off`);
        if (want) assert.deepEqual([await page.textContent("#bk-bagfit"), await figOf(page, card), await page.isVisible("#price"), await page.isVisible("#bk-next")], [noteFor(large, small, medium), OFF, false, false], `${k} ${large} large ${medium} medium ${small} small`);
        else assert.equal(await figOf(page, card) === OFF, false, `${card} keeps its price`);
      }
    }
    await bags(page, 4, 0);
    await pick(page, "first");
    await quiet(page);
    assert.equal(await noteShown(page), true);
    await pick(page, "sprinter-white-limo");
    await quiet(page);
    assert.equal(await noteShown(page), false, "a larger car clears it");
    assert.notEqual(await status(page), NOTE, "the status line drops the note when it hides");
    await page.evaluate(() => (document.getElementById("bk-status").textContent = ""));
    await pick(page, "suv");
    await quiet(page);
    assert.equal(await page.textContent("#bk-bagfit"), NOTE);
    assert.ok(asked > 0, "a bag change asks the server for fresh prices");
    await bags(page, 0, 0);
    await quiet(page);
    const [value, shifts] = await cls(page);
    assert.equal(value, 0, shifts.join(" | "));
  });
  await check(`BG4 ${width}: a car that cannot take the bags is off: its card says Too many bags for this car, the request block, the bar and the fix button say so, there is no price box and no Continue, the fix picks the first car that holds them, fewer bags bring the price back, and More at ${MAX_BAGS} shows the bags message and the next change clears it`, async () => {
    await pick(page, "suv");
    await priced(page);
    await bags(page, 4, 0);
    await quiet(page);
    assert.deepEqual(await offCards(page), ["suv", "premium", "vip", "first", "sedan", "electric", "sprinter-luxury-jet"], "4 large bags fit only the Sprinters that take 4 or more");
    assert.deepEqual(await page.$$eval(".bk-card__price .bk-fig", (o) => o.map((x) => x.textContent)), [OFF, OFF, OFF, OFF, OFF, OFF, OFF, "$575.00", "$650.00", "$450.00", "$700.00", "$750.00"]);
    assert.deepEqual([await page.isVisible("#price"), await page.isVisible("#bk-next"), await page.isVisible("#q-too-many-bags"), (await page.textContent("#q-too-many-bags p")).trim(), await page.textContent("#bk-bar-q"), await page.textContent("#q-fix")], [false, false, true, REASONS["too-many-bags"].text, OFF, "Choose a bigger car"]);
    assert.deepEqual([(await page.textContent("#q-too-many-bags h3")).trim(), await page.isVisible("#q-body"), await page.textContent("#bk-fix"), await page.isVisible("#bk-fix")], [OFF, false, "Choose a bigger car", true], "the block names the problem, no request steps while a bigger car takes the bags, and the fix is the button by the price");
    await page.click("#q-fix");
    await quiet(page);
    await boxed(page);
    assert.deepEqual([await page.evaluate(() => document.querySelector("[name=class]:checked").dataset.v), (await page.evaluate(() => document.getElementById("price-total").firstChild.textContent)), await page.isVisible("#bk-next")], ["sprinter-executive", cash(AIRPORT_TOTALS["sprinter-executive"].jfk), true], "the fix picks the Executive Luxury Sprinter, which holds 10 large bags");
    await pick(page, "suv");
    await bags(page, 3, 0);
    await quiet(page);
    await boxed(page);
    assert.deepEqual([await offCards(page), (await page.evaluate(() => document.getElementById("price-total").firstChild.textContent)), await page.isVisible("#bk-next")], [["first", "sedan", "electric"], cash(START), true], "3 large bags bring the Business SUV back at its price");
    await bags(page, MAX_BAGS, 0);
    await openBags(page);
    assert.equal(await page.getAttribute('[aria-label="More large suitcases"]', "aria-disabled"), "true");
    const ink = () => page.$$eval("#bk-bags .bk-stepper output", (o) => o.map((x) => getComputedStyle(x).color));
    const calm = await ink();
    await page.click('[aria-label="More large suitcases"]', { force: true });
    assert.deepEqual(await ink(), calm, "the bag counts keep their color, only the message is red");
    assert.equal(await page.inputValue("#bk-bags-large"), String(MAX_BAGS));
    assert.deepEqual(await page.evaluate(() => [document.getElementById("e-bags").classList.contains("is-on"), document.getElementById("e-bags").textContent, document.getElementById("bk-bags").getAttribute("aria-invalid")]), [true, ERRORS.bags.text, "true"]);
    await page.click('[aria-label="Fewer large suitcases"]');
    assert.deepEqual(await page.evaluate(() => [document.getElementById("e-bags").classList.contains("is-on"), document.getElementById("bk-bags").getAttribute("aria-invalid")]), [false, null]);
    await doneBags(page);
    assert.equal((await page.textContent("#bk-xr-bags-v")), `${MAX_BAGS - 1} large bags`, "the row reads the counts");
    await bags(page, 2, 2);
    assert.equal((await page.textContent("#bk-xr-bags-v")), "2 large, 2 small");
    await quiet(page);
  });
  await check(`BG13 ${width}: with 3 large bags every clicked car card stays under the pointer, the note shows right after a newly chosen card that is too small, a larger car hides it and gives its space back while the clicked card stays under the pointer, and the next bag change keeps it hidden`, async () => {
    await pick(page, "suv");
    await priced(page);
    await bags(page, 3, 0);
    await noteIs(page, { shown: false, keep: false, h: 0 });
    await pickStill(page, "first");
    await noteIs(page, { shown: true, keep: false, after: "bk-c-first" });
    assert.equal(await page.textContent("#bk-bagfit"), NOTE);
    assert.equal(await figOf(page, "first"), OFF);
    await pickStill(page, "sedan");
    assert.equal((await noteState(page)).shown, true, "the Executive Sedan holds no more than First Class");
    await pickStill(page, "electric");
    assert.equal((await noteState(page)).shown, true, "the Electric Class holds no more than First Class");
    await pickStill(page, "sprinter-luxury-jet");
    const kept = await noteState(page);
    assert.ok(!kept.shown && !kept.keep && kept.h === 0, JSON.stringify(kept));
    await pickStill(page, "premium");
    assert.equal((await noteState(page)).shown, false);
    await pickStill(page, "first");
    assert.equal((await noteState(page)).shown, true);
    await pickStill(page, "sedan");
    await pickStill(page, "suv");
    await openBags(page);
    await page.click('[aria-label="Fewer large suitcases"]');
    await doneBags(page);
    await noteIs(page, { shown: false, keep: false, h: 0 });
    assert.deepEqual(page.errors, []);
  });
  await check(`BG14 ${width}: when no car holds the bags, as with ${ROOM.sprinter[0] + 1} large bags, or ${ROOM.sprinter[0] + 1} medium bags, or ${ROOM.sprinter[0] + ROOM.sprinter[1] + 1} small bags and a medium one, or ${MAX_BAGS} of each, every card is off, the note and the block say so and the status line speaks it, the request steps show and Email to reserve is the gold button, and fewer bags take it back`, async () => {
    await pick(page, "sprinter-presidential");
    await quiet(page);
    for (const [large, small, medium] of [[ROOM.sprinter[0] + 1, 0, 0], [0, 0, ROOM.sprinter[0] + 1], [0, ROOM.sprinter[0] + ROOM.sprinter[1] + 1, 1], [MAX_BAGS, MAX_BAGS, MAX_BAGS]]) {
      await bags(page, large, small, medium);
      await quiet(page);
      assert.deepEqual([await noteShown(page), await page.textContent("#bk-bagfit"), await status(page), (await offCards(page)).length], [true, NONE, NONE, 12], `${large} ${medium} ${small}`);
      assert.deepEqual([await page.textContent("#q-too-many-bags p"), await page.isVisible("#q-body"), await page.isVisible("#bk-fix"), await page.evaluate(() => document.getElementById("q-mail").classList.contains("btn--ghost"))], [NONE_BLOCK, true, false, false], `${large} ${medium} ${small}: with no car for the bags the block asks for the trip with the request steps and Email to reserve is the gold button`);
    }
    await bags(page, ROOM.sprinter[0], 0, 0);
    await quiet(page);
    assert.equal(await noteShown(page), false);
    assert.notEqual(await status(page), NONE);
    await pick(page, "suv");
    await quiet(page);
    assert.equal(await page.textContent("#bk-bagfit"), NOTE);
    assert.equal(await status(page), NOTE);
    await bags(page, 2, 2);
    await quiet(page);
    assert.equal(await noteShown(page), false);
    assert.deepEqual(page.errors, []);
  });
  await check(`BG17 ${width}: after Done with bags too many for the car and a change of car, the note shows under the cars, and a reopened Bags ${width < 1024 ? "sheet" : "popover"} takes it back inside, in view, while a bag is added, then Done puts it after the chosen car`, async () => {
    await bags(page, ROOM.suv[0] + 1, 0);
    await pickStill(page, "first");
    assert.deepEqual(await page.evaluate(() => [document.getElementById("bk-xr-bags-d").contains(document.getElementById("bk-bagfit")), document.getElementById("bk-bagfit").offsetHeight > 0]), [false, true], "with the sheet closed the note shows under the cars");
    const inSheet = () => page.evaluate(() => { const n = document.getElementById("bk-bagfit"), d = document.getElementById("bk-xr-bags-d"), r = n.getBoundingClientRect(), b = d.getBoundingClientRect(); return [d.open, d.contains(n), !n.hidden && n.offsetHeight > 0, r.top >= b.top && r.bottom <= b.bottom && r.bottom <= innerHeight, n.parentNode.firstElementChild === n && n.parentNode.className]; });
    await openBags(page);
    assert.deepEqual(await inSheet(), [true, true, true, true, "bk-xr__f bk-js-only"], "the note is back in the reopened sheet, in view above its total and Done");
    await page.click('[aria-label="More large suitcases"]');
    await page.waitForFunction((n) => document.getElementById("bk-bags-large").value === String(n), ROOM.suv[0] + 2);
    assert.deepEqual(await inSheet(), [true, true, true, true, "bk-xr__f bk-js-only"], "a bag added in the sheet keeps the note in view inside it");
    assert.equal(await page.textContent("#bk-bagfit"), NOTE);
    await doneBags(page);
    await noteIs(page, { shown: true, after: "bk-c-first" });
    await pickStill(page, "suv");
    await bags(page, 2, 2);
    await quiet(page);
    assert.deepEqual(page.errors, []);
  });
  await check(`BG5 ${width}: the WhatsApp message carries one line per bag size right after Passengers as soon as a bag changes, and the server's message after a passenger change says the same`, async () => {
    const before = ctx.api.length;
    await bags(page, 2, 2, 1);
    await waFor(page, "\nPassengers: 2\nLarge suitcase: 2\nMedium suitcase: 1\nSmall suitcase or hand carry: 2\nVehicle: Business SUV");
    await bags(page, 0, 1);
    const one = await waFor(page, "\nPassengers: 2\nSmall suitcase or hand carry: 1\nVehicle: ");
    assert.ok(!one.includes("Large suitcase") && !one.includes("Medium suitcase"), one);
    await quiet(page);
    assert.ok(ctx.api.length > before, "a bag change asks for fresh prices");
    await page.click('[aria-label="More passengers"]');
    await page.waitForFunction(() => /Passengers: 3/.test(decodeURIComponent(document.querySelector(".site-footer a[data-wa]").getAttribute("href"))));
    await priced(page);
    await waFor(page, "\nPassengers: 3\nSmall suitcase or hand carry: 1\n");
    await page.click('[aria-label="Fewer passengers"]');
    await priced(page);
    await bags(page, 4, 2, 3);
    await waFor(page, "\nPassengers: 2\nLarge suitcase: 4\nMedium suitcase: 3\nSmall suitcase or hand carry: 2\n");
    await bags(page, 0, 0);
    await quiet(page);
  });
  await check(`BG6 ${width}: Your trip has a Bags row after Passengers with its Change button, which goes back to step 1 and opens the bags ${width < 1024 ? "sheet" : "popover"} with focus on the large suitcases, and no Bags row without bags`, async () => {
    await bags(page, 2, 2, 1);
    await priced(page);
    await page.click("#bk-next");
    await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
    const rows = await page.$$eval("#bk-check-rows > div", (o) => o.map((d) => [d.querySelector("dt").textContent, d.querySelector("dd").textContent, (d.querySelector("button") || {}).textContent || ""]));
    const at = rows.findIndex(([t]) => t === "Passengers");
    assert.deepEqual(rows.slice(at, at + 3).map((r) => r.slice(0, 3)), [["Passengers", "2", "Change passengers"], ["Bags", "2 large, 1 medium, 2 small", "Change bags"], ["Car", rows[at + 2][1], "Change car"]]);
    await page.click('#bk-check-rows button[data-c="bags"]');
    await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
    await page.waitForFunction(() => document.activeElement && document.activeElement.getAttribute("aria-label") === "Fewer large suitcases");
    assert.deepEqual([await page.evaluate(() => document.getElementById("bk-xr-bags-d").open), await page.getAttribute("#bk-xr-bags-b", "aria-expanded")], [true, "true"]);
    await bags(page, 0, 0);
    await priced(page);
    await page.click("#bk-next");
    await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
    assert.ok(!(await page.$$eval("#bk-check-rows dt", (o) => o.map((x) => x.textContent))).includes("Bags"));
  });
  await check(`BG7 ${width}: paying sends the three counts, the confirmation page shows them in a Bags row after the car and keeps them in its saved state, and Book the return trip carries them`, async () => {
    await page.click("#bk-back");
    await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
    await bags(page, 2, 2, 1);
    await priced(page);
    await page.click("#bk-next");
    await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
    for (const [k, v] of Object.entries(ME)) await page.fill(`#bk-${k}`, v);
    const [post] = await Promise.all([page.waitForRequest((r) => r.url().endsWith("/api/book") && JSON.parse(r.postData() || "{}").action === "pay"), page.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/), payTip(page)]);
    const sent = JSON.parse(post.postData());
    assert.deepEqual([sent.large_bags, sent.medium_bags, sent.small_bags, sent.passengers], ["2", "1", "2", "2"]);
    await page.waitForSelector("#cf-receipt", { state: "visible" });
    await page.waitForSelector("#cf-trip:not([hidden])");
    const rows = await page.$$eval("#cf-rows > div", (o) => o.map((d) => [d.querySelector("dt").textContent, d.querySelector("dd").textContent]));
    const car = rows.findIndex(([t]) => t === "Car");
    assert.deepEqual(rows[car + 1], ["Bags", "2 large, 1 medium, 2 small"], JSON.stringify(rows));
    assert.equal(await page.textContent("#cf-total"), cash(START));
    const stored = await page.evaluate(() => [JSON.parse(sessionStorage.getItem("nlr-book")).fields, JSON.parse(sessionStorage.getItem("nlr-cf")).b.fields]);
    for (const f of stored) assert.deepEqual([f.large_bags, f.medium_bags, f.small_bags], ["2", "1", "2"]);
    await page.reload({ waitUntil: "load" });
    await page.waitForSelector("#cf-trip:not([hidden])");
    assert.ok((await page.$$eval("#cf-rows dt", (o) => o.map((x) => x.textContent))).includes("Bags"), "the saved state shows them again after a reload");
    await Promise.all([page.waitForURL(/\/book#trip/), page.click("#cf-return")]);
    await page.waitForFunction(() => document.getElementById("bk-from").value.includes("350 5th Ave"));
    assert.deepEqual([await page.inputValue("#bk-bags-large"), await page.inputValue("#bk-bags-medium"), await page.inputValue("#bk-bags-small")], ["2", "1", "2"]);
    assert.deepEqual(page.errors, []);
  });
  if (page) await page.close();
  await ctx.close();
}

for (const [width, height] of [[1024, 768], [1280, 800], [1366, 768]]) {
  const ctx = await context({ width, height });
  await check(`BG12 ${width} by ${height}: the Bags row sits in the passengers and luggage card above the cars and its popover keeps each size name on its stepper row with the steppers lined up, ${width >= 1280 ? "the first four class prices stay inside the first screen and " : ""}the other prices and all five Sprinters follow below, with CLS 0 and no horizontal scroll`, async () => {
    const page = await options(ctx);
    await page.evaluate(() => scrollTo(0, 0));
    const r = await layout(page);
    sheetRows(r, 40);
    const prices = await page.$$eval(".bk-card__price", (o) => o.filter((x) => x.checkVisibility()).map((x) => Math.round(x.getBoundingClientRect().bottom)));
    assert.ok(prices.length === 12 && (width < 1280 || prices.slice(0, 4).every((b) => b <= height)) && prices.every((b, i) => !i || b > prices[i - 1]), JSON.stringify(prices));
    assert.equal(await page.$("#bk-sx"), null, "no 4 more Sprinters row, the ten rows end with the five Sprinters");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) <= 0, true);
    const [value, shifts] = await cls(page);
    assert.equal(value, 0, shifts.join(" | "));
    assert.deepEqual(page.errors, []);
  });
  await ctx.close();
}

for (const [width, height] of [[320, 640], [360, 740]]) {
  const ctx = await context({ width, height });
  await check(`BG16 ${width} by ${height}: on a small phone the bags sheet keeps each size name on the row of its stepper, wrapping onto two lines if it must, the three bag steppers line up at the right edge with 44 px buttons and Done stays in the window, with no horizontal scroll`, async () => {
    const page = await options(ctx);
    const r = await layout(page);
    sheetRows(r, 44);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
    assert.deepEqual(page.errors, []);
  });
  await ctx.close();
}

for (const [width, height] of [[600, 900], [768, 1024], [1023, 800]]) {
  const ctx = await context({ width, height });
  await check(`BG15 ${width} by ${height}: on a tablet the bags sheet is centred and at most 560 px wide, the three bag steppers line up at the right edge, each size name on one stepper row, clear of the cars, with no horizontal scroll`, async () => {
    const page = await options(ctx);
    const r = await layout(page);
    sheetRows(r, 44);
    assert.ok(r.modal && r.fields.every((f) => f.h <= 52), `each size name stays on its stepper row: ${JSON.stringify(r.fields)}`);
    assert.ok(r.sheet.w === Math.min(560, width) && Math.abs(r.sheet.l - (width - r.sheet.w) / 2) <= 1, `a centred sheet up to 560 px wide: ${JSON.stringify(r.sheet)}`);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
    assert.deepEqual(page.errors, []);
  });
  await ctx.close();
}

for (const [width, height] of [[844, 390], [667, 375]]) {
  const ctx = await context({ width, height });
  await check(`BG18 ${width} by ${height}: on a phone turned sideways the bags sheet with the over-capacity note keeps the note, the car, its total and Done inside the window, the note just above the total`, async () => {
    const page = await options(ctx);
    await openBags(page);
    for (let i = 0; i <= ROOM.suv[0]; i++) await page.click('[aria-label="More large suitcases"]');
    await page.waitForFunction(() => !document.getElementById("bk-bagfit").hidden);
    await page.waitForTimeout(300);
    const r = await page.evaluate(() => { const d = document.getElementById("bk-xr-bags-d"), b = (e) => { const q = e.getBoundingClientRect(); return [Math.round(q.top), Math.round(q.bottom)]; }; return { vh: innerHeight, sheet: b(d), note: b(document.getElementById("bk-bagfit")), tot: b(d.querySelector(".bk-xr__tot")), done: b(d.querySelector(".bk-xr__done")) }; });
    assert.ok(r.note[0] >= r.sheet[0] && r.note[1] <= r.tot[0] && r.tot[1] <= r.vh && r.done[1] <= r.vh, JSON.stringify(r));
    assert.equal(await page.textContent("#bk-bagfit"), NOTE);
    await doneBags(page);
    assert.deepEqual(page.errors, []);
    await page.close();
  });
  await ctx.close();
}

{
  const ctx = await context({ width: 390, height: 844 });
  await check("BG8 deep links: the options link from the homepage form carries large_bags, medium_bags and small_bags, a readable link takes large-bags, medium-bags and small-bags, and a value out of range falls back to 0", async () => {
    const page = await options(ctx, { large_bags: "1", medium_bags: "2", small_bags: "1" });
    assert.deepEqual(await counts(page), [["1", "1"], ["2", "2"], ["1", "1"]]);
    await waFor(page, "\nPassengers: 2\nLarge suitcase: 1\nMedium suitcase: 2\nSmall suitcase or hand carry: 1\n");
    await page.goto(`${P.base}/book?trip-type=one&pickup=JFK&dropoff=Brooklyn&passengers=2&large-bags=2&medium-bags=4&small-bags=5`, { waitUntil: "load" });
    assert.equal(new URL(page.url()).search, "");
    assert.deepEqual([await page.inputValue("#bk-bags-large"), await page.inputValue("#bk-bags-medium"), await page.inputValue("#bk-bags-small")], ["2", "4", "5"]);
    await page.goto(`${P.base}/book?trip-type=one&pickup=JFK&large-bags=99&medium-bags=15&small-bags=x`, { waitUntil: "load" });
    assert.deepEqual([await page.inputValue("#bk-bags-large"), await page.inputValue("#bk-bags-medium"), await page.inputValue("#bk-bags-small")], ["0", "0", "0"]);
    const over = await options(ctx, { large_bags: "15", medium_bags: "15" });
    assert.deepEqual([await over.inputValue("#bk-bags-large"), await over.inputValue("#bk-bags-medium")], ["0", "0"]);
    assert.deepEqual([...page.errors, ...over.errors], []);
  });
  await check("BG11 a trip our dispatch team prices: Email to reserve and WhatsApp to reserve take the server's message with its reference and put the current bag counts right after Passengers as soon as a bag changes", async () => {
    const page = await open(ctx, `/book?${new URLSearchParams({ ...TRIP, to_text: "LaGuardia (LGA)", to_id: "lga" })}`);
    await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "options" && /Reference: /.test(decodeURIComponent(document.getElementById("q-wa").getAttribute("href") || "")));
    const before = ctx.api.length;
    await bags(page, 2, 3, 1);
    const read = (id) => page.evaluate((i) => decodeURIComponent(document.getElementById(i).getAttribute("href").split(/[?&](?:text|body)=/)[1]), id);
    await page.waitForFunction(() => /\nPassengers: 2\nLarge suitcase: 2\nMedium suitcase: 1\nSmall suitcase or hand carry: 3\n/.test(decodeURIComponent(document.getElementById("q-wa").getAttribute("href"))));
    for (const id of ["q-wa", "q-mail"]) {
      const text = await read(id);
      assert.ok(/^Hi NYC LUX RIDE, I would like to book this trip\.\nReference: \d{8}\n/.test(text) && text.includes("\nPassengers: 2\nLarge suitcase: 2\nMedium suitcase: 1\nSmall suitcase or hand carry: 3\nVehicle: ") && text.split("Large suitcase").length === 2 && text.split("Medium suitcase").length === 2, `${id}: ${text}`);
    }
    await bags(page, 0, 0);
    await page.waitForFunction(() => !/suitcase/.test(decodeURIComponent(document.getElementById("q-wa").getAttribute("href"))));
    assert.ok((await read("q-mail")).includes("\nPassengers: 2\nVehicle: "));
    assert.ok(ctx.api.length >= before);
    assert.deepEqual(page.errors, []);
  });
  await check("BG9 the homepage form hands its bag counts to the booking page", async () => {
    const page = await open(ctx, "/");
    await page.evaluate(() => { for (const [k, v] of [["large", "2"], ["medium", "4"], ["small", "3"]]) { const s = document.getElementById(`bk-bags-${k}`); s.value = v; } });
    const href = await page.evaluate(() => "/book?" + new URLSearchParams({ ...Object.fromEntries(new FormData(document.getElementById("book-form"))) }));
    assert.ok(/large_bags=2/.test(href) && /medium_bags=4/.test(href) && /small_bags=3/.test(href), href);
    assert.deepEqual(page.errors, []);
  });
  await ctx.close();
}

for (const [width, height] of [[390, 844], [1440, 900]]) {
  const ctx = await context({ width, height });
  await check(`BG30 ${width}: the bags follow the owner's luggage chart: a Business SUV takes 2 large and 2 medium suitcases or 4 medium and 2 small but not 3 large and 3 small, an Executive Sedan takes 2 medium and 2 small but not 1 large and 3 small, the sheet links the chart in the FAQ in a new tab, and the FAQ lists every row, one row a line, with the three sizes`, async () => {
    const page = await open(ctx, `/book?${new URLSearchParams(TRIP)}`);
    await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
    await quiet(page);
    await openBags(page);
    assert.deepEqual(await page.evaluate(() => { const a = document.querySelector("#bk-bags-h a"); return [a.textContent, a.getAttribute("href"), a.target, a.rel, a.offsetHeight > 0]; }), ["See what fits in each car (opens in a new tab)", "/faq#q-passengers-and-bags", "_blank", "noopener", true]);
    const [faq] = await Promise.all([ctx.waitForEvent("page"), page.click("#bk-bags-h a")]);
    await faq.waitForLoadState("load");
    assert.equal(new URL(faq.url()).pathname + new URL(faq.url()).hash, "/faq#q-passengers-and-bags");
    const answer = (await faq.textContent("#q-passengers-and-bags .acc__body")).replace(/\s+/g, " ").trim();
    for (const part of ["with 2 large and 1 small bag, or 1 large, 1 medium and 1 small, or 2 medium and 2 small, or 4 small.", "with 3 large and 2 small bags, or 2 large, 1 medium and 2 small, or 2 large and 2 medium, or 1 large, 3 medium and 1 small, or 4 medium and 2 small, or 6 small.", "with 10 large and 2 small bags, or one small bag per seat, so 14 small.", "30 x 20 x 12 inches", "26 x 18 x 10", "22 x 14 x 9"]) assert.ok(answer.includes(part), `${part} in ${answer}`);
    await faq.waitForFunction(() => document.getElementById("q-passengers-and-bags").open);
    const lines = await faq.evaluate(() => [...document.querySelectorAll("#q-passengers-and-bags .acc__body > ul")].map((ul) => [...ul.children].map((li) => [li.textContent, Math.round(li.getBoundingClientRect().top), li.getBoundingClientRect().width > 0])));
    assert.deepEqual(lines.map((list) => list.map(([text]) => text)), [["2 large and 1 small bag, or", "1 large, 1 medium and 1 small, or", "2 medium and 2 small, or", "4 small."], ["3 large and 2 small bags, or", "2 large, 1 medium and 2 small, or", "2 large and 2 medium, or", "1 large, 3 medium and 1 small, or", "4 medium and 2 small, or", "6 small."], ["10 large and 2 small bags, or", "one small bag per seat, so 14 small."]]);
    for (const list of lines) assert.ok(list.every(([, top, shown], i) => shown && (!i || top > list[i - 1][1])), `each row on its own line: ${JSON.stringify(list)}`);
    await faq.close();
    await page.click("#bk-xr-bags-d .bk-xr__done");
    await pick(page, "suv");
    await quiet(page);
    for (const [large, small, medium, off] of [[2, 0, 2, false], [0, 2, 4, false], [3, 2, 0, false], [3, 3, 0, true], [2, 1, 2, true]]) {
      await bags(page, large, small, medium);
      await quiet(page);
      assert.equal((await offCards(page)).includes("suv"), off, `Business SUV ${large} large ${medium} medium ${small} small`);
      assert.equal(await figOf(page, "suv") === OFF, off);
      if (!off) assert.equal(await figOf(page, "suv"), cash(START), "the bags change no price");
    }
    await bags(page, 0, 0);
    await quiet(page);
    await pick(page, "sedan");
    await quiet(page);
    for (const [large, small, medium, off] of [[0, 2, 2, false], [1, 1, 1, false], [0, 4, 0, false], [1, 3, 0, true], [0, 3, 2, true]]) {
      await bags(page, large, small, medium);
      await quiet(page);
      assert.equal((await offCards(page)).includes("sedan"), off, `Executive Sedan ${large} large ${medium} medium ${small} small`);
      assert.equal(await noteShown(page), off);
    }
    assert.deepEqual(page.errors, []);
    await page.close();
  });
  await check(`BG19 ${width}: the owner's booking, 6 passengers with 1 child seat and 2 large, 3 medium and 3 small bags, leaves only the Presidential and the Executive Luxury Sprinter bookable: the SUVs, the Jet Sprinter and the Limo Sprinters say Too many bags for this car, the cars say Seats 3, the fix picks the Executive Luxury Sprinter at its JFK total plus the seat, and it pays`, async () => {
    const page = await open(ctx, `/book?${new URLSearchParams({ ...TRIP, passengers: "6", infant_seats: "1", large_bags: "2", medium_bags: "3", small_bags: "3" })}`);
    await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
    await quiet(page);
    await page.evaluate(() => { const s = document.getElementById("bk-k-infant"); s.value = "1"; s.dispatchEvent(new Event("change", { bubbles: true })); });
    await quiet(page);
    assert.deepEqual([await page.inputValue("#bk-pax"), await page.inputValue("#bk-k-infant"), ...(await counts(page)).map(([v]) => v)], ["6", "1", "2", "3", "3"]);
    assert.deepEqual(await page.$$eval(".bk-card__price .bk-fig", (o) => o.map((x) => x.textContent)).then((t) => t.filter((_, i) => i < 6 || i === 9)), [OFF, OFF, OFF, "Seats 3", "Seats 3", "Seats 3", cash(AIRPORT_TOTALS["sprinter-executive"].jfk + CHILD_SEAT_CENTS)]);
    assert.deepEqual((await offCards(page)).filter((card) => card.startsWith("sprinter")), Object.keys(FEW_BAGS));
    assert.deepEqual([await page.isVisible("#price"), await page.isVisible("#q-too-many-bags"), await page.textContent("#bk-bagfit")], [false, true, NOTE]);
    await page.click("#q-fix");
    await quiet(page);
    await boxed(page);
    assert.deepEqual([await page.evaluate(() => document.querySelector("[name=class]:checked").dataset.v), await page.evaluate(() => document.getElementById("price-total").firstChild.textContent), await noteShown(page)], ["sprinter-executive", cash(AIRPORT_TOTALS["sprinter-executive"].jfk + CHILD_SEAT_CENTS), false]);
    await page.click("#bk-next");
    await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
    for (const [k, v] of Object.entries(ME)) await page.fill(`#bk-${k}`, v);
    const [post] = await Promise.all([page.waitForRequest((r) => r.url().endsWith("/api/book") && JSON.parse(r.postData() || "{}").action === "pay"), page.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/), payTip(page)]);
    const sent = JSON.parse(post.postData());
    assert.deepEqual([sent.class, sent.passengers, sent.large_bags, sent.medium_bags, sent.small_bags], ["sprinter", "6", "2", "3", "3"]);
    assert.deepEqual(page.errors, []);
  });
  await check(`BG21 ${width}: a group in the Jet Sprinter with one bag more than its 3 loses its price and gets the note under the card, and the button picks the first car that seats the group and takes the bags: the Business SUV for 2 people with 4 medium bags, the Executive Luxury Sprinter for 7 people with 4 and for 8 with one small bag each`, async () => {
    for (const [passengers, counted, to, cents] of [["2", [0, 0, 4], "suv", AIRPORT_TOTALS.suv.jfk], ["7", [4, 0, 0], "sprinter-executive", AIRPORT_TOTALS["sprinter-executive"].jfk], ["8", [0, 8, 0], "sprinter-executive", AIRPORT_TOTALS["sprinter-executive"].jfk]]) {
      const page = await open(ctx, `/book?${new URLSearchParams({ ...TRIP, passengers })}`);
      await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
      await quiet(page);
      await pick(page, "sprinter-luxury-jet");
      await quiet(page);
      await bags(page, 1, 1, 1);
      await quiet(page);
      await boxed(page);
      assert.deepEqual([await noteShown(page), await page.isVisible("#bk-next")], [false, true], `${passengers}: 3 bags fit`);
      await bags(page, ...counted);
      await quiet(page);
      const chosen = () => page.evaluate(() => { const c = document.querySelector("[name=class]:checked"); return c.dataset.v || c.value; });
      assert.deepEqual([await chosen(), await figOf(page, "sprinter-luxury-jet"), await page.textContent("#bk-bagfit"), await noteShown(page), await page.isVisible("#price"), await page.isVisible("#bk-next")], ["sprinter-luxury-jet", OFF, NOTE, true, false, false], passengers);
      await page.click("#q-fix");
      await quiet(page);
      await boxed(page);
      assert.deepEqual([await chosen(), await page.evaluate(() => document.getElementById("price-total").firstChild.textContent), await noteShown(page)], [to, cash(cents), false], passengers);
      assert.deepEqual(page.errors, []);
      await page.close();
    }
  });
  await check(`BG20 ${width}: with too many bags for the chosen car and a bigger car that takes them, Choose a bigger car is the gold button ${width < 1024 ? "in the bar and " : ""}in the panel with no Email or WhatsApp buttons, the block says Too many bags for this car with no request steps, and the fix picks the car that takes them at its total with Continue: the owner's 6 passengers go to the Executive Luxury Sprinter, First Class with 1 large and 2 medium suitcases to the Business SUV, and First Class comes back at its total once its bags fit again`, async () => {
    const state = (page) => page.evaluate(() => {
      const shown = (id) => { const e = document.getElementById(id); return e.checkVisibility() && e.getBoundingClientRect().height > 0; };
      const [fix, alt] = ["bk-fix", "q-mail"].map((id) => document.getElementById(id).getBoundingClientRect());
      return { bar: document.getElementById("bk-bar-fix").textContent, barFix: shown("bk-bar-fix"), barMail: shown("bk-bar-mail"), go: document.getElementById("bk-fix").textContent, goFix: shown("bk-fix"), gold: !document.getElementById("bk-fix").classList.contains("btn--ghost"), above: alt.height === 0 || fix.bottom <= alt.top, outline: ["q-mail", "q-wa"].map((id) => shown(id) && document.getElementById(id).classList.contains("btn--ghost")), heading: document.querySelector("#q-too-many-bags h3").textContent, text: document.querySelector("#q-too-many-bags p").textContent, steps: shown("q-body") };
    });
    const want = { bar: "Choose a bigger car", barFix: width < 1024, barMail: false, go: "Choose a bigger car", goFix: true, gold: true, above: true, outline: [false, false], heading: OFF, text: REASONS["too-many-bags"].text, steps: false };
    const fixed = async (page, cls, cents) => {
      await quiet(page);
      await boxed(page);
      const s = await page.evaluate(() => [document.querySelector("[name=class]:checked").dataset.v || document.querySelector("[name=class]:checked").value, document.getElementById("price-total").firstChild.textContent, document.getElementById("bk-fix").hidden, document.getElementById("bk-bar").classList.contains("is-f")]);
      assert.deepEqual([...s, (await page.isVisible("#bk-bar-go")) || (await page.isVisible("#bk-next"))], [cls, cash(cents), true, false, true], `the fix picks ${cls}`);
    };
    const owner = await open(ctx, `/book?${new URLSearchParams({ ...TRIP, passengers: "6", infant_seats: "1", large_bags: "2", medium_bags: "3", small_bags: "3", class: "suv" })}`);
    await owner.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
    await quiet(owner);
    await owner.evaluate(() => { const s = document.getElementById("bk-k-infant"); s.value = "1"; s.dispatchEvent(new Event("change", { bubbles: true })); });
    await quiet(owner);
    const sprinter = AIRPORT_TOTALS["sprinter-executive"].jfk + CHILD_SEAT_CENTS;
    assert.equal(cash(sprinter), "$470.00");
    for (const button of width < 1024 ? ["#bk-bar-fix", "#bk-fix"] : ["#bk-fix"]) {
      await pick(owner, "suv");
      await quiet(owner);
      await owner.evaluate(() => scrollTo(0, 0));
      await owner.waitForTimeout(300);
      assert.deepEqual(await state(owner), want, `the owner's bags, ${button}`);
      await owner.click(button);
      await fixed(owner, "sprinter-executive", sprinter);
    }
    assert.deepEqual(owner.errors, []);
    const first = await open(ctx, `/book?${new URLSearchParams({ ...TRIP, large_bags: "1", medium_bags: "2" })}`);
    await first.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
    await quiet(first);
    await pick(first, "first");
    await quiet(first);
    await first.evaluate(() => scrollTo(0, 0));
    await first.waitForTimeout(300);
    assert.deepEqual(await first.evaluate(() => document.querySelector("[name=class]:checked").value), "first");
    assert.deepEqual(await state(first), want, "First Class with 1 large and 2 medium suitcases");
    await first.click(width < 1024 ? "#bk-bar-fix" : "#bk-fix");
    await fixed(first, "suv", START);
    await first.evaluate(() => { const s = document.querySelector("[name=medium_bags]"); s.value = "0"; s.dispatchEvent(new Event("change", { bubbles: true })); });
    await fixed(first, "first", FIRST);
    assert.deepEqual(first.errors, []);
  });
  await ctx.close();
}

{
  const ctx = await context({ width: 390, height: 844 }, { javaScriptEnabled: false });
  await check("BG10 without JavaScript the three bag selects show with their labels and 0 chosen, level at the bottom, the note never shows, a booking posts the three counts, a car that cannot take them lands on the too many bags block, and /book#e-bags shows the bags message", async () => {
    const page = await open(ctx, "/book");
    assert.deepEqual(await page.evaluate(() => ["large", "medium", "small"].map((k) => { const s = document.getElementById(`bk-bags-${k}`); return [s.offsetHeight > 0, s.value, s.labels[0].textContent]; })), [[true, "0", "Large suitcase"], [true, "0", "Medium suitcase"], [true, "0", "Small suitcase or hand carry"]]);
    const bottoms = await page.evaluate(() => ["large", "medium", "small"].map((k) => Math.round(document.getElementById(`bk-bags-${k}`).getBoundingClientRect().bottom)));
    assert.ok(bottoms.every((b) => b === bottoms[0]), `the selects line up: ${bottoms}`);
    assert.equal(await page.evaluate(() => document.getElementById("bk-bagfit").offsetHeight), 0);
    await page.goto(`${P.base}/book#e-bags`, { waitUntil: "load" });
    assert.deepEqual(await page.evaluate(() => { const e = document.getElementById("e-bags"); return [e.offsetHeight > 0, e.textContent]; }), [true, ERRORS.bags.text]);
    const res = await page.request.post(`${P.base}/api/book`, { form: { ...TRIP, action: "", large_bags: "2", medium_bags: "1", small_bags: "2", class: "suv", rider: "me", ...ME, reach: "phone", tip: "0", nonce: "nonce-bags-nojs-00000001" }, headers: { accept: "text/html", origin: P.base }, maxRedirects: 0 });
    assert.equal(res.status(), 303);
    assert.match(res.headers().location, /^\/booking-confirmed\?session_id=cs_mock_/);
    const over = await page.request.post(`${P.base}/api/book`, { form: { ...TRIP, action: "", passengers: "6", infant_seats: "1", large_bags: "2", medium_bags: "3", small_bags: "3", class: "suv", rider: "me", ...ME, reach: "phone", tip: "0", nonce: "nonce-bags-nojs-00000002" }, headers: { accept: "text/html", origin: P.base }, maxRedirects: 0 });
    assert.deepEqual([over.status(), over.headers().location], [303, "/book#q-too-many-bags"], "the owner's bags in a Business SUV are refused before Stripe");
    await page.goto(`${P.base}/book#q-too-many-bags`, { waitUntil: "load" });
    assert.deepEqual(await page.evaluate(() => { const q = document.getElementById("q-too-many-bags"); return [q.offsetHeight > 0, q.querySelector("p").textContent]; }), [true, REASONS["too-many-bags"].text]);
    const van = await page.request.post(`${P.base}/api/book`, { form: { ...TRIP, action: "", passengers: "6", infant_seats: "1", large_bags: "2", medium_bags: "3", small_bags: "3", class: "sprinter", rider: "me", ...ME, reach: "phone", tip: "0", nonce: "nonce-bags-nojs-00000003" }, headers: { accept: "text/html", origin: P.base }, maxRedirects: 0 });
    assert.match(van.headers().location, /^\/booking-confirmed\?session_id=cs_mock_/, "the Luxury Sprinter takes them and pays");
    const bad = await page.request.post(`${P.base}/api/book`, { form: { ...TRIP, large_bags: "15", class: "suv" }, headers: { accept: "text/html", origin: P.base }, maxRedirects: 0 });
    assert.equal(bad.headers().location, "/book#e-bags");
    const badMedium = await page.request.post(`${P.base}/api/book`, { form: { ...TRIP, medium_bags: "15", class: "suv" }, headers: { accept: "text/html", origin: P.base }, maxRedirects: 0 });
    assert.equal(badMedium.headers().location, "/book#e-bags");
  });
  await ctx.close();
}

await browser.close();
if (failures) {
  console.error(`\n${failures} bags browser check(s) failed`);
  process.exit(1);
}
console.log("\nAll bags browser checks passed");
process.exit(0);
