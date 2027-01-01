import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const { TERMINALS, localById, withTerminal } = await import(pathToFileURL(join(ROOT, "api", "_places.mjs")).href);
const ENV_KEYS = ["BOOK_MOCK", "PAYMENTS_ENABLED", "PAY_BLACKOUT_DATES", "STRIPE_SECRET_KEY", "VERCEL_ENV", "GOOGLE_MOCK", "FLIGHT_MOCK", "MAP_MOCK", "GOOGLE_MAPS_JS", "GOOGLE_MAPS_SERVER_KEY", "GOOGLE_MAPS_BROWSER_KEY", "GOOGLE_MAPS_SIGNING_SECRET", "PRICES_LIVE", "DISCOUNT_CODES"];
const DATE = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + 5 * 864e5));
const MAN = "350 5th Ave, New York, NY 10118";
const SHOTS = process.env.SHOTS_DIR || "";
const ME = { name: "Ana Lopez", email: "ana.lopez@example.com", phone: "+1 212 555 0100" };
const url = (from, to, extra = "") => `/book?${/trip-type=/.test(extra) ? "" : "trip-type=one&"}pickup=${encodeURIComponent(from)}${to ? `&dropoff=${encodeURIComponent(to)}` : ""}&date=${DATE}&time=12:40${extra}`;
const options = (zone, also = []) => ["Not sure yet", ...[...TERMINALS[zone], ...also].map((t) => `Terminal ${t}`)];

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
  const total = await page.evaluate(() => document.getElementById("price-total").firstChild.textContent);
  await page.click("#bk-next");
  await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
  return total;
}
const field = (page, end) => page.evaluate((k) => {
  const f = document.getElementById(`bk-${k}-term-f`);
  const s = document.getElementById(`bk-${k}-term`);
  return { shown: Boolean(f) && f.checkVisibility(), label: f ? f.querySelector("label").textContent : "", options: s ? [...s.options].map((o) => o.textContent) : [], value: s ? s.value : null, named: s ? s.name : "" };
}, end);
const ends = (page) => page.evaluate(() => ["from", "from-id", "from-ticket", "to", "to-id"].map((id) => document.getElementById(`bk-${id}`).value));
const shown = (page) => page.evaluate(() => (document.getElementById("bk-tot-v").textContent || "").trim());
const review = (page) => page.evaluate(() => document.getElementById("bk-check-route").textContent);
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const choose = async (page, end, terminal) => {
  await page.selectOption(`#bk-${end}-term`, terminal);
  await page.waitForFunction(([k, t]) => document.getElementById(`bk-${k}-term`).value === t, [end, terminal]);
};
const picture = async (page, name) => {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.locator("#bk-det").screenshot({ path: join(SHOTS, `${name}.png`), animations: "disabled" });
};
const snap = async (page, name, part = null) => {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await (part ? page.locator(part) : page).screenshot({ path: join(SHOTS, `${name}.png`), animations: "disabled" });
};
const RDATE = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + 8 * 864e5));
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
const hint = (page, end) => page.evaluate((k) => [...document.querySelectorAll(`#bk-${k}-term-f > p.field__hint`)].map((p) => [p.dataset.show, p.textContent, p.checkVisibility()]), end);
const routes = (page) => page.evaluate(() => ["bk-check-route", "bk-route"].map((id) => [document.getElementById(id).textContent.replace(/\s+/g, " "), document.getElementById(id).checkVisibility()]));
const RETURN_HINT = { from: "Your return drop-off uses this terminal too.", to: "Your return pickup uses this terminal too." };

const JFK = localById("jfk").label;
const ENGINES = [["chromium", await chromium.launch()], ["webkit", await webkit.launch()]];

for (const [engine, browser] of ENGINES) {
  for (const width of [390, 1440]) {
    const viewport = { width, height: width === 390 ? 844 : 900 };
    const at = `${engine} ${width}`;
    const tag = `${engine === "webkit" ? "webkit-" : ""}${width}`;

    await check(`TB1 ${at}: from JFK the details step shows Pickup terminal with Not sure yet and JFK Terminals 1, 4, 5, 6 and 8, a choice writes it into the pickup text the way the place list does and keeps the JFK row, the total and the trip review follow, and Pay sends the text with the terminal`, async () => {
      const { ctx, page } = await open(browser, url("JFK", MAN), viewport);
      const before = await details(page);
      const total = await shown(page);
      assert.deepEqual(await field(page, "from"), { shown: true, label: "Pickup terminal", options: options("jfk"), value: "", named: "" });
      assert.equal((await field(page, "to")).shown, false, "Manhattan has no terminal");
      const [text, id] = await ends(page);
      assert.equal(id, "jfk");
      for (const t of TERMINALS.jfk) {
        await choose(page, "from", t);
        assert.deepEqual((await ends(page)).slice(0, 3), [`${JFK}, Terminal ${t}`, "jfk", ""], t);
        assert.equal(await shown(page), total, `the total stays ${total} with Terminal ${t}`);
        assert.match(await review(page), new RegExp(`Terminal ${t}`), t);
      }
      await choose(page, "from", "4");
      await picture(page, `tb1-jfk-terminal-4-${tag}`);
      await choose(page, "from", "");
      assert.deepEqual((await ends(page)).slice(0, 2), [JFK, "jfk"]);
      assert.ok([text, JFK].includes((await ends(page))[0]));
      await choose(page, "from", "6");
      for (const [k, v] of Object.entries(ME)) await page.fill(`#bk-${k}`, v);
      await Promise.all([page.waitForURL(/\/booking-confirmed/), payTip(page)]);
      const pay = page.bodies.filter((b) => b.action === "pay").at(-1);
      assert.deepEqual([pay.from_text, pay.from_id], [`${JFK}, Terminal 6`, "jfk"]);
      assert.equal(Object.keys(pay).some((k) => /term/i.test(k)), false, "no new form field");
      assert.ok(before);
      assert.deepEqual(page.errors, []);
      await ctx.close();
    });

    await check(`TB2 ${at}: JFK Terminal 4 picked from the list shows Terminal 4 as chosen, Terminal 6 and Not sure yet keep the Terminal 4 row and the same total, and a closed Terminal 7 from an old link shows as chosen next to the open ones`, async () => {
      const { ctx, page } = await open(browser, url("JFK Terminal 4", MAN), viewport);
      await details(page);
      const total = await shown(page);
      assert.deepEqual(await field(page, "from"), { shown: true, label: "Pickup terminal", options: options("jfk"), value: "4", named: "" });
      await choose(page, "from", "6");
      assert.deepEqual((await ends(page)).slice(0, 2), [`${JFK}, Terminal 6`, "jfk-t4"]);
      assert.equal(await shown(page), total);
      await choose(page, "from", "");
      assert.deepEqual((await ends(page)).slice(0, 2), [JFK, "jfk-t4"]);
      assert.equal(await shown(page), total);
      await ctx.close();
      const seven = await open(browser, url("JFK Terminal 7", MAN), viewport);
      await details(seven.page);
      assert.deepEqual(await field(seven.page, "from"), { shown: true, label: "Pickup terminal", options: options("jfk", ["7"]), value: "7", named: "" });
      await picture(seven.page, `tb2-jfk-terminal-7-${tag}`);
      assert.deepEqual(seven.page.errors, []);
      await seven.ctx.close();
    });

    await check(`TB3 ${at}: a drop-off at LaGuardia shows Drop-off terminal with B and C, Newark shows A, B and C, an airport to airport trip shows both, and Teterboro and Westchester show none`, async () => {
      const lga = await open(browser, url(MAN, "LaGuardia"), viewport);
      await details(lga.page);
      assert.deepEqual(await field(lga.page, "to"), { shown: true, label: "Drop-off terminal", options: options("lga"), value: "", named: "" });
      assert.equal((await field(lga.page, "from")).shown, false);
      const total = await shown(lga.page);
      await choose(lga.page, "to", "B");
      assert.deepEqual((await ends(lga.page)).slice(3), [`${localById("lga").label}, Terminal B`, "lga"]);
      assert.equal(await shown(lga.page), total);
      await picture(lga.page, `tb3-lga-drop-off-${tag}`);
      assert.equal(await sideways(lga.page), 0);
      assert.deepEqual(lga.page.errors, []);
      await lga.ctx.close();
      const pair = await open(browser, url("Newark Airport", "JFK"), viewport);
      await details(pair.page);
      assert.deepEqual([(await field(pair.page, "from")).options, (await field(pair.page, "to")).options], [options("ewr"), options("jfk")]);
      const pairTotal = await shown(pair.page);
      await choose(pair.page, "from", "C");
      await choose(pair.page, "to", "8");
      assert.deepEqual(await ends(pair.page), [`${localById("ewr").label}, Terminal C`, "ewr", "", `${JFK}, Terminal 8`, "jfk"]);
      assert.equal(await shown(pair.page), pairTotal);
      await picture(pair.page, `tb3-newark-to-jfk-${tag}`);
      await pair.ctx.close();
      for (const place of ["Teterboro", "Westchester County Airport"]) {
        const other = await open(browser, url(place, MAN), viewport);
        await details(other.page);
        assert.deepEqual([(await field(other.page, "from")).shown, (await field(other.page, "to")).shown], [false, false], place);
        await other.ctx.close();
      }
    });

    await check(`TB4 ${at}: by the hour from JFK the details step shows Pickup terminal, and the choice keeps the total`, async () => {
      const { ctx, page } = await open(browser, url("JFK", "", "&trip-type=hour&hours=4"), viewport);
      await details(page);
      const total = await shown(page);
      assert.equal((await field(page, "from")).shown, true);
      assert.equal((await field(page, "to")).shown, false);
      await choose(page, "from", "5");
      assert.deepEqual((await ends(page)).slice(0, 2), [`${JFK}, Terminal 5`, "jfk"]);
      assert.equal(await shown(page), total);
      assert.deepEqual(page.errors, []);
      await ctx.close();
    });

    await check(`TB5 ${at}: a Google pick keeps its ticket and its text as picked with only the terminal changed, exactly as withTerminal in api/_places.mjs writes it, and back on the trip step the pickup shows the terminal`, async () => {
      const { ctx, page } = await open(browser, url("JFK", MAN), viewport);
      await page.fill("#bk-from", "");
      await page.click("#bk-from");
      await page.keyboard.type("terminal 4");
      await page.locator("#bk-from-list [role=option][data-kind=google]").first().click();
      await page.waitForFunction(() => document.getElementById("bk-from-ticket").value);
      const picked = await page.inputValue("#bk-from");
      const row = await page.inputValue("#bk-from-id");
      await details(page);
      const total = await shown(page);
      assert.deepEqual(await field(page, "from"), { shown: true, label: "Pickup terminal", options: options("jfk"), value: "4", named: "" });
      let text = picked;
      for (const t of ["8", "", "1"]) {
        await choose(page, "from", t);
        text = withTerminal(text, t);
        const [now, id, ticket] = await ends(page);
        assert.deepEqual([now, id, Boolean(ticket)], [text, row, true], t);
        assert.equal(await shown(page), total);
      }
      await page.click("#bk-check-edit");
      await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "search");
      assert.equal(await page.inputValue("#bk-from"), text);
      assert.deepEqual(page.errors, []);
      await ctx.close();
    });

    await check(`TB6 ${at}: JFK Terminal 5 picked from the list or Terminal 7 from an old link, changed to Terminal 8 or 6 or kept, and Terminal 5 chosen on the JFK row all get the Where we meet and booking confirmed wording of every JFK terminal, with no Howard Beach note`, async () => {
      const wheres = new Set();
      for (const [from, terminal, place] of [["JFK Terminal 5", "8", "jfk-t5"], ["JFK Terminal 7", "6", "jfk-t7"], ["JFK", "5", "jfk"], ["JFK Terminal 7", null, "jfk-t7"]]) {
        const name = `${from}${terminal ? ` then Terminal ${terminal}` : ""}`;
        const { ctx, page } = await open(browser, url(from, MAN), viewport);
        await details(page);
        if (terminal) await choose(page, "from", terminal);
        assert.equal((await ends(page))[1], place, `${name} keeps the place picked`);
        await page.click("#bk-back");
        await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
        const [note, where] = await page.evaluate(() => [!!document.getElementById("bk-meet-t57"), document.getElementById("bk-meet-f").textContent.replace(/\s+/g, " ").trim()]);
        assert.equal(note, false, `${name}: no terminal note in Where we meet`);
        assert.doesNotMatch(where, /Howard Beach|AirTrain|Terminals 5 and 7/, `${name}: Where we meet`);
        wheres.add(where);
        if (terminal === "8") await snap(page, `tb6-where-we-meet-terminal-5-then-8-${tag}`, "#bk-meet-f");
        await page.click("#bk-next");
        await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
        for (const [k, v] of Object.entries(ME)) await page.fill(`#bk-${k}`, v);
        await Promise.all([page.waitForURL(/\/booking-confirmed/), payTip(page)]);
        const pay = page.bodies.filter((b) => b.action === "pay").at(-1);
        assert.deepEqual([pay.from_text, pay.from_id], [terminal ? `${JFK}, Terminal ${terminal}` : from, place], name);
        await page.waitForFunction(() => /^[1-9]\d{7}$/.test(document.getElementById("cf-ref").textContent));
        const [day, copy] = await page.evaluate(() => [document.querySelector("#cf-day span").textContent, { ...document.getElementById("cf-day").dataset }]);
        assert.equal(day, copy.b1, `${name}: the booking confirmed page`);
        assert.ok(!("t" in copy) && !/Howard Beach|AirTrain/.test(day), name);
        if (terminal === "8") await snap(page, `tb6-booking-confirmed-terminal-5-then-8-${tag}`, "#cf-next");
        assert.deepEqual(page.errors, []);
        await ctx.close();
      }
      assert.equal(wheres.size, 1, `Where we meet reads the same at each terminal: ${[...wheres].join(" | ")}`);
    });

    await check(`TB7 ${at}: on a round trip from JFK and to LaGuardia the side route and Your trip follow the terminal choice and keep the drop-off time, and the terminal field says the return uses this terminal too`, async () => {
      for (const [from, to, end, terminal, place] of [["JFK", MAN, "from", "8", `${JFK}, Terminal 8`], [MAN, "LaGuardia", "to", "B", `${localById("lga").label}, Terminal B`]]) {
        const { ctx, page } = await open(browser, url(from, to), viewport);
        await addReturn(page);
        await details(page);
        await page.waitForFunction(() => /About \d{1,2}:\d\d [AP]M/.test(document.getElementById("bk-check-route").textContent) && /About \d{1,2}:\d\d [AP]M/.test(document.getElementById("bk-route").textContent));
        const [[trip], [side, shown]] = await routes(page);
        const about = /About \d{1,2}:\d\d [AP]M/.exec(trip)[0];
        assert.ok(side.includes(about), `the side route has ${about} before the choice`);
        assert.equal(shown, width === 1440, "the side route is the route on screen at 1440");
        await choose(page, end, terminal);
        await page.waitForFunction((p) => document.getElementById("bk-check-route").textContent.includes(p), place);
        const [[tripNow], [sideNow, shownNow]] = await routes(page);
        assert.ok(tripNow.includes(place) && tripNow.includes(about), `Your trip after the choice: ${tripNow}`);
        assert.ok(sideNow.includes(place) && sideNow.includes(about), `the side route after the choice: ${sideNow}`);
        assert.equal(shownNow, width === 1440);
        assert.deepEqual(await hint(page, end), [["return", RETURN_HINT[end], true]], `${from} to ${to}: the line under ${end === "from" ? "Pickup" : "Drop-off"} terminal`);
        await snap(page, `tb7-round-trip-${end === "from" ? "from-jfk" : "to-lga"}-${tag}`);
        await picture(page, `tb7-round-trip-${end === "from" ? "from-jfk" : "to-lga"}-details-${tag}`);
        assert.deepEqual(page.errors, []);
        await ctx.close();
      }
    });

    await check(`TB8 ${at}: one way, the terminal fields keep the return line hidden, at JFK, LaGuardia and Newark and by the hour`, async () => {
      for (const [from, to, extra, end] of [["JFK", MAN, "", "from"], [MAN, "LaGuardia", "", "to"], ["Newark Airport", "JFK", "", "from"], ["Newark Airport", "JFK", "", "to"], ["JFK", "", "&trip-type=hour&hours=4", "from"]]) {
        const { ctx, page } = await open(browser, url(from, to, extra), viewport);
        await details(page);
        assert.equal((await field(page, end)).shown, true, `${from} to ${to || "by the hour"}`);
        assert.deepEqual(await hint(page, end), [["return", RETURN_HINT[end], false]], `${from} to ${to || "by the hour"}: ${end}`);
        assert.deepEqual(page.errors, []);
        await ctx.close();
      }
    });

    await check(`TB9 ${at}: both location fields offer exactly the terminals each airport lists, JFK Terminal 6 typed or from the list has a price, and JFK Terminal 7 and LaGuardia Terminal A are not offered and still have one when typed`, async () => {
      const { ctx, page } = await open(browser, "/book?trip-type=one", viewport);
      const offered = async (end, text) => {
        await page.click(`#bk-${end}`);
        await page.fill(`#bk-${end}`, text);
        await page.waitForSelector(`#bk-${end}-list [role=option]`);
        return page.$$eval(`#bk-${end}-list [role=option]`, (rows) => rows.filter((r) => r.dataset.kind === "local").map((r) => r.dataset.id));
      };
      for (const end of ["from", "to"]) {
        for (const zone of ["jfk", "lga", "ewr"]) assert.deepEqual(await offered(end, zone.toUpperCase()), [zone, ...TERMINALS[zone].map((t) => `${zone}-t${t.toLowerCase()}`)], `${end} ${zone}`);
        const letter = await offered(end, "terminal a");
        assert.deepEqual([letter[0], letter.filter((id) => ["lga-ta", "jfk-t7"].includes(id))], ["ewr-ta", []], `${end} terminal a`);
        for (const [text, want] of [["terminal 7", []], ["t7", []], ["JFK Terminal 7", []], ["LGA Terminal A", ["lga-tb", "lga-tc"]], ["terminal 6", ["jfk-t6"]], ["jfk t6", ["jfk-t6"]]]) assert.deepEqual(await offered(end, text), want, `${end} ${text}`);
        await snap(page, `tb9-jfk-t6-${end}-${tag}`);
        await page.keyboard.press("Escape");
      }
      await offered("from", "JFK Terminal 6");
      await snap(page, `tb9-jfk-terminal-6-${tag}`);
      await ctx.close();
      for (const [from, id, list] of [["JFK Terminal 6", "jfk-t6", options("jfk")], ["JFK Terminal 7", "jfk-t7", options("jfk", ["7"])], ["LGA Terminal A", "lga-ta", options("lga", ["A"])]]) {
        const typed = await open(browser, `/book?trip-type=one&dropoff=${encodeURIComponent(MAN)}&date=${DATE}&time=12:40`, viewport);
        await typed.page.click("#bk-from");
        await typed.page.keyboard.type(from);
        const row = typed.page.locator("#bk-from-list [role=option][data-kind=typed]");
        assert.deepEqual([await row.locator(".bk-opt__main").textContent(), await row.locator(".bk-opt__area").count()], [`Use “${from}”`, 0], "no ZIP code is asked for");
        await row.click();
        assert.equal(await typed.page.inputValue("#bk-from-id"), id, from);
        assert.match(await details(typed.page), /^\$\d/, from);
        assert.deepEqual([(await field(typed.page, "from")).options, (await field(typed.page, "from")).value], [list, from.slice(-1)], from);
        assert.deepEqual(typed.page.errors, []);
        await typed.ctx.close();
      }
    });

    await check(`TB10 ${at}: a flight that lands at JFK Terminal 6 sets the pickup to that terminal, and one whose data still says Terminal 7 sets and offers none, on JFK, on Terminal 4 and on LaGuardia`, async () => {
      for (const [from, terminal, id, button, line] of [["JFK", "6", "jfk-t6", null, "Pickup set to Terminal 6 from your flight."], ["JFK Terminal 4", "6", "jfk-t4", "Pick up at Terminal 6", ""], ["JFK", "7", "jfk", null, ""], ["JFK Terminal 4", "7", "jfk-t4", null, ""], ["LaGuardia", "7", "lga", "Change pickup to JFK", ""]]) {
        const { ctx, page } = await open(browser, url(from, MAN), viewport);
        const flight = { number: "EI 105", airline: "Aer Lingus", status: "Unknown", origin: { iata: "DUB", city: "Dublin" }, destination: { iata: "JFK", city: "New York" }, scheduled: `${DATE} 12:40`, terminal };
        await page.route("**/api/flight", (route) => ((route.request().postData() || "").includes('"number"') ? route.fulfill({ contentType: "application/json", body: JSON.stringify({ kind: from === "LaGuardia" ? "elsewhere" : "ok", flight }) }) : route.continue()));
        await page.fill("#bk-flight", "EI105");
        const name = `${from}, the flight says Terminal ${terminal}`;
        await page.waitForFunction(() => document.querySelector("#bk-flight-status .bk-flc, .bk-flw button"));
        await page.waitForTimeout(200);
        const seen = await page.evaluate(() => ({ text: (document.getElementById("bk-flight-status").textContent || "") + [...document.querySelectorAll(".bk-flw")].map((e) => e.textContent).join(" "), buttons: [...new Set([...document.querySelectorAll("#bk-flight-status button, .bk-flw button")].map((b) => b.textContent))].filter((t) => /Pick up at|Change pickup/.test(t)) }));
        assert.equal(await page.inputValue("#bk-from-id"), id, name);
        assert.deepEqual(seen.buttons, button ? [button] : [], name);
        assert.ok(seen.text.includes(line) && (from === "LaGuardia" || seen.text.includes(`at Terminal ${terminal}`)), `${name}: ${seen.text}`);
        if (button) {
          await page.locator("#bk-flight-status button, .bk-flw button", { hasText: button }).first().click();
          assert.equal(await page.inputValue("#bk-from-id"), terminal === "7" ? "jfk" : "jfk-t6", `${name}, after ${button}`);
        }
        assert.deepEqual(page.errors, []);
        await ctx.close();
      }
    });
  }
}

for (const [, browser] of ENGINES) await browser.close();
if (failures) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log("\nAll terminals browser checks passed");
process.exit(0);
