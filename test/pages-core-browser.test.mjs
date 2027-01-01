import { readFileSync, existsSync, statSync } from "node:fs";
import { join, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import assert from "node:assert/strict";
import { chromium, webkit, firefox } from "playwright";
import { CLASSES } from "../api/_rates.mjs";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".webp": "image/webp", ".avif": "image/avif", ".png": "image/png", ".ico": "image/x-icon", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const SPACING = "*{line-height:1.5 !important;letter-spacing:.12em !important;word-spacing:.16em !important}p{margin-bottom:2em !important}";

let failures = 0;
async function check(name, fn) {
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

const CARDS = () => {
  const range = document.createRange();
  const lines = (rects) => [...rects].filter((q) => q.width > 0.5).map((q) => (q.top + q.bottom) / 2).sort((a, b) => a - b).filter((y, i, a) => !i || y - a[i - 1] > 6).length;
  return [...document.querySelectorAll("main .slide")].map((card) => {
    const r = card.getBoundingClientRect(), cs = getComputedStyle(card);
    const left = r.left + parseFloat(cs.borderLeftWidth), right = r.right - parseFloat(cs.borderRightWidth);
    const cut = [];
    const walk = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (!n.data.trim()) continue;
      range.selectNodeContents(n);
      for (const q of range.getClientRects()) if (q.width > 0.5 && (q.right > right + 0.5 || q.left < left - 0.5)) cut.push(`"${n.data.trim()}" by ${Math.max(q.right - right, left - q.left).toFixed(1)}px`);
    }
    const up = card.querySelector(".chips .nowrap")?.previousSibling;
    if (!up || up.nodeType !== Node.TEXT_NODE) return { id: card.id, cut, upTo: null };
    range.selectNodeContents(up);
    return { id: card.id, cut, upTo: [up.data.trim(), lines(range.getClientRects())] };
  });
};

const TABLES = ["/rates", "/fleet", "/locations/jfk-airport", "/locations/laguardia-airport", "/black-car-service-brooklyn"];
async function sweep(engine, browser) {
  for (const width of [320, 360, 600]) {
    for (const spaced of [false, true]) {
      const ctx = await browser.newContext({ viewport: { width, height: 800 }, deviceScaleFactor: 2, reducedMotion: "reduce", ...(width < 600 && engine !== "firefox" ? { isMobile: true, hasTouch: true } : {}) });
      await ctx.route((u) => !u.href.startsWith(base), (r) => r.fulfill({ status: 204, body: "" }));
      const p = await ctx.newPage();
      await p.goto(base + "/", { waitUntil: "load" });
      if (spaced) await p.addStyleTag({ content: SPACING });
      await p.evaluate(() => document.fonts.ready);
      await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const cards = await p.evaluate(CARDS);
      const wide = [];
      for (const path of TABLES) {
        await p.goto(base + path, { waitUntil: "load" });
        if (spaced) await p.addStyleTag({ content: SPACING });
        await p.evaluate(() => document.fonts.ready);
        const [over, bar] = await p.evaluate(() => [document.documentElement.scrollWidth - document.documentElement.clientWidth, Math.round(document.querySelector(".actionbar").getBoundingClientRect().width)]);
        if (over > 0 || bar > width) wide.push(`${path}: the page scrolls ${over}px sideways and the action bar is ${bar}px wide`);
      }
      await ctx.close();
      const at = `${engine} ${width}px${spaced ? " with the WCAG 1.4.12 text spacing" : ""}`;
      await check(`${at}: each of the ${Object.keys(CLASSES).length} class cards shows "Up to" before its seat count`, () => assert.deepEqual(cards.map((c) => c.upTo && c.upTo[0]), Object.keys(CLASSES).map(() => "Up to")));
      await check(`${at}: "Up to" sits on one line in every class card`, () => assert.deepEqual(cards.filter((c) => c.upTo && c.upTo[1] !== 1).map((c) => [c.id, c.upTo[1]]), []));
      await check(`${at}: no text in the class cards runs past the card edge`, () => assert.deepEqual(cards.filter((c) => c.cut.length).map((c) => [c.id, ...c.cut]), []));
      await check(`${at}: the rate tables scroll inside their frames, so ${TABLES.join(", ")} never scroll sideways and the action bar keeps the window width`, () => assert.deepEqual(wide, []));
    }
  }
}

const MAP = () => {
  const svg = document.querySelector(".citymap svg");
  const pin = svg && svg.querySelector("a.cm-pin[aria-current]");
  if (!pin) return null;
  const at = (el, x, y) => { const q = svg.createSVGPoint(); q.x = x; q.y = y; const r = q.matrixTransform(el.getCTM()); return [r.x, r.y]; };
  const glyphs = (t) => [...Array(t.getNumberOfChars()).keys()].filter((i) => t.textContent[i].trim()).map((i) => { const b = t.getExtentOfChar(i); return [at(t, b.x, b.y), at(t, b.x + b.width, b.y), at(t, b.x + b.width, b.y + b.height), at(t, b.x, b.y + b.height)]; });
  const axes = (q) => q.map((a, i) => { const b = q[(i + 1) % 4]; return [a[1] - b[1], b[0] - a[0]]; });
  const span = (q, u) => { const v = q.map((a) => a[0] * u[0] + a[1] * u[1]); return [Math.min(...v), Math.max(...v)]; };
  const meet = (p, q) => [...axes(p), ...axes(q)].every((u) => { const [a, b] = span(p, u), [c, d] = span(q, u); return Math.min(b, d) > Math.max(a, c); });
  const inside = (q, [x, y]) => { const s = q.map((a, i) => { const b = q[(i + 1) % 4]; return Math.sign((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])); }); return s.every((v) => v >= 0) || s.every((v) => v <= 0); };
  const near = (q, [x, y], r) => inside(q, [x, y]) || q.some((a, i) => { const b = q[(i + 1) % 4], dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy))); return Math.hypot(a[0] + t * dx - x, a[1] + t * dy - y) < r; });
  const c = pin.querySelector("circle"), cx = c.cx.baseVal.value, cy = c.cy.baseVal.value, ctr = at(c, cx, cy), rim = at(c, cx + c.r.baseVal.value + parseFloat(getComputedStyle(c).strokeWidth) / 2, cy), r = Math.hypot(rim[0] - ctr[0], rim[1] - ctr[1]);
  const man = [...svg.querySelectorAll("text")].find((t) => t.textContent.trim() === "Manhattan"), label = pin.querySelector("text");
  const gm = glyphs(man), gl = glyphs(label);
  const names = [...svg.querySelectorAll("text")].filter((t) => t.checkVisibility()).map((t) => [t.textContent.trim().replace(/\s+/g, " "), glyphs(t)]);
  const pairs = names.flatMap(([a, ga], i) => names.slice(i + 1).filter(([, gb]) => ga.some((x) => gb.some((y) => meet(x, y)))).map(([b]) => `${a} touches ${b}`));
  return [gm.some((a) => gl.some((b) => meet(a, b))), gm.some((a) => near(a, ctr, r)), gl.some((a) => near(a, ctr, r)), pairs.join(", ")];
};
const AREA_MAPS = ["manhattan", "brooklyn", "queens", "bronx", "staten-island", "soho", "financial-district", "upper-east-side", "upper-west-side", "long-island-city", "midtown-manhattan", "jfk-airport", "laguardia-airport", "newark-airport"];
async function maps(engine, browser) {
  for (const width of [320, 390, 768, 1024, 1440, 1920]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
    await ctx.route((u) => !u.href.startsWith(base), (r) => r.fulfill({ status: 204, body: "" }));
    const bad = [];
    for (const slug of AREA_MAPS) {
      const p = await ctx.newPage();
      await p.goto(`${base}/locations/${slug}`, { waitUntil: "load" });
      await p.evaluate(() => document.fonts.ready);
      const m = await p.evaluate(MAP);
      if (m && m.some(Boolean)) bad.push(`${slug}: ${["Manhattan touches the area name", "Manhattan runs into the pin", "the area name runs into the pin", m[3]].filter((_, i) => m[i]).join(", ")}`);
      await p.close();
    }
    await ctx.close();
    await check(`${engine} ${width}px: on every area map the borough name Manhattan, the page's own pin and its label keep clear of one another, and no two names on the map touch`, () => assert.deepEqual(bad, []));
  }
}

const MAP_PAGES = ["/locations", "/contact", "/locations/manhattan"];
async function mapFocus(engine, browser) {
  for (const [width, height] of [[640, 400], [1440, 900]]) {
    const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce" });
    await ctx.route((u) => !u.href.startsWith(base), (r) => r.fulfill({ status: 204, body: "" }));
    const p = await ctx.newPage();
    const hidden = [];
    for (const path of MAP_PAGES) {
      await p.goto(base + path, { waitUntil: "load" });
      const n = await p.evaluate(() => {
        const links = [...document.querySelectorAll(".citymap svg a[href]")];
        const before = [...document.querySelectorAll("a[href],button,input,select,textarea,summary,[tabindex]")].filter((e) => e.tabIndex >= 0 && e.compareDocumentPosition(links[0]) & Node.DOCUMENT_POSITION_FOLLOWING);
        before.reverse().find((e) => (e.focus({ preventScroll: true }), document.activeElement === e));
        scrollTo(0, 0);
        return links.length;
      });
      for (let i = 0; i < n; i++) {
        await p.keyboard.press(engine === "webkit" ? "Alt+Tab" : "Tab");
        const miss = await p.evaluate((i) => new Promise((done) => requestAnimationFrame(() => {
          const a = document.querySelectorAll(".citymap svg a[href]")[i], e = document.activeElement;
          if (a !== e) return done(`Tab ${i + 1} went to ${e.getAttribute("aria-label") || e.textContent.trim().slice(0, 40) || e.tagName}`);
          const r = a.getBoundingClientRect(), bar = document.querySelector(".actionbar"), b = bar.getBoundingClientRect();
          const name = a.getAttribute("aria-label") || a.textContent.trim();
          const under = getComputedStyle(bar).visibility !== "hidden" && b.height > 0 && b.top < innerHeight && r.top >= b.top;
          done(r.top >= innerHeight ? `${name} is below the window` : r.bottom <= 0 ? `${name} is above the window` : under ? `${name} is under the action bar` : null);
        })), i);
        if (miss) hidden.push(`${path}: ${miss}`);
      }
    }
    await ctx.close();
    await check(`${engine} ${width}x${height}: Tab scrolls each city map link on ${MAP_PAGES.join(", ")} into view, clear of the action bar`, () => assert.deepEqual(hidden, []));
  }
}

async function fleetTabs(engine, browser) {
  const under = [];
  for (const [width, height] of [[320, 640], [390, 844], [600, 900], [767, 900], [1280, 800]]) {
    const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce" });
    await ctx.route((u) => !u.href.startsWith(base), (r) => r.fulfill({ status: 204, body: "" }));
    const p = await ctx.newPage();
    await p.goto(base + "/fleet", { waitUntil: "load" });
    await p.evaluate(() => document.fonts.ready);
    await p.evaluate(() => document.querySelector(".jumps--tabs").scrollIntoView({ block: "center" }));
    await p.click('.jumps--tabs a[href="#business-suv"]');
    await p.waitForFunction(() => location.hash === "#business-suv");
    await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const hid = await p.evaluate(() => { const h = document.querySelector(".site-header").getBoundingClientRect().bottom; return [...document.querySelectorAll(".jumps--tabs a")].filter((a) => a.getBoundingClientRect().top < h - 0.5).map((a) => a.textContent.trim()); });
    if (hid.length) under.push(`${width}x${height}: ${hid.join(", ")}`);
    await ctx.close();
  }
  await check(`${engine}: after a tap on a /fleet class tab every tab stays below the sticky header, 320 to 1280 wide`, () => assert.deepEqual(under, []));
}

async function spacedHeader(engine, browser) {
  const under = [];
  for (const [width, height] of [[1280, 800], [1024, 768]]) {
    const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce" });
    await ctx.route((u) => !u.href.startsWith(base), (r) => r.fulfill({ status: 204, body: "" }));
    const p = await ctx.newPage();
    await p.goto(base + "/faq", { waitUntil: "load" });
    await p.addStyleTag({ content: SPACING });
    await p.evaluate(() => document.fonts.ready);
    await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await p.waitForTimeout(100);
    for (const id of ["q-hourly-service", "q-flight-delay", "q-tolls-and-gratuity"]) {
      const [top, bottom] = await p.evaluate((i) => { const e = document.getElementById(i); e.scrollIntoView(); return [e.getBoundingClientRect().top, document.querySelector(".site-header").getBoundingClientRect().bottom]; }, id);
      if (top < bottom - 0.5) under.push(`${width}x${height} #${id}: ${Math.round(top)} under a header that ends at ${Math.round(bottom)}`);
    }
    await ctx.close();
  }
  await check(`${engine}: with the WCAG 1.4.12 text spacing an FAQ answer scrolled into view lands below the taller header at 1280 and 1024`, () => assert.deepEqual(under, []));
}

async function focusRows(engine, browser) {
  const covered = [];
  for (const [width, height] of [[390, 844], [683, 384]]) {
    const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce" });
    await ctx.route((u) => !u.href.startsWith(base), (r) => r.fulfill({ status: 204, body: "" }));
    const p = await ctx.newPage();
    for (const path of ["/faq", "/rates", "/locations/jfk-airport"]) {
      await p.goto(base + path, { waitUntil: "load" });
      await p.evaluate(() => document.fonts.ready);
      const n = await p.evaluate(() => {
        const rows = [...document.querySelectorAll("main :is(summary,a.ledger__row)")].filter((e) => e.getClientRects().length);
        const all = [...document.querySelectorAll("a[href],button,input,select,textarea,summary,[tabindex]")].filter((e) => e.tabIndex >= 0 && e.getClientRects().length);
        const i = all.indexOf(rows[0]);
        all[i - 1].focus({ preventScroll: true });
        scrollTo(0, 0);
        return all.indexOf(rows.at(-1)) - i + 1;
      });
      for (let i = 0; i < n; i++) {
        await p.keyboard.press(engine === "webkit" ? "Alt+Tab" : "Tab");
        const miss = await p.evaluate(() => new Promise((done) => requestAnimationFrame(() => {
          const e = document.activeElement;
          if (!e.matches("main :is(summary,a.ledger__row)")) return done(null);
          const r = e.getBoundingClientRect(), bar = document.querySelector(".actionbar"), b = bar.getBoundingClientRect();
          const top = Math.max(0, document.querySelector(".site-header").getBoundingClientRect().bottom);
          const end = getComputedStyle(bar).visibility !== "hidden" && b.height > 0 ? Math.min(innerHeight, b.top) : innerHeight;
          done(r.top < top - 0.5 || r.bottom > end + 0.5 ? `${e.textContent.trim().slice(0, 30)} at ${Math.round(r.top)} to ${Math.round(r.bottom)}, clear from ${Math.round(top)} to ${Math.round(end)}` : null);
        })));
        if (miss) covered.push(`${width}x${height} ${path}: ${miss}`);
      }
    }
    await ctx.close();
  }
  await check(`${engine}: Tab brings each question and fare row of /faq, /rates and /locations/jfk-airport fully between the header and the action bar at 390x844 and 683x384`, () => assert.deepEqual(covered, []));
}

async function noJsMenu(engine, browser) {
  const behind = [];
  for (const [width, height] of [[390, 844], [320, 640]]) {
    const ctx = await browser.newContext({ viewport: { width, height }, javaScriptEnabled: false, reducedMotion: "reduce" });
    await ctx.route((u) => !u.href.startsWith(base), (r) => r.fulfill({ status: 204, body: "" }));
    const p = await ctx.newPage();
    await p.goto(base + "/about", { waitUntil: "load" });
    await p.click("[data-nav-toggle]");
    await p.waitForFunction(() => document.getElementById("nav-panel").matches(":popover-open"));
    for (let i = 0; i < 30; i++) {
      await p.keyboard.press(engine === "webkit" ? "Alt+Tab" : "Tab");
      const at = await p.evaluate(() => { const e = document.activeElement; return !e || e === document.body || document.getElementById("nav-panel").contains(e) ? null : (e.textContent.trim() || e.tagName).slice(0, 30); });
      if (at) behind.push(`${width}x${height} Tab ${i + 1}: ${at}`);
    }
    await ctx.close();
  }
  await check(`${engine}: without JavaScript, Tab stays in the open full screen menu at 390x844 and 320x640 and never lands on the page behind it`, () => assert.deepEqual(behind, []));
}

async function rateGaps(engine, browser) {
  const tight = [];
  for (const width of [320, 360, 390]) {
    const ctx = await browser.newContext({ viewport: { width, height: 800 }, reducedMotion: "reduce" });
    await ctx.route((u) => !u.href.startsWith(base), (r) => r.fulfill({ status: 204, body: "" }));
    const p = await ctx.newPage();
    await p.goto(base + "/rates", { waitUntil: "load" });
    await p.evaluate(() => document.fonts.ready);
    const gaps = await p.evaluate(() => [...document.querySelectorAll("#airport-rates tbody tr")].flatMap((tr) => {
      const range = document.createRange();
      const figs = [...tr.cells].filter((c) => c.getClientRects().length).map((c) => [...c.childNodes].find((n) => n.textContent.includes("$"))).filter(Boolean).map((n) => {
        range.selectNodeContents(n);
        const b = range.getBoundingClientRect();
        return { l: b.left, r: b.right, t: b.top, text: n.textContent.trim() };
      });
      return figs.slice(1).map((f, i) => [f.l - figs[i].r, Math.abs(f.t - figs[i].t), figs[i].text, f.text]);
    }));
    for (const [gap, rise, a, b] of gaps) if (rise < 4 && gap < 8) tight.push(`${width}px: ${a} and ${b} are ${gap.toFixed(1)}px apart`);
    await ctx.close();
  }
  await check(`${engine}: at 320, 360 and 390 no two prices in a row of the airport table on /rates are closer than 8px`, () => assert.deepEqual(tight, []));
}

const COMMA_STARTS = () => {
  const g = document.createRange(), bad = [], boxes = new Map();
  const at = (t, i) => (g.setStart(t, i), g.setEnd(t, i + 1), g.getBoundingClientRect());
  const box = (e) => {
    if (!boxes.has(e)) boxes.set(e, /^(inline|contents)/.test(getComputedStyle(e).display) && e.parentElement ? box(e.parentElement) : e);
    return boxes.get(e);
  };
  const walk = document.createTreeWalker(document.querySelector("main"), NodeFilter.SHOW_TEXT);
  let last = null;
  for (let t = walk.nextNode(); t; t = walk.nextNode()) {
    if (t.parentElement.closest(".sr-only")) continue;
    const b = box(t.parentElement);
    for (const m of t.data.matchAll(/[,.;:]/g)) {
      const c = at(t, m.index);
      if (!c.width) continue;
      const head = t.data.slice(0, m.index).search(/\S\s*$/);
      const before = head < 0 ? last : { r: at(t, head), b, text: t.data.slice(Math.max(0, head - 23), head + 1) };
      if (before && before.b === b && before.r.width && c.top >= before.r.bottom - 2) bad.push(`${before.text}${t.data.slice(m.index, m.index + 12)}`);
    }
    const end = t.data.search(/\S\s*$/);
    if (end >= 0) {
      const r = at(t, end);
      if (r.width) last = { r, b, text: t.data.slice(Math.max(0, end - 23), end + 1) };
    }
  }
  return bad;
};
const SPLIT_WORDS = (sel) => {
  const g = document.createRange(), bad = [];
  for (const el of document.querySelectorAll(sel)) {
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let t = walk.nextNode(); t; t = walk.nextNode()) {
      for (const m of t.data.matchAll(/[^\s-]+-?/g)) {
        const tops = new Set();
        for (let i = 0; i < m[0].length; i++) {
          g.setStart(t, m.index + i);
          g.setEnd(t, m.index + i + 1);
          const q = g.getBoundingClientRect();
          if (q.width) tops.add(Math.round(q.top));
        }
        if (tops.size > 1) bad.push(`${el.textContent.trim()}: ${m[0]}`);
      }
    }
  }
  return bad;
};
async function deviceFixes(engine, browser) {
  const phone = (width, height) => browser.newContext({ viewport: { width, height }, reducedMotion: "reduce", ...(engine !== "firefox" ? { isMobile: true, hasTouch: true } : {}) });
  const go = async (ctx, path) => {
    await ctx.route((u) => !u.href.startsWith(base), (r) => r.fulfill({ status: 204, body: "" }));
    const p = await ctx.newPage();
    await p.goto(base + path, { waitUntil: "load" });
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(300);
    return p;
  };
  {
    const ctx = await phone(393, 659);
    await check(`${engine} 393x659: the fixed prices by class link on the JFK page opens /rates at the Airport transfers section, not at the top`, async () => {
      const p = await go(ctx, "/locations/jfk-airport");
      await Promise.all([p.waitForURL(/\/rates#/), p.evaluate(() => [...document.querySelectorAll("main a")].find((a) => a.textContent.trim() === "fixed prices by class").click())]);
      await p.waitForTimeout(600);
      const at = await p.evaluate(() => { const h = document.getElementById("airport-h").getBoundingClientRect(); return [location.hash, Math.round(scrollY), h.top >= 0 && h.bottom <= innerHeight]; });
      assert.ok(at[0] === "#airport" && at[1] > 0 && at[2], JSON.stringify(at));
    });
    await ctx.close();
  }
  for (const [path, width, height] of [["/rates", 393, 552], ["/contact", 320, 444]]) {
    const ctx = await phone(width, height);
    const p = await go(ctx, path);
    const state = () => p.evaluate(() => { const b = document.querySelector("main .btn:not(.btn--ghost)").getBoundingClientRect(), bar = document.querySelector(".actionbar").getBoundingClientRect(); return { covered: b.bottom > bar.top && b.top < bar.top, clear: b.bottom <= bar.top, on: document.documentElement.classList.contains("pri-in"), cell: getComputedStyle(document.querySelector(".actionbar__cell--book")).backgroundColor }; });
    const load = await state();
    await p.evaluate(() => scrollBy(0, 40));
    await p.waitForTimeout(400);
    const moved = await state();
    await check(`${engine} ${width}x${height} ${path}: while the page's main button is partly under the bar at load the bar's Book a car stays gold, and it turns white only once the page button is fully in view`, () => {
      assert.deepEqual([load.covered, load.on], [true, false], JSON.stringify(load));
      assert.equal(load.cell, "rgb(201, 162, 39)");
      assert.deepEqual([moved.clear, moved.on], [true, true], JSON.stringify(moved));
    });
    await ctx.close();
  }
  for (const width of [320, 344, 375, 393]) {
    const ctx = await phone(width, 800);
    const p = await go(ctx, "/family-airport-transportation-nyc");
    const split = await p.evaluate(() => {
      const g = document.createRange(), bad = [];
      for (const td of document.querySelectorAll("table.rate-table--text td:last-child")) {
        const walk = document.createTreeWalker(td, NodeFilter.SHOW_TEXT);
        for (let t = walk.nextNode(); t; t = walk.nextNode()) for (const m of t.data.matchAll(/\d+ (?:large|small)/g)) {
          const tops = new Set();
          for (let i = 0; i < m[0].length; i++) {
            g.setStart(t, m.index + i);
            g.setEnd(t, m.index + i + 1);
            const q = g.getBoundingClientRect();
            if (q.width) tops.add(Math.round(q.top));
          }
          if (tops.size > 1) bad.push(`${td.textContent.trim()}: ${m[0]}`);
        }
      }
      return bad;
    });
    await check(`${engine} ${width}px: on the family page each bag count of the cars table stays on one line`, () => assert.deepEqual(split, []));
    await ctx.close();
  }
  for (const width of [280, 320, 344, 360, 375, 390]) {
    const ctx = await phone(width, 800);
    const bad = [];
    for (const path of ["/rates", "/card-authorization", "/privacy-policy"]) {
      const p = await go(ctx, path);
      bad.push(...(await p.evaluate(COMMA_STARTS)).map((x) => `${path}: ${x}`));
      if (path === "/privacy-policy") bad.push(...(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth > 0 ? ["the privacy policy scrolls sideways"] : [])));
      await p.close();
    }
    await check(`${engine} ${width}px: no line starts with a comma or a full stop on /rates, /card-authorization and /privacy-policy, where the Child seats fact, the fraud report address and the two opt-out links end in one`, () => assert.deepEqual(bad, []));
    await ctx.close();
  }
  for (const [path, width, ...heights] of [["/private-jet-car-service-nyc", 1180, 820, 965], ["/locations/jfk-airport", 1100, 900, 965], ["/private-jet-car-service-nyc", 1199, 900, 965], ["/private-jet-car-service-nyc", 1280, 900, 965], ["/hotel-car-service-nyc", 1024, 800, 965], ["/car-service-with-car-seat-nyc", 1024, 900, 965]]) for (const height of heights) {
    const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce" });
    const p = await go(ctx, path);
    const r = await p.evaluate(async () => {
      const a = document.querySelector(".grid12 > .rail");
      scrollTo(0, a.getBoundingClientRect().top + scrollY + 400);
      await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
      const b = a.getBoundingClientRect(), over = a.scrollHeight - a.clientHeight;
      a.scrollTop = a.scrollHeight;
      await new Promise((ok) => requestAnimationFrame(ok));
      const last = [...a.querySelectorAll("a, button")].filter((e) => e.getClientRects().length).pop().getBoundingClientRect();
      return { stuck: getComputedStyle(a).position === "sticky" && Math.abs(b.top - parseFloat(getComputedStyle(a).insetBlockStart)) < 1, bottom: Math.round(b.bottom), last: Math.round(last.bottom), vh: innerHeight, at: getComputedStyle(a).position, over, foot: Math.round(b.bottom - last.bottom) };
    });
    if (height <= 964) {
      await check(`${engine} ${width}x${height} ${path}: the Before you book card scrolls with the page, whole, with its last link inside it and nothing to scroll in it`, () => assert.ok(r.at === "static" && r.over <= 0 && r.foot >= 8, JSON.stringify(r)));
      await ctx.close();
      continue;
    }
    await check(`${engine} ${width}x${height} ${path}: the sticky Before you book card ends at least 8 px above the bottom of the screen and scrolls inside itself to its last link`, () => {
      assert.ok(r.stuck && r.bottom <= r.vh - 8 && r.last <= r.vh - 8, JSON.stringify(r));
    });
    await ctx.close();
  }
  {
    const ctx = await phone(280, 700);
    const p = await go(ctx, "/fleet");
    const broken = await p.evaluate(`(${SPLIT_WORDS})("h3.fleet-card__name")`);
    const out = await p.evaluate(() => [...document.querySelectorAll(".fleet-card")].filter((c) => { const r = c.getBoundingClientRect(); return [...c.querySelectorAll("*")].some((e) => { const q = e.getBoundingClientRect(); return q.width && (q.right > r.right + 0.5 || q.left < r.left - 0.5); }); }).map((c) => c.id));
    await check(`${engine} 280px: on /fleet no car name breaks inside a word and nothing runs out of its card`, () => assert.deepEqual([broken, out], [[], []]));
    await ctx.close();
  }
  for (const width of [480, 500, 519]) {
    const ctx = await browser.newContext({ viewport: { width, height: 800 }, reducedMotion: "reduce" });
    const p = await go(ctx, "/rates");
    const over = await p.evaluate(() => { const s = document.getElementById("airport-rates").closest(".table-scroll"); return s.scrollWidth - s.clientWidth; });
    await check(`${engine} ${width}px: the airport price table on /rates fits its frame without a sideways scroll`, () => assert.ok(over <= 0, `${over}px`));
    await ctx.close();
  }
  for (const width of [280, 300, 320]) {
    const ctx = await phone(width, 800);
    const p = await go(ctx, "/rates");
    const fit = await p.evaluate(() => { const t = document.getElementById("sprinter-airport"), s = t.closest(".table-scroll"), b = s.getBoundingClientRect(); return { over: s.scrollWidth - s.clientWidth, out: Math.round(t.getBoundingClientRect().right - b.right + parseFloat(getComputedStyle(s).paddingRight)) }; });
    await check(`${engine} ${width}px: the Sprinter airport table on /rates fits its frame without a sideways scroll`, () => assert.ok(fit.over <= 0 && fit.out <= 0, JSON.stringify(fit)));
    await ctx.close();
  }
}

const GOLD_100 = "rgb(246, 239, 223)", GOLD_650 = "rgb(168, 133, 28)", GOLD_700 = "rgb(133, 104, 35)", MUTED = "rgb(110, 110, 115)", EDGE = "rgb(230, 223, 210)", WHITE = "rgb(255, 255, 255)";
const STRIPS = ["/404-page-that-is-not-there", "/about", "/contact", "/corporate-car-service-nyc", "/faq", "/fleet", "/rates", "/schedule"];
const WHATSAPP = "https://wa.me/16467750556";
async function pageParts(engine, browser) {
  const view = async (width, height, path, extra = {}) => {
    const { spaced, ...options } = extra;
    const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce", ...(width < 600 && engine !== "firefox" ? { isMobile: true, hasTouch: true } : {}), ...options });
    await ctx.route((u) => !u.href.startsWith(base), (r) => r.fulfill({ status: 204, body: "" }));
    const p = await ctx.newPage();
    p.wrong = [];
    p.on("pageerror", (e) => p.wrong.push(e.message));
    await p.goto(base + path, { waitUntil: "load" });
    if (spaced) await p.addStyleTag({ content: SPACING });
    await p.waitForTimeout(options.javaScriptEnabled === false ? 400 : 300);
    return p;
  };
  const settle = (p) => p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  for (const width of [390, 320]) {
    const got = [];
    for (const path of STRIPS) {
      const p = await view(width, 844, path);
      got.push([path, ...(await p.evaluate(() => { const b = document.querySelector("main > .banner"), f = b.querySelector(".banner__photo").getBoundingClientRect(); return [Math.round(f.height), f.height / f.width, document.documentElement.scrollWidth - document.documentElement.clientWidth, b.classList.contains("banner--book")]; }))]);
      await p.context().close();
    }
    await check(`${engine} ${width}px: the ${STRIPS.length} pages that open on a photo and no form show it as a short strip, at most half as tall as it is wide, with no sideways scroll`, () => {
      assert.deepEqual(got.filter(([, h, ratio, wide, book]) => h < 60 || ratio > 0.5 || wide || book), []);
      if (width === 390) assert.ok(got.every(([, h]) => h <= 168), JSON.stringify(got));
    });
  }
  {
    const p = await view(390, 844, "/rates");
    const s = await p.evaluate(() => { const bar = document.querySelector(".actionbar").getBoundingClientRect().top, b = (s) => document.querySelector(s).getBoundingClientRect(); return { bar, lede: b(".banner .lede").bottom, btn: b(".banner .btn").bottom, chips: [...document.querySelectorAll(".jumps a")].map((a) => a.getBoundingClientRect().bottom), said: document.querySelector(".banner .lede").textContent }; });
    await check(`${engine} 390x844 /rates: the lowest airport price, Book a car and all six jump chips are above the action bar on the first screen`, () => {
      assert.match(s.said, /^Airport rides from \$[\d,.]+, with tolls and fees included\./);
      assert.equal(s.chips.length, 6);
      assert.ok([s.lede, s.btn, ...s.chips].every((y) => y > 0 && y <= s.bar), JSON.stringify(s));
    });
    await p.context().close();
  }
  for (const width of [390, 1440]) {
    const p = await view(width, 900, "/fleet");
    const line = () => p.evaluate(() => { const n = document.getElementById("fits-n"), s = getComputedStyle(n), a = n.querySelector("a"), q = document.querySelector("#fleet-all .fits").getBoundingClientRect(); return { text: n.textContent, live: [n.getAttribute("role"), s.display, s.position], h: n.getBoundingClientRect().height, link: a && [a.getAttribute("href"), a.textContent, getComputedStyle(a).color, getComputedStyle(a).whiteSpace], at: Math.round(q.top + scrollY) }; });
    await check(`${engine} ${width}px /fleet: one line under Who is traveling counts the vehicles that fit, 15, 11, 5 and 3, with a link to the Sprinters once only they do, empties for All, and is a live region before its first words that never moves the chips`, async () => {
      const load = await line();
      const got = [];
      for (const [value, words] of [["3", "1 to 3"], ["6", "4 to 6"], ["10", "7 to 10"], ["14", "11 to 14"], ["0", "All"]]) {
        await p.click(`#fleet-all .fits label:has(input[value="${value}"])`);
        await settle(p);
        const fit = await p.evaluate((n) => [...document.querySelectorAll("#fleet-all .fleet-card")].filter((c) => Number(c.dataset.seats) >= n).length, Number(value));
        got.push([words, fit, await line()]);
      }
      assert.deepEqual([load.text, load.live, load.h, load.link], ["", ["status", "block", "absolute"], 0, null]);
      const see = ["#luxury-sprinter", "See all Luxury Sprinters", GOLD_700, "nowrap"];
      assert.deepEqual(got.map(([, , n]) => [n.text, n.link]), [["15 vehicles fit 1 to 3 passengers.", null], ["11 vehicles fit 4 to 6 passengers.", null], ["5 vehicles fit 7 to 10 passengers. See all Luxury Sprinters", see], ["3 vehicles fit 11 to 14 passengers. See all Luxury Sprinters", see], ["", null]]);
      assert.deepEqual(got.map(([, fit]) => fit).slice(0, 4), [15, 11, 5, 3], "the count follows the seats of the cards");
      assert.deepEqual([...new Set([load, ...got.map(([, , n]) => n)].map((n) => n.at))].length, 1, "the chips move");
      assert.deepEqual(p.wrong, []);
    });
    await check(`${engine} ${width}px /fleet: See all Luxury Sprinters opens the Luxury Sprinter tab`, async () => {
      await p.click('#fleet-all .fits label:has(input[value="14"])');
      await settle(p);
      await p.click("#fits-n a", { timeout: 5000 });
      await p.waitForFunction(() => location.hash === "#luxury-sprinter", null, { timeout: 5000 });
      assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll(".jumps--tabs [aria-current]")].map((a) => a.textContent.trim())), ["Luxury Sprinter"]);
    });
    await check(`${engine} ${width}px /fleet: going back to the page after another one keeps the chosen group with its count line and its link, and All keeps the line empty`, async () => {
      const got = [];
      for (const value of ["10", "3", "0"]) {
        await p.goto(`${base}/fleet`, { waitUntil: "load" });
        await p.click('#fleet-all .fits label:has(input[value="6"])');
        await p.click(`#fleet-all .fits label:has(input[value="${value}"])`);
        await settle(p);
        await p.goto(`${base}/faq`, { waitUntil: "load" });
        await p.goBack({ waitUntil: "load" });
        await p.waitForTimeout(300);
        const n = await line();
        got.push([await p.evaluate(() => document.querySelector("#fleet-all .fits :checked").value), n.text, n.link && n.link[0]]);
      }
      assert.deepEqual(got, [["10", "5 vehicles fit 7 to 10 passengers. See all Luxury Sprinters", "#luxury-sprinter"], ["3", "15 vehicles fit 1 to 3 passengers.", null], ["0", "", null]]);
      assert.deepEqual(p.wrong, []);
    });
    await p.context().close();
  }
  for (const [path, set] of [["/fleet", ".fits"], ["/rates", ".fits"], ["/locations/teterboro-airport", ".tpick"]]) {
    const p = await view(390, 844, path);
    const chips = () => p.evaluate((set) => [...document.querySelectorAll(`main ${set} label`)].map((l) => { const s = getComputedStyle(l); return { on: l.querySelector("input").checked, look: [s.backgroundColor, s.borderTopColor, s.borderTopWidth, /inset/.test(s.boxShadow) && s.boxShadow.includes("rgb(168, 133, 28)"), s.fontWeight], h: Math.round(l.getBoundingClientRect().height), ring: s.outlineStyle === "none" ? 0 : parseFloat(s.outlineWidth) }; }), set);
    await p.evaluate((set) => { const f = document.querySelector(`main ${set}`); f.scrollIntoView({ block: "center" }); }, set);
    const rest = await chips();
    await p.evaluate((set) => document.querySelector(`main ${set} input:checked`).focus(), set);
    await p.keyboard.press("ArrowRight");
    await p.keyboard.press("ArrowRight");
    await settle(p);
    const keys = await chips();
    const other = `main ${set} label:nth-of-type(2)`;
    if (engine === "firefox") await p.click(other);
    else await p.tap(other);
    await settle(p);
    const tapped = await chips();
    await check(`${engine} 390px ${path}: the chosen chip fills gold-100 inside a 2px gold-650 edge and the others keep a plain edge, the arrow keys draw a 2px ring around the chosen chip, and a tap draws none`, () => {
      for (const [when, list] of [["at load", rest], ["after the keys", keys], ["after a tap", tapped]]) {
        assert.equal(list.filter((c) => c.on).length, 1, when);
        for (const c of list) assert.deepEqual([c.look.slice(0, 3), c.look[4], c.h], [c.on ? [GOLD_100, GOLD_650, "1px"] : [WHITE, EDGE, "1px"], "500", engine === "firefox" ? 40 : 44], `${when} ${JSON.stringify(c)}`);
        assert.ok(list.every((c) => c.look[3] === c.on), `${when}: the inner edge`);
      }
      assert.deepEqual([rest.findIndex((c) => c.on), keys.findIndex((c) => c.on), tapped.findIndex((c) => c.on)], [0, 2, 1]);
      assert.deepEqual([rest.map((c) => c.ring), keys.map((c) => c.ring), tapped.map((c) => c.ring)], [rest.map(() => 0), keys.map((c) => (c.on ? 2 : 0)), tapped.map(() => 0)]);
    });
    await p.context().close();
  }
  for (const width of [390, 1440]) {
    const p = await view(width, 900, "/faq");
    const groups = () => p.evaluate(() => [...document.querySelectorAll(".toc a")].map((a) => { const s = getComputedStyle(a), g = document.querySelector(a.getAttribute("href")); return { name: a.textContent.replace(/ \(\d+\)$/, ""), n: Number(/\((\d+)\)$/.exec(a.textContent)?.[1]), open: [...g.querySelectorAll("details")].filter((d) => !d.hidden).length, off: [a.hasAttribute("data-off"), a.getAttribute("aria-disabled")], color: s.color, click: s.pointerEvents, line: s.textDecorationLine }; }));
    const box = await p.evaluate(() => { const t = (s) => document.querySelector(s).getBoundingClientRect(); return { find: [t(".faq-find").left, t(".faq-find").top], toc: [t(".toc").left, t(".toc").top], first: t("main details").top, hint: document.getElementById("faq-q").placeholder }; });
    const load = await groups();
    await p.fill("#faq-q", "cancel");
    await p.waitForTimeout(150);
    const some = await groups();
    await p.fill("#faq-q", "zzz");
    await p.waitForTimeout(150);
    const none = await groups();
    const ask = await p.evaluate(() => { const n = document.getElementById("faq-n"), a = n.querySelector("a"); return [n.getAttribute("role"), n.textContent, a && [a.getAttribute("href"), a.target, a.rel]]; });
    await p.fill("#faq-q", "");
    await p.waitForTimeout(150);
    const back = await groups();
    await check(`${engine} ${width}px /faq: the search comes ${width < 1024 ? "before the question groups" : "beside the question groups, over the questions"} with words to try, each group counts its matches and returns to its total, a group with none is muted, disabled and takes no click, and with no match at all the hint offers WhatsApp`, () => {
      assert.equal(box.hint, "Cancel, car seat, waiting");
      if (width < 1024) assert.ok(box.find[1] < box.toc[1] && box.toc[1] < box.first, JSON.stringify(box));
      else assert.ok(box.find[0] > box.toc[0] + 100 && Math.abs(box.find[1] - box.toc[1]) < 40 && box.find[1] < box.first, JSON.stringify(box));
      assert.equal(load.length, 6);
      for (const list of [load, some, none, back]) for (const g of list) {
        assert.equal(g.n, g.open, `${g.name}: ${g.n} for ${g.open} shown`);
        assert.deepEqual([g.off, g.click], g.open ? [[false, null], "auto"] : [[true, "true"], "none"], g.name);
        if (!g.open) assert.deepEqual([g.color, g.line], [MUTED, "none"], g.name);
      }
      assert.ok(some.some((g) => g.open) && some.some((g) => !g.open) && none.every((g) => !g.open), JSON.stringify(some));
      assert.deepEqual(back, load);
      assert.deepEqual(ask, ["status", "No answers match. Ask us on WhatsApp", [WHATSAPP, "_blank", "noopener"]]);
      assert.deepEqual(p.wrong, []);
    });
    await p.context().close();
  }
  for (const width of [1023, 1024, 1112, 1199, 1200]) {
    const p = await view(width, 768, "/faq");
    const hit = () => p.evaluate(() => [...document.querySelectorAll(".toc a")].map((a) => {
      a.scrollIntoView({ block: "center", behavior: "instant" });
      const r = document.createRange();
      r.selectNodeContents(a);
      const b = r.getBoundingClientRect(), e = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      return Boolean(e) && (e === a || a.contains(e));
    }));
    const links = await hit();
    const box = await p.evaluate(() => { const t = (s) => document.querySelector(s).getBoundingClientRect(), [f, n, q] = [t(".faq-find"), t(".toc"), t("main .grid12>.c5-12")]; return { below: n.top >= f.bottom && q.top >= n.bottom, beside: n.right <= f.left && n.right <= q.left, first: Math.round(t("main details").top + scrollY) }; });
    await p.fill("#faq-q", "zzz");
    await p.waitForTimeout(150);
    const none = await p.evaluate(() => Math.round(document.querySelector("main .grid12>.c5-12").getBoundingClientRect().top + scrollY));
    await p.fill("#faq-q", "");
    await p.waitForTimeout(150);
    const back = await p.evaluate(() => Math.round(document.querySelector("main .grid12>.c5-12").getBoundingClientRect().top + scrollY));
    await check(`${engine} ${width}px /faq: each of the six question groups can be pressed and none lies under the questions${width < 1200 ? ", and the line about no matches moves nothing" : ""}`, () => {
      assert.deepEqual(links, Array(6).fill(true));
      assert.equal(width < 1200 ? box.below : box.beside, true, JSON.stringify(box));
      if (width < 1200) assert.equal(none, back);
      assert.deepEqual(p.wrong, []);
    });
    await p.context().close();
  }
  for (const width of [390, 1440]) {
    const p = await view(width, 900, "/locations");
    await check(`${engine} ${width}px /locations: the ten jump chips sit ${width < 1024 ? "after the opening text and before the photo" : "under the text and the photo across the page"}, and New Jersey lands below the header`, async () => {
      const m = await p.evaluate(() => { const b = (s) => { const q = document.querySelector(s).getBoundingClientRect(); return [q.left, q.top, q.right, q.bottom].map(Math.round); }; return { text: b(".band .prose"), nav: b(".band nav[aria-label='On this page']"), photo: b(".band .banner__photo"), grid: b(".band .grid12"), wide: document.documentElement.scrollWidth - document.documentElement.clientWidth }; });
      await p.click('.jumps a[href="#new-jersey"]', { timeout: 5000 });
      await p.waitForTimeout(700);
      const at = await p.evaluate(() => { const h = document.querySelector("#new-jersey .eyebrow").getBoundingClientRect(), bar = document.querySelector(".site-header").getBoundingClientRect(); return [location.hash, h.top >= bar.bottom - 0.5 && h.top < innerHeight / 2]; });
      assert.equal(m.wide, 0);
      assert.ok(m.nav[1] >= m.text[3], JSON.stringify(m));
      if (width < 1024) assert.ok(m.nav[3] <= m.photo[1], JSON.stringify(m));
      else assert.ok(m.nav[1] >= m.photo[3] && m.nav[0] === m.grid[0] && m.nav[2] === m.grid[2] && m.photo[0] > m.text[2] - 40, JSON.stringify(m));
      assert.deepEqual(at, ["#new-jersey", true]);
    });
    await p.context().close();
  }
  {
    const p = await view(1440, 900, "/sprinters-and-coach-buses-nyc");
    const m = await p.evaluate(() => { const a = getComputedStyle(document.querySelector(".band .jumps a")), e = getComputedStyle(document.querySelector(".band .eyebrow")); return { chip: [a.color, a.textDecorationLine], label: [e.fontWeight, e.fontSize, e.lineHeight, e.textTransform, e.color] }; });
    await check(`${engine} 1440px /sprinters-and-coach-buses-nyc: jump chips inside running text keep the chip look, ink with no underline, and the band's label is the gold label of the photo banners`, () => assert.deepEqual(m, { chip: ["rgb(15, 19, 25)", "none"], label: ["600", "12px", "16px", "uppercase", GOLD_700] }));
    await p.context().close();
  }
  {
    const p = await view(1440, 900, "/fleet", { spaced: true });
    const m = await p.evaluate(() => { const bar = document.querySelector(".jumps--tabs").getBoundingClientRect(), tabs = [...document.querySelectorAll(".jumps--tabs a")].map((a) => a.getBoundingClientRect()); const tracks = [...document.querySelectorAll(".jumps--tabs>li")].map((li) => { const q = li.getBoundingClientRect(), a = li.firstElementChild.getBoundingClientRect(); return /inset/.test(getComputedStyle(li).boxShadow) && Math.abs(q.bottom - a.bottom) < 0.5; }); return { out: tabs.filter((q) => q.right > bar.right + 0.5 || q.left < bar.left - 0.5 || q.bottom > bar.bottom + 0.5).length, n: tabs.length, rows: new Set(tabs.map((q) => Math.round(q.top))).size, tracks: tracks.every(Boolean), wide: document.querySelector(".jumps--tabs").scrollWidth - document.querySelector(".jumps--tabs").clientWidth }; });
    await check(`${engine} 1440px /fleet with the WCAG 1.4.12 text spacing: all eight tabs are inside the bar on two rows, each row on its own line`, () => assert.deepEqual(m, { out: 0, n: 8, rows: 2, tracks: true, wide: 0 }));
    await p.context().close();
  }
  const TILES = () => [...document.querySelectorAll(".jumps--tabs a")].map((a) => { const s = getComputedStyle(a), b = getComputedStyle(a, "::before"); return { name: a.textContent.trim(), fill: s.backgroundColor, edge: s.borderTopColor, line: s.borderTopStyle, w: s.borderTopWidth, h: Math.round(a.getBoundingClientRect().height), mark: b.content !== "none" && b.borderBottomStyle !== "none" ? b.borderBottomColor : b.content === "none" ? "" : b.backgroundColor }; });
  for (const js of [true, false]) {
    const p = await view(390, 844, "/fleet#luxury-sprinter", { javaScriptEnabled: js });
    const tiles = await p.evaluate(TILES);
    const wide = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    await check(`${engine} 390px /fleet#luxury-sprinter${js ? "" : ", without JavaScript"}: the tabs are tiles at least 44 px tall, and the Luxury Sprinter tile alone fills gold-100 inside a gold-650 edge`, () => {
      assert.equal(tiles.length, 8);
      assert.deepEqual([tiles.filter((t) => t.fill === GOLD_100 && t.edge === GOLD_650).map((t) => t.name), tiles.filter((t) => t.fill === WHITE && t.edge === EDGE).length, wide], [["Luxury Sprinter"], 7, 0], JSON.stringify(tiles));
      assert.ok(tiles.every((t) => t.h >= 44 && t.w === "1px"), JSON.stringify(tiles));
    });
    await p.context().close();
  }
  if (engine === "chromium") for (const js of [true, false]) {
    const p = await view(390, 844, "/fleet#luxury-sprinter", { javaScriptEnabled: js, forcedColors: "active" });
    const m = await p.evaluate(() => [...document.querySelectorAll(".jumps--tabs a")].map((a) => { const s = getComputedStyle(a), b = getComputedStyle(a, "::before"); return [a.textContent.trim(), s.borderTopStyle, s.backgroundColor, b.content, b.backgroundColor, b.borderBottomColor, b.height]; }));
    const on = m.find(([name]) => name === "Luxury Sprinter"), rest = m.filter(([name]) => name !== "Luxury Sprinter");
    await check(`chromium 390px /fleet#luxury-sprinter in forced colors${js ? "" : ", without JavaScript"}: every tile keeps an edge and only the tab on show carries a marker of its own`, () => {
      assert.ok(m.every(([, line]) => line === "solid"), JSON.stringify(m));
      assert.equal(new Set(rest.map((t) => JSON.stringify(t.slice(1)))).size, 1, JSON.stringify(rest));
      assert.notDeepEqual(on.slice(2), rest[0].slice(2), JSON.stringify([on, rest[0]]));
      assert.notEqual(on[3], "none");
    });
    await p.context().close();
  }
}

const HEADS = { plain: ["/rates", "/about", "/404-page-that-is-not-there", "/corporate-car-service-nyc", "/locations", "/blog", "/blog/jfk-lga-ewr-airport-transfer-guide-april-17", "/privacy-policy", "/card-authorization", "/sprinters-and-coach-buses-nyc", "/book"], card: ["/services", "/limousine-service-nyc", "/private-jet-car-service-nyc", "/locations/manhattan", "/locations/laguardia-airport"] };
const HEAD = () => {
  const box = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top + scrollY, r: r.right, b: r.bottom + scrollY }; };
  const one = (s) => { const e = document.querySelector(s); return e && e.getClientRects().length ? box(e) : null; };
  const lum = (c) => { const [r, g, b] = c.match(/[\d.]+/g).slice(0, 3).map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const back = (e) => { for (let n = e; n; n = n.parentElement) { const c = getComputedStyle(n).backgroundColor; if (!/, 0\)$|^transparent$/.test(c)) return c; } return "rgb(255, 255, 255)"; };
  const h1 = document.querySelector("main h1"), cs = getComputedStyle(h1), head = document.querySelector("main .banner, main .band"), trail = document.querySelector("main nav.crumbs"), lede = document.querySelector(".banner--book .lede");
  const rows = (e) => { const r = document.createRange(); r.selectNodeContents(e); return new Set([...r.getClientRects()].filter((x) => x.width > 1).map((x) => Math.round(x.top))).size; };
  return {
    h1: [cs.fontFamily.split(",")[0].replace(/"/g, ""), parseFloat(cs.fontSize), Math.round(parseFloat(cs.lineHeight) * 100) / 100],
    labels: [...document.querySelectorAll("main .eyebrow")].filter((e) => e.getClientRects().length).map((e) => { const s = getComputedStyle(e), a = lum(s.color), b = lum(back(e)); return [e.textContent.trim(), s.fontWeight, s.fontSize, s.lineHeight, Math.round(parseFloat(s.letterSpacing) * 100) / 100, s.textTransform, s.color, (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 4.5]; }),
    trail: trail && [Math.round(trail.querySelector("ol").getBoundingClientRect().top - head.getBoundingClientRect().bottom), Math.round(box(trail).l - box(h1).l), head.contains(trail)],
    lede: lede && { ...box(lede), align: getComputedStyle(lede).textAlign, rows: rows(lede) },
    title: box(h1), photo: one(".banner__photo"), card: one("#bk-search"),
    wide: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };
};
async function pageHeads(engine, browser) {
  const view = async (width, height, path, fonts = true) => {
    const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce", ...(width < 600 && engine !== "firefox" ? { isMobile: true, hasTouch: true } : {}) });
    await ctx.route((u) => !u.href.startsWith(base), (r) => r.fulfill({ status: 204, body: "" }));
    if (!fonts) await ctx.route(/\.woff2(\?|$)/, (r) => r.abort());
    const p = await ctx.newPage();
    p.fonts = [];
    p.on("request", (r) => { if (r.resourceType() === "font") p.fonts.push(new URL(r.url()).pathname.replace(/^.*\/|\.[A-Za-z0-9_-]{6,}\.woff2$/g, "")); });
    await p.goto(base + path, { waitUntil: "load" });
    await p.evaluate(() => document.fonts.ready);
    return p;
  };
  for (const [width, height, size, line] of [[390, 844, 32, 36.8], [768, 1024, 36, 40.32], [1280, 720, 48, 51.84], [1440, 900, 48, 51.84]]) {
    const got = {};
    for (const path of [...HEADS.plain, ...HEADS.card]) {
      const p = await view(width, height, path);
      got[path] = await p.evaluate(HEAD);
      await p.context().close();
    }
    await check(`${engine} ${width}x${height}: every page head without a booking card has one title size, ${size}/${line}, and every head with one has one other, smaller size`, () => {
      assert.deepEqual(HEADS.plain.filter((path) => got[path].h1.join() !== `Castoro,${size},${line}`).map((path) => [path, got[path].h1]), []);
      const card = new Set(HEADS.card.map((path) => got[path].h1.join()));
      assert.equal(card.size, 1, [...card].join(" "));
      assert.ok(got["/services"].h1[1] <= size + 4 && (width >= 600 && width < 1024 || got["/services"].h1[1] < size), String(got["/services"].h1[1]));
    });
    await check(`${engine} ${width}x${height}: every small label over a title is Geist 600 12/16 gold capitals with 0.16em tracking, 4.5 to 1 or more on its ground`, () => {
      const labels = Object.entries(got).flatMap(([path, g]) => g.labels.map((l) => [path, ...l]));
      assert.ok(labels.length >= 40, String(labels.length));
      assert.deepEqual(labels.filter(([, , ...l]) => l.join() !== `600,12px,16px,1.92,uppercase,${GOLD_700},true`), []);
    });
    await check(`${engine} ${width}x${height}: the trail sits ${width < 1024 ? 24 : 32}px under the page head on every page that has one, on the title's edge, and nothing scrolls sideways`, () => {
      const trails = Object.entries(got).filter(([, g]) => g.trail);
      assert.equal(trails.length, 14);
      assert.deepEqual(trails.filter(([, g]) => g.trail.join() !== `${width < 1024 ? 24 : 32},0,false`).map(([path, g]) => [path, g.trail]), []);
      assert.deepEqual(Object.entries(got).filter(([, g]) => g.wide).map(([path]) => path), []);
    });
    if (width >= 1280) await check(`${engine} ${width}x${height}: on a booking banner the opening sentence reads left under the title, beside the photo and above the card, which stays 40px under the photo`, () =>
      assert.deepEqual(HEADS.card.filter((path) => { const g = got[path]; return g.lede.align !== "start" || Math.abs(g.lede.l - g.title.l) > 0.5 || Math.round(g.lede.t - g.title.b) !== 24 || g.lede.r > g.photo.l - 24 || g.lede.b > g.photo.b + 0.5 || Math.round(g.card.t - g.photo.b) !== 40; }).map((path) => [path, got[path]]), []));
  }
  for (const path of HEADS.card) {
    const p = await view(1024, 768, path);
    const g = await p.evaluate(HEAD);
    await check(`${engine} 1024x768 ${path}: the opening sentence stands centered under the card, as the trust row over it, in four lines at most`, () => assert.ok(g.lede.align === "center" && Math.abs(g.lede.l + g.lede.r - g.card.l - g.card.r) <= 1 && g.lede.t > g.card.b && g.lede.rows <= 4, JSON.stringify(g)));
    await p.context().close();
  }
  for (const fonts of [true, false]) for (const width of [280, 320, 360, 390, 768, 1024, 1440]) {
    const p = await view(width, 800, "/about", fonts);
    const m = await p.evaluate(() => { const r = document.createRange(), q = (s) => document.querySelector(s), t = q(".site-header__tag"); r.selectNodeContents(q(".site-header__name")); const n = r.getBoundingClientRect(); r.selectNodeContents(t); const b = r.getBoundingClientRect(), next = [...document.querySelectorAll(".site-header__lines, .site-nav")].find((e) => e.getClientRects().length); return { size: parseFloat(getComputedStyle(t).fontSize), lead: Math.round((n.left - b.left) * 10) / 10, end: Math.round((n.right - b.right) * 10) / 10, name: n.width, rows: new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size, over: Math.round(b.right - next.getBoundingClientRect().left), said: t.textContent, caps: getComputedStyle(t).textTransform, wide: document.documentElement.scrollWidth - document.documentElement.clientWidth }; });
    await check(`${engine} ${width}px${fonts ? "" : " with the fonts blocked"}: the header's second line reads Luxury transportation at ${width < 1024 ? 9 : 10}px or more on one line, starts where the name starts${fonts ? ` and ends within ${width < 320 ? 5 : 2}px of its end` : ", ends inside it"}, clear of the links beside it`, () => {
      assert.deepEqual([m.said, m.caps, m.rows, m.wide], ["Luxury transportation", "none", 1, 0]);
      assert.ok(m.size >= (width < 1024 ? 9 : 10) && m.over < 0 && Math.abs(m.lead) <= 1 && m.end >= -0.5 && (!fonts || m.end <= (width < 320 ? 5 : 2)), JSON.stringify(m));
    });
    await p.context().close();
  }
  for (const width of [320, 390, 1440]) {
    const p = await view(width, 844, "/blog/jfk-lga-ewr-airport-transfer-guide-april-17");
    const t = await p.evaluate(() => { const li = document.querySelector(".crumbs li:last-child"), h = document.querySelector("main h1"); return { rows: Math.round(document.querySelector(".crumbs ol").getBoundingClientRect().height), cut: li.scrollWidth > li.clientWidth, dots: getComputedStyle(li).textOverflow, same: li.textContent.trim() === h.textContent.trim(), wide: document.documentElement.scrollWidth - document.documentElement.clientWidth }; });
    await check(`${engine} ${width}px: on a post the trail takes one line, the title at its end is cut with an ellipsis where it does not fit and stays whole in the text`, () => assert.deepEqual(t, { rows: 24, cut: width < 600, dots: "ellipsis", same: true, wide: 0 }));
    await p.context().close();
  }
  for (const width of [390, 1440]) {
    const p = await view(width, 900, "/about");
    const f = await p.evaluate(() => { const q = (s) => document.querySelector(s), c = (e) => getComputedStyle(e), brand = q(".site-footer__brand > span"), copy = q(".site-footer__bottom p"), at = {}; for (const a of document.querySelectorAll(".footer-links--cols a")) (at[Math.round(a.getBoundingClientRect().left)] ??= []).push(a.textContent); return { brand: [c(brand).fontFamily.split(",")[0].replace(/"/g, ""), c(brand).fontSize, c(brand.firstElementChild).color], copy: [c(copy).fontWeight, c(copy).fontSize, c(copy).lineHeight, c(copy).color], cols: Object.values(at) }; });
    await check(`${engine} ${width}px: the footer shows the serif name with a gold LUX, a quiet copyright line and the areas in two columns with the four airports together, and the page asks for two fonts only`, () => {
      assert.deepEqual(f, { brand: ["Castoro", "20px", GOLD_700], copy: ["400", "14px", "20px", MUTED], cols: [["All service areas", "Manhattan", "Brooklyn", "Queens", "The Bronx", "Staten Island", "Long Island City"], ["JFK Airport", "LaGuardia Airport", "Newark Airport", "Teterboro Airport", "SoHo", "Upper East Side", "Upper West Side", "Financial District"]] });
      assert.deepEqual([...new Set(p.fonts)].sort(), ["castoro-latin", "geist-latin"]);
    });
    await p.context().close();
  }
}

const RAILS = ["/locations/jfk-airport", "/locations/brooklyn", "/private-jet-car-service-nyc", "/locations/bergen-county-nj"];
async function livePages(engine, browser) {
  const view = async (width, height, path) => {
    const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce", ...(width < 600 && engine !== "firefox" ? { isMobile: true, hasTouch: true } : {}) });
    await ctx.route((u) => !u.href.startsWith(base), (r) => r.fulfill({ status: 204, body: "" }));
    const p = await ctx.newPage();
    await p.goto(base + path, { waitUntil: "load" });
    await p.evaluate(() => document.fonts.ready);
    return p;
  };
  {
    const cut = [], held = [];
    for (const path of RAILS) {
      const p = await view(1440, 800, path);
      for (const height of [799, 800, 860, 900, 964, 965]) {
        await p.setViewportSize({ width: 1440, height });
        const m = await p.evaluate(() => {
          const rail = document.querySelector(".grid12 > .rail:has(> .facts--lead)"), btn = rail.querySelector(":scope > .btn");
          btn.scrollIntoView({ block: "end" });
          const r = rail.getBoundingClientRect(), b = btn.getBoundingClientRect();
          const seen = [[(b.left + b.right) / 2, b.top + 2], [(b.left + b.right) / 2, b.bottom - 2], [b.left + 4, (b.top + b.bottom) / 2], [b.right - 4, (b.top + b.bottom) / 2]].every(([x, y]) => btn.contains(document.elementFromPoint(x, y)));
          return { over: rail.scrollHeight - rail.clientHeight, inside: b.top >= r.top && b.bottom <= r.bottom + 0.5, seen, h: Math.round(b.height), at: getComputedStyle(rail).position, wide: document.documentElement.scrollWidth - document.documentElement.clientWidth };
        });
        if (m.over > 0 || !m.inside || !m.seen || m.h < 40 || m.wide) cut.push([path, height, m]);
        held.push([path, height, m.at]);
      }
      await p.context().close();
    }
    await check(`${engine} 1440 wide, 799 to 965 tall: the Before you book card of the JFK, Brooklyn, private jet and Bergen County pages shows its last button whole and never holds more than it shows`, () => assert.deepEqual(cut.map((c) => JSON.stringify(c)), []));
    await check(`${engine} 1440 wide: that card stays in view beside the text only in a window over 964 px tall, where the tallest one fits`, () => assert.deepEqual(held.filter(([, height, at]) => at !== (height > 964 ? "sticky" : "static")), []));
  }
  const SETS = () => Object.fromEntries([...document.querySelectorAll(".fleet-sets > .fleet-set")].map((s) => {
    const box = (e) => { if (!e || !e.checkVisibility()) return null; const r = e.getBoundingClientRect(); return [r.left, r.top + scrollY, r.right, r.bottom + scrollY].map((v) => Math.round(v * 10) / 10); };
    return [s.id, { set: box(s), title: box(s.querySelector("h2")), text: box(s.querySelector(".prose > p")), card: box(s.querySelector(".fleet-card")), photo: box(s.querySelector(".fleet-card .plate")), name: box(s.querySelector("h3")), bags: box(s.querySelector(".fleet-card__specs")), hours: box(s.querySelector(".fleet-card__feats")), links: box(s.querySelector(".fleet-card__cta")), n: s.querySelectorAll(".fleet-card").length }];
  }));
  const PAIRS = [["business-premium-suv", "vip-first-class-suv"], ["executive-sedan", "electric-class"]];
  for (const width of [1200, 1440]) {
    const p = await view(width, 900, "/fleet");
    const all = await p.evaluate(SETS);
    const wide = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    await check(`${engine} ${width}px /fleet: the four classes with one car stand two in a row, Business Premium SUV with VIP First Class SUV and Executive Sedan with Electric Class, each pair with its titles, cards, photos, names, bags, hours and links on the same lines, and nothing scrolls sideways`, () => {
      assert.equal(wide, 0);
      const line = all["business-suv"];
      for (const [a, b] of PAIRS) {
        const [l, r] = [all[a], all[b]];
        assert.deepEqual([l.n, r.n], [1, 1]);
        for (const part of ["title", "card", "photo", "name", "bags", "hours", "links"]) assert.ok(Math.abs(l[part][1] - r[part][1]) <= 0.5, `${a} and ${b}: ${part} ${l[part][1]} and ${r[part][1]}`);
        assert.ok(Math.abs(l.card[3] - r.card[3]) <= 0.5 && Math.abs(l.photo[3] - r.photo[3]) <= 0.5, `${a} and ${b}: the feet`);
        assert.ok(Math.abs(l.card[0] - line.card[0]) <= 0.5 && Math.abs(r.card[2] - line.set[2]) <= 0.5 && r.card[0] - l.card[2] >= 24, JSON.stringify([l.card, r.card, line.set]));
        assert.ok(Math.abs(l.card[2] - l.card[0] - (r.card[2] - r.card[0])) <= 0.5);
        for (const s of [l, r]) assert.ok(s.text[2] <= s.card[2] + 0.5 && s.text[3] <= s.card[1] - 16, JSON.stringify(s));
      }
      const order = ["business-suv", ...PAIRS[0], "first-class", ...PAIRS[1], "luxury-sprinter", "coach-bus"].map((id) => all[id].set[1]);
      assert.deepEqual(order, [...order].sort((x, y) => x - y));
    });
    await p.click('.jumps--tabs a[href="#business-premium-suv"]');
    await p.waitForFunction(() => location.hash === "#business-premium-suv");
    await p.waitForTimeout(400);
    const alone = await p.evaluate(SETS);
    await check(`${engine} ${width}px /fleet: a class opened alone from the tabs keeps its card in the first of three columns under its text, as a card of a class with three`, () => {
      assert.deepEqual(Object.keys(alone).filter((id) => alone[id].set), ["business-premium-suv"]);
      const s = alone["business-premium-suv"], one = all["business-suv"];
      assert.ok(Math.abs(s.card[0] - one.card[0]) <= 0.5 && Math.abs(s.card[2] - one.card[2]) <= 0.5, JSON.stringify([s.card, one.card]));
      assert.ok(Math.abs(s.set[0] - one.set[0]) <= 0.5 && Math.abs(s.set[2] - one.set[2]) <= 0.5 && s.card[1] > s.text[3], JSON.stringify(s));
    });
    await p.context().close();
  }
  {
    const p = await view(1199, 900, "/fleet");
    const all = await p.evaluate(SETS);
    await check(`${engine} 1199px /fleet: under 1200 px each class still takes a row of its own, in the page's order`, () => {
      const rows = Object.values(all).map((s) => [s.set[0], s.set[1], s.set[2], s.set[3]]);
      assert.equal(rows.length, 8);
      rows.forEach((r, i) => assert.ok(!i || (r[1] >= rows[i - 1][3] && r[0] === rows[0][0] && r[2] === rows[0][2]), JSON.stringify(rows)));
    });
    await p.context().close();
  }
  {
    const got = [];
    for (const path of ["/about", "/book"]) for (const width of [280, 320, 390]) {
      const p = await view(width, 844, path);
      got.push([path, width, await p.evaluate(() => {
        const a = document.querySelector('.site-footer__bottom a[href*="google.com/maps"]'), icon = a.querySelector(".icon").getBoundingClientRect(), text = a.firstChild, r = document.createRange();
        r.setStart(text, text.data.lastIndexOf(" ") + 1);
        r.setEnd(text, text.data.length);
        const word = r.getBoundingClientRect(), box = a.getBoundingClientRect(), all = document.createRange(), copy = document.createRange();
        all.selectNodeContents(text);
        copy.selectNodeContents(document.querySelector(".site-footer__bottom p"));
        return { gap: Math.round((icon.left - word.right) * 10) / 10, mid: Math.round(Math.abs((icon.top + icon.bottom) / 2 - (word.top + word.bottom) / 2) * 10) / 10, h: Math.round(box.height), rows: new Set([...all.getClientRects()].map((q) => Math.round(q.top))).size, edge: Math.round((all.getBoundingClientRect().left - copy.getBoundingClientRect().left) * 10) / 10, in: icon.right <= document.documentElement.clientWidth - 16, wide: document.documentElement.scrollWidth - document.documentElement.clientWidth };
      })]);
      await p.context().close();
    }
    await check(`${engine} 280, 320 and 390px: in the footer the new tab icon follows the last word of Read the reviews on Google Maps, 8px after it on its line, and the link starts on the copyright line's edge, takes one line at 390px and stays at least 40px tall`, () =>
      assert.deepEqual(got.filter(([, width, m]) => m.rows !== (width < 390 ? 2 : 1) || Math.abs(m.edge) > 0.5 || m.gap < 7 || m.gap > 9.5 || m.mid > 3 || m.h < 40 || !m.in || m.wide), []));
  }
}

const PARTS = { sweep, maps, mapFocus, fleetTabs, spacedHeader, focusRows, noJsMenu, rateGaps, deviceFixes, pageParts, pageHeads, livePages };
const WANT = process.env.PARTS ? process.env.PARTS.split(",") : Object.keys(PARTS);
for (const [engine, type] of [["chromium", chromium], ["webkit", webkit], ["firefox", firefox]].filter(([name]) => !process.env.ENGINE || process.env.ENGINE === name)) {
  const b = engine === "chromium" ? await type.launch() : await type.launch().catch(() => null);
  if (!b) {
    console.log(`  ..   ${engine} is not installed here, its class card sweep is skipped`);
    continue;
  }
  for (const name of WANT) await PARTS[name](engine, b);
  await b.close();
}

server.close();
if (failures) {
  console.error(`\n${failures} pages-core browser assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll pages-core browser tests passed");
process.exit(0);
