import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const { TERMINALS, localById } = await import(pathToFileURL(join(ROOT, "api", "_places.mjs")).href);
const ENV_KEYS = ["BOOK_MOCK", "PAYMENTS_ENABLED", "PAY_BLACKOUT_DATES", "STRIPE_SECRET_KEY", "VERCEL_ENV", "GOOGLE_MOCK", "FLIGHT_MOCK", "MAP_MOCK", "GOOGLE_MAPS_JS", "GOOGLE_MAPS_SERVER_KEY", "GOOGLE_MAPS_BROWSER_KEY", "GOOGLE_MAPS_SIGNING_SECRET", "PRICES_LIVE", "DISCOUNT_CODES"];
const DATE = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + 5 * 864e5));
const RDATE = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + 8 * 864e5));
const MAN = "350 5th Ave, New York, NY 10118";
const ME = { name: "Ana Lopez", email: "ana.lopez@example.com", phone: "+1 212 555 0100" };
const url = (from, to, extra = "") => `/book?${/trip-type=/.test(extra) ? "" : "trip-type=one&"}pickup=${encodeURIComponent(from)}${to ? `&dropoff=${encodeURIComponent(to)}` : ""}&date=${DATE}&time=12:40${extra}`;
const options = (zone) => ["Not sure yet", ...TERMINALS[zone].map((t) => `Terminal ${t}`)];
const JFK = localById("jfk").label;
const EWR = localById("ewr").label;
const RETURN_HINT = { from: "Your return drop-off uses this terminal too.", to: "Your return pickup uses this terminal too." };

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
  await ctx.route((u) => !u.href.startsWith(G.base), (route) => route.fulfill({ status: 204, body: "" }));
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  page.errors = [];
  page.bodies = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/Failed to (load resource|preconnect)/.test(m.text()) && page.errors.push(m.text()));
  page.on("request", (r) => r.url().endsWith("/api/book") && r.method() === "POST" && page.bodies.push(r.postDataJSON()));
  await page.goto(`${G.base}${path}`, { waitUntil: "load" });
  return { ctx, page };
}

const settled = (page) => page.waitForFunction(() => !document.getElementById("price-total").getAttribute("aria-busy") && !document.getElementById("bk-wait").textContent.startsWith("Finding") && !document.querySelector(".bk-card__price .bk-sk"));
async function details(page) {
  await page.click("#bk-view");
  await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "options" && /\d/.test(document.getElementById("bk-p-suv").textContent));
  await settled(page);
  if (await page.isVisible("#bk-sx")) await page.click("#bk-sx");
  await page.waitForFunction(() => !document.getElementById("price").hidden && /\d/.test((document.getElementById("price-total").firstChild || {}).textContent));
  await page.click("#bk-next");
  await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
}
const field = (page, end) => page.evaluate((k) => {
  const f = document.getElementById(`bk-${k}-term-f`);
  const s = document.getElementById(`bk-${k}-term`);
  return { shown: Boolean(f) && f.checkVisibility(), label: f ? f.querySelector("label").textContent : "", options: s ? [...s.options].map((o) => o.textContent) : [], value: s ? s.value : null, named: s ? s.name : "" };
}, end);
const ends = (page) => page.evaluate(() => ["from", "from-id", "from-ticket", "to", "to-id", "to-ticket"].map((id) => document.getElementById(`bk-${id}`).value));
const shown = (page) => page.evaluate(() => (document.getElementById("bk-tot-v").textContent || "").trim());
const review = (page) => page.evaluate(() => document.getElementById("bk-check-route").textContent.replace(/\s+/g, " "));
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const hint = (page, end) => page.evaluate((k) => [...document.querySelectorAll(`#bk-${k}-term-f > p.field__hint`)].map((p) => [p.textContent, p.checkVisibility()]), end);
const choose = async (page, end, terminal) => {
  await page.selectOption(`#bk-${end}-term`, terminal);
  await page.waitForFunction(([k, t]) => document.getElementById(`bk-${k}-term`).value === t, [end, terminal]);
};
async function pay(page) {
  for (const [k, v] of Object.entries(ME)) await page.fill(`#bk-${k}`, v);
  await Promise.all([page.waitForURL(/\/booking-confirmed/), payTip(page)]);
  return page.bodies.filter((b) => b.action === "pay").at(-1);
}
const scrollIdle = (page) => page.waitForFunction(() => new Promise((ok) => { let y = scrollY, n = 0; const t0 = performance.now(); const t = () => (scrollY === y ? ++n : ((y = scrollY), (n = 0)), n > 8 && performance.now() - t0 > 200 ? ok(true) : requestAnimationFrame(t)); requestAnimationFrame(t); }), null, { timeout: 6000 });
async function pickDate(page, btn, iso) {
  if (!(await page.evaluate((b) => { const k = document.getElementById("bk-cal"); return !k.hidden && k.previousElementSibling === document.querySelector(b); }, btn))) await page.click(btn);
  await scrollIdle(page);
  for (let i = 0; i < 14 && !(await page.$(`#bk-cal [data-day="${iso}"]`)); i++) {
    const back = await page.evaluate((day) => { const first = document.querySelector("#bk-cal [data-day]"); return Boolean(first) && day < first.dataset.day; }, iso);
    await page.click(`#bk-cal .bk-cal__nav[data-dir="${back ? -1 : 1}"]`);
  }
  await page.click(`#bk-cal [data-day="${iso}"]`);
}
async function setTime(page, v, sel) {
  if (!(await page.isVisible(`${sel}-btn`))) return page.selectOption(sel, v);
  if ((await page.getAttribute(`${sel}-btn`, "aria-expanded")) !== "true") await page.click(`${sel}-btn`);
  const o = page.locator(`#bk-tm [role=option][data-v="${v}"]`);
  await page.waitForFunction(() => getComputedStyle(document.getElementById("bk-tm")).opacity === "1");
  await scrollIdle(page);
  await o.evaluate((x) => { const l = x.closest("[role=listbox]"), a = x.getBoundingClientRect(), b = l.getBoundingClientRect(); l.scrollTop += a.top - b.top - (b.height - a.height) / 2; });
  await o.click();
  await page.waitForFunction(([s, x]) => document.querySelector(s).value === x && document.getElementById("bk-tm").hidden, [sel, v]);
}
async function addReturn(page) {
  if (await page.isChecked("#bk-return")) await page.click('label[for="bk-one"]');
  await page.click('label[for="bk-return"]');
  await pickDate(page, "#bk-rdate-btn", RDATE);
  await setTime(page, "18:00", "#bk-rtime");
}
const layout = (page) => page.evaluate(() => {
  const det = document.getElementById("bk-det");
  const box = (el) => {
    const r = el.getBoundingClientRect();
    return { id: el.id || el.className, left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
  };
  const cols = getComputedStyle(det).gridTemplateColumns.split(" ").filter(Boolean).length;
  const picks = ["bk-dflight-f", "bk-from-term-f", "bk-to-term-f"].map((id) => document.getElementById(id)).filter((el) => el.checkVisibility());
  const others = [...det.children].filter((el) => el.checkVisibility() && el.getBoundingClientRect().height > 0);
  const parts = picks.map((f) => {
    const label = f.querySelector("label");
    const control = f.querySelector("select, input");
    const hints = [...f.querySelectorAll(":scope > p.field__hint")].filter((p) => p.checkVisibility());
    const cs = getComputedStyle(control);
    return { id: f.id, field: box(f), label: box(label), control: box(control), hints: hints.map(box), font: parseFloat(cs.fontSize), labelText: label.textContent };
  });
  return { cols, det: box(det), view: document.documentElement.clientWidth, parts, others: others.map(box), name: box(document.getElementById("bk-name")) };
});
const overlap = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

const ENGINES = [["chromium", await chromium.launch()], ["webkit", await webkit.launch()]];

for (const [engine, browser] of ENGINES) {
  for (const width of [390, 1440]) {
    const viewport = { width, height: width === 390 ? 844 : 900 };
    const at = `${engine} ${width}`;

    await check(`TMB1 ${at}: a ride to JFK shows Drop-off terminal with Not sure yet and JFK Terminals 1, 4, 5, 6 and 8 and no Pickup terminal, each choice writes the drop-off text the way the place list does and keeps the JFK row and the total, and Pay sends the drop-off with its terminal and no new field`, async () => {
      const { ctx, page } = await open(browser, url(MAN, "JFK"), viewport);
      await details(page);
      const total = await shown(page);
      assert.deepEqual(await field(page, "to"), { shown: true, label: "Drop-off terminal", options: options("jfk"), value: "", named: "" });
      assert.equal((await field(page, "from")).shown, false, "Manhattan has no terminal");
      assert.equal((await ends(page))[4], "jfk");
      for (const t of TERMINALS.jfk) {
        await choose(page, "to", t);
        assert.deepEqual((await ends(page)).slice(3, 5), [`${JFK}, Terminal ${t}`, "jfk"], t);
        assert.equal(await shown(page), total, `the total stays ${total} with Terminal ${t}`);
        assert.match(await review(page), new RegExp(`Terminal ${t}`), t);
      }
      await choose(page, "to", "");
      assert.deepEqual((await ends(page)).slice(3, 5), [JFK, "jfk"]);
      await choose(page, "to", "8");
      assert.equal(await sideways(page), 0);
      const sent = await pay(page);
      assert.deepEqual([sent.to_text, sent.to_id, sent.from_text], [`${JFK}, Terminal 8`, "jfk", MAN]);
      assert.equal(Object.keys(sent).some((k) => /term/i.test(k)), false, "no new form field");
      assert.deepEqual(page.errors, []);
      await ctx.close();
    });

    await check(`TMB2 ${at}: Newark Terminal A, B and C: a ride to Newark offers A, B and C, Newark Terminal A picked from the list shows A as chosen, B, C and Not sure yet keep the Terminal A row and the total, and Pay sends Terminal C on that row`, async () => {
      const row = await open(browser, url(MAN, "Newark Airport"), viewport);
      await details(row.page);
      assert.deepEqual(await field(row.page, "to"), { shown: true, label: "Drop-off terminal", options: options("ewr"), value: "", named: "" });
      const rowTotal = await shown(row.page);
      for (const t of TERMINALS.ewr) {
        await choose(row.page, "to", t);
        assert.deepEqual((await ends(row.page)).slice(3, 5), [`${EWR}, Terminal ${t}`, "ewr"], t);
        assert.equal(await shown(row.page), rowTotal, t);
      }
      assert.deepEqual(row.page.errors, []);
      await row.ctx.close();
      const { ctx, page } = await open(browser, url(MAN, "Newark Terminal A"), viewport);
      await details(page);
      const total = await shown(page);
      const [, , , text, id] = await ends(page);
      assert.equal(id, "ewr-ta", `the list row of ${text}`);
      assert.deepEqual(await field(page, "to"), { shown: true, label: "Drop-off terminal", options: options("ewr"), value: "A", named: "" });
      for (const t of ["B", "C", "", "C"]) {
        await choose(page, "to", t);
        assert.equal((await ends(page))[4], "ewr-ta", `Terminal ${t || "Not sure yet"} keeps the Terminal A row`);
        assert.equal(await shown(page), total, `Terminal ${t || "Not sure yet"} keeps ${total}`);
      }
      const sent = await pay(page);
      assert.deepEqual([sent.to_id, /\bTerminal C\b/.test(sent.to_text), /\bTerminal A\b/.test(sent.to_text)], ["ewr-ta", true, false], sent.to_text);
      assert.deepEqual(page.errors, []);
      await ctx.close();
    });

    await check(`TMB3 ${at}: from Newark Terminal B picked from the list the details step shows Pickup terminal with B chosen out of A, B and C, and Terminal A and C keep the Terminal B row and the total`, async () => {
      const { ctx, page } = await open(browser, url("Newark Terminal B", MAN), viewport);
      await details(page);
      const total = await shown(page);
      assert.equal((await ends(page))[1], "ewr-tb");
      assert.deepEqual(await field(page, "from"), { shown: true, label: "Pickup terminal", options: options("ewr"), value: "B", named: "" });
      assert.equal((await field(page, "to")).shown, false);
      for (const t of ["A", "C"]) {
        await choose(page, "from", t);
        const [text, id] = await ends(page);
        assert.deepEqual([id, new RegExp(`\\bTerminal ${t}\\b`).test(text)], ["ewr-tb", true], text);
        assert.equal(await shown(page), total);
      }
      assert.deepEqual(page.errors, []);
      await ctx.close();
    });

    await check(`TMB4 ${at}: on a round trip to Newark the Drop-off terminal says the return pickup uses it too, Terminal C goes into the one drop-off text both rides read, Your trip shows it, the total stays, and Pay sends it with the return`, async () => {
      const { ctx, page } = await open(browser, url(MAN, "Newark Airport"), viewport);
      await addReturn(page);
      await details(page);
      const total = await shown(page);
      assert.deepEqual(await hint(page, "to"), [[RETURN_HINT.to, true]]);
      await choose(page, "to", "C");
      const place = `${EWR}, Terminal C`;
      await page.waitForFunction((p) => document.getElementById("bk-check-route").textContent.includes(p), place);
      assert.equal(await shown(page), total);
      assert.deepEqual((await ends(page)).slice(3, 5), [place, "ewr"]);
      const sent = await pay(page);
      assert.deepEqual([sent.to_text, sent.to_id, sent.trip_type, sent.return_date, sent.return_time], [place, "ewr", "return", RDATE, "18:00"]);
      assert.equal(Object.keys(sent).some((k) => /term|return_(?:from|to|place)/i.test(k)), false, "the return has no place field of its own");
      assert.deepEqual(page.errors, []);
      await ctx.close();
    });

    await check(`TMB5 ${at}: with Flight number, Pickup terminal and Drop-off terminal on a round trip from Newark to JFK, each picker sits inside the details step with its label above it, fills its column, is as high as the other fields of the step with 16 px text, its return line stays in its field, nothing overlaps, ${width === 1440 ? "the three share the two column grid at equal widths" : "each takes the full width"}, the page does not scroll sideways, and Tab goes from Flight number to Pickup terminal to Drop-off terminal`, async () => {
      const { ctx, page } = await open(browser, url("Newark Airport", "JFK"), viewport);
      await addReturn(page);
      await details(page);
      const got = await layout(page);
      assert.deepEqual(got.parts.map((p) => p.id), ["bk-dflight-f", "bk-from-term-f", "bk-to-term-f"]);
      assert.equal(got.cols, width === 1440 ? 2 : 1, "the details grid columns");
      const gridWidth = got.det.width;
      for (const p of got.parts) {
        const name = p.labelText;
        assert.ok(p.field.left >= got.det.left - 0.5 && p.field.right <= got.det.right + 0.5, `${name} inside the details step: ${JSON.stringify(p.field)} in ${JSON.stringify(got.det)}`);
        assert.ok(p.field.right <= got.view, `${name} inside the screen`);
        assert.ok(p.label.bottom <= p.control.top + 0.5, `${name}: the label sits above the control`);
        assert.ok(Math.abs(p.control.width - p.field.width) <= 1, `${name}: the control fills its field, ${p.control.width} of ${p.field.width}`);
        assert.ok(Math.abs(p.control.height - got.name.height) <= 0.5 && p.control.height >= 32, `${name}: ${p.control.height} px high, Your full name ${got.name.height} px`);
        assert.ok(p.font >= 16, `${name}: ${p.font} px text`);
        for (const h of p.hints) assert.ok(h.top >= p.control.bottom - 0.5 && h.bottom <= p.field.bottom + 0.5 && h.right <= p.field.right + 0.5, `${name}: the return line stays in its field`);
        if (width === 1440) assert.ok(p.field.width < gridWidth / 2 && p.field.width > gridWidth / 2 - 24, `${name}: one column of ${gridWidth}, ${p.field.width}`);
        else assert.ok(Math.abs(p.field.width - gridWidth) <= 1, `${name}: the full width ${gridWidth}, ${p.field.width}`);
      }
      if (width === 1440) {
        const widths = got.parts.map((p) => Math.round(p.field.width));
        assert.equal(new Set(widths).size, 1, `equal widths ${widths}`);
        assert.ok(new Set(got.parts.map((p) => Math.round(p.field.left))).size === 2, "the pickers use both columns");
        for (const a of got.parts) for (const b of got.parts) if (a !== b && Math.abs(a.field.top - b.field.top) < a.field.height) assert.deepEqual([Math.round(a.control.top), Math.round(a.control.height)], [Math.round(b.control.top), Math.round(b.control.height)], `${a.labelText} and ${b.labelText} share a row, so their controls line up`);
      }
      for (let i = 0; i < got.others.length; i++) {
        for (let j = i + 1; j < got.others.length; j++) assert.equal(overlap(got.others[i], got.others[j]), 0, `${got.others[i].id} overlaps ${got.others[j].id}`);
      }
      for (const end of ["from", "to"]) assert.deepEqual(await hint(page, end), [[RETURN_HINT[end], true]], end);
      assert.equal(await sideways(page), 0);
      await page.focus("#bk-dflight");
      const order = [];
      for (let i = 0; i < 2; i++) {
        await page.keyboard.press("Tab");
        order.push(await page.evaluate(() => document.activeElement.id));
      }
      assert.deepEqual(order, ["bk-from-term", "bk-to-term"]);
      await choose(page, "from", "B");
      await choose(page, "to", "4");
      assert.deepEqual((await ends(page)).filter((v, i) => i !== 2 && i !== 5), [`${EWR}, Terminal B`, "ewr", `${JFK}, Terminal 4`, "jfk"]);
      const again = await layout(page);
      assert.deepEqual(again.parts.map((p) => [Math.round(p.field.left), Math.round(p.field.width)]), got.parts.map((p) => [Math.round(p.field.left), Math.round(p.field.width)]), "a choice does not move the pickers");
      assert.deepEqual(page.errors, []);
      await ctx.close();
    });
    await check(`TMB6 ${at}: on a ride with a stop to LaGuardia, Drop-off terminal B on the details step keeps the total and the price, so one press of Book and pay online opens the payment with no fresh price first, and Pay sends the drop-off with its terminal and the total on screen`, async () => {
      const stop = "26 Ann St, New York, NY 10038";
      const link = `/book?${new URLSearchParams({ action: "options", trip_type: "one", from_text: MAN, stop1_text: stop, to_text: localById("lga").label, to_id: "lga", date: DATE, time: "12:40", passengers: "1" })}`;
      const { ctx, page } = await open(browser, link, viewport);
      await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "options" && /\d/.test(document.getElementById("bk-p-suv").textContent));
      await settled(page);
      if (await page.isVisible("#bk-sx")) await page.click("#bk-sx");
      await page.waitForFunction(() => !document.getElementById("price").hidden && /\d/.test((document.getElementById("price-total").firstChild || {}).textContent));
      await page.click("#bk-next");
      await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
      const total = await shown(page);
      assert.deepEqual(await field(page, "to"), { shown: true, label: "Drop-off terminal", options: options("lga"), value: "", named: "" });
      const asked = page.bodies.length;
      await choose(page, "to", "B");
      assert.equal(await shown(page), total);
      const sent = await pay(page);
      assert.deepEqual(page.bodies.slice(asked).map((b) => b.action), ["pay"], "one press pays, with no fresh price and no The total is now line first");
      assert.deepEqual([sent.to_text, sent.to_id, sent.stop1_text, sent.shown_cents], [`${localById("lga").label}, Terminal B`, "lga", stop, Math.round(Number(total.replace(/[$,]/g, "")) * 100)]);
      assert.deepEqual(page.errors, []);
      await ctx.close();
    });
  }
}

for (const [, browser] of ENGINES) await browser.close();
if (failures) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log("\nAll terminals more browser checks passed");
process.exit(0);
