import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const api = (f) => import(pathToFileURL(join(ROOT, "api", f)).href);
const { percentCents, STRIPE_MAX_CENTS } = await api("_rates.mjs");
const { TIP_ASK, ERRORS, CODE_COPY } = await api("_copy.mjs");
const ENV_KEYS = ["BOOK_MOCK", "PAYMENTS_ENABLED", "PAY_BLACKOUT_DATES", "STRIPE_SECRET_KEY", "VERCEL_ENV", "GOOGLE_MOCK", "FLIGHT_MOCK", "MAP_MOCK", "DISCOUNT_CODES", "CODES_MOCK", "PRICES_LIVE", "SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY"];
const nyDate = (days) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + days * 864e5));
const DATE = nyDate(3);
const RDATE = nyDate(6);
const cash = (c) => "$" + (c / 100).toLocaleString("en-US", { minimumFractionDigits: 2 });
const ME = { name: "Ana Lopez", email: "ana.lopez@example.com", phone: "+1 212 555 0100" };
const FARE = 15379;
const RIDE = 18500;
const TIPS = Object.fromEntries([10, 15, 20, 25].map((p) => [p, percentCents(FARE, String(p))]));
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;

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
  const child = spawn(process.execPath, [join(ROOT, "scripts", "serve.mjs"), String(port)], { cwd: ROOT, env: { ...clean, BOOK_MOCK: "true", PAYMENTS_ENABLED: "true", ...env }, stdio: ["ignore", "pipe", "pipe"] });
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

const P = await serve({});
const C = await serve({ DISCOUNT_CODES: "on", CODES_MOCK: JSON.stringify([{ code: "WINTER10", kind: "percent", percent: 10 }]) });
process.on("exit", () => [P, C].forEach((s) => s.child.kill()));
const ENGINES = [["chromium", await chromium.launch()], ["webkit", await webkit.launch()]];

async function open(browser, server, path, { width = 390, height = width === 390 ? 844 : 900, motion = "reduce", js = true, init } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: motion, javaScriptEnabled: js });
  await ctx.route((url) => !url.href.startsWith(server.base) && !url.href.startsWith("https://checkout.stripe.com/"), (route) => route.fulfill({ status: 204, body: "" }));
  await ctx.route("https://checkout.stripe.com/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>Stripe</title><p>Stripe stub</p>" }));
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  page.errors = [];
  page.pays = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("request", (r) => {
    if (r.method() !== "POST" || !r.url().endsWith("/api/book")) return;
    const text = r.postData() || "";
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      body = Object.fromEntries(new URLSearchParams(text));
    }
    if (body.action === "pay" || !/json/.test(r.headers()["content-type"] || "")) page.pays.push(body);
  });
  await page.goto(`${server.base}${path}`, { waitUntil: "load" });
  return page;
}
const close = (page) => page.context().close();

async function type(page, end, text) {
  await page.fill(`#bk-${end}`, "");
  await page.click(`#bk-${end}`);
  await page.keyboard.type(text);
}
async function place(page, end, text, label) {
  await type(page, end, text);
  if (label) await page.locator(`#bk-${end}-list [role=option][aria-label="${label}"], #bk-${end}-list [role=option][aria-label="${label.replace(/^(.*? \(\w+\)), (.+)$/, "$2, $1")}"], #bk-${end}-list [role=option]:has-text("${label}")`).first().click();
  else await page.keyboard.press("Escape");
}
async function when(page, date = DATE, time = "12:40", dateSel = "#bk-date", timeSel = "#bk-time") {
  await page.evaluate(([d, t, ds, ts]) => {
    const a = document.querySelector(ds), b = document.querySelector(ts);
    a.value = d;
    a.dispatchEvent(new Event("change", { bubbles: true }));
    b.value = t;
    b.dispatchEvent(new Event("change", { bubbles: true }));
  }, [date, time, dateSel, timeSel]);
}
const priced = (page) => page.waitForFunction(() => !document.getElementById("price").hidden && /\d/.test((document.getElementById("price-total").firstChild || {}).textContent) && !document.getElementById("price-total").getAttribute("aria-busy") && !document.getElementById("bk-wait").textContent.startsWith("Finding"));
async function toDetails(page, { back = false } = {}) {
  if (!back) await page.click('label[for="bk-one"]');
  await place(page, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
  await place(page, "to", "350 5th Ave, New York, NY 10118");
  await when(page);
  if (back) await when(page, RDATE, "18:00", "#bk-rdate", "#bk-rtime");
  await page.click("#bk-view");
  await priced(page);
  await page.click("#bk-next");
  await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
  await priced(page);
  for (const [k, v] of Object.entries(ME)) await page.fill(`#bk-${k}`, v);
}
const opened = (page) => page.waitForFunction(() => document.getElementById("bk-tipd").matches("[open]:modal"));
const shut = (page) => page.waitForFunction(() => !document.getElementById("bk-tipd").open);
async function book(page) {
  await page.click("#bk-submit");
  await opened(page);
}
const state = (page) => page.evaluate(() => ({ open: document.getElementById("bk-tipd").open, checked: [...document.querySelectorAll("[name=tip]:checked")].map((x) => x.value), focus: document.activeElement.id, total: document.getElementById("bk-tipd-t").textContent, status: document.getElementById("bk-tipd-s").textContent }));
const TAB = (engine) => (engine === "webkit" ? "Alt+Tab" : "Tab");
const box = (page) => page.evaluate(() => ({ lines: [...document.querySelectorAll("#price-lines tr:not(.bk-hint)")].map((tr) => [tr.cells[0].textContent, tr.cells[1].textContent]), total: (document.getElementById("price-total").firstChild || {}).textContent, notes: [...document.querySelectorAll("#price-lines th[data-sub]")].map((th) => [th.textContent, th.dataset.sub]) }));
const tipLines = (b) => b.lines.filter(([l]) => /^(Tip|Gratuity)\b/.test(l));
const texts = (page) => page.evaluate(() => [document.getElementById("q-wa").href.split("?text=")[1], (document.getElementById("q-mail").href.split("&body=")[1] || ""), ...[...document.querySelectorAll('a[href^="https://wa.me/"]')].map((a) => a.href.split("?text=")[1] || "")].map((t) => decodeURIComponent(t || "")).filter((t) => t.includes("Total shown")));
async function axInvalid(page, ids) {
  const cdp = await page.context().newCDPSession(page);
  const out = [];
  for (const id of ids) {
    const { result } = await cdp.send("Runtime.evaluate", { expression: `document.getElementById(${JSON.stringify(id)})` });
    const { node } = await cdp.send("DOM.describeNode", { objectId: result.objectId });
    const { nodes } = await cdp.send("Accessibility.getPartialAXTree", { backendNodeId: node.backendNodeId, fetchRelatives: false });
    out.push((nodes[0].properties || []).some((x) => x.name === "invalid" && String(x.value.value) !== "false"));
  }
  await cdp.detach();
  return out;
}
const tiles = (page) => page.evaluate(() => { const ls = [...document.querySelectorAll("#bk-tip>label")], rest = getComputedStyle(ls.find((l) => !l.querySelector(":checked")) || ls[0]); return ls.map((l) => { const c = getComputedStyle(l), i = l.querySelector("input"); return [l.htmlFor, i.checked, i.matches(":focus-visible"), getComputedStyle(i).outlineStyle !== "none", c.backgroundColor === rest.backgroundColor && c.boxShadow === rest.boxShadow, getComputedStyle(l, "::after").opacity]; }); });
const untouched = (t) => t.every(([, checked, ring, outline, rest, badge]) => !checked && !ring && !outline && rest && badge === "0");
const muted = (page, sel) => page.evaluate((s) => { const t = document.createElement("i"); t.style.color = "var(--muted)"; document.getElementById("bk-tipd").append(t); const m = getComputedStyle(t).color; t.remove(); return getComputedStyle(document.querySelector(s)).color === m; }, sel);
const tipCount = (page) => page.evaluate(() => (window.nlrDataLayer || []).filter((a) => a[0] === "event" && a[1] === "add_payment_info").length);
async function toOptions(page) {
  await page.click('label[for="bk-one"]');
  await place(page, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
  await place(page, "to", "350 5th Ave, New York, NY 10118");
  await when(page);
  await page.click("#bk-view");
  await priced(page);
}
async function onward(page) {
  await page.click("#bk-next");
  await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
  await priced(page);
  for (const [k, v] of Object.entries(ME)) await page.fill(`#bk-${k}`, v);
}
const form = (page) => page.evaluate(() => ({ checked: [...document.querySelectorAll("[name=tip_form]:checked")].map((x) => x.value), amount: document.getElementById("bk-tip-amt").value, shown: !document.getElementById("bk-tip-amt-f").hidden }));
const totalIs = (page, cents) => page.waitForFunction((t) => (document.getElementById("price-total").firstChild || {}).textContent === t, cash(cents));

for (const [engine, browser] of ENGINES) {
  for (const width of [390, 1440]) {
    await check(`TD1 ${engine} ${width}: Book and pay online opens the dialog with nothing chosen and focus on its heading, named by the owner's question and described by his sentence, the six choices in his order with no dollar figure, the total without a tip, and no Pay request yet`, async () => {
      const p = await open(browser, P, "/book", { width });
      await toDetails(p);
      await book(p);
      const s = await state(p);
      assert.deepEqual([s.open, s.checked, s.focus], [true, [], "bk-tipd-h"]);
      assert.equal(await p.getByRole("dialog", { name: TIP_ASK.heading }).count(), 1, "the dialog's name");
      assert.equal(await p.textContent("#bk-tipd-p"), "Optional, 100% goes to your driver.");
      assert.equal(await p.evaluate(() => document.getElementById(document.getElementById("bk-tipd").getAttribute("aria-describedby")).textContent), TIP_ASK.lead);
      assert.deepEqual(await p.$$eval("#bk-tip label", (l) => l.map((x) => x.textContent)), ["No tip", "25%", "20%", "15%", "10%", "Custom amount"]);
      for (const n of Object.keys(TIPS)) assert.equal(await p.getByRole("radio", { name: `${n}%`, exact: true }).count(), 1, `${n}% is read with no figure`);
      assert.equal(await p.getByRole("radio", { name: "No tip", exact: true }).count(), 1);
      assert.equal(s.total.replace(/\s+/g, " "), `Total ${cash(RIDE)}`);
      assert.equal(await p.getByRole("button", { name: TIP_ASK.go }).count(), 1);
      assert.equal(await p.getByRole("button", { name: TIP_ASK.back, exact: true }).count(), 1);
      assert.deepEqual(p.pays, [], "nothing is sent before Continue to payment");
      assert.ok(await p.evaluate(() => [...document.querySelectorAll("#bk-tip label, #bk-tipd-go, #bk-tipd-x")].every((e) => e.getBoundingClientRect().height >= 44)), "every target is at least 44 px tall");
      assert.equal(await p.evaluate(() => (document.getElementById("bk-submit").focus(), document.getElementById("bk-tipd").contains(document.activeElement))), true, "the page behind the dialog is inert");
      await p.keyboard.press(TAB(engine));
      assert.equal(await p.evaluate(() => document.activeElement.id), "bk-t-0", "Tab from the heading reaches the first choice");
      assert.equal(await p.evaluate(() => document.querySelector("[name=tip]:checked")), null, "focus alone chooses nothing");
      assert.deepEqual(await p.$$eval("#bk-tip input", (i) => i.map((x) => x.matches(":invalid") || x.hasAttribute("aria-invalid"))), Array(6).fill(false), "no choice is marked invalid before the rider has done anything in the dialog");
      if (engine === "chromium") assert.deepEqual(await axInvalid(p, ["bk-t-0", "bk-t-15", "bk-t-custom"]), [false, false, false], "and none is read as invalid");
      const cycle = [];
      for (let i = 0; i < 6; i++) {
        await p.keyboard.press(TAB(engine));
        cycle.push(await p.evaluate(() => document.activeElement.id || document.activeElement.tagName));
      }
      assert.ok(!cycle.includes("bk-tipd") && !cycle.includes("bk-tip") && cycle.includes("bk-tipd-go") && cycle.includes("bk-tipd-x") && cycle.includes("bk-t-0"), `Tab never stops on the dialog itself, whose focus would not show, or on the group of choices: ${cycle.join(" > ")}`);
      assert.deepEqual(p.errors, []);
      await close(p);
    });
  }

  await check(`TD2 ${engine}: Continue to payment with nothing chosen, by a click or by a key, sends no Pay request, shows the message right above the choices, says it in the dialog's status line and moves focus to the group of choices, named by the owner's question and described by the message, never to No tip, with no choice ringed or drawn as chosen, and Enter on a choice with nothing chosen does the same`, async () => {
    const p = await open(browser, P, "/book");
    await toDetails(p);
    await book(p);
    await p.click("#bk-tipd-go");
    await p.waitForFunction(() => document.getElementById("e-tip").classList.contains("is-on"));
    let s = await state(p);
    assert.deepEqual([s.open, s.focus, s.status, await p.textContent("#e-tip")], [true, "bk-tip", ERRORS.tip.text, ERRORS.tip.text]);
    assert.equal(ERRORS.tip.text, "Choose a tip or No tip to continue.");
    assert.ok((await p.getAttribute("#bk-tip", "aria-describedby")).split(" ").includes("e-tip"), "the message is linked to the choices");
    assert.equal(await p.getByRole("group", { name: TIP_ASK.heading }).count(), 1, "the focused group is named by the owner's question");
    assert.ok(await p.evaluate(() => document.getElementById("e-tip").getBoundingClientRect().bottom <= document.getElementById("bk-tip").getBoundingClientRect().top), "the message sits right above the choices");
    assert.ok(untouched(await tiles(p)), `no choice is ringed or drawn as chosen: ${JSON.stringify(await tiles(p))}`);
    assert.equal(await p.textContent("#bk-status"), "", "the page's own status line stays quiet behind the dialog");
    await p.click("#bk-tipd-x");
    await shut(p);
    await book(p);
    await p.focus("#bk-tipd-go");
    await p.keyboard.press("Enter");
    await p.waitForFunction(() => document.getElementById("e-tip").classList.contains("is-on"));
    s = await state(p);
    assert.deepEqual([s.open, s.checked, s.focus, s.status], [true, [], "bk-tip", ERRORS.tip.text], "by a key too");
    assert.ok(await p.evaluate(() => getComputedStyle(document.getElementById("bk-tip")).outlineStyle !== "none"), "after a key the group shows the focus ring around all six choices");
    assert.ok(untouched(await tiles(p)), `and no single choice is ringed or drawn as chosen: ${JSON.stringify(await tiles(p))}`);
    await p.click("#bk-tipd-x");
    await shut(p);
    await book(p);
    await p.keyboard.press(TAB(engine));
    assert.equal(await p.evaluate(() => document.activeElement.id), "bk-t-0");
    await p.keyboard.press("Enter");
    await p.waitForFunction(() => document.getElementById("e-tip").classList.contains("is-on"));
    s = await state(p);
    assert.deepEqual([s.open, s.checked, s.focus, s.status], [true, [], "bk-tip", ERRORS.tip.text]);
    await p.waitForTimeout(400);
    assert.deepEqual(p.pays, [], "no Pay request without a choice");
    await p.check("#bk-t-0");
    await p.waitForFunction(() => !document.getElementById("e-tip").classList.contains("is-on"));
    assert.deepEqual(p.errors, []);
    await close(p);
  });

  await check(`TD3 ${engine}: 15% shows the new total and says it and adds its line to the price box, Back and Escape close the dialog, drop the choice and its line and return focus to Book and pay online, and the dialog opens again with nothing chosen and nothing marked invalid`, async () => {
    const p = await open(browser, P, "/book");
    await toDetails(p);
    await book(p);
    await p.check("#bk-t-15");
    await p.waitForFunction((t) => document.getElementById("bk-tipd-t").textContent.endsWith(t), cash(RIDE + TIPS[15]));
    let s = await state(p);
    assert.deepEqual([s.checked, s.total.replace(/\s+/g, " "), s.status.replace(/\s+/g, " ")], [["15"], `Total ${cash(RIDE + TIPS[15])}`, `Total ${cash(RIDE + TIPS[15])}`]);
    let b = await box(p);
    assert.deepEqual([tipLines(b), b.notes, b.total], [[["Tip (15%)", cash(TIPS[15])]], [["Tip (15%)", "100% goes to your driver"]], cash(RIDE + TIPS[15])], "the price box shows the chosen tip as one line with its note, and the total with it");
    await p.click("#bk-tipd-x");
    await shut(p);
    s = await state(p);
    assert.deepEqual([s.open, s.checked, s.focus], [false, [], "bk-submit"]);
    b = await box(p);
    assert.deepEqual([tipLines(b), b.total], [[], cash(RIDE)], "Back takes the tip line out of the price box");
    await book(p);
    assert.deepEqual((await state(p)).checked, []);
    assert.deepEqual(await p.$$eval("#bk-tip input", (i) => i.map((x) => x.matches(":invalid"))), Array(6).fill(false), "reopened, no choice is marked invalid");
    await p.check("#bk-t-custom");
    await p.fill("#bk-tipamt", "40");
    await p.waitForFunction((t) => document.getElementById("price-total").firstChild.textContent === t, cash(RIDE + 4000));
    assert.deepEqual(tipLines(await box(p)), [["Tip", "$40.00"]], "a custom amount shows as the line Tip");
    await p.keyboard.press("Escape");
    await shut(p);
    s = await state(p);
    assert.deepEqual([s.open, s.checked, s.focus, await p.inputValue("#bk-tipamt")], [false, [], "bk-submit", ""]);
    assert.deepEqual([tipLines(await box(p)), (await box(p)).total], [[], cash(RIDE)], "Escape takes it out too");
    await book(p);
    assert.deepEqual([(await state(p)).checked, await p.isVisible("#bk-tipamt")], [[], false]);
    assert.deepEqual(p.pays, []);
    assert.deepEqual(p.errors, []);
    await close(p);
  });

  await check(`TD4 ${engine}: Continue to payment with 15% sends the tip and the shown total, reaches the payment page, whose total is the dialog's total, and sends add_payment_info once, on Continue, and while the payment page opens Back is marked unavailable, drawn muted and does nothing`, async () => {
    const p = await open(browser, P, "/book");
    await toDetails(p);
    await book(p);
    assert.equal(await tipCount(p), 0, "Book and pay online is not a payment yet");
    await p.check("#bk-t-15");
    await Promise.all([p.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/), p.click("#bk-tipd-go")]);
    assert.deepEqual(p.pays.map((b) => [b.tip, b.tip_amount, b.shown_cents]), [["15", undefined, RIDE + TIPS[15]]]);
    await p.waitForFunction(() => /\$/.test(document.getElementById("cf-total").textContent));
    assert.equal(await p.textContent("#cf-total"), cash(RIDE + TIPS[15]));
    assert.deepEqual(p.errors, []);
    await close(p);
    const q = await open(browser, P, "/book");
    await toDetails(q);
    let release;
    const held = new Promise((ok) => (release = ok));
    await q.route("**/api/book", async (r) => {
      if (JSON.parse(r.request().postData() || "{}").action !== "pay") return r.continue();
      await held;
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ kind: "pay", ref: "12345678", url: "https://checkout.stripe.com/c/pay/cs_test_tipdialog1" }) });
    });
    await book(q);
    await q.check("#bk-t-0");
    await q.click("#bk-tipd-go");
    await q.waitForFunction(() => document.getElementById("bk-tipd-go").getAttribute("aria-busy") === "true");
    assert.deepEqual([await tipCount(q), (await state(q)).status, (await state(q)).open], [1, "Opening the Stripe payment page.", true], "add_payment_info goes once, on Continue, and the dialog says what happens");
    assert.equal(await q.getAttribute("#bk-tipd-go", "aria-disabled"), "true");
    assert.deepEqual([await q.getAttribute("#bk-tipd-x", "aria-disabled"), await q.getAttribute("#bk-tipd-x", "aria-busy"), await muted(q, "#bk-tipd-x")], ["true", null, true], "Back is marked unavailable and drawn muted, and only Continue to payment is busy");
    await q.evaluate(() => document.getElementById("bk-tipd-go").click());
    await q.waitForTimeout(300);
    assert.equal(q.pays.length, 1, "a second press while the request runs sends nothing");
    await q.click("#bk-tipd-x", { force: true });
    await q.keyboard.press("Escape");
    await q.waitForTimeout(300);
    assert.deepEqual([(await state(q)).open, (await state(q)).checked], [true, ["0"]], "Back and Escape wait while the payment page opens, so a rider who presses Back is never sent on to pay with the choice cleared");
    release();
    await q.waitForURL(/checkout\.stripe\.com/);
    assert.deepEqual(q.pays.map((b) => [b.tip, b.shown_cents]), [["0", RIDE]], "No tip sends 0 and the ride total");
    await close(q);
  });

  await check(`TD5 ${engine}: a 409 price changed answer keeps the dialog open with the choice, writes the guard text with both totals and the new total to its status line, and the next Continue to payment reaches the payment page with the shown total equal to the amount paid`, async () => {
    const p = await open(browser, P, "/book");
    await toDetails(p);
    let first = true;
    await p.route("**/api/book", (r) => {
      const body = JSON.parse(r.request().postData() || "{}");
      if (body.action !== "pay" || !first) return r.continue();
      first = false;
      return r.continue({ postData: JSON.stringify({ ...body, shown_cents: body.shown_cents + 1 }) });
    });
    await book(p);
    await p.check("#bk-t-20");
    const answer = p.waitForResponse((r) => r.url().endsWith("/api/book") && r.request().method() === "POST");
    await p.click("#bk-tipd-go");
    assert.equal((await answer).status(), 409);
    const guard = `The price changed from ${cash(RIDE + TIPS[20] + 1)} to ${cash(RIDE + TIPS[20])}.`;
    assert.equal(guard, CODE_COPY.guard.price.replace("{from}", cash(RIDE + TIPS[20] + 1)).replace("{to}", cash(RIDE + TIPS[20])));
    await p.waitForFunction((t) => document.getElementById("bk-tipd-s").textContent.startsWith(t), guard);
    const s = await state(p);
    assert.deepEqual([s.open, s.checked, s.status.replace(/\s+/g, " "), s.total.replace(/\s+/g, " ")], [true, ["20"], `${guard} Total ${cash(RIDE + TIPS[20])}`, `Total ${cash(RIDE + TIPS[20])}`]);
    assert.deepEqual(await p.evaluate(() => { const g = document.getElementById("bk-tipd-g"), d = document.getElementById("bk-tipd").getBoundingClientRect(), r = g.getBoundingClientRect(); return [g.textContent, g.checkVisibility(), r.top >= d.top && r.bottom <= d.bottom, document.getElementById("bk-tipd-t").getBoundingClientRect().top >= r.bottom]; }), [guard, true, true, true], "the dialog shows why the total changed, above the total");
    const b = await box(p);
    assert.deepEqual([tipLines(b), b.total], [[["Tip (20%)", cash(TIPS[20])]], cash(RIDE + TIPS[20])], "the price box counts the tip once");
    await Promise.all([p.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/), p.click("#bk-tipd-go")]);
    assert.deepEqual(p.pays.map((b) => [b.tip, b.shown_cents]), [["20", RIDE + TIPS[20]], ["20", RIDE + TIPS[20]]]);
    await p.waitForFunction(() => /\$/.test(document.getElementById("cf-total").textContent));
    assert.equal(await p.textContent("#cf-total"), cash(RIDE + TIPS[20]), "the shown total is the amount paid");
    assert.deepEqual(p.errors, []);
    await close(p);
  });

  await check(`TD6 ${engine}: after a failed Pay request the dialog closes and the error shows, and Try again reopens it with the rider's choice still chosen and Back available again, so one press of Continue to payment pays`, async () => {
    const p = await open(browser, P, "/book");
    await toDetails(p);
    let fail = true;
    await p.route("**/api/book", (r) => {
      const body = JSON.parse(r.request().postData() || "{}");
      if (body.action !== "pay" || !fail) return r.continue();
      fail = false;
      return r.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ kind: "error", code: "stripe", text: "Online payment isn't available right now." }) });
    });
    await book(p);
    await p.check("#bk-t-custom");
    await p.fill("#bk-tipamt", "30");
    await p.click("#bk-tipd-go");
    await p.waitForFunction(() => document.getElementById("q-error").classList.contains("is-on"));
    await shut(p);
    assert.deepEqual(await p.evaluate(() => [document.activeElement.id, document.activeElement.textContent]), ["bk-fix", "Try again"], "focus goes to Try again");
    assert.deepEqual([tipLines(await box(p)), (await box(p)).total], [[["Tip", "$30.00"]], cash(RIDE + 3000)], "the price box keeps the tip the rider chose for Try again");
    await p.click("#q-retry");
    await opened(p);
    const s = await state(p);
    assert.deepEqual([s.checked, await p.inputValue("#bk-tipamt"), await p.isVisible("#bk-tipamt"), s.total.replace(/\s+/g, " ")], [["custom"], "30", true, `Total ${cash(RIDE + 3000)}`]);
    assert.deepEqual([await p.getAttribute("#bk-tipd-x", "aria-disabled"), await p.getAttribute("#bk-tipd-go", "aria-busy"), await muted(p, "#bk-tipd-x")], [null, null, false], "Back is available again");
    await Promise.all([p.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/), p.click("#bk-tipd-go")]);
    assert.deepEqual(p.pays.map((b) => [b.tip, b.tip_amount, b.shown_cents]), [["custom", "30", RIDE + 3000], ["custom", "30", RIDE + 3000]]);
    assert.deepEqual(p.errors, []);
    await close(p);
    const q = await open(browser, P, "/book");
    await toDetails(q);
    await q.route("**/api/book", (r) => (JSON.parse(r.request().postData() || "{}").action === "pay" ? r.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ kind: "error", code: "stripe", text: "Online payment isn't available right now." }) }) : r.continue()));
    await book(q);
    await q.check("#bk-t-20");
    await q.click("#bk-tipd-go");
    await q.waitForFunction(() => document.getElementById("q-error").classList.contains("is-on"));
    await shut(q);
    await q.click("#bk-back");
    await q.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
    await priced(q);
    const b = await box(q);
    assert.deepEqual([tipLines(b), b.total, await q.evaluate(() => document.querySelectorAll("[name=tip]:checked").length)], [[], cash(RIDE), 0], "going back to the cars drops the tip, so step 1 never shows one");
    assert.deepEqual(q.errors, []);
    await close(q);
  });

  const blocked = async (init) => {
    const p = await open(browser, P, "/book", { init });
    await p.route(/\/assets\/pay2\.[A-Za-z0-9_-]+\.js$/, (r) => r.abort());
    await p.reload({ waitUntil: "load" });
    await p.waitForFunction(() => P2 === -1, null, { timeout: 8000 });
    await p.click('label[for="bk-one"]');
    await place(p, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await place(p, "to", "350 5th Ave, New York, NY 10118");
    await p.fill("#bk-date", DATE);
    await p.selectOption("#bk-time", "12:40");
    await p.click("#bk-view");
    await priced(p);
    await p.click("#bk-next");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
    for (const [k, v] of Object.entries(ME)) await p.fill(`#bk-${k}`, v);
    await book(p);
    return p;
  };
  await check(`TD7 ${engine}: with pay2.js blocked, Book and pay online opens the dialog on its first press with the six choices and the total, each percent's total from the server, Continue to payment with nothing chosen still asks for a choice, a choice shows the new total, and one press with a choice posts the form natively to the payment page without opening the dialog again`, async () => {
    const p = await blocked(() => { const real = HTMLDialogElement.prototype.showModal; HTMLDialogElement.prototype.showModal = function () { window.__modals = (window.__modals || 0) + 1; return real.call(this); }; });
    assert.deepEqual([await p.$$eval("#bk-tip label", (l) => l.map((x) => x.textContent)), (await state(p)).total.replace(/\s+/g, " ")], [["No tip", "25%", "20%", "15%", "10%", "Custom amount"], `Total ${cash(RIDE)}`], "the choices and the total do not wait for pay2.js");
    await p.click("#bk-tipd-go");
    await p.waitForFunction(() => document.getElementById("e-tip").classList.contains("is-on"));
    assert.deepEqual(p.pays, []);
    for (const n of [25, 20, 15]) {
      await p.check(`#bk-t-${n}`);
      assert.equal((await state(p)).total.replace(/\s+/g, " "), `Total ${cash(RIDE + TIPS[n])}`, `${n}% takes its tip from the server without pay2.js`);
    }
    await p.check("#bk-t-10");
    assert.deepEqual([(await state(p)).total.replace(/\s+/g, " "), tipLines(await box(p))], [`Total ${cash(RIDE + TIPS[10])}`, [["Tip (10%)", cash(TIPS[10])]]]);
    assert.equal(await p.evaluate(() => window.__modals), 1, "the dialog opened once");
    const [post] = await Promise.all([p.waitForRequest((r) => r.url().endsWith("/api/book") && r.method() === "POST"), p.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/, { waitUntil: "commit" }), p.click("#bk-tipd-go")]);
    const sent = new URLSearchParams(post.postData());
    assert.deepEqual([sent.get("tip"), sent.get("action"), /json/.test(post.headers()["content-type"] || "")], ["10", "pay", false]);
    assert.equal(p.pays.length, 1);
    await close(p);
  });

  await check(`TD7 ${engine}: with pay2.js blocked, Enter on a chosen choice or in the amount runs Continue to payment once, which posts the form natively with the tip`, async () => {
    for (const [pick, amount] of [["15", ""], ["custom", "30"]]) {
      const p = await blocked();
      await p.check(`#bk-t-${pick}`);
      if (amount) await p.fill("#bk-tipamt", amount);
      else await p.focus(`#bk-t-${pick}`);
      const [post] = await Promise.all([p.waitForRequest((r) => r.url().endsWith("/api/book") && r.method() === "POST"), p.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/, { waitUntil: "commit" }), p.keyboard.press("Enter")]);
      const sent = new URLSearchParams(post.postData());
      assert.deepEqual([sent.get("action"), sent.get("tip"), sent.get("tip_amount"), p.pays.length], ["pay", pick, amount, 1], pick);
      await close(p);
    }
  });

  await check(`TD8 ${engine}: Enter on a chosen choice keeps it and runs Continue to payment, and Enter in the amount runs Continue to payment with the typed amount`, async () => {
    for (const [pick, amount, want] of [["25", "", ["25", undefined, RIDE + TIPS[25]]], ["custom", "45", ["custom", "45", RIDE + 4500]]]) {
      const p = await open(browser, P, "/book");
      await toDetails(p);
      await book(p);
      await p.check(`#bk-t-${pick}`);
      if (amount) await p.fill("#bk-tipamt", amount);
      else await p.focus(`#bk-t-${pick}`);
      await Promise.all([p.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/), p.keyboard.press("Enter")]);
      assert.deepEqual(p.pays.map((b) => [b.tip, b.tip_amount, b.shown_cents]), [want], pick);
      assert.deepEqual(p.errors, []);
      await close(p);
    }
  });

  await check(`TD9 ${engine}: with WINTER10, 20% shows the note that the tip is on the fare before the code, no figure on the choice and the coded total plus 20% of that fare, and No tip takes the note away`, async () => {
    const p = await open(browser, C, "/book");
    await p.click('label[for="bk-one"]');
    await place(p, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await place(p, "to", "350 5th Ave, New York, NY 10118");
    await when(p);
    await p.click("#bk-view");
    await priced(p);
    if (await p.isVisible("#bk-code-add")) await p.click("#bk-code-add");
    await p.fill("#bk-code-t", "WINTER10");
    await p.click("#bk-code-go");
    await p.waitForFunction(() => /WINTER10/.test(document.getElementById("bk-code-m").textContent));
    await priced(p);
    const coded = await p.evaluate(() => Math.round(Number(document.getElementById("price-total").firstChild.textContent.replace(/[$,]/g, "")) * 100));
    assert.ok(coded < RIDE, String(coded));
    assert.doesNotMatch(await p.textContent("#price-save"), /tip/, "the price box line says only the saving");
    await p.click("#bk-next");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
    for (const [k, v] of Object.entries(ME)) await p.fill(`#bk-${k}`, v);
    await book(p);
    assert.equal(await p.isVisible("#bk-tipd-n"), false);
    await p.check("#bk-t-20");
    await p.waitForFunction(() => !document.getElementById("bk-tipd-n").hidden);
    const s = await state(p);
    assert.deepEqual([await p.textContent("#bk-tipd-n"), await p.textContent('label[for="bk-t-20"]'), s.total.replace(/\s+/g, " "), s.status.replace(/\s+/g, " ")], ["The 20% tip is on the fare before the code.", "20%", `Total ${cash(coded + TIPS[20])}`, `The 20% tip is on the fare before the code. Total ${cash(coded + TIPS[20])}`]);
    await p.check("#bk-t-0");
    await p.waitForFunction(() => document.getElementById("bk-tipd-n").hidden);
    assert.equal((await state(p)).total.replace(/\s+/g, " "), `Total ${cash(coded)}`);
    await Promise.all([p.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/), p.click("#bk-tipd-go")]);
    assert.deepEqual(p.pays.map((b) => [b.tip, b.shown_cents, b.code]), [["0", coded, "WINTER10"]]);
    assert.deepEqual(p.errors, []);
    await close(p);
  });

  await check(`TD10 ${engine}: Back from the Stripe page through the back and forward cache shows the dialog closed with nothing chosen, and Book and pay online opens it empty`, async () => {
    const p = await open(browser, P, "/book");
    await toDetails(p);
    await p.evaluate(() => addEventListener("pageshow", (e) => (window.__ps = e.persisted)));
    await p.route("**/api/book", async (r) => {
      const body = JSON.parse(r.request().postData() || "{}");
      if (body.action !== "pay") return r.continue();
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ kind: "pay", ref: "12345678", url: "https://checkout.stripe.com/c/pay/cs_test_tipdialogback1" }) });
    });
    await book(p);
    await p.check("#bk-t-25");
    await Promise.all([p.waitForURL(/checkout\.stripe\.com/), p.click("#bk-tipd-go")]);
    await p.goBack({ waitUntil: "commit" });
    await p.waitForFunction(() => document.getElementById("book-form") && document.getElementById("book-form").dataset.step === "details");
    await p.waitForTimeout(300);
    const restored = await p.evaluate(() => window.__ps === true);
    const s = await state(p);
    assert.equal(s.open, false, "the dialog is closed");
    if (restored) assert.deepEqual([s.checked, tipLines(await box(p))], [[], []], "nothing chosen and no tip line after the back and forward cache");
    await book(p);
    assert.deepEqual((await state(p)).checked, [], "Book and pay online opens it with nothing chosen");
    console.log(`       ${engine}: back from Stripe ${restored ? "came from the back and forward cache" : "loaded the page again"}`);
    await p.check("#bk-t-25");
    await p.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await shut(p);
    assert.deepEqual([(await state(p)).checked, await p.inputValue("#bk-tipamt"), tipLines(await box(p))], [[], "", []], "a page shown from the back and forward cache closes the dialog and drops the choice and its line");
    await book(p);
    assert.deepEqual((await state(p)).checked, [], "and the next Book and pay online opens it empty");
    assert.deepEqual(p.errors, []);
    await close(p);
  });

  await check(`TD20 ${engine}: with 15% chosen, the browser's Back from the Stripe page with the back and forward cache off, and a plain reload with 15% chosen again, each show the details with the dialog closed, nothing chosen, no amount, no Tip row and the total without a tip in the price box, Your trip and the phone bar, and the six choices carry autocomplete off`, async () => {
    const p = await open(browser, P, "/book", { init: () => addEventListener("pageshow", (e) => (window.__ps = e.persisted)) });
    await toDetails(p);
    await p.route("**/api/book", async (r) => {
      const body = JSON.parse(r.request().postData() || "{}");
      if (body.action !== "pay") return r.continue();
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ kind: "pay", ref: "12345678", url: "https://checkout.stripe.com/c/pay/cs_test_tipdialogback2" }) });
    });
    const seen = async () => {
      await p.waitForFunction(() => typeof window.__ps === "boolean" && document.getElementById("book-form").dataset.step === "details");
      await priced(p);
      const s = await p.evaluate(() => ({ how: [(performance.getEntriesByType("navigation")[0] || {}).type, window.__ps], open: document.getElementById("bk-tipd").open, checked: [...document.querySelectorAll("[name=tip]:checked")].map((x) => x.value), amount: document.getElementById("bk-tipamt").value, totals: ["price-total", "bk-tot-v", "bk-bar-total"].map((i) => ((document.getElementById(i).firstChild || {}).textContent || "").trim()) }));
      return { ...s, lines: tipLines(await box(p)) };
    };
    await book(p);
    await p.check("#bk-t-15");
    await p.waitForFunction((t) => document.getElementById("price-total").firstChild.textContent === t, cash(RIDE + TIPS[15]));
    assert.deepEqual(tipLines(await box(p)), [["Tip (15%)", cash(TIPS[15])]]);
    await Promise.all([p.waitForURL(/checkout\.stripe\.com/), p.click("#bk-tipd-go")]);
    await p.goBack({ waitUntil: "load" });
    const back = await seen();
    assert.deepEqual(back.how, ["back_forward", false], "Back loaded the page again, with the back and forward cache off");
    assert.deepEqual([back.open, back.checked, back.amount, back.lines, back.totals], [false, [], "", [], Array(3).fill(cash(RIDE))], "after Back from the Stripe page nothing is chosen and no tip is shown");
    await book(p);
    assert.deepEqual((await state(p)).checked, [], "Book and pay online opens the dialog with nothing chosen");
    await p.check("#bk-t-15");
    await p.waitForFunction((t) => document.getElementById("price-total").firstChild.textContent === t, cash(RIDE + TIPS[15]));
    await p.reload({ waitUntil: "load" });
    const again = await seen();
    assert.deepEqual(again.how, ["reload", false]);
    assert.deepEqual([again.open, again.checked, again.amount, again.lines, again.totals], [false, [], "", [], Array(3).fill(cash(RIDE))], "after a reload nothing is chosen and no tip is shown");
    assert.deepEqual(await p.$$eval("[name=tip]", (x) => x.map((i) => i.getAttribute("autocomplete"))), Array(6).fill("off"), "the browser keeps no tip choice to put back");
    assert.deepEqual(p.errors, []);
    await close(p);
  });

  await check(`TD21 ${engine}: a choice put back after the booking script ran, as Chromium does when Back loads the page again, is dropped when the page shows, on /book with the trip restored and on the home page: nothing chosen, no amount, no Tip row and the total without a tip`, async () => {
    const init = () => {
      addEventListener("pageshow", (e) => (window.__ps = e.persisted));
      document.addEventListener("DOMContentLoaded", () => {
        if (!sessionStorage.getItem("td-put")) return;
        sessionStorage.removeItem("td-put");
        document.getElementById("bk-t-15").checked = true;
        document.getElementById("bk-tipamt").value = "40";
      });
    };
    const put = async (page) => {
      await page.evaluate(() => sessionStorage.setItem("td-put", "1"));
      await page.reload({ waitUntil: "load" });
      await page.waitForFunction(() => typeof window.__ps === "boolean");
      return page.evaluate(() => [sessionStorage.getItem("td-put"), [...document.querySelectorAll("[name=tip]:checked")].map((x) => x.value), document.getElementById("bk-tipamt").value]);
    };
    const p = await open(browser, P, "/book", { init });
    await toDetails(p);
    assert.deepEqual(await put(p), [null, [], ""], "on /book");
    await priced(p);
    const b = await box(p);
    assert.deepEqual([tipLines(b), b.total], [[], cash(RIDE)]);
    assert.deepEqual(p.errors, []);
    await close(p);
    const h = await open(browser, P, "/", { init });
    assert.deepEqual(await put(h), [null, [], ""], "on the home page");
    assert.deepEqual(h.errors, []);
    await close(h);
  });

  await check(`TD22 ${engine}: the trip kept in the tab from /book with a custom $40 tip fills the home page form without the tip: nothing chosen and no amount once the booking script ran and when the page shows`, async () => {
    const p = await open(browser, P, "/book", { init: () => {
      addEventListener("pageshow", (e) => (window.__ps = e.persisted));
      document.addEventListener("DOMContentLoaded", () => (window.__ran = [document.getElementById("bk-from").value, [...document.querySelectorAll("[name=tip]:checked")].map((x) => x.value), document.getElementById("bk-tipamt").value]));
    } });
    await toDetails(p);
    const from = await p.inputValue("#bk-from");
    await book(p);
    await p.check("#bk-t-custom");
    await p.fill("#bk-tipamt", "40");
    await p.waitForFunction((t) => document.getElementById("price-total").firstChild.textContent === t, cash(RIDE + 4000));
    await p.goto(`${P.base}/`, { waitUntil: "load" });
    await p.waitForFunction(() => typeof window.__ps === "boolean");
    const now = await p.evaluate(() => [document.getElementById("bk-from").value, [...document.querySelectorAll("[name=tip]:checked")].map((x) => x.value), document.getElementById("bk-tipamt").value]);
    assert.deepEqual([await p.evaluate(() => window.__ran), now], [[from, [], ""], [from, [], ""]]);
    assert.deepEqual(p.errors, []);
    await close(p);
  });

  for (const width of [390, 1440]) {
    await check(`TF1 ${engine} ${width}: the vehicle step offers the tip again, Add a tip? with its line and the dialog's six choices in its order with no dollar figures and nothing chosen, 15% there adds the Tip (15%) row with its note and the total to the price box, says the total and is the dialog's choice, Book and pay online still opens the dialog first, on 15% with the total with the tip, and Continue to payment pays it`, async () => {
      const p = await open(browser, P, "/book", { width });
      await toOptions(p);
      assert.deepEqual([await p.textContent("#bk-tip-f legend"), await p.textContent("#bk-tip-h"), await p.isVisible("#bk-tip-f")], ["Add a tip?", "Optional, 100% goes to your driver.", true]);
      assert.deepEqual(await p.$$eval("#bk-tip-opts label", (l) => l.map((x) => x.textContent)), ["No tip", "25%", "20%", "15%", "10%", "Custom amount"]);
      assert.deepEqual(await p.$$eval("#bk-tip-opts input", (i) => i.map((x) => [x.value, x.checked])), ["0", "25", "20", "15", "10", "custom"].map((v) => [v, false]), "nothing is chosen for the rider");
      for (const n of Object.keys(TIPS)) assert.equal(await p.getByRole("radio", { name: `${n}%`, exact: true }).count(), 1, `${n}% is read with no figure`);
      assert.deepEqual([tipLines(await box(p)), (await state(p)).checked], [[], []]);
      await p.click('label[for="bk-ti-15"]');
      await totalIs(p, RIDE + TIPS[15]);
      const b = await box(p);
      assert.deepEqual([tipLines(b), b.notes, b.total], [[["Tip (15%)", cash(TIPS[15])]], [["Tip (15%)", "100% goes to your driver"]], cash(RIDE + TIPS[15])], "the price box shows the chosen tip as one line with its note, and the total with it");
      await p.waitForFunction((t) => document.getElementById("bk-status").textContent === t, `Total ${cash(RIDE + TIPS[15])}`);
      assert.deepEqual([(await state(p)).checked, (await state(p)).open], [["15"], false], "15% on step 1 is the dialog's choice, and no dialog opens");
      await onward(p);
      assert.deepEqual(tipLines(await box(p)), [["Tip (15%)", cash(TIPS[15])]], "the payment step keeps the tip in the price box");
      await book(p);
      const s = await state(p);
      assert.deepEqual([s.open, s.checked, s.focus, s.total.replace(/\s+/g, " ")], [true, ["15"], "bk-tipd-h", `Total ${cash(RIDE + TIPS[15])}`], "Book and pay online opens the dialog on the rider's 15%");
      assert.deepEqual(p.pays, [], "nothing is sent before Continue to payment");
      await Promise.all([p.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/), p.click("#bk-tipd-go")]);
      assert.deepEqual(p.pays.map((x) => [x.tip, x.tip_amount, x.shown_cents, "tip_form" in x]), [["15", undefined, RIDE + TIPS[15], false]]);
      await p.waitForFunction(() => /\$/.test(document.getElementById("cf-total").textContent));
      assert.equal(await p.textContent("#cf-total"), cash(RIDE + TIPS[15]));
      assert.deepEqual(p.errors, []);
      await close(p);
    });
  }

  await check(`TF2 ${engine}: a choice in the dialog moves the choice on step 1 with it, and Back and Escape go back to the rider's choice on step 1: with 15% there, 20% in the dialog checks 20% on step 1, Back returns both to 15% with its row, total and focus on Book and pay online, the next Book and pay online opens on 15%, a custom $40 in the dialog shows on step 1 too, Escape returns to 15% with no amount, and back on the cars 15% is still chosen`, async () => {
    const p = await open(browser, P, "/book");
    await toOptions(p);
    await p.click('label[for="bk-ti-15"]');
    await totalIs(p, RIDE + TIPS[15]);
    await onward(p);
    await book(p);
    await p.check("#bk-t-20");
    await totalIs(p, RIDE + TIPS[20]);
    assert.deepEqual([(await form(p)).checked, tipLines(await box(p)), (await state(p)).total.replace(/\s+/g, " ")], [["20"], [["Tip (20%)", cash(TIPS[20])]], `Total ${cash(RIDE + TIPS[20])}`], "step 1 follows the dialog");
    await p.click("#bk-tipd-x");
    await shut(p);
    let s = await state(p);
    assert.deepEqual([s.checked, (await form(p)).checked, s.focus, tipLines(await box(p)), (await box(p)).total], [["15"], ["15"], "bk-submit", [["Tip (15%)", cash(TIPS[15])]], cash(RIDE + TIPS[15])], "Back goes back to the rider's 15%");
    await book(p);
    assert.deepEqual((await state(p)).checked, ["15"], "and the dialog opens on it again");
    await p.check("#bk-t-custom");
    await p.fill("#bk-tipamt", "40");
    await totalIs(p, RIDE + 4000);
    assert.deepEqual(await form(p), { checked: ["custom"], amount: "40", shown: true }, "a custom amount in the dialog shows in the amount on step 1");
    await p.keyboard.press("Escape");
    await shut(p);
    s = await state(p);
    assert.deepEqual([s.checked, await form(p), await p.inputValue("#bk-tipamt"), tipLines(await box(p)), s.focus], [["15"], { checked: ["15"], amount: "", shown: false }, "", [["Tip (15%)", cash(TIPS[15])]], "bk-submit"], "Escape goes back to 15% with no amount");
    await p.click("#bk-back");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
    await priced(p);
    assert.deepEqual([(await form(p)).checked, await p.isVisible("#bk-tip-f"), tipLines(await box(p)), (await box(p)).total], [["15"], true, [["Tip (15%)", cash(TIPS[15])]], cash(RIDE + TIPS[15])], "back on the cars the rider's 15% is still chosen, with its row");
    assert.deepEqual(p.pays, []);
    assert.deepEqual(p.errors, []);
    await close(p);
  });

  await check(`TF3 ${engine}: a custom amount on step 1: a click on Custom amount shows the amount with the dialog's hint and moves focus to it, a mistake shows its message when the field is left and adds no tip, 40 clears it and adds the Tip row and the total, 20% hides the amount and Custom amount brings 40 back, the dialog opens on Custom amount with 40, and Continue to payment pays custom and 40`, async () => {
    const p = await open(browser, P, "/book");
    await toOptions(p);
    await p.click('label[for="bk-ti-custom"]');
    await p.waitForFunction(() => document.activeElement.id === "bk-tip-amt");
    assert.deepEqual([await p.isVisible("#bk-tip-amt"), await p.textContent("#bk-tip-amt-h"), await p.textContent("#bk-tipamt-h")], [true, TIP_ASK.hint, TIP_ASK.hint]);
    await p.keyboard.type("abc");
    await p.click("#bk-opt-h");
    await p.waitForFunction(() => document.getElementById("e-tip-amt").classList.contains("is-on"));
    assert.deepEqual([await p.textContent("#e-tip-amt"), await p.getAttribute("#bk-tip-amt", "aria-invalid"), tipLines(await box(p)), (await box(p)).total], [ERRORS.tip_amount.text, "true", [], cash(RIDE)]);
    await p.fill("#bk-tip-amt", "40");
    await totalIs(p, RIDE + 4000);
    await p.waitForFunction(() => !document.getElementById("e-tip-amt").classList.contains("is-on"));
    assert.deepEqual([await p.getAttribute("#bk-tip-amt", "aria-invalid"), tipLines(await box(p)), (await state(p)).checked, await p.inputValue("#bk-tipamt")], [null, [["Tip", "$40.00"]], ["custom"], "40"]);
    await p.click('label[for="bk-ti-20"]');
    await totalIs(p, RIDE + TIPS[20]);
    assert.equal(await p.isVisible("#bk-tip-amt"), false, "20% hides the amount");
    await p.click('label[for="bk-ti-custom"]');
    await totalIs(p, RIDE + 4000);
    assert.equal(await p.inputValue("#bk-tip-amt"), "40", "Custom amount brings 40 back");
    await onward(p);
    await book(p);
    const s = await state(p);
    assert.deepEqual([s.checked, await p.inputValue("#bk-tipamt"), await p.isVisible("#bk-tipamt"), s.total.replace(/\s+/g, " ")], [["custom"], "40", true, `Total ${cash(RIDE + 4000)}`]);
    await Promise.all([p.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/), p.click("#bk-tipd-go")]);
    assert.deepEqual(p.pays.map((x) => [x.tip, x.tip_amount, x.shown_cents]), [["custom", "40", RIDE + 4000]]);
    assert.deepEqual(p.errors, []);
    await close(p);
  });

  await check(`TF4 ${engine}: the Back fix covers the choice on step 1: a custom $40 there and a reload, and 15% there and a page shown from the back and forward cache, each show nothing chosen on step 1 or in the dialog, no amount and no Tip row, and after paying 15% chosen there, Back from the Stripe page shows nothing chosen and Book and pay online opens the dialog empty`, async () => {
    const p = await open(browser, P, "/book", { init: () => addEventListener("pageshow", (e) => (window.__ps = e.persisted)) });
    const none = async () => [await form(p), (await state(p)).checked, await p.inputValue("#bk-tipamt"), tipLines(await box(p)), (await box(p)).total];
    const empty = [{ checked: [], amount: "", shown: false }, [], "", [], cash(RIDE)];
    await toOptions(p);
    await p.click('label[for="bk-ti-custom"]');
    await p.fill("#bk-tip-amt", "40");
    await totalIs(p, RIDE + 4000);
    await p.waitForTimeout(400);
    await p.reload({ waitUntil: "load" });
    await p.waitForFunction(() => typeof window.__ps === "boolean" && document.getElementById("book-form").dataset.step === "options");
    await priced(p);
    assert.deepEqual(await none(), empty, "a reload of step 1 drops the choice made there");
    await p.click('label[for="bk-ti-15"]');
    await totalIs(p, RIDE + TIPS[15]);
    await p.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await totalIs(p, RIDE);
    assert.deepEqual(await none(), empty, "a page shown from the back and forward cache drops it too");
    await p.click('label[for="bk-ti-15"]');
    await totalIs(p, RIDE + TIPS[15]);
    await onward(p);
    await p.route("**/api/book", async (r) => {
      const body = JSON.parse(r.request().postData() || "{}");
      if (body.action !== "pay") return r.continue();
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ kind: "pay", ref: "12345678", url: "https://checkout.stripe.com/c/pay/cs_test_tipform1" }) });
    });
    await book(p);
    assert.deepEqual((await state(p)).checked, ["15"]);
    await Promise.all([p.waitForURL(/checkout\.stripe\.com/), p.click("#bk-tipd-go")]);
    await p.goBack({ waitUntil: "commit" });
    await p.waitForFunction(() => document.getElementById("book-form") && document.getElementById("book-form").dataset.step === "details");
    await priced(p);
    await p.waitForTimeout(300);
    assert.deepEqual([(await state(p)).open, ...(await none())], [false, ...empty], "Back from the Stripe page shows nothing chosen");
    await book(p);
    assert.deepEqual([(await state(p)).checked, (await form(p)).checked], [[], []], "and Book and pay online opens the dialog with nothing chosen");
    assert.deepEqual(p.errors, []);
    await close(p);
  });

  await check(`TF5 ${engine}: after a failed payment the dialog's own choice stays for Try again, and going back to the cars returns to the rider's choice on step 1: 25% there, 10% in the dialog, the failed Pay request keeps 10% in the price box and on step 1 while the details show, and Back to vehicles shows 25% chosen with its row`, async () => {
    const p = await open(browser, P, "/book");
    await toOptions(p);
    await p.click('label[for="bk-ti-25"]');
    await totalIs(p, RIDE + TIPS[25]);
    await onward(p);
    await p.route("**/api/book", (r) => (JSON.parse(r.request().postData() || "{}").action === "pay" ? r.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ kind: "error", code: "stripe", text: "Online payment isn't available right now." }) }) : r.continue()));
    await book(p);
    await p.check("#bk-t-10");
    await p.click("#bk-tipd-go");
    await p.waitForFunction(() => document.getElementById("q-error").classList.contains("is-on"));
    await shut(p);
    assert.deepEqual([tipLines(await box(p)), (await form(p)).checked, (await state(p)).checked], [[["Tip (10%)", cash(TIPS[10])]], ["10"], ["10"]], "the failed payment keeps the dialog's 10% for Try again");
    await p.click("#bk-back");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
    await priced(p);
    assert.deepEqual([(await form(p)).checked, (await state(p)).checked, tipLines(await box(p)), (await box(p)).total], [["25"], ["25"], [["Tip (25%)", cash(TIPS[25])]], cash(RIDE + TIPS[25])], "back on the cars the rider's own 25% is chosen again");
    assert.deepEqual(p.errors, []);
    await close(p);
  });

  await check(`TF6 ${engine}: with pay2.js blocked, 15% chosen on step 1 is the dialog's choice when Book and pay online opens it, and Continue to payment posts the form natively once with tip 15`, async () => {
    const p = await open(browser, P, "/book");
    await p.route(/\/assets\/pay2\.[A-Za-z0-9_-]+\.js$/, (r) => r.abort());
    await p.reload({ waitUntil: "load" });
    await p.waitForFunction(() => P2 === -1, null, { timeout: 8000 });
    await p.click('label[for="bk-one"]');
    await place(p, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await place(p, "to", "350 5th Ave, New York, NY 10118");
    await p.fill("#bk-date", DATE);
    await p.selectOption("#bk-time", "12:40");
    await p.click("#bk-view");
    await priced(p);
    await p.click('label[for="bk-ti-15"]');
    await totalIs(p, RIDE + TIPS[15]);
    await p.click("#bk-next");
    await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
    for (const [k, v] of Object.entries(ME)) await p.fill(`#bk-${k}`, v);
    await book(p);
    assert.deepEqual([(await state(p)).checked, (await state(p)).total.replace(/\s+/g, " ")], [["15"], `Total ${cash(RIDE + TIPS[15])}`]);
    const [post] = await Promise.all([p.waitForRequest((r) => r.url().endsWith("/api/book") && r.method() === "POST"), p.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/, { waitUntil: "commit" }), p.click("#bk-tipd-go")]);
    const sent = new URLSearchParams(post.postData());
    assert.deepEqual([sent.get("tip"), sent.get("action"), /json/.test(post.headers()["content-type"] || ""), p.pays.length], ["15", "pay", false, 1]);
    await close(p);
  });

  for (const width of [390, 1440]) {
    await check(`TD11 ${engine} ${width}: the six choices sit in ${width === 390 ? "two columns of three rows in the bottom sheet, which has no drag handle since it cannot be dragged" : "three columns of two rows in a centered dialog at most 560 px wide"}, each one at least 44 px tall`, async () => {
      const p = await open(browser, P, "/book", { width });
      await toDetails(p);
      await book(p);
      const box = await p.evaluate(() => {
        const d = document.getElementById("bk-tipd").getBoundingClientRect();
        const l = [...document.querySelectorAll("#bk-tip label")].map((x) => x.getBoundingClientRect());
        return { d: [Math.round(d.left), Math.round(d.right), Math.round(d.top), Math.round(d.bottom), Math.round(d.width)], cols: new Set(l.map((r) => Math.round(r.left))).size, rows: new Set(l.map((r) => Math.round(r.top))).size, min: Math.min(...l.map((r) => r.height)), vw: innerWidth, vh: innerHeight };
      });
      if (width === 390) {
        assert.deepEqual([box.cols, box.rows, box.d[0], box.d[1], box.d[3]], [2, 3, 0, box.vw, box.vh], JSON.stringify(box));
      } else {
        assert.deepEqual([box.cols, box.rows], [3, 2], JSON.stringify(box));
        assert.ok(box.d[4] <= 560 && Math.abs(box.d[0] - (box.vw - box.d[1])) <= 1 && Math.abs(box.d[2] - (box.vh - box.d[3])) <= 1, JSON.stringify(box));
      }
      assert.ok(box.min >= 44, JSON.stringify(box));
      assert.equal(await p.evaluate(() => getComputedStyle(document.getElementById("bk-tipd"), "::before").content), "none", "no drag handle");
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
      assert.deepEqual(p.errors, []);
      await close(p);
    });
  }

  await check(`TD12 ${engine}: under reduced motion the dialog appears with no movement, and otherwise it fades in within 150 ms`, async () => {
    for (const motion of ["reduce", "no-preference"]) {
      const p = await open(browser, P, "/book", { motion });
      await toDetails(p);
      await book(p);
      const a = await p.evaluate(() => { const s = getComputedStyle(document.getElementById("bk-tipd")); return [s.animationName, parseFloat(s.animationDuration) * (s.animationDuration.endsWith("ms") ? 1 : 1000), s.translate, s.transform]; });
      if (motion === "reduce") assert.ok(a[0] === "none" && a[1] <= 1, JSON.stringify(a));
      else assert.ok(a[0] !== "none" && a[1] > 0 && a[1] <= 150 && ["none", "0px"].includes(a[2] || "none"), JSON.stringify(a));
      await close(p);
    }
  });

  await check(`TD13 ${engine}: without JavaScript the six tip choices show in place in the details, the form holds the post until one is chosen, on Book and pay online and on Enter in a field, No tip reaches the payment page with no tip, and Enter in a field with 15% chosen pays with the tip`, async () => {
    const p = await open(browser, P, "/book", { js: false });
    await p.click('label[for="bk-one"]');
    await p.fill("#bk-from", "John F. Kennedy (JFK), Terminal 4");
    await p.fill("#bk-to", "350 5th Ave, New York, NY 10118");
    await p.fill("#bk-date", DATE);
    await p.selectOption("#bk-time", "12:40");
    for (const [k, v] of Object.entries(ME)) await p.fill(`#bk-${k}`, v);
    assert.deepEqual(await p.$$eval("#bk-tip label", (l) => l.map((x) => x.getClientRects().length > 0)), Array(6).fill(true));
    assert.deepEqual([await p.isVisible("#bk-tipd-h"), await p.isVisible("#bk-tipd-p"), await p.isVisible("#bk-tipamt"), await p.isVisible("#bk-tipd-go")], [true, true, true, false]);
    await p.click("#bk-submit");
    await p.waitForTimeout(500);
    assert.deepEqual([p.pays.length, new URL(p.url()).pathname], [0, "/book"], "the browser holds the post until a tip is chosen");
    await p.check("#bk-t-0");
    const [post] = await Promise.all([p.waitForRequest((r) => r.url().endsWith("/api/book")), p.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/, { waitUntil: "commit" }), p.click("#bk-submit")]);
    assert.equal(new URLSearchParams(post.postData()).get("tip"), "0");
    await close(p);
    const q = await open(browser, P, "/book", { js: false });
    await q.click('label[for="bk-one"]');
    await q.fill("#bk-from", "John F. Kennedy (JFK), Terminal 4");
    await q.press("#bk-from", "Enter");
    await q.waitForTimeout(500);
    assert.deepEqual([q.pays.length, new URL(q.url()).pathname, await q.inputValue("#bk-from")], [0, "/book", "John F. Kennedy (JFK), Terminal 4"], "Enter with only the pickup typed is held and keeps it");
    await q.fill("#bk-to", "350 5th Ave, New York, NY 10118");
    await q.fill("#bk-date", DATE);
    await q.selectOption("#bk-time", "12:40");
    for (const [k, v] of Object.entries(ME)) await q.fill(`#bk-${k}`, v);
    await q.press("#bk-phone", "Enter");
    await q.waitForTimeout(500);
    assert.deepEqual([q.pays.length, new URL(q.url()).pathname, await q.inputValue("#bk-name")], [0, "/book", ME.name], "Enter in a field with no tip chosen is held the same way and keeps what was typed");
    await q.check("#bk-t-15");
    const [sent] = await Promise.all([q.waitForRequest((r) => r.url().endsWith("/api/book")), q.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/, { waitUntil: "commit" }), q.press("#bk-phone", "Enter")]);
    const f = new URLSearchParams(sent.postData());
    assert.deepEqual([f.get("action"), f.get("tip"), f.get("from_text")], ["options", "15", "John F. Kennedy (JFK), Terminal 4"], "the post goes through the hidden View prices with the tip, and the server takes it as the payment");
    await close(q);
  });

  await check(`TD14 ${engine}: View prices posted by the form itself while pay.js has not run skips the hidden tip choice and hands the trip to /book with no payment, where the prices show and the tip is chosen in the dialog`, async () => {
    let block = true;
    const p = await open(browser, P, "/");
    await p.route(/\/assets\/pay\.[A-Za-z0-9_-]+\.js$/, (r) => (block ? r.abort() : r.continue()));
    await p.reload({ waitUntil: "load" });
    assert.equal(await p.evaluate(() => document.getElementById("book-form").classList.contains("is-js")), false);
    await p.click('label[for="bk-one"]');
    await p.fill("#bk-from", "John F. Kennedy (JFK), Terminal 4");
    await p.fill("#bk-to", "350 5th Ave, New York, NY 10118");
    await p.fill("#bk-date", DATE);
    await p.selectOption("#bk-time", "12:40");
    block = false;
    const [post] = await Promise.all([p.waitForRequest((r) => r.url().endsWith("/api/book") && r.method() === "POST"), p.waitForURL(/\/book#options$/), p.click("#bk-view")]);
    const sent = new URLSearchParams(post.postData());
    assert.deepEqual([sent.get("action"), sent.has("tip")], ["options", false]);
    await priced(p);
    assert.deepEqual([await p.inputValue("#bk-from"), await p.inputValue("#bk-to"), await p.getAttribute("#book-form", "data-step")], ["John F. Kennedy (JFK), Terminal 4", "350 5th Ave, New York, NY 10118", "options"]);
    assert.deepEqual(p.pays.map((b) => b.action), ["options"], "the hand-off pays nothing");
    await close(p);
  });

  await check(`TD15 ${engine}: Custom amount takes whole dollars of $1 or more only, so 0 gets the amount message like any other mistake, asks once before a tip larger than the ride, and a total over the Stripe maximum keeps the dialog open with its message on the amount`, async () => {
    const p = await open(browser, P, "/book");
    await toDetails(p);
    await book(p);
    await p.check("#bk-t-custom");
    await p.waitForFunction(() => document.activeElement.id === "bk-tipamt" || !document.getElementById("bk-tipamt-f").hidden);
    assert.equal(await p.textContent("#bk-tipamt-h"), TIP_ASK.hint);
    for (const v of ["", "abc", "40.5", "0", "00"]) {
      await p.fill("#bk-tipamt", v);
      await p.click("#bk-tipd-go");
      await p.waitForFunction(() => document.getElementById("e-tip_amount").classList.contains("is-on"));
      assert.deepEqual([await p.evaluate(() => document.activeElement.id), await p.getAttribute("#bk-tipamt", "aria-invalid"), (await state(p)).open, await p.textContent("#e-tip_amount")], ["bk-tipamt", "true", true, ERRORS.tip_amount.text], v);
    }
    assert.deepEqual(p.pays, []);
    await p.fill("#bk-tipamt", "1,000");
    await p.click("#bk-tipd-go");
    await p.waitForFunction((t) => document.getElementById("bk-tipamt-h").textContent === t, TIP_ASK.over);
    assert.deepEqual([(await state(p)).status, p.pays.length], [TIP_ASK.over, 0], "the first press asks");
    const top = Math.floor((STRIPE_MAX_CENTS - RIDE) / 100) + 1;
    await p.fill("#bk-tipamt", String(top));
    assert.equal(await p.textContent("#bk-tipamt-h"), TIP_ASK.hint, "a new amount puts the hint back");
    await p.click("#bk-tipd-go");
    await p.waitForFunction((t) => document.getElementById("bk-tipamt-h").textContent === t, TIP_ASK.over);
    const answer = p.waitForResponse((r) => r.url().endsWith("/api/book") && r.request().method() === "POST");
    await p.click("#bk-tipd-go");
    assert.equal((await answer).status(), 422);
    await p.waitForFunction(() => document.getElementById("e-tip_amount").classList.contains("is-on"));
    assert.deepEqual([await p.textContent("#e-tip_amount"), await p.evaluate(() => document.activeElement.id), (await state(p)).open], [TIP_ASK.max.replace("{max}", cash(STRIPE_MAX_CENTS)), "bk-tipamt", true]);
    await p.fill("#bk-tipamt", "1,000");
    await p.click("#bk-tipd-go");
    await p.waitForFunction((t) => document.getElementById("bk-tipamt-h").textContent === t, TIP_ASK.over);
    await Promise.all([p.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/), p.click("#bk-tipd-go")]);
    assert.deepEqual(p.pays.at(-1).tip_amount, "1000", "thousands commas are read as whole dollars");
    assert.deepEqual(p.errors, []);
    await close(p);
  });

  await check(`TD16 ${engine}: a round trip asks the same way, its percents on the fare of both rides and its total named Total, both rides`, async () => {
    const p = await open(browser, P, "/book");
    await toDetails(p, { back: true });
    await book(p);
    const both = Object.fromEntries([10, 15, 20, 25].map((n) => [n, percentCents(2 * FARE, String(n))]));
    assert.deepEqual([await p.$$eval(".bk-tc", (s) => s.length), await p.$$eval("#bk-tip label", (l) => l.map((x) => x.textContent))], [0, ["No tip", "25%", "20%", "15%", "10%", "Custom amount"]]);
    for (const n of [25, 20, 10]) {
      await p.check(`#bk-t-${n}`);
      await p.waitForFunction((t) => document.getElementById("bk-tipd-t").textContent.endsWith(t), cash(2 * RIDE + both[n]));
    }
    await p.check("#bk-t-15");
    await p.waitForFunction((t) => document.getElementById("bk-tipd-t").textContent.endsWith(t), cash(2 * RIDE + both[15]));
    assert.equal((await state(p)).total.replace(/\s+/g, " "), `Total, both rides ${cash(2 * RIDE + both[15])}`);
    assert.equal(cash(both[15]), "$46.14");
    await Promise.all([p.waitForURL(/\/booking-confirmed\?session_id=cs_mock_/), p.click("#bk-tipd-go")]);
    assert.deepEqual(p.pays.map((b) => [b.tip, b.shown_cents]), [["15", 2 * RIDE + both[15]]]);
    assert.deepEqual(p.errors, []);
    await close(p);
  });

  await check(`TD17 ${engine} 390: the phone bar's pay button on the details step opens the dialog too, with nothing chosen, and Back returns focus to where it was, since the bar is not shown on this step`, async () => {
    const p = await open(browser, P, "/book");
    await toDetails(p);
    await p.focus("#bk-name");
    await p.evaluate(() => document.getElementById("bk-bar-go").click());
    await opened(p);
    assert.deepEqual([(await state(p)).checked, (await state(p)).focus], [[], "bk-tipd-h"]);
    await p.click("#bk-tipd-x");
    await shut(p);
    assert.equal(await p.evaluate(() => document.activeElement.id), "bk-name");
    assert.deepEqual(p.pays, []);
    await close(p);
  });

  await check(`TD18 ${engine}: after a 409 with 20% chosen the page's WhatsApp and email texts carry the trip as priced, with no tip and the total without it, also after Back, and the dialog then opens with nothing chosen and no price change line`, async () => {
    const p = await open(browser, P, "/book");
    await toDetails(p);
    const plain = (all) => all.length > 0 && all.every((t) => !t.includes("Gratuity") && t.includes(`\nTotal shown: ${cash(RIDE)}`));
    assert.ok(plain(await texts(p)), (await texts(p)).join(" | "));
    let first = true;
    await p.route("**/api/book", (r) => {
      const body = JSON.parse(r.request().postData() || "{}");
      if (body.action !== "pay" || !first) return r.continue();
      first = false;
      return r.continue({ postData: JSON.stringify({ ...body, shown_cents: body.shown_cents + 1 }) });
    });
    await book(p);
    await p.check("#bk-t-20");
    const answer = p.waitForResponse((r) => r.url().endsWith("/api/book") && r.request().method() === "POST");
    await p.click("#bk-tipd-go");
    assert.equal((await answer).status(), 409);
    await p.waitForFunction(() => !document.getElementById("bk-tipd-g").hidden);
    assert.ok(plain(await texts(p)), `after the 409: ${(await texts(p)).join(" | ")}`);
    await p.click("#bk-tipd-x");
    await shut(p);
    assert.ok(plain(await texts(p)), `after Back: ${(await texts(p)).join(" | ")}`);
    await book(p);
    assert.deepEqual([(await state(p)).checked, await p.isVisible("#bk-tipd-g")], [[], false]);
    assert.deepEqual(p.pays.length, 1, "the 409 Pay request was the only one");
    assert.deepEqual(p.errors, []);
    await close(p);
  });

  for (const [width, height] of [[568, 320], [320, 480]]) {
    await check(`TD19 ${engine} ${width}x${height}: on a short screen the tip message, the focused amount with its hint and the amount message stay above the sticky row of Continue to payment and Back, and the group of choices, which takes focus, starts in view right under its message`, async () => {
      const p = await open(browser, P, "/book", { width, height });
      await toDetails(p);
      await book(p);
      const spot = (id) => p.evaluate((i) => { const e = document.getElementById(i).getBoundingClientRect(), f = document.querySelector("#bk-tipd .bk-xr__f").getBoundingClientRect(), d = document.getElementById("bk-tipd").getBoundingClientRect(); return { shown: e.height > 0, above: e.bottom <= f.top + 0.5, seen: e.bottom > d.top + 8 && e.top < f.top }; }, id);
      await p.click("#bk-tipd-go");
      await p.waitForFunction(() => document.getElementById("e-tip").classList.contains("is-on"));
      await p.waitForTimeout(300);
      assert.deepEqual([await spot("e-tip"), (await spot("bk-tip")).seen, (await spot("bk-t-0")).seen, await p.evaluate(() => document.activeElement.id)], [{ shown: true, above: true, seen: true }, true, true, "bk-tip"]);
      await p.click('label[for="bk-t-custom"]');
      await p.waitForFunction(() => document.activeElement.id === "bk-tipamt");
      await p.waitForTimeout(300);
      assert.deepEqual([(await spot("bk-tipamt")).above, (await spot("bk-tipamt-h")).above], [true, true], "the focused amount and its hint");
      await p.click("#bk-tipd-go");
      await p.waitForFunction(() => document.getElementById("e-tip_amount").classList.contains("is-on"));
      await p.waitForTimeout(300);
      assert.deepEqual([await p.evaluate(() => document.activeElement.id), (await spot("bk-tipamt")).above, (await spot("e-tip_amount")).above], ["bk-tipamt", true, true], "the amount and its message");
      await p.fill("#bk-tipamt", "1,000");
      await p.click("#bk-tipd-go");
      await p.waitForFunction((t) => document.getElementById("bk-tipamt-h").textContent === t, TIP_ASK.over);
      await p.waitForTimeout(300);
      assert.equal((await spot("bk-tipamt-h")).above, true, "the ask before a tip larger than the ride");
      assert.deepEqual(p.errors, []);
      await close(p);
    });
  }

  await check(`TD23 ${engine}: Enter on the details step never opens the dialog, as the next key of a phone keyboard sends Enter: with the name, email and mobile filled, Enter moves from the name to the email, the mobile, the flight number, the pickup terminal and Add a note in page order, Enter on Add a note opens the note, Enter in the flight number and on the terminal then moves on to the note, Enter on Someone else is riding moves to the name, and only Book and pay online opens the dialog`, async () => {
    const p = await open(browser, P, "/book");
    await toDetails(p);
    const at = () => p.evaluate(() => document.activeElement.id);
    await p.focus("#bk-name");
    const seen = [];
    for (let i = 0; i < 5; i++) {
      await p.keyboard.press("Enter");
      seen.push(await at());
    }
    assert.deepEqual(seen, ["bk-email", "bk-phone", "bk-dflight", "bk-from-term", "bk-notes-add"], "each Enter moves to the next field the rider can fill");
    await p.keyboard.press("Enter");
    assert.deepEqual([await at(), await p.isVisible("#bk-notes")], ["bk-notes", true], "Enter on Add a note opens the note");
    await p.fill("#bk-dflight", "");
    await p.focus("#bk-dflight");
    await p.keyboard.type("DL 1234");
    await p.keyboard.press("Enter");
    assert.equal(await at(), "bk-from-term", "Enter after the flight number moves to the pickup terminal");
    await p.keyboard.press("Enter");
    assert.equal(await at(), "bk-notes", "Enter on the pickup terminal moves to the note");
    await p.focus("#bk-r-other");
    await p.keyboard.press("Enter");
    assert.deepEqual([await at(), await p.isChecked("#bk-r-other")], ["bk-name", false], "Enter on Someone else is riding moves to the name and leaves the box as it was");
    await p.waitForTimeout(300);
    assert.deepEqual([(await state(p)).open, p.pays], [false, []], "no Enter opened the dialog or sent a Pay request");
    await book(p);
    assert.deepEqual([(await state(p)).checked, p.pays], [[], []], "Book and pay online opens the dialog with nothing chosen");
    assert.deepEqual(p.errors, []);
    await close(p);
  });

  await check(`TD24 ${engine}: Escape after typing a custom amount drops the amount and the page's status line says no total that was never applied: it keeps what it said before the dialog, and the price box shows the total without a tip`, async () => {
    const p = await open(browser, P, "/book");
    await toDetails(p);
    const before = await p.textContent("#bk-status");
    await book(p);
    await p.check("#bk-t-custom");
    await p.click("#bk-tipamt");
    await p.keyboard.type("40");
    await p.waitForFunction((t) => document.getElementById("price-total").firstChild.textContent === t, cash(RIDE + 4000));
    await p.keyboard.press("Escape");
    await shut(p);
    await p.waitForTimeout(300);
    const s = await state(p);
    assert.deepEqual([s.open, s.checked, s.focus, await p.inputValue("#bk-tipamt"), tipLines(await box(p)), (await box(p)).total], [false, [], "bk-submit", "", [], cash(RIDE)]);
    const status = await p.textContent("#bk-status");
    assert.ok(!status.includes(cash(RIDE + 4000)), `the status line names a total that was never applied: ${status}`);
    assert.equal(status, before, "the status line keeps what it said before the dialog");
    await book(p);
    await p.check("#bk-t-custom");
    await p.click("#bk-tipamt");
    await p.keyboard.type("30");
    await p.click("#bk-tipd-x");
    await shut(p);
    await p.waitForTimeout(300);
    assert.deepEqual([await p.textContent("#bk-status"), (await box(p)).total], [before, cash(RIDE)], "Back after typing an amount says nothing either");
    assert.deepEqual(p.pays, []);
    assert.deepEqual(p.errors, []);
    await close(p);
  });
}

for (const [, browser] of ENGINES) await browser.close();
if (failures) {
  console.error(`\n${failures} tip dialog test(s) failed`);
  process.exit(1);
}
console.log("\nAll tip dialog tests passed");
process.exit(0);
