import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const LIMIT_MS = 16;
const SPOTS = [
  ["/?season-date=20261231", ".hero", 400],
  ["/?season-date=20261231", "#bk-search>.field", 200],
  ["/?season-date=20261231", "body>.actionbar", 800],
  ["/book", "main>.band", 120],
  ["/book", "#bk-search>.field", 120],
  ["/locations/jfk-airport", ".banner", 400],
  ["/locations/jfk-airport", "#bk-search>.field", 200],
];
const nyDate = (days) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + days * 864e5));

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

const freePort = () => new Promise((ok) => { const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const port = await freePort();
const env = { PATH: process.env.PATH, HOME: process.env.HOME, BOOK_MOCK: "true", PAYMENTS_ENABLED: "true", GOOGLE_MOCK: "true", FLIGHT_MOCK: "true" };
const child = spawn(process.execPath, [join(ROOT, "scripts", "serve.mjs"), String(port)], { cwd: ROOT, env, stdio: "ignore" });
process.on("exit", () => child.kill());
const base = `http://127.0.0.1:${port}`;
for (let i = 0; i < 200; i++) {
  try { if ((await fetch(`${base}/robots.txt`)).ok) break; } catch {}
  await new Promise((r) => setTimeout(r, 50));
}
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const size = (w) => (w < 600 ? { viewport: { width: w, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: w, height: 900 } });

async function open(browser, path, options = {}, { lux, until = "load" } = {}) {
  const ctx = await browser.newContext({ reducedMotion: "reduce", locale: "en-US", timezoneId: "America/New_York", ...options });
  await ctx.route((u) => !u.href.startsWith(base), (r) => r.fulfill({ status: 204, body: "" }));
  if (lux) await ctx.route(/\/assets\/lux\.[\w-]+\.js$/, lux);
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  await page.goto(`${base}${path}`, { waitUntil: until, timeout: 60000 });
  return page;
}
const style = (page, sel, prop) => page.evaluate(([s, p]) => getComputedStyle(document.querySelector(s))[p], [sel, prop]);
const root = (page, cls) => page.evaluate((c) => document.documentElement.classList.contains(c), cls);
async function toCars(page) {
  await page.click('label[for="bk-one"]');
  for (const [end, text, pick] of [["from", "jfk t4", "Terminal 4"], ["to", "350 5th Ave, New York, NY 10118", ""]]) {
    await page.click(`#bk-${end}`);
    await page.keyboard.type(text);
    if (pick) await page.locator(`#bk-${end}-list [role=option]`).filter({ hasText: pick }).first().click();
    else await page.keyboard.press("Escape");
  }
  await page.evaluate((day) => { for (const [id, v] of [["bk-date", day], ["bk-time", "12:40"]]) { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event("change", { bubbles: true })); } }, nyDate(3));
  await page.click("#bk-view");
  await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "options" && /\d/.test(document.getElementById("bk-p-suv").textContent));
}

{
  const browser = await chromium.launch();
  for (const lux of [undefined, (r) => r.abort()]) for (const width of [390, 1440]) {
    for (const [path, spot, most] of SPOTS) {
      await check(`${lux ? "RS9" : "RS1"} chromium ${width} ${path.split("?")[0]}${lux ? " when lux.js does not load" : ""}: an element added after ${spot} restyles at most ${most} elements, and at 4x CPU its style and layout take under ${LIMIT_MS} ms at the median of 45 in one of up to three loads`, async () => {
        const seen = [];
        for (let load = 0; load < 3 && !(seen.at(-1) < LIMIT_MS); load++) {
          const page = await open(browser, path, size(width), { lux });
          assert.equal(await root(page, "hdr-ready"), !lux);
          await page.waitForFunction(() => performance.now() > 3500, null, { polling: 250, timeout: 30000 });
          await browser.startTracing(page, { categories: ["devtools.timeline", "blink"] });
          await page.evaluate((s) => { const e = document.createElement("div"); document.querySelector(s).after(e); document.body.offsetHeight; e.remove(); }, spot);
          await page.waitForTimeout(150);
          const trace = JSON.parse((await browser.stopTracing()).toString()).traceEvents;
          const elements = Math.max(...trace.filter((e) => e.name === "UpdateLayoutTree").map((e) => e.args.elementCount || 0));
          const cdp = await page.context().newCDPSession(page);
          await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
          const times = await page.evaluate((s) => {
            const at = document.querySelector(s), out = [];
            for (let i = 0; i < 45; i++) {
              const e = document.createElement("div"), t = performance.now();
              at.after(e);
              document.body.offsetHeight;
              out.push(performance.now() - t);
              e.remove();
              document.body.offsetHeight;
            }
            return out;
          }, spot);
          await page.context().close();
          seen.push(median(times));
          console.log(`  ..   ${lux ? "without lux.js " : ""}${width} ${path} ${spot}: ${elements} elements, ${median(times).toFixed(1)} ms`);
          assert.ok(elements > 1 && elements <= most, `${elements} elements`);
        }
        assert.ok(seen.at(-1) < LIMIT_MS, `${seen.map((x) => x.toFixed(1)).join(", ")} ms`);
      });
    }
  }
  await browser.close();
}

for (const [engine, type] of [["chromium", chromium], ["webkit", webkit]]) {
  const browser = await type.launch();

  await check(`RS2 ${engine} /contact at 375: the action bar leaves while a text field has focus, stays for a link, and comes back when the field loses focus, is hidden or is taken out`, async () => {
    const page = await open(browser, "/contact", { viewport: { width: 375, height: 667 } });
    const bar = () => page.waitForTimeout(100).then(() => style(page, ".actionbar", "visibility"));
    const seen = [];
    for (const step of [
      () => page.focus("#f-message"),
      () => page.evaluate(() => document.activeElement.blur()),
      () => page.focus("#f-message"),
      () => page.focus("main a[href]"),
      () => page.focus("#f-message"),
      () => page.evaluate(() => { document.getElementById("f-message").hidden = true; document.getElementById("f-message").style.display = "none"; }),
      () => page.evaluate(() => { const i = document.createElement("input"); i.id = "tmp"; document.querySelector("main").append(i); i.focus(); }),
      () => page.evaluate(() => document.getElementById("tmp").remove()),
    ]) {
      await step();
      seen.push(await bar());
    }
    assert.deepEqual(seen, ["hidden", "visible", "hidden", "visible", "hidden", "visible", "hidden", "visible"]);
    await page.context().close();
  });

  await check(`RS3 ${engine} /contact at 375 without JavaScript: the bar still leaves while a text field has focus, and an open menu still hides the page behind it`, async () => {
    const page = await open(browser, "/contact", { viewport: { width: 375, height: 667 }, javaScriptEnabled: false });
    await page.focus("#f-message");
    assert.equal(await style(page, ".actionbar", "visibility"), "hidden");
    await page.click("[data-nav-toggle]");
    for (const sel of [".skip", ".site-header>.frame", "main", "footer", ".actionbar"]) assert.equal(await style(page, sel, "visibility"), "hidden", sel);
    assert.equal(await style(page, "#nav-panel", "visibility"), "visible");
    await page.context().close();
  });

  await check(`RS4 ${engine}: under the form the trust row shows on a phone on home, /book and /services, and hides where the lead facts say the same`, async () => {
    const got = {};
    for (const path of ["/", "/book", "/services", "/locations/jfk-airport", "/chauffeur-service-nyc"]) {
      const page = await open(browser, path, { viewport: { width: 390, height: 844 } });
      got[path] = (await style(page, "#bk-assure", "display")) !== "none";
      await page.context().close();
    }
    assert.deepEqual(got, { "/": true, "/book": true, "/services": true, "/locations/jfk-airport": false, "/chauffeur-service-nyc": false });
  });

  await check(`RS5 ${engine} /book at 1440: the page classes follow the form through search, cars, the price pills and back`, async () => {
    const page = await open(browser, "/book", { viewport: { width: 1440, height: 900 } });
    const state = () => page.evaluate(() => {
      const h = document.documentElement.classList, css = (s, p) => getComputedStyle(document.querySelector(s))[p];
      return { js: h.contains("bk-js"), step: h.contains("bk-st"), pills: h.contains("pills-on"), nav: css(".site-nav", "display") !== "none", trust: css(".trust", "display") !== "none", shadow: css(".site-header", "boxShadow") !== "none", desk: css(".site-header__desk", "display") !== "none" };
    });
    const at = { js: true, step: false, pills: false, nav: true, trust: true, shadow: true, desk: false };
    assert.deepEqual(await state(), at);
    await toCars(page);
    const cars = { ...at, step: true, nav: false, trust: false };
    assert.deepEqual(await state(), cars);
    await page.addStyleTag({ content: ".bk-page{padding-bottom:100vh}" });
    await page.evaluate(() => scrollTo({ top: document.getElementById("bk-cards").getBoundingClientRect().bottom + scrollY, behavior: "instant" }));
    await page.waitForFunction(() => document.getElementById("bk-pills").classList.contains("is-on"));
    assert.deepEqual(await state(), { ...cars, pills: true, shadow: false });
    await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
    await page.waitForFunction(() => !document.getElementById("bk-pills").classList.contains("is-on"));
    assert.deepEqual(await state(), cars);
    await page.click("#bk-edit");
    await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "search");
    assert.deepEqual(await state(), at);
    await page.context().close();
  });

  for (const [path, field] of [["/contact", "#f-message"], ["/", "#bk-from"]]) await check(`RS6 ${engine} ${path} at 390 when lux.js does not load: the action bar leaves while a text field has focus, stays for a link and comes back after`, async () => {
    const page = await open(browser, path, { viewport: { width: 390, height: 844 } }, { lux: (r) => r.abort() });
    const seen = [];
    for (const step of [() => {}, () => page.focus(field), () => page.focus("main a[href]"), () => page.focus(field), () => page.evaluate(() => document.activeElement.blur())]) {
      await step();
      await page.waitForTimeout(100);
      seen.push([await style(page, ".actionbar", "visibility"), await style(page, ".actionbar", "translate")]);
    }
    assert.equal(await root(page, "hdr-ready"), false);
    assert.deepEqual(seen, [["visible", "none"], ["hidden", "0px 200%"], ["visible", "none"], ["hidden", "0px 200%"], ["visible", "none"]]);
    await page.context().close();
  });

  await check(`RS7 ${engine} /contact at 390 with a text field in use before lux.js has run: the bar is away from the start, in every frame while lux.js takes over, and comes back after`, async () => {
    let release;
    const held = new Promise((ok) => (release = ok));
    const page = await open(browser, "/contact", { viewport: { width: 390, height: 844 } }, { lux: async (r) => { await held; await r.continue(); }, until: "commit" });
    await page.waitForSelector(".actionbar");
    await page.focus("#f-message");
    await page.evaluate(() => { window.__bar = []; const f = () => { __bar.push(getComputedStyle(document.querySelector(".actionbar")).visibility); requestAnimationFrame(f); }; requestAnimationFrame(f); });
    await page.waitForFunction(() => window.__bar.length > 5);
    assert.equal(await root(page, "hdr-ready"), false);
    release();
    await page.waitForFunction(() => document.documentElement.classList.contains("hdr-ready"));
    await page.waitForTimeout(200);
    assert.deepEqual(await page.evaluate(() => [...new Set(window.__bar)]), ["hidden"]);
    assert.equal(await root(page, "is-typing"), true);
    await page.evaluate(() => document.activeElement.blur());
    await page.waitForTimeout(100);
    assert.equal(await style(page, ".actionbar", "visibility"), "visible");
    await page.context().close();
  });

  for (const lux of [undefined, (r) => r.abort()]) await check(`RS8 ${engine} /book at 390 ${lux ? "when lux.js does not load" : "with every script"}: the price bar comes in with the site's own 200 ms animation on the step to the cars`, async () => {
    const page = await open(browser, "/book", { viewport: { width: 390, height: 844 }, reducedMotion: "no-preference" }, { lux });
    await page.evaluate(() => { window.__in = new Set(); const f = () => { for (const a of document.getAnimations()) if (a.effect?.pseudoElement === "::view-transition-new(bk-bar)") __in.add([a.animationName, a.effect.getTiming().duration, a.effect.getTiming().delay].join(" ")); requestAnimationFrame(f); }; requestAnimationFrame(f); });
    await toCars(page);
    await page.waitForTimeout(600);
    assert.equal(await root(page, "hdr-ready"), !lux);
    assert.deepEqual(await page.evaluate(() => [...window.__in]), ["vt-in 200 0"]);
    await page.context().close();
  });

  await browser.close();
}

child.kill();
console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
