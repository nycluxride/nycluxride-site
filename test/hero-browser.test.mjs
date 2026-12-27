import { readFileSync, existsSync, statSync, readdirSync, mkdtempSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { baseTree } from "./bases.mjs";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const CARS = { "home-hero-phone-v3": [0.43, 0.578, 0.02, 0.985], "home-hero-v3": [0.553, 0.926, 0.01, 0.99] };
const PLANES = { "home-hero-phone-v3": [0.64, 0.955, 0.15, 0.22], "home-hero-v3": [0.745, 0.958, 0.2, 0.31] };
const VEIL = { 390: "rgba(251, 248, 242, 0.5)" };
const PHONES = [[320, 568], [360, 780], [390, 844], [430, 932]];
const LANDSCAPE = [[568, 320], [667, 375], [844, 390], [932, 430]];
const FADE = 24;
const SIDE_FADE = 4;
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".webp": "image/webp", ".avif": "image/avif", ".png": "image/png", ".ico": "image/x-icon", ".svg": "image/svg+xml", ".woff2": "font/woff2" };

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

const CLS_PROBE = () => {
  window.__cls = 0;
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) if (!e.hadRecentInput) window.__cls += e.value;
  }).observe({ type: "layout-shift", buffered: true });
};

const MEASURE = (cars) => {
  const hero = document.querySelector("main > section.hero");
  const h1 = hero.querySelector(":scope > h1");
  const quiet = h1.querySelector(":scope > .sr-only");
  const range = document.createRange();
  const tops = new Set();
  for (const n of h1.childNodes) {
    if (n === quiet || !n.textContent.trim()) continue;
    range.selectNodeContents(n);
    for (const r of range.getClientRects()) if (r.width > 0) tops.add(Math.round(r.top));
  }
  const hb = h1.getBoundingClientRect();
  const [tb, sb] = [...hero.querySelectorAll(":scope > :is(.hero__exp, .hero__tags)")].filter((e) => e.getClientRects().length).map((e) => e.getBoundingClientRect());
  const img = hero.querySelector(".hero__photo picture img");
  const head1 = {
    slug: /\/fleet\/([a-z0-9-]+?)-\d+\.(?:avif|webp)$/.exec(img.currentSrc)[1],
    lines: tops.size,
    inside: hb.left >= hero.getBoundingClientRect().left && hb.right <= innerWidth && document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    font: parseFloat(getComputedStyle(h1).fontSize),
  };
  if (!cars[head1.slug]) return head1;
  const [ct, cb, cx0, cx1] = cars[head1.slug];
  const ib = img.getBoundingClientRect(), cs = getComputedStyle(img);
  const s = Math.max(ib.width / img.naturalWidth, ib.height / img.naturalHeight), rw = img.naturalWidth * s, rh = img.naturalHeight * s;
  const [px, py] = cs.objectPosition.split(" ");
  const at = (v, free) => (v.endsWith("%") ? (free * parseFloat(v)) / 100 : parseFloat(v));
  const ox = ib.left + at(px, ib.width - rw), oy = ib.top + at(py, ib.height - rh);
  const car = { t: oy + ct * rh, b: oy + cb * rh, l: ox + cx0 * rw, r: ox + cx1 * rw };
  const fig = hero.querySelector(".hero__photo").getBoundingClientRect();
  const head = document.querySelector(".site-header").getBoundingClientRect();
  const from = document.getElementById("bk-from").getBoundingClientRect();
  return {
    ...head1,
    whole: [car.t - ib.top, ib.bottom - car.b, car.l - Math.max(ib.left, 0), Math.min(ib.right, innerWidth) - car.r].map(Math.round),
    crop: s / Math.min(ib.width / img.naturalWidth, ib.height / img.naturalHeight),
    side: [car.l - ib.left, ib.right - car.r].map(Math.round),
    header: Math.round(car.t - head.bottom),
    below: Math.round(fig.bottom - car.b),
    text: Math.round(hb.top - fig.bottom),
    order: [hb.bottom <= tb.top, tb.bottom <= sb.top, sb.bottom <= hero.querySelector(".hero__book").getBoundingClientRect().top],
    fromTop: Math.round(from.top),
    band: getComputedStyle(hero.querySelector(".hero__photo")).position === "absolute",
    clear: Math.round(car.t - sb.bottom),
    under: Math.round(hero.querySelector(".hero__book").getBoundingClientRect().top - car.b),
    seats: hero.querySelector(".hero__book").getBoundingClientRect().bottom <= hero.querySelector(".seats").getBoundingClientRect().top || getComputedStyle(document.documentElement).getPropertyValue("--x") === "" && !matchMedia("(scripting: enabled)").matches,
  };
};

for (const [engine, type] of [["chromium", chromium], ["webkit", webkit]]) {
  const browser = await type.launch();
  for (const [jsOn, fonts] of [[true, true], [true, false], [false, true]]) {
    const how = `${jsOn ? "" : ", without JavaScript"}${fonts ? "" : ", with Castoro blocked"}`;
    for (const [width, height] of [...PHONES, ...LANDSCAPE]) {
      const ctx = await browser.newContext({ viewport: { width, height }, javaScriptEnabled: jsOn });
      if (!fonts) await ctx.route(/\/castoro-latin\.[^/]+\.woff2$/, (r) => r.abort());
      const p = await ctx.newPage();
      if (engine === "chromium" && jsOn) await p.addInitScript(CLS_PROBE);
      await p.goto(`${base}/`, { waitUntil: "load" });
      await p.evaluate(() => document.fonts.ready);
      await p.waitForTimeout(300);
      const m = await p.evaluate(MEASURE, CARS);
      await check(`${engine} ${width}x${height}${how}: the homepage H1 is two lines, Travel in then First Class, inside the page`, () => {
        assert.equal(m.lines, 2, `${m.lines} lines at ${m.font}px`);
        assert.ok(m.inside, "the H1 overflows or the page scrolls sideways");
      });
      if (fonts) {
        if (width > height) await check(`${engine} ${width}x${height}${how}: the photo band under the header shows the whole car above the fade, and the H1, the two lines and the form follow it in order`, () => {
          assert.ok(CARS[m.slug], `no car box for ${m.slug} in CARS`);
          assert.ok(m.band, "the photo is not a band");
          assert.ok(m.whole.every((v) => v >= 0), `car cut by the band or the screen: top, bottom, left, right ${m.whole.join(", ")}`);
          assert.ok(m.header >= 0, `the car starts ${-m.header}px under the header`);
          assert.ok(m.below >= FADE, `the car ends ${FADE - m.below}px inside the ${FADE}px fade`);
          assert.ok(m.text >= 0, `the H1 starts ${-m.text}px inside the band`);
          assert.deepEqual(m.order, [true, true, true]);
        });
        else await check(`${engine} ${width}x${height}${how}: the car is whole in the photo and the screen under the header, the H1 and the two lines end at least 12px above it, and the booking card starts below it`, () => {
          assert.ok(CARS[m.slug], `no car box for ${m.slug} in CARS`);
          assert.ok(m.whole.every((v) => v >= 0), `car cut by the photo or the screen: top, bottom, left, right ${m.whole.join(", ")}`);
          assert.ok(m.header >= 0, `the car starts ${-m.header}px under the header`);
          assert.ok(m.clear >= 12, `the second line ends ${12 - m.clear}px too close to the car`);
          assert.ok(m.under >= 0, `the booking card starts ${-m.under}px over the car`);
          assert.deepEqual(m.order, [true, true, true]);
        });
        if (width < height) {
          const c = await p.evaluate(() => {
            const list = document.querySelector("main > section.hero > ul.hero__promise");
            const lines = (e) => { const g = document.createRange(); g.selectNodeContents(e); return new Set([...g.getClientRects()].filter((q) => q.width > 0).map((q) => Math.round(q.top))).size; };
            return {
              h: list.getBoundingClientRect().height,
              rows: [...list.querySelectorAll("b")].map((b) => { const s = getComputedStyle(b); return [s.fontFamily.split(",")[0].replace(/"/g, ""), s.fontWeight, s.fontSize, s.lineHeight, s.textTransform, s.letterSpacing === getComputedStyle(list).letterSpacing, s.color]; }),
              said: [...list.querySelectorAll("span")].map((x) => { const q = x.getBoundingClientRect(); return [x.textContent.trim(), Math.round(q.width), Math.round(q.height), getComputedStyle(x).whiteSpace, lines(x)]; }),
            };
          });
          await check(`${engine} ${width}x${height}${how}: the four promises read in medium 14/20 ink with no capitals, the longer sentences of the first two stay for screen readers in one line box each, and the card is at most ${width < 360 ? 140 : 100}px tall`, () => {
            assert.deepEqual(c.rows, Array(4).fill(["Geist", "500", "14px", "20px", "none", true, "rgb(15, 19, 25)"]));
            assert.deepEqual(c.said, [["Pay online and get your booking reference right away.", 1, 1, "nowrap", 1], ["Compare car prices before you book.", 1, 1, "nowrap", 1]]);
            assert.ok(c.h > 60 && c.h <= (width < 360 ? 140 : 100), `the card is ${c.h}px tall`);
          });
        }
        if (width > height) {
          await check(`${engine} ${width}x${height}${how}: a landscape phone shows the photo uncropped, and the car clears the ${SIDE_FADE}px side fades`, () => {
            assert.ok(m.crop < 1.01, `the photo is cropped ${((m.crop - 1) * 100).toFixed(1)}%`);
            assert.ok(m.side.every((v) => v >= SIDE_FADE), `the car is ${m.side.join(", ")}px from the photo's left and right edges`);
          });
        }
      }
      if (engine === "chromium" && jsOn && fonts) {
        const cls = await p.evaluate(() => window.__cls);
        await check(`${engine} ${width}x${height}: CLS on load is 0`, () => assert.equal(cls, 0));
      }
      await ctx.close();
    }
  }
  const ctx = await browser.newContext({ viewport: { width: 375, height: 667 } });
  const p = await ctx.newPage();
  await p.goto(`${base}/`, { waitUntil: "load" });
  await p.evaluate(() => document.fonts.ready);
  const m = await p.evaluate(MEASURE, CARS);
  await check(`${engine} 375x667: the pickup field starts inside the first screen`, () => assert.ok(m.fromTop < 667 - 48, `pickup starts at ${m.fromTop}`));
  await ctx.close();
  await browser.close();
}

const settle = async (p) => {
  await p.evaluate(() => document.fonts.ready);
  await p.waitForFunction(() => {
    const img = document.querySelector(".hero__photo picture img");
    return img.complete && img.naturalWidth > 0;
  });
  await p.waitForTimeout(300);
  await p.waitForFunction(() => document.querySelector(".hero__photo picture img").getAnimations().every((a) => a.playState !== "running"), null, { timeout: 5000 });
};
const DESK = [[1024, 640], [1024, 768], [1200, 600], [1280, 609], [1280, 650], [1280, 720], [1366, 657], [1366, 768], [1440, 790], [1440, 900], [1536, 730], [1920, 800], [1920, 950], [1920, 969], [1920, 1080], [2560, 1080], [2560, 1300], [2560, 1440]];
const NATIVE = 2528 / 1696;
const WIDEST = 1.75;
const PHOTO_GAP = 22;
const DESK_MEASURE = ([cars, planes]) => {
  const hero = document.querySelector("main > section.hero"), fig = hero.querySelector(".hero__photo"), img = fig.querySelector("picture img");
  const slug = /\/fleet\/([a-z0-9-]+?)-\d+\.(?:avif|webp)$/.exec(img.currentSrc)[1];
  const ib = img.getBoundingClientRect(), fb = fig.getBoundingClientRect(), hb = hero.getBoundingClientRect(), cs = getComputedStyle(img), fs = getComputedStyle(fig);
  const [nw, nh] = slug === "home-hero-v3" ? [2528, 1696] : [1696, 2528];
  const sc = Math.max(ib.width / nw, ib.height / nh), rw = nw * sc, rh = nh * sc;
  const [px, py] = cs.objectPosition.split(" ");
  const at = (v, free) => (v.endsWith("%") ? (free * parseFloat(v)) / 100 : parseFloat(v));
  const ox = ib.left + at(px, ib.width - rw), oy = ib.top + at(py, ib.height - rh);
  const [ct, cb, cx0, cx1] = cars[slug], [x0, x1, y0, y1] = planes[slug];
  const inside = (t, b, l, r) => [oy + t * rh - ib.top, ib.bottom - oy - b * rh, ox + l * rw - ib.left, ib.right - ox - r * rw].map(Math.round);
  const box = (s) => {
    const e = hero.querySelector(s);
    if (!e || !e.getClientRects().length) return null;
    const q = e.getBoundingClientRect();
    return { l: q.left, r: q.right, t: q.top, b: q.bottom, h: q.height };
  };
  const range = document.createRange(), h1 = hero.querySelector(":scope > h1"), tops = new Set();
  for (const n of h1.childNodes) {
    if (n.nodeType === 1 && n.classList.contains("sr-only")) continue;
    range.selectNodeContents(n);
    for (const q of range.getClientRects()) if (q.width > 0) tops.add(Math.round(q.top));
  }
  const head = document.querySelector(".site-header__bar").getBoundingClientRect();
  const rows = [...hero.querySelectorAll(":scope > .hero__promise > li")].map((li) => li.getBoundingClientRect());
  return {
    slug,
    shape: cs.objectFit === "cover" && Math.abs(img.naturalHeight / img.naturalWidth - nh / nw) < 0.01 && rw >= ib.width - 0.5 && rh >= ib.height - 0.5 && Math.abs(fb.width - ib.width) < 0.5 && Math.abs(fb.height - ib.height) < 0.5,
    sides: Math.round(rw - ib.width),
    ratio: ib.width / ib.height,
    frame: [fs.borderTopLeftRadius, fs.borderBottomRightRadius, fs.overflow, fs.boxShadow.includes("rgba(201, 162, 39, 0.45) 0px 0px 0px 1px")],
    fades: [fs.maskImage, fs.webkitMaskImage, cs.maskImage, cs.webkitMaskImage].map((v) => v || "none"),
    fill: [fs.backgroundImage, getComputedStyle(fig, "::before").content, getComputedStyle(hero, "::before").display, getComputedStyle(hero, "::after").display, getComputedStyle(fig.querySelector(".plate__twin")).display],
    car: inside(ct, cb, cx0, cx1),
    plane: inside(y0, y1, x0, x1),
    photo: { l: fb.left, r: fb.right, t: fb.top, b: fb.bottom },
    head: head.bottom,
    h1: box(":scope > h1"),
    lines: tops.size,
    font: parseFloat(getComputedStyle(h1).fontSize),
    kick: box(":scope > .hero__tags--svc"),
    rate: box(":scope > .hero__rate"),
    exp: box(":scope > .hero__exp"),
    tags: box(":scope > .hero__tags:not(.hero__tags--svc)"),
    promise: box(":scope > .hero__promise"),
    rows: rows.map((q) => ({ t: q.top, b: q.bottom, h: q.height })),
    tab: box("#bk-mode"),
    bar: box("#bk-search"),
    off: [fb.top - hb.top, fb.left - hb.left].map(Math.round),
    cover: ib.left <= 0 && ib.top <= 0 && ib.right >= innerWidth && ib.bottom >= innerHeight,
    flat: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    vw: document.documentElement.clientWidth,
    vh: innerHeight,
  };
};
const deskPhoto = (m) => {
  assert.ok(m.shape, "the photo is stretched or does not fill its frame");
  assert.ok(m.sides <= 0, `${m.sides}px of the photo's width is cut off`);
  assert.ok(m.ratio >= NATIVE - 0.01 && m.ratio <= WIDEST + 0.01, `the frame is ${m.ratio.toFixed(3)} wide for each 1 tall`);
  assert.deepEqual(m.frame, ["16px", "16px", "hidden", true]);
  assert.deepEqual(m.fades, ["none", "none", "none", "none"], "the photo or its frame is masked or faded");
  assert.deepEqual(m.fill, ["none", "none", "none", "none", "none"], "a painted fill, a veil or the blurred placeholder shows");
  assert.ok(m.car.every((v) => v >= 0), `the cars are cut by the frame: top, bottom, left, right ${m.car.join(", ")}`);
  assert.ok(m.plane.every((v) => v >= 0), `the plane is cut by the frame: top, bottom, left, right ${m.plane.join(", ")}`);
  assert.ok(m.photo.t >= m.head && m.photo.l >= 0 && m.photo.r <= m.vw, `the photo leaves the screen or slides under the header: ${JSON.stringify(m.photo)}`);
  assert.equal(m.cover, false, "the photo covers the whole screen, so Chromium drops it as the LCP candidate");
};
const deskLayout = (m, width) => {
  assert.equal(m.lines, 2, `${m.lines} lines at ${m.font}px`);
  assert.equal(m.tags, null, "Professional, Luxury, Reliable shows");
  if (width >= 1200) {
    assert.ok(m.kick && m.kick.h <= 16.5, "the service line is missing or wraps");
    assert.ok(m.kick.b <= m.h1.t && Math.abs(m.kick.l - m.h1.l) < 0.5, "the service line is not above the headline, on its edge");
  } else assert.equal(m.kick, null, "the service line shows under 1200px");
  const text = [m.h1, m.kick, m.rate, m.exp, m.promise].filter(Boolean);
  assert.ok(Math.max(...text.map((q) => q.r)) <= m.photo.l - 32, `the text ends ${Math.round(m.photo.l - Math.max(...text.map((q) => q.r)))}px from the photo`);
  assert.ok(Math.abs(m.h1.l - m.bar.l) < 0.5 && Math.abs(m.photo.r - m.bar.r) < 0.5, `the headline starts at ${m.h1.l} and the photo ends at ${m.photo.r}, the bar runs ${m.bar.l} to ${m.bar.r}`);
  assert.ok(m.promise.t - m.h1.b >= 16, `the promises start ${Math.round(m.promise.t - m.h1.b)}px under the headline`);
  assert.ok(Math.abs(m.tab.l - m.bar.l) < 0.5 && Math.abs(m.tab.b - m.bar.t - 1) < 0.5, `the trip type tab does not sit on the bar: ${JSON.stringify([m.tab, m.bar])}`);
  assert.ok(m.tab.t - m.promise.b >= 8, `the tab starts ${Math.round(m.tab.t - m.promise.b)}px under the promises`);
  assert.ok(Math.abs(m.bar.t - m.photo.b - PHOTO_GAP) < 1, `the photo ends ${Math.round(m.bar.t - m.photo.b)}px above the bar`);
  assert.ok(m.flat, "the page scrolls sideways");
};
for (const [engine, type] of [["chromium", chromium], ["webkit", webkit]]) {
  const browser = await type.launch();
  for (const motion of ["no-preference", "reduce"]) {
    for (const [width, height] of DESK) {
      const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: motion });
      const p = await ctx.newPage();
      if (engine === "chromium") await p.addInitScript(CLS_PROBE);
      await p.goto(`${base}/`, { waitUntil: "load" });
      await settle(p);
      const m = await p.evaluate(DESK_MEASURE, [CARS, PLANES]);
      const size = `${width}x${height}`;
      await check(`${engine} ${size}, ${motion} motion: the ${m.slug} photo sits in a frame with 16px corners and a fine gold edge, drawn with object-fit cover at its own ratio and its full width, at most ${WIDEST} wide for each 1 tall, with no mask, fade, painted side fill, veil or blurred placeholder, both cars and the whole plane inside it, under the header and inside the screen`, () => deskPhoto(m));
      await check(`${engine} ${size}, ${motion} motion: the two line headline${width >= 1200 ? " under the one line gold service line" : ""}, then the promises, sit on the cream left of the photo, the headline starts with the booking bar and the photo ends with it, the trip type tab stands on the bar's top edge and the photo ends ${PHOTO_GAP}px above the bar`, () => deskLayout(m, width));
      await check(`${engine} ${size}, ${motion} motion: the whole booking bar, its gold edge included, is in the first screen`, () => assert.ok(m.bar.b <= m.vh, `the bar ends at ${m.bar.b}, the screen at ${m.vh}`));
      const scrolled = [];
      for (const y of [120, 240, 360]) {
        await p.evaluate((y) => scrollTo({ top: y, behavior: "instant" }), y);
        await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        scrolled.push([y, await p.evaluate(DESK_MEASURE, [CARS, PLANES])]);
      }
      await check(`${engine} ${size}, ${motion} motion: scrolled 120, 240 and 360 px the framed photo moves with the hero and keeps its frame and crop`, () =>
        assert.deepEqual(scrolled.filter(([, s]) => s.off.join() !== m.off.join() || s.sides !== m.sides || Math.abs(s.ratio - m.ratio) > 0.001).map(([y, s]) => [y, s.off, m.off]), []));
      if (engine === "chromium") {
        const cls = await p.evaluate(() => window.__cls);
        await check(`${engine} ${size}, ${motion} motion: CLS on load is 0`, () => assert.equal(cls, 0));
      }
      await ctx.close();
    }
  }
  for (const [width, height] of [[1366, 657], [1440, 790], [1440, 900], [1920, 1080]]) {
    const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce" });
    await ctx.route(/\/(geist|castoro)-latin\.[^/]+\.woff2$/, (r) => r.abort());
    const p = await ctx.newPage();
    await p.goto(`${base}/`, { waitUntil: "load" });
    await settle(p);
    const m = await p.evaluate(DESK_MEASURE, [CARS, PLANES]);
    await check(`${engine} ${width}x${height}, with Geist and Castoro blocked: the framed photo, the text column and the tab keep their places and the whole booking bar stays in the first screen`, () => {
      deskPhoto(m);
      deskLayout(m, width);
      assert.ok(m.bar.b <= m.vh, `the bar ends at ${m.bar.b}, the screen at ${m.vh}`);
    });
    await ctx.close();
  }
  await browser.close();
}

async function classicChromium() {
  if (process.platform !== "darwin") return null;
  const m = /^(.*[\\/]ms-playwright)[\\/]chromium-(\d+)[\\/]/.exec(chromium.executablePath());
  const dir = m && join(m[1], `chromium_headless_shell-${m[2]}`);
  const sub = dir && existsSync(dir) && readdirSync(dir).find((n) => n.startsWith("chrome-headless-shell-"));
  const bin = sub && join(dir, sub, "chrome-headless-shell");
  if (!bin || !existsSync(bin)) return null;
  const wrap = join(mkdtempSync(join(tmpdir(), "nlr-scrollbars-")), "chrome-headless-shell");
  writeFileSync(wrap, `#!/bin/sh\nexec "${bin}" "$@" -AppleShowScrollBars Always\n`);
  chmodSync(wrap, 0o755);
  return chromium.launch({ executablePath: wrap }).catch(() => null);
}
{
  const cb = await classicChromium();
  if (!cb) console.log("  ..   classic scroll bars cannot be forced here, the classic scroll bar checks are skipped");
  else {
    for (const [width, height] of [[1024, 768], [1030, 772], [1040, 780], [1060, 795], [1280, 720], [1366, 657], [1440, 790], [1440, 900], [1920, 1080]]) {
      const ctx = await cb.newContext({ viewport: { width, height } });
      const p = await ctx.newPage();
      await p.goto(`${base}/`, { waitUntil: "load" });
      await settle(p);
      const bar = await p.evaluate(() => innerWidth - document.documentElement.scrollWidth);
      const m = await p.evaluate(DESK_MEASURE, [CARS, PLANES]);
      await check(`chromium ${width}x${height} with classic 15 px scroll bars, as on Windows or a Mac with a mouse: the framed photo, the text column, the tab and the booking bar keep their places, nothing scrolls sideways and the whole bar is in the first screen`, () => {
        assert.equal(bar, 15, "the scroll bar takes no room, so this run proves nothing");
        deskPhoto(m);
        deskLayout(m, width);
        assert.ok(m.bar.b <= m.vh, `the bar ends at ${m.bar.b}, the screen at ${m.vh}`);
      });
      await ctx.close();
    }
    await cb.close();
  }
}

const LINES = () => {
  const out = [];
  const range = document.createRange();
  const h1 = document.querySelector("main > section.hero > h1"), gold = h1.querySelector(".hero__gold");
  const [tags, svc] = document.querySelectorAll("main > section.hero > .hero__tags");
  const add = (name, el, owner) => {
    for (const n of el.childNodes) {
      if (n.nodeType !== 3 || !n.textContent.trim()) continue;
      range.selectNodeContents(n);
      for (const q of range.getClientRects()) if (q.width > 2) out.push({ name, x: q.left, y: q.top, w: q.width, h: q.height, color: getComputedStyle(owner).color });
    }
  };
  add("Travel in", h1, h1);
  add("First Class", gold, gold);
  for (const li of tags.children) add("Professional, Luxury, Reliable", li, li);
  for (const li of svc.children) add("Airport Transfers, Hourly Service, Corporate Travel", li, li);
  for (const a of document.querySelectorAll("main > section.hero > .hero__rate > a")) add("the reviews line", a.querySelector(":scope > .lnk__name"), a);
  for (const e of document.querySelectorAll("main > section.hero > .hero__exp")) add("the experience line", e, e);
  for (const b of document.querySelectorAll("main > section.hero > .hero__promise > li b")) add("the four promises", b, b);
  if (matchMedia("(min-width: 1024px)").matches) {
    for (const a of document.querySelectorAll(".site-nav a")) add("the header links", a, a);
    for (const e of document.querySelectorAll(".site-header__bar :is(.site-header__name, .site-header__name > span, .site-header__tag)")) add("the brand name and tag", e, e);
  }
  return out;
};
const DARKEST = async (src) => {
  const img = new Image();
  img.src = src;
  await img.decode();
  const cv = document.createElement("canvas");
  cv.width = img.width;
  cv.height = img.height;
  const g = cv.getContext("2d");
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, cv.width, cv.height).data;
  const lin = (c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const ls = [];
  for (let i = 0; i < d.length; i += 4) ls.push(0.2126 * lin(d[i]) + 0.7152 * lin(d[i + 1]) + 0.0722 * lin(d[i + 2]));
  ls.sort((a, b) => a - b);
  return ls[Math.floor(ls.length * 0.01)];
};
const lum = (color) => {
  const n = color.match(/[\d.]+/g).slice(0, 3).map(Number).map((v) => (color.startsWith("color(") ? v * 255 : v));
  const lin = (c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(n[0]) + 0.7152 * lin(n[1]) + 0.0722 * lin(n[2]);
};
const PLANE = (planes) => {
  const img = document.querySelector(".hero__photo picture img");
  const slug = /\/fleet\/([a-z0-9-]+?)-\d+\.(?:avif|webp)$/.exec(img.currentSrc)[1];
  const ib = img.getBoundingClientRect(), cs = getComputedStyle(img);
  const s = Math.max(ib.width / img.naturalWidth, ib.height / img.naturalHeight), rw = img.naturalWidth * s, rh = img.naturalHeight * s;
  const at = (v, free) => (v.endsWith("%") ? (free * parseFloat(v)) / 100 : parseFloat(v));
  const [px, py] = cs.objectPosition.split(" ");
  const ox = ib.left + at(px, ib.width - rw), oy = ib.top + at(py, ib.height - rh);
  const [x0, x1, y0, y1] = planes[slug];
  const plane = { l: ox + x0 * rw, r: ox + x1 * rw, t: oy + y0 * rh, b: oy + y1 * rh };
  const range = document.createRange(), rects = [];
  const h1 = document.querySelector("main > section.hero > h1");
  for (const [name, el] of [["Travel in", h1], ["First Class", h1.querySelector(".hero__gold")], ...[...document.querySelectorAll("main > section.hero > .hero__tags > li")].map((li) => [li.textContent, li]), ...[...document.querySelectorAll("main > section.hero > .hero__rate > a")].map((a) => ["the reviews line", a.querySelector(":scope > .lnk__name")]), ...[...document.querySelectorAll("main > section.hero > .hero__exp")].map((e) => ["the experience line", e])]) {
    for (const n of el.childNodes) {
      if (n.nodeType !== 3 || !n.textContent.trim()) continue;
      range.selectNodeContents(n);
      for (const q of range.getClientRects()) if (q.width > 1 && q.height > 1) rects.push([name, q]);
    }
  }
  for (const e of document.querySelectorAll(".site-header a, .site-header button")) {
    if (!e.getClientRects().length || getComputedStyle(e).visibility === "hidden") continue;
    const q = e.getBoundingClientRect();
    if (q.width > 1 && q.height > 1) rects.push([`header ${e.textContent.trim().slice(0, 16) || e.getAttribute("aria-label") || e.className}`, q]);
  }
  return { slug, hits: [...new Set(rects.filter(([, q]) => Math.min(q.right, plane.r) - Math.max(q.left, plane.l) > 0.5 && Math.min(q.bottom, plane.b) - Math.max(q.top, plane.t) > 0.5).map(([n]) => n))] };
};
const PILL_SIZES = [[768, 1024], [820, 1180], [1024, 1366]];
const LIST_SIZES = [[1024, 768], [1200, 600], [1280, 800], [1366, 657], [1440, 900], [1536, 730], [1920, 1080], [2560, 1440], [2560, 1080]];
const PILLS = (cars) => {
  const hero = document.querySelector("main > section.hero"), img = hero.querySelector(".hero__photo picture img");
  const slug = /\/fleet\/([a-z0-9-]+?)-\d+\.(?:avif|webp)$/.exec(img.currentSrc)[1];
  const [ct, cb, cx0, cx1] = cars[slug];
  const ib = img.getBoundingClientRect(), cs = getComputedStyle(img);
  const sc = Math.max(ib.width / img.naturalWidth, ib.height / img.naturalHeight), rw = img.naturalWidth * sc, rh = img.naturalHeight * sc;
  const [px, py] = cs.objectPosition.split(" ");
  const at = (v, free) => (v.endsWith("%") ? (free * parseFloat(v)) / 100 : parseFloat(v));
  const ox = ib.left + at(px, ib.width - rw), oy = ib.top + at(py, ib.height - rh);
  const car = { t: oy + ct * rh, b: oy + cb * rh, l: ox + cx0 * rw, r: ox + cx1 * rw };
  const sv = hero.querySelector(":scope > .hero__tags--svc"), svc = sv.getBoundingClientRect(), hb = hero.getBoundingClientRect();
  const head = document.querySelector(".site-header__bar").getBoundingClientRect();
  const pills = [...hero.querySelectorAll(":scope > ul.hero__promise > li")].map((li) => {
    const q = li.getBoundingClientRect(), s = getComputedStyle(li), p = li.querySelector("p"), b = li.querySelector("b"), ps = getComputedStyle(p);
    return {
      q: { l: q.left, t: q.top, r: q.right, b: q.bottom },
      look: [s.backgroundColor, s.backdropFilter || s.webkitBackdropFilter, s.borderTopLeftRadius, s.boxShadow.includes("rgb(235, 201, 106)"), getComputedStyle(b).fontWeight, getComputedStyle(b).color, getComputedStyle(li.querySelector("svg")).color],
      fs: parseFloat(getComputedStyle(b).fontSize),
      line: p.getBoundingClientRect().height <= Math.ceil(parseFloat(ps.lineHeight)) && (!li.querySelector("span") || li.querySelector("span").getBoundingClientRect().width <= 1),
    };
  });
  return { pills, svc: { l: svc.left, r: svc.right, b: svc.bottom, fs: parseFloat(getComputedStyle(sv).fontSize) }, car, hero: { l: hb.left, t: hb.top, r: hb.right, b: hb.bottom }, head: head.bottom, vw: innerWidth, flat: document.documentElement.scrollWidth <= document.documentElement.clientWidth };
};
const meet = (a, b) => Math.min(a.r, b.r) - Math.max(a.l, b.l) > 0 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 0;
for (const [engine, type] of [["chromium", chromium], ["webkit", webkit]]) {
  const browser = await type.launch();
  for (const fonts of [true, false]) {
    for (const [width, height] of fonts ? PILL_SIZES : PILL_SIZES.filter(([w]) => [768, 1024].includes(w))) {
      const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce" });
      if (!fonts) await ctx.route(/\/(geist|castoro)-latin\.[^/]+\.woff2$/, (r) => r.abort());
      const p = await ctx.newPage();
      await p.goto(`${base}/`, { waitUntil: "load" });
      await settle(p);
      const m = await p.evaluate(PILLS, CARS);
      const size = `${width}x${height}`;
      await check(`${engine} ${size}${fonts ? "" : ", with Geist and Castoro blocked"}: Instant booking, Upfront fixed pricing. No surprises., Tips optional, 100% to your chauffeur and Extra luggage welcome are four frosted pills on one line each, white at 72% with a 16px blur, a gold hairline and medium 14px ink text, at least 10px under the service line and 24px above the car, apart from each other, inside the hero and the screen, and starting where the service line starts`, () => {
        assert.equal(m.pills.length, 4);
        const q = m.pills.map((x) => x.q);
        for (const x of m.pills) assert.deepEqual(x.look, ["rgba(255, 255, 255, 0.72)", "blur(16px)", "999px", true, "500", "rgb(15, 19, 25)", "rgb(184, 146, 31)"]);
        assert.ok(m.pills.every((x) => x.line), "a pill wraps or shows its second line");
        for (const x of m.pills) assert.equal(x.fs, 14, `the pill text is ${x.fs}px`);
        for (const [a, b] of [[q[0], q[1]], [q[1], q[2]], [q[2], q[3]]]) assert.ok(!meet(a, b) && (b.l - a.r >= 8 || b.t - a.b >= 8), `the pills touch: ${JSON.stringify(q)}`);
        for (const [a, b] of [[q[0], q[2]], [q[0], q[3]], [q[1], q[3]]]) assert.ok(!meet(a, b), `the pills touch: ${JSON.stringify(q)}`);
        assert.ok(Math.min(...q.map((x) => x.t)) - m.svc.b >= 10, `the pills start ${Math.round(Math.min(...q.map((x) => x.t)) - m.svc.b)}px under the service line`);
        assert.ok(m.car.t - Math.max(...q.map((x) => x.b)) >= 24, `the pills end ${Math.round(m.car.t - Math.max(...q.map((x) => x.b)))}px above the car`);
        assert.ok(q.every((x) => !meet(x, m.car)), "a pill sits on the car");
        assert.ok(q.every((x) => x.l >= Math.max(m.hero.l, 0) + 16 && x.r <= Math.min(m.hero.r, m.vw) - 16 && x.t >= Math.max(m.hero.t, m.head) && x.b <= m.hero.b), `a pill leaves the hero or the screen: ${JSON.stringify(q)}`);
        assert.ok(m.flat, "the page scrolls sideways");
        assert.ok(Math.abs(q[0].l - m.svc.l) <= 1, `the pills start at ${q[0].l}, the service line at ${m.svc.l}`);
      });
      await ctx.close();
    }
  }
  await browser.close();
}

const LIST = () => {
  const hero = document.querySelector("main > section.hero"), ul = hero.querySelector(":scope > ul.hero__promise"), h1 = hero.querySelector(":scope > h1").getBoundingClientRect();
  const u = ul.getBoundingClientRect(), us = getComputedStyle(ul), photo = hero.querySelector(".hero__photo").getBoundingClientRect(), tab = document.getElementById("bk-mode").getBoundingClientRect();
  const rows = [...ul.children].map((li) => {
    const q = li.getBoundingClientRect(), s = getComputedStyle(li), p = li.querySelector("p"), b = li.querySelector("b"), svg = li.querySelector("svg");
    return {
      q: { l: q.left, t: q.top, r: q.right, b: q.bottom },
      look: [s.backgroundColor, s.backdropFilter || s.webkitBackdropFilter || "none", s.borderTopLeftRadius, s.boxShadow, getComputedStyle(b).fontWeight, getComputedStyle(b).fontSize, getComputedStyle(b).color, getComputedStyle(svg).color, svg.getBoundingClientRect().width],
      line: p.getBoundingClientRect().height <= Math.ceil(parseFloat(getComputedStyle(p).lineHeight)) && (!li.querySelector("span") || li.querySelector("span").getBoundingClientRect().width <= 1),
    };
  });
  return { rows, rule: [us.backgroundImage.startsWith("linear-gradient(rgb(201, 162, 39)"), us.backgroundSize, us.backgroundPositionX, us.borderTopLeftRadius, us.paddingLeft], ul: { l: u.left, t: u.top }, h1: { l: h1.left, b: h1.bottom }, photo: photo.left, tab: tab.top, flat: document.documentElement.scrollWidth <= document.documentElement.clientWidth };
};
for (const [engine, type] of [["chromium", chromium], ["webkit", webkit]]) {
  const browser = await type.launch();
  for (const fonts of [true, false]) {
    for (const [width, height] of fonts ? LIST_SIZES : LIST_SIZES.filter(([w]) => [1024, 1440, 1920].includes(w))) {
      const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce" });
      if (!fonts) await ctx.route(/\/(geist|castoro)-latin\.[^/]+\.woff2$/, (r) => r.abort());
      const p = await ctx.newPage();
      await p.goto(`${base}/`, { waitUntil: "load" });
      await settle(p);
      const m = await p.evaluate(LIST);
      await check(`${engine} ${width}x${height}${fonts ? "" : ", with Geist and Castoro blocked"}: Instant booking, Upfront fixed pricing. No surprises., Tips optional, 100% to your chauffeur and Extra luggage welcome are a plain list on the cream under the headline, one line each and 8px apart, with no pill, blur, radius or shadow, medium 15px ink text after 18.75px gold-600 icons, under a 56px gold-500 rule that starts with the headline, at least 16px under the headline, at least 8px above the trip type tab and left of the photo`, () => {
        assert.equal(m.rows.length, 4);
        for (const x of m.rows) assert.deepEqual(x.look, ["rgba(0, 0, 0, 0)", "none", "0px", "none", "500", "15px", "rgb(15, 19, 25)", "rgb(184, 146, 31)", 18.75]);
        assert.ok(m.rows.every((x) => x.line), "a promise wraps or shows its second line");
        const [a, c, d, b] = m.rows.map((x) => x.q);
        for (const [x, y] of [[a, c], [c, d], [d, b]]) assert.ok(Math.abs(y.t - x.b - 8) < 0.5 && Math.abs(x.l - y.l) < 0.5, `the promises are not stacked 8px apart: ${JSON.stringify([x, y])}`);
        assert.deepEqual(m.rule, [true, "56px 1px", "0px", "0px", "0px"]);
        assert.ok(Math.abs(m.ul.l - m.h1.l) < 0.5, `the list starts at ${m.ul.l}, the headline at ${m.h1.l}`);
        assert.ok(m.ul.t - m.h1.b >= 16, `the rule is ${Math.round(m.ul.t - m.h1.b)}px under the headline`);
        assert.ok(m.tab - b.b >= 8, `the promises end ${Math.round(m.tab - b.b)}px above the tab`);
        assert.ok(Math.max(a.r, c.r, d.r, b.r) <= m.photo - 32, `the promises end ${Math.round(m.photo - Math.max(a.r, c.r, d.r, b.r))}px from the photo`);
        assert.ok(m.flat, "the page scrolls sideways");
      });
      await ctx.close();
    }
  }
  await browser.close();
}

for (const [engine, type] of [["chromium", chromium], ["webkit", webkit]]) {
  const browser = await type.launch();
  for (const [width, height] of [[320, 568], [390, 844], [430, 932], [768, 1024], [1024, 768], [1200, 600], [1280, 720], [1366, 657], [1440, 790], [1440, 900], [1536, 730], [1920, 950], [1920, 1080], [2560, 1300], [2560, 1440]]) {
    const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce" });
    const p = await ctx.newPage();
    await p.goto(`${base}/`, { waitUntil: "load" });
    await settle(p);
    const lines = await p.evaluate(LINES);
    await p.addStyleTag({ content: ".hero > h1, .hero > h1 *, .hero__rate a, .hero__exp, .hero__tags, .hero__tags *, .hero__promise b, .site-nav a, .site-header__word * { color: transparent !important } .hero__tags { background: none !important } .hero__tags > li + li::before { background: transparent !important }" });
    await p.waitForTimeout(100);
    const worst = {};
    for (const q of lines) {
      const png = await p.screenshot({ clip: { x: Math.max(0, Math.floor(q.x)), y: Math.max(0, Math.floor(q.y)), width: Math.ceil(q.w), height: Math.ceil(q.h) } });
      const bg = await p.evaluate(DARKEST, `data:image/png;base64,${png.toString("base64")}`);
      const fg = lum(q.color);
      const ratio = (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
      worst[q.name] = Math.min(worst[q.name] ?? Infinity, Math.round(ratio * 100) / 100);
    }
    if (width >= 1024 && width / height >= 4 / 3) {
      const want = [...(width >= 1200 ? ["Airport Transfers, Hourly Service, Corporate Travel"] : []), "First Class", "Travel in", "the brand name and tag", "the header links", "the four promises", "the reviews line", "the experience line"];
      await check(`${engine} ${width}x${height}: on the cream, with the text hidden, the darkest 1% behind every line keeps Travel in, First Class, ${width >= 1200 ? "the gold service line, " : ""}the reviews line, the experience line, the four promises, the header links and the brand at 4.5:1`, () => {
        assert.deepEqual(Object.keys(worst).sort(), [...want].sort());
        assert.deepEqual(Object.entries(worst).filter(([, r]) => r < 4.5), []);
      });
    } else {
      const want = ["Airport Transfers, Hourly Service, Corporate Travel", "First Class", "Travel in", ...(width >= 1024 ? ["the brand name and tag", "the header links"] : []), "the four promises", "the reviews line", "the experience line"];
      await check(`${engine} ${width}x${height}: on the photo, with the text hidden, the darkest 1% behind every line keeps the reviews line, the experience line in place of Professional, Luxury, Reliable, the service line${width >= 1024 ? ", the header links and the brand" : ""} and the four promises at 4.5:1 and Travel in and First Class at 3:1`, () => {
        assert.deepEqual(Object.keys(worst).sort(), [...want].sort());
        assert.deepEqual(Object.entries(worst).filter(([n, r]) => r < (n === "Travel in" || n === "First Class" ? 3 : 4.5)), []);
      });
    }
    await ctx.close();
  }
  for (const [width, height] of [[390, 844], [1440, 900]]) {
    const ctx = await browser.newContext({ viewport: { width, height } });
    const p = await ctx.newPage();
    await p.goto(`${base}/`, { waitUntil: "load" });
    const veil = await p.evaluate(() => [getComputedStyle(document.querySelector(".hero"), "::after").display, getComputedStyle(document.querySelector(".hero"), "::after").backgroundImage]);
    if (VEIL[width]) await check(`${engine} ${width}x${height}: the veil over the photo is painted with its ${VEIL[width]} cream`, () => {
      assert.notEqual(veil[1], "none");
      assert.ok(veil[1].includes(VEIL[width]), veil[1]);
    });
    else await check(`${engine} ${width}x${height}: the headline sits on plain cream with no veil`, () => assert.equal(veil[0], "none"));
    await ctx.close();
  }
  for (const block of ["Geist", "Castoro", "Geist and Castoro"]) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    if (block.includes("Geist")) await ctx.route(/\/geist-latin\.[^/]+\.woff2$/, (r) => r.abort());
    if (block.includes("Castoro")) await ctx.route(/\/castoro-latin\.[^/]+\.woff2$/, (r) => r.abort());
    const p = await ctx.newPage();
    await p.goto(`${base}/`, { waitUntil: "load" });
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(300);
    const f = await p.evaluate(() => ({
      button: document.getElementById("bk-view").getBoundingClientRect().bottom,
      lines: [...document.querySelectorAll(".hero > .hero__tags")].map((ul) => new Set([...ul.children].map((li) => Math.round(li.getBoundingClientRect().top))).size),
      rate: (() => { const r = document.createRange(); r.selectNodeContents(document.querySelector(".hero > .hero__rate > a > .lnk__name")); return new Set([...r.getClientRects()].filter((q) => q.width > 1).map((q) => Math.round(q.top))).size; })(),
      exp: (() => { const e = document.querySelector(".hero > .hero__exp"); if (!e) return 0; const r = document.createRange(); r.selectNodeContents(e); return new Set([...r.getClientRects()].filter((q) => q.width > 1).map((q) => Math.round(q.top))).size; })(),
    }));
    await check(`${engine} 390x844, with ${block} blocked: Book your ride ends at least 16px inside the first screen and the reviews line, the experience line and each of the two lines under the H1 stay one line`, () => {
      assert.ok(f.button <= 844 - 16, `Book your ride ends at ${f.button}`);
      assert.deepEqual([f.rate, f.exp, ...f.lines], [1, 1, 1, 1]);
    });
    await ctx.close();
  }
  for (const [width, height] of [[1024, 768], [1280, 720], [1366, 768], [1440, 900], [1536, 864], [1920, 1080], [2560, 1440], [1366, 657], [1440, 790], [1536, 730], [1920, 950], [320, 568], [325, 640], [360, 780], [390, 844], [430, 932]]) {
    const ctx = await browser.newContext({ viewport: { width, height } });
    const p = await ctx.newPage();
    await p.goto(`${base}/`, { waitUntil: "load" });
    await settle(p);
    const m = await p.evaluate(PLANE, PLANES);
    await check(`${engine} ${width}x${height}: the plane of the ${m.slug} photo sits clear of every header link, button and pill and of every hero text line`, () => assert.deepEqual(m.hits, []));
    await ctx.close();
  }
  for (const [width, height] of [[1024, 768], [1100, 768], [1150, 768], [1170, 768], [1171, 768], [1280, 720], [1440, 900], [1024, 800], [390, 844], [320, 568]]) {
    const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce" });
    const p = await ctx.newPage();
    await p.goto(`${base}/`, { waitUntil: "load" });
    await p.evaluate(() => document.fonts.ready);
    const n = await p.evaluate(() => [...document.querySelectorAll(".seats__n")].map((e) => { const r = document.createRange(); r.selectNodeContents(e); return new Set([...r.getClientRects()].filter((q) => q.width > 1).map((q) => Math.round(q.top))).size; }));
    await check(`${engine} ${width}x${height}: the three child seat names wrap to the same number of lines`, () => assert.ok(n.length === 3 && n.every((v) => v === n[0]), n.join(" ")));
    await ctx.close();
  }
  await browser.close();
}

const REF = process.env.HERO_REF_SITE || baseTree("12c7800");
if (!existsSync(join(REF, "index.html"))) console.log(`  ..   no reference build at ${REF}, set HERO_REF_SITE to compare the unchanged sizes pixel for pixel`);
else {
  const ref = createServer((req, res) => {
    const clean = decodeURIComponent(req.url.split("?")[0]).replace(/\/+$/, "") || "/";
    const file = [clean === "/" ? "index.html" : `${clean.slice(1)}.html`, clean.slice(1)].map((c) => join(REF, c)).find((f) => existsSync(f) && statSync(f).isFile());
    res.writeHead(file ? 200 : 404, { "content-type": (file && MIME[extname(file)]) || "text/plain" });
    res.end(file ? readFileSync(file) : "");
  });
  await new Promise((ok) => ref.listen(0, "127.0.0.1", ok));
  const refBase = `http://127.0.0.1:${ref.address().port}`;
  const DIFF = async ([x, y]) => {
    const load = async (src) => {
      const i = new Image();
      i.src = src;
      await i.decode();
      return i;
    };
    const [a, b] = [await load(x), await load(y)];
    if (a.width !== b.width || a.height !== b.height) return `${a.width}x${a.height} against ${b.width}x${b.height}`;
    const px = (i) => {
      const c = document.createElement("canvas");
      c.width = i.width;
      c.height = i.height;
      const g = c.getContext("2d");
      g.drawImage(i, 0, 0);
      return g.getImageData(0, 0, i.width, i.height).data;
    };
    const [d, e] = [px(a), px(b)];
    let n = 0;
    for (let k = 0; k < d.length; k += 4) if (d[k] !== e[k] || d[k + 1] !== e[k + 1] || d[k + 2] !== e[k + 2]) n++;
    return n;
  };
  const shoot = async (browser, url, viewport, js) => {
    const ctx = await browser.newContext({ viewport, reducedMotion: "reduce", javaScriptEnabled: js });
    if (url.startsWith(base)) await ctx.route(/\/assets\/season/, (r) => r.fulfill({ status: 200, contentType: "text/javascript", body: "" }));
    const p = await ctx.newPage();
    await p.clock.setFixedTime(new Date("2026-12-02T15:04:00-05:00"));
    await p.goto(url, { waitUntil: "load" });
    await settle(p);
    if (url.startsWith(base)) await p.evaluate(() => document.querySelectorAll("main > section.hero > :is(.hero__rate, .hero__exp)").forEach((e) => e.remove()));
    const view = await p.screenshot();
    await p.evaluate(() => {
      for (const i of document.querySelectorAll("img[loading=lazy]")) i.loading = "eager";
    });
    await p.waitForFunction(() => [...document.images].every((i) => i.complete));
    await p.evaluate(() => Promise.all([...document.images].map((i) => i.decode().catch(() => {}))));
    await p.waitForTimeout(300);
    const full = await p.screenshot({ fullPage: true });
    await ctx.close();
    return { view, full };
  };
  for (const [engine, type] of [["chromium", chromium], ["webkit", webkit]]) {
    const browser = await type.launch();
    const cmp = await (await browser.newContext()).newPage();
    for (const [width, height, js] of [[390, 844, true], [768, 1024, true], [1023, 768, true], [1024, 800, true], [1280, 1024, true], [360, 780, true], [844, 390, true], [390, 844, false], [1023, 768, false], [1280, 1024, false]]) {
      const [a, b] = [await shoot(browser, `${refBase}/`, { width, height }, js), await shoot(browser, `${base}/`, { width, height }, js)];
      const diff = {};
      for (const k of ["view", "full"]) diff[k] = a[k].equals(b[k]) ? 0 : await cmp.evaluate(DIFF, [a[k], b[k]].map((x) => `data:image/png;base64,${x.toString("base64")}`));
      await check(`${engine} ${width}x${height}${js ? "" : ", without JavaScript"}: the homepage outside the desktop photo layout is pixel for pixel the reference build, the first screen and the full page`, () => assert.deepEqual(diff, { view: 0, full: 0 }));
    }
    await browser.close();
  }
  ref.close();
}

server.close();
if (failures) {
  console.error(`\n${failures} hero assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll hero tests passed");
process.exit(0);
