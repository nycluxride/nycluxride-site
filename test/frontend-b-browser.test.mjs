import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import assert from "node:assert/strict";
import { chromium } from "playwright";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const ENV_KEYS = ["BOOK_MOCK", "PAYMENTS_ENABLED", "DISCOUNT_CODES", "STRIPE_SECRET_KEY", "VERCEL_ENV", "GOOGLE_MOCK", "FLIGHT_MOCK", "MAP_MOCK", "GOOGLE_MAPS_JS", "GOOGLE_MAPS_SERVER_KEY", "GOOGLE_MAPS_BROWSER_KEY", "GOOGLE_MAPS_SIGNING_SECRET"];
const DATE = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + 5 * 864e5));
const TRIP = `/book?trip-type=one&pickup=JFK&dropoff=${encodeURIComponent("350 5th Ave, New York, NY 10118")}&date=${DATE}&time=12:40`;
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true };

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
      if ((await fetch(`${base}/robots.txt`)).ok) return { base, child };
    } catch {}
    await new Promise((r) => setTimeout(r, 50));
  }
  child.kill();
  throw new Error(`dev server did not start\n${log}`);
}

const P = await serve({ BOOK_MOCK: "true", PAYMENTS_ENABLED: "true", GOOGLE_MOCK: "true", FLIGHT_MOCK: "true", DISCOUNT_CODES: "on" });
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
    console.error(`  FAIL ${name}\n       ${String(err.message).split("\n").slice(0, 12).join("\n       ")}`);
  }
}

const browser = await chromium.launch();

async function open(path, options = {}, block) {
  const ctx = await browser.newContext({ reducedMotion: "reduce", locale: "en-US", timezoneId: "America/New_York", ...options });
  await ctx.route((url) => !url.href.startsWith(P.base) || (block && block.test(url.pathname)), (route) => route.fulfill({ status: block && route.request().url().startsWith(P.base) ? 404 : 204, body: "" }));
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  await page.goto(`${P.base}${path}`, { waitUntil: "load" });
  await page.waitForTimeout(300);
  return page;
}
const settled = (page) => page.waitForFunction(() => !document.getElementById("price-total").getAttribute("aria-busy") && !document.getElementById("bk-wait").textContent.startsWith("Finding") && !document.querySelector(".bk-card__price .bk-sk"), null, { timeout: 15000 });
async function options(page) {
  await page.click("#bk-view");
  await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
  await settled(page);
}
async function details(page) {
  await page.click("#bk-next");
  await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
  await page.waitForTimeout(300);
}
const opened = (page) => page.evaluate(() => [!document.getElementById("bk-cal").hidden, !document.getElementById("bk-tm").hidden]);

for (const path of ["/book", "/", "/locations/jfk-airport"]) {
  await check(`FB1 ${path} at 390: a tap on the Date label opens the calendar and a tap on the Pickup time label opens the time list, and each label names its picker button`, async () => {
    const page = await open(path, PHONE);
    await page.waitForFunction(() => document.getElementById("bk-date-btn").offsetParent);
    assert.deepEqual(await page.evaluate(() => ["date", "time", "rdate", "rtime"].map((k) => document.getElementById(`bk-${k}-l`).htmlFor)), ["bk-date-btn", "bk-time-btn", "bk-rdate-btn", "bk-rtime-btn"]);
    await page.locator("#bk-date-l").scrollIntoViewIfNeeded();
    await page.tap("#bk-date-l");
    await page.waitForFunction(() => !document.getElementById("bk-cal").hidden);
    assert.deepEqual(await opened(page), [true, false]);
    await page.keyboard.press("Escape");
    await page.tap("#bk-time-l");
    await page.waitForFunction(() => !document.getElementById("bk-tm").hidden);
    assert.deepEqual(await opened(page), [false, true]);
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });
}

await check("FB2 when pay2.js does not load, the labels go back to the native date input and time select once the form falls back to them", async () => {
  const page = await open("/book", PHONE, /\/assets\/pay2\./);
  await page.waitForFunction(() => document.getElementById("book-form").classList.contains("bk-p2off"), null, { timeout: 8000 });
  assert.deepEqual(await page.evaluate(() => ["date", "time", "rdate", "rtime"].map((k) => document.getElementById(`bk-${k}-l`).htmlFor)), ["bk-date", "bk-time", "bk-rdate", "bk-rtime"]);
  await page.context().close();
});

await check("FB3 Your trip lists 1 child seat and 1 small dog with Change buttons, and Change on Child seats goes back to the cars with the child seat sheet open", async () => {
  const page = await open(TRIP, PHONE);
  await options(page);
  await page.click('#bk-pax-f [aria-label="More passengers"]');
  for (const k of ["kids", "pets"]) {
    await page.click(`#bk-xr-${k}-b`);
    await page.click(`#bk-xr-${k}-d .bk-stepper button[aria-label^="More"]`);
    await page.keyboard.press("Escape");
  }
  await settled(page);
  await details(page);
  const rows = await page.$$eval("#bk-check-rows > div", (d) => d.map((x) => [x.querySelector("dt").textContent, x.querySelector("dd").textContent, (x.querySelector("button") || {}).textContent || ""]));
  assert.deepEqual(rows.slice(1, 4), [["Passengers", "2", "Change passengers"], ["Child seats", "1 child seat", "Change child seats"], ["Dogs", "1 small dog", "Change dogs"]]);
  await page.click('#bk-check-rows button[data-c="child_seats"]');
  await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "options" && document.getElementById("bk-xr-kids-d").open);
  assert.ok(await page.evaluate(() => document.getElementById("bk-xr-kids-d").contains(document.activeElement)), "focus lands in the child seat sheet");
  assert.deepEqual(page.errors, []);
  await page.context().close();
});

await check("FB4 a code that is not valid offers Clear, never Remove code, and Clear empties the field", async () => {
  const page = await open(TRIP, PHONE);
  await options(page);
  await page.evaluate(() => document.getElementById("bk-code-add").scrollIntoView({ block: "center" }));
  await page.click("#bk-code-add");
  await page.fill("#bk-code-t", "NOPE99");
  await page.click("#bk-code-go");
  await page.waitForFunction(() => !document.getElementById("bk-code-x").hidden);
  assert.equal(await page.textContent("#bk-code-x"), "Clear");
  await page.click("#bk-code-x");
  assert.deepEqual([await page.inputValue("#bk-code-t"), await page.isHidden("#bk-code-x")], ["", true]);
  await page.context().close();
});

await check("FB5 details at 390: after Book and pay shows the three errors, a fixed field gives its error space back once it is left", async () => {
  const page = await open(TRIP, PHONE);
  await options(page);
  await details(page);
  const pitch = () => page.evaluate(() => { const t = ["bk-name", "bk-email", "bk-phone"].map((id) => document.getElementById(id).closest(".field").getBoundingClientRect().top); return [Math.round(t[1] - t[0]), Math.round(t[2] - t[1])]; });
  const before = await pitch();
  await page.click("#bk-submit");
  await page.waitForTimeout(700);
  await page.fill("#bk-name", "Ana Lopez");
  const typing = await pitch();
  assert.ok(typing[0] > before[0], `the slot stays while the field has focus: ${typing}`);
  await page.press("#bk-name", "Tab");
  await page.waitForTimeout(200);
  const after = await pitch();
  assert.equal(after[0], before[0], `the name field is back to its normal spacing: ${before} -> ${after}`);
  await page.context().close();
});

for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
  await check(`FB6 ${viewport.width}: past six passengers the Sprinters lead the car list, the chosen Executive Luxury Sprinter is in view and focus stays on More passengers, and back at six the list returns to its order`, async () => {
    const page = await open(TRIP, viewport.width < 600 ? PHONE : { viewport });
    await options(page);
    const more = '#bk-pax-f [aria-label="More passengers"]';
    for (let i = 0; i < 6; i++) await page.click(more);
    await settled(page);
    const s = await page.evaluate(() => {
      const y = (id) => document.querySelector(`label[for="${id}"]`).getBoundingClientRect().top;
      const c = document.querySelector("[name=class]:checked"), r = c.parentNode.getBoundingClientRect(), bar = document.getElementById("bk-bar").getBoundingClientRect();
      return { big: document.getElementById("bk-cards").classList.contains("is-big"), first: y("bk-c-sprinter-executive") < y("bk-c-suv"), chosen: c.dataset.v, inView: r.top >= 0 && r.bottom <= (bar.top > 0 ? bar.top : innerHeight), focus: document.activeElement.getAttribute("aria-label") };
    });
    assert.deepEqual(s, { big: true, first: true, chosen: "sprinter-executive", inView: true, focus: "More passengers" });
    await page.click('#bk-pax-f [aria-label="Fewer passengers"]');
    assert.equal(await page.evaluate(() => document.getElementById("bk-cards").classList.contains("is-big")), false);
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });
}

await check("FB7 with JavaScript the Business SUV model picker is labelled Model", async () => {
  const page = await open("/book", PHONE);
  await page.click("label[for=bk-hour]");
  await page.waitForFunction(() => document.getElementById("bk-hour").checked);
  assert.equal((await page.textContent('label[for="bk-vehicle"]')).trim().split(" ")[0], "Model");
  await page.context().close();
});

await browser.close();
if (failures) {
  console.error(`\n${failures} frontend B browser check(s) failed`);
  process.exit(1);
}
console.log("\nAll frontend B browser checks passed");
process.exit(0);
