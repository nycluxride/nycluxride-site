import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const { VEHICLES, CLASSES } = await import(pathToFileURL(join(ROOT, "api", "_rates.mjs")).href);
const { SPRINTER_NOTES, CANADA_SWAP, VIP_NOTE } = await import(pathToFileURL(join(ROOT, "api", "_copy.mjs")).href);
const NOTE = (v) => SPRINTER_NOTES[VEHICLES[v].seats <= 10 ? 2 : 3];
const SUVS = /If a Sprinter is not available/;
const ENV_KEYS = ["BOOK_MOCK", "PAYMENTS_ENABLED", "PAY_BLACKOUT_DATES", "STRIPE_SECRET_KEY", "VERCEL_ENV", "GOOGLE_MOCK", "FLIGHT_MOCK", "MAP_MOCK", "GOOGLE_MAPS_JS", "GOOGLE_MAPS_SERVER_KEY", "GOOGLE_MAPS_BROWSER_KEY", "GOOGLE_MAPS_SIGNING_SECRET", "SMTP_USER", "SMTP_PASS"];
const SPRINTERS = Object.keys(VEHICLES).filter((key) => VEHICLES[key].cls === "sprinter");
const OTHERS = Object.keys(CLASSES).filter((cls) => cls !== "sprinter");
const OWN = (v) => (v === "vip" ? VIP_NOTE : null);
const DATE = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + 3 * 864e5));
const ONE_URL = `/book?trip-type=one&pickup=JFK&dropoff=${encodeURIComponent("350 5th Ave, New York, NY 10118")}&date=${DATE}&time=12:40`;
const CANADA_URL = `/book?trip-type=one&pickup=JFK&dropoff=${encodeURIComponent("CN Tower, 290 Bremner Blvd, Toronto, ON M5V 3L9")}&date=${DATE}&time=10:00`;
const HOURLY_URL = `/book?trip-type=hour&pickup=${encodeURIComponent("277 Bedford Ave, Brooklyn, NY 11211")}&hours=4&date=${DATE}&time=12:40`;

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

async function open(browser, path, viewport) {
  const ctx = await browser.newContext({ viewport, reducedMotion: "reduce" });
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
}
async function pick(page, id) {
  await page.click(`label[for="bk-c-${id}"]`);
  await page.waitForFunction((v) => (document.querySelector("[name=class]:checked").dataset.v || document.querySelector("[name=class]:checked").value) === v && !document.getElementById("price").hidden && /\d/.test(document.getElementById("price-total").textContent), id);
  await settled(page);
}

const cardNotes = (page) => page.evaluate(() => [...document.querySelectorAll("#bk-cards label.bk-card")].map((card) => {
  const note = card.querySelector(".bk-card__note");
  const r = card.getBoundingClientRect();
  const n = note && note.getBoundingClientRect();
  const parts = [...card.querySelectorAll(".bk-card__name,.bk-card__model,.bk-card__cap,.bk-card__bags,.bk-card__price>*")].filter((e) => e.getClientRects().length).map((e) => e.getBoundingClientRect());
  return {
    v: card.firstChild.dataset.v || card.firstChild.value,
    shown: card.checkVisibility(),
    note: note ? note.textContent : null,
    seen: !!note && note.checkVisibility(),
    inside: !!n && n.width > 0 && n.left >= r.left && n.right <= r.right && n.top >= r.top && n.bottom <= r.bottom,
    clear: !!n && parts.every((p) => p.bottom <= n.top + 0.5 || p.top >= n.bottom - 0.5 || p.right <= n.left || p.left >= n.right),
    size: note ? parseFloat(getComputedStyle(note).fontSize) : 0,
    text: card.innerText,
  };
}));
const priceNote = (page) => page.evaluate(() => {
  const e = document.getElementById("price-spn");
  return [e.checkVisibility(), e.checkVisibility() ? e.innerText.trim() : "", e.closest("#price") !== null, document.documentElement.scrollWidth - document.documentElement.clientWidth];
});
const confirmNote = (page) => page.evaluate(() => {
  const e = document.getElementById("cf-spn");
  return [e.checkVisibility(), e.textContent, e.parentElement.id, e.previousElementSibling.id, document.documentElement.scrollWidth - document.documentElement.clientWidth];
});
async function payAndConfirm(page) {
  await page.click("#bk-next");
  await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
  for (const [k, v] of Object.entries({ name: "Ana Lopez", email: "ana.lopez@example.com", phone: "+1 212 555 0100" })) await page.fill(`#bk-${k}`, v);
  await Promise.all([page.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/), payTip(page)]);
  await page.waitForFunction(() => /\d/.test(document.getElementById("cf-total").textContent) && !document.getElementById("cf-trip").hidden && document.querySelectorAll("#cf-rows dt").length > 1, null, { timeout: 15000 });
}

const ENGINES = [["chromium", await chromium.launch()], ["webkit", await webkit.launch()]];

for (const [engine, browser] of ENGINES) {
  for (const width of [390, 1440]) {
    const viewport = { width, height: width === 390 ? 844 : 900 };

    await check(`N1 ${engine} ${width}: each of the six Sprinter cards shows the swap note of its size in its own row inside the card, two SUVs for 8 and 10 seats and three SUVs for 14, all six shown at once, and no other car or coach shows one`, async () => {
      const p = await open(browser, ONE_URL, viewport);
      await view(p);
      const notes = await cardNotes(p);
      assert.deepEqual(notes.map((n) => n.v), [...OTHERS, ...SPRINTERS]);
      for (const n of notes.slice(0, OTHERS.length)) assert.deepEqual([n.note, SUVS.test(n.text)], [OWN(n.v), false], n.v);
      assert.equal(await p.locator("#bk-sx").count(), 0, "no 4 more Sprinters row");
      assert.equal(await p.evaluate(() => [...document.querySelectorAll(".bk-coach")].filter((c) => /SUVs/.test(c.innerText)).length), 0, "the coach cards have no such line");
      for (const n of notes.slice(OTHERS.length)) assert.deepEqual([n.shown, n.note, n.seen, n.inside, n.clear, n.size >= 14], [true, NOTE(n.v), true, true, true, true], `${n.v}: ${JSON.stringify(n)}`);
      for (const n of notes.slice(0, OTHERS.length)) assert.equal(n.note, OWN(n.v), n.v);
      const vip = notes.find((n) => n.v === "vip");
      assert.deepEqual([vip.shown, vip.note, vip.seen, vip.inside, vip.clear, vip.size >= 14], [true, VIP_NOTE, true, true, true, true], `the VIP First Class SUV note sits in its own row inside its card: ${JSON.stringify(vip)}`);
      assert.equal((await priceNote(p))[3], 0, "no sideways scroll");
      assert.deepEqual(p.errors, []);
      await p.context().close();
    });

    await check(`N2 ${engine} ${width}: by the hour, the line sits under the 4 hours minimum and the bags without touching them on every Sprinter card`, async () => {
      const p = await open(browser, HOURLY_URL, viewport);
      await view(p);
      const notes = await cardNotes(p);
      for (const n of notes.slice(OTHERS.length)) assert.deepEqual([n.note, n.seen, n.inside, n.clear], [NOTE(n.v), true, true, true], `${n.v}: ${JSON.stringify(n)}`);
      for (const n of notes.slice(0, OTHERS.length)) assert.equal(n.note, OWN(n.v), n.v);
      const vip = notes.find((n) => n.v === "vip");
      assert.deepEqual([vip.shown, vip.note, vip.seen, vip.inside, vip.clear, vip.size >= 14], [true, VIP_NOTE, true, true, true, true], `the VIP First Class SUV note sits in its own row inside its card: ${JSON.stringify(vip)}`);
      assert.deepEqual(p.errors, []);
      await p.context().close();
    });

    await check(`N3 ${engine} ${width}: the price box shows the one swap note of the chosen Sprinter's size, on the vehicle step and on the details step next to Book and pay online, and drops it for every other car`, async () => {
      const p = await open(browser, ONE_URL, viewport);
      await view(p);
      assert.deepEqual((await priceNote(p)).slice(0, 3), [false, "", true], "the Business SUV has no line");
      for (const v of SPRINTERS) {
        await pick(p, v);
        assert.deepEqual(await priceNote(p), [true, NOTE(v), true, 0], v);
        for (const cls of OTHERS) {
          await pick(p, cls);
          assert.equal((await priceNote(p))[0], false, `${cls} after ${v}`);
        }
      }
      await pick(p, "sprinter-white-limo");
      const box = await p.evaluate(() => { const n = document.getElementById("price-spn").getBoundingClientRect(), b = document.getElementById("bk-next").getBoundingClientRect(); return n.bottom <= b.top; });
      assert.ok(box, "the line sits above Continue");
      await p.click("#bk-next");
      await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
      assert.deepEqual([...(await priceNote(p)).slice(0, 2), await p.isVisible("#bk-submit")], [true, NOTE("sprinter-white-limo"), true], "the details step keeps the line beside Book and pay online");
      assert.deepEqual(p.errors, []);
      await p.context().close();
    });

    await check(`N4 ${engine} ${width}: the confirmation page shows the swap note of the paid Sprinter's size in the trip card, three SUVs for the Presidential and two for the White Limo, also in a new tab that only has the server's booking, and none for a paid Business SUV`, async () => {
      const p = await open(browser, ONE_URL, viewport);
      await view(p);
      await pick(p, "sprinter-presidential");
      await payAndConfirm(p);
      assert.deepEqual(await confirmNote(p), [true, NOTE("sprinter-presidential"), "cf-trip", "cf-rows", 0]);
      const id = await p.evaluate(() => JSON.parse(sessionStorage.getItem("nlr-cf")).id);
      assert.match(id, /^cs_mock_\d{8}$/);
      assert.deepEqual(p.errors, []);
      await p.context().close();
      const fresh = await open(browser, `/booking-confirmed?session_id=${id}`, viewport);
      await fresh.waitForFunction(() => /\d/.test(document.getElementById("cf-total").textContent) && !document.getElementById("cf-trip").hidden && document.querySelectorAll("#cf-rows dt").length > 1, null, { timeout: 15000 });
      assert.deepEqual(await confirmNote(fresh), [true, NOTE("sprinter-presidential"), "cf-trip", "cf-rows", 0], "a tab without the saved form reads the note from the server's answer");
      assert.deepEqual(fresh.errors, []);
      await fresh.context().close();
      const w = await open(browser, ONE_URL, viewport);
      await view(w);
      await pick(w, "sprinter-white-limo");
      await payAndConfirm(w);
      assert.deepEqual(await confirmNote(w), [true, NOTE("sprinter-white-limo"), "cf-trip", "cf-rows", 0]);
      assert.deepEqual(w.errors, []);
      await w.context().close();
      const q = await open(browser, ONE_URL, viewport);
      await view(q);
      await pick(q, "suv");
      await payAndConfirm(q);
      assert.deepEqual((await confirmNote(q)).slice(0, 2), [false, ""]);
      assert.equal(await q.evaluate(() => /SUVs/.test(document.body.innerText)), false, "a Business SUV booking never shows a swap note");
      assert.deepEqual(q.errors, []);
      await q.context().close();
    });

    await check(`N6 ${engine} ${width}: on a Canada trip a Sprinter shows only the Canada line, in the price box with no swap note beside it and on the confirmation with no swap note in the trip card, also in a new tab, while its card keeps the size note`, async () => {
      const p = await open(browser, CANADA_URL, viewport);
      await view(p);
      for (const v of ["sprinter-executive", "sprinter-white-limo"]) {
        await pick(p, v);
        await p.waitForFunction(() => !document.getElementById("price-busy").hidden);
        assert.deepEqual([await p.textContent("#price-busy"), (await priceNote(p)).slice(0, 2)], [CANADA_SWAP, [false, ""]], v);
        assert.equal(await p.evaluate(() => [...document.querySelectorAll("#price p")].filter((e) => e.checkVisibility() && /SUVs|similar vehicle/.test(e.innerText)).length), 1, v);
      }
      assert.equal((await cardNotes(p)).find((n) => n.v === "sprinter-white-limo").note, NOTE("sprinter-white-limo"));
      await payAndConfirm(p);
      await p.waitForFunction(() => document.querySelectorAll("#cf-notes li").length > 0);
      const seen = () => p.evaluate(() => ({ spn: document.getElementById("cf-spn").checkVisibility(), notes: [...document.querySelectorAll("#cf-notes li")].map((l) => l.textContent), suvs: /SUVs/.test(document.body.innerText) }));
      assert.deepEqual(await seen(), { spn: false, notes: [CANADA_SWAP, ...(await seen()).notes.slice(1)], suvs: false });
      const id = await p.evaluate(() => JSON.parse(sessionStorage.getItem("nlr-cf")).id);
      assert.deepEqual(p.errors, []);
      await p.context().close();
      const fresh = await open(browser, `/booking-confirmed?session_id=${id}`, viewport);
      await fresh.waitForFunction(() => /\d/.test(document.getElementById("cf-total").textContent) && document.querySelectorAll("#cf-notes li").length > 0, null, { timeout: 15000 });
      assert.deepEqual(await fresh.evaluate(() => [document.getElementById("cf-spn").checkVisibility(), document.querySelector("#cf-notes li").textContent, /SUVs/.test(document.body.innerText)]), [false, CANADA_SWAP, false]);
      assert.deepEqual(fresh.errors, []);
      await fresh.context().close();
    });

    await check(`N5 ${engine} ${width}: without JavaScript the six Sprinter cards show, each with the swap note of its size in its own row inside the card, and no other car or coach has one`, async () => {
      const ctx = await browser.newContext({ viewport, reducedMotion: "reduce", javaScriptEnabled: false });
      await ctx.route((url) => !url.href.startsWith(G.base), (route) => route.fulfill({ status: 204, body: "" }));
      const p = await ctx.newPage();
      await p.goto(`${G.base}/book`, { waitUntil: "load" });
      const notes = await cardNotes(p);
      assert.deepEqual(notes.map((n) => n.v), [...OTHERS, ...SPRINTERS]);
      for (const n of notes.slice(0, OTHERS.length)) assert.deepEqual([n.note, SUVS.test(n.text)], [OWN(n.v), false], n.v);
      for (const n of notes.slice(OTHERS.length)) assert.deepEqual([n.shown, n.note, n.seen, n.inside, n.clear, n.size >= 14], [true, NOTE(n.v), true, true, true, true], `${n.v}: ${JSON.stringify(n)}`);
      const vip = notes.find((n) => n.v === "vip");
      assert.deepEqual([vip.shown, vip.note, vip.seen, vip.inside, vip.clear, vip.size >= 14], [true, VIP_NOTE, true, true, true, true], `the VIP First Class SUV note sits in its own row inside its card: ${JSON.stringify(vip)}`);
      assert.equal(await p.evaluate(() => [...document.querySelectorAll(".bk-coach")].filter((c) => /SUVs/.test(c.innerText)).length), 0, "the coach cards have no such line");
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, "no sideways scroll");
      await ctx.close();
    });
  }
}

for (const [engine, browser] of ENGINES) {
  for (const width of [1024, 1280, 1440]) {
    await check(`N7 ${engine} ${width}: when 7 passengers move the ride to a Sprinter, the car name in the price box keeps its row on one line, the Changed to note does not sit over it and is still read out`, async () => {
      const p = await open(browser, ONE_URL, { width, height: 900 });
      await view(p);
      for (let i = 0; i < 6; i++) await p.click('#bk-pax-f [aria-label="More passengers"]');
      await p.waitForFunction(() => document.querySelector("[name=class]:checked").value === "sprinter");
      await settled(p);
      const seen = await p.evaluate(() => {
        const pay = document.getElementById("bk-choice").parentElement, choice = document.getElementById("bk-choice"), wait = document.getElementById("bk-wait");
        const s = getComputedStyle(pay), c = choice.getBoundingClientRect(), w = wait.getBoundingClientRect();
        const hit = document.elementFromPoint(w.left + w.width / 2, w.top + w.height / 2);
        return { room: Math.round(pay.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight) - parseFloat(s.columnGap)), width: Math.round(c.width), height: Math.round(c.height), name: choice.firstChild.textContent, over: !!hit && wait.contains(hit), said: wait.textContent };
      });
      assert.ok(seen.width >= seen.room - 1, `the car name has its row: ${JSON.stringify(seen)}`);
      assert.ok(seen.height <= 30, `the name takes one line: ${JSON.stringify(seen)}`);
      assert.equal(seen.over, false, `the note does not sit over the car name: ${JSON.stringify(seen)}`);
      assert.match(seen.said, new RegExp(`^Changed to ${seen.name} for 7 passengers\\.`));
      assert.deepEqual(p.errors, []);
      await p.context().close();
    });
  }
}

for (const [, browser] of ENGINES) await browser.close();
if (failures) {
  console.error(`\n${failures} Sprinter note browser test(s) failed`);
  process.exit(1);
}
console.log("\nAll Sprinter note browser tests passed");
process.exit(0);
