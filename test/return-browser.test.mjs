import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const { ERRORS, REASONS } = await import(pathToFileURL(join(ROOT, "api", "_copy.mjs")).href);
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
const HOURLY = ["/chauffeur-service-nyc", "/limousine-service-nyc", "/roadshow-transportation-nyc", "/wedding-car-service-nyc", "/holiday-car-service-nyc", "/sightseeing-car-service-nyc", "/luxury-shopping-car-service-nyc"];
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

async function open(engine, path, { width = 390, height = width < 1024 ? 844 : 900, fonts = true, now, touch = false } = {}) {
  const ctx = await browsers[engine].newContext({ viewport: { width, height }, reducedMotion: "reduce", ...(touch && { hasTouch: true, isMobile: width < 1024 }) });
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
  if (now) await page.clock.install({ time: new Date(now) });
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
  const rows = [...document.querySelectorAll("#price-lines tr")].filter((r) => r.getClientRects().length).map((r) => [...r.children].map((c) => c.textContent));
  return { rows, label: document.getElementById("price-total").previousElementSibling.textContent, total: (document.getElementById("price-total").firstChild || {}).textContent };
});
const money = (c) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;
const rides = (a, b, ...more) => [["Trip price", money(a)], ["Return trip", money(b)], ...more];
const bar = (page) => page.evaluate(() => [...document.getElementById("bk-bar-total").childNodes].filter((n) => n.className !== "bk-delta").map((n) => n.textContent).join(""));
const cents = (t) => Math.round(Number(t.replace(/[$,]/g, "")) * 100);
const figures = (page) => page.evaluate(() => [...document.querySelectorAll(".bk-card")].map((k) => {
  const f = k.querySelector(".bk-fig"), s = k.querySelector(".bk-scope"), line = document.createRange(), words = document.createRange();
  if (!f.firstChild) return { id: k.htmlFor.slice(5), fig: "", scope: "" };
  line.selectNode(f.firstChild);
  words.selectNodeContents(k.querySelector(".bk-card__model"));
  const a = line.getBoundingClientRect(), b = s && s.getBoundingClientRect(), lines = [...words.getClientRects()], q = k.querySelector(".bk-late"), z = q && q.getBoundingClientRect(), edge = k.getBoundingClientRect();
  return { id: k.htmlFor.slice(5), fig: f.firstChild.data, scope: s ? s.textContent : "", gap: b && Math.round(b.top - a.bottom), clear: Boolean(b) && !lines.some((m) => m.right > b.left && m.left < b.right && m.bottom > b.top && m.top < b.bottom) && b.right <= edge.right, late: q ? q.textContent : "", under: !q || (z.top >= b.bottom - 1 && z.bottom <= edge.bottom && z.right <= edge.right && lines.every((m) => m.bottom <= z.top + 1 || m.right <= z.left)) };
}));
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
const LATE_DEC = "2026-12-28T15:00:00Z";
const plus = (day, n) => new Date(Date.parse(day) + n * 864e5).toISOString().slice(0, 10);
const monthEnd = (day) => { const d = new Date(`${day.slice(0, 7)}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1, 0); return d.toISOString().slice(0, 10); };
const longMonth = (day) => new Date(day).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", year: "numeric" });
const unpicked = (page) => page.evaluate(() => { RY = 1; });
const back24 = async (page) => [await value(page, "bk-rdate"), await value(page, "bk-rtime")];
const press = (page, sel, touch) => (touch ? page.tap(sel) : page.click(sel));
async function cal(page) {
  await page.evaluate(() => new Promise((ok) => setTimeout(() => setTimeout(ok))));
  return page.evaluate(() => {
    const k = document.getElementById("bk-cal"), a = document.activeElement, days = [...k.querySelectorAll("[data-day]")], stops = days.filter((x) => x.tabIndex === 0);
    const nav = (d) => !k.querySelector(`[data-dir="${d}"]`).disabled;
    return k.hidden ? "closed" : { month: k.querySelector(".bk-cal__month").textContent, for: k.previousElementSibling.id, focus: k.contains(a) ? a.dataset.day || `month ${a.dataset.dir}` : "outside", first: (days.find((x) => !x.disabled) || { dataset: {} }).dataset.day || null, stop: stops.length === 1 && !stops[0].disabled ? stops[0].dataset.day : `${stops.length} with ${stops.map((x) => `${x.dataset.day}${x.disabled ? " off" : ""}`)}`, back: nav(-1), on: nav(1) };
  });
}
async function openCal(page, btn, touch) {
  await press(page, btn, touch);
  await page.waitForFunction(() => !document.getElementById("bk-cal").hidden);
  return cal(page);
}
async function hit(page, sel, touch, times = 1) {
  for (let i = 0; i < times; i++) {
    const [x, y, inside] = await page.evaluate(async (q) => {
      await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
      const k = document.getElementById("bk-cal"), r = k.querySelector(q).getBoundingClientRect(), at = [r.left + r.width / 2, r.top + r.height / 2];
      return [...at, k.contains(document.elementFromPoint(...at))];
    }, sel);
    assert.ok(inside, `${sel} is in view`);
    await (touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
  }
  await page.waitForTimeout(60);
  return cal(page);
}
async function turn(page, dir, touch) {
  await press(page, `#bk-cal .bk-cal__nav[data-dir="${dir}"]`, touch);
  return cal(page);
}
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

  await check(`${tag}: View prices on the Return tab with a return nobody touched books it 24 hours after the pickup, as the block a link with both addresses opens says, and says so on the trip line, and a return time the rider left empty opens the block, shows the return date message, says 1 thing to fix, moves focus to Return pickup time and sends nothing`, async () => {
    const page = await open(engine, `/book?pickup=${encodeURIComponent("John F. Kennedy (JFK), Terminal 4")}&dropoff=${encodeURIComponent(MAN)}&date=${DATE}&time=12:40`, { width });
    assert.deepEqual([await tab(page), await shown(page, "bk-ret-f"), await value(page, "bk-rdate"), await value(page, "bk-rtime")], [["bk-return"], true, nyDate(5), "12:40"]);
    await view(page);
    assert.deepEqual([lastAsk(page).trip_type, lastAsk(page).return_date, lastAsk(page).return_time], ["return", nyDate(5), "12:40"]);
    assert.match(await page.evaluate(() => document.querySelector("#bk-sum .bk-chip:nth-of-type(3)").textContent), /^Change Return: .+, 12:40 PM$/);
    await edit(page);
    assert.equal(await shown(page, "bk-ret-f"), true, "Edit trip shows the return");
    await page.evaluate((d) => { const e = document.getElementById("bk-rdate"); e.value = d; e.dispatchEvent(new Event("change", { bubbles: true })); }, DATE);
    assert.deepEqual([await value(page, "bk-rdate"), await value(page, "bk-rtime")], [DATE, ""], "the pickup's own day needs a later time");
    page.asks.length = 0;
    await page.click("#bk-view");
    await page.waitForFunction(() => document.getElementById("e-return-date").classList.contains("is-on"));
    assert.equal(await page.evaluate(() => document.getElementById("e-return-date").textContent), ERRORS["return-date"].text);
    assert.equal(await page.evaluate(() => document.getElementById("bk-status").textContent), "1 thing to fix: return date.");
    assert.ok(await page.evaluate(() => document.getElementById("bk-rtime-f").contains(document.activeElement)), "focus on Return pickup time");
    await page.waitForTimeout(300);
    assert.deepEqual(page.asks.filter((a) => a.action === "options"), []);
    assert.deepEqual(page.errors, []);
    await close(page);
  });

  await check(`${tag}: the return ends start linked and are not sent, the price box shows Trip price, Return trip and Total, Change opens them with focus on Return pickup, a typed return pickup is sent and priced as the one way ride of its own route with Your trip naming it, and Same route back links them again with focus on Change`, async () => {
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
    assert.deepEqual(await box(page), { rows: rides(18500, 18500), label: "Total", total: money(37000) });
    await edit(page);
    await page.click("#bk-ret-edit");
    assert.deepEqual([await page.getAttribute("#bk-ret-edit", "aria-expanded"), await page.evaluate(() => document.activeElement.id), await shown(page, "bk-ret-ends"), await value(page, "bk-rfrom"), await value(page, "bk-rto")], ["true", "bk-rfrom", true, to, from]);
    await place(page, "rfrom", SEC);
    await view(page);
    const own = lastAsk(page);
    assert.deepEqual([own.trip_type, own.return_from_text, own.return_to_text, own.return_to_id], ["return", SEC, from, linked.from_id]);
    const back = await alone(page, own);
    assert.ok(back !== 18500, `the own route is priced on its own route, ${back}`);
    assert.deepEqual(await box(page), { rows: rides(18500, back), label: "Total", total: money(18500 + back) });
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
    assert.deepEqual(await box(page), { rows: rides(18500, 18500), label: "Total", total: money(37000) });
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

  await check(`${tag}: One way keeps one ride with no ride rows, and links open /book on the right tab: trip-type=hour on By the hour, the ride back link on One way in its new and old shapes, a pickup alone on Return, and the JFK page's price rows on Return`, async () => {
    const page = await open(engine, "/book", { width });
    await page.click('label[for="bk-one"]');
    await place(page, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await place(page, "to", MAN);
    await when(page, DATE, "12:40");
    await view(page);
    assert.deepEqual([lastAsk(page).trip_type, ends(lastAsk(page)), await box(page)], ["one", [], { rows: [], label: "Total", total: money(18500) }]);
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

  await check(`${tag}: a link with both addresses that opens on Return shows the return date and time from the first frame with no layout shift, trip-type=return wins over an airport drop-off, View prices sends the return the rider saw, and the ride back link in its old shape, trip-type=one, trip-type=hour and a pickup alone keep it closed`, async () => {
    const jfk = "John F. Kennedy (JFK)", when24 = { date: DATE, time: "12:40" };
    for (const [fields, want, open24] of [
      [{ pickup: jfk, dropoff: MAN, ...when24 }, "bk-return", true],
      [{ pickup: jfk, dropoff: MAN }, "bk-return", true],
      [{ "trip-type": "return", pickup: MAN, dropoff: jfk, ...when24 }, "bk-return", true],
      [{ "trip-type": "return", pickup: MAN, dropoff: SEC, ...when24 }, "bk-return", true],
      [{ pickup: MAN, dropoff: jfk, passengers: "2", class: "suv" }, "bk-one", false],
      [{ "trip-type": "one", pickup: jfk, dropoff: MAN, ...when24 }, "bk-one", false],
      [{ "trip-type": "hour", pickup: MAN, dropoff: SEC, ...when24 }, "bk-hour", false],
      [{ "trip-type": "return", pickup: jfk, ...when24 }, "bk-return", false],
    ]) {
      const query = new URLSearchParams(fields).toString();
      const page = await open(engine, `/book?${query}`, { width });
      const seen = [await tab(page), await shown(page, "bk-ret-f"), await shown(page, "bk-rdate-btn")];
      await page.waitForTimeout(200);
      assert.deepEqual([...seen, await page.evaluate(() => window.__cls)], [[want], open24, open24, 0], query);
      if (open24 && fields.date) {
        assert.deepEqual([await value(page, "bk-rdate"), await value(page, "bk-rtime")], [nyDate(5), "12:40"], query);
        const says = await page.evaluate(() => ["bk-rdate-btn", "bk-rtime-btn"].map((i) => document.getElementById(i).textContent));
        assert.ok(says[0].includes(String(Number(nyDate(5).slice(8)))) && says[1].includes("12:40 PM"), `${query}: ${says}`);
        await view(page);
        assert.deepEqual([lastAsk(page).trip_type, lastAsk(page).return_date, lastAsk(page).return_time], ["return", nyDate(5), "12:40"], query);
      }
      assert.deepEqual(page.errors, [], query);
      await close(page);
    }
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
    await page.waitForFunction(() => /^Trip price\$\d/.test(document.getElementById("price-lines").textContent));
    const ask = lastAsk(page);
    assert.deepEqual([ask.trip_type, ask.return_from_text], ["return", SEC]);
    const back = await alone(page, ask);
    assert.deepEqual(await box(page), { rows: rides(18500, back), label: "Total", total: money(18500 + back) });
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

  await check(`${tag}: Trip price and Return trip are followed by a row for meet and greet, one for the child seats and one for the tip once each is added, and the rows add up to the total`, async () => {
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
    assert.deepEqual(plain.rows.map(([k]) => k), ["Trip price", "Return trip"]);
    await page.check("#bk-meet");
    await page.waitForFunction(() => /Meet and greet\$\d/.test(document.getElementById("price-lines").textContent));
    await page.click('#bk-pax-f [aria-label="More passengers"]');
    await page.waitForFunction(() => document.getElementById("bk-pax").value === "2");
    await priced(page);
    await page.evaluate(() => { const k = document.getElementById("bk-k-toddler"); k.value = "1"; k.dispatchEvent(new Event("change", { bubbles: true })); });
    await page.waitForFunction(() => /Child seats/.test(document.getElementById("price-lines").textContent));
    await page.waitForFunction(() => /both rides\)\$\d/.test(document.getElementById("price-lines").textContent));
    await priced(page);
    await page.waitForTimeout(500);
    const a = await answers.at(-1);
    assert.deepEqual([a.selected.meet, a.price.untipped_cents > plain.total.replace(/[$,]/g, "") * 100], [true, true], JSON.stringify(a.selected));
    const [out, back] = a.price.rides.map((r) => r.cents);
    const extras = a.price.untipped_cents - out - back;
    assert.equal(extras, a.meet_cents + 2 * a.seat_cents, "meet and greet once and the child seat once per ride");
    const more = [["Meet and greet", money(a.meet_cents)], [`Child seats (1 x ${money(a.seat_cents)}, both rides)`, money(2 * a.seat_cents)]];
    assert.deepEqual(await box(page), { rows: rides(out, back, ...more), label: "Total", total: money(a.price.untipped_cents) });
    await page.click("#bk-next");
    await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
    await priced(page);
    for (const [k, v] of Object.entries(ME)) await page.fill(`#bk-${k}`, v);
    await page.click("#bk-submit");
    await page.waitForFunction(() => document.getElementById("bk-tipd").open);
    await page.click('label[for="bk-t-20"]');
    await page.waitForFunction(() => /Tip/.test(document.getElementById("price-lines").textContent));
    const tipped = await box(page);
    const tip = cents(tipped.total) - a.price.untipped_cents;
    assert.ok(tip > 0, tipped.total);
    assert.deepEqual(tipped.rows, rides(out, back, ...more, ["Tip (20%)", money(tip)]));
    assert.equal(tipped.rows.reduce((n, [, v]) => n + cents(v), 0), cents(tipped.total));
    assert.match(await page.evaluate(() => document.getElementById("bk-tipd-t").textContent), /^Total, both rides \$/);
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
    const [thisYear, backYear] = [new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date()).slice(0, 4), RDATE.slice(0, 4)];
    assert.match(linked[2], thisYear === backYear ? /^Return: [^,]+, [A-Z][a-z]{2} \d{1,2}, 6:00 PM$/ : new RegExp(`^Return: [A-Z][a-z]{2} \\d{1,2}, ${backYear}, 6:00 PM$`), linked[2]);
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

  await check(`${tag}: with the same route back every vehicle card shows the price of the ride out as One way shows it with each way right under it, the bar and the open sheets repeat the chosen card, the price details of each ride add up to it, and the price box reads Trip price, Return trip and Total at both steps`, async () => {
    const page = await open(engine, "/book", { width });
    await place(page, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await place(page, "to", MAN);
    await when(page, DATE, "12:40");
    await page.click('label[for="bk-one"]');
    await view(page);
    const single = await figures(page);
    assert.deepEqual(new Set(single.map((c) => c.scope)), new Set([""]));
    const pills = () => page.evaluate(() => [...document.querySelectorAll(".bk-pill>[id]")].map((e) => e.textContent));
    assert.deepEqual((await pills()).slice(0, 2), single.slice(0, 2).map((c) => c.fig));
    await edit(page);
    await page.click('label[for="bk-return"]');
    await view(page);
    const both = await figures(page);
    assert.equal(both.length, 12);
    assert.deepEqual(both.map((c) => [c.id, c.fig, c.scope]), single.map((c) => [c.id, c.fig, "each way"]));
    for (const c of both) assert.ok(c.gap >= 0 && c.gap <= 8 && c.clear, `${c.id}: ${JSON.stringify(c)}`);
    assert.equal(await bar(page), `${money(18500)} each way`);
    assert.deepEqual(await box(page), { rows: rides(18500, 18500), label: "Total", total: money(37000) });
    assert.equal(await page.evaluate(() => document.querySelector("#bk-wait .sr-only").textContent), `Your price: ${money(37000)}, both rides`);
    await page.click('label[for="bk-c-premium"]');
    await priced(page);
    assert.deepEqual(await pills(), Array(7).fill(""), "the row of car names shows no figure without its label");
    const second = both.find((c) => c.id === "premium").fig;
    assert.equal(await bar(page), `${second} each way`);
    await page.click("#bk-xr-bags-b");
    assert.equal(await page.evaluate(() => document.querySelector("#bk-xr-bags-d .bk-xr__sum").textContent), `${second} each way`);
    await page.click("#bk-xr-bags-d .bk-xr__done");
    const detail = () => page.evaluate(() => [...document.querySelectorAll("#price-lines tr.is-sub")].filter((r) => r.getClientRects().length).length);
    const adds = async () => {
      const { rows } = await box(page), heads = rows.map(([k]) => k), back = heads.indexOf("Return trip");
      assert.deepEqual([heads[0], back > 2, await detail()], ["Trip price", true, rows.length - 2]);
      for (const [[, v], subs] of [[rows[0], rows.slice(1, back)], [rows[back], rows.slice(back + 1)]]) {
        assert.ok([["Fare", "Service fee"], ["Fare", "Service fee", "Tolls"]].some((l) => l.join() === subs.map(([k]) => k).join()), JSON.stringify(subs));
        assert.equal(subs.reduce((n, [, x]) => n + cents(x), 0), cents(v));
      }
      const edges = await page.evaluate(() => [...document.querySelectorAll("#price-lines td, #price-total")].map((t) => Math.round(t.getBoundingClientRect().right)));
      assert.equal(new Set(edges).size, 1, "every amount ends on one edge");
    };
    const press = (id) => page.evaluate((i) => document.getElementById(i).click(), id);
    assert.deepEqual([await detail(), await page.evaluate(() => { const h = document.getElementById("price-h").getBoundingClientRect(), b = document.getElementById("price-more").getBoundingClientRect(), s = getComputedStyle(document.getElementById("price-more")); return [h.width > 40, b.left > h.right, Math.abs(b.top + b.bottom - h.top - h.bottom) <= 8, s.color, s.textDecorationLine]; })], [0, [true, true, true, "rgb(80, 80, 85)", "none"]], "closed at first, Your price with a quiet Price details on its line");
    await press("price-more");
    await adds();
    await press("price-more");
    await press("bk-next");
    await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
    assert.deepEqual([await box(page), await detail(), await shown(page, "price-more"), await page.evaluate(() => { const s = getComputedStyle(document.getElementById("price-more")); return [s.color, s.textDecorationLine]; })], [{ rows: rides(cents(second), cents(second)), label: "Total", total: money(2 * cents(second)) }, 0, true, ["rgb(80, 80, 85)", "none"]]);
    await page.click("#price-more");
    await adds();
    assert.deepEqual(page.errors, []);
    await close(page);
  });

  await check(`${tag}: a return on its own route labels every card one way, with the ride out's One way price, a stop, a dog and child seats move the card as they move One way's, Inside pickup moves the bar as it moves One way's and leaves the cards alone, and a car that needs notice keeps its label under the price and says how far ahead to book on a line of its own`, async () => {
    const page = await open(engine, "/book", { width });
    await place(page, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await place(page, "to", MAN);
    await when(page, DATE, "12:40");
    await page.click("#bk-ret-edit");
    await place(page, "rfrom", SEC);
    await view(page);
    const own = await figures(page);
    assert.deepEqual(new Set(own.map((c) => c.scope)), new Set(["one way"]));
    for (const c of own) assert.ok(c.gap >= 0 && c.gap <= 8 && c.clear, `${c.id}: ${JSON.stringify(c)}`);
    const back = await alone(page, lastAsk(page));
    assert.deepEqual([(await box(page)).rows, await bar(page)], [rides(18500, back), `${money(18500)} one way`]);
    await page.evaluate(() => document.getElementById("bk-meet").click());
    await page.waitForFunction(() => /^\$210\.00/.test(document.getElementById("bk-bar-total").textContent));
    assert.deepEqual([await bar(page), (await figures(page)).map((c) => c.fig), (await box(page)).total], [`${money(21000)} one way`, own.map((c) => c.fig), money(21000 + back)], "Inside pickup is in the bar");
    await page.evaluate(() => document.getElementById("bk-meet-no").click());
    await page.waitForFunction(() => /^\$185\.00/.test(document.getElementById("bk-bar-total").textContent));
    const pick = async (id, v) => {
      await page.evaluate(([i, x]) => { const e = document.getElementById(i); e.value = x; e.dispatchEvent(new Event("change", { bubbles: true })); }, [id, v]);
      await page.waitForTimeout(500);
      await priced(page);
    };
    await pick("bk-pax", "3");
    await pick("bk-k-toddler", "1");
    await pick("bk-d-small", "1");
    const added = await figures(page);
    await edit(page);
    await page.click('label[for="bk-one"]');
    await view(page);
    assert.deepEqual(added.map((c) => [c.id, c.fig]), (await figures(page)).map((c) => [c.id, c.fig]), "the same figures as One way with the same extras");
    await edit(page);
    await page.click('label[for="bk-return"]');
    await page.click("#bk-ret-rev");
    const soon = await page.evaluate(() => new Date(Date.now() + 100 * 6e4).toLocaleString("sv-SE", { timeZone: "America/New_York" }).slice(0, 15).replace(" ", "T") + "0");
    await when(page, soon.slice(0, 10), soon.slice(11));
    await view(page);
    const late = (await figures(page)).filter((c) => /^sprinter/.test(c.id));
    assert.ok(late.length === 6 && late.every((c) => /^\$[\d,.]+$/.test(c.fig) && c.scope === "one way" && c.late === "Book 3 hours ahead" && c.gap >= 0 && c.gap <= 8 && c.clear && c.under), JSON.stringify(late));
    assert.deepEqual(page.errors, []);
    await close(page);
  });

  await check(`${tag}: the return starts 24 hours after the pickup and follows the pickup until the rider picks a return date or time, One way sends none, the page keeps that choice after a reload, and Back after Add the return trip leaves the one way trip as it was`, async () => {
    const page = await open(engine, "/book", { width });
    const ret = async () => [await value(page, "bk-rdate"), await value(page, "bk-rtime")];
    const next = (d) => new Date(Date.parse(d) + 864e5).toISOString().slice(0, 10);
    assert.deepEqual(await ret(), [next(await value(page, "bk-date")), await value(page, "bk-time")], "at load");
    await place(page, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    assert.equal(await shown(page, "bk-ret-f"), false);
    await place(page, "to", MAN);
    await page.focus("#bk-date-btn");
    await page.waitForFunction(() => document.getElementById("bk-ret-f").getClientRects().length > 0);
    await when(page, DATE, "12:40");
    assert.deepEqual(await ret(), [nyDate(5), "12:40"]);
    await when(page, RDATE, "09:10");
    assert.deepEqual(await ret(), [nyDate(7), "09:10"], "it follows the pickup");
    await view(page);
    await page.reload({ waitUntil: "load" });
    await priced(page);
    await edit(page);
    await when(page, DATE, "12:40");
    assert.deepEqual(await ret(), [nyDate(5), "12:40"], "it still follows after a reload");
    await page.click('label[for="bk-one"]');
    assert.deepEqual(await ret(), ["", ""]);
    await view(page);
    assert.deepEqual([lastAsk(page).trip_type, lastAsk(page).return_date, lastAsk(page).return_time], ["one", "", ""]);
    const asked = page.asks.length;
    await page.evaluate(() => document.getElementById("bk-ar").click());
    await page.waitForFunction(() => !document.getElementById("bk-cal").hidden);
    assert.deepEqual(await ret(), [nyDate(5), "12:40"], "Add the return trip starts from the same default");
    await page.goBack();
    await priced(page);
    assert.deepEqual([await tab(page), page.asks.length, (await box(page)).total], [["bk-one"], asked, money(18500)], "Back with nothing picked");
    await edit(page);
    await page.click('label[for="bk-return"]');
    await page.evaluate(() => { const e = document.getElementById("bk-rtime"); e.value = "18:00"; e.dispatchEvent(new Event("change", { bubbles: true })); });
    await when(page, nyDate(5), "13:00");
    assert.deepEqual(await ret(), [nyDate(5), "18:00"], "a picked return time stays");
    await view(page);
    await page.reload({ waitUntil: "load" });
    await priced(page);
    await edit(page);
    await when(page, DATE, "12:40");
    assert.deepEqual(await ret(), [nyDate(5), "18:00"], "and stays after a reload");
    await page.click("#bk-rdate-btn");
    await page.click(`#bk-cal [data-day="${await page.evaluate(() => document.querySelector("#bk-cal [aria-pressed=true]").dataset.day)}"]`);
    assert.equal(await page.evaluate(() => document.activeElement.id), "bk-rtime-btn");
    assert.deepEqual(page.errors, []);
    await close(page);
  });

  await check(`${tag}: one press on View prices right after the drop-off is typed opens the vehicles, a pickup before a clock change gets a return hour that exists, and a pickup on the last day to book leaves the return to the rider`, async () => {
    const page = await open(engine, "/book", { width });
    await place(page, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await page.click("#bk-to");
    await page.waitForTimeout(400);
    await page.keyboard.type(MAN);
    await page.keyboard.press("Escape");
    assert.equal(await shown(page, "bk-ret-f"), false, "the return block is still closed when the press starts");
    const at = await page.evaluate(() => { const r = document.getElementById("bk-view").getBoundingClientRect(); if (r.bottom > innerHeight) scrollBy({ top: r.bottom - innerHeight + 8, behavior: "instant" }); const q = document.getElementById("bk-view").getBoundingClientRect(); return [q.left + q.width / 2, q.top + q.height / 2]; });
    await page.mouse.move(...at);
    await page.mouse.down();
    await page.waitForTimeout(60);
    await page.mouse.up();
    await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
    await priced(page);
    await edit(page);
    const nights = await page.evaluate(() => {
      const f = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", timeZoneName: "shortOffset" }), off = (d) => f.formatToParts(d).find((x) => x.type === "timeZoneName").value, day = (d) => d.toISOString().slice(0, 10), out = [];
      for (let i = 2; i < 363; i++) { const a = new Date(Date.parse(new Date(Date.now() + i * 864e5).toISOString().slice(0, 10) + "T17:00:00Z")), b = new Date(a.getTime() + 864e5); if (off(a) !== off(b)) out.push([day(a), day(b), off(b) === "GMT-4" ? "02:30" : "01:30", off(b) === "GMT-4" ? "03:30" : "02:30"]); }
      return out;
    });
    assert.ok(nights.length >= 1 && nights.length <= 3, JSON.stringify(nights));
    for (const [a, b, t, want] of nights) {
      await when(page, a, t);
      assert.deepEqual([await value(page, "bk-time"), await value(page, "bk-rdate"), await value(page, "bk-rtime")], [t, b, want], a);
      await when(page, a, "10:00");
      assert.deepEqual([await value(page, "bk-rdate"), await value(page, "bk-rtime")], [b, "10:00"], a);
    }
    await when(page, nyDate(365), "00:10");
    assert.deepEqual([await value(page, "bk-rdate"), await value(page, "bk-rtime")], ["", ""]);
    assert.deepEqual(page.errors, []);
    await close(page);
  });

  for (const touch of [false, true]) await check(`${tag}, ${touch ? "touch" : "mouse"}: with the pickup on December 31 the return calendar opens on January 1, Previous month goes to December and stays open with December 31 as the one day to pick and in focus, December 31 is picked, only the times after the pickup are left, and that return stays when the pickup moves`, async () => {
    const page = await open(engine, "/book", { width, now: LATE_DEC, touch });
    await when(page, "2026-12-31", "10:00");
    assert.deepEqual(await back24(page), ["2027-01-01", "10:00"]);
    assert.deepEqual(await openCal(page, "#bk-rdate-btn", touch), { month: "January 2027", for: "bk-rdate-btn", focus: "2027-01-01", first: "2027-01-01", stop: "2027-01-01", back: true, on: true });
    assert.deepEqual(await turn(page, -1, touch), { month: "December 2026", for: "bk-rdate-btn", focus: "2026-12-31", first: "2026-12-31", stop: "2026-12-31", back: false, on: true });
    await page.waitForTimeout(300);
    assert.notEqual(await cal(page), "closed", "the calendar stays open");
    await press(page, '#bk-cal [data-day="2026-12-31"]', touch);
    assert.deepEqual([await cal(page), ...(await back24(page)), await page.evaluate(() => document.activeElement.id)], ["closed", "2026-12-31", "", "bk-rtime-btn"]);
    await press(page, "#bk-rtime-btn", touch);
    await page.waitForFunction(() => !document.getElementById("bk-tm").hidden);
    assert.equal(await page.getAttribute("#bk-tm [role=option]", "data-v"), "10:10");
    await page.locator('#bk-tm [data-v="23:50"]').scrollIntoViewIfNeeded();
    await press(page, '#bk-tm [data-v="23:50"]', touch);
    assert.deepEqual(await back24(page), ["2026-12-31", "23:50"]);
    await when(page, "2026-12-30", "09:00");
    assert.deepEqual(await back24(page), ["2026-12-31", "23:50"], "the picked return stays");
    assert.deepEqual(page.errors, []);
    await close(page);
  });

  await check(`${tag}: with the pickup on the last day of any month of the year ahead the return starts on the first of the next month, and Previous month leads to that last day, in focus and picked for the same day`, async () => {
    const page = await open(engine, "/book", { width, now: LATE_DEC });
    for (let day = "2026-12-31"; day < "2027-12-01"; day = monthEnd(plus(day, 1))) {
      await unpicked(page);
      await when(page, day, "12:40");
      assert.deepEqual(await back24(page), [plus(day, 1), "12:40"], day);
      const a = await openCal(page, "#bk-rdate-btn"), b = await turn(page, -1);
      assert.deepEqual([a.month, a.focus, a.stop], [longMonth(plus(day, 1)), plus(day, 1), plus(day, 1)], day);
      assert.deepEqual([b.month, b.focus, b.first, b.stop], [longMonth(day), day, day, day], `${day}: ${JSON.stringify(b)}`);
      await page.click(`#bk-cal [data-day="${day}"]`);
      assert.deepEqual([await cal(page), await value(page, "bk-rdate")], ["closed", day]);
    }
    assert.deepEqual(page.errors, []);
    await close(page);
  });

  await check(`${tag}: View prices takes a return on the same day as a pickup on the last day of the month, picked in the calendar, and prices both rides`, async () => {
    const page = await open(engine, "/book", { width }), day = monthEnd(nyDate(1));
    await place(page, "from", "jfk t4", "John F. Kennedy (JFK), Terminal 4");
    await place(page, "to", MAN);
    await when(page, day, "12:40");
    await openCal(page, "#bk-rdate-btn");
    assert.equal((await turn(page, -1)).stop, day);
    await page.click(`#bk-cal [data-day="${day}"]`);
    await page.selectOption("#bk-rtime", "20:00", { force: true });
    await view(page);
    const ask = lastAsk(page), { rows } = await box(page);
    assert.deepEqual([ask.trip_type, ask.date, ask.time, ask.return_date, ask.return_time], ["return", day, "12:40", day, "20:00"]);
    assert.deepEqual(rows.map((r) => r[0]), ["Trip price", "Return trip"]);
    assert.deepEqual(page.errors, []);
    await close(page);
  });

  await check(`${tag}: by keyboard the return calendar goes from January back to a pickup on December 31 or January 31 with Page Up, the arrows and Home and with the Previous month button, focus stays on a day that can be picked, and Enter picks the same day`, async () => {
    const page = await open(engine, "/book", { width, now: LATE_DEC });
    for (const day of ["2026-12-31", "2027-01-31"]) for (const keys of [["PageUp"], ["ArrowLeft"], ["ArrowUp"], ["ArrowLeft", "ArrowLeft", "ArrowUp", "Home", "PageUp"], [`Shift+${TAB(engine)}`, `Shift+${TAB(engine)}`, "Enter"]]) {
      const note = `${day} ${keys}`;
      await unpicked(page);
      await when(page, day, "10:00");
      await page.focus("#bk-rdate-btn");
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => !document.getElementById("bk-cal").hidden);
      assert.equal((await cal(page)).focus, plus(day, 1), note);
      const seen = [];
      for (const k of keys) {
        await page.keyboard.press(k);
        seen.push(await cal(page));
      }
      if (keys.at(-1) === "Enter") assert.equal(seen[1].focus, "month -1", note);
      else assert.deepEqual(seen.map((x) => x.focus), keys.map(() => day), note);
      assert.deepEqual([seen.at(-1).month, seen.at(-1).focus, seen.at(-1).stop], [longMonth(day), day, day], `${note}: ${JSON.stringify(seen.at(-1))}`);
      await page.keyboard.press("PageDown");
      assert.equal((await cal(page)).month, longMonth(plus(day, 1)), note);
      await page.keyboard.press("PageUp");
      const again = await cal(page);
      assert.deepEqual([again.month, again.focus, again.stop], [longMonth(day), day, day], note);
      await page.keyboard.press("End");
      await page.keyboard.press("PageUp");
      await page.keyboard.press("Enter");
      assert.deepEqual([await cal(page), await value(page, "bk-rdate"), await page.evaluate(() => document.activeElement.id)], ["closed", day, "bk-rtime-btn"], note);
    }
    assert.deepEqual(page.errors, []);
    await close(page);
  });

  for (const touch of [false, true]) await check(`${tag}, ${touch ? "touch" : "mouse"}: both calendars go back and forth across the end of the month and of the year and stay open with focus inside and one day that Tab reaches, the pickup calendar starts at today and the return calendar at the pickup, and closing the return calendar with nothing picked keeps the return 24 hours after the pickup`, async () => {
    const page = await open(engine, "/book", { width, now: LATE_DEC, touch });
    const walk = async (btn, floor, dirs) => {
      const start = await openCal(page, btn, touch), out = [start.month];
      for (const d of dirs) {
        const c = await turn(page, d, touch), at = longMonth(floor);
        assert.notEqual(c, "closed", `${btn} ${out} then ${d}`);
        out.push(c.month);
        assert.ok(c.for === btn.slice(1) && c.focus !== "outside" && c.stop === c.first && c.back === (c.month !== at) && (c.month !== at || c.first === floor), `${btn} ${out}: ${JSON.stringify(c)}`);
      }
      await page.keyboard.press("Escape");
      assert.equal(await cal(page), "closed");
      assert.equal(await page.evaluate(() => document.activeElement.id), btn.slice(1));
      return out;
    };
    const DEC = "December 2026", JAN = "January 2027", FEB = "February 2027", MAR = "March 2027";
    await when(page, "2026-12-30", "10:00");
    assert.deepEqual(await walk("#bk-date-btn", "2026-12-28", [1, -1, 1, 1, -1, -1]), [DEC, JAN, DEC, JAN, FEB, JAN, DEC]);
    for (const [day, start, dirs, want] of [
      ["2026-12-30", DEC, [1, -1, 1, 1, -1, -1], [DEC, JAN, DEC, JAN, FEB, JAN, DEC]],
      ["2026-12-31", JAN, [-1, 1, -1, 1, 1, -1, -1], [JAN, DEC, JAN, DEC, JAN, FEB, JAN, DEC]],
      ["2027-01-15", JAN, [1, -1], [JAN, FEB, JAN]],
      ["2027-01-31", FEB, [-1, 1, 1, -1, -1], [FEB, JAN, FEB, MAR, FEB, JAN]],
    ]) {
      await when(page, day, "10:00");
      assert.deepEqual(await back24(page), [plus(day, 1), "10:00"], day);
      assert.equal(longMonth(plus(day, 1)), start);
      assert.deepEqual(await walk("#bk-rdate-btn", day, dirs), want, day);
      assert.deepEqual(await back24(page), [plus(day, 1), "10:00"], `${day}: nothing was picked`);
    }
    assert.deepEqual(await walk("#bk-date-btn", "2026-12-28", [-1, 1, 1, -1, -1]), [JAN, DEC, JAN, FEB, JAN, DEC]);
    await openCal(page, "#bk-date-btn", touch);
    await turn(page, -1, touch);
    await press(page, '#bk-cal [data-day="2026-12-31"]', touch);
    assert.deepEqual([await value(page, "bk-date"), ...(await back24(page))], ["2026-12-31", "2027-01-01", "10:00"], "the return follows a pickup picked in the calendar");
    assert.deepEqual(page.errors, []);
    await close(page);
  });

  for (const touch of [false, true]) await check(`${tag}, ${touch ? "touch" : "mouse"}: a press on what is off in a calendar, on the month name or on a weekday leaves it open with the same day in focus and picks nothing, on December 30 and twice on Previous month with the pickup on December 31, for a later pickup, on a past day of the pickup calendar and on Next month in the last month, December 31 is picked after it and a press outside still closes the calendar`, async () => {
    const page = await open(engine, "/book", { width, now: LATE_DEC, touch });
    const PREV = '[data-dir="-1"]', NEXT = '[data-dir="1"]', NAME = ".bk-cal__month", day = (d) => `[data-day="${d}"]`;
    const stays = async (was, ...sels) => {
      for (const sel of sels) assert.deepEqual(await hit(page, sel, touch), was, sel);
    };
    await when(page, "2026-12-31", "10:00");
    await openCal(page, "#bk-rdate-btn", touch);
    const dec = { month: "December 2026", for: "bk-rdate-btn", focus: "2026-12-31", first: "2026-12-31", stop: "2026-12-31", back: false, on: true };
    assert.deepEqual(await hit(page, PREV, touch, 2), dec, "two presses on Previous month");
    await stays(dec, PREV, PREV, day("2026-12-30"), day("2026-12-24"), day("2026-12-01"), NAME, "th");
    assert.deepEqual(await back24(page), ["2027-01-01", "10:00"], "nothing was picked");
    assert.equal((await turn(page, 1, touch)).month, "January 2027");
    assert.deepEqual(await turn(page, -1, touch), dec);
    assert.deepEqual([await hit(page, day("2026-12-31"), touch), await value(page, "bk-rdate")], ["closed", "2026-12-31"]);
    await unpicked(page);
    await when(page, "2027-03-15", "10:00");
    const mar = await openCal(page, "#bk-rdate-btn", touch);
    assert.deepEqual([mar.month, mar.focus, mar.first, mar.back], ["March 2027", "2027-03-16", "2027-03-15", false]);
    await stays(mar, PREV, day("2027-03-14"), day("2027-03-01"), NAME);
    await page.keyboard.press("Escape");
    await when(page, "2027-12-26", "10:00");
    const last = await openCal(page, "#bk-rdate-btn", touch);
    assert.deepEqual([last.month, last.focus, last.on], ["December 2027", "2027-12-27", false]);
    await stays(last, NEXT, day("2027-12-31"), PREV);
    await page.keyboard.press("Escape");
    assert.deepEqual(await back24(page), ["2027-12-27", "10:00"]);
    await when(page, "2026-12-29", "10:00");
    const now = await openCal(page, "#bk-date-btn", touch);
    assert.deepEqual([now.month, now.focus, now.first, now.back], ["December 2026", "2026-12-29", "2026-12-28", false]);
    await stays(now, PREV, day("2026-12-27"), day("2026-12-10"), NAME);
    assert.equal(await value(page, "bk-date"), "2026-12-29");
    await press(page, "h1", touch);
    await page.waitForFunction(() => document.getElementById("bk-cal").hidden);
    assert.deepEqual(page.errors, []);
    await close(page);
  });

  if (width < 768) for (const w of [390, 700]) await check(`${engine} ${w}, mouse: a calendar that opens above its field keeps its head in place when the month has fewer or more weeks, so two quick presses in one place go back a month and stay in the calendar, go on two months, and it has room for six weeks from the start, so no month covers its field, and it opens below when six weeks do not fit above`, async () => {
    const page = await open(engine, "/book", { width: w, height: 844, now: LATE_DEC });
    await when(page, "2026-12-31", "10:00");
    const at = () => page.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect(), k = r("#bk-cal"), b = [...document.querySelectorAll("#bk-cal .bk-cal__nav")].map((x) => x.getBoundingClientRect());
      return { head: Math.round(r(".bk-cal__month").top), top: Math.round(k.top), height: Math.round(k.height), gap: Math.round(document.getElementById("bk-cal").parentNode.getBoundingClientRect().top - k.bottom), seen: k.top >= 0 && k.bottom <= innerHeight, back: [b[0].x + b[0].width / 2, b[0].y + b[0].height / 2], on: [b[1].x + b[1].width / 2, b[1].y + b[1].height / 2], rows: document.querySelectorAll("#bk-cal tbody tr").length };
    });
    const up = async (btn) => {
      await page.evaluate((s) => { const f = document.querySelector(s).parentNode.getBoundingClientRect(); scrollTo({ top: scrollY + f.bottom - innerHeight + 60, behavior: "instant" }); }, btn);
      const month = (await openCal(page, btn)).month;
      await page.waitForTimeout(300);
      assert.equal(await page.evaluate((s) => document.querySelector(s).parentNode.classList.contains("is-up"), btn), true, `${btn} opens above`);
      return [month, await at()];
    };
    const month = async () => { const c = await cal(page); return c === "closed" ? c : c.month; };
    const [jan, a] = await up("#bk-rdate-btn");
    assert.deepEqual([jan, a.rows, a.seen, a.gap], ["January 2027", 6, true, 4]);
    await page.mouse.click(...a.back, { clickCount: 2, delay: 20 });
    await page.waitForTimeout(300);
    const b = await at();
    assert.deepEqual([await month(), b.rows, b.head, b.top, b.gap], ["December 2026", 5, a.head, a.top, a.gap]);
    await page.mouse.click(...a.back);
    await page.waitForTimeout(200);
    assert.equal(await month(), "December 2026", "a press on Previous month, which is off");
    for (const want of ["January 2027", "February 2027"]) {
      await page.mouse.click(...a.on);
      assert.deepEqual([await month(), (await at()).head, (await at()).seen, (await at()).gap], [want, a.head, true, 4]);
    }
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.getElementById("bk-cal").hidden);
    assert.deepEqual(await back24(page), ["2027-01-01", "10:00"], "nothing was picked");
    const [dec, c] = await up("#bk-date-btn");
    assert.deepEqual([dec, c.rows, c.seen, c.gap, c.height], ["December 2026", 5, true, 4, a.height]);
    const days = await page.evaluate(() => { const all = [...document.querySelectorAll("#bk-cal .bk-cal__day")].map((x) => x.getBoundingClientRect()); return { sizes: [...new Set(all.map((r) => Math.round(r.height)))], steps: [...new Set(all.slice(7).map((r, i) => Math.round(r.top - all[i].top)))], room: Math.round(document.getElementById("bk-cal").getBoundingClientRect().bottom - all.at(-1).bottom) }; });
    assert.deepEqual([days.sizes, days.steps, days.room >= 48 && days.room <= 60], [[40], [40], true], JSON.stringify(days));
    await page.mouse.click(...c.on);
    const d = await at();
    assert.deepEqual([await month(), d.rows, d.head, d.top, d.seen, d.gap], ["January 2027", 6, c.head, c.top, true, 4]);
    await page.mouse.click(...c.on);
    assert.deepEqual([await month(), (await at()).head, (await at()).gap], ["February 2027", c.head, 4]);
    await page.mouse.click(...c.back);
    await page.mouse.click(...c.back);
    assert.deepEqual([await month(), (await at()).head, (await at()).gap], ["December 2026", c.head, 4]);
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.getElementById("bk-cal").hidden);
    const [again, e] = await up("#bk-date-btn");
    assert.deepEqual([again, e.height, e.gap], [dec, c.height, 4]);
    await page.mouse.click(5, 100);
    await page.waitForFunction(() => document.getElementById("bk-cal").hidden);
    for (const [free, above] of [[c.height - 20, false], [c.height + 12, true]]) {
      await page.setViewportSize({ width: w, height: 844 });
      const low = await page.evaluate((room) => {
        const box = () => document.getElementById("bk-date-btn").parentNode.getBoundingClientRect(), edge = Math.max(parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0, document.querySelector(".site-header").getBoundingClientRect().bottom + 8);
        scrollBy({ top: box().top - edge - room, behavior: "instant" });
        return Math.abs(box().top - edge - room) <= 1 ? box().bottom : 0;
      }, free);
      assert.ok(low, `${free} px free above the field`);
      await page.setViewportSize({ width: w, height: Math.round(low) + 100 });
      await openCal(page, "#bk-date-btn");
      await page.waitForTimeout(300);
      const seen = await page.evaluate(() => { const f = document.getElementById("bk-date-btn").parentNode, k = document.querySelector("#bk-cal .bk-cal__head").getBoundingClientRect(); return [f.classList.contains("is-up"), k.top >= document.querySelector(".site-header").getBoundingClientRect().bottom, k.top > f.getBoundingClientRect().bottom]; });
      assert.deepEqual(seen, [above, true, !above], `${free} px free above the field`);
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => document.getElementById("bk-cal").hidden);
    }
    assert.deepEqual(page.errors, []);
    await close(page);
  });

  await check(`${tag}: after Book the return trip of a ride on December 31 the pickup calendar starts at that day, goes to January and back and stays open, and December 31 is picked again`, async () => {
    const page = await open(engine, "/rates", { width, now: LATE_DEC });
    await page.evaluate((d) => sessionStorage.setItem("nlr-book", JSON.stringify({ v: 1, fields: { trip_type: "one", from_text: "350 5th Ave, New York, NY 10118", from_id: "", to_text: "John F. Kennedy (JFK), Terminal 4", to_id: "jfk-t4", date: d, time: "", passengers: "1", class: "suv" }, stops: 0, return: false, step: "search", ret: { d, t: "14:00" } })), "2026-12-31");
    await page.goto(`${S.base}/book#trip`, { waitUntil: "load" });
    await page.waitForFunction(() => !document.getElementById("bk-cal").hidden);
    const dec = { month: "December 2026", for: "bk-date-btn", focus: "2026-12-31", first: "2026-12-31", stop: "2026-12-31", back: false, on: true };
    assert.deepEqual(await cal(page), dec);
    assert.deepEqual([(await turn(page, 1)).month, await turn(page, -1)], ["January 2027", dec]);
    await page.click('#bk-cal [data-day="2026-12-31"]');
    assert.deepEqual([await cal(page), await value(page, "bk-date"), await page.evaluate(() => document.querySelector('#bk-time option[value="14:00"]').disabled)], ["closed", "2026-12-31", true]);
    assert.deepEqual(page.errors, []);
    await close(page);
  });

  await check(`${tag}: the five hourly pages and By the hour on /book keep their price labels and send no return`, async () => {
    for (const path of ["/book", ...HOURLY]) {
      const page = await open(engine, path, { width });
      if (path === "/book") await page.click('label[for="bk-hour"]');
      assert.deepEqual([await tab(page), await value(page, "bk-rdate"), await value(page, "bk-rtime")], [["bk-hour"], "", ""], path);
      await place(page, "from", MAN);
      await when(page, DATE, "12:40");
      page.asks.length = 0;
      await page.click("#bk-view");
      await page.waitForURL(/\/book/);
      await priced(page);
      const ask = lastAsk(page);
      assert.deepEqual([ask.trip_type, ask.return_date, ask.return_time], ["hour", "", ""], path);
      const cars = await figures(page);
      assert.ok(cars.filter((c) => c.scope).every((c) => c.scope === "for 3 hours"), JSON.stringify(cars));
      assert.deepEqual([(await box(page)).rows, await bar(page)], [[], `${cars[0].fig} total for 3 hours`], path);
      assert.deepEqual(page.errors, [], path);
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
      assert.deepEqual([await tab(page), await value(page, "bk-to"), await value(page, "bk-rdate"), await value(page, "bk-rtime")], [[which], MAN, ...(which === "bk-return" ? [RDATE, "18:00"] : ["", ""])], `${host} ${which}`);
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
