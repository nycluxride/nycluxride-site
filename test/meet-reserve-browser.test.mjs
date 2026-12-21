import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const { VEHICLES, CLASSES, MEET_AND_GREET, MEET_AND_GREET_SPRINTER } = await import(pathToFileURL(join(ROOT, "api", "_rates.mjs")).href);
const ENV_KEYS = ["BOOK_MOCK", "PAYMENTS_ENABLED", "PAY_BLACKOUT_DATES", "STRIPE_SECRET_KEY", "VERCEL_ENV", "GOOGLE_MOCK", "FLIGHT_MOCK", "MAP_MOCK", "GOOGLE_MAPS_JS", "GOOGLE_MAPS_SERVER_KEY", "GOOGLE_MAPS_BROWSER_KEY", "GOOGLE_MAPS_SIGNING_SECRET", "PRICES_LIVE", "DISCOUNT_CODES"];
const SPRINTERS = Object.keys(VEHICLES).filter((key) => VEHICLES[key].cls === "sprinter");
const OTHERS = Object.keys(CLASSES).filter((cls) => cls !== "sprinter");
const DATE = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + 3 * 864e5));
const ONE_URL = `/book?trip-type=one&pickup=JFK&dropoff=${encodeURIComponent("350 5th Ave, New York, NY 10118")}&date=${DATE}&time=12:40`;
const HOURLY_URL = `/book?trip-type=hour&pickup=JFK&hours=4&date=${DATE}&time=12:40`;
const cash = (c) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const VAN = `+${cash(MEET_AND_GREET_SPRINTER)}`;
const CAR = `+${cash(MEET_AND_GREET)}`;
const OFFER = /reserve|without paying/i;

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

const G = await serve({ BOOK_MOCK: "true", PAYMENTS_ENABLED: "true", GOOGLE_MOCK: "true", FLIGHT_MOCK: "true" });
process.on("exit", () => G.child.kill());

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

async function open(browser, path, viewport, js = true) {
  const ctx = await browser.newContext({ viewport, reducedMotion: "reduce", javaScriptEnabled: js });
  await ctx.route((url) => !url.href.startsWith(G.base), (route) => route.fulfill({ status: 204, body: "" }));
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/Failed to (load resource|preconnect)/.test(m.text()) && page.errors.push(m.text()));
  page.on("response", (r) => r.url().startsWith(G.base) && !r.url().includes("/api/") && r.status() >= 400 && page.errors.push(`${r.status()} ${r.url()}`));
  await page.goto(`${G.base}${path}`, { waitUntil: "load" });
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
  await page.waitForFunction((v) => (document.querySelector("[name=class]:checked").dataset.v || document.querySelector("[name=class]:checked").value) === v && !document.getElementById("price").hidden && /\d/.test(document.getElementById("price-total").textContent), id);
  await settled(page);
}
const meetPrice = (page, want) => page.waitForFunction((t) => document.getElementById("bk-meet-p").textContent === t, want, { timeout: 5000 }).then(() => page.evaluate(() => [document.getElementById("bk-meet-p").checkVisibility(), document.getElementById("bk-meet-p").textContent]));
const lines = (page) => page.evaluate(() => [...document.querySelectorAll("#price-lines tr:not(.bk-hint)")].map((tr) => [tr.cells[0].textContent, tr.cells[1].textContent]));
const total = (page) => page.evaluate(() => (document.getElementById("price-total").firstChild || {}).textContent);
const money = (t) => Math.round(Number(String(t).replace(/[$,]/g, "")) * 100);
const metLine = async (page, want) => {
  await page.waitForFunction((t) => [...document.querySelectorAll("#price-lines tr:not(.bk-hint)")].some((tr) => tr.cells[0].textContent === "Meet and greet" && tr.cells[1].textContent === t), want, { timeout: 5000 });
  await settled(page);
  return (await lines(page)).filter(([l]) => l === "Meet and greet");
};
const contact = (page) => page.evaluate(() => ["q-mail", "q-wa"].map((id) => { const e = document.getElementById(id), on = e.checkVisibility() && e.getBoundingClientRect().height > 0; return [on, on ? e.innerText.trim() : ""]; }));
const offerShown = (page) => page.evaluate((re) => new RegExp(re, "i").test(document.getElementById("book-form").innerText), OFFER.source);
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const ENGINES = [["chromium", await chromium.launch()], ["webkit", await webkit.launch()]];

for (const [engine, browser] of ENGINES) {
  for (const width of [390, 1440]) {
    const viewport = { width, height: width === 390 ? 844 : 900 };

    await check(`M1 ${engine} ${width}: from JFK the Inside pickup row reads ${VAN} for each of the six Sprinters and ${CAR} for every other car, and follows each switch of car`, async () => {
      const p = await open(browser, ONE_URL, viewport);
      await view(p);
      assert.deepEqual(await meetPrice(p, CAR), [true, CAR], "the Business SUV first");
      for (const v of SPRINTERS) {
        await pick(p, v);
        assert.deepEqual(await meetPrice(p, VAN), [true, VAN], v);
        await pick(p, OTHERS[SPRINTERS.indexOf(v) % OTHERS.length]);
        assert.deepEqual(await meetPrice(p, CAR), [true, CAR], `${OTHERS[SPRINTERS.indexOf(v) % OTHERS.length]} after ${v}`);
      }
      assert.equal(await sideways(p), 0);
      assert.deepEqual(p.errors, []);
      await p.context().close();
    });

    await check(`M2 ${engine} ${width}: with Inside pickup chosen the price box adds one Meet and greet line of ${cash(MEET_AND_GREET_SPRINTER)} in a Sprinter and ${cash(MEET_AND_GREET)} in a Business SUV, and the total moves by that amount, one way and by the hour from JFK`, async () => {
      for (const url of [ONE_URL, HOURLY_URL]) {
        const p = await open(browser, url, viewport);
        await view(p);
        await pick(p, "sprinter-limo");
        const bare = money(await total(p));
        await p.click('label[for="bk-meet"]');
        assert.deepEqual(await metLine(p, cash(MEET_AND_GREET_SPRINTER)), [["Meet and greet", cash(MEET_AND_GREET_SPRINTER)]], `${url} Limo Sprinter`);
        assert.equal(money(await total(p)) - bare, MEET_AND_GREET_SPRINTER, `${url} Sprinter total`);
        assert.deepEqual(await meetPrice(p, VAN), [true, VAN]);
        await pick(p, "suv");
        assert.deepEqual(await metLine(p, cash(MEET_AND_GREET)), [["Meet and greet", cash(MEET_AND_GREET)]], `${url} Business SUV`);
        assert.deepEqual(await meetPrice(p, CAR), [true, CAR]);
        await p.click('label[for="bk-meet-no"]');
        await p.waitForFunction(() => ![...document.querySelectorAll("#price-lines tr")].some((tr) => tr.cells[0].textContent === "Meet and greet"));
        await settled(p);
        await pick(p, "sprinter-executive");
        assert.deepEqual(await meetPrice(p, VAN), [true, VAN], `${url} the price shows before Inside pickup is chosen`);
        assert.deepEqual(p.errors, []);
        await p.context().close();
      }
    });

    await check(`M3 ${engine} ${width}: the vehicle step and the pay step show no Or reserve without paying now line and no Email or WhatsApp buttons under Continue and Book and pay online, and a paid Presidential Sprinter with Inside pickup shows the ${cash(MEET_AND_GREET_SPRINTER)} line and the same total on the confirmation`, async () => {
      const p = await open(browser, ONE_URL, viewport);
      await view(p);
      await pick(p, "sprinter-presidential");
      await p.click('label[for="bk-meet"]');
      await metLine(p, cash(MEET_AND_GREET_SPRINTER));
      assert.deepEqual([await contact(p), await offerShown(p), await p.isVisible("#bk-next")], [[[false, ""], [false, ""]], false, true], "vehicle step");
      const shown = await total(p);
      await p.click("#bk-next");
      await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
      for (const [k, v] of Object.entries({ name: "Ana Lopez", email: "ana.lopez@example.com", phone: "+1 212 555 0100" })) await p.fill(`#bk-${k}`, v);
      await settled(p);
      assert.deepEqual([await contact(p), await offerShown(p), await p.isVisible("#bk-submit"), await p.textContent("#bk-submit")], [[[false, ""], [false, ""]], false, true, "Book and pay online"], "pay step");
      assert.deepEqual((await lines(p)).filter(([l]) => l === "Meet and greet"), [["Meet and greet", cash(MEET_AND_GREET_SPRINTER)]], "pay step line");
      assert.equal(await sideways(p), 0);
      await Promise.all([p.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/), payTip(p)]);
      await p.waitForFunction(() => /\d/.test(document.getElementById("cf-total").textContent) && document.querySelectorAll("#cf-lines tr").length > 1, null, { timeout: 15000 });
      const cf = await p.evaluate(() => [[...document.querySelectorAll("#cf-lines tr")].map((tr) => [tr.cells[0].textContent, tr.cells[1].textContent]).filter(([l]) => l === "Meet and greet"), document.getElementById("cf-total").textContent]);
      assert.deepEqual(cf, [[["Meet and greet", cash(MEET_AND_GREET_SPRINTER)]], shown], "confirmation");
      assert.deepEqual(p.errors, []);
      await p.context().close();
    });

    await check(`M4 ${engine} ${width}: Email us and WhatsApp us show, as the main buttons, only for a trip the site cannot book online, here more bags than any car takes, and leave again once the bags fit`, async () => {
      const p = await open(browser, ONE_URL, viewport);
      await view(p);
      assert.deepEqual(await contact(p), [[false, ""], [false, ""]], "a trip that can be paid online");
      await p.evaluate(() => { const s = document.getElementById("bk-bags-large"); s.value = "11"; s.dispatchEvent(new Event("change", { bubbles: true })); });
      await p.waitForFunction(() => document.getElementById("q-too-many-bags").classList.contains("is-on") && !document.getElementById("q-mail").classList.contains("btn--ghost"));
      assert.deepEqual(await contact(p), [[true, "Email us"], [true, "WhatsApp us"]], "more bags than any car takes");
      assert.equal(await offerShown(p), false);
      assert.equal(await sideways(p), 0);
      await p.evaluate(() => { const s = document.getElementById("bk-bags-large"); s.value = "2"; s.dispatchEvent(new Event("change", { bubbles: true })); });
      await p.waitForFunction(() => !document.getElementById("q-too-many-bags").classList.contains("is-on") && document.getElementById("q-mail").classList.contains("btn--ghost"));
      await settled(p);
      assert.deepEqual(await contact(p), [[false, ""], [false, ""]], "the bags fit again");
      assert.deepEqual(p.errors, []);
      await p.context().close();
    });

    await check(`M5 ${engine} ${width}: without JavaScript the form shows Book and pay online with no Email or WhatsApp under it, and a request block answer shows Email us and WhatsApp us`, async () => {
      const p = await open(browser, "/book", viewport, false);
      assert.deepEqual([await contact(p), await p.isVisible("#bk-submit"), await offerShown(p)], [[[false, ""], [false, ""]], true, false]);
      await p.context().close();
      const q = await open(browser, "/book#q-hours-range", viewport, false);
      assert.deepEqual([await contact(q), await q.isVisible("#q-hours-range")], [[[true, "Email us"], [true, "WhatsApp us"]], true]);
      await q.context().close();
    });
  }
}

for (const [, browser] of ENGINES) await browser.close();
if (failures) {
  console.error(`\n${failures} meet and contact browser test(s) failed`);
  process.exit(1);
}
console.log("\nAll meet and contact browser tests passed");
process.exit(0);
