import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const { ERRORS, LABELS, REASONS } = await import(pathToFileURL(join(ROOT, "api", "_copy.mjs")).href);
const ENV_KEYS = ["BOOK_MOCK", "PAYMENTS_ENABLED", "PAY_BLACKOUT_DATES", "STRIPE_SECRET_KEY", "VERCEL_ENV", "GOOGLE_MOCK", "FLIGHT_MOCK", "MAP_MOCK", "DISCOUNT_CODES", "CODES_MOCK", "PRICES_LIVE", "SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY"];
const nyDate = (days) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + days * 864e5));
const DATE = nyDate(4);
const RDATE = nyDate(6);
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const ENGINES = { chromium, webkit };
const RUN = process.env.ENGINE ? [process.env.ENGINE] : ["chromium", "webkit"];
const ME = { name: "Ana Lopez", email: "ana.lopez@example.com", phone: "+1 212 555 0100" };
const MAN = "350 5th Ave, New York, NY 10118";
const SEC = "Secaucus, NJ 07094";
const HOURLY = ["/chauffeur-service-nyc", "/limousine-service-nyc", "/roadshow-transportation-nyc", "/wedding-car-service-nyc", "/holiday-car-service-nyc"];
const REMOVED = ["bk-addret", "bk-sret", "bk-rmret", "bk-ret", "bk-ret-c"];
const RGB = { gold100: "rgb(246, 239, 223)", gold300: "rgb(235, 201, 106)", gold650: "rgb(168, 133, 28)", gold700: "rgb(133, 104, 35)", line: "rgb(230, 223, 210)" };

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

async function open(engine, path, { width = 390, height = width < 1024 ? 844 : 900, fonts = true } = {}) {
  const ctx = await browsers[engine].newContext({ viewport: { width, height }, reducedMotion: "reduce" });
  await ctx.route((url) => !url.href.startsWith(S.base), (route) => route.fulfill({ status: 204, body: "" }));
  if (!fonts) await ctx.route(/\.woff2(\?|$)/, (route) => route.abort());
  await ctx.addInitScript(() => {
    window.__cls = 0;
    try {
      new PerformanceObserver((list) => list.getEntries().forEach((e) => e.hadRecentInput || (window.__cls += e.value))).observe({ type: "layout-shift", buffered: true });
    } catch {}
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  page.errors = [];
  page.asks = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("request", (r) => {
    if (r.method() !== "POST" || !r.url().endsWith("/api/book")) return;
    try {
      page.asks.push(JSON.parse(r.postData() || "{}"));
    } catch {
      page.asks.push(Object.fromEntries(new URLSearchParams(r.postData() || "")));
    }
  });
  await page.goto(`${S.base}${path}`, { waitUntil: "load" });
  return page;
}
const close = (page) => page.context().close();
async function place(page, end, text, label) {
  await page.fill(`#bk-${end}`, "");
  await page.click(`#bk-${end}`);
  await page.keyboard.type(text);
  if (label) await page.locator(`#bk-${end}-list [role=option][aria-label="${label}"], #bk-${end}-list [role=option][aria-label="${label.replace(/^(.*? \(\w+\)), (.+)$/, "$2, $1")}"], #bk-${end}-list [role=option]:has-text("${label}")`).first().click();
  else await page.keyboard.press("Escape");
}
async function when(page, date, time, dateSel = "#bk-date", timeSel = "#bk-time") {
  await page.evaluate(([d, t, ds, ts]) => {
    const a = document.querySelector(ds), b = document.querySelector(ts);
    a.value = d;
    a.dispatchEvent(new Event("change", { bubbles: true }));
    b.value = t;
    b.dispatchEvent(new Event("change", { bubbles: true }));
  }, [date, time, dateSel, timeSel]);
}
const shown = (page, id) => page.evaluate((i) => {
  const e = document.getElementById(i);
  return Boolean(e) && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden";
}, id);
const tab = (page) => page.evaluate(() => [...document.querySelectorAll("#bk-mode input")].filter((i) => i.checked).map((i) => i.id));
const priced = (page) => page.waitForFunction(() => !document.getElementById("price").hidden && /\d/.test((document.getElementById("price-total").firstChild || {}).textContent || "") && !document.getElementById("price-total").getAttribute("aria-busy") && !document.getElementById("bk-wait").textContent.startsWith("Finding"));
const box = (page) => page.evaluate(() => {
  const p = document.getElementById("price-rides");
  return { rides: p.hidden ? "" : p.textContent, label: document.getElementById("price-total").previousElementSibling.textContent, total: (document.getElementById("price-total").firstChild || {}).textContent };
});
const money = (c) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;
const rides = (a, b) => LABELS.rides.replace("{out}", money(a)).replace("{back}", money(b));
const ends = (o) => Object.keys(o).filter((k) => /^return_(from|to)_/.test(k));
const lastAsk = (page) => [...page.asks].reverse().find((a) => a.action === "options");
const value = (page, id) => page.inputValue(`#${id}`);
async function edit(page) {
  await page.click("#bk-edit");
  await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "search");
}
async function view(page) {
  page.asks.length = 0;
  await page.click("#bk-view");
  await priced(page);
}
async function alone(page, ask) {
  const body = { action: "options", trip_type: "one", from_text: ask.return_from_text, from_id: ask.return_from_id || "", from_ticket: ask.return_from_ticket || "", to_text: ask.return_to_text, to_id: ask.return_to_id || "", to_ticket: ask.return_to_ticket || "", date: ask.return_date, time: ask.return_time, passengers: ask.passengers, class: ask.class, vehicle: ask.vehicle || "" };
  const res = await page.request.post(`${S.base}/api/book`, { data: body, headers: { origin: S.base, accept: "application/json" } });
  const answer = await res.json();
  assert.ok(answer.price && Number.isInteger(answer.price.total_cents), JSON.stringify(answer).slice(0, 300));
  return answer.price.total_cents;
}
const height = (page) => page.evaluate(() => Math.round(document.getElementById("book-form").getBoundingClientRect().height * 10) / 10);
const settle = (page) => page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
const TAB = (engine) => (engine === "webkit" ? "Alt+Tab" : "Tab");
const lum = (c) => {
  const [r, g, b] = c.match(/[\d.]+/g).slice(0, 3).map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);

for (const engine of RUN) for (const width of [390, 1440]) {
  const tag = `${engine} ${width}`;

  await check(`${tag}: Return is chosen at load on /book, the home page and the widget pages and By the hour on the five hourly pages, the return block is closed at load on both tabs, the removed controls are gone, the One way card is as tall as the Return card, and the page loads with no layout shift`, async () => {
    for (const path of ["/book", "/", "/locations/jfk-airport", "/locations/hoboken", ...HOURLY]) {
      const page = await open(engine, path, { width });
      const hourly = HOURLY.includes(path);
      assert.deepEqual(await tab(page), [hourly ? "bk-hour" : "bk-return"], path);
      assert.equal(await shown(page, "bk-ret-f"), false, `${path}: the return block is closed at load`);
      assert.deepEqual(await page.evaluate((ids) => ids.filter((i) => document.getElementById(i)), REMOVED), [], path);
      await page.waitForTimeout(300);
      assert.equal(await page.evaluate(() => window.__cls), 0, `${path} CLS at load`);
      if (!hourly) {
        const before = await height(page);
        await page.click('label[for="bk-one"]');
        await settle(page);
        assert.deepEqual([await tab(page), await shown(page, "bk-ret-f"), await height(page)], [["bk-one"], false, before], `${path}: One way`);
      }
      assert.deepEqual(page.errors, [], path);
      await close(page);
    }
  });

  await check(`${tag}: Add stop is gold with its ring on every card, gold-700 text and a gold-650 ring with 4.5 and 3 to 1 on the light card, gold-300 on the dark home and banner cards, Change and Same route back in the same gold with 4.5 to 1, a visible focus ring, and the light card's chosen tab is gold-100 with a 2 px gold-650 edge and the other tabs a 1 px line edge`, async () => {
    for (const path of ["/book", "/", "/locations/manhattan"]) {
      const page = await open(engine, path, { width });
      const look = await page.evaluate(() => {
        const a = document.getElementById("bk-addstop"), s = getComputedStyle(a), b = getComputedStyle(a, "::before");
        let bg = "", e = a.parentElement;
        while (e && (!bg || /^rgba\(.*, 0\)$|transparent/.test(bg))) {
          bg = getComputedStyle(e).backgroundColor;
          e = e.parentElement;
        }
        return { text: s.color, ring: b.borderTopColor, ringWidth: b.borderTopWidth, shown: a.getClientRects().length > 0, dark: Boolean(document.getElementById("book-form").closest("[class*=__book]")), bg };
      });
      assert.equal(look.shown, true, path);
      assert.ok(parseFloat(look.ringWidth) >= 1, `${path}: ring ${look.ringWidth}`);
      if (look.dark) assert.deepEqual([look.text, look.ring], [RGB.gold300, RGB.gold300], path);
      else {
        assert.deepEqual([look.text, look.ring], [RGB.gold700, RGB.gold650], path);
        assert.ok(ratio(look.text, look.bg) >= 4.5 && ratio(look.ring, look.bg) >= 3, `${path}: ${look.text} and ${look.ring} on ${look.bg}`);
      }
      const links = await page.evaluate(() => ["bk-ret-edit", "bk-ret-rev"].map((i) => getComputedStyle(document.getElementById(i)).color));
      assert.deepEqual(links, look.dark ? [RGB.gold300, RGB.gold300] : [RGB.gold700, RGB.gold700], `${path}: Change and Same route back`);
      if (!look.dark) assert.ok(links.every((c) => ratio(c, look.bg) >= 4.5), `${path}: ${links} on ${look.bg}`);
      else assert.ok(links.every((c) => ratio(c, "rgb(15, 19, 25)") >= 4.5), `${path}: ${links} on the dark card`);
      await page.focus("#bk-to");
      for (let i = 0; i < 6 && (await page.evaluate(() => document.activeElement.id)) !== "bk-addstop"; i++) await page.keyboard.press(TAB(engine));
      assert.deepEqual(await page.evaluate(() => { const a = document.activeElement, s = getComputedStyle(a); return [a.id, a.matches(":focus-visible"), s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 2 || s.boxShadow !== "none"]; }), ["bk-addstop", true, true], `${path}: the focus ring`);
      if (path === "/book") {
        const chip = () => page.evaluate(() => {
          const ix = document.getElementById("bk-mode").classList.contains("bk-ix"), on = document.querySelector("#bk-mode>label:has(:checked)"), m = getComputedStyle(ix ? document.querySelector("#bk-mode>label:first-of-type") : on, ix ? "::before" : null);
          return { ix, fill: m.backgroundColor, edge: `${ix ? "" : getComputedStyle(on).borderTopColor} ${m.boxShadow}`, rest: [...document.querySelectorAll("#bk-mode>label:not(:has(:checked))")].map((l) => [getComputedStyle(l).borderTopColor, getComputedStyle(l).borderTopWidth]) };
        });
        for (const pick of [null, "bk-one"]) {
          if (pick) {
            await page.click(`label[for="${pick}"]`);
            await page.mouse.move(0, 0);
            await page.waitForTimeout(400);
          }
          const c = await chip();
          assert.equal(c.fill, RGB.gold100, `${pick || "load"}: ${JSON.stringify(c)}`);
          assert.ok(c.ix ? new RegExp(`${RGB.gold650.replace(/[()]/g, "\\$&")} 0px 0px 0px 2px inset`).test(c.edge) : c.edge.startsWith(RGB.gold650) && c.edge.includes(`${RGB.gold650} 0px 0px 0px 1px inset`), `${pick || "load"}: the 2 px gold-650 edge ${c.edge}`);
          assert.deepEqual(c.rest, [[RGB.line, "1px"], [RGB.line, "1px"]], pick || "load");
        }
      }
      assert.deepEqual(page.errors, [], path);
      await close(page);
    }
  });

  await check(`${tag}: on Return the block opens when the rider picks the Return tab after load or changes the pickup date or time, focus stays where it was, and One way and By the hour close it`, async () => {
    const page = await open(engine, "/book", { width });
    await page.focus("#bk-one");
    await page.keyboard.press("Space");
    assert.deepEqual(await tab(page), ["bk-one"]);
    await page.keyboard.press("ArrowLeft");
    assert.deepEqual([await tab(page), await page.evaluate(() => document.activeElement.id), await shown(page, "bk-ret-f")], [["bk-return"], "bk-return", true], "the Return tab chosen after load opens it and keeps focus");
    assert.equal(await page.evaluate(() => document.getElementById("bk-ret-h").textContent), "Return ride");
    await page.keyboard.press("ArrowRight");
    assert.deepEqual([await tab(page), await shown(page, "bk-ret-f")], [["bk-one"], false]);
    await page.keyboard.press("ArrowRight");
    assert.deepEqual([await tab(page), await shown(page, "bk-ret-f")], [["bk-hour"], false]);
    await close(page);
    for (const field of ["date", "time"]) {
      const host = await open(engine, "/book", { width });
      assert.equal(await shown(host, "bk-ret-f"), false);
      await host.focus("#bk-from");
      await host.evaluate(([f, d]) => { const e = document.getElementById(`bk-${f}`); e.value = f === "date" ? d : "12:40"; e.dispatchEvent(new Event("change", { bubbles: true })); }, [field, DATE]);
      await settle(host);
      assert.deepEqual([await shown(host, "bk-ret-f"), await host.evaluate(() => document.activeElement.id)], [true, "bk-from"], `a ${field} change`);
      assert.deepEqual(host.errors, []);
      await close(host);
    }
  });

  await check(`${tag}: View prices on the Return tab with no return date opens the closed block, marks Return date with the return date message, says 1 thing to fix, moves focus to Return date and sends nothing`, async () => {
    const page = await open(engine, `/book?pickup=${encodeURIComponent("John F. Kennedy (JFK), Terminal 4")}&dropoff=${encodeURIComponent(MAN)}&date=${DATE}&time=12:40`, { width });
    assert.deepEqual([await tab(page), await shown(page, "bk-ret-f")], [["bk-return"], false]);
    await page.click("#bk-view");
    await page.waitForFunction(() => document.getElementById("e-return-date").classList.contains("is-on"));
    assert.equal(await shown(page, "bk-ret-f"), true);
    assert.equal(await page.evaluate(() => document.getElementById("e-return-date").textContent), ERRORS["return-date"].text);
    assert.equal(await page.evaluate(() => document.getElementById("bk-status").textContent), "1 thing to fix: return date.");
    assert.ok(await page.evaluate(() => document.getElementById("bk-rdate-f").contains(document.activeElement)), "focus on Return date");
    await page.waitForTimeout(300);
    assert.deepEqual(page.asks.filter((a) => a.action === "options"), []);
    assert.deepEqual(page.errors, []);
    await close(page);
  });

  await check(`${tag}: the return ends start linked and are not sent, the price box shows each ride and Total, both rides, Change opens them with focus on Return pickup, a typed return pickup is sent and priced as the one way ride of its own route with Your trip naming it, and Same route back links them again with focus on Change`, async () => {
    const page = await open(engine, "/book", { width });
    await place(page, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await place(page, "to", MAN);
    await when(page, DATE, "12:40");
    await when(page, RDATE, "18:00", "#bk-rdate", "#bk-rtime");
    const [from, to] = [await value(page, "bk-from"), await value(page, "bk-to")];
    assert.equal(await page.evaluate(() => document.getElementById("bk-ret-line").textContent), `Return ride: ${to} to ${from}`);
    assert.equal(await shown(page, "bk-ret-ends"), false);
    await view(page);
    const linked = lastAsk(page);
    assert.deepEqual([linked.trip_type, linked.return_date, linked.return_time, ends(linked)], ["return", RDATE, "18:00", []]);
    assert.deepEqual(await box(page), { rides: rides(18500, 18500), label: "Total, both rides", total: money(37000) });
    await edit(page);
    await page.click("#bk-ret-edit");
    assert.deepEqual([await page.getAttribute("#bk-ret-edit", "aria-expanded"), await page.evaluate(() => document.activeElement.id), await shown(page, "bk-ret-ends"), await value(page, "bk-rfrom"), await value(page, "bk-rto")], ["true", "bk-rfrom", true, to, from]);
    await place(page, "rfrom", SEC);
    await view(page);
    const own = lastAsk(page);
    assert.deepEqual([own.trip_type, own.return_from_text, own.return_to_text, own.return_to_id], ["return", SEC, from, linked.from_id]);
    const back = await alone(page, own);
    assert.ok(back !== 18500, `the own route is priced on its own route, ${back}`);
    assert.deepEqual(await box(page), { rides: rides(18500, back), label: "Total, both rides", total: money(18500 + back) });
    await page.click("#bk-next");
    await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
    assert.ok((await page.evaluate(() => document.getElementById("bk-check-rows").textContent)).includes(`${SEC} to ${from}`), "Your trip names the return route");
    await page.click("#bk-back");
    await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
    await edit(page);
    await page.click("#bk-ret-rev");
    assert.deepEqual([await page.evaluate(() => document.activeElement.id), await page.getAttribute("#bk-ret-edit", "aria-expanded"), await shown(page, "bk-ret-ends"), await value(page, "bk-rfrom")], ["bk-ret-edit", "false", false, to]);
    await view(page);
    assert.deepEqual(ends(lastAsk(page)), []);
    assert.deepEqual(await box(page), { rides: rides(18500, 18500), label: "Total, both rides", total: money(37000) });
    await page.click("#bk-next");
    await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
    assert.ok(!(await page.evaluate(() => document.getElementById("bk-check-rows").textContent)).includes(SEC));
    assert.deepEqual(page.errors, []);
    await close(page);
  });

  await check(`${tag}: the confirmation of a paid return with its own pickup names that pickup and its drop-off in the Return row and the calendar file, in the paying tab and in a new tab`, async () => {
    const page = await open(engine, "/book", { width });
    await place(page, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await place(page, "to", MAN);
    await when(page, DATE, "12:40");
    await when(page, RDATE, "18:00", "#bk-rdate", "#bk-rtime");
    const from = await value(page, "bk-from");
    await page.click("#bk-ret-edit");
    await place(page, "rfrom", SEC);
    await view(page);
    await page.click("#bk-next");
    await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
    for (const [k, v] of Object.entries(ME)) await page.fill(`#bk-${k}`, v);
    const read = page.waitForRequest((r) => /\/api\/book\?session_id=cs_mock_/.test(r.url()), { timeout: 20000 });
    await page.click("#bk-submit");
    await page.waitForSelector("#bk-tipd[open]");
    await page.check("#bk-t-0");
    await page.click("#bk-tipd-go");
    const sid = new URL((await read).url()).searchParams.get("session_id");
    const confirmed = async (p) => {
      await p.waitForURL(/\/booking-confirmed/);
      await p.waitForFunction(() => { const cf = document.getElementById("cf"), ref = document.getElementById("cf-ref"); return Boolean(cf && ref) && cf.classList.contains("is-paid") && /^[1-9]\d{7}$/.test(ref.textContent); });
      return p.evaluate(() => [...document.querySelectorAll("#cf-rows dt")].filter((d) => d.textContent === "Return").map((d) => d.nextElementSibling.querySelector("small").textContent));
    };
    assert.deepEqual(await confirmed(page), [`From ${SEC} to ${from}`], "the paying tab");
    const [file] = await Promise.all([page.waitForEvent("download"), page.click("#cf-ics")]);
    const ics = readFileSync(await file.path(), "utf8").replace(/\r\n /g, "");
    const events = ics.split("BEGIN:VEVENT").slice(1);
    assert.equal(events.length, 2);
    assert.ok(events[1].includes(`LOCATION:${SEC.replace(/,/g, "\\,")}\r\n`), events[1]);
    assert.ok(!events[1].includes(MAN.split(",")[0]), "the return event never names the ride out's drop-off");
    const other = await page.context().newPage();
    await other.goto(`${S.base}/booking-confirmed?session_id=${sid}`, { waitUntil: "load" });
    assert.deepEqual(await confirmed(other), [`From ${SEC} to ${from}`], "a new tab, from the session answer");
    assert.deepEqual(page.errors, []);
    await close(page);
  });

  await check(`${tag}: One way keeps one ride with no ride line, and links open /book on the right tab: trip-type=hour on By the hour, the ride back link on One way in its new and old shapes, a pickup alone on Return, and the JFK page's price rows on Return`, async () => {
    const page = await open(engine, "/book", { width });
    await page.click('label[for="bk-one"]');
    await place(page, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await place(page, "to", MAN);
    await when(page, DATE, "12:40");
    await view(page);
    assert.deepEqual([lastAsk(page).trip_type, ends(lastAsk(page)), await box(page)], ["one", [], { rides: "", label: "Total", total: money(18500) }]);
    await close(page);
    const back = `pickup=${encodeURIComponent(MAN)}&dropoff=${encodeURIComponent("John F. Kennedy (JFK)")}&passengers=2&class=suv`;
    for (const [query, want] of [[`trip-type=hour&pickup=${encodeURIComponent(MAN)}`, "bk-hour"], [back, "bk-one"], [`${back}&trip-type=one`, "bk-one"], [`pickup=${encodeURIComponent("John F. Kennedy (JFK)")}`, "bk-return"]]) {
      const linked = await open(engine, `/book?${query}`, { width });
      assert.deepEqual([await tab(linked), await shown(linked, "bk-ret-f")], [[want], false], query);
      assert.deepEqual(linked.errors, [], query);
      await close(linked);
    }
    const jfk = await open(engine, "/locations/jfk-airport", { width });
    const row = jfk.locator('a[href^="/book?pickup=John%20F.%20Kennedy%20(JFK)"]').first();
    await row.scrollIntoViewIfNeeded();
    await Promise.all([jfk.waitForURL(/\/book\?pickup=/), row.click()]);
    await jfk.waitForFunction(() => document.getElementById("book-form").classList.contains("is-js"));
    assert.deepEqual([await tab(jfk), await value(jfk, "bk-from")], [["bk-return"], "John F. Kennedy (JFK)"]);
    await close(jfk);
  });

  await check(`${tag}: a widget page hands a Return trip with its own return pickup to /book, which opens on Return with the block and the return ends open, the return pickup kept and the return priced as the one way ride of its own route`, async () => {
    const page = await open(engine, "/locations/hoboken", { width });
    await place(page, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await place(page, "to", MAN);
    await when(page, DATE, "12:40");
    await when(page, RDATE, "18:00", "#bk-rdate", "#bk-rtime");
    assert.equal(await shown(page, "bk-ret-f"), true);
    await page.click("#bk-ret-edit");
    await place(page, "rfrom", SEC);
    await Promise.all([page.waitForURL(/\/book/), page.click("#bk-view")]);
    await priced(page);
    await page.waitForFunction(() => /\d/.test(document.getElementById("price-rides").textContent));
    const ask = lastAsk(page);
    assert.deepEqual([ask.trip_type, ask.return_from_text], ["return", SEC]);
    const back = await alone(page, ask);
    assert.deepEqual(await box(page), { rides: rides(18500, back), label: "Total, both rides", total: money(18500 + back) });
    await edit(page);
    assert.deepEqual([await tab(page), await shown(page, "bk-ret-f"), await shown(page, "bk-ret-ends"), await value(page, "bk-rfrom"), await page.getAttribute("#bk-ret-edit", "aria-expanded")], [["bk-return"], true, true, SEC, "true"]);
    assert.deepEqual(page.errors, []);
    await close(page);
  });

  await check(`${tag}: Edit trip after an unplaced return pickup or return drop-off opens the return ends with Change expanded, puts focus on that field with its ZIP code hint shown and marked invalid, and leaves the pickup alone`, async () => {
    for (const end of ["rfrom", "rto"]) {
      const page = await open(engine, "/book", { width });
      await place(page, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
      await place(page, "to", MAN);
      await when(page, DATE, "12:40");
      await when(page, RDATE, "18:00", "#bk-rdate", "#bk-rtime");
      await page.click("#bk-ret-edit");
      await place(page, end, "Grand Hotel");
      page.asks.length = 0;
      await page.click("#bk-view");
      await page.waitForFunction(() => { const q = document.getElementById("q-unplaced"); return q && q.getClientRects().length > 0; });
      assert.equal(lastAsk(page)[end === "rfrom" ? "return_from_text" : "return_to_text"], "Grand Hotel", end);
      await page.click("#q-edit");
      await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "search");
      await page.waitForFunction((id) => document.activeElement.id === id, `bk-${end}`);
      assert.deepEqual([await shown(page, "bk-ret-ends"), await page.getAttribute("#bk-ret-edit", "aria-expanded"), await page.getAttribute(`#bk-${end}`, "aria-invalid"), await shown(page, `e-${end}-zip`)], [true, "true", "true", true], end);
      assert.deepEqual([await page.getAttribute("#bk-from", "aria-invalid"), await shown(page, "e-from-zip")], [null, false], `${end}: the pickup is left alone`);
      assert.deepEqual(page.errors, [], end);
      await close(page);
    }
  });

  await check(`${tag}: the rides line ends with Extras once meet and greet and a child seat are added, and with the tip once one is chosen, so its figures add up to the total`, async () => {
    const page = await open(engine, "/book", { width });
    await place(page, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await place(page, "to", MAN);
    await when(page, DATE, "12:40");
    await when(page, RDATE, "18:00", "#bk-rdate", "#bk-rtime");
    await page.click("#bk-ret-edit");
    await place(page, "rfrom", SEC);
    await view(page);
    const answers = [];
    page.on("response", (r) => {
      if (r.url().endsWith("/api/book") && r.request().method() === "POST" && ["options", "quote"].includes((r.request().postDataJSON() || {}).action)) answers.push(r.json());
    });
    const plain = await box(page);
    assert.ok(!/Extras|Tip/.test(plain.rides) && /^Ride out \$[\d,.]+\. Return ride \$[\d,.]+\.$/.test(plain.rides), plain.rides);
    await page.check("#bk-meet");
    await page.waitForFunction(() => /Extras/.test(document.getElementById("price-rides").textContent));
    await page.click('#bk-pax-f [aria-label="More passengers"]');
    await page.waitForFunction(() => document.getElementById("bk-pax").value === "2");
    await priced(page);
    await page.evaluate(() => { const k = document.getElementById("bk-k-toddler"); k.value = "1"; k.dispatchEvent(new Event("change", { bubbles: true })); });
    await page.waitForFunction(() => /Child seats/.test(document.getElementById("price-lines").textContent));
    await page.waitForFunction(() => /Extras/.test(document.getElementById("price-rides").textContent));
    await priced(page);
    await page.waitForTimeout(500);
    const a = await answers.at(-1);
    assert.deepEqual([a.selected.meet, a.price.untipped_cents > plain.total.replace(/[$,]/g, "") * 100], [true, true], JSON.stringify(a.selected));
    const [out, back] = a.price.rides.map((r) => r.cents);
    const extras = a.price.untipped_cents - out - back;
    assert.equal(extras, a.meet_cents + 2 * a.seat_cents, "meet and greet once and the child seat once per ride");
    assert.deepEqual(await box(page), { rides: `${rides(out, back)} Extras ${money(extras)}.`, label: "Total, both rides", total: money(a.price.untipped_cents) });
    await page.click("#bk-next");
    await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
    await priced(page);
    for (const [k, v] of Object.entries(ME)) await page.fill(`#bk-${k}`, v);
    await page.click("#bk-submit");
    await page.waitForFunction(() => document.getElementById("bk-tipd").open);
    await page.click('label[for="bk-t-20"]');
    await page.waitForFunction(() => /Tip/.test(document.getElementById("price-rides").textContent));
    const tipped = await box(page);
    const tip = Number(tipped.total.replace(/[$,]/g, "")) * 100 - a.price.untipped_cents;
    assert.ok(tip > 0, tipped.total);
    assert.equal(tipped.rides, `${rides(out, back)} Extras ${money(extras)}. Tip ${money(tip)}.`);
    assert.deepEqual(page.errors, []);
    await close(page);
  });

  await check(`${tag}: the vehicle step's Return chip names an own return route by the route chip's short names, and a reversed return keeps its date and time alone`, async () => {
    const page = await open(engine, "/book", { width });
    await place(page, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await place(page, "to", MAN);
    await when(page, DATE, "12:40");
    await when(page, RDATE, "18:00", "#bk-rdate", "#bk-rtime");
    await view(page);
    const chips = () => page.evaluate(() => [...document.querySelectorAll("#bk-sum .bk-chip")].map((c) => c.textContent.replace(/^Change /, "").trim()));
    const linked = await chips();
    assert.equal(linked.length, 3, linked.join(" | "));
    assert.match(linked[2], /^Return: [^,]+, [A-Z][a-z]{2} \d{1,2}, 6:00 PM$/, linked[2]);
    const route = linked[0].split(" to ");
    await edit(page);
    await page.click("#bk-ret-edit");
    await place(page, "rfrom", SEC);
    await view(page);
    const own = await chips();
    assert.equal(own[2], `${linked[2]}, Secaucus to ${route[0]}`);
    assert.equal(own[0], linked[0]);
    assert.deepEqual(page.errors, []);
    await close(page);
  });

  await check(`${tag}: the sticky bar names the return pickup and the return drop-off when their street address is missing, and a return the site cannot price, as the quote block does`, async () => {
    for (const [field, text, block, bar] of [["rfrom", "Brooklyn", "q-return-pickup", "Add the return pickup street address to see the price"], ["rto", "Brooklyn", "q-return-dropoff", "Add the return drop-off street address to see the price"], ["rfrom", SEC, "q-return-quote", "We can't price this return online"]]) {
      const page = await open(engine, "/book", { width });
      if (block === "q-return-quote") await page.route("**/api/book", async (route) => {
        if (route.request().method() !== "POST" || (route.request().postDataJSON() || {}).action !== "options") return route.continue();
        const res = await route.fetch();
        const body = await res.json();
        await route.fulfill({ response: res, json: { ...body, kind: "quote", reason: "return-quote", text: REASONS["return-quote"].text, price: null, pay: false } });
      });
      await place(page, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
      await place(page, "to", MAN);
      await when(page, DATE, "12:40");
      await when(page, RDATE, "18:00", "#bk-rdate", "#bk-rtime");
      await page.click("#bk-ret-edit");
      await place(page, field, text);
      await page.click("#bk-view");
      await page.waitForFunction((id) => { const q = document.getElementById(id); return q && q.getClientRects().length > 0; }, block);
      const said = await page.evaluate((id) => [document.querySelector(`#${id} p`).textContent, document.getElementById("bk-bar-q").textContent], block);
      assert.deepEqual(said[1], bar, `${block}: ${said[0]}`);
      assert.deepEqual(page.errors, [], block);
      await close(page);
    }
  });

  await check(`${tag}: Back from /book#options to the home page and to a widget page shows the trip again on its own tab, One way and Return, with no layout shift`, async () => {
    for (const host of ["/", "/locations/manhattan"]) for (const which of ["bk-one", "bk-return"]) {
      const page = await open(engine, host, { width });
      if (which === "bk-one") await page.click('label[for="bk-one"]');
      await place(page, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
      await place(page, "to", MAN);
      await when(page, DATE, "12:40");
      if (which === "bk-return") await when(page, RDATE, "18:00", "#bk-rdate", "#bk-rtime");
      await Promise.all([page.waitForURL(/\/book/), page.click("#bk-view")]);
      await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
      await page.goBack({ waitUntil: "load" });
      await page.waitForFunction(() => document.getElementById("book-form").classList.contains("is-js") && document.getElementById("bk-from").value);
      await page.waitForTimeout(600);
      assert.deepEqual([await tab(page), await value(page, "bk-to")], [[which], MAN], `${host} ${which}`);
      const cls = await page.evaluate(() => window.__cls);
      assert.ok(cls < 0.001, `${host} ${which}: CLS ${cls}`);
      assert.deepEqual(page.errors, [], `${host} ${which}`);
      await close(page);
    }
  });
}

for (const engine of RUN) {
  await check(`${engine}: with Geist blocked the three tabs stay on one row at 360, 390 and 412 px on the home, /book and banner cards, nothing overflows at 320 px, and the arrow keys move between them`, async () => {
    for (const path of ["/", "/book", "/locations/laguardia-airport"]) for (const w of [320, 360, 390, 412]) {
      const page = await open(engine, path, { width: w, height: 800, fonts: false });
      const r = await page.evaluate(() => ({ rows: new Set([...document.querySelectorAll("#bk-mode>label")].map((l) => Math.round(l.getBoundingClientRect().top))).size, over: document.documentElement.scrollWidth - document.documentElement.clientWidth, inside: document.getElementById("bk-mode").scrollWidth <= document.getElementById("bk-mode").clientWidth + 1 }));
      if (w > 320) assert.equal(r.rows, 1, `${path} at ${w}`);
      assert.deepEqual([r.over, r.inside], [0, true], `${path} at ${w}`);
      await close(page);
    }
    const page = await open(engine, "/book");
    await page.focus("#bk-return");
    const seen = [];
    for (const key of ["ArrowRight", "ArrowRight", "ArrowLeft", "ArrowLeft"]) {
      await page.keyboard.press(key);
      seen.push([...(await tab(page)), await page.evaluate(() => document.activeElement.id)]);
    }
    assert.deepEqual(seen, [["bk-one", "bk-one"], ["bk-hour", "bk-hour"], ["bk-one", "bk-one"], ["bk-return", "bk-return"]]);
    await close(page);
  });
}

for (const b of Object.values(browsers)) await b.close();
if (failures) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log("\nAll return browser checks passed");
process.exit(0);
