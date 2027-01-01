import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const { POLICY } = await import(pathToFileURL(join(ROOT, "api", "_copy.mjs")).href);
const ENV_KEYS = ["BOOK_MOCK", "PAYMENTS_ENABLED", "PAY_BLACKOUT_DATES", "STRIPE_SECRET_KEY", "VERCEL_ENV", "GOOGLE_MOCK", "FLIGHT_MOCK", "MAP_MOCK", "DISCOUNT_CODES", "CODES_MOCK", "PRICES_LIVE", "SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY"];
const nyDate = (days) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + days * 864e5));
const DATE = nyDate(4);
const RDATE = nyDate(6);
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const ENGINES = { chromium, webkit };
const RUN = process.env.ENGINE ? [process.env.ENGINE] : ["chromium", "webkit"];
const ME = { name: "Ana Lopez", email: "ana.lopez@example.com", phone: "+1 212 555 0100" };
const MAN = "350 5th Ave, New York, NY 10118";
const FREE = POLICY.cancel.split(". ")[0];
const RGB = { white: "rgb(255, 255, 255)", gold100: "rgb(246, 239, 223)", gold650: "rgb(168, 133, 28)", placeholder: "rgb(174, 174, 174)", ink: "rgb(15, 19, 25)", line: "rgb(230, 223, 210)", gold: "rgb(201, 162, 39)" };
const TRIP = `/book?${new URLSearchParams({ "trip-type": "one", pickup: "John F. Kennedy (JFK)", dropoff: MAN, date: DATE, time: "12:40" })}`;
const BACK = `/book?${new URLSearchParams({ "trip-type": "return", pickup: "John F. Kennedy (JFK)", dropoff: MAN, date: DATE, time: "12:40" })}`;
const HOUR = `/book?${new URLSearchParams({ "trip-type": "hour", pickup: MAN, hours: "3", date: DATE, time: "10:00" })}`;
const NOZIP = `/book?${new URLSearchParams({ "trip-type": "one", pickup: "John F. Kennedy (JFK)", dropoff: "hoboken", date: DATE, time: "12:40" })}`;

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
  const child = spawn(process.execPath, [join(ROOT, "scripts", "serve.mjs"), String(port)], { cwd: ROOT, env: { ...clean, BOOK_MOCK: "true", PAYMENTS_ENABLED: "true", GOOGLE_MOCK: "true", ...env }, stdio: ["ignore", "pipe", "pipe"] });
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

const S = await serve({});
process.on("exit", () => S.child.kill());
const browsers = {};
for (const name of RUN) browsers[name] = await ENGINES[name].launch();

async function open(engine, path, { width = 390, height = width < 1024 ? 844 : 900, touch = false } = {}) {
  const ctx = await browsers[engine].newContext({ viewport: { width, height }, reducedMotion: "reduce", hasTouch: touch });
  await ctx.route((url) => !url.href.startsWith(S.base), (route) => route.fulfill({ status: 204, body: "" }));
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  await page.goto(`${S.base}${path}`, { waitUntil: "load" });
  return page;
}
const close = async (page) => {
  assert.deepEqual(page.errors, []);
  await page.context().close();
};
const step = (page, s) => page.waitForFunction((x) => document.getElementById("book-form").dataset.step === x, s);
const priced = (page) => page.waitForFunction(() => !document.getElementById("price").hidden && /\d/.test((document.getElementById("price-total").firstChild || {}).textContent || "") && !document.getElementById("price-total").getAttribute("aria-busy") && !document.getElementById("bk-wait").textContent.startsWith("Finding"));
const quote = (page, id) => page.waitForFunction((i) => document.getElementById(i).classList.contains("is-on"), id);
const shown = (page, ids) => page.evaluate((l) => l.map((i) => document.getElementById(i).checkVisibility({ checkVisibilityCSS: true })), ids);
const text = (page, id) => page.evaluate((i) => document.getElementById(i).textContent.replace(/\s+/g, " ").trim(), id);
const rects = (page, sels) => page.evaluate((l) => l.map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { top: r.top, bottom: r.bottom, height: r.height, width: r.width }; }), sels);
const css = (page, sel, props, pseudo) => page.evaluate(([s, p, q]) => { const c = getComputedStyle(document.querySelector(s), q); return p.map((k) => c.getPropertyValue(k)); }, [sel, props, pseudo]);
const active = (page) => page.evaluate(() => document.activeElement.id);
const inView = (page, id) => page.evaluate((i) => { const r = document.getElementById(i).getBoundingClientRect(); return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight; }, id);
const calls = (page, fn) => page.route("**/api/book", (r) => fn(r, JSON.parse(r.request().postData() || "{}")));
const why = (page) => page.evaluate(() => { const q = document.getElementById("bk-qline"), s = getComputedStyle(q); const gap = document.getElementById("bk-fix").getBoundingClientRect().top - q.getBoundingClientRect().bottom; return [q.textContent, gap >= 0 && gap <= 24, s.fontWeight, s.color]; });
async function covered(page, engine) {
  const out = [];
  await page.focus("#bk-edit");
  for (let i = 0; i < 45; i++) {
    await page.keyboard.press(engine === "webkit" ? "Alt+Tab" : "Tab");
    await page.waitForTimeout(60);
    const hit = await page.evaluate(() => {
      const e = document.activeElement, bar = document.getElementById("bk-bar");
      if (e === document.body || bar.contains(e) || !bar.offsetHeight || getComputedStyle(bar).visibility === "hidden") return null;
      const r = ((e.matches("input") && e.closest("label")) || e).getBoundingClientRect(), under = r.bottom - Math.max(bar.getBoundingClientRect().top, r.top);
      return under > 1 ? `${e.id || e.textContent.trim().slice(0, 40)} ${Math.round(under)} of ${Math.round(r.height)}` : null;
    });
    if (hit) out.push(hit);
  }
  return out;
}
async function details(page) {
  await page.click("#bk-next");
  await step(page, "details");
  for (const [k, v] of Object.entries(ME)) await page.fill(`#bk-${k}`, v);
}
const lum = (c) => {
  const [r, g, b] = c.match(/[\d.]+/g).slice(0, 3).map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);

for (const engine of RUN) for (const width of [320, 390, 1440]) {
  const phone = width < 1024, fix = phone ? "bk-bar-fix" : "bk-fix", go = phone ? "bk-bar-go" : "bk-next", tag = `${engine} ${width}`;

  await check(`${tag}: an address with no ZIP code shows Edit trip as the gold button on the first screen with Email second, keeps the step count, says why in the status line, and lands in that field with its ZIP hint`, async () => {
    const page = await open(engine, NOZIP, { width, height: width === 320 ? 568 : undefined });
    await page.click("#bk-view");
    await quote(page, "q-unplaced");
    await page.waitForFunction(() => document.getElementById("bk-status").textContent);
    assert.deepEqual([await text(page, "bk-bar-q"), await text(page, "bk-status"), await text(page, fix)], ["Add the ZIP code to see the price", "Add the ZIP code to see the price", "Edit trip"]);
    assert.deepEqual(await css(page, `#${fix}`, ["background-color"]), [RGB.gold]);
    assert.equal(await inView(page, fix), true, "the fix is on the first screen");
    assert.deepEqual(await shown(page, ["bk-fix", "q-mail", "q-wa", "bk-next", "bk-bar-mail", "bk-qline", "q-fix", "q-edit", "q-body", "bk-bar-q"]), [true, true, true, false, phone, true, false, true, false, phone]);
    assert.deepEqual(await why(page), ["Add the ZIP code to see the price", true, "500", RGB.ink], "the reason stands right above the gold button of the card");
    assert.deepEqual(await page.evaluate(() => ["q-mail", "q-wa", "bk-bar-mail"].map((i) => document.getElementById(i).classList.contains("btn--ghost"))), [true, true, true], "one gold button");
    assert.equal(await page.isVisible("#bk-opt-h .bk-stepno"), true);
    if (phone) assert.ok((await rects(page, ["#bk-bar"]))[0].height <= 102, "the bar takes two lines at most");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
    await page.click(`#${fix}`);
    await step(page, "search");
    assert.deepEqual([await active(page), await page.isVisible("#e-to-zip")], ["bk-to", true]);
    await close(page);
  });

  await check(`${tag}: prices that do not load show Try again as the gold button on the first screen with Email second, and it brings the skeletons and Finding prices at once, moves focus to Continue and prices the trip`, async () => {
    const page = await open(engine, TRIP, { width, height: width === 320 ? 568 : undefined });
    let mode = "fail";
    await calls(page, async (r) => {
      if (mode === "fail") return r.abort();
      await new Promise((ok) => setTimeout(ok, 900));
      return r.continue();
    });
    await page.click("#bk-view");
    await quote(page, "q-error");
    assert.deepEqual([await text(page, "bk-bar-q"), await text(page, "bk-status"), await text(page, fix), await inView(page, fix)], ["Prices didn't load", "Prices didn't load. Try again, or send us the trip.", "Try again", true]);
    assert.deepEqual(await shown(page, ["bk-fix", "q-mail", "q-wa", "bk-next", "bk-bar-mail", "q-fix", "q-retry", "bk-bar-q"]), [true, true, true, false, phone, false, true, phone]);
    assert.deepEqual(await why(page), ["Prices didn't load", true, "500", RGB.ink]);
    if (phone) assert.deepEqual(await covered(page, engine), [], "no control the Tab key reaches sits behind the bar");
    mode = "slow";
    await page.click(`#${fix}`);
    assert.deepEqual([await active(page), (await text(page, "bk-status")).startsWith("Finding prices"), await page.evaluate(() => document.querySelectorAll("#price-total .bk-sk,#bk-p-suv .bk-sk").length), await shown(page, ["bk-fix", "bk-bar-fix", "q-error"])], [go, true, 2, [false, false, false]]);
    await priced(page);
    assert.deepEqual([await text(page, "bk-status"), await page.isVisible(`#${go}`)], ["", true]);
    await close(page);
  });

  await check(`${tag}: By the hour the summary card names the start time, the hours, the pickup and the end, with Total, 3 hours, and follows a Sprinter's 4 hours`, async () => {
    const page = await open(engine, HOUR, { width });
    await page.click("#bk-view");
    await priced(page);
    const card = () => page.evaluate(() => { const [li, ...more] = document.querySelectorAll("#bk-route>li"), end = li.querySelector("small").textContent; const t = li.querySelector(".bk-route__t").getBoundingClientRect(); return [more.length, getComputedStyle(li, "::before").backgroundColor, document.documentElement.clientWidth < 480 || Math.round(t.width), li.querySelector(".bk-route__t").textContent, li.querySelector(".bk-route__p").textContent.slice(0, -end.length), end, document.getElementById("price-total").previousElementSibling.textContent, document.getElementById("bk-route-n").hidden, document.getElementById("bk-route").getClientRects().length]; });
    assert.deepEqual(await card(), [0, RGB.ink, phone || 110, "10:00 AM", `3 hours from ${MAN}`, "Until 1:00 PM", "Total, 3 hours", true, 1]);
    await page.click('label[for="bk-c-sprinter-executive"]');
    await page.waitForFunction(() => document.getElementById("bk-hours").value === "4");
    await priced(page);
    assert.deepEqual(await card(), [0, RGB.ink, phone || 110, "10:00 AM", `4 hours from ${MAN}`, "Until 2:00 PM", "Total, 4 hours", true, 1]);
    await page.click("#bk-next");
    await step(page, "details");
    assert.deepEqual(await page.evaluate(() => ["bk-route", "bk-check-route"].filter((i) => document.getElementById(i).getClientRects().length)), [phone ? "bk-check-route" : "bk-route"], "the trip line shows once on the details step");
    await close(page);
  });

  await check(`${tag}: on the details step Review and pay is a heading, drawn on phones, and the terms open under ${FREE}`, async () => {
    const page = await open(engine, TRIP, { width });
    await page.click("#bk-view");
    await priced(page);
    assert.equal(await page.getByRole("heading", { name: "Review and pay" }).count(), 0);
    await page.click("#bk-next");
    await step(page, "details");
    assert.equal(await page.getByRole("heading", { name: "Review and pay", exact: true, level: 3 }).count(), 1);
    const [h, c, card] = await rects(page, ["#bk-rev-h", "#bk-choice", ".bk-pay"]);
    if (phone) assert.ok(h.top >= card.top && h.bottom <= c.top && (await css(page, "#bk-rev-h", ["clip-path"]))[0] === "none");
    else assert.equal((await css(page, "#bk-rev-h", ["clip-path"]))[0], "inset(50%)");
    const terms = page.locator("#bk-terms > summary");
    assert.deepEqual([(await terms.textContent()).trim(), await page.evaluate(() => document.getElementById("bk-terms").open)], [FREE, false]);
    await terms.click();
    assert.ok((await text(page, "bk-terms")).includes(POLICY.cancel));
    assert.deepEqual(await css(page, "#bk-reach-opts>label", ["background-color", "border-top-color"]), [RGB.gold100, RGB.gold650], "the chosen contact chip has the chosen look before any press");
    await close(page);
  });
}

for (const engine of RUN) {
  const street = (page, id) => page.evaluate((i) => { const p = document.getElementById(`e-${i.slice(3)}-zip`), e = document.getElementById(i); return [p.checkVisibility(), p.textContent, e.getAttribute("aria-invalid"), (e.getAttribute("aria-describedby") || "").split(" ").includes(p.id)]; }, id);
  const ASK_STREET = [true, "Add the street address.", "true", true];
  await check(`${engine}: each address reason opens the trip in the field it names with Add the street address under it, the return ends opened when it is one of them, and the next letter typed clears it, and the ZIP hint has its own words back once the field is left`, async () => {
    for (const [reason, id, line] of [["pickup-address", "bk-from", "pickup "], ["street-address", "bk-to", ""], ["return-address", "bk-to", "drop-off "], ["return-pickup", "bk-rfrom", "return pickup "], ["return-dropoff", "bk-rto", "return drop-off "], ["stop-address", "bk-stop1", "stop "]]) {
      const page = await open(engine, TRIP);
      if (/^return/.test(reason)) {
        await page.click('label[for="bk-return"]');
        await page.evaluate(([d, t]) => { const f = document.getElementById("book-form").elements; f.return_date.value = d; f.return_time.value = t; f.return_time.dispatchEvent(new Event("change", { bubbles: true })); }, [RDATE, "15:00"]);
      }
      if (reason === "stop-address") {
        await page.click("#bk-addstop");
        await page.fill("#bk-stop1", "277 Bedford Ave, Brooklyn, NY 11211");
        await page.keyboard.press("Escape");
      }
      await calls(page, async (r) => {
        const j = await (await r.fetch()).json();
        return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...j, kind: "quote", reason, price: null, pay: false, classes: (j.classes || []).map((c) => ({ ...c, total_cents: null, reason })) }) });
      });
      await page.click("#bk-view");
      await quote(page, `q-${reason}`);
      assert.deepEqual([await text(page, "bk-bar-q"), await text(page, "bk-bar-fix"), await shown(page, ["bk-bar-mail", "bk-qline"])], [`Add the ${line}street address to see the price`, "Edit trip", [true, true]], reason);
      assert.equal((await why(page))[0], `Add the ${line}street address to see the price`, reason);
      await page.click("#bk-bar-fix");
      await step(page, "search");
      assert.deepEqual([await active(page), await page.evaluate((i) => document.getElementById(i).checkVisibility(), id)], [id, true], reason);
      assert.deepEqual(await street(page, id), ASK_STREET, reason);
      await page.keyboard.press("End");
      await page.keyboard.type("x");
      assert.deepEqual((await street(page, id)).filter((x, i) => i !== 1), [false, null, false], `${reason}, after a letter`);
      await page.keyboard.press("Escape");
      await page.evaluate(() => document.activeElement.blur());
      await page.waitForFunction((i) => document.getElementById(`e-${i.slice(3)}-zip`).textContent !== "Add the street address.", id);
      await close(page);
    }
  });

  await check(`${engine}: with two stops the gold Edit trip lands in the stop that has no street address, the first one when neither has, and says there to add it`, async () => {
    const [full, part] = ["200 Park Ave, New York, NY 10166", "Queens, NY 11101"];
    for (const [one, two, id] of [[full, part, "bk-stop2"], [part, full, "bk-stop1"], [part, part, "bk-stop1"]]) {
      const page = await open(engine, TRIP);
      for (const [n, value] of [[1, one], [2, two]]) {
        await page.click("#bk-addstop");
        await page.fill(`#bk-stop${n}`, value);
        await page.keyboard.press("Escape");
      }
      await page.click("#bk-view");
      await quote(page, "q-stop-address");
      assert.deepEqual([await text(page, "bk-bar-q"), await text(page, "bk-bar-fix")], ["Add the stop street address to see the price", "Edit trip"]);
      await page.click("#bk-bar-fix");
      await step(page, "search");
      assert.deepEqual([await active(page), await page.evaluate((i) => document.getElementById(i).value, id)], [id, part], `${one} then ${two}`);
      assert.deepEqual(await street(page, id), ASK_STREET, `${one} then ${two}`);
      await close(page);
    }
  });

  await check(`${engine}: on Return the bar and every card say each way while Try again loads the prices, after a change of passengers and of car, as they do once the prices are there`, async () => {
    const page = await open(engine, BACK);
    await page.click("#bk-view");
    await priced(page);
    let mode = "fail";
    await calls(page, async (r) => {
      if (mode === "fail") return r.abort();
      await new Promise((ok) => setTimeout(ok, 900));
      return r.continue();
    });
    const labels = () => page.evaluate(() => [...new Set([...document.querySelectorAll("#bk-cards .bk-card__price>.bk-scope"), document.querySelector("#bk-bar-total>small")].filter(Boolean).map((e) => e.textContent.trim()))].join("|"));
    for (const change of [() => page.evaluate(() => { const p = document.getElementById("book-form").elements.passengers; p.value = "2"; p.dispatchEvent(new Event("change", { bubbles: true })); }), () => page.click('label[for="bk-c-premium"]')]) {
      mode = "fail";
      await change();
      await quote(page, "q-error");
      mode = "slow";
      await page.click("#bk-bar-fix");
      const seen = new Set();
      for (let i = 0; i < 12; i++) {
        seen.add(await labels());
        await page.waitForTimeout(50);
      }
      assert.ok((await text(page, "bk-wait")).startsWith("Finding prices"), "read while the prices load");
      await priced(page);
      seen.add(await labels());
      assert.deepEqual([...seen], ["each way"]);
    }
    await close(page);
  });

  await check(`${engine}: a payment page that does not open puts focus on Try again by the price, and it opens the tip question on the rider's choice`, async () => {
    const page = await open(engine, TRIP);
    await page.click("#bk-view");
    await priced(page);
    await details(page);
    let fail = true;
    await calls(page, (r, b) => (b.action === "pay" && fail ? ((fail = false), r.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ kind: "error", code: "stripe", text: "Online payment isn't available right now." }) })) : r.continue()));
    await page.click("#bk-submit");
    await page.check("#bk-t-15");
    await page.click("#bk-tipd-go");
    await quote(page, "q-error");
    assert.deepEqual([await active(page), await text(page, "bk-fix"), await shown(page, ["bk-fix", "bk-submit", "q-mail", "q-wa"])], ["bk-fix", "Try again", [true, false, true, true]]);
    assert.deepEqual(await why(page), ["Payment didn't open", true, "500", RGB.ink]);
    await page.click("#bk-fix");
    await page.waitForSelector("#bk-tipd[open]");
    assert.deepEqual([await page.isChecked("#bk-t-15"), await shown(page, ["bk-fix"])], [true, [false]]);
    await close(page);
  });

  await check(`${engine}: after a payment page that did not open, Back to vehicles and Try again bring back the price and Continue, with no hidden dialog over the page`, async () => {
    const page = await open(engine, TRIP);
    await page.click("#bk-view");
    await priced(page);
    await details(page);
    await calls(page, (r, b) => (b.action === "pay" ? r.abort() : r.continue()));
    await page.click("#bk-submit");
    await page.check("#bk-t-0");
    await page.click("#bk-tipd-go");
    await quote(page, "q-error");
    await page.click("#bk-back");
    await step(page, "options");
    assert.deepEqual([await text(page, "bk-bar-q"), await text(page, "bk-bar-fix")], ["Payment didn't open", "Try again"]);
    await page.click("#bk-bar-fix");
    assert.deepEqual([await page.evaluate(() => document.getElementById("bk-tipd").open), await active(page), await shown(page, ["bk-bar-go", "price", "q-error"]), await text(page, "bk-bar-total")], [false, "bk-bar-go", [true, true, false], "$185.00 total"]);
    await page.click("#bk-bar-go");
    await step(page, "details");
    assert.equal(await page.inputValue("#bk-name"), ME.name);
    await close(page);
  });

  await check(`${engine}: a changed price names the total the rider saw and the new one`, async () => {
    const page = await open(engine, TRIP);
    await page.click("#bk-view");
    await priced(page);
    await details(page);
    let first = true;
    await calls(page, (r, b) => (b.action === "pay" && first ? ((first = false), r.continue({ postData: JSON.stringify({ ...b, shown_cents: b.shown_cents - 1150 }) })) : r.continue()));
    await page.click("#bk-submit");
    await page.check("#bk-t-0");
    await page.click("#bk-tipd-go");
    await page.waitForFunction(() => !document.getElementById("bk-tipd-g").hidden);
    assert.equal(await text(page, "bk-tipd-g"), "The price changed from $173.50 to $185.00.");
    await close(page);
  });

  await check(`${engine}: at 390 and 320 px Where we meet folds the baggage claim sentence and the curbside line until their row is chosen, Meet and greet and the parking charge stay in view, both rows are at least 48 px, the folded words stay in the radio's name, and from 1024 px all of it shows`, async () => {
    const state = (page) => page.evaluate(() => ["bk-meet", "bk-meet-no"].map((i) => { const l = document.querySelector(`label[for=${i}]`), m = l.querySelector(".bk-mrow__m"), c = getComputedStyle(l); return [getComputedStyle(m).position === "absolute", c.backgroundColor, l.offsetHeight >= 48]; }));
    for (const width of [390, 320]) {
      const page = await open(engine, TRIP, { width });
      await page.click("#bk-view");
      await priced(page);
      assert.deepEqual(await state(page), [[true, RGB.white, true], [false, RGB.gold100, true]], `Curbside at ${width}`);
      assert.equal(await page.getByRole("radio", { name: /^Inside pickup.*Meet and greet\. Your driver waits inside .*Airport parking is charged after the ride\.$/ }).count(), 1);
      const [a] = await rects(page, ["#bk-meet-f"]);
      assert.ok(a.height <= 241, `${a.height} px`);
      assert.equal(await page.evaluate(() => [...document.getElementById("bk-meet-h").childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join("")), "Meet and greet. Airport parking is charged after the ride.");
      await page.click('label[for="bk-meet"]');
      await priced(page);
      assert.deepEqual(await state(page), [[false, RGB.gold100, true], [true, RGB.white, true]], `Inside at ${width}`);
      await close(page);
    }
    const page = await open(engine, TRIP, { width: 1440 });
    await page.click("#bk-view");
    await priced(page);
    assert.deepEqual((await state(page)).map((x) => x[0]), [false, false]);
    await close(page);
  });

  await check(`${engine}: on phones the car and the total in the bar open the summary card as a sheet with the Google Maps credit, one Continue, focus inside and back, Escape, the close button and a tap above it, and Continue, Add the return trip and a wide window put the card back`, async () => {
    const home = () => page.evaluate(() => { const c = document.querySelector(".bk-pay"); return [document.getElementById("bk-sd").open, c.parentNode.id, c.previousElementSibling.id]; });
    const up = async () => {
      await page.click("#bk-bar-sum");
      await page.waitForFunction(() => document.getElementById("bk-sd").open);
    };
    const page = await open(engine, TRIP);
    await Promise.all([page.waitForResponse((r) => r.url().endsWith("/api/flight")), page.focus("#bk-from")]);
    await page.keyboard.press("Escape");
    await page.click("#bk-view");
    await priced(page);
    await page.waitForFunction(() => /^About /.test((document.querySelector("#bk-route .bk-route__z") || {}).textContent || ""));
    const tall = await page.evaluate(() => document.documentElement.scrollHeight);
    assert.ok((await rects(page, ["#bk-bar-sum"]))[0].height >= 44);
    assert.equal(await page.getByRole("button", { name: /^Business SUV \$185\.00 total$/ }).count(), 1);
    assert.equal(await page.evaluate(() => document.getElementById("bk-bar-sum").getAttribute("aria-describedby").split(" ").map((i) => (i === "price-total" ? document.getElementById(i).firstChild : document.getElementById(i)).textContent).join(" ")), "Your price $185.00");
    await up();
    assert.equal(await page.getByRole("dialog", { name: "Your booking" }).count(), 1);
    assert.deepEqual(await page.evaluate(() => [document.activeElement.id, document.documentElement.scrollHeight, getComputedStyle(document.querySelector("#bk-route-n .bk-attr")).visibility, document.querySelectorAll("#price-notes>li").length > 1 && [...document.querySelectorAll("#price-notes>li")].filter((l) => l.getClientRects().length).length]), ["bk-sd", tall, "visible", 1]);
    await page.waitForFunction(() => document.getElementById("bk-bar").classList.contains("is-off"));
    assert.equal(await inView(page, "bk-next"), true);
    await page.keyboard.press("Escape");
    assert.deepEqual([await home(), await active(page)], [[false, "bk-side", "bk-map"], "bk-bar-sum"]);
    await up();
    await page.click(".bk-sd__x");
    assert.deepEqual([await home(), await active(page)], [[false, "bk-side", "bk-map"], "bk-bar-sum"]);
    await up();
    await page.mouse.click(195, 20);
    assert.deepEqual(await home(), [false, "bk-side", "bk-map"]);
    await up();
    await page.setViewportSize({ width: 1200, height: 800 });
    await page.waitForFunction(() => !document.getElementById("bk-sd").open);
    assert.deepEqual(await home(), [false, "bk-side", "bk-map"]);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForFunction(() => !document.getElementById("bk-bar").classList.contains("is-off"));
    await up();
    await page.click("#bk-next");
    await step(page, "details");
    assert.deepEqual([await home(), await active(page)], [[false, "bk-side", "bk-map"], "bk-det-h"]);
    await page.click("#bk-back");
    await step(page, "options");
    await priced(page);
    await up();
    await page.click("#bk-ar");
    await step(page, "search");
    assert.deepEqual([(await home())[0], await page.isChecked("#bk-return")], [false, true]);
    await close(page);
  });

  await check(`${engine}: in a short phone window the sheet scrolls to its Continue and the price bar never stands on it, before and after the price lines open, and the bar comes back when the sheet closes`, async () => {
    const page = await open(engine, BACK, { height: 420 });
    await page.click("#bk-view");
    await priced(page);
    const up = () => page.evaluate(() => { const b = document.getElementById("bk-bar"), d = document.getElementById("bk-sd"), at = document.elementFromPoint(195, innerHeight - 30); return [b.checkVisibility({ checkVisibilityCSS: true }), !!at.closest("#bk-bar"), d.open && d.scrollHeight > d.clientHeight, d.contains(at)]; });
    await page.waitForFunction(() => !document.getElementById("bk-bar").classList.contains("is-off"));
    assert.deepEqual(await up(), [true, true, false, false]);
    await page.click("#bk-bar-sum");
    await page.waitForFunction(() => document.getElementById("bk-sd").open);
    await page.waitForTimeout(200);
    assert.deepEqual(await up(), [false, false, true, true]);
    await page.click("#price-more");
    await page.waitForTimeout(200);
    assert.deepEqual(await up(), [false, false, true, true]);
    await page.locator("#bk-next").scrollIntoViewIfNeeded();
    await page.waitForTimeout(200);
    assert.deepEqual([(await up()).slice(0, 2), await inView(page, "bk-next")], [[false, false], true]);
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.getElementById("bk-bar").classList.contains("is-off"));
    assert.deepEqual([await up(), await active(page)], [[true, true, false, false], "bk-bar-sum"]);
    await close(page);
  });

  await check(`${engine}: with the sheet open the status line speaks from inside it: Continue with a return before the first ride arrives says so there and stays, a second Continue goes on, and the sheet opens again with an empty line`, async () => {
    const page = await open(engine, TRIP);
    await page.click('label[for="bk-return"]');
    await page.evaluate(([d, t]) => { const f = document.getElementById("book-form").elements; f.return_date.value = d; f.return_time.value = t; f.return_time.dispatchEvent(new Event("change", { bubbles: true })); }, [DATE, "12:50"]);
    await page.click("#bk-view");
    await priced(page);
    await page.waitForFunction(() => document.getElementById("bk-qline").classList.contains("is-w"));
    const said = () => page.evaluate(() => [document.querySelector("#bk-sd [role=status]#bk-sd-s").textContent, document.getElementById("bk-status").textContent, document.getElementById("bk-sd").open]);
    await page.click("#bk-bar-sum");
    assert.deepEqual(await said(), ["", "", true]);
    assert.equal(await page.getByRole("dialog", { name: "Your booking" }).getByRole("status").count(), 2, "its own line and the price line that moves in with the card");
    await page.click("#bk-next");
    assert.deepEqual(await said(), ["Your return pickup is before your first ride arrives. Press Continue again to keep it.", "", true]);
    await page.keyboard.press("Escape");
    await page.click("#bk-bar-sum");
    assert.deepEqual(await said(), ["", "", true]);
    await page.click("#bk-next");
    await step(page, "details");
    await close(page);
  });

  await check(`${engine}: Add the return trip and the Return chip bring Return date into the top third of a phone window before its calendar opens under it, with a mouse and by touch`, async () => {
    for (const touch of [false, true]) {
      const page = await open(engine, TRIP, { touch });
      await page.click("#bk-view");
      await priced(page);
      await page.evaluate(() => document.getElementById("bk-ar").scrollIntoView({ block: "center", behavior: "instant" }));
      await page.click("#bk-ar");
      await page.waitForFunction(() => !document.getElementById("bk-cal").hidden);
      await page.waitForTimeout(300);
      const [f, k, h, t] = await rects(page, ["#bk-rdate-f", "#bk-cal", ".site-header", "#bk-ret-h"]);
      if (!touch) assert.ok(t.top >= h.bottom, `the Return ride heading is whole, ${t.top} under ${h.bottom}`);
      assert.ok(f.top >= h.bottom && f.top < 844 / 3 && k.top >= f.bottom && k.bottom <= 844, JSON.stringify([touch, f, k]));
      await close(page);
    }
  });

  await check(`${engine}: Continue pressed while the prices load is busy and the status line says Finding prices, and it is empty on the details step`, async () => {
    const page = await open(engine, TRIP);
    await calls(page, async (r) => {
      await new Promise((ok) => setTimeout(ok, 1200));
      return r.continue();
    });
    await page.click("#bk-view");
    await step(page, "options");
    await page.click("#bk-bar-go");
    assert.deepEqual([await page.getAttribute("#bk-bar-go", "aria-busy"), (await text(page, "bk-status")).startsWith("Finding prices")], ["true", true]);
    await step(page, "details");
    assert.equal(await text(page, "bk-status"), "");
    await close(page);
  });

  await check(`${engine}: suggestion and time lists are plain white on the light card with no blur, and keep the dark glass on the home card, whose placeholders are dimmer than its values and read at 4.5 to 1`, async () => {
    const page = await open(engine, "/book");
    await page.click("#bk-from");
    await page.waitForFunction(() => !document.getElementById("bk-from-pop").hidden);
    assert.deepEqual(await css(page, "#bk-from-pop", ["background-color", "backdrop-filter"]), [RGB.white, "none"]);
    await page.keyboard.press("Escape");
    await page.click("#bk-time-btn");
    await page.waitForFunction(() => !document.getElementById("bk-tm").hidden);
    assert.deepEqual(await css(page, "#bk-tm", ["background-color", "backdrop-filter"]), [RGB.white, "none"]);
    await close(page);
    const dark = await open(engine, "/");
    const [hint] = await css(dark, "#bk-from", ["color"], "::placeholder"), [value] = await css(dark, "#bk-date-btn", ["color"]);
    assert.deepEqual([hint, value], [RGB.placeholder, RGB.white]);
    assert.ok(ratio(hint, RGB.ink) >= 4.5);
    await dark.click("#bk-from");
    await dark.waitForFunction(() => !document.getElementById("bk-from-pop").hidden);
    assert.deepEqual(await css(dark, "#bk-from-pop", ["background-color"]), [RGB.ink]);
    await close(dark);
  });

  await check(`${engine}: ${FREE} shows once under the booking card on /book, on the home page at both widths and on the banner pages from 1024 px, in two columns with their icons in line on the wide cards, and in one row on the 1440 px /book card, which ends where the header and step 1 end`, async () => {
    for (const [path, width, count] of [["/book", 390, 1], ["/book", 1440, 1], ["/", 390, 1], ["/", 1440, 1], ["/locations/jfk-airport", 1440, 1], ["/locations/manhattan", 1440, 1]]) {
      const page = await open(engine, path, { width });
      const seen = await page.evaluate((t) => [...document.querySelectorAll(".assure-row>li")].filter((l) => l.textContent.trim() === t && l.getClientRects().length).length, FREE);
      assert.equal(seen, count, `${path} at ${width}`);
      if (width === 1440 && path !== "/") {
        const at = await page.evaluate(() => [...document.querySelectorAll("#bk-assure>li")].map((l) => { const r = l.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top)]; }));
        assert.equal(at.length, 4, path);
        if (path === "/book") {
          assert.equal(new Set(at.map(([, y]) => y)).size, 1, `${path}: one row`);
          assert.deepEqual(await page.evaluate(() => ["#book-form", ".trust", ".site-header>.frame>:last-child"].map((s) => Math.round(document.querySelector(s).getBoundingClientRect().right))), [1392, 1392, 1392], "one right edge");
        } else assert.deepEqual([at[0][0] === at[2][0], at[1][0] === at[3][0], at[0][1] === at[1][1], at[2][1] === at[3][1], at[2][1] > at[0][1]], [true, true, true, true, true], `${path}: ${JSON.stringify(at)}`);
      }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, path);
      await close(page);
    }
  });
}

for (const b of Object.values(browsers)) await b.close();
if (failures) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log("\nAll booking state checks passed");
process.exit(0);
