import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import assert from "node:assert/strict";
import { chromium } from "playwright";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const { VEHICLES, AIRPORT_TOTALS, FEE_PERCENT, percentCents, SPRINTER_NOTICE_HOURS, ALL_IN_RATES, ALL_IN_HAMPTONS_FACTOR, OWNER_FLATS } = await import(pathToFileURL(join(ROOT, "api", "_rates.mjs")).href);
const { allInTotal } = await import(pathToFileURL(join(ROOT, "api", "_trip.mjs")).href);
const keptJfk = (cls) => (cls === "suv" ? AIRPORT_TOTALS.suv.jfk : Object.hasOwn(OWNER_FLATS, cls) && Object.hasOwn(OWNER_FLATS[cls], "jfk") ? OWNER_FLATS[cls].jfk : null);
const jfkTotal = (cls) => (!Object.hasOwn(ALL_IN_RATES, cls) ? AIRPORT_TOTALS[cls].jfk : keptJfk(cls) !== null ? keptJfk(cls) : allInTotal(cls, 168, ["NY"]));
const { HEADINGS, REASONS, SPRINTER_NOTES, FIRST_BUSY, NOTES, POLICY, CANADA_SWAP } = await import(pathToFileURL(join(ROOT, "api", "_copy.mjs")).href);
const ENV_KEYS = ["BOOK_MOCK", "PAYMENTS_ENABLED", "PAY_BLACKOUT_DATES", "STRIPE_SECRET_KEY", "VERCEL_ENV", "GOOGLE_MOCK", "FLIGHT_MOCK", "MAP_MOCK", "GOOGLE_MAPS_JS", "GOOGLE_MAPS_SERVER_KEY", "GOOGLE_MAPS_BROWSER_KEY", "GOOGLE_MAPS_SIGNING_SECRET"];
const SPRINTERS = Object.keys(VEHICLES).filter((key) => VEHICLES[key].cls === "sprinter");
const DATE = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + 3 * 864e5));
const cash = (c) => "$" + (c / 100).toLocaleString("en-US", { minimumFractionDigits: 2 });
const parts = (key, hours) => {
  const fare = VEHICLES[key].hourly * hours;
  return { fare, fees: percentCents(fare, FEE_PERCENT) };
};
const total = (key, hours) => {
  const { fare, fees } = parts(key, hours);
  return fare + fees;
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

const browser = await chromium.launch();

async function open(path, viewport = { width: 390, height: 844 }) {
  const ctx = await browser.newContext({ viewport, reducedMotion: "reduce" });
  await ctx.route((url) => !url.href.startsWith(G.base), (route) => route.fulfill({ status: 204, body: "" }));
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/Failed to (load resource|preconnect)/.test(m.text()) && page.errors.push(m.text()));
  page.on("response", (r) => r.url().startsWith(G.base) && !r.url().includes("/api/") && r.status() >= 400 && page.errors.push(`${r.status()} ${r.url()}`));
  await page.goto(`${G.base}${path}`, { waitUntil: "load" });
  return page;
}

const cards = (page) => page.$$eval(".bk-card__price", (o) => o.map((x) => (x.querySelector(".bk-fig") || x).textContent));
const panel = (page) => page.evaluate(() => ({ lines: [...document.querySelectorAll("#price-lines tr:not(.bk-hint)")].map((tr) => [tr.cells[0].textContent, tr.cells[1].textContent]), total: (document.getElementById("price-total").firstChild || {}).textContent }));
const shown = (page) => page.evaluate(() => ["bk-vehicle-f", "bk-sprinter-f"].map((id) => document.getElementById(id).checkVisibility()));
const choice = (page) => page.$eval("#bk-choice", (c) => [c.firstChild.textContent, c.querySelector("small").textContent]);
const vans = async (page) => (await cards(page)).slice(6);
const names = (page) => page.$$eval(".bk-card__name", (n) => n.map((x) => x.textContent));
const scopes = (page) => page.$$eval("[name=class][data-v]", (r) => r.map((x) => (x.parentElement.querySelector(".bk-scope") || {}).textContent || ""));
const picked = (page) => page.$eval("[name=class]:checked", (r) => [r.value, r.dataset.v || ""]);
const hourOptions = (page) => page.$$eval("#bk-hours option", (o) => o.filter((x) => !x.hidden && !x.disabled).map((x) => x.value));
const waText = async (page, sel = ".site-footer a[data-wa]") => decodeURIComponent((await page.getAttribute(sel, "href")).split("?text=")[1] || "");
const totalIs = (page, cents) => page.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t && !document.getElementById("price-total").getAttribute("aria-busy") && !document.getElementById("bk-wait").textContent.startsWith("Finding"), cash(cents));
async function pax(page, n) {
  for (let i = 0; i < 16; i++) {
    const v = +(await page.inputValue("#bk-pax"));
    if (v === n) return;
    await page.click(v < n ? '#bk-pax-f [aria-label="More passengers"]' : '#bk-pax-f [aria-label="Fewer passengers"]');
  }
  throw new Error(`the stepper did not reach ${n}`);
}
async function ride(page) {
  if (!(await page.evaluate(() => document.getElementById("bk-meet-f").checkVisibility() && !document.getElementById("bk-meet-f").disabled && document.getElementById("bk-meet").checked))) return;
  await page.check("#bk-meet-no");
  await page.waitForFunction(() => !document.getElementById("price-total").getAttribute("aria-busy") && !document.getElementById("bk-wait").textContent.startsWith("Finding"));
}
async function priceShown(page) {
  await page.waitForFunction(() => !document.getElementById("price").hidden && !document.getElementById("price-total").getAttribute("aria-busy"));
  await ride(page);
}
const allVans = async (page) => {
  if (await page.isVisible("#bk-sx")) await page.click("#bk-sx");
};
async function view(page) {
  await page.click("#bk-view");
  await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "options" && !document.getElementById("bk-wait").textContent.startsWith("Finding") && !document.querySelector(".bk-card__price .bk-sk") && /\d/.test(document.getElementById("bk-p-suv").textContent));
  await ride(page);
  await allVans(page);
}
const HOURLY_URL = `/book?trip-type=hour&pickup=${encodeURIComponent("277 Bedford Ave, Brooklyn, NY 11211")}&hours=3&date=${DATE}&time=12:40`;
const ONE_URL = `/book?trip-type=one&pickup=JFK&dropoff=${encodeURIComponent("350 5th Ave, New York, NY 10118")}&date=${DATE}&time=12:40`;

const page = await open(HOURLY_URL);

await check("S1 by the hour the hours start at 3 for the other cars, each Sprinter has its own card after the six classes and asks for 4 hours, the picker under the cards is gone, and picking a Sprinter card moves to 4 hours with that Sprinter's price and no wedding, prom or event question", async () => {
  await view(page);
  assert.deepEqual(await hourOptions(page), ["3", "4", "5", "6", "7", "8", "9", "10", "11", "12"]);
  assert.deepEqual(await names(page), ["Business SUV", "Business Premium SUV", "VIP First Class SUV", "First Class", "Executive Sedan", "Electric Class", ...SPRINTERS.map((key) => VEHICLES[key].name)]);
  assert.deepEqual(await vans(page), SPRINTERS.map(() => "4 hours minimum"));
  assert.deepEqual(await shown(page), [true, false]);
  assert.deepEqual([await page.$("#bk-c-sprinter"), await page.$$eval("[name=class]", (r) => r.filter((x) => x.value === "sprinter").map((x) => x.dataset.v))], [null, SPRINTERS]);
  await page.click('label[for="bk-c-sprinter-executive"]');
  assert.equal(await page.textContent("#bk-wait"), "Changed to 4 hours, the Sprinter minimum.");
  await totalIs(page, total("sprinter-executive", 4));
  assert.equal(await page.inputValue("#bk-hours"), "4");
  assert.match(await page.textContent("#bk-sum"), /By the hour, 4 hours from 277 Bedford Ave/);
  assert.deepEqual(await hourOptions(page), ["4", "5", "6", "7", "8", "9", "10", "11", "12"]);
  assert.deepEqual(await shown(page), [false, false]);
  const { fare, fees } = parts("sprinter-executive", 4);
  assert.deepEqual(await panel(page), { lines: [["Fare, 4 hours", cash(fare)], ["Service fee", cash(fees)]], total: cash(fare + fees) });
  await page.waitForFunction(() => !document.querySelector(".bk-card__price .bk-sk"));
  assert.deepEqual(await vans(page), SPRINTERS.map((key) => cash(total(key, 4))));
  assert.deepEqual(await scopes(page), SPRINTERS.map(() => "for 4 hours"));
  assert.deepEqual([await picked(page), await page.inputValue("#bk-sprinter")], [["sprinter", "sprinter-executive"], "sprinter-executive"]);
  assert.deepEqual(await choice(page), ["Executive Luxury Sprinter", "Luxury Sprinter"]);
  assert.equal(await page.$('[name="event"], #bk-event-f, #e-event'), null);
  assert.equal(await page.isVisible("#q-error"), false);
  assert.deepEqual(page.errors, []);
});

await check("S2 picking each Sprinter card by the hour checks that card only, shows its price in the price box, on the card and in the choice and the bar, keeps the Luxury Sprinter pill on, and the message names it with no occasion", async () => {
  for (const key of SPRINTERS) {
    await page.click(`label[for="bk-c-${key}"]`);
    await totalIs(page, total(key, 4));
    const { fare, fees } = parts(key, 4);
    assert.deepEqual(await panel(page), { lines: [["Fare, 4 hours", cash(fare)], ["Service fee", cash(fees)]], total: cash(fare + fees) }, key);
    assert.equal(await page.textContent(`#bk-p-${key} .bk-fig`), cash(total(key, 4)), key);
    assert.deepEqual([await picked(page), await page.inputValue("#bk-sprinter"), await page.$$eval("[name=class]:checked", (r) => r.length)], [["sprinter", key], key, 1], key);
    assert.deepEqual(await choice(page), [VEHICLES[key].name, "Luxury Sprinter"], key);
    assert.deepEqual([await page.textContent("#bk-bar-name"), await page.$eval('.bk-pill[data-c="sprinter"]', (b) => b.classList.contains("is-on"))], [VEHICLES[key].name, true], key);
    assert.deepEqual(await shown(page), [false, false], key);
    const message = await waText(page);
    assert.match(message, new RegExp(`Trip: By the hour, 4 hours[\\s\\S]*\\nVehicle: ${VEHICLES[key].name}\\n`), key);
    assert.doesNotMatch(message, /wedding|Occasion/, key);
  }
});

await check("S3 the Sprinter cards work from the keyboard and read well to a screen reader: the arrow keys move through the classes and the Sprinters in order and each step prices the new choice, each Sprinter radio is named by its Sprinter and price and described by Luxury Sprinter, its seats and its bags, and the hidden picker is not in the tab order", async () => {
  await page.focus("#bk-c-sprinter-white-limo");
  await page.keyboard.press("ArrowUp");
  assert.deepEqual([await page.evaluate(() => document.activeElement.id), await picked(page)], ["bk-c-sprinter-limo", ["sprinter", "sprinter-limo"]]);
  await totalIs(page, total("sprinter-limo", 4));
  for (const key of [...SPRINTERS].reverse().slice(2)) {
    await page.keyboard.press("ArrowUp");
    assert.equal(await page.evaluate(() => document.activeElement.id), `bk-c-${key}`);
    await totalIs(page, total(key, 4));
  }
  await page.keyboard.press("ArrowUp");
  assert.deepEqual([await page.evaluate(() => document.activeElement.id), await picked(page)], ["bk-c-electric", ["electric", ""]]);
  await page.keyboard.press("ArrowUp");
  assert.deepEqual([await page.evaluate(() => document.activeElement.id), await picked(page)], ["bk-c-sedan", ["sedan", ""]]);
  await page.keyboard.press("ArrowDown");
  assert.deepEqual([await page.evaluate(() => document.activeElement.id), await picked(page)], ["bk-c-electric", ["electric", ""]]);
  await page.keyboard.press("ArrowDown");
  assert.deepEqual([await page.evaluate(() => document.activeElement.id), await picked(page)], [`bk-c-${SPRINTERS[0]}`, ["sprinter", SPRINTERS[0]]]);
  await totalIs(page, total(SPRINTERS[0], 4));
  const FEW = { "sprinter-luxury-jet": 3, "sprinter-limo-10": 4, "sprinter-limo": 4, "sprinter-white-limo": 4 };
  for (const key of SPRINTERS) {
    const radio = page.getByRole("radio", { name: new RegExp(`^${VEHICLES[key].name} ${cash(total(key, 4)).replace(/[$.]/g, "\\$&")} ?for 4 hours$`) });
    assert.equal(await radio.count(), 1, key);
    const described = await page.$eval(`#bk-c-${key}`, (r) => r.getAttribute("aria-describedby").split(" ").map((id) => document.getElementById(id).textContent.replace(/\s+/g, " ").trim()).join(" | "));
    assert.equal(described, `Luxury Sprinter | ${VEHICLES[key].seats}Up to ${VEHICLES[key].seats} passengers | ${FEW[key] ? `${FEW[key]} bags${FEW[key]} bags` : "10 large, 2 small10 large and 2 small bags"} | ${SPRINTER_NOTES[VEHICLES[key].seats <= 10 ? 2 : 3]}`, key);
  }
  assert.equal(await page.$eval("#bk-sprinter", (s) => s.checkVisibility() || s.tabIndex >= 0 && s.offsetParent !== null), false);
  await page.focus("#bk-c-sprinter-executive");
  await page.keyboard.press("Tab");
  assert.notEqual(await page.evaluate(() => document.activeElement.id), "bk-sprinter");
  assert.deepEqual(page.errors, []);
});

await check("S4 passengers follow each Sprinter card: above 8 the Jet, above 10 the 10 passenger Limo and the White Limo read Seats N and dim like a class card, a chosen one moves to the Executive Luxury Sprinter with a status line, a too small card picked anyway asks to show cars for the group, and each comes back when the group fits", async () => {
  for (const [key, seats] of [["sprinter-luxury-jet", 8], ["sprinter-limo-10", 10], ["sprinter-white-limo", 10]]) {
    const to = "sprinter-executive";
    await pax(page, 1);
    await page.click(`label[for="bk-c-${key}"]`);
    await totalIs(page, total(key, 4));
    await pax(page, seats);
    await totalIs(page, total(key, 4));
    assert.deepEqual(await picked(page), ["sprinter", key]);
    await pax(page, seats + 1);
    assert.deepEqual([await picked(page), await page.inputValue("#bk-sprinter")], [["sprinter", to], to], key);
    assert.match(await page.textContent("#bk-wait"), new RegExp(`^Changed to ${VEHICLES[to].name} for ${seats + 1} passengers\\.`), key);
    await totalIs(page, total(to, 4));
    await page.waitForFunction(() => !document.querySelector(".bk-card__price .bk-sk"));
    assert.deepEqual(await vans(page), SPRINTERS.map((k) => (VEHICLES[k].seats < seats + 1 ? `Seats ${VEHICLES[k].seats}` : cash(total(k, 4)))), key);
    assert.deepEqual(await page.$$eval(".bk-card", (l) => l.slice(6).map((x) => x.classList.contains("is-small"))), SPRINTERS.map((k) => VEHICLES[k].seats < seats + 1), key);
    assert.equal(await page.getAttribute(`#bk-c-${key}`, "aria-describedby"), `bk-fit bk-m-${key} bk-s-${key} bk-b-${key} bk-o-${key}`, key);
  }
  const fit = "sprinter-executive";
  await pax(page, 14);
  await totalIs(page, total(fit, 4));
  await page.waitForFunction(() => !document.querySelector(".bk-card__price .bk-sk"));
  assert.deepEqual(await cards(page), ["Seats 6", "Seats 6", "Seats 6", "Seats 3", "Seats 3", "Seats 3", "Seats 8", "Seats 10", cash(total("sprinter-presidential", 4)), cash(total("sprinter-executive", 4)), cash(total("sprinter-limo", 4)), "Seats 10"]);
  await page.click('label[for="bk-c-sprinter-white-limo"]');
  await page.waitForFunction(() => document.getElementById("bk-bar-q").textContent === "Too small for 14 passengers");
  assert.deepEqual([await page.isVisible("#price"), await page.textContent("#q-fix")], [false, "Show cars for 14"]);
  await page.click("#q-fix");
  await totalIs(page, total(fit, 4));
  assert.deepEqual(await picked(page), ["sprinter", fit]);
  await page.click('label[for="bk-c-sprinter-limo"]');
  await totalIs(page, total("sprinter-limo", 4));
  await pax(page, 1);
  await totalIs(page, total("sprinter-limo", 4));
  await page.waitForFunction(() => !document.querySelector(".bk-card__price .bk-sk"));
  assert.deepEqual([await vans(page), await page.$$eval(".bk-card.is-small", (l) => l.length)], [SPRINTERS.map((k) => cash(total(k, 4))), 0]);
  assert.deepEqual(await picked(page), ["sprinter", "sprinter-limo"]);
  assert.deepEqual(page.errors, []);
});

await check("S5 back on step 1 the hours start at 4 while a Sprinter is chosen, 5 hours prices every Sprinter card for 5 hours, another car brings the 3 hours back, and the Luxury Sprinter pill goes back to the Sprinter chosen before", async () => {
  await page.click("#bk-edit");
  assert.deepEqual(await hourOptions(page), ["4", "5", "6", "7", "8", "9", "10", "11", "12"]);
  await page.selectOption("#bk-hours", "5");
  await view(page);
  await totalIs(page, total("sprinter-limo", 5));
  await page.waitForFunction(() => !document.querySelector(".bk-card__price .bk-sk"));
  assert.deepEqual([await vans(page), await scopes(page)], [SPRINTERS.map((k) => cash(total(k, 5))), SPRINTERS.map(() => "for 5 hours")]);
  await page.click('label[for="bk-c-premium"]');
  await page.waitForFunction(() => !document.getElementById("price-total").getAttribute("aria-busy") && /Cadillac/.test(document.getElementById("bk-choice").textContent));
  assert.deepEqual(await hourOptions(page), ["3", "4", "5", "6", "7", "8", "9", "10", "11", "12"]);
  assert.deepEqual(await shown(page), [false, false]);
  assert.equal(await page.inputValue("#bk-hours"), "5");
  await page.evaluate(() => document.querySelector('.bk-pill[data-c="sprinter"]').click());
  await totalIs(page, total("sprinter-limo", 5));
  assert.deepEqual(await picked(page), ["sprinter", "sprinter-limo"]);
});

await check("S6 a Presidential Sprinter card by the hour pays online with no question in the way: Next goes to Check your trip, which names the Presidential Sprinter, and Stripe Checkout in mock mode lands on the confirmation page with the Sprinter and its total", async () => {
  await page.click('label[for="bk-c-sprinter-presidential"]');
  await totalIs(page, total("sprinter-presidential", 5));
  await page.click("#bk-next");
  await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
  for (const [k, v] of Object.entries({ name: "Ana Lopez", email: "ana.lopez@example.com", phone: "+1 212 555 0100" })) await page.fill(`#bk-${k}`, v);
  const rows = await page.textContent("#bk-check-rows");
  assert.ok(rows.includes("Presidential SprinterLuxury Sprinter") && !/wedding/.test(rows), rows);
  await Promise.all([page.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/), payTip(page)]);
  await page.waitForFunction(() => /By the hour/.test(document.getElementById("cf-summary").textContent) && /\d/.test(document.getElementById("cf-total").textContent), null, { timeout: 15000 });
  const body = await page.textContent("main");
  assert.match(body, /By the hour, Presidential Sprinter, 5 hours/);
  assert.match(body, /CarPresidential Sprinter\s*Luxury Sprinter/);
  assert.ok(body.includes(cash(total("sprinter-presidential", 5))), body.slice(0, 400));
  assert.deepEqual(page.errors, []);
});

await check("S7 one way every Sprinter card shows its own JFK total, the Limo and White Luxury Limo too, each card prices the trip when picked, and a Sprinter chosen by the hour stays chosen when the trip turns one way", async () => {
  const p = await open(ONE_URL);
  await view(p);
  assert.deepEqual([await vans(p), await scopes(p)], [SPRINTERS.map((key) => cash(AIRPORT_TOTALS[key].jfk)), SPRINTERS.map(() => "")]);
  await p.click('label[for="bk-c-sprinter-executive"]');
  await totalIs(p, AIRPORT_TOTALS["sprinter-executive"].jfk);
  assert.deepEqual(await shown(p), [false, false]);
  for (const key of SPRINTERS) {
    await p.click(`label[for="bk-c-${key}"]`);
    await totalIs(p, AIRPORT_TOTALS[key].jfk);
    assert.equal(await p.textContent(`#bk-p-${key} .bk-fig`), cash(AIRPORT_TOTALS[key].jfk), key);
    assert.deepEqual(await choice(p), [VEHICLES[key].name, "Luxury Sprinter"]);
    assert.match(await waText(p), new RegExp(`\\nVehicle: ${VEHICLES[key].name}\\n`));
    assert.deepEqual(await p.$$eval("#price-lines tr", (r) => r.filter((x) => x.cells[0].textContent === "Tolls" || x.classList.contains("bk-hint")).map((x) => x.textContent)), ["Tolls$12.76"], key);
  }
  assert.equal(await p.inputValue("#bk-hours"), "3", "a one way trip leaves the hours alone");
  await p.click("#bk-edit");
  await p.click('label[for="bk-hour"]');
  await p.fill("#bk-from", "277 Bedford Ave, Brooklyn, NY 11211");
  await p.keyboard.press("Escape");
  await view(p);
  assert.deepEqual([await p.inputValue("#bk-hours"), await picked(p)], ["4", ["sprinter", "sprinter-white-limo"]]);
  await p.click('label[for="bk-c-sprinter-limo"]');
  await totalIs(p, total("sprinter-limo", 4));
  await p.click("#bk-edit");
  await p.click('label[for="bk-one"]');
  assert.deepEqual([await p.inputValue("#bk-sprinter"), await picked(p)], ["sprinter-limo", ["sprinter", "sprinter-limo"]], "the Limo Sprinter is booked one way too");
  assert.deepEqual(p.errors, []);
  await p.context().close();
});

await check("S14 the White Limo Sprinter to LaGuardia shows $707.14 on its card like the other Sprinter cards show their LaGuardia totals, the price box has the same total with Continue, and another Sprinter card moves the price", async () => {
  const p = await open(`/book?trip-type=one&pickup=${encodeURIComponent("350 5th Ave, New York, NY 10118")}&dropoff=LGA&date=${DATE}&time=12:40&class=sprinter&sprinter=sprinter-white-limo`);
  await view(p);
  await priceShown(p);
  await totalIs(p, AIRPORT_TOTALS["sprinter-white-limo"].lga);
  assert.equal(AIRPORT_TOTALS["sprinter-white-limo"].lga, 70714);
  assert.deepEqual([await picked(p), await p.isVisible("#price"), await p.isVisible("#bk-next"), await p.$("#q-sprinter-price")], [["sprinter", "sprinter-white-limo"], true, true, null]);
  assert.deepEqual(await vans(p), SPRINTERS.map((key) => cash(AIRPORT_TOTALS[key].lga)));
  assert.deepEqual(await p.$eval("#bk-p-sprinter-white-limo", (x) => [x.classList.contains("is-q"), x.querySelector(".bk-scope").textContent]), [false, ""]);
  await p.click('label[for="bk-c-sprinter-limo"]');
  await totalIs(p, AIRPORT_TOTALS["sprinter-limo"].lga);
  assert.deepEqual([await p.isVisible("#price"), await p.isVisible("#bk-next")], [true, true]);
  assert.deepEqual(p.errors, []);
  await p.context().close();
});

await check("S15 a one way trip priced by distance prices every Sprinter card, the Executive Luxury Sprinter at today's Sprinter rate and the other four at the Executive Luxury Sprinter's cards scaled by their hourly rates, and picking one shows its total with Continue", async () => {
  const p = await open(`/book?trip-type=one&pickup=${encodeURIComponent("350 5th Ave, New York, NY 10118")}&dropoff=${encodeURIComponent("277 Bedford Ave, Brooklyn, NY 11211")}&date=${DATE}&time=12:40&class=sprinter`);
  await view(p);
  await p.waitForFunction(() => /\$/.test(document.getElementById("bk-p-sprinter-white-limo").textContent));
  assert.deepEqual([await picked(p), await vans(p)], [["sprinter", "sprinter-executive"], ["$481.60", "$481.60", "$548.80", "$392.00", "$593.60", "$616.00"]]);
  await p.click('label[for="bk-c-sprinter-luxury-jet"]');
  await totalIs(p, 48160);
  assert.deepEqual([await p.isVisible("#price"), await p.isVisible("#bk-next")], [true, true]);
  await p.click('label[for="bk-c-sprinter-executive"]');
  await totalIs(p, 39200);
  assert.deepEqual(p.errors, []);
  await p.context().close();
});

await check("S10 a Sprinter Book link checks that Sprinter's card: the White Luxury Limo by the hour with a pickup lands on it at its 4-hour total, the Luxury Jet one way at its JFK total, a link that names only the Sprinter class opens the Executive Luxury Sprinter, and a link with a retired Sprinter key opens the Executive Luxury Sprinter", async () => {
  const limo = await open(`/book?trip-type=hour&hours=4&class=sprinter&sprinter=sprinter-white-limo&pickup=${encodeURIComponent("277 Bedford Ave, Brooklyn, NY 11211")}&date=${DATE}&time=12:40`);
  assert.equal(await limo.inputValue("#bk-sprinter"), "sprinter-white-limo");
  assert.equal(await limo.evaluate(() => location.search), "");
  await view(limo);
  assert.deepEqual(await picked(limo), ["sprinter", "sprinter-white-limo"]);
  await totalIs(limo, total("sprinter-white-limo", 4));
  assert.deepEqual([await limo.inputValue("#bk-sprinter"), await limo.inputValue("#bk-hours")], ["sprinter-white-limo", "4"]);
  assert.deepEqual(await choice(limo), ["White Limo Sprinter", "Luxury Sprinter"]);
  assert.deepEqual(await shown(limo), [false, false]);
  assert.deepEqual(limo.errors, []);
  await limo.context().close();
  const jet = await open(`${ONE_URL}&class=sprinter&sprinter=sprinter-luxury-jet`);
  await view(jet);
  await totalIs(jet, AIRPORT_TOTALS["sprinter-luxury-jet"].jfk);
  assert.deepEqual([await jet.inputValue("#bk-sprinter"), await picked(jet), ...(await choice(jet))], ["sprinter-luxury-jet", ["sprinter", "sprinter-luxury-jet"], "Jet Sprinter", "Luxury Sprinter"]);
  assert.deepEqual(jet.errors, []);
  await jet.context().close();
  for (const old of ["", "&sprinter=sprinter-shuttle", "&sprinter=sprinter-jet"]) {
    const one = await open(`${ONE_URL}&class=sprinter${old}`);
    await view(one);
    await totalIs(one, AIRPORT_TOTALS["sprinter-executive"].jfk);
    assert.deepEqual([await one.inputValue("#bk-sprinter"), await picked(one)], ["sprinter-executive", ["sprinter", "sprinter-executive"]], old);
    assert.deepEqual(one.errors, []);
    await one.context().close();
  }
});

const EXEC_URL = (key) => `/book?trip-type=hour&hours=4&class=sprinter&sprinter=${key}&pickup=${encodeURIComponent("277 Bedford Ave, Brooklyn, NY 11211")}&date=${DATE}&time=12:40`;
const stepIs = (p, step) => p.waitForFunction((s) => document.getElementById("book-form").dataset.step === s, step);

await check("S13 a saved trip keeps its Sprinter card: a reload on Check your trip keeps the Luxury Jet and its total, Back to vehicles shows its card checked, and a trip saved before this change with a retired Sprinter and an event answer opens on the Executive Luxury Sprinter card at its own price, with no error", async () => {
  const p = await open(EXEC_URL("sprinter-luxury-jet"));
  await view(p);
  await totalIs(p, total("sprinter-luxury-jet", 4));
  await p.click("#bk-next");
  await stepIs(p, "details");
  await p.reload({ waitUntil: "load" });
  await stepIs(p, "details");
  await totalIs(p, total("sprinter-luxury-jet", 4));
  assert.deepEqual([await p.inputValue("#bk-sprinter"), await picked(p)], ["sprinter-luxury-jet", ["sprinter", "sprinter-luxury-jet"]]);
  assert.match(await p.textContent("#bk-check-rows"), /Jet SprinterLuxury Sprinter/);
  await p.click("#bk-back");
  await stepIs(p, "options");
  assert.deepEqual(await p.$$eval("[name=class]:checked", (r) => r.map((x) => x.id)), ["bk-c-sprinter-luxury-jet"]);
  const old = await p.evaluate(() => {
    const b = JSON.parse(sessionStorage.getItem("nlr-book"));
    b.fields = { ...b.fields, sprinter: "sprinter-shuttle", event: "1" };
    return JSON.stringify(b);
  });
  await p.context().addInitScript((v) => sessionStorage.setItem("nlr-book", v), old);
  await p.reload({ waitUntil: "load" });
  await totalIs(p, total("sprinter-executive", 4));
  assert.deepEqual([await p.inputValue("#bk-sprinter"), await picked(p)], ["sprinter-executive", ["sprinter", "sprinter-executive"]]);
  assert.doesNotMatch(await waText(p), /wedding|Shuttle/);
  assert.deepEqual(p.errors, []);
  await p.context().close();
});

await check("S16 at 320 each Sprinter card shows the whole Sprinter name and, clear of it, its price inside the card with no sideways scroll, by the hour at 4 hours, to LaGuardia where every Sprinter has its price, and above a Sprinter's seats", async () => {
  const runs = [
    [`${HOURLY_URL.replace("hours=3", "hours=4")}&class=sprinter`, null],
    [`/book?trip-type=one&pickup=${encodeURIComponent("350 5th Ave, New York, NY 10118")}&dropoff=LGA&date=${DATE}&time=12:40&class=sprinter`, null],
    [`${HOURLY_URL.replace("hours=3", "hours=4")}&class=sprinter`, 9],
  ];
  for (const [url, n] of runs) {
    const p = await open(url, { width: 320, height: 700 });
    await view(p);
    if (n) await pax(p, n);
    await p.waitForFunction(() => !document.querySelector(".bk-card__price .bk-sk") && !document.getElementById("bk-wait").textContent.startsWith("Finding"));
    const fit = await p.$$eval("[name=class][data-v]", (rs) => rs.map((r) => {
      const card = r.parentElement.getBoundingClientRect(), name = r.parentElement.querySelector(".bk-card__name"), fig = r.parentElement.querySelector(".bk-card__price .bk-fig");
      const f = fig.getBoundingClientRect(), m = name.getBoundingClientRect();
      return [r.dataset.v, name.scrollWidth <= name.clientWidth + 1 && !(m.right > f.left + 1 && m.left < f.right - 1 && m.bottom > f.top + 1 && m.top < f.bottom - 1), f.right <= card.right && f.bottom <= card.bottom && f.width > 0, card.right <= innerWidth, fig.textContent];
    }));
    for (const [key, nameFits, priceIn, inView, text] of fit) {
      assert.deepEqual([nameFits, priceIn, inView], [true, true, true], `${url} ${n} ${key} ${text}`);
      assert.ok(n && VEHICLES[key].seats < n ? text === `Seats ${VEHICLES[key].seats}` : /^\$\d/.test(text), `${key} ${text}`);
    }
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(p.errors, []);
    await p.context().close();
  }
});

await check("S12 the Sprinter cards keep the step steady and light: every card but the taller VIP First Class SUV has the same photo tile, no card moves while the prices load, the six Sprinter photos load lazily from their 300 or 400 files, and the step shifts no layout", async () => {
  for (const width of [320, 390, 768, 1440]) {
    const p = await open(ONE_URL, { width, height: width < 1024 ? 844 : 900 });
    await p.evaluate(() => { window.__cls = 0; new PerformanceObserver((l) => l.getEntries().forEach((e) => e.hadRecentInput || (window.__cls += e.value))).observe({ type: "layout-shift", buffered: true }); });
    await p.click("#bk-view");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
    const box = () => p.$$eval("label.bk-card", (l) => l.filter((c) => c.checkVisibility()).map((c) => { const t = c.querySelector("picture, .bk-ph").getBoundingClientRect(), n = c.querySelector(".bk-card__note"); return [Math.round(t.width), Math.round(t.height), Math.round(c.getBoundingClientRect().height), n ? Math.round(n.getBoundingClientRect().height + parseFloat(getComputedStyle(n).marginTop)) : 0]; }));
    const tiles = (all) => { const vip = all.splice(2, 1)[0]; return [new Set(all.map(([w, h]) => `${w}x${h}`)).size, vip[0] === all[0][0] && vip[1] === (width < 600 ? all[0][1] : vip[2] - vip[3] - 8)]; };
    const early = await box();
    await p.waitForFunction(() => !document.querySelector(".bk-card__price .bk-sk") && /\d/.test(document.getElementById("bk-p-sprinter-white-limo").textContent));
    const late = await box();
    assert.deepEqual(late, early, `${width}: the cards keep their size when the prices arrive`);
    assert.deepEqual(tiles([...late]), [1, true], `${width}: every card but the VIP First Class SUV has the same photo tile, and the VIP First Class SUV the same tile width with the height of its taller card from 600 px: ${JSON.stringify(late)}`);
    assert.equal(late.length, 12, `${width}: the six cars and all six Sprinters show at once, with no extra step`);
    assert.deepEqual([await p.locator(".bk-ph").count(), await p.$eval('label[for="bk-c-sprinter-presidential"] picture', (x) => getComputedStyle(x).backgroundColor)], [0, await p.$eval('label[for="bk-c-suv"] picture', (x) => getComputedStyle(x).backgroundColor)]);
    await allVans(p);
    assert.deepEqual(tiles(await box()), [1, true], `${width}: the four more Sprinters have the same tile`);
    await p.evaluate(() => document.querySelector('label[for="bk-c-sprinter-white-limo"]').scrollIntoView({ block: "center", behavior: "instant" }));
    await p.waitForFunction(() => [...document.querySelectorAll("[data-v] ~ picture img")].every((i) => i.complete && i.naturalWidth > 0), null, { timeout: 15000 });
    const files = await p.$$eval("[data-v] ~ picture img", (imgs) => imgs.map((i) => [i.loading, new URL(i.currentSrc).pathname.split("/").pop()]));
    assert.deepEqual(files.map(([l]) => l), SPRINTERS.map(() => "lazy"));
    files.forEach(([, f], i) => assert.match(f, new RegExp(`^${["sprinter-luxury-jet-street-card", "sprinter-limo-card", "sprinter-presidential-night-card", "sprinter-executive-sunset-card", "sprinter-limo-black-front-card", "sprinter-white-limo-castle-card"][i]}-(300|400)\\.(avif|webp)$`), `${width} ${f}`));
    assert.ok((await p.evaluate(() => window.__cls)) < 0.01, `${width}: layout shift ${await p.evaluate(() => window.__cls)}`);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}`);
    assert.deepEqual(p.errors, []);
    await p.context().close();
  }
});

await check("S11 at 320 on a 2x phone the fleet photo row keeps two columns, so each photo gets a file at least twice its width", async () => {
  const ctx = await browser.newContext({ viewport: { width: 320, height: 700 }, deviceScaleFactor: 2, reducedMotion: "reduce" });
  await ctx.route((url) => !url.href.startsWith(G.base), (route) => route.fulfill({ status: 204, body: "" }));
  const p = await ctx.newPage();
  await p.goto(`${G.base}/fleet`, { waitUntil: "load" });
  for (const img of await p.$$(".fleet-photos img")) await img.scrollIntoViewIfNeeded();
  await p.waitForFunction(() => [...document.querySelectorAll(".fleet-photos img")].every((i) => i.complete && i.naturalWidth > 0), null, { timeout: 15000 });
  const boxes = await p.$$eval(".fleet-photos img", (imgs) => imgs.map((i) => { const r = i.getBoundingClientRect(); return [Math.round(r.top + scrollY), r.width, +new URL(i.currentSrc).pathname.match(/-(\d+)\.(avif|webp)$/)[1]]; }));
  assert.equal(boxes.length, 5);
  assert.equal(new Set(boxes.map(([top]) => top)).size, 3, JSON.stringify(boxes));
  assert.ok(boxes.every(([, w, file]) => w < 150 && file >= 2 * w), JSON.stringify(boxes));
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await ctx.close();
});

await check("S45 at 280, 390 and 1440 on a 2x screen the Sprinter photos of the homepage class card, the /fleet photo row, the limousine page's White Limo Sprinter card and the two /services plates each load lazily a file at least twice the size they show at, with an alt that names the Sprinter of their caption or card", async () => {
  const spots = [["/", "#class-luxury-sprinter", "h3"], ["/fleet", ".fleet-photos figure:nth-of-type(1)", "figcaption b"], ["/limousine-service-nyc", "#fleet .fleet-card", "figcaption b", "White Limo Sprinter"], ["/services", "#weddings figure.svc__plate", "figcaption b"], ["/services", "#sprinter figure.svc__plate", "figcaption b"]];
  const soft = [];
  for (const width of [280, 390, 1440]) {
    const ctx = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 900 }, deviceScaleFactor: 2, reducedMotion: "reduce" });
    await ctx.route((url) => !url.href.startsWith(G.base), (route) => route.fulfill({ status: 204, body: "" }));
    const p = await ctx.newPage();
    for (const [path, sel, label, hasText] of spots) {
      await p.goto(`${G.base}${path}`, { waitUntil: "load" });
      const box = p.locator(sel, hasText ? { hasText } : {}).first();
      await box.scrollIntoViewIfNeeded();
      const img = box.locator("img").first();
      await img.evaluate((i) => (i.complete && i.naturalWidth ? null : new Promise((r) => i.addEventListener("load", r, { once: true }))));
      const s = await img.evaluate(async (i, label) => {
        const r = i.getBoundingClientRect();
        const file = new Image();
        file.src = i.currentSrc;
        await file.decode();
        return { w: r.width, h: r.height, fw: file.naturalWidth, fh: file.naturalHeight, src: new URL(i.currentSrc).pathname, loading: i.getAttribute("loading"), alt: i.alt, name: i.closest("figure, article").querySelector(label).textContent.trim() };
      }, label);
      const density = Math.min(s.fw / s.w, s.fh / s.h) / 2;
      if (density < 1) soft.push(`${path} ${sel} at ${width}: ${s.src} ${s.fw}x${s.fh} for ${Math.round(s.w)}x${Math.round(s.h)}, ${density.toFixed(2)}`);
      assert.equal(s.loading, "lazy", `${path} ${sel}`);
      assert.ok(s.name.endsWith("Sprinter") && s.alt.includes(s.name), `${path} ${sel}: ${s.alt} for ${s.name}`);
    }
    await ctx.close();
  }
  assert.deepEqual(soft, []);
});

for (const width of [390, 1440]) {
  await check(`S8 at ${width} the rates page shows the six Sprinters with their seats, hourly rate and the cost of 4 hours, the Sprinter airport table with each Sprinter's totals, and Who is traveling? marks the Sprinters too small for 11 to 14`, async () => {
    const p = await open("/rates", { width, height: 900 });
    await p.locator("#luxury-sprinter").scrollIntoViewIfNeeded();
    assert.ok(await p.isVisible("#luxury-sprinter"));
    const rows = await p.$$eval("#luxury-sprinter tbody tr", (r) => r.map((tr) => [tr.querySelector("th").firstChild.textContent, ...[...tr.querySelectorAll("td")].map((td) => td.firstChild.textContent.trim())]));
    assert.deepEqual(rows, SPRINTERS.map((key) => [VEHICLES[key].name, String(VEHICLES[key].seats), `$${VEHICLES[key].hourly / 100}`, `$${((VEHICLES[key].hourly * 4) / 100).toLocaleString("en-US")}`]));
    assert.match(await p.textContent("#sprinter-caption"), /4-hour minimum\. Book a Sprinter at least 3 hours ahead\. A 12% service fee is added at booking\./);
    await p.locator("#sprinter-airport").scrollIntoViewIfNeeded();
    assert.ok(await p.isVisible("#sprinter-airport"));
    const NAMES = { jfk: "JFK", ewr: "Newark", teb: "Teterboro", lga: "LaGuardia" };
    const airport = await p.$$eval("#sprinter-airport tbody tr", (r) => r.map((tr) => [...tr.querySelectorAll("td")].map((td) => [td.dataset.label, td.textContent.trim()])));
    assert.deepEqual(airport, SPRINTERS.map((key) => ["jfk", "ewr", "teb", "lga"].map((a) => [NAMES[a], `$${AIRPORT_TOTALS[key][a] / 100}`])));
    await p.click('.fits label:has(input[value="14"])');
    const fits = (sel) => p.$$eval(sel, (r) => r.map((tr) => [tr.querySelector(".fits-yes").checkVisibility(), tr.querySelector(".fits-no").checkVisibility()]));
    const for14 = SPRINTERS.map((key) => (VEHICLES[key].seats === 14 ? [true, false] : [false, true]));
    assert.deepEqual(await fits("#luxury-sprinter tbody tr"), for14);
    assert.deepEqual(await fits("#sprinter-airport tbody tr"), for14);
    assert.deepEqual(await p.$eval("#airport-sprinter", (tr) => [tr.querySelector(".fits-yes").checkVisibility(), tr.querySelector("small").textContent]), [true, "Six kinds of Sprinter, lowest prices shown"]);
    await p.click('.fits label:has(input[value="10"])');
    assert.deepEqual(await p.$$eval("#luxury-sprinter tbody tr", (r) => r.map((tr) => tr.querySelector(".fits-yes").checkVisibility())), SPRINTERS.map((key) => VEHICLES[key].seats >= 10));
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(p.errors, []);
    await p.context().close();
  });

  await check(`S9 at ${width} the fleet page shows the six Sprinters with their seats and the owner's photos, the gallery of the owner's photos loads lazily below the fold, and none of them is in the first screen`, async () => {
    const p = await open("/fleet", { width, height: 900 });
    const before = await p.$$eval("#luxury-sprinter img", (imgs) => imgs.map((i) => [i.getAttribute("loading"), i.getBoundingClientRect().top > innerHeight]));
    assert.ok(before.length === 11 && before.every(([loading, below]) => loading === "lazy" && below), JSON.stringify(before));
    const lcp = await p.evaluate(() => new Promise((ok) => new PerformanceObserver((l) => ok(l.getEntries().at(-1).url || "")).observe({ type: "largest-contentful-paint", buffered: true })));
    assert.match(lcp, /page-fleet/);
    await p.locator("#luxury-sprinter").scrollIntoViewIfNeeded();
    const cardsIn = await p.$$eval("#luxury-sprinter .fleet-card", (c) => c.map((x) => [x.querySelector("h3").textContent, x.dataset.seats, x.querySelector(".fleet-card__specs li").textContent]));
    assert.deepEqual(cardsIn, SPRINTERS.map((key) => [VEHICLES[key].name, String(VEHICLES[key].seats), `Up to ${VEHICLES[key].seats} passengers`]));
    assert.deepEqual([await p.locator("#luxury-sprinter .plate__none").count(), await p.locator("#luxury-sprinter .fleet-card").evaluateAll((c) => c.map((x) => x.querySelectorAll(".plate__img img").length))], [0, [1, 1, 1, 1, 1, 1]]);
    for (const img of await p.$$("#luxury-sprinter img")) await img.scrollIntoViewIfNeeded();
    await p.waitForFunction(() => [...document.querySelectorAll("#luxury-sprinter img")].every((i) => i.complete && i.naturalWidth > 0), null, { timeout: 15000 });
    const srcs = await p.$$eval("#luxury-sprinter img", (imgs) => imgs.map((i) => new URL(i.currentSrc).pathname.replace(/-\d+\.(avif|webp)$/, "")));
    assert.deepEqual(srcs, ["/fleet/sprinter-luxury-jet-street", "/fleet/sprinter-limo-card", "/fleet/sprinter-presidential-night", "/fleet/sprinter-executive-lawn", "/fleet/sprinter-limo-black-front", "/fleet/sprinter-white-limo-castle", "/fleet/sprinter-executive-seats", "/fleet/sprinter-luxury-jet-front", "/fleet/sprinter-presidential-lounge", "/fleet/sprinter-limo-black-lounge", "/fleet/sprinter-limo-white"]);
    assert.deepEqual(await p.$$eval(".fleet-photos figcaption", (f) => f.map((x) => x.textContent)), ["Executive Luxury Sprinter", "Jet Sprinter", "Presidential Sprinter", "Limo Sprinter, 14 passengers", "White Limo Sprinter"]);
    assert.ok(await p.$$eval("#luxury-sprinter img", (imgs) => imgs.every((i) => i.alt.length > 20 && Math.abs(i.getBoundingClientRect().width / i.getBoundingClientRect().height - 1.5) < 0.02)), "every photo has alt text and shows at 3:2");
    await p.click('.fits label:has(input[value="14"])');
    assert.deepEqual(await p.$$eval("#luxury-sprinter .fleet-card", (c) => c.map((x) => x.querySelector(".fits-no").checkVisibility())), SPRINTERS.map((key) => VEHICLES[key].seats < 14));
    await p.click('.fits label:has(input[value="10"])');
    assert.deepEqual(await p.$$eval("#luxury-sprinter .fleet-card", (c) => c.map((x) => x.querySelector(".fits-yes").checkVisibility())), SPRINTERS.map((key) => VEHICLES[key].seats >= 10));
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(p.errors, []);
    await p.context().close();
  });
}

for (const width of [390, 1440]) {
  await check(`S17 at ${width} by the hour at 4 hours with the Business SUV checked, the SUV vehicle picker sits right under the Business SUV card, Tab from the card reaches it and ArrowDown still moves to the next class`, async () => {
    const p = await open(HOURLY_URL.replace("hours=3", "hours=4"), { width, height: width < 1024 ? 844 : 900 });
    await view(p);
    assert.deepEqual(await picked(p), ["suv", ""]);
    assert.deepEqual(await shown(p), [true, false]);
    const gap = await p.evaluate(() => document.getElementById("bk-vehicle-f").getBoundingClientRect().top - document.getElementById("bk-c-suv").parentNode.getBoundingClientRect().bottom);
    assert.ok(gap >= -16 && gap <= 0, `the picker panel tucks under the card, gap ${gap}`);
    await p.focus("#bk-c-suv");
    await p.keyboard.press("Tab");
    assert.equal(await p.evaluate(() => document.activeElement.id), "bk-vehicle");
    await p.focus("#bk-c-suv");
    await p.keyboard.press("ArrowDown");
    assert.deepEqual([await p.evaluate(() => document.activeElement.id), await picked(p)], ["bk-c-premium", ["premium", ""]]);
    assert.deepEqual(p.errors, []);
    await p.context().close();
  });
}

await check("S18 at 1440 by 800, where the page scrolls the cards above the header, the Luxury Sprinter pill names the Sprinter its price belongs to: the Executive Luxury Sprinter at first, then the White Limo Sprinter at its own total after the rider picks it and goes back to the Business SUV, and the pill picks that Sprinter", async () => {
  const p = await open(ONE_URL, { width: 1440, height: 800 });
  await view(p);
  await totalIs(p, jfkTotal("suv"));
  const pill = () => p.$eval(".bk-pill[data-c=sprinter]", (b) => [b.firstElementChild.textContent, b.lastElementChild.textContent]);
  assert.deepEqual(await pill(), ["Executive Luxury Sprinter", cash(AIRPORT_TOTALS["sprinter-executive"].jfk)]);
  await p.click('label[for="bk-c-sprinter-white-limo"]');
  await totalIs(p, AIRPORT_TOTALS["sprinter-white-limo"].jfk);
  await p.click('label[for="bk-c-suv"]');
  await totalIs(p, jfkTotal("suv"));
  await p.addStyleTag({ content: ".bk-page{padding-bottom:100vh}" });
  await p.evaluate(() => scrollTo(0, document.getElementById("bk-cards").getBoundingClientRect().bottom + scrollY + 20));
  await p.waitForFunction(() => document.getElementById("bk-pills").classList.contains("is-on"));
  assert.deepEqual(await pill(), ["White Limo Sprinter", cash(AIRPORT_TOTALS["sprinter-white-limo"].jfk)]);
  await p.click(".bk-pill[data-c=sprinter]");
  await totalIs(p, AIRPORT_TOTALS["sprinter-white-limo"].jfk);
  assert.deepEqual([await picked(p), ...(await choice(p))], [["sprinter", "sprinter-white-limo"], "White Limo Sprinter", "Luxury Sprinter"]);
  assert.deepEqual(p.errors, []);
  await p.context().close();
});

const NY_SLOT = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const slotAt = (ms) => {
  const p = Object.fromEntries(NY_SLOT.formatToParts(new Date(Math.ceil(ms / 6e5) * 6e5)).map(({ type, value }) => [type, value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
};
const NOTICE_MS = SPRINTER_NOTICE_HOURS * 36e5;
const CLASS_KEYS = ["suv", "premium", "vip", "first", "sedan", "electric"];
const SOON_MS = 2 * 36e5;
const paidNotes = async (p, count = 3) => {
  await p.click("#bk-next");
  await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
  for (const [k, v] of Object.entries({ name: "Ana Lopez", email: "ana.lopez@example.com", phone: "+1 212 555 0100" })) await p.fill(`#bk-${k}`, v);
  await Promise.all([p.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/), payTip(p)]);
  await p.waitForFunction((n) => /\d/.test(document.getElementById("cf-total").textContent) && document.querySelectorAll("#cf-notes li").length >= n, count, { timeout: 15000 });
  return p.$$eval("#cf-notes li", (l) => l.map((x) => [x.querySelector("use").getAttribute("href"), x.textContent]));
};
const soonUrl = (at, extra = "&class=sprinter&sprinter=sprinter-limo") => `/book?trip-type=one&pickup=JFK&dropoff=${encodeURIComponent("350 5th Ave, New York, NY 10118")}&date=${at.date}&time=${at.time}${extra}`;
const notice = (p) => p.evaluate(() => ({
  cards: [...document.querySelectorAll(".bk-card")].map((l) => [l.firstChild.dataset.v || l.firstChild.value, l.classList.contains("is-small"), (l.querySelector(".bk-card__price .bk-fig") || {}).textContent]),
  ahead: [...document.querySelectorAll(".bk-card")].map((l) => (l.querySelector(".bk-card__price .bk-scope") || {}).textContent || ""),
  blocks: [...document.querySelectorAll("#quote .bk-q")].filter((e) => e.getClientRects().length).map((e) => [e.id, e.querySelector("h3").textContent, e.querySelector("p").textContent]),
  shown: ["price", "bk-next", "q-mail", "q-wa", "q-body", "bk-qnotes-f", "q-fix"].map((id) => document.getElementById(id).checkVisibility()),
  fix: document.getElementById("q-fix").textContent,
  bar: document.getElementById("bk-bar-q").textContent,
  wide: document.documentElement.scrollWidth - document.documentElement.clientWidth,
}));
const settled = (p) => p.waitForFunction(() => !document.querySelector(".bk-card__price .bk-sk") && !document.getElementById("bk-wait").textContent.startsWith("Finding") && !document.getElementById("price-total").getAttribute("aria-busy"));
const OFF = SPRINTERS.map((key) => [key, true, cash(AIRPORT_TOTALS[key].jfk)]);
const AHEAD = SPRINTERS.map(() => "Book 3 hours ahead");
const NOTICE_BLOCK = [["q-sprinter-notice", HEADINGS.sprinter, REASONS["sprinter-notice"].text]];
const QUIET = [false, false, true, true, true, true, true];

for (const width of [390, 1440]) {
  await check(`S19 at ${width} a pickup under 3 hours away turns the six Sprinter cards off like a seat limit, dimmed with each Sprinter's price and Book 3 hours ahead under it, keeps a chosen Sprinter on the vehicle step with Book a Sprinter 3 hours ahead, Change the date and no price or pay button, keeps Email and WhatsApp to reserve, and another car brings the price back`, async () => {
    const p = await open(soonUrl(slotAt(Date.now() + SOON_MS)), { width, height: 900 });
    await view(p);
    await settled(p);
    const s = await notice(p);
    assert.deepEqual(s.cards, [...CLASS_KEYS.map((cls) => [cls, false, cash(jfkTotal(cls))]), ...OFF]);
    assert.deepEqual(s.ahead, [...CLASS_KEYS.map(() => ""), ...AHEAD]);
    assert.deepEqual([await picked(p), s.blocks, s.shown, s.fix, s.bar, s.wide], [["sprinter", "sprinter-limo"], NOTICE_BLOCK, QUIET, "Change the date", "Book a Sprinter 3 hours ahead", 0]);
    assert.equal(await p.getByRole("radio", { name: `Limo Sprinter, 14 passengers ${cash(AIRPORT_TOTALS["sprinter-limo"].jfk)} Book 3 hours ahead`, exact: true }).count(), 1);
    assert.deepEqual(await p.$$eval(".bk-card.is-small picture", (x) => x.map((e) => getComputedStyle(e).opacity)), SPRINTERS.map(() => "0.6"), "the six Sprinter photos dim like a card that is too small");
    await p.click('label[for="bk-c-suv"]');
    await priceShown(p);
    await totalIs(p, jfkTotal("suv"));
    const suv = await notice(p);
    assert.deepEqual([suv.blocks, suv.shown.slice(0, 2), suv.cards.slice(6)], [[], [true, true], OFF]);
    await p.click('label[for="bk-c-sprinter-executive"]');
    await p.waitForSelector("#q-sprinter-notice", { state: "visible" });
    await settled(p);
    const back = await notice(p);
    assert.deepEqual([await picked(p), back.blocks, back.shown], [["sprinter", "sprinter-executive"], NOTICE_BLOCK, QUIET]);
    assert.deepEqual(p.errors, []);
    await p.context().close();
  });
}

for (const width of [390, 1440]) {
  await check(`S40 at ${width} the owner's same-day trip under 3 hours away, The Plaza Hotel to 14 Wainscott Main St: every Sprinter card shows its Hamptons price with Book 3 hours ahead under it, dimmed like a car that is too small, the cars keep their prices with $620.10 in the Business SUV, and choosing the Executive Luxury Sprinter keeps the notice with no price box or Continue while its card keeps the price`, async () => {
    const { HAMPTONS_FACTOR } = await import(pathToFileURL(join(ROOT, "api", "_rates.mjs")).href);
    const { distanceFare, feeOf, rateKey } = await import(pathToFileURL(join(ROOT, "api", "_trip.mjs")).href);
    const hamptons = (key) => { if (key === "vip" || Object.hasOwn(ALL_IN_RATES, key)) return cash(allInTotal(key, 987, ["NY"], ALL_IN_HAMPTONS_FACTOR)); const fare = Math.round(distanceFare(key, 987, 139) * HAMPTONS_FACTOR); return cash(fare + feeOf(fare)); };
    const at = slotAt(Date.now() + SOON_MS);
    const p = await open(`/book?trip-type=one&pickup=${encodeURIComponent("The Plaza Hotel, 768 5th Ave, New York, NY 10019")}&dropoff=${encodeURIComponent("14 Wainscott Main St, Wainscott, NY 11975")}&date=${at.date}&time=${at.time}`, { width, height: 900 });
    await view(p);
    await settled(p);
    await p.waitForFunction(() => /\$/.test(document.getElementById("bk-p-sprinter-white-limo").textContent));
    const s = await notice(p);
    const vans = SPRINTERS.map((key) => [key, true, hamptons(key)]);
    assert.deepEqual([s.cards, s.ahead], [[...CLASS_KEYS.map((cls) => [cls, false, hamptons(rateKey(cls))]), ...vans], [...CLASS_KEYS.map(() => ""), ...AHEAD]]);
    assert.deepEqual([s.cards[0][2], s.cards[2][2]], ["$620.10", "$1,129.32"]);
    assert.deepEqual([s.shown.slice(0, 2), s.wide], [[true, true], 0]);
    const fit = await p.$$eval(".bk-card.is-small .bk-card__price", (all) => all.map((x) => {
      const r = (e) => e.getBoundingClientRect();
      const [fig, scope, card] = [x.querySelector(".bk-fig"), x.querySelector(".bk-scope"), x.closest(".bk-card")];
      const apart = r(fig).bottom <= r(scope).top + 1 || r(fig).right <= r(scope).left + 1 || r(scope).right <= r(fig).left + 1;
      return apart && [fig, scope].every((e) => r(e).left >= r(card).left - 1 && r(e).right <= r(card).right + 1 && r(e).width > 0);
    }));
    assert.deepEqual(fit, SPRINTERS.map(() => true), "the price and Book 3 hours ahead sit apart inside each Sprinter card");
    assert.equal(await p.getByRole("radio", { name: `Executive Luxury Sprinter ${hamptons("sprinter-executive")} Book 3 hours ahead`, exact: true }).count(), 1);
    await p.click('label[for="bk-c-sprinter-executive"]');
    await p.waitForSelector("#q-sprinter-notice", { state: "visible" });
    await settled(p);
    const chosen = await notice(p);
    assert.deepEqual([await picked(p), chosen.blocks, chosen.shown, chosen.cards.slice(6), chosen.ahead.slice(6), chosen.bar], [["sprinter", "sprinter-executive"], NOTICE_BLOCK, QUIET, vans, AHEAD, "Book a Sprinter 3 hours ahead"]);
    await p.click('label[for="bk-c-suv"]');
    await priceShown(p);
    await totalIs(p, 62010);
    assert.deepEqual(p.errors, []);
    await p.context().close();
  });
}

await check("S20 with the pickup under 3 hours away, more passengers than a car seats no longer moves the rider into a Sprinter that is off: a Sedan picked for 4 passengers asks for a larger car that is on, and at 7 passengers, which only a Sprinter seats, the SUV stays chosen with the Sprinter notice instead of the seat block, Email and WhatsApp to reserve stay, and Change the date moves the group into a Sprinter", async () => {
  const p = await open(soonUrl(slotAt(Date.now() + SOON_MS), ""));
  await view(p);
  await totalIs(p, jfkTotal("suv"));
  await pax(p, 4);
  await totalIs(p, jfkTotal("suv"));
  await p.click('label[for="bk-c-sedan"]');
  await p.waitForSelector("#q-seats", { state: "visible" });
  assert.deepEqual([await picked(p), await p.textContent("#q-fix")], [["sedan", ""], "Show cars for 4"]);
  await p.click('label[for="bk-c-suv"]');
  await totalIs(p, jfkTotal("suv"));
  await pax(p, 7);
  await p.waitForSelector("#q-sprinter-notice", { state: "visible" });
  assert.deepEqual(await picked(p), ["suv", ""]);
  assert.doesNotMatch(await p.textContent("#bk-wait"), /Changed to/);
  await settled(p);
  const seven = await notice(p);
  assert.deepEqual([await p.isVisible("#q-seats"), seven.blocks, seven.shown, seven.fix, seven.bar, seven.cards.slice(6)], [false, NOTICE_BLOCK, QUIET, "Change the date", "Book a Sprinter 3 hours ahead", OFF], "no car seats 7 under 3 hours, so the rider is told to book a Sprinter 3 hours ahead");
  await p.click("#q-fix");
  await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "search" && !document.getElementById("bk-cal").hidden);
  assert.deepEqual(await picked(p), ["sprinter", "sprinter-executive"], "Change the date moves the 7 passengers into the Executive Luxury Sprinter, the Sprinter that opens by default");
  assert.deepEqual(p.errors, []);
  await p.context().close();
});

await check("S21 Change the date opens the calendar on the first day a Sprinter can be booked, and a pickup moved past 3 hours brings the five Sprinter cards back with their prices and the chosen Sprinter's total", async () => {
  const p = await open(soonUrl(slotAt(Date.now() + SOON_MS)));
  await view(p);
  await p.waitForSelector("#q-sprinter-notice", { state: "visible" });
  const first = await p.evaluate(() => fetch("/api/book", { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ trip_type: "one", from_text: "JFK", from_id: "jfk", to_text: "350 5th Ave, New York, NY 10118", date: "2030-01-01", time: "12:00", passengers: "1", class: "suv", action: "options" }) }).then((r) => r.json()).then((b) => (b.sprinter_from.time <= "23:50" ? b.sprinter_from.date : new Date(Date.parse(b.sprinter_from.date) + 864e5).toISOString().slice(0, 10))));
  await p.click("#q-fix");
  await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "search" && !document.getElementById("bk-cal").hidden);
  await p.waitForFunction((d) => document.activeElement.dataset.day === d, first);
  for (let i = 0; i < 3 && !(await p.$(`#bk-cal [data-day="${DATE}"]`)); i++) await p.click('#bk-cal .bk-cal__nav[data-dir="1"]');
  await p.click(`#bk-cal [data-day="${DATE}"]`);
  await p.selectOption("#bk-time", "12:40", { force: true });
  await view(p);
  await totalIs(p, AIRPORT_TOTALS["sprinter-limo"].jfk);
  await settled(p);
  const s = await notice(p);
  assert.deepEqual([s.cards.slice(6), s.blocks, s.shown.slice(0, 2)], [SPRINTERS.map((key) => [key, false, cash(AIRPORT_TOTALS[key].jfk)]), [], [true, true]]);
  assert.deepEqual(p.errors, []);
  await p.context().close();
});

await check("S22 the 3 hours are counted by the server clock: a pickup 20 minutes short of 3 hours is off and one just past 3 hours is priced, by the hour too, and a browser clock two days slow changes nothing", async () => {
  for (const [ms, off] of [[Date.now() + NOTICE_MS - 20 * 6e4, true], [Date.now() + NOTICE_MS + 6e4, false]]) {
    const p = await open(soonUrl(slotAt(ms)));
    await view(p);
    await settled(p);
    if (!off) await totalIs(p, AIRPORT_TOTALS["sprinter-limo"].jfk);
    const s = await notice(p);
    assert.deepEqual([s.cards.slice(6).map((c) => c[1]), s.blocks.length, s.shown[0]], [SPRINTERS.map(() => off), off ? 1 : 0, !off], String(off));
    assert.deepEqual(p.errors, []);
    await p.context().close();
  }
  const at = slotAt(Date.now() + SOON_MS);
  const hourly = await open(`/book?trip-type=hour&hours=4&class=sprinter&sprinter=sprinter-white-limo&pickup=${encodeURIComponent("277 Bedford Ave, Brooklyn, NY 11211")}&date=${at.date}&time=${at.time}`);
  await view(hourly);
  await settled(hourly);
  const h = await notice(hourly);
  assert.deepEqual([h.cards.slice(6), h.ahead.slice(6), h.blocks], [SPRINTERS.map((key) => [key, true, cash(total(key, 4))]), AHEAD, NOTICE_BLOCK]);
  assert.deepEqual(hourly.errors, []);
  await hourly.context().close();
  const slow = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  await slow.route((url) => !url.href.startsWith(G.base), (route) => route.fulfill({ status: 204, body: "" }));
  await slow.addInitScript(() => { const real = Date.now; Date.now = () => real() - 2 * 864e5; });
  const p = await slow.newPage();
  p.setDefaultTimeout(8000);
  await p.goto(`${G.base}${soonUrl(at)}`, { waitUntil: "load" });
  await view(p);
  await settled(p);
  const s = await notice(p);
  assert.deepEqual([s.cards.slice(6), s.blocks], [OFF, NOTICE_BLOCK]);
  await slow.close();
});

await check("S23 the server has the last word: answers rewritten to price a Sprinter 2 hours away let the rider reach the pay button, the pay post is refused and the rider lands back on the vehicles with the notice, and a saved trip whose pickup is now under 3 hours away reopens on the vehicles, not on the details", async () => {
  const at = slotAt(Date.now() + SOON_MS);
  const p = await open(soonUrl(at));
  let rewrite = true;
  const paid = [];
  await p.route("**/api/book", async (route) => {
    const body = JSON.parse(route.request().postData() || "{}");
    if (body.action === "pay") paid.push(body.date);
    if (!rewrite || body.action === "pay") return route.continue();
    return route.continue({ postData: JSON.stringify({ ...body, date: DATE, time: "12:40" }) });
  });
  await view(p);
  await totalIs(p, AIRPORT_TOTALS["sprinter-limo"].jfk);
  await p.click("#bk-next");
  await stepIs(p, "details");
  await p.fill("#bk-name", "Ana Lopez");
  await p.fill("#bk-email", "ana.lopez@example.com");
  await p.fill("#bk-phone", "212 555 0100");
  rewrite = false;
  await payTip(p);
  await stepIs(p, "options");
  await p.waitForSelector("#q-sprinter-notice", { state: "visible" });
  await settled(p);
  assert.deepEqual([paid, p.url().includes("booking-confirmed"), (await notice(p)).cards.slice(6), await p.textContent("#bk-status")], [[at.date], false, OFF, ""], "the status no longer says the payment page is opening");
  await p.unroute("**/api/book");
  const s = await open(soonUrl({ date: DATE, time: "12:40" }));
  await view(s);
  await totalIs(s, AIRPORT_TOTALS["sprinter-limo"].jfk);
  await s.click("#bk-next");
  await stepIs(s, "details");
  const saved = await s.evaluate((t) => { const b = JSON.parse(sessionStorage.getItem("nlr-book")); b.fields = { ...b.fields, date: t.date, time: t.time }; return JSON.stringify(b); }, at);
  await s.context().addInitScript((v) => sessionStorage.setItem("nlr-book", v), saved);
  await s.reload({ waitUntil: "load" });
  await stepIs(s, "options");
  await s.waitForSelector("#q-sprinter-notice", { state: "visible" });
  assert.deepEqual([await picked(s), await s.isVisible("#bk-submit"), await s.isVisible("#bk-next")], [["sprinter", "sprinter-limo"], false, false]);
  assert.deepEqual([...p.errors, ...s.errors].filter((e) => !/422/.test(e)), []);
  await p.context().close();
  await s.context().close();
});

await check("S25 Change the date then Enter on the first Sprinter day leaves only the times from the server's first Sprinter minute, clears a pickup time a Sprinter can't take and says so under the time, and the first time left prices every Sprinter, also when the pickup is already on that day, and another car brings every time back", async () => {
  for (const hours of [1.75, 2.5]) {
    const p = await open(soonUrl(slotAt(Date.now() + hours * 36e5)));
    await view(p);
    await p.waitForSelector("#q-sprinter-notice", { state: "visible" });
    await settled(p);
    await p.click("#q-fix");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "search" && !document.getElementById("bk-cal").hidden);
    const from = await p.evaluate(() => ({ date: SF.slice(0, 10), time: SF.slice(11) }));
    const day = from.time <= "23:50" ? from.date : new Date(Date.parse(from.date) + 864e5).toISOString().slice(0, 10);
    await p.waitForFunction((d) => document.activeElement.dataset.day === d, day);
    await p.keyboard.press("Enter");
    await p.waitForFunction((d) => document.getElementById("bk-date").value === d, day);
    const t = await p.evaluate(() => ({ value: document.getElementById("bk-time").value, open: [...document.getElementById("bk-time").options].filter((o) => o.value && !o.disabled).map((o) => o.value), hint: document.getElementById("bk-time-h").hidden ? "" : document.getElementById("bk-time-h").textContent }));
    if (day === from.date) assert.ok(t.open.length && t.open.every((v) => v >= from.time), JSON.stringify([t.open[0], from]));
    assert.ok(t.value === "" || `${day} ${t.value}` >= `${from.date} ${from.time}`, JSON.stringify([t.value, from]));
    if (t.value === "") {
      assert.equal(t.hint, `Book a Sprinter at least ${SPRINTER_NOTICE_HOURS} hours ahead.`);
      await p.selectOption("#bk-time", t.open[0], { force: true });
    }
    await view(p);
    await totalIs(p, AIRPORT_TOTALS["sprinter-limo"].jfk);
    await settled(p);
    const s = await notice(p);
    assert.deepEqual([s.cards.slice(6), s.blocks, s.shown.slice(0, 2)], [SPRINTERS.map((key) => [key, false, cash(AIRPORT_TOTALS[key].jfk)]), [], [true, true]], String(hours));
    if (hours === 2.5) {
      await p.click('label[for="bk-c-suv"]');
      await totalIs(p, jfkTotal("suv"));
      await p.click("#bk-edit");
      await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "search");
      const earliest = await p.evaluate(() => fetch("/api/book", { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ trip_type: "one", from_text: "JFK", from_id: "jfk", to_text: "350 5th Ave, New York, NY 10118", date: "2030-01-01", time: "12:00", passengers: "1", class: "suv", action: "options" }) }).then((r) => r.json()).then((b) => b.earliest));
      const off = await p.$$eval("#bk-time option", (o) => o.filter((x) => x.value && x.disabled).map((x) => x.value));
      assert.ok(off.every((v) => `${day} ${v}` < `${earliest.date} ${earliest.time}`), `an SUV on that day can take any time from the 30 minute online cutoff: ${JSON.stringify([off.at(-1), earliest])}`);
      const all = await p.$$eval("#bk-time option", (o) => o.filter((x) => x.value).length);
      assert.ok(off.length < all - t.open.length, "the times a Sprinter can't take are back for the SUV");
    }
    assert.deepEqual(p.errors, []);
    await p.context().close();
  }
});

await check("S29 with the server clock at 9:30 PM the first Sprinter minute is 12:30 AM the next day, so Change the date leaves none of the pickup day's times for a Sprinter, 11:30 PM included, and the next day opens from 12:30 AM", async () => {
  const at = slotAt(Date.now() + SOON_MS);
  const next = new Date(Date.parse(at.date) + 864e5).toISOString().slice(0, 10);
  const p = await open(soonUrl(at));
  await p.route("**/api/book", async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    if (body.sprinter_from) body.sprinter_from = { date: next, time: "00:30" };
    await route.fulfill({ response: res, json: body });
  });
  await view(p);
  await p.waitForSelector("#q-sprinter-notice", { state: "visible" });
  await settled(p);
  await p.click("#q-fix");
  await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "search" && !document.getElementById("bk-cal").hidden);
  await p.waitForFunction((d) => document.activeElement.dataset.day === d, next);
  const times = () => p.evaluate(() => ({ date: document.getElementById("bk-date").value, value: document.getElementById("bk-time").value, open: [...document.getElementById("bk-time").options].filter((o) => o.value && !o.disabled).map((o) => o.value), late: document.querySelector('#bk-time option[value="23:30"]').disabled }));
  assert.deepEqual(await times(), { date: at.date, value: "", open: [], late: true });
  await p.keyboard.press("Enter");
  await p.waitForFunction((d) => document.getElementById("bk-date").value === d, next);
  const t = await times();
  assert.deepEqual([t.open[0], t.open.every((v) => v >= "00:30"), t.late], ["00:30", true, false]);
  assert.deepEqual(p.errors, []);
  await p.context().close();
});

await check("S26 a Sprinter Book link with no pickup time fills in a pickup at least 3 hours ahead by the server clock, so the Sprinter it names is priced with no notice, one way and by the hour", async () => {
  for (const [path, key, cents] of [[`/book?trip-type=one&pickup=JFK&dropoff=${encodeURIComponent("350 5th Ave, New York, NY 10118")}&class=sprinter&sprinter=sprinter-limo`, "sprinter-limo", AIRPORT_TOTALS["sprinter-limo"].jfk], [`/book?trip-type=hour&hours=4&class=sprinter&sprinter=sprinter-luxury-jet&pickup=${encodeURIComponent("277 Bedford Ave, Brooklyn, NY 11211")}`, "sprinter-luxury-jet", total("sprinter-luxury-jet", 4)]]) {
    const p = await open(path);
    const when = await p.evaluate(() => [document.getElementById("bk-date").value, document.getElementById("bk-time").value]);
    await view(p);
    await totalIs(p, cents);
    await settled(p);
    const from = await p.evaluate(() => SF);
    assert.ok(when.join(" ") >= from, JSON.stringify([when, from]));
    const s = await notice(p);
    assert.deepEqual([await picked(p), s.blocks, s.shown.slice(0, 2), s.cards.slice(6).map((c) => c[1])], [["sprinter", key], [], [true, true], SPRINTERS.map(() => false)]);
    assert.deepEqual(p.errors, []);
    await p.context().close();
  }
});

await check("S27 at 320 and 390 the bar under the cards keeps Email us with the trip while the Sprinter notice is on, like every other request, with its line readable and no sideways scroll, it goes back to the price bar once another car is chosen, and Change the date in the notice opens the calendar on the first Sprinter day", async () => {
  for (const width of [320, 390]) {
    const p = await open(soonUrl(slotAt(Date.now() + SOON_MS)), { width, height: 800 });
    await view(p);
    await p.waitForSelector("#q-sprinter-notice", { state: "visible" });
    await settled(p);
    await p.evaluate(() => scrollTo(0, 0));
    await p.waitForSelector("#bk-bar-mail", { state: "visible" });
    const bar = () => p.evaluate(() => {
      const r = document.getElementById("bk-bar-mail").getBoundingClientRect(), q = document.getElementById("bk-bar-q").getBoundingClientRect();
      return [document.getElementById("bk-bar").classList.contains("is-q"), document.getElementById("bk-bar-q").textContent, document.getElementById("bk-bar-mail").textContent, r.bottom <= innerHeight, r.right <= innerWidth, r.height >= 44, q.width >= 100, document.getElementById("bk-bar-mail").getAttribute("href") === document.getElementById("q-mail").getAttribute("href"), [...document.querySelectorAll("#bk-bar button")].filter((b) => b.checkVisibility()).length, document.documentElement.scrollWidth - document.documentElement.clientWidth];
    });
    assert.deepEqual(await bar(), [true, "Book a Sprinter 3 hours ahead", "Email us", true, true, true, true, true, 0, 0], String(width));
    assert.match(decodeURIComponent(await p.getAttribute("#bk-bar-mail", "href")), /Limo Sprinter/, "the email carries the trip with its Sprinter");
    await p.click('label[for="bk-c-suv"]');
    await priceShown(p);
    await totalIs(p, jfkTotal("suv"));
    assert.deepEqual([await p.isHidden("#bk-bar-mail"), await p.evaluate(() => document.getElementById("bk-bar").classList.contains("is-q"))], [true, false]);
    await p.click('label[for="bk-c-sprinter-limo"]');
    await p.waitForSelector("#q-sprinter-notice", { state: "visible" });
    await settled(p);
    await p.click("#q-fix");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "search" && !document.getElementById("bk-cal").hidden);
    await p.waitForFunction(() => document.activeElement.dataset.day === (SF.slice(11) <= "23:50" ? SF.slice(0, 10) : new Date(Date.parse(SF.slice(0, 10)) + 864e5).toISOString().slice(0, 10)));
    assert.deepEqual(p.errors, []);
    await p.context().close();
  }
});

for (const width of [390, 1440]) {
  await check(`S28 at ${width} a Sprinter pickup under 24 hours away shows no short-notice line in the price box, only the swap note of the chosen Sprinter's size, stays priced and pays online, and the confirmation lists what is included and the after-ride line with the swap note in the trip card, and 25 hours away or under the 3 hour notice there is no busy line either`, async () => {
    const busy = (p) => p.evaluate(() => { const e = document.getElementById("price-busy"); return [e.checkVisibility(), e.textContent, document.getElementById("bk-busy"), document.documentElement.scrollWidth - document.documentElement.clientWidth, e.closest("#price") !== null]; });
    const swap = (p) => p.evaluate(() => { const e = document.getElementById("price-spn"); return [e.checkVisibility(), e.checkVisibility() ? e.innerText.trim() : ""]; });
    const note = (key) => SPRINTER_NOTES[VEHICLES[key].seats <= 10 ? 2 : 3];
    const p = await open(soonUrl(slotAt(Date.now() + 5 * 36e5)), { width, height: 900 });
    await view(p);
    await totalIs(p, AIRPORT_TOTALS["sprinter-limo"].jfk);
    await settled(p);
    assert.deepEqual(await busy(p), [false, "", null, 0, true]);
    assert.deepEqual(await swap(p), [true, note("sprinter-limo")]);
    assert.deepEqual((await notice(p)).cards.slice(6), SPRINTERS.map((key) => [key, false, cash(AIRPORT_TOTALS[key].jfk)]), "the Sprinters 5 hours away are priced");
    assert.equal(await p.isVisible("#bk-next"), true, "the Sprinter goes on to payment");
    await p.click('label[for="bk-c-suv"]');
    await totalIs(p, jfkTotal("suv"));
    assert.deepEqual([(await busy(p)).slice(0, 2), await swap(p)], [[false, ""], [false, ""]], "an SUV has no line in the price box");
    await p.click('label[for="bk-c-sprinter-white-limo"]');
    await totalIs(p, AIRPORT_TOTALS["sprinter-white-limo"].jfk);
    assert.deepEqual([(await busy(p)).slice(0, 2), await swap(p)], [[false, ""], [true, note("sprinter-white-limo")]]);
    assert.deepEqual(await paidNotes(p, 2), [["#i-check", NOTES.included], ["#i-clock", POLICY.later.airport]], "the confirmation carries no short-notice line");
    await p.waitForFunction(() => document.getElementById("cf-spn").checkVisibility());
    assert.equal(await p.textContent("#cf-spn"), note("sprinter-white-limo"));
    assert.deepEqual(p.errors, []);
    await p.context().close();
    for (const [hours, why] of [[25, "25 hours away"], [2, "under the 3 hour notice"]]) {
      const q = await open(soonUrl(slotAt(Date.now() + hours * 36e5)), { width, height: 900 });
      await view(q);
      if (hours === 25) await totalIs(q, AIRPORT_TOTALS["sprinter-limo"].jfk);
      else await q.waitForSelector("#q-sprinter-notice", { state: "visible" });
      await settled(q);
      assert.equal((await busy(q))[0], false, why);
      assert.deepEqual(q.errors, []);
      await q.context().close();
    }
  });
}

for (const width of [390, 1440]) {
  await check(`S30 at ${width} First Class under 2 hours away shows the Escalade line in the price box and stays priced and bookable online, with the line first on the confirmation under a clock icon, the line goes with another car, and 2 hours or more away it is gone`, async () => {
    const line = (p) => p.evaluate(() => { const e = document.getElementById("price-busy"); return [e.checkVisibility(), e.textContent, document.documentElement.scrollWidth - document.documentElement.clientWidth]; });
    const p = await open(soonUrl(slotAt(Date.now() + 110 * 60000), "&class=first"), { width, height: 900 });
    await view(p);
    await totalIs(p, jfkTotal("first"));
    await settled(p);
    assert.deepEqual(await line(p), [true, FIRST_BUSY, 0]);
    assert.equal(FIRST_BUSY, "If no S-Class or BMW 7 Series is free, we send a Cadillac Escalade.");
    assert.deepEqual([await p.isVisible("#bk-next"), await p.textContent("#bk-p-first .bk-fig")], [true, cash(jfkTotal("first"))], "First Class keeps its price and goes on to payment");
    await p.click('label[for="bk-c-sedan"]');
    await totalIs(p, jfkTotal("sedan"));
    assert.deepEqual((await line(p)).slice(0, 2), [false, ""]);
    await p.click('label[for="bk-c-first"]');
    await totalIs(p, jfkTotal("first"));
    assert.deepEqual((await line(p)).slice(0, 2), [true, FIRST_BUSY]);
    assert.deepEqual(await paidNotes(p), [["#i-clock", FIRST_BUSY], ["#i-check", NOTES.included], ["#i-clock", POLICY.later.airport]], "the confirmation gives the Escalade line the clock of the after-ride line, not the check of what is included, on the owner's $310 flat from Manhattan");
    assert.deepEqual(p.errors, []);
    await p.context().close();
    const q = await open(soonUrl(slotAt(Date.now() + 150 * 60000), "&class=first"), { width, height: 900 });
    await view(q);
    await totalIs(q, jfkTotal("first"));
    await settled(q);
    assert.equal((await line(q))[0], false, "150 minutes away");
    assert.deepEqual(q.errors, []);
    await q.context().close();
  });
}

await check("S24 without javascript a Sprinter under 3 hours away posts to the server and lands on the Sprinter notice message under the vehicle cards, and the same trip in an SUV goes on to payment", async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, javaScriptEnabled: false, reducedMotion: "reduce" });
  await ctx.route((url) => !url.href.startsWith(G.base), (route) => route.fulfill({ status: 204, body: "" }));
  const at = slotAt(Date.now() + SOON_MS);
  for (const [cls, want] of [["sprinter", /#e-sprinter-notice$/], ["suv", /\/booking-confirmed\?session_id=cs_mock_/]]) {
    const p = await ctx.newPage();
    p.setDefaultTimeout(8000);
    await p.goto(`${G.base}/book`, { waitUntil: "load" });
    await p.click('label[for="bk-one"]');
    await p.fill("#bk-from", "John F. Kennedy (JFK), Terminal 4");
    await p.fill("#bk-to", "350 5th Ave, New York, NY 10118");
    await p.fill("#bk-date", at.date);
    await p.selectOption("#bk-time", at.time);
    await p.check(cls === "sprinter" ? "#bk-c-sprinter-limo" : "#bk-c-suv");
    await p.fill("#bk-name", "Ana Lopez");
    await p.fill("#bk-email", "ana.lopez@example.com");
    await p.fill("#bk-phone", "212 555 0100");
    await Promise.all([p.waitForURL(want), payTip(p)]);
    if (cls === "sprinter") {
      assert.deepEqual([await p.isVisible("#e-sprinter-notice"), (await p.textContent("#e-sprinter-notice")).trim()], [true, "Book a Sprinter at least 3 hours ahead. Choose a later pickup or another car, or send us the trip."]);
      assert.deepEqual([await p.isVisible("#q-mail"), await p.isVisible("#q-wa")], [true, true], "Email and WhatsApp to reserve stay on the page");
      assert.ok(await p.evaluate(() => document.getElementById("bk-cards").contains(document.getElementById("e-sprinter-notice"))));
    }
    await p.close();
  }
  await ctx.close();
});

await page.context().close();
for (const width of [390, 1440]) {
  await check(`S41 at ${width} on a Canada trip the short-notice line wins: First Class from JFK to Place Ville Marie in Montreal under 2 hours away shows only the Escalade line in the price box and first on the confirmation, Electric Class shows the Canada line, and 2 hours or more away First Class shows the Canada line instead`, async () => {
    const line = (p) => p.evaluate(() => { const e = document.getElementById("price-busy"); return [e.checkVisibility(), e.textContent]; });
    const url = (at) => `/book?trip-type=one&pickup=JFK&dropoff=${encodeURIComponent("1 Place Ville Marie, Montreal, QC H3B 2B6")}&date=${at.date}&time=${at.time}&class=first`;
    const p = await open(url(slotAt(Date.now() + 110 * 60000)), { width, height: 900 });
    await view(p);
    await settled(p);
    await p.waitForFunction(() => !document.getElementById("price-busy").hidden);
    assert.deepEqual(await line(p), [true, FIRST_BUSY]);
    await p.click('label[for="bk-c-electric"]');
    await p.waitForFunction((t) => document.getElementById("price-busy").textContent === t && !document.getElementById("price-total").getAttribute("aria-busy"), CANADA_SWAP);
    assert.deepEqual(await line(p), [true, CANADA_SWAP]);
    await p.click('label[for="bk-c-first"]');
    await p.waitForFunction((t) => document.getElementById("price-busy").textContent === t && !document.getElementById("price-total").getAttribute("aria-busy"), FIRST_BUSY);
    await p.click("#bk-next");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
    for (const [k, v] of Object.entries({ name: "Ana Lopez", email: "ana.lopez@example.com", phone: "+1 212 555 0100" })) await p.fill(`#bk-${k}`, v);
    await Promise.all([p.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/), payTip(p)]);
    await p.waitForFunction((t) => /\d/.test(document.getElementById("cf-total").textContent) && document.querySelector("#cf-notes li")?.textContent === t, FIRST_BUSY, { timeout: 15000 });
    const notes = await p.$$eval("#cf-notes li", (l) => l.map((x) => [x.querySelector("use").getAttribute("href"), x.textContent]));
    assert.deepEqual([notes[0], notes.some(([, t]) => t === CANADA_SWAP)], [["#i-clock", FIRST_BUSY], false]);
    assert.deepEqual(p.errors, []);
    await p.context().close();
    const q = await open(url(slotAt(Date.now() + 150 * 60000)), { width, height: 900 });
    await view(q);
    await settled(q);
    await q.waitForFunction(() => !document.getElementById("price-busy").hidden);
    assert.deepEqual(await line(q), [true, CANADA_SWAP], "150 minutes away");
    assert.deepEqual(q.errors, []);
    await q.context().close();
  });
}

const FIRST_BLOCK = [["q-first-notice", HEADINGS.first, REASONS["first-notice"].text]];
const FIRST_AHEAD = ["", "", "", "Book 90 minutes ahead", "", ""];
for (const width of [390, 1440]) {
  await check(`S42 at ${width} a pickup an hour away prices and pays the Executive Sedan, Business SUV, Business Premium SUV, VIP First Class SUV and Electric Class, dims First Class with its price and Book 90 minutes ahead, keeps a chosen First Class on the vehicle step with Book First Class 90 minutes ahead, Change the time and no price or pay button, and keeps the five Sprinters off with Book 3 hours ahead`, async () => {
    const p = await open(soonUrl(slotAt(Date.now() + 60 * 60000), "&class=first"), { width, height: 900 });
    await view(p);
    await settled(p);
    await p.waitForSelector("#q-first-notice", { state: "visible" });
    const s = await notice(p);
    assert.deepEqual(s.cards, [...CLASS_KEYS.map((cls) => [cls, cls === "first", cash(jfkTotal(cls))]), ...OFF]);
    assert.deepEqual(s.ahead, [...FIRST_AHEAD, ...AHEAD]);
    assert.deepEqual([await picked(p), s.blocks, s.shown, s.fix, s.bar, s.wide], [["first", ""], FIRST_BLOCK, QUIET, "Change the time", "Book First Class 90 minutes ahead", 0]);
    assert.equal(await p.getByRole("radio", { name: `First Class ${cash(jfkTotal("first"))} Book 90 minutes ahead`, exact: true }).count(), 1);
    for (const cls of ["suv", "premium", "vip", "sedan", "electric"]) {
      await p.click(`label[for="bk-c-${cls}"]`);
      await priceShown(p);
      await totalIs(p, jfkTotal(cls));
      const on = await notice(p);
      assert.deepEqual([on.blocks, on.shown.slice(0, 2), on.ahead.slice(3, 4), on.cards.slice(6)], [[], [true, true], ["Book 90 minutes ahead"], OFF], cls);
    }
    await p.click('label[for="bk-c-first"]');
    await p.waitForSelector("#q-first-notice", { state: "visible" });
    await settled(p);
    assert.deepEqual([(await notice(p)).blocks, (await notice(p)).shown], [FIRST_BLOCK, QUIET]);
    await p.click("#q-fix");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "search");
    assert.deepEqual(p.errors, []);
    await p.context().close();
  });
}

for (const width of [390, 1440]) {
  await check(`S43 at ${width} the earliest pickup 35 to 45 minutes away fills in by itself, the Business SUV pays online there and the confirmation says the car is confirmed shortly, while First Class at that time keeps its price with Book 90 minutes ahead`, async () => {
    const p = await open(`/book?trip-type=one&pickup=JFK&dropoff=${encodeURIComponent("350 5th Ave, New York, NY 10118")}&class=suv`, { width, height: 900 });
    await p.waitForFunction(() => document.getElementById("bk-date").value && document.getElementById("bk-time").value);
    const [date, time] = await p.evaluate(() => [document.getElementById("bk-date").value, document.getElementById("bk-time").value]);
    const ahead = await p.evaluate(([d, t]) => wi(d, t) - Date.now(), [date, time]);
    assert.ok(ahead > 34 * 60000 && ahead <= 45 * 60000, `${date} ${time} is ${ahead / 60000} minutes away`);
    await view(p);
    await settled(p);
    await priceShown(p);
    await totalIs(p, jfkTotal("suv"));
    const s = await notice(p);
    assert.deepEqual([s.blocks, s.shown.slice(0, 2), s.ahead], [[], [true, true], [...FIRST_AHEAD, ...AHEAD]]);
    await p.click("#bk-next");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
    for (const [k, v] of Object.entries({ name: "Ana Lopez", email: "ana.lopez@example.com", phone: "+1 212 555 0100" })) await p.fill(`#bk-${k}`, v);
    await Promise.all([p.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/), payTip(p)]);
    await p.waitForFunction(() => /\d/.test(document.getElementById("cf-total").textContent), null, { timeout: 15000 });
    assert.equal(await p.textContent("#cf-total"), cash(jfkTotal("suv")));
    await p.waitForFunction(() => document.getElementById("cf-confirm").textContent === document.getElementById("cf-confirm").dataset.soon);
    assert.equal(await p.textContent("#cf-confirm"), "Your pickup is soon. Your driver's name and phone number come by email as soon as a driver is assigned.");
    assert.deepEqual(p.errors, []);
    await p.context().close();
  });
}

for (const width of [390, 1440]) {
  await check(`S44 at ${width} five passengers an hour away see First Class as too small with Seats 3 like the Executive Sedan and Electric Class, not Book 90 minutes ahead, the Business SUV still pays, and back at three passengers First Class shows its price with Book 90 minutes ahead`, async () => {
    const p = await open(soonUrl(slotAt(Date.now() + 60 * 60000), "&class=suv&passengers=5"), { width, height: 900 });
    await view(p);
    await settled(p);
    await priceShown(p);
    await totalIs(p, jfkTotal("suv"));
    const s = await notice(p);
    assert.deepEqual(s.cards.slice(0, 6), [["suv", false, cash(jfkTotal("suv"))], ["premium", false, cash(jfkTotal("premium"))], ["vip", false, cash(jfkTotal("vip"))], ["first", true, "Seats 3"], ["sedan", true, "Seats 3"], ["electric", true, "Seats 3"]]);
    assert.deepEqual([s.ahead.slice(0, 6), s.blocks, s.shown.slice(0, 2)], [["", "", "", "", "", ""], [], [true, true]]);
    await pax(p, 3);
    await p.waitForFunction(() => /\$/.test(document.getElementById("bk-p-first").textContent));
    await settled(p);
    const t = await notice(p);
    assert.deepEqual([t.cards[3], t.ahead[3]], [["first", true, cash(jfkTotal("first"))], "Book 90 minutes ahead"]);
    assert.deepEqual(p.errors, []);
    await p.context().close();
  });
}

await check("S50 a link for a Sprinter by the hour opens Duration at the live Sprinter minimum: where the minimum is 5 hours, a link with no hours and an older link with 4 hours open By the hour at 5 hours with the Sprinter they name, a link for 6 hours keeps 6, and the Book links of /services and /limousine-service-nyc name no hours and open at 5 hours too", async () => {
  const live = async (path) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
    await ctx.route((url) => !url.href.startsWith(G.base), (route) => route.fulfill({ status: 204, body: "" }));
    await ctx.route((url) => url.href.startsWith(G.base) && !/^\/(api|assets|fleet)\//.test(url.pathname) && !/\.\w+$/.test(url.pathname), async (route) => {
      const res = await route.fetch();
      const headers = Object.fromEntries(Object.entries(res.headers()).filter(([k]) => !["speculation-rules", "content-encoding", "content-length"].includes(k)));
      const html = await res.text();
      await route.fulfill({ status: res.status(), headers, body: new URL(route.request().url()).pathname === "/book" ? html.replaceAll('data-min="4"', 'data-min="5"') : html });
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    page.errors = [];
    page.on("pageerror", (e) => page.errors.push(e.message));
    await page.goto(`${G.base}${path}`, { waitUntil: "load" });
    return page;
  };
  const form = (page) => page.evaluate(() => [location.pathname, document.getElementById("bk-hour").checked, document.getElementById("bk-hours").value, document.getElementById("bk-sprinter").value, document.querySelectorAll('[data-min="5"]').length]);
  for (const [link, want] of [
    ["/book?trip-type=hour&class=sprinter", ["/book", true, "5", "sprinter-executive", 6]],
    ["/book?trip-type=hour&hours=4&class=sprinter&sprinter=sprinter-white-limo", ["/book", true, "5", "sprinter-white-limo", 6]],
    ["/book?trip-type=hour&class=sprinter&sprinter=sprinter-luxury-jet", ["/book", true, "5", "sprinter-luxury-jet", 6]],
    ["/book?trip-type=hour&hours=6&class=sprinter", ["/book", true, "6", "sprinter-executive", 6]],
  ]) {
    const p = await live(link);
    assert.deepEqual(await form(p), want, link);
    assert.deepEqual(p.errors, [], link);
    await p.context().close();
  }
  for (const [path, sel, key] of [["/services", '#weddings a.lnk[href*="class=sprinter"]', "sprinter-executive"], ["/services", '#prom a.lnk[href*="class=sprinter"]', "sprinter-executive"], ["/limousine-service-nyc", 'main .fleet-card a.lnk[href*="class=sprinter"]', "sprinter-white-limo"]]) {
    const p = await live(path);
    const href = await p.getAttribute(sel, "href");
    assert.ok(!new URLSearchParams(href.split("?")[1]).has("hours"), `${path}: ${href}`);
    await Promise.all([p.waitForURL((u) => u.pathname === "/book"), p.click(sel)]);
    await p.waitForFunction(() => document.getElementById("book-form").classList.contains("is-js"));
    assert.deepEqual(await form(p), ["/book", true, "5", key, 6], `${path}: ${href}`);
    assert.deepEqual(p.errors, [], path);
    await p.context().close();
  }
});

await browser.close();
if (failures) {
  console.error(`\n${failures} sprinter browser assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll sprinter browser tests passed");
process.exit(0);
