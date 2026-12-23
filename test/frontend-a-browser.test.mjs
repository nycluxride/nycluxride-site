import { readFileSync, existsSync, statSync } from "node:fs";
import { join, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import assert from "node:assert/strict";
import { chromium, webkit, firefox } from "playwright";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".webp": "image/webp", ".avif": "image/avif", ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2", ".svg": "image/svg+xml" };
const AIRPORTS = ["JFK", "Newark", "Teterboro", "LaGuardia"];

let failures = 0;
async function check(name, fn) {
  if (process.env.ENGINE && !name.startsWith(process.env.ENGINE)) return;
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    console.error(`  FAIL ${name}\n       ${String(err.message).split("\n").slice(0, 10).join("\n       ")}`);
  }
}

function resolvePath(urlPath) {
  let clean;
  try {
    clean = decodeURIComponent(urlPath.split("?")[0]).replace(/\/+$/, "") || "/";
  } catch {
    return null;
  }
  for (const c of clean === "/" ? ["index.html"] : [`${clean.slice(1)}.html`, clean.slice(1)]) {
    const full = join(ROOT, c);
    if (existsSync(full) && statSync(full).isFile()) return full;
  }
  return null;
}
const server = createServer((req, res) => {
  const file = resolvePath(req.url);
  if (!file) {
    res.writeHead(404, { "content-type": "text/html; charset=utf-8" });
    res.end(readFileSync(join(ROOT, "404.html")));
    return;
  }
  res.writeHead(200, { "content-type": MIME[extname(file)] || "application/octet-stream" });
  res.end(readFileSync(file));
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const base = `http://127.0.0.1:${server.address().port}`;

const engines = { chromium: await chromium.launch(), webkit: await webkit.launch() };
const zoomed = await firefox.launch({ firefoxUserPrefs: { "ui.textScaleFactor": 200, "browser.display.os-zoom-behavior": 2 } });
const plainFox = await firefox.launch();

async function page(browser, size, path, { touch = true, reducedMotion } = {}) {
  const [width, height] = size.split("x").map(Number);
  const mobile = touch && browser !== zoomed && browser !== plainFox;
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, hasTouch: touch, isMobile: mobile, reducedMotion });
  await ctx.route((u) => !u.href.startsWith(base), (r) => r.fulfill({ status: 204, body: "" }));
  const p = await ctx.newPage();
  await p.goto(base + path, { waitUntil: "load" });
  await p.waitForTimeout(400);
  return p;
}
const sideways = (p) => p.evaluate(() => document.scrollingElement.scrollWidth - document.scrollingElement.clientWidth);
const lineCount = (p, sel) => p.evaluate((sel) => { const r = document.createRange(); r.selectNodeContents(document.querySelector(sel)); return new Set([...r.getClientRects()].filter((x) => x.width > 1).map((x) => Math.round(x.top))).size; }, sel);

for (const [name, size, path] of [["chromium", "844x390", "/locations/manhattan"], ["webkit", "844x390", "/locations/jfk-airport"], ["chromium", "568x320", "/sprinter-van-service-nyc"], ["webkit", "667x375", "/black-car-service-brooklyn"]]) {
  await check(`${name} ${size} ${path}: while the pickup field is not fully on the first landscape screen the action bar shows, and Book focuses pickup`, async () => {
    const p = await page(engines[name], size, path);
    assert.equal(await p.evaluate(() => document.documentElement.classList.contains("bar-on")), true);
    await p.tap(".actionbar__cell--book");
    await p.waitForTimeout(1200);
    assert.equal(await p.evaluate(() => document.activeElement.id), "bk-from");
    await p.context().close();
  });
}

await check("chromium 390x844 /locations/manhattan: portrait keeps the action bar hidden while the form is on screen", async () => {
  const p = await page(engines.chromium, "390x844", "/locations/manhattan");
  assert.equal(await p.evaluate(() => document.documentElement.classList.contains("bar-on")), false);
  await p.context().close();
});

for (const size of ["844x390", "932x430", "667x375"]) {
  await check(`chromium ${size}: the banner photo fills its frame on landscape phones`, async () => {
    const p = await page(engines.chromium, size, "/locations/manhattan");
    const gap = await p.evaluate(() => { const f = document.querySelector(".banner__photo"), a = f.getBoundingClientRect(), b = f.querySelector("picture img").getBoundingClientRect(); return Math.round(Math.max(b.left - a.left, a.right - b.right, 0)); });
    assert.ok(gap <= 2, `gap ${gap}`);
    await p.context().close();
  });
}

for (const [name, size] of [["chromium", "390x844"], ["webkit", "320x568"]]) {
  await check(`${name} ${size} /rates: every airport price names its airport above it and Book sits in the row header`, async () => {
    const p = await page(engines[name], size, "/rates");
    const rows = await p.evaluate(() => [...document.querySelectorAll("#airport-rates tbody tr")].map((tr) => ({ labels: [...tr.querySelectorAll("td.num")].map((td) => getComputedStyle(td, "::before").content.replace(/"/g, "")), book: !!tr.querySelector("th a.lnk--row") })));
    assert.equal(rows.length, 7);
    for (const r of rows) assert.deepEqual(r, { labels: AIRPORTS, book: true });
    await p.context().close();
  });
}

for (const [name, size] of [["chromium", "390x844"], ["webkit", "390x844"], ["chromium", "320x568"], ["webkit", "320x568"]]) {
  await check(`${name} ${size} /rates: every Sprinter airport price names its airport above it with Book in the row header, every hourly cell names its column above it, the head rows of the three tables are hidden and nothing scrolls sideways`, async () => {
    const p = await page(engines[name], size, "/rates");
    const m = await p.evaluate(() => {
      const above = (td) => { const s = getComputedStyle(td, "::before"); return s.display === "block" ? s.content.replace(/"/g, "") : ""; };
      const rows = (sel) => [...document.querySelectorAll(`${sel} tbody tr`)].map((tr) => [...tr.querySelectorAll("td")].map(above));
      return {
        van: rows("#sprinter-airport"),
        book: [...document.querySelectorAll("#sprinter-airport tbody tr")].every((tr) => tr.querySelector("th a.lnk--row") && !tr.querySelector("td a")),
        hour: [...document.querySelectorAll("#hourly table")].map((t) => [...t.querySelectorAll("tbody tr")].map((tr) => [...tr.querySelectorAll("td")].map(above))),
        heads: [...document.querySelectorAll("#sprinter-airport thead tr, #hourly thead tr")].map((tr) => getComputedStyle(tr).display),
        slides: [...document.querySelectorAll(".table-scroll")].filter((s) => s.querySelector("#sprinter-airport") || s.closest("#hourly")).map((s) => s.scrollWidth - s.clientWidth),
      };
    });
    assert.deepEqual(m.van, Array(6).fill(AIRPORTS));
    assert.equal(m.book, true);
    assert.deepEqual(m.hour, [Array(6).fill(["Seats", "Per hour", "Three hours"]), Array(6).fill(["Seats", "Per hour", "Four hours"])]);
    assert.deepEqual([m.heads, m.slides, await sideways(p)], [["none", "none", "none"], [0, 0, 0], 0]);
    await p.context().close();
  });
}

await check("chromium 768x1024 /rates: the airport, Sprinter airport and hourly tables keep their column headers and show no cell labels", async () => {
  const p = await page(engines.chromium, "768x1024", "/rates");
  const m = await p.evaluate(() => ["#airport-rates", "#sprinter-airport", "#hourly table", "#luxury-sprinter"].map((sel) => ({ head: getComputedStyle(document.querySelector(`${sel} thead tr`)).display, label: getComputedStyle(document.querySelector(`${sel} td.num`), "::before").content })));
  assert.deepEqual(m, Array(4).fill({ head: "table-row", label: "none" }));
  await p.context().close();
});

for (const [name, size] of [["chromium", "390x844"], ["webkit", "320x568"]]) {
  await check(`${name} ${size} /fleet: the comparison table drops the Class column for a class line under each vehicle, at most 75 px a vehicle row and two lines per cell`, async () => {
    const p = await page(engines[name], size, "/fleet");
    const m = await p.evaluate(() => {
      const t = document.querySelector("#compare table");
      const lines = [...t.querySelectorAll("td")].map((td) => { const r = document.createRange(); r.selectNodeContents(td); return new Set([...r.getClientRects()].filter((x) => x.width > 1).map((x) => Math.round(x.top))).size; });
      return { h: t.getBoundingClientRect().height, rows: t.querySelectorAll("tbody tr").length, maxLines: Math.max(...lines), classCol: getComputedStyle(t.querySelector("tbody td")).display, classLine: getComputedStyle(t.querySelector(".rate-table__class")).display };
    });
    assert.ok(m.rows === 15 && m.h <= 75 * m.rows, `height ${m.h} for ${m.rows} rows`);
    assert.ok(m.maxLines <= 2, `lines ${m.maxLines}`);
    assert.deepEqual([m.classCol, m.classLine], ["none", "block"]);
    await p.context().close();
  });
}

await check("chromium 1440x900 /fleet: the comparison table keeps the Class column and hides the class line", async () => {
  const p = await page(engines.chromium, "1440x900", "/fleet", { touch: false });
  const m = await p.evaluate(() => { const t = document.querySelector("#compare table"); return [getComputedStyle(t.querySelector("tbody td")).display, getComputedStyle(t.querySelector(".rate-table__class")).display]; });
  assert.deepEqual(m, ["table-cell", "none"]);
  await p.context().close();
});

for (const [name, size] of [["chromium", "280x653"], ["webkit", "280x653"], ["chromium", "320x568"]]) {
  await check(`${name} ${size}: the header wordmark and tagline stay on one line, no sideways scroll, Book a car on one line in the action bar`, async () => {
    const p = await page(engines[name], size, "/about");
    assert.deepEqual([await lineCount(p, ".site-header__name"), await lineCount(p, ".site-header__tag"), await sideways(p)], [1, 1, 0]);
    await p.evaluate(() => scrollTo(0, 900));
    await p.waitForTimeout(500);
    assert.equal(await lineCount(p, ".actionbar__cell--book"), 1);
    await p.context().close();
  });
}

await check("chromium 320x568: the header phone and WhatsApp links are 44 px wide and the email link moves to the menu and footer", async () => {
  const p = await page(engines.chromium, "320x568", "/");
  const widths = await p.evaluate(() => [...document.querySelectorAll(".site-header__lines a")].filter((a) => a.getClientRects().length).map((a) => Math.round(a.getBoundingClientRect().width)));
  assert.deepEqual(widths, [44, 44]);
  assert.ok(await p.isVisible(".site-footer__contact a[href^='mailto:']"));
  await p.context().close();
});

for (const [name, size] of [["chromium", "390x844"], ["webkit", "390x844"]]) {
  await check(`${name} ${size}: footer brand, footer phone and email, the closing panel phone, /contact and /faq fields are 44 px tall on touch`, async () => {
    const p = await page(engines[name], size, "/");
    const small = await p.evaluate(() => [...document.querySelectorAll(".site-footer__brand, .site-footer__contact .tel, .tel--display")].filter((e) => e.getClientRects().length && e.getBoundingClientRect().height < 44).length);
    assert.equal(small, 0);
    await p.goto(base + "/contact", { waitUntil: "load" });
    const contact = await p.evaluate(() => ["f-name", "f-contact", "f-ref"].map((id) => Math.round(document.getElementById(id).getBoundingClientRect().height)));
    await p.goto(base + "/faq", { waitUntil: "load" });
    const faq = await p.evaluate(() => Math.round(document.getElementById("faq-q").getBoundingClientRect().height));
    assert.ok([...contact, faq].every((h) => h >= 44), JSON.stringify({ contact, faq }));
    await p.context().close();
  });
}

for (const [name, size] of [["chromium", "1024x768"], ["webkit", "1180x820"]]) {
  await check(`${name} ${size}: touch tablets get 44 px header links and buttons and keep a 76 px header`, async () => {
    const p = await page(engines[name], size, "/about");
    const m = await p.evaluate(() => ({ small: [...document.querySelectorAll(".site-nav a, .site-header__desk .tel, .site-header__desk .btn")].filter((e) => e.getBoundingClientRect().height < 44).length, header: Math.round(document.querySelector(".site-header").getBoundingClientRect().height) }));
    assert.deepEqual(m, { small: 0, header: 76 });
    await p.context().close();
  });
}

for (const name of ["chromium", "webkit"]) {
  await check(`${name} 768x1024 /rates: the jump links wrap inside the page`, async () => {
    const p = await page(engines[name], "768x1024", "/rates");
    const m = await p.evaluate(() => { const j = document.querySelector('nav[aria-label="On this page"] .jumps'); return j.scrollWidth - j.clientWidth; });
    assert.ok(m <= 1, `overflow ${m}`);
    await p.context().close();
  });
}

for (const size of ["390x844", "360x780"]) {
  await check(`firefox ${size} at 200% text: the homepage has no sideways scroll and the amenities and wait times reflow`, async () => {
    const p = await page(zoomed, size, "/", { touch: false });
    assert.equal(await sideways(p), 0);
    assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector(".home .amen__list")).gridTemplateColumns.split(" ").length), 2);
    await p.context().close();
  });
}

for (const size of ["1440x900", "1024x768"]) {
  await check(`firefox ${size} at 200% text: the header switches to the menu button and the page has no sideways scroll`, async () => {
    const p = await page(zoomed, size, "/rates", { touch: false });
    const m = await p.evaluate(() => ({ nav: getComputedStyle(document.querySelector(".site-nav")).display, menu: getComputedStyle(document.querySelector(".site-header__mobile")).display }));
    assert.deepEqual(m, { nav: "none", menu: "flex" });
    assert.equal(await sideways(p), 0);
    await p.context().close();
  });
}

await check("firefox 1440x900 at 100% text: the desktop nav stays", async () => {
  const p = await page(plainFox, "1440x900", "/rates", { touch: false });
  assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector(".site-nav")).display), "block");
  await p.context().close();
});

for (const size of ["390x844", "1440x900"]) {
  await check(`firefox ${size} with reduced motion: the page is not hidden on load`, async () => {
    const p = await page(plainFox, size, "/about", { touch: false, reducedMotion: "reduce" });
    assert.equal(await p.evaluate(() => getComputedStyle(document.body).animationName), "none");
    await p.context().close();
  });
}

for (const b of [...Object.values(engines), zoomed, plainFox]) await b.close();
server.close();
if (failures) {
  console.error(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log("\nAll frontend-a browser tests passed");
