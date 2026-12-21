import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import { createServer as netServer } from "node:net";
import { createServer } from "node:http";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const P = await import(pathToFileURL(join(ROOT, "api", "_prices.mjs")).href);
const ENV_KEYS = ["BOOK_MOCK", "PAYMENTS_ENABLED", "PAY_BLACKOUT_DATES", "STRIPE_SECRET_KEY", "VERCEL_ENV", "GOOGLE_MOCK", "FLIGHT_MOCK", "MAP_MOCK", "GOOGLE_MAPS_JS", "GOOGLE_MAPS_SERVER_KEY", "GOOGLE_MAPS_BROWSER_KEY", "GOOGLE_MAPS_SIGNING_SECRET", "PRICES_LIVE", "DISCOUNT_CODES", "SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY"];
const DATE = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + 3 * 864e5));
const ONE_URL = `/book?trip-type=one&pickup=JFK&dropoff=${encodeURIComponent("350 5th Ave, New York, NY 10118")}&date=${DATE}&time=12:40`;
const hourUrl = (hours) => `/book?trip-type=hour&pickup=JFK&hours=${hours}&date=${DATE}&time=12:40`;
const BOOK = { ...P.factoryBook(), "extra.seat": 2500, "extra.dog-small": 2200, "extra.dog-large": 5000, "extra.stop": 2500, "extra.meet": 3000, "extra.meet-sprinter": 9000, "hours.car": 4, "hours.sprinter": 5 };
assert.deepEqual(P.checkBook(BOOK), []);

let rpcCalls = 0;
const supabase = createServer((req, res) => {
  if (req.method === "POST" && req.url === "/rest/v1/rpc/price_book") {
    rpcCalls += 1;
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ version: 7, book: BOOK }));
    return;
  }
  res.writeHead(404, { "content-type": "application/json" });
  res.end("{}");
});
await new Promise((resolve) => supabase.listen(0, "127.0.0.1", resolve));
const SUPABASE_URL = `http://127.0.0.1:${supabase.address().port}`;
const OWNER_SPRINTERS = { ...P.factoryBook(), "nyc.sprinter-luxury-jet.jfk": 46000, "nyc.sprinter-executive.jfk": 56000, "hour.sprinter-luxury-jet": 16500, "hour.sprinter-executive": 18300 };
assert.deepEqual(P.checkBook(OWNER_SPRINTERS), []);
let ownerCalls = 0;
const ownerBase = createServer((req, res) => {
  ownerCalls += req.method === "POST" && req.url === "/rest/v1/rpc/price_book" ? 1 : 0;
  res.writeHead(req.url === "/rest/v1/rpc/price_book" ? 200 : 404, { "content-type": "application/json" });
  res.end(req.url === "/rest/v1/rpc/price_book" ? JSON.stringify({ version: 8, book: OWNER_SPRINTERS }) : "{}");
});
await new Promise((resolve) => ownerBase.listen(0, "127.0.0.1", resolve));

function freePort() {
  return new Promise((resolve) => {
    const s = netServer().listen(0, "127.0.0.1", () => {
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

const G = await serve({ BOOK_MOCK: "true", PAYMENTS_ENABLED: "true", GOOGLE_MOCK: "true", FLIGHT_MOCK: "true", PRICES_LIVE: "on", SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_browserBrowserBrowser00", SUPABASE_SECRET_KEY: "sb_secret_testbrowserBrowserBrowser00" });
const G2 = await serve({ BOOK_MOCK: "true", PAYMENTS_ENABLED: "true", GOOGLE_MOCK: "true", FLIGHT_MOCK: "true", PRICES_LIVE: "on", SUPABASE_URL: `http://127.0.0.1:${ownerBase.address().port}`, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_browserBrowserBrowser00", SUPABASE_SECRET_KEY: "sb_secret_testbrowserBrowserBrowser00" });
process.on("exit", () => [G, G2].forEach((s) => s.child.kill()));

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

async function open(browser, path, viewport, server = G) {
  const ctx = await browser.newContext({ viewport, reducedMotion: "reduce" });
  await ctx.route((url) => !url.href.startsWith(server.base), (route) => route.fulfill({ status: 204, body: "" }));
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/Failed to (load resource|preconnect)/.test(m.text()) && page.errors.push(m.text()));
  await page.goto(`${server.base}${path}`, { waitUntil: "load" });
  return page;
}

const settled = (page) => page.waitForFunction(() => !document.getElementById("price-total").getAttribute("aria-busy") && !document.getElementById("bk-wait").textContent.startsWith("Finding") && !document.querySelector(".bk-card__price .bk-sk"));
async function view(page) {
  await page.click("#bk-view");
  await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "options" && /\d/.test(document.getElementById("bk-p-suv").textContent));
  await settled(page);
  if (await page.isVisible("#bk-sx")) await page.click("#bk-sx");
}
async function pick(page, id) {
  await page.click(`label[for="bk-c-${id}"]`);
  await page.waitForFunction((v) => (document.querySelector("[name=class]:checked").dataset.v || document.querySelector("[name=class]:checked").value) === v, id);
  await settled(page);
}
const text = (page, id) => page.evaluate((i) => document.getElementById(i).textContent, id);
const hoursShown = (page) => page.evaluate(() => [...document.getElementById("bk-hours").options].filter((o) => !o.hidden && !o.disabled).map((o) => Number(o.value)));
const cents = (t) => Math.round(Number(String(t).replace(/[^\d.]/g, "")) * 100);
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const ENGINES = [["chromium", await chromium.launch()], ["webkit", await webkit.launch()]];

for (const [engine, browser] of ENGINES) {
  for (const width of [390, 1440]) {
    const viewport = { width, height: width === 390 ? 844 : 900 };

    await check(`PA1 ${engine} ${width}: a one-way trip shows the child seat, dog and inside pickup prices of the live book, for a car and for a Sprinter`, async () => {
      const p = await open(browser, ONE_URL, viewport);
      await view(p);
      await p.waitForFunction(() => document.getElementById("bk-kids-p").textContent === "$25.00 each");
      assert.equal(await text(p, "bk-pets-p"), "$22.00 small, $50.00 large");
      assert.equal(await text(p, "bk-meet-p"), "+$30.00");
      await pick(p, "sprinter-executive");
      await p.waitForFunction(() => document.getElementById("bk-meet-p").textContent === "+$90.00");
      await pick(p, "sedan");
      await p.waitForFunction(() => document.getElementById("bk-meet-p").textContent === "+$30.00");
      assert.equal(await sideways(p), 0);
      assert.deepEqual(p.errors, []);
      await p.context().close();
    });

    await check(`PA3 ${engine} ${width}: with the owner's Sprinter prices, where the Jet Sprinter costs less than the Executive Luxury Sprinter, 7 passengers move from the Business SUV to the cheapest priced car that seats them, one way and by the hour, also from 3 hours where no Sprinter has a price until the 4 hour minimum, by More passengers and by Show cars for 7`, async () => {
      const chosen = (p) => p.evaluate(() => document.querySelector("[name=class]:checked").dataset.v || document.querySelector("[name=class]:checked").value);
      for (const [path, total, hours] of [[ONE_URL, "$460.00", ""], [hourUrl(4), "$739.20", "4"], [hourUrl(3), "$739.20", "4"], [`${hourUrl(3)}&passengers=7`, "$739.20", "4"]]) {
        const p = await open(browser, path, viewport, G2);
        await view(p);
        assert.equal(await chosen(p), "suv", path);
        if (path.endsWith("&passengers=7")) {
          const fix = (await p.isVisible("#bk-fix")) ? "#bk-fix" : "#bk-bar-fix";
          assert.equal((await p.textContent(fix)).trim(), "Show cars for 7", path);
          await p.click(fix);
        } else for (let n = +(await p.inputValue("#bk-pax")); n < 7; n++) await p.click('#bk-pax-f [aria-label="More passengers"]');
        await p.waitForFunction(() => document.querySelector("[name=class]:checked").value === "sprinter");
        await p.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, total).catch(async () => assert.fail(`${path} ${await chosen(p)} ${await p.evaluate(() => (document.getElementById("price-total").firstChild || {}).textContent)}`));
        await settled(p);
        assert.equal(await chosen(p), "sprinter-luxury-jet", path);
        if (hours) assert.equal(await p.inputValue("#bk-hours"), hours, path);
        assert.match(await text(p, "bk-wait"), /^Changed to Jet Sprinter for 7 passengers\./, path);
        await p.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, total);
        const cards = await p.evaluate(() => ["sprinter-luxury-jet", "sprinter-executive"].map((v) => document.getElementById(`bk-p-${v}`).querySelector(".bk-fig").textContent));
        assert.ok(cents(cards[0]) < cents(cards[1]), `${path} ${cards.join(" ")}`);
        assert.equal(await sideways(p), 0);
        assert.deepEqual(p.errors, []);
        await p.context().close();
      }
    });

    await check(`PA2 ${engine} ${width}: by the hour, a 3 hour request moves to the 4 hour car minimum of the live book, a Sprinter card says 5 hours minimum, and choosing a Sprinter moves to 5 hours and hides the shorter options`, async () => {
      const p = await open(browser, hourUrl(3), viewport);
      await view(p);
      await p.waitForFunction(() => document.getElementById("bk-hours").value === "4" && /\$\d/.test(document.getElementById("bk-p-sedan").textContent));
      await settled(p);
      assert.match(await text(p, "bk-wait"), /^Changed to 4 hours, the minimum\./);
      assert.match(await text(p, "bk-p-sedan"), /\$\d/, "the car prices load for 4 hours");
      assert.deepEqual(await hoursShown(p), [4, 5, 6, 7, 8, 9, 10, 11, 12]);
      await p.waitForFunction(() => /5 hours minimum/.test(document.querySelector('label[for="bk-c-sprinter-executive"]').textContent));
      await pick(p, "sprinter-executive");
      await p.waitForFunction(() => document.getElementById("bk-hours").value === "5");
      await settled(p);
      assert.match(await text(p, "bk-wait"), /^Changed to 5 hours, the Sprinter minimum\./);
      assert.deepEqual(await hoursShown(p), [5, 6, 7, 8, 9, 10, 11, 12]);
      await pick(p, "sedan");
      assert.deepEqual(await hoursShown(p), [4, 5, 6, 7, 8, 9, 10, 11, 12]);
      assert.equal(await sideways(p), 0);
      assert.deepEqual(p.errors, []);
      await p.context().close();
    });
  }
}

for (const [, browser] of ENGINES) await browser.close();
G.child.kill();
G2.child.kill();
supabase.close();
ownerBase.close();
if (!(rpcCalls > 0 && ownerCalls > 0)) {
  failures++;
  console.error("  FAIL the dev server never read the price book");
}
if (failures) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log("\nAll checks passed");
