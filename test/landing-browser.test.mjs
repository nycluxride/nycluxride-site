import { readFileSync, existsSync, statSync } from "node:fs";
import { join, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import assert from "node:assert/strict";
import { chromium, webkit, firefox } from "playwright";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".webp": "image/webp", ".avif": "image/avif", ".png": "image/png", ".ico": "image/x-icon", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const WIDTHS = [320, 359, 360, 370, 375, 390, 414, 430, 480, 600, 719, 720, 768, 1023, 1024, 1199, 1200, 1280, 1440, 1920];
const INK = "rgb(15, 19, 25)";
const WHITE = "rgb(255, 255, 255)";
const CLEAR = "rgba(0, 0, 0, 0)";
const GOLD_300 = "rgb(235, 201, 106)";
const GOLD_500 = "rgb(201, 162, 39)";
const GOLD_700 = "rgb(133, 104, 35)";
const FIRST_CLASS = "rgb(148, 102, 32)";
const CREAM = "rgb(251, 248, 242)";
const ZONES = { desk: [0.01, 0.99, 0.553, 0.926], phone: [0.02, 0.985, 0.43, 0.578] };
const BLACK = (w, h) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#000"/></svg>`;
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

const CARD = () => {
  const cs = (s, pseudo) => getComputedStyle(document.querySelector(s), pseudo || null);
  const card = cs("#bk-search", "::before");
  const pin = (s) => {
    const q = cs(s, "::before");
    return [q.content, q.width, q.height, q.backgroundColor, /^url\("data:image\/svg\+xml,/.test(q.maskImage || q.webkitMaskImage)];
  };
  return {
    card: [card.content, card.backgroundColor, card.backgroundImage, [card.top, card.right, card.bottom, card.left].join(" "), card.borderTopLeftRadius, card.backdropFilter || card.webkitBackdropFilter || "none"],
    edge: card.boxShadow,
    padding: cs("#bk-search").padding,
    labels: [cs("#bk-from-f > label").color, cs("#bk-to-f > label").color],
    pins: [pin("#bk-from-f > label"), pin("#bk-to-f > label")],
    icons: [...document.querySelectorAll(".bk-search :is(.bk-pick, #bk-adds) .icon")].filter((i) => i.getClientRects().length).map((i) => getComputedStyle(i).color),
    pills: [...document.querySelectorAll(".bk-mode label")].map((l) => [getComputedStyle(l).backgroundColor, getComputedStyle(l).color]),
    form: [cs(".bk").backgroundColor, cs(".bk").color],
    radius: [card.borderTopLeftRadius, card.borderTopRightRadius, card.borderBottomRightRadius, card.borderBottomLeftRadius],
    tab: (() => {
      const t = cs("#bk-mode"), q = document.getElementById("bk-mode").getBoundingClientRect(), bar = document.getElementById("bk-search").getBoundingClientRect();
      return [t.position, t.backgroundColor, [t.borderTopLeftRadius, t.borderTopRightRadius, t.borderBottomRightRadius, t.borderBottomLeftRadius].join(" "), t.boxShadow, Math.round(q.bottom - bar.top), Math.round(q.left - bar.left)];
    })(),
  };
};

const TAB = () => {
  const [ret, one, hour] = document.querySelectorAll(".hero__book .bk-mode label");
  const ix = getComputedStyle(ret, "::before");
  return { ix: ix.backgroundColor, at: new DOMMatrix(ix.transform).m41, to: hour.getBoundingClientRect().left - ret.getBoundingClientRect().left, labels: [getComputedStyle(ret).backgroundColor, getComputedStyle(one).backgroundColor, getComputedStyle(hour).backgroundColor] };
};

const SHAPE = () => {
  const grid = (sel) => {
    const boxes = [...document.querySelectorAll(sel)].map((e) => e.getBoundingClientRect());
    return [new Set(boxes.map((b) => Math.round(b.top))).size, new Set(boxes.map((b) => Math.round(b.left))).size];
  };
  const lines = (e) => new Set([...e.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim()).flatMap((n) => {
    const r = document.createRange();
    r.selectNodeContents(n);
    return [...r.getClientRects()].filter((q) => q.width > 0).map((q) => Math.round(q.top));
  })).size;
  const split = (e) => {
    const s = e.firstElementChild.getBoundingClientRect(), r = document.createRange();
    r.selectNodeContents(e.lastChild);
    return r.getBoundingClientRect().top >= s.bottom - 2;
  };
  const words = (e) => {
    const out = [], walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    for (let n; (n = walk.nextNode()); ) if (!n.parentElement.closest(".sr-only")) for (const m of n.data.matchAll(/\S+/g)) {
      const r = document.createRange();
      r.setStart(n, m.index);
      r.setEnd(n, m.index + m[0].length);
      const q = r.getClientRects()[0];
      if (q && q.width) out.push(q);
    }
    return out;
  };
  const lineCount = (e) => words(e).reduce((tops, q) => (tops.some((t) => Math.abs(t - q.top) <= 3) ? tops : [...tops, q.top]), []).length;
  const level = (a, b) => Math.abs(a.getBoundingClientRect().top - b.getBoundingClientRect().top) <= 1;
  const near = (sel) => {
    const els = [...document.querySelectorAll(sel)];
    let min = Infinity;
    for (let i = 1; i < els.length; i++) if (level(els[i - 1], els[i])) for (const a of words(els[i - 1])) for (const b of words(els[i])) if (Math.abs(a.top - b.top) <= 3) min = Math.min(min, b.left - a.right);
    return Math.round(min * 10) / 10;
  };
  const clear = (sel, pick = (e) => e) => {
    const els = [...document.querySelectorAll(sel)];
    let min = Infinity;
    els.forEach((e, i) => {
      const cs = getComputedStyle(e);
      if (cs.borderInlineStartStyle !== "solid") return;
      const x = e.getBoundingClientRect().left;
      for (const q of words(pick(e))) min = Math.min(min, q.left - x - parseFloat(cs.borderInlineStartWidth));
      if (i && level(els[i - 1], e)) for (const q of words(pick(els[i - 1]))) min = Math.min(min, x - q.right);
    });
    return min === Infinity ? null : Math.round(min * 10) / 10;
  };
  const box = (s) => document.querySelector(s).getBoundingClientRect();
  const blocks = [document.getElementById("wait-h").closest("section"), document.querySelector(".perks").parentElement, document.querySelector(".hero .seats")];
  const out = [];
  const clipped = [];
  for (const b of blocks) {
    for (const el of b.querySelectorAll("*")) {
      const r = el.getBoundingClientRect();
      if (r.width && (r.left < -0.5 || r.right > innerWidth + 0.5)) out.push(el.className || el.tagName);
      if (el.matches("p, li, h2, span, small") && !el.closest(".sr-only") && getComputedStyle(el).display !== "inline" && el.scrollWidth > el.clientWidth + 1) clipped.push(el.textContent.trim().slice(0, 40));
    }
  }
  const seats = box(".hero .seats"), amen = box(".amen"), line = box(".seats__line"), list = box(".seats__list"), label = box("#seats-h"), band = document.getElementById("wait-h").closest("section").getBoundingClientRect();
  const tiles = [...document.querySelectorAll(".amen__list > li")];
  const cap = (li) => li.querySelector(":scope > span") || li;
  const caps = tiles.map(cap);
  const rows = new Map();
  for (const li of tiles) {
    const k = Math.round(li.getBoundingClientRect().top);
    rows.set(k, [...(rows.get(k) || []), Math.round(cap(li).getBoundingClientRect().top * 2) / 2]);
  }
  const rule = (e) => getComputedStyle(e).borderInlineStartStyle === "solid" && getComputedStyle(e).borderInlineStartWidth === "1px";
  return {
    page: [document.documentElement.scrollWidth, document.documentElement.clientWidth],
    out,
    clipped,
    waits: grid(".waits > li"),
    seats: grid(".seats__list > li"),
    amen: grid(".amen__list > li"),
    stripFirst: seats.bottom <= band.top,
    oneRowCard: label.right <= list.left && line.right <= list.left,
    heights: [document.getElementById("wait-h").closest("section").getBoundingClientRect().height, amen.height, seats.height].map(Math.round),
    icons: [...new Set(tiles.map((li) => { const r = li.querySelector("svg.icon").getBoundingClientRect(); return `${r.width}x${r.height}`; }))],
    stroke: [...new Set(tiles.map((li) => getComputedStyle(li.querySelector("svg.icon")).strokeWidth))],
    color: [...new Set(tiles.map((li) => getComputedStyle(li.querySelector("svg.icon")).color))],
    baselines: [...rows.values()].filter((tops) => new Set(tops).size > 1),
    capLines: Math.max(...caps.map((c) => Math.round(c.getBoundingClientRect().height / parseFloat(getComputedStyle(c).lineHeight)))),
    wraps: caps.filter((c) => Math.round(c.getBoundingClientRect().height / parseFloat(getComputedStyle(c).lineHeight)) > 1).length,
    tileLines: Math.max(...tiles.map(lineCount)),
    stripGap: near(".amen__list > li"),
    stripClear: clear(".amen__list > li"),
    stripRows: (() => {
      const m = new Map();
      for (const li of tiles) { const r = li.getBoundingClientRect(), k = Math.round(r.top); m.set(k, [...(m.get(k) || []), r]); }
      const all = [...m.values()], mid = (rs) => (Math.min(...rs.map((r) => r.left)) + Math.max(...rs.map((r) => r.right))) / 2;
      return [all.map((rs) => rs.length), Math.round(Math.abs(mid(all.at(-1)) - mid(all[0])) * 10) / 10];
    })(),
    stripEdge: Math.round(Math.min(...tiles.flatMap((li) => words(li)).flatMap((q) => [q.left, innerWidth - q.right]))),
    seatGap: near(".seats__list > li"),
    bandClear: clear(".waits > li"),
    numClear: clear(".waits > li", (e) => e.querySelector(".waits__n")),
    capPx: Math.min(...caps.map((c) => parseFloat(getComputedStyle(c).fontSize))),
    centred: tiles.filter((li) => { const i = li.querySelector("svg.icon").getBoundingClientRect(), c = cap(li).getBoundingClientRect(); return cap(li) === li || Math.abs(i.left + i.width / 2 - (c.left + c.width / 2)) > 1; }).length,
    stripRules: tiles.filter(rule).length,
    waitRules: [...document.querySelectorAll(".waits > li")].filter(rule).length,
    caps: [...document.querySelectorAll(".h-caps")].filter((e) => lines(e) > 1).map((e) => e.textContent.trim()),
    wrapped: [...document.querySelectorAll(".seats__n, .seats__s")].filter((e) => lines(e) > 1).map((e) => e.textContent.trim()),
    wrapped2: [...document.querySelectorAll(".seats__n, .seats__s")].filter((e) => lines(e) > 2).map((e) => e.textContent.trim()),
    split: [...document.querySelectorAll(".waits__n")].filter(split).map((e) => e.textContent.trim()),
    freeHero: [...document.querySelectorAll(".hero li, .hero p")].filter((e) => e.getClientRects().length && /free waiting/i.test(e.textContent)).map((e) => e.textContent.trim()),
    moving: blocks.flatMap((b) => b.getAnimations({ subtree: true })).length,
    L: matchMedia("(min-width: 1024px) and (min-aspect-ratio: 4/3)").matches,
    wrappedN: [...document.querySelectorAll(".seats__n")].filter((e) => lines(e) > 1).map((e) => e.textContent.trim()),
  };
};

const HEADER = () => {
  const words = (e) => {
    const out = [];
    if (!e || !e.getClientRects().length) return out;
    const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    for (let n; (n = walk.nextNode()); ) if (!n.parentElement.closest(".sr-only") && getComputedStyle(n.parentElement).clipPath === "none") for (const m of n.data.matchAll(/\S+/g)) {
      const r = document.createRange();
      r.setStart(n, m.index);
      r.setEnd(n, m.index + m[0].length);
      for (const q of r.getClientRects()) if (q.width > 1 && q.height > 1) out.push(q);
    }
    return out;
  };
  const boxes = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== "hidden").map((e) => e.getBoundingClientRect());
  const brand = [...words(document.querySelector(".site-header__bar .site-header__word")), ...boxes(".site-header__bar .site-header__logo")];
  const rest = [...[".site-header__lines", ".site-nav", ".site-header__desk"].flatMap((s) => words(document.querySelector(s))), ...boxes(".site-header__lines .icon, [data-nav-toggle], .site-header__desk > *")];
  const meet = brand.flatMap((a) => rest.filter((b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5).map((b) => `${Math.round(a.left)} to ${Math.round(a.right)} meets ${Math.round(b.left)} to ${Math.round(b.right)}`));
  const out = [...document.querySelectorAll(".site-header__bar *")].filter((e) => { const r = e.getBoundingClientRect(); return r.width && !e.closest(".sr-only") && (r.left < -0.5 || r.right > innerWidth + 0.5); }).map((e) => e.className || e.tagName);
  return { meet, out };
};

const REV = () => {
  const sc = document.querySelector(".home .rev-scroll"), box = sc.getBoundingClientRect(), lis = [...sc.querySelectorAll(".rev > li")].map((li) => li.getBoundingClientRect());
  return {
    rows: new Set(lis.map((b) => Math.round(b.top))).size,
    even: Math.max(...lis.map((b) => b.height)) - Math.min(...lis.map((b) => b.height)) <= 1,
    shown: lis.filter((b) => b.left >= box.left - 0.5 && b.right <= box.right + 0.5).length,
    spill: [...sc.querySelectorAll(".rev__card")].filter((f) => f.scrollWidth > f.clientWidth + 1 || f.scrollHeight > f.clientHeight + 1).length,
    nav: getComputedStyle(document.querySelector(".home .rev__nav")).display,
    first: Math.round(lis[0].left),
    gutter: parseFloat(getComputedStyle(sc).paddingLeft),
    cover: [...sc.querySelectorAll(".rev__card")].every((f) => { const l = f.querySelector(".rev__link"); return l && getComputedStyle(l, "::after").position === "absolute" && getComputedStyle(f).position === "relative"; }),
  };
};

const NO_GUTTER = () => {
  const s = new CSSStyleSheet();
  s.replaceSync("html{scrollbar-gutter:auto}");
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, s];
};

const CARDS = () => {
  const rows = new Map(), r = (v) => Math.round(v * 2) / 2;
  for (const c of document.querySelectorAll(".home .icards > .icard")) {
    const b = c.getBoundingClientRect(), h = c.querySelector("h3").getBoundingClientRect(), k = Math.round(b.top);
    rows.set(k, [...(rows.get(k) || []), { b, h, space: h.top - c.querySelector(".icard__photo").getBoundingClientRect().bottom }]);
  }
  const all = [...rows.values()];
  return {
    rows: all.map((x) => x.length),
    space: all.map((x) => r(Math.min(...x.map((c) => c.space)))),
    level: all.map((x) => r(Math.max(...x.map((c) => c.h.bottom)) - Math.min(...x.map((c) => c.h.bottom)))),
    apart: all.slice(1).map((x, i) => r(Math.min(...x.map((c) => c.b.top)) - Math.max(...all[i].map((c) => c.b.bottom)))),
  };
};

{
  const light = await chromium.launch();
  const dark = await chromium.launch({ args: ["--blink-settings=forceDarkModeEnabled=true"] });
  const shot = async (browser, route, width, css) => {
    const ctx = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, colorScheme: "dark", reducedMotion: "reduce" });
    if (!css) await ctx.route(/\.css(\?|$)/, (r) => r.abort());
    const p = await ctx.newPage();
    await p.clock.setFixedTime(new Date("2026-12-01T15:00:00-05:00"));
    await p.goto(`${base}${route}`, { waitUntil: "load" });
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(400);
    const png = await p.screenshot();
    await ctx.close();
    return png;
  };
  for (const route of ["/", "/faq", "/book"]) {
    for (const width of [390, 1440]) {
      for (const css of [true, false]) {
        const [a, b] = [await shot(light, route, width, css), await shot(dark, route, width, css)];
        await check(`chromium ${route} at ${width}px${css ? "" : " with every stylesheet blocked"}: with Chrome's forced dark mode on and a dark system theme the page paints exactly as it does without it`, () => assert.ok(a.equals(b), "the forced dark mode repainted the page"));
      }
    }
  }
  await light.close();
  await dark.close();
}

for (const [engine, type] of [["chromium", chromium], ["webkit", webkit], ["firefox", firefox]]) {
  const browser = await type.launch();
  for (const width of WIDTHS) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 } });
    const p = await ctx.newPage();
    await p.addInitScript(NO_GUTTER);
    if (engine === "chromium") await p.addInitScript(() => {
      window.__cls = 0;
      new PerformanceObserver((list) => { for (const e of list.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: "layout-shift", buffered: true });
    });
    await p.goto(`${base}/`, { waitUntil: "load" });
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(200);
    const s = await p.evaluate(SHAPE);
    const phone = width < 600, wide = width >= 1024, L = s.L;
    const rv = await p.evaluate(REV);
    await check(`${engine} ${width}px: the reviews are one row of cards of equal height starting at the page margin with ${width < 600 ? "one" : width < 1024 ? "two" : "at least three"} fully in view, the next one peeking, each card one link to Google, nothing spilling out, and the previous and next buttons shown`, () => {
      assert.deepEqual([rv.rows, rv.spill], [1, 0]);
      assert.ok(width < 1024 ? rv.shown === (width < 600 ? 1 : 2) : rv.shown >= 3, `${rv.shown} cards fully in view`);
      assert.ok(rv.even, "the cards differ in height");
      assert.notEqual(rv.nav, "none");
      assert.ok(Math.abs(rv.first - rv.gutter) <= 1 && rv.gutter <= 48, `the first card starts at ${rv.first}, the page margin is ${rv.gutter}`);
      assert.ok(rv.cover, "a card is not one link to the reviews on Google");
    });
    await check(`${engine} ${width}px: the waiting band, child seats and amenities fit the screen with no sideways scroll and no clipped text`, () => {
      assert.ok(s.page[0] <= s.page[1], `the page is ${s.page[0]}px wide in ${s.page[1]}px`);
      assert.deepEqual(s.out, []);
      assert.deepEqual(s.clipped, []);
    });
    await check(`${engine} ${width}px: the times and the seats are each one row of 3, the amenities are ${wide ? "one row of 8" : width < 360 ? "3 rows of 3, 3 and 2 with the last 2 centred, every word at least 24 px from the screen edges" : "2 rows of 4"}, the child seats card ends above the waiting band${L ? ", with its heading and line left of the seats" : ""}`, () => {
      assert.deepEqual([s.waits, s.seats, s.amen], [[1, 3], [1, 3], wide ? [1, 8] : width < 360 ? [3, 5] : [2, 4]]);
      if (width < 360) {
        assert.deepEqual(s.stripRows[0], [3, 3, 2]);
        assert.ok(s.stripRows[1] <= 1, `the last row sits ${s.stripRows[1]}px off the centre of the first`);
        assert.ok(s.stripEdge >= 24, `a word of the strip sits ${s.stripEdge}px from the screen edge`);
      }
      assert.ok(s.stripFirst, "the child seats card does not end above the waiting band");
      if (L) assert.ok(s.oneRowCard, "the heading and the line do not sit left of the seats");
      assert.equal(s.moving, 0);
    });
    await check(`${engine} ${width}px: the strip reads at a glance, gold icons of one size and stroke centred over captions of at most two lines and at least ${phone ? 13 : 14} px that start on one baseline per row, with ${wide ? "7 thin rules between the 8 tiles" : width >= 375 ? "thin rules between the columns" : "no rules"} and 2 rules between the 3 times`, () => {
      assert.equal(s.icons.length, 1, s.icons.join(" "));
      assert.deepEqual(s.stroke, ["1.5px"]);
      assert.deepEqual(s.color, [GOLD_700], "the strip icons are not all gold");
      assert.equal(s.centred, 0, "an icon is off the centre of its caption");
      assert.deepEqual(s.baselines, []);
      assert.ok(s.capLines <= 2, `a caption runs to ${s.capLines} lines`);
      assert.ok(s.capPx >= (phone ? 13 : 14), `a caption is ${s.capPx}px`);
      assert.equal(s.stripRules, wide ? 7 : width >= 375 ? 6 : 0);
      assert.equal(s.waitRules, 2);
    });
    await check(`${engine} ${width}px: no strip tile runs past ${width >= 480 ? 2 : 3} lines with its small line${wide ? ", no caption wraps alone in the row of 8" : ""}, and neighbouring captions keep at least 8 px apart and ${width >= 390 ? 8 : 6} px clear of a rule`, () => {
      assert.ok(s.tileLines <= (width >= 480 ? 2 : 3), `a tile runs to ${s.tileLines} lines`);
      if (wide) assert.notEqual(s.wraps, 1, "one caption wraps alone on a wide screen");
      assert.ok(s.stripGap >= 8, `two captions sit ${s.stripGap}px apart`);
      assert.ok(s.stripClear === null || s.stripClear >= (width >= 390 ? 8 : 6), `a caption sits ${s.stripClear}px from a rule`);
    });
    await check(`${engine} ${width}px: the three seats keep at least 14 px between their lines, every line of the band at least 5 px clear of its rules and every number at least ${width >= 360 ? 9 : 7} px`, () => {
      assert.ok(s.seatGap >= 14, `two seat lines sit ${s.seatGap}px apart`);
      assert.ok(s.bandClear >= 5, `a line of the band sits ${s.bandClear}px from a rule`);
      assert.ok(s.numClear >= (width >= 360 ? 9 : 7), `a number of the band sits ${s.numClear}px from a rule`);
    });
    await check(`${engine} ${width}px: compact, the band is at most ${phone ? 320 : 440} px tall, the strip at most ${wide ? 130 : width < 360 ? 320 : 230} px and the child seats card at most ${L ? 200 : 360} px`, () => {
      const [band, strip, card] = s.heights;
      assert.ok(band <= (phone ? 320 : 440) && strip <= (wide ? 130 : width < 360 ? 320 : 230) && card <= (L ? 200 : 360), JSON.stringify(s.heights));
    });
    await check(`${engine} ${width}px: every heading stays on one line and every number keeps its min beside it${width >= 360 ? ", and every seat name and Free on request stays on one line" : ""}${L ? " (in L Free on request takes two lines)" : ""}`, () => {
      assert.deepEqual(s.caps, []);
      assert.deepEqual(s.split, [], "min drops below its number");
      if (L) assert.deepEqual([s.wrappedN, s.wrapped2], [[], []]);
      else if (width >= 360) assert.deepEqual(s.wrapped, []);
    });
    await check(`${engine} ${width}px: free waiting is said once, by the band, not by the trust row of the hero form above it`, () => assert.deepEqual(s.freeHero, []));
    if (!phone) {
      const c = await p.evaluate(CARDS), two = width < 1280;
      await check(`${engine} ${width}px: the four service cards sit in ${two ? "two rows of two, 24 px apart" : "one row"}, the titles in each row line up at the bottom and the longest starts 16 px below its photo`, () =>
        assert.deepEqual(c, { rows: two ? [2, 2] : [4], space: two ? [16, 16] : [16], level: two ? [0, 0] : [0], apart: two ? [24] : [] }));
    }
    if (engine === "chromium" && [390, 1440].includes(width)) {
      const cls = await p.evaluate(() => window.__cls);
      await check(`${engine} ${width}px: CLS on load is 0`, () => assert.equal(cls, 0));
    }
    await p.addStyleTag({ content: SPACING });
    await p.waitForTimeout(100);
    const t = await p.evaluate(SHAPE);
    const hd = await p.evaluate(HEADER);
    await check(`${engine} ${width}px: with the WCAG text spacing the header brand still clears the ${width < 1024 ? "phone, WhatsApp and email lines and the menu button" : "links and the pills"}, and nothing in the header bar leaves the screen`, () => {
      assert.deepEqual(hd.meet, []);
      assert.deepEqual(hd.out, []);
    });
    await check(`${engine} ${width}px: with the WCAG text spacing the band, the strip and the child seats card still fit, no sideways scroll and no clipped text`, () => {
      assert.ok(t.page[0] <= t.page[1], `the page is ${t.page[0]}px wide in ${t.page[1]}px`);
      assert.deepEqual(t.out, []);
      assert.deepEqual(t.clipped, []);
    });
    await ctx.close();
  }

  for (const width of [390, 1440]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
    const p = await ctx.newPage();
    await p.goto(`${base}/`, { waitUntil: "load" });
    await p.evaluate(() => document.fonts.ready);
    await p.waitForFunction(() => document.getElementById("book-form").classList.contains("is-js"));
    const c = await p.evaluate(CARD);
    await check(`${engine} ${width}px: the homepage booking card is solid ink with a 1px gold-500 edge over the whole search part, no blur, ${width < 1024 ? "16px padding and 16px corners" : "14px, 24px and 16px padding and 16px corners but the top left one, where the trip type tab stands on it"}, white labels with a 16px gold-300 pin before Pickup location and Drop-off location, gold-300 calendar, clock and plus icons, and One way a gold-300 pill with ink text`, () => {
      assert.deepEqual(c.card, ['""', INK, "none", "0px 0px 0px 0px", width < 1024 ? "16px" : "0px", "none"]);
      assert.deepEqual(c.radius, [width < 1024 ? "16px" : "0px", "16px", "16px", "16px"]);
      assert.ok(c.edge.startsWith(`${GOLD_500} 0px 0px 0px 1px inset`), c.edge);
      assert.equal(c.padding, width < 1024 ? "16px" : "14px 24px 16px");
      if (width >= 1024) assert.deepEqual(c.tab, ["absolute", INK, "14px 14px 0px 0px", `${GOLD_500} 1px 1px 0px 0px inset, ${GOLD_500} -1px 0px 0px 0px inset`, 1, 0]);
      assert.deepEqual(c.labels, [WHITE, WHITE]);
      assert.deepEqual(c.pins, Array(2).fill(['""', "16px", "16px", GOLD_300, true]));
      assert.deepEqual(c.icons, Array(3).fill(GOLD_300));
      assert.deepEqual(c.pills, [[GOLD_300, INK], [CLEAR, WHITE], [CLEAR, WHITE]]);
    });
    await ctx.close();
  }

  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const p = await ctx.newPage();
    await p.goto(`${base}/`, { waitUntil: "load" });
    await p.evaluate(() => document.fonts.ready);
    await p.waitForFunction(() => document.getElementById("book-form").classList.contains("is-js"));
    await p.click("label[for=bk-hour]");
    await p.waitForTimeout(60);
    const mid = await p.evaluate(TAB);
    await p.waitForTimeout(500);
    const end = await p.evaluate(TAB);
    await check(`${engine} 390x844: 60 ms after a tap on By the hour the gold pill is the sliding indicator and no label turns gold, then it rests under By the hour`, () => {
      assert.deepEqual([mid.ix, ...mid.labels], [GOLD_300, CLEAR, CLEAR, CLEAR]);
      assert.deepEqual([end.ix, ...end.labels], [GOLD_300, CLEAR, CLEAR, CLEAR]);
      assert.ok(Math.abs(end.at - end.to) <= 1.5, `the indicator rests at ${end.at}px, By the hour starts at ${end.to}px`);
    });
    await ctx.close();
  }

  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, javaScriptEnabled: false });
    const p = await ctx.newPage();
    await p.goto(`${base}/`, { waitUntil: "load" });
    const c = await p.evaluate(CARD);
    await check(`${engine} 390px without JavaScript: the homepage form stays the white card with ink labels, no ink card and no pins`, () => {
      assert.deepEqual([c.card[0], ...c.pins.map(([content]) => content)], ["none", "none", "none"]);
      assert.deepEqual([c.form, c.labels], [[WHITE, INK], [INK, INK]]);
    });
    await ctx.close();
  }

  for (const width of [390, 1440]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
    for (const path of ["/locations/jfk-airport", "/locations/manhattan"]) {
      const p = await ctx.newPage();
      await p.goto(`${base}${path}`, { waitUntil: "load" });
      await p.waitForFunction(() => document.getElementById("book-form").classList.contains("is-js"));
      const c = await p.evaluate(CARD);
      await check(`${engine} ${width}px ${path}: the widget pages wear the homepage card in their banner, solid ink with a 1px gold-500 edge over the whole search part, no blur, ${width < 1024 ? "16px" : "12px, 24px and 24px"} padding, white labels with the gold-300 pins, gold-300 calendar, clock and plus icons, and One way a gold-300 pill with ink text`, () => {
        assert.deepEqual(c.card, ['""', INK, "none", "0px 0px 0px 0px", "16px", "none"]);
        assert.ok(c.edge.startsWith(`${GOLD_500} 0px 0px 0px 1px inset`), c.edge);
        assert.equal(c.padding, width < 1024 ? "16px" : "12px 24px 24px");
        assert.deepEqual(c.labels, [WHITE, WHITE]);
        assert.deepEqual(c.pins, Array(2).fill(['""', "16px", "16px", GOLD_300, true]));
        assert.deepEqual(c.icons, Array(3).fill(GOLD_300));
        assert.deepEqual(c.pills, [[GOLD_300, INK], [CLEAR, WHITE], [CLEAR, WHITE]]);
      });
      await p.close();
    }
    await ctx.close();
  }

  for (const width of [390, 1440]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
    const p = await ctx.newPage();
    await p.goto(`${base}/`, { waitUntil: "load" });
    await p.evaluate(() => document.fonts.ready);
    const e = await p.evaluate(() => {
      const look = (el) => { const s = getComputedStyle(el); return [s.fontFamily.split(",")[0].replace(/"/g, ""), s.fontWeight, s.fontSize, s.lineHeight, s.textTransform, s.letterSpacing, s.color]; };
      const ground = (el) => { for (let n = el; n; n = n.parentElement) { const c = getComputedStyle(n).backgroundColor; if (c !== "rgba(0, 0, 0, 0)") return c; } return "rgb(255, 255, 255)"; };
      const muted = document.createElement("i");
      muted.style.color = "var(--muted)";
      document.body.append(muted);
      const all = [...document.querySelectorAll("main .section .eyebrow")].filter((x) => !x.closest("form"));
      return { muted: getComputedStyle(muted).color, labels: all.filter((x) => !x.closest(".slide")).map((x) => [x.textContent.trim(), look(x), ground(x)]), slides: all.filter((x) => x.closest(".slide")).map(look) };
    });
    await check(`${engine} ${width}px: the six section labels of the page share the banner's gold capitals, Geist 600 12/16 with 0.16em tracking, at 4.5 to 1 or more on their band, and the class names on the fleet cards stay 14/20 muted words`, () => {
      const chan = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      const light = (c) => { const [r, g, b] = c.match(/[\d.]+/g).map(Number); return 0.2126 * chan(r) + 0.7152 * chan(g) + 0.0722 * chan(b); };
      const ratio = (a, b) => { const [x, y] = [light(a), light(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
      assert.deepEqual(e.labels.map(([name, look]) => [name, look]), ["Services", "Fleet", "How it works", "Reviews", "Coverage", "Contact"].map((name) => [name, ["Geist", "600", "12px", "16px", "uppercase", "1.92px", GOLD_700]]));
      for (const [name, look, ground] of e.labels) assert.ok(ratio(look[6], ground) >= 4.5, `${name} ${ratio(look[6], ground).toFixed(2)} on ${ground}`);
      assert.equal(e.slides.length, 7);
      for (const look of e.slides) assert.deepEqual([look[1], look[2], look[3], look[4], look[6]], ["500", "14px", "20px", "none", e.muted]);
    });
    await ctx.close();
  }

  for (const width of [390, 1440]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 } });
    const p = await ctx.newPage();
    await p.goto(`${base}/`, { waitUntil: "load" });
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(200);
    const m = await p.evaluate(() => {
      const cs = (s, pseudo) => getComputedStyle(document.querySelector(s), pseudo || null);
      const box = (s) => document.querySelector(s).getBoundingClientRect();
      return {
        h1: cs(".hero > h1").color, gold: cs(".hero__gold").color, tags: [cs(".hero__tags").color, cs(".hero__tags--svc").color], label: cs("#bk-from-f > label").color,
        card: cs(".hero__book > .bk > .bk-search", "::before").backgroundColor, header: cs(".site-header__brand").color, bar: cs(".site-header").backgroundColor, floor: cs(".hero").backgroundColor,
        h1Left: box(".hero > h1").left, barLeft: box("#bk-search").left,
      };
    });
    await check(`${engine} ${width}px: the headline reads ink, First Class the warm gold #946620, ${width < 1024 ? "the two lines ink" : "the service line gold-700"}, the pickup label white on the black card${width < 1024 ? ", and the header brand white on the ink header bar" : " and the header brand ink"}`, () => {
      assert.deepEqual([m.h1, m.gold, ...m.tags, m.label, m.card], [INK, FIRST_CLASS, INK, width < 1024 ? INK : GOLD_700, WHITE, INK]);
      assert.deepEqual(width < 1024 ? [m.header, m.bar] : [m.header], width < 1024 ? [WHITE, INK] : [INK]);
    });
    if (width >= 1024) await check(`${engine} ${width}px: the headline lines up with the booking card`, () => assert.ok(Math.abs(m.h1Left - m.barLeft) < 1, `${m.h1Left} vs ${m.barLeft}`));
    else await check(`${engine} ${width}px: the hero floor is cream`, () => assert.equal(m.floor, CREAM));
    await ctx.close();
  }

  for (const [width, height] of [[1024, 768], [1280, 720], [1366, 768], [1440, 900], [1920, 1080], [2560, 1440], [2560, 1080], [1920, 800], [320, 568], [360, 780], [390, 844], [430, 932], [768, 1024]]) {
    const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce" });
    await ctx.route(/\/fleet\/home-hero[^/]*$/, (r) => r.fulfill({ contentType: "image/svg+xml", body: /\/home-hero-phone-/.test(r.request().url()) ? BLACK(1200, 1800) : BLACK(3000, 2000) }));
    const p = await ctx.newPage();
    await p.goto(`${base}/`, { waitUntil: "load" });
    await p.evaluate(() => document.fonts.ready);
    await p.waitForFunction(() => document.documentElement.classList.contains("hdr-ready"));
    await p.waitForTimeout(400);
    const zone = await p.evaluate(() => (document.querySelector(".hero__photo picture img").currentSrc.includes("/home-hero-phone-") ? "phone" : "desk"));
    const clip = await p.evaluate(([x0, x1, y0, y1]) => {
      const img = document.querySelector(".hero__photo picture img");
      const ib = img.getBoundingClientRect(), cs = getComputedStyle(img);
      const s = Math.max(ib.width / img.naturalWidth, ib.height / img.naturalHeight), w = img.naturalWidth * s, h = img.naturalHeight * s;
      const at = (v, free) => (v.endsWith("%") ? (free * parseFloat(v)) / 100 : parseFloat(v));
      const [px, py] = cs.objectPosition.split(" ");
      const ox = ib.left + at(px, ib.width - w), oy = ib.top + at(py, ib.height - h);
      const x = Math.ceil(ox + x0 * w), y = Math.ceil(oy + y0 * h);
      return { x, y, width: Math.floor(ox + x1 * w) - x, height: Math.floor(oy + y1 * h) - y };
    }, ZONES[zone]);
    const png = await p.screenshot({ clip, type: "png" });
    const lit = await p.evaluate(async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const cv = document.createElement("canvas");
      cv.width = img.width;
      cv.height = img.height;
      const g = cv.getContext("2d");
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, cv.width, cv.height).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (Math.max(d[i], d[i + 1], d[i + 2]) > 8) n++;
      return n;
    }, `data:image/png;base64,${png.toString("base64")}`);
    const [x0, x1, y0, y1] = ZONES[zone];
    await check(`${engine} ${width}x${height}: nothing covers the ${zone} photo's subject zone (x ${x0} to ${x1}, y ${y0} to ${y1} of the photo), no veil, no menu and no text`, () =>
      assert.equal(lit, 0, `${lit} of ${clip.width * clip.height} pixels of the zone are covered`));
    await ctx.close();
  }

  if (engine === "chromium") {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, forcedColors: "active" });
    const p = await ctx.newPage();
    await p.goto(`${base}/`, { waitUntil: "load" });
    const border = await p.evaluate(() => getComputedStyle(document.querySelector(".hero .seats")).borderTopStyle);
    await check(`${engine}: with forced colors the child seats card keeps an outline`, () => assert.equal(border, "solid"));
    const f = await p.evaluate(() => {
      const sys = (c) => {
        const d = document.createElement("div");
        d.style.cssText = `forced-color-adjust:none;background:${c}`;
        document.body.append(d);
        const v = getComputedStyle(d).backgroundColor;
        d.remove();
        return v;
      };
      return {
        card: getComputedStyle(document.getElementById("bk-search"), "::before").display,
        pill: getComputedStyle(document.querySelector("label[for=bk-return]")).backgroundColor,
        pins: ["#bk-from-f", "#bk-to-f"].map((s) => getComputedStyle(document.querySelector(`${s} > label`), "::before").backgroundColor),
        highlight: sys("Highlight"),
        text: sys("CanvasText"),
      };
    });
    await check(`${engine}: with forced colors the homepage card keeps the Highlight pill and paints both pins in CanvasText`, () => {
      assert.equal(f.card, "none");
      assert.equal(f.pill, f.highlight);
      assert.deepEqual(f.pins, [f.text, f.text]);
    });
    const tab = await p.evaluate(() => {
      const t = document.getElementById("bk-mode"), cs = getComputedStyle(t), a = t.getBoundingClientRect(), b = document.querySelector(".hero__book > .bk").getBoundingClientRect();
      return { sides: [cs.borderTopStyle, cs.borderRightStyle, cs.borderBottomStyle, cs.borderLeftStyle], left: a.left - b.left, joint: a.bottom - b.top };
    });
    await check(`${engine}: with forced colors at 1440 the trip type tab keeps its outline on top and both sides, open into the bar and flush with its left edge`, () =>
      assert.deepEqual(tab, { sides: ["solid", "solid", "none", "solid"], left: 0, joint: 2 }));
    await ctx.close();
    const fc = await browser.newContext({ viewport: { width: 390, height: 844 }, forcedColors: "active" });
    const q = await fc.newPage();
    await q.goto(`${base}/`, { waitUntil: "load" });
    const fb = await q.evaluate(() => [document.querySelector(".hero__photo").getBoundingClientRect().bottom, document.getElementById("bk-search").getBoundingClientRect().top]);
    await check(`${engine}: with forced colors at 390 the photo ends at or above the top of the booking card`, () => assert.ok(fb[0] <= fb[1] + 0.5, `photo ends ${fb[0]}, card ${fb[1]}`));
    await fc.close();
  }
  {
    const ctx = await browser.newContext({ viewport: { width: 1331, height: 1000 } });
    const p = await ctx.newPage();
    await p.goto(`${base}/`, { waitUntil: "load" });
    await p.evaluate(() => document.fonts.ready);
    const seen = [];
    for (const [width, height] of [[1023, 1000], [1331, 1000], [390, 844], [1440, 900], [1023, 1000], [1331, 1000]]) {
      await p.setViewportSize({ width, height });
      await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      await p.waitForTimeout(50);
      seen.push(await p.evaluate(() => [innerWidth, document.documentElement.classList.contains("is-scrolled")]));
    }
    await check(`${engine}: resized at the top of the page across 1024px, the header takes the state of a fresh load at each size`, () =>
      assert.deepEqual(seen, [[1023, true], [1331, false], [390, true], [1440, false], [1023, true], [1331, false]]));
    await ctx.close();
  }
  for (const [viewport, js] of [[{ width: 1440, height: 900 }, true], [{ width: 390, height: 844 }, true], [{ width: 1440, height: 900 }, false]]) {
    const ctx = await browser.newContext({ viewport, javaScriptEnabled: js });
    const p = await ctx.newPage();
    await p.goto(`${base}/`, { waitUntil: "load" });
    const read = () => p.evaluate(() => { const sc = document.querySelector(".home .rev-scroll"), b = [...document.querySelectorAll(".home .rev__nav button")], last = [...sc.querySelectorAll(".rev > li")].at(-1).getBoundingClientRect(); return { x: Math.round(sc.scrollLeft), more: sc.scrollWidth > sc.clientWidth, off: b.map((x) => x.getAttribute("aria-disabled")), nav: getComputedStyle(b[0].parentElement).display, end: last.right <= sc.getBoundingClientRect().right + 0.5 }; });
    if (!js) {
      const s = await read();
      await check(`${engine} without javascript: the reviews row still scrolls sideways and the previous and next buttons are hidden`, () => assert.deepEqual([s.more, s.nav], [true, "none"]));
      await ctx.close();
      continue;
    }
    await p.evaluate(() => document.querySelector(".home .rev-scroll").scrollIntoView({ block: "center" }));
    await p.waitForTimeout(300);
    const start = await read();
    await p.click('.home .rev__nav button[data-rev="1"]');
    await p.waitForTimeout(900);
    const next = await read();
    await p.evaluate(() => { const sc = document.querySelector(".home .rev-scroll"); sc.scrollLeft = sc.scrollWidth; });
    await p.waitForTimeout(400);
    const end = await read();
    await p.click('.home .rev__nav button[data-rev="-1"]');
    await p.waitForTimeout(900);
    const back = await read();
    await check(`${engine} ${viewport.width}x${viewport.height}: Next moves the reviews on by one card, the end turns Next off and shows the last card whole, and Previous moves back`, () => {
      assert.deepEqual([start.x, start.off], [0, ["true", "false"]]);
      assert.ok(next.x > 0 && next.off[0] === "false", `after Next the row is at ${next.x}, Previous ${next.off[0]}`);
      assert.deepEqual([end.off[1], end.end], ["true", true]);
      assert.ok(back.x < end.x && back.off[1] === "false", `after Previous the row is at ${back.x} from ${end.x}, Next ${back.off[1]}`);
    });
    await ctx.close();
  }
  {
    const SEATS = () => {
      const c = document.querySelector(".hero > .seats"), els = [...c.querySelectorAll(":scope > .seats__list > li, :scope > .seats__s, :scope > .seats__more")];
      return { rv: c.dataset.rv ?? null, op: els.map((e) => getComputedStyle(e).opacity), anims: c.getAnimations({ subtree: true }).map((a) => a.animationName).sort(), tops: els.map((e) => Math.round(e.getBoundingClientRect().top + scrollY)) };
    };
    const open = async (o) => {
      const ctx = await browser.newContext(o);
      const p = await ctx.newPage();
      await p.goto(`${base}/`, { waitUntil: "load" });
      if (o.javaScriptEnabled !== false) await p.evaluate(() => document.fonts.ready);
      await p.waitForTimeout(200);
      return { ctx, p, at: await p.evaluate(SEATS) };
    };
    for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
      const { ctx, p, at } = await open({ viewport });
      await p.evaluate(() => document.querySelector(".hero > .seats > .seats__list").scrollIntoView({ block: "center" }));
      await p.waitForFunction(() => document.querySelector(".hero > .seats").getAnimations({ subtree: true }).length > 0, null, { timeout: 2000 }).catch(() => {});
      const run = await p.evaluate(SEATS);
      await p.evaluate(() => Promise.all(document.querySelector(".hero > .seats").getAnimations({ subtree: true }).map((a) => a.finished)));
      const rest = await p.evaluate(SEATS);
      await check(`${engine} ${viewport.width}x${viewport.height}: the seats, the price and the link stay visible and still as the card scrolls into view, each seat sends out a gold ring, and only the word available shimmers, with a gold star`, () => {
        assert.deepEqual([at.rv, at.op, at.anims], ["0", ["1", "1", "1", "1", "1"], []]);
        assert.equal(run.rv, "1");
        assert.deepEqual(run.anims, ["seat-ring", "seat-ring", "seat-ring", "seat-sheen", "seat-star"]);
        assert.deepEqual([run.op, run.tops], [["1", "1", "1", "1", "1"], at.tops]);
        assert.deepEqual([rest.op, rest.anims], [["1", "1", "1", "1", "1"], []]);
        assert.deepEqual(rest.tops, at.tops);
      });
      if (viewport.width === 1440) {
        const box = await p.evaluate(() => JSON.stringify(document.querySelector(".hero > .seats li:nth-child(2) .seats__art").getBoundingClientRect()));
        await p.hover(".hero > .seats li:nth-child(2)");
        await p.waitForTimeout(120);
        const spark = await p.evaluate(() => { const li = document.querySelector(".hero > .seats li:nth-child(2)"), a = li.querySelector(".seats__art"), s = getComputedStyle(a); return [[...new Set(li.getAnimations({ subtree: true }).map((x) => x.animationName))].sort(), s.translate, s.boxShadow, JSON.stringify(a.getBoundingClientRect())]; });
        await check(`${engine} 1440x900: hovering a child seat makes it sparkle, its icon glows and a star twinkles on the ring, and the medallion does not move`, () => assert.deepEqual(spark, [["seat-glow", "seat-star"], "none", "none", box]));
      }
      await ctx.close();
    }
    {
      const { ctx, p, at } = await open({ viewport: { width: 1440, height: 900 } });
      await p.emulateMedia({ media: "print" });
      const printed = await p.evaluate(SEATS);
      await check(`${engine}: printed before the card scrolls into view, every seat, the price and the link print`, () => {
        assert.equal(at.rv, "0");
        assert.deepEqual(printed.op, ["1", "1", "1", "1", "1"]);
      });
      await ctx.close();
    }
    {
      const { ctx, p } = await open({ viewport: { width: 1440, height: 900 }, forcedColors: "active" });
      await p.evaluate(() => document.querySelector(".hero > .seats > .seats__list").scrollIntoView({ block: "center" }));
      await p.waitForTimeout(300);
      const fc = await p.evaluate(SEATS);
      await check(`${engine} with forced colors: the child seats show at once and never animate`, () => assert.deepEqual([fc.op, fc.anims], [["1", "1", "1", "1", "1"], []]));
      await ctx.close();
    }
    for (const [name, o] of [["with reduced motion", { viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" }], ["without javascript", { viewport: { width: 1440, height: 900 }, javaScriptEnabled: false }], ["with the seats on screen at load", { viewport: { width: 1024, height: 1366 } }]]) {
      const { ctx, p, at } = await open(o);
      await p.evaluate(() => document.querySelector(".hero > .seats > .seats__list").scrollIntoView({ block: "center" }));
      await p.waitForTimeout(300);
      const after = await p.evaluate(SEATS);
      await check(`${engine} ${name}: the child seats show at once and never animate`, () => {
        for (const s of [at, after]) assert.deepEqual([s.rv, s.op, s.anims], [null, ["1", "1", "1", "1", "1"], []]);
      });
      await ctx.close();
    }
  }
  if (engine === "chromium") {
    const PETS = () => {
      const q = (s) => document.querySelector(s);
      const box = (e) => e.getBoundingClientRect();
      const lines = (e) => new Set([...e.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim()).flatMap((n) => {
        const r = document.createRange();
        r.selectNodeContents(n);
        return [...r.getClientRects()].filter((x) => x.width > 0).map((x) => Math.round(x.top));
      })).size;
      const card = q(".hero > .pets"), seats = q(".hero > .seats"), c = box(card), s = box(seats), band = box(q("#wait-h").closest("section"));
      const cs = getComputedStyle(card), ss = getComputedStyle(seats);
      const parts = [".pets__h", ".pets__line", ".pets__list", ".pets__svc", ".pets__checks", ".pets__more"].map((x) => box(card.querySelector(`:scope > ${x}`)));
      const dogs = [...card.querySelectorAll(".pets__list > li")].map(box);
      const out = [], clipped = [];
      for (const el of card.querySelectorAll("*")) {
        const r = box(el);
        if (r.width && (r.left < c.left - 0.5 || r.right > c.right + 0.5 || r.left < -0.5 || r.right > innerWidth + 0.5)) out.push(el.className.baseVal ?? el.className);
        if (el.matches("p, li, h2, span, b") && !el.closest(".sr-only") && getComputedStyle(el).display !== "inline" && el.scrollWidth > el.clientWidth + 1) clipped.push(el.textContent.trim().slice(0, 40));
      }
      const px = (e, p) => getComputedStyle(e)[p];
      return {
        page: [document.documentElement.scrollWidth, document.documentElement.clientWidth],
        out,
        clipped,
        gap: Math.round((c.top - s.bottom) * 10) / 10,
        edges: [Math.round(c.left - s.left), Math.round(c.width - s.width)],
        frame: [cs.paddingTop, cs.paddingLeft, cs.borderTopLeftRadius, cs.borderTopWidth, cs.backgroundImage.startsWith("linear-gradient") && cs.backgroundImage.includes("conic-gradient"), cs.boxShadow].join(" ") === [ss.paddingTop, ss.paddingLeft, ss.borderTopLeftRadius, ss.borderTopWidth, ss.backgroundImage.startsWith("linear-gradient") && ss.backgroundImage.includes("conic-gradient"), ss.boxShadow].join(" "),
        gold: cs.backgroundImage.includes("conic-gradient"),
        rings: [...card.querySelectorAll(".pets__art")].map((e) => `${Math.round(box(e).width)}x${Math.round(box(e).height)} ${px(e, "borderTopColor")} ${px(e, "borderTopLeftRadius")}`),
        seatRing: (() => { const e = seats.querySelector(".seats__art"); return `${Math.round(box(e).width)}x${Math.round(box(e).height)} ${px(e, "borderTopColor")} ${px(e, "borderTopLeftRadius")}`; })(),
        icons: [...card.querySelectorAll(".pets__art .icon")].map((e) => [Math.round(box(e).width), px(e, "color"), px(e, "strokeWidth")].join(" ")),
        seatIcon: (() => { const e = seats.querySelector(".seats__art .icon"); return [Math.round(box(e).width), px(e, "color"), px(e, "strokeWidth")].join(" "); })(),
        paw: (() => { const e = card.querySelector(".pets__paw"), h = box(card.querySelector(".pets__h")); const r = box(e); return [Math.round(r.width), Math.round(r.height), px(e, "borderTopLeftRadius"), r.top >= h.top - 0.5 && r.bottom <= h.bottom + 0.5]; })(),
        price: [...card.querySelectorAll(".pets__s b")].map((e) => [px(e, "fontSize"), px(e, "color")].join(" ")),
        seatPrice: [px(seats.querySelector(".seats__s b"), "fontSize"), px(seats.querySelector(".seats__s b"), "color")].join(" "),
        title: [px(card.querySelector(".pets__h"), "fontSize"), px(card.querySelector(".pets__h > span"), "fontStyle"), px(card.querySelector(".pets__h > span"), "color")].join(" "),
        seatTitle: [px(seats.querySelector(".seats__h"), "fontSize"), px(seats.querySelector(".seats__h > span"), "fontStyle"), px(seats.querySelector(".seats__h > span"), "color")].join(" "),
        dogRow: [new Set(dogs.map((d) => Math.round(d.top))).size, new Set(dogs.map((d) => Math.round(d.left))).size],
        dogGap: (() => { const [a, b] = [...card.querySelectorAll(".pets__list > li")].map((li) => { const r = document.createRange(); r.selectNodeContents(li.querySelector(".pets__s")); return r.getBoundingClientRect(); }); return Math.round(b.left - a.right); })(),
        parts: parts.map((r) => [Math.round(r.top), Math.round(r.bottom), Math.round(r.left), Math.round(r.right)]),
        wrapped: [...card.querySelectorAll(".pets__h, .pets__n, .pets__s")].filter((e) => lines(e) > 1).map((e) => e.textContent.trim()),
        height: Math.round(c.height),
        above: c.bottom <= band.top,
        columns: [[".pets__list", ".seats__list"], [".pets__svc", ".seats__s"]].map(([a, b]) => Math.round(box(card.querySelector(a)).left - box(seats.querySelector(b)).left)),
        textEdges: [...card.querySelectorAll(":scope > .pets__svc, :scope > .pets__checks > li")].map((e) => { const r = document.createRange(); r.selectNodeContents([...e.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim())); return Math.round(r.getBoundingClientRect().left); }),
      };
    };
    for (const width of [320, 390, 768, 1024, 1200, 1440]) {
      const ctx = await browser.newContext({ viewport: { width, height: 900 } });
      const p = await ctx.newPage();
      await p.addInitScript(NO_GUTTER);
      await p.addInitScript(() => {
        window.__cls = 0;
        new PerformanceObserver((list) => { for (const e of list.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: "layout-shift", buffered: true });
      });
      await p.goto(`${base}/`, { waitUntil: "load" });
      await p.evaluate(() => document.fonts.ready);
      await p.waitForTimeout(200);
      const m = await p.evaluate(PETS);
      const L = width >= 1024;
      await check(`${engine} ${width}px: the pets card follows the child seats card 16 px below it at the same width, with the same padding, radius, gold metallic edge and shadow, and ends above the waiting band`, () => {
        assert.deepEqual([m.gap, m.edges, m.frame, m.gold, m.above], [16, [0, 0], true, true, true]);
      });
      await check(`${engine} ${width}px: the pets card has no sideways scroll, nothing outside the card and no clipped text`, () => {
        assert.ok(m.page[0] <= m.page[1], `the page is ${m.page[0]}px wide in ${m.page[1]}px`);
        assert.deepEqual([m.out, m.clipped], [[], []]);
      });
      await check(`${engine} ${width}px: the small and large dog sit side by side in gold rings and icons the size, colour and stroke of the child seats, the prices in the seats' gold menu figures, the heading in the seats' type with rides in upright gold beside a 40 px paw ring`, () => {
        assert.deepEqual(m.rings, [m.seatRing, m.seatRing]);
        assert.deepEqual(m.icons, [m.seatIcon, m.seatIcon]);
        assert.deepEqual(m.price, [m.seatPrice, m.seatPrice]);
        assert.equal(m.title, m.seatTitle);
        assert.deepEqual(m.paw, [40, 40, "50%", true]);
        assert.deepEqual(m.dogRow, [1, 2]);
        assert.ok(m.dogGap >= 16, `the two dogs sit ${m.dogGap}px apart`);
      });
      await check(`${engine} ${width}px: the heading, each dog name and each price stay on one line`, () => assert.deepEqual(m.wrapped, []));
      await check(`${engine} ${width}px: the service animal line and the three checks start their text at one edge${L ? ", and the dogs and the service animal line start where the child seats and their price start in the card above" : ""}`, () => {
        assert.equal(new Set(m.textEdges).size, 1, JSON.stringify(m.textEdges));
        if (L) assert.deepEqual(m.columns, [0, 0]);
      });
      await check(`${engine} ${width}px: ${L ? "the heading, line and FAQ link sit left of the dogs, and the service animal line and the checks right of them" : "the heading, the line, the dogs, the service animal line, the checks and the FAQ link run top to bottom"}, and the card is at most ${L ? 240 : width < 600 ? 520 : 480} px tall`, () => {
        const [h, line, list, svc, checks, more] = m.parts;
        if (L) {
          for (const r of [h, line, more]) assert.ok(r[3] <= list[2], `${r} is not left of the dogs ${list}`);
          for (const r of [svc, checks]) assert.ok(r[2] >= list[3], `${r} is not right of the dogs ${list}`);
          assert.ok(h[1] <= line[0] && line[1] <= more[0] && svc[1] <= checks[0], JSON.stringify(m.parts));
        } else {
          for (let i = 1; i < m.parts.length; i++) assert.ok(m.parts[i - 1][1] <= m.parts[i][0] + 0.5, JSON.stringify(m.parts));
        }
        assert.ok(m.height <= (L ? 240 : width < 600 ? 520 : 480), `${m.height}px`);
      });
      await p.evaluate(() => document.querySelector(".hero > .pets").scrollIntoView({ block: "center" }));
      await p.waitForTimeout(400);
      await p.evaluate(() => Promise.all(document.querySelector(".hero > .pets").getAnimations({ subtree: true }).map((a) => a.finished)));
      await p.evaluate(() => scrollTo(0, 0));
      await p.waitForTimeout(100);
      const cls = await p.evaluate(() => window.__cls);
      await check(`${engine} ${width}px: CLS is 0 on load and after the pets card scrolls into view and plays`, () => assert.equal(cls, 0));
      await p.addStyleTag({ content: SPACING });
      await p.waitForTimeout(100);
      const t = await p.evaluate(PETS);
      await check(`${engine} ${width}px: with the WCAG text spacing the pets card still fits, no sideways scroll, nothing outside the card and no clipped text`, () => {
        assert.ok(t.page[0] <= t.page[1], `the page is ${t.page[0]}px wide in ${t.page[1]}px`);
        assert.deepEqual([t.out, t.clipped], [[], []]);
      });
      await ctx.close();
    }
    const PLAY = () => {
      const c = document.querySelector(".hero > .pets"), els = [...c.querySelectorAll(":scope > .pets__list > li, :scope > .pets__svc, :scope > .pets__checks, :scope > .pets__more")];
      return { rv: c.dataset.rv ?? null, op: els.map((e) => getComputedStyle(e).opacity), anims: c.getAnimations({ subtree: true }).map((a) => a.animationName).sort(), tops: els.map((e) => Math.round(e.getBoundingClientRect().top + scrollY)) };
    };
    const open = async (o) => {
      const ctx = await browser.newContext(o);
      const p = await ctx.newPage();
      await p.goto(`${base}/`, { waitUntil: "load" });
      if (o.javaScriptEnabled !== false) await p.evaluate(() => document.fonts.ready);
      await p.waitForTimeout(200);
      return { ctx, p, at: await p.evaluate(PLAY) };
    };
    const ALL = ["1", "1", "1", "1", "1"];
    for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
      const { ctx, p, at } = await open({ viewport });
      await p.evaluate(() => document.querySelector(".hero > .pets > .pets__list").scrollIntoView({ block: "center" }));
      await p.waitForFunction(() => document.querySelector(".hero > .pets").getAnimations({ subtree: true }).length > 0, null, { timeout: 2000 }).catch(() => {});
      const run = await p.evaluate(PLAY);
      await p.evaluate(() => Promise.all(document.querySelector(".hero > .pets").getAnimations({ subtree: true }).map((a) => a.finished)));
      const rest = await p.evaluate(PLAY);
      await check(`${engine} ${viewport.width}x${viewport.height}: the pets card stays visible and still as it scrolls into view, each dog sends out the seats' gold ring, and only the word rides shimmers, with a gold star`, () => {
        assert.deepEqual([at.rv, at.op, at.anims], ["0", ALL, []]);
        assert.equal(run.rv, "1");
        assert.deepEqual(run.anims, ["seat-ring", "seat-ring", "seat-sheen", "seat-star"]);
        assert.deepEqual([run.op, run.tops], [ALL, at.tops]);
        assert.deepEqual([rest.op, rest.anims, rest.tops], [ALL, [], at.tops]);
      });
      if (viewport.width === 1440) {
        const li = ".hero > .pets .pets__list > li:nth-child(2)";
        const before = await p.evaluate((s) => JSON.stringify(document.querySelector(s).querySelector(".pets__art").getBoundingClientRect()), li);
        await p.hover(li);
        await p.waitForTimeout(120);
        const spark = await p.evaluate((s) => { const e = document.querySelector(s), a = e.querySelector(".pets__art"), st = getComputedStyle(a); return [[...new Set(e.getAnimations({ subtree: true }).map((x) => x.animationName))].sort(), st.translate, st.boxShadow, JSON.stringify(a.getBoundingClientRect())]; }, li);
        await check(`${engine} 1440x900: hovering a dog makes it sparkle like a child seat, its icon glows and a star twinkles on the ring, and the medallion does not move`, () => assert.deepEqual(spark, [["seat-glow", "seat-star"], "none", "none", before]));
        await p.hover(".hero > .pets .pets__checks > li");
        await p.waitForTimeout(120);
        const still = await p.evaluate(() => document.querySelector(".hero > .pets .pets__checks").getAnimations({ subtree: true }).length);
        await check(`${engine} 1440x900: hovering a check does not animate it`, () => assert.equal(still, 0));
      }
      await ctx.close();
    }
    {
      const { ctx, p } = await open({ viewport: { width: 1440, height: 900 }, forcedColors: "active" });
      await p.evaluate(() => document.querySelector(".hero > .pets > .pets__list").scrollIntoView({ block: "center" }));
      await p.waitForTimeout(300);
      const fc = await p.evaluate(PLAY);
      const look = await p.evaluate(() => {
        const sys = (c, prop = "backgroundColor") => { const d = document.createElement("div"); d.style.cssText = `forced-color-adjust:none;background:${c};color:${c}`; document.body.append(d); const v = getComputedStyle(d)[prop]; d.remove(); return v; };
        const card = document.querySelector(".hero > .pets"), paw = card.querySelector(".pets__paw"), ring = card.querySelector(".pets__art");
        return { card: [getComputedStyle(card).borderTopStyle, getComputedStyle(card).backgroundColor], paw: [getComputedStyle(paw).borderTopColor, getComputedStyle(paw).backgroundColor], ring: getComputedStyle(ring).borderTopStyle, canvas: sys("Canvas"), text: sys("CanvasText", "color") };
      });
      await check(`${engine} with forced colors: the pets card keeps its outline on Canvas, the paw ring is CanvasText on Canvas, the dog rings keep their outline, and nothing animates`, () => {
        assert.deepEqual([look.card, look.paw, look.ring], [["solid", look.canvas], [look.text, look.canvas], "solid"]);
        assert.deepEqual([fc.op, fc.anims], [ALL, []]);
      });
      await ctx.close();
    }
    for (const [name, o] of [["with reduced motion", { viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" }], ["without javascript", { viewport: { width: 1440, height: 900 }, javaScriptEnabled: false }], ["with the pets card on screen at load", { viewport: { width: 1024, height: 1600 } }]]) {
      const { ctx, p, at } = await open(o);
      await p.evaluate(() => document.querySelector(".hero > .pets > .pets__list").scrollIntoView({ block: "center" }));
      await p.waitForTimeout(300);
      const after = await p.evaluate(PLAY);
      await check(`${engine} ${name}: the pets card shows at once and never animates`, () => {
        for (const s of [at, after]) assert.deepEqual([s.rv, s.op, s.anims], [null, ALL, []]);
      });
      await ctx.close();
    }
    for (const width of [390, 1440]) {
      const { ctx, p } = await open({ viewport: { width, height: 900 }, javaScriptEnabled: false });
      const order = await p.evaluate(() => [".hero > .seats", ".hero > .pets", ".hero__book"].map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)]; }));
      await check(`${engine} ${width}px without javascript: the pets card sits 16 px under the child seats card and ends above the booking form`, () => {
        assert.equal(order[1][0] - order[0][1], 16);
        assert.ok(order[1][1] <= order[2][0], JSON.stringify(order));
      });
      await ctx.close();
    }
  }
  await browser.close();
}

const TEXTSCALE = (K) => {
  const done = new WeakSet(), vars = new Set();
  const big = (v, units) => v.replace(new RegExp(`(-?\\d*\\.?\\d+)(${units})\\b`, "g"), (m, n, u) => `${+(parseFloat(n) * K).toFixed(3)}${u}`);
  const FONT = "px|pt|vw|vh|vmin|vmax|svh|lvh|dvh|svw|lvw|dvw|cqw|cqh|cqi|cqb", LINE = "px|pt";
  const walk = (rules, fn) => { for (const r of rules) { if (r.cssRules) walk(r.cssRules, fn); if (r.style) fn(r.style); } };
  const apply = () => {
    const sheets = [...document.styleSheets].filter((s) => !done.has(s));
    for (const s of sheets) { try { walk(s.cssRules, (st) => { for (const p of ["font-size", "font", "line-height"]) for (const m of st.getPropertyValue(p).matchAll(/var\((--[\w-]+)/g)) vars.add(m[1]); }); } catch {} }
    for (const s of sheets) {
      try {
        walk(s.cssRules, (st) => {
          for (const [p, u] of [["font-size", FONT], ["font", FONT], ["line-height", LINE]]) { const v = st.getPropertyValue(p); if (v && new RegExp(`\\d(${u})\\b`).test(v)) st.setProperty(p, big(v, u), st.getPropertyPriority(p)); }
          for (let i = 0; i < st.length; i++) { const p = st[i]; if (!p.startsWith("--") || !vars.has(p)) continue; const v = st.getPropertyValue(p); if (new RegExp(`\\d(${FONT})\\b`).test(v)) st.setProperty(p, big(v, FONT), st.getPropertyPriority(p)); }
        });
        done.add(s);
      } catch {}
    }
    window.__ts = K;
  };
  document.addEventListener("DOMContentLoaded", apply);
  addEventListener("load", apply);
};
const OVERLAPS = (sel) => {
  const g = document.createRange(), boxes = [...document.querySelectorAll(sel)].map((e) => { g.selectNodeContents(e); return { t: e.textContent.trim(), r: [...g.getClientRects()].filter((q) => q.width > 1) }; }), hits = [];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) for (const a of boxes[i].r) for (const b of boxes[j].r) if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) hits.push(`${boxes[i].t} x ${boxes[j].t}`);
  return [...new Set(hits)];
};
const RATECELLS = () => {
  const g = document.createRange(), pen = document.createElement("canvas").getContext("2d");
  return ["#airport-rates", "#sprinter-airport"].map((sel) => {
    const table = document.querySelector(sel), frame = table.closest(".table-scroll"), edge = frame.getBoundingClientRect().right, hits = [], cut = [], lines = new Set();
    let cells = 0, size = 0;
    for (const tr of table.querySelectorAll("tbody tr[id]")) {
      const row = [...tr.querySelectorAll("td.num")].map((td) => {
        g.selectNodeContents(td);
        const s = getComputedStyle(td, "::before"), b = td.getBoundingClientRect(), price = [...g.getClientRects()].filter((q) => q.width > 1), left = b.left + parseFloat(getComputedStyle(td).paddingLeft);
        pen.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
        cells++;
        size = parseFloat(s.fontSize);
        return { name: `${tr.id} ${td.dataset.label}`, left, right: Math.max(left + pen.measureText(td.dataset.label).width, ...price.map((q) => q.right)), top: b.top, bottom: b.bottom };
      });
      lines.add(new Set(row.map((c) => Math.round(c.top))).size);
      row.forEach((a, i) => row.slice(i + 1).forEach((b) => { if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) hits.push(`${a.name} x ${b.name}`); }));
      cut.push(...row.filter((c) => c.right > edge + 0.5).map((c) => c.name));
    }
    return { sel, cells, size, hits, cut, lines: [...lines], slide: frame.scrollWidth - frame.clientWidth };
  });
};
const HEROTEXT = () => {
  const g = document.createRange();
  const rects = (e) => { g.selectNodeContents(e); return [...g.getClientRects()].filter((q) => q.width > 1 && q.height > 1).map((q) => [q.left, q.top, q.right, q.bottom]); };
  const box = (e) => { const q = e.getBoundingClientRect(); return [[q.left, q.top, q.right, q.bottom]]; };
  const at = (s) => document.querySelector(`main > section.hero ${s}`);
  const list = at("> .hero__promise"), lb = list.getBoundingClientRect(), svc = at("> .hero__tags--svc");
  const parts = [["the reviews line", rects(at(".hero__rate .lnk__name"))], ["the experience line", rects(at("> .hero__exp"))], ...(svc.getClientRects().length ? [["the service line", rects(svc)]] : []), ...(getComputedStyle(list).backgroundImage === "none" ? [] : [["the promises' rule", [[lb.left, lb.top, lb.left + 56, lb.top + 1]]]]), ...[...list.children].map((li, i) => [`promise ${i + 1}`, box(li)]), ["the trip type tab", box(document.getElementById("bk-mode"))]];
  const hits = [];
  for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) if (!(parts[i][0] === "the promises' rule" && parts[j][0].startsWith("promise ")) && parts[i][1].some((a) => parts[j][1].some((b) => a[0] < b[2] - 0.5 && b[0] < a[2] - 0.5 && a[1] < b[3] - 0.5 && b[1] < a[3] - 0.5))) hits.push(`${parts[i][0]} x ${parts[j][0]}`);
  return { hits, names: parts.map(([name]) => name), wide: document.documentElement.scrollWidth - document.documentElement.clientWidth, font: parseFloat(getComputedStyle(at(".hero__rate .lnk__name")).fontSize) };
};
for (const [engine, type] of [["chromium", chromium], ["webkit", webkit]]) {
  const browser = await type.launch();
  const page = async (o, k = 1, path = "/") => {
    const ctx = await browser.newContext({ reducedMotion: "reduce", ...o });
    await ctx.route((u) => !u.href.startsWith(base), (r) => r.fulfill({ status: 204, body: "" }));
    if (k !== 1) await ctx.addInitScript(TEXTSCALE, k);
    const p = await ctx.newPage();
    await p.goto(`${base}${path}`, { waitUntil: "load" });
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(300);
    return { ctx, p };
  };
  for (const [width, height] of [[1024, 450], [1093, 489], [1280, 500], [1440, 480], [1920, 480]]) {
    const { ctx, p } = await page({ viewport: { width, height } });
    const s = await p.evaluate(() => ({ form: Math.round(document.getElementById("book-form").getBoundingClientRect().top), photo: Math.round(document.querySelector(".hero__photo").getBoundingClientRect().height), side: Math.round(document.querySelector(".hero__photo").getBoundingClientRect().left), src: document.querySelector(".hero__photo picture img").currentSrc.split("/").pop() }));
    await check(`${engine} ${width}x${height}: a wide window 500 px tall or less gets the desktop hero, the framed photo at the side and the booking form starting on the first screen`, () => {
      assert.ok(s.form < height - 32 && s.form <= 463, `the form starts at ${s.form}, against 463 in the desktop hero of a 1280x600 window`);
      assert.ok(s.photo <= 400 && s.side > width / 3, JSON.stringify(s));
      assert.match(s.src, /^home-hero-v3-\d+\.(avif|webp)$/);
    });
    await ctx.close();
  }
  for (const [width, height] of [[768, 1024], [820, 1180], [1024, 780], [1024, 768], [1280, 800], [1440, 900], [1920, 1080]]) for (const k of [1.5, 2]) {
    const { ctx, p } = await page({ viewport: { width, height } }, k);
    const s = await p.evaluate(HEROTEXT);
    await check(`${engine} ${width}x${height} with text at ${k * 100} percent: the reviews line, the experience line, the service line where it shows, the promises with their gold rule and the trip type tab never meet, and the page does not scroll sideways`, () => {
      assert.ok(s.names.length >= 7 && s.font >= 13 * k - 0.5, JSON.stringify(s));
      assert.deepEqual([s.hits, s.wide], [[], 0]);
    });
    await ctx.close();
  }
  for (const path of ["/book", "/locations/manhattan"]) for (const [width, k] of [[1024, 1], [1024, 1.5], [1024, 2], [1280, 2], [1440, 1.25], [1440, 1.5], [1440, 2], [1440, "spaced"]]) {
    const spaced = k === "spaced";
    const { ctx, p } = await page({ viewport: { width, height: 900 } }, spaced ? 1 : k, path);
    if (spaced) await p.addStyleTag({ content: SPACING });
    await p.waitForTimeout(100);
    const s = await p.evaluate(() => {
      const row = document.getElementById("bk-assure"), form = document.getElementById("book-form").getBoundingClientRect(), g = document.createRange();
      const out = [...row.children, document.getElementById("bk-view"), document.getElementById("bk-addstop")].filter((e) => { g.selectNodeContents(e); return [...g.getClientRects()].some((q) => q.width > 1 && (q.right > form.right + 0.5 || q.left < form.left - 0.5)); }).map((e) => e.textContent.trim());
      return { wide: document.documentElement.scrollWidth - document.documentElement.clientWidth, items: [...row.children].filter((e) => e.getClientRects().length).length, out };
    });
    await check(`${engine} ${width}px ${path} ${spaced ? "with the WCAG text spacing" : `with text at ${k * 100} percent`}: the row under the booking card wraps its lines, and the page does not scroll sideways`, () => assert.deepEqual(s, { wide: 0, items: 4, out: [] }));
    await ctx.close();
  }
  for (const path of ["/about", "/card-authorization"]) for (const [width, k] of [[1440, 1], [390, 1], [1440, 2], [390, 2]]) {
    const { ctx, p } = await page({ viewport: { width, height: 900 } }, k, path);
    const steps = await p.evaluate(() => [...document.querySelectorAll("main .steps > li")].map((li, i) => {
      const s = getComputedStyle(li, "::before"), g = document.createRange(), cols = getComputedStyle(li).gridTemplateColumns.split(" ").map(parseFloat);
      const n = document.createElement("span");
      n.textContent = String(i + 1).padStart(2, "0");
      Object.assign(n.style, { position: "absolute", whiteSpace: "nowrap", fontFamily: s.fontFamily, fontSize: s.fontSize, fontWeight: s.fontWeight, letterSpacing: s.letterSpacing, fontVariantNumeric: s.fontVariantNumeric });
      document.body.append(n);
      const wide = n.getBoundingClientRect().width;
      n.remove();
      const copy = [...li.children].find((e) => e.getClientRects().length) || li;
      g.selectNodeContents(copy);
      const text = [...g.getClientRects()].filter((q) => q.width > 1);
      return { cols, size: parseFloat(s.fontSize), wide, left: Math.min(...text.map((q) => q.left)) - li.getBoundingClientRect().left };
    }));
    await check(`${engine} ${width}px ${path} with text at ${k * 100} percent: each step's number fits its column of at least 40 px on one line, and the text starts after it${k === 1 ? ", at the same place in every step" : ""}`, () => {
      assert.ok(steps.length >= 3, JSON.stringify(steps));
      for (const s of steps) assert.ok(s.cols[0] >= 39.5 && s.left >= s.cols[0] - 0.5 && s.wide >= 0.8 * s.size && s.wide <= s.cols[0] + 0.5, JSON.stringify(s));
      if (k === 1) assert.equal(new Set(steps.map((s) => Math.round(s.left))).size, 1, JSON.stringify(steps));
    });
    await ctx.close();
  }
  for (const width of [320, 344, 360, 375, 390, 412, 430]) {
    const { ctx, p } = await page({ viewport: { width, height: 800 }, isMobile: true, hasTouch: true });
    await p.evaluate(() => { document.querySelector(".pets__list > li:first-child .pets__s b").textContent = "$23.99"; });
    await p.waitForTimeout(100);
    const s = await p.evaluate(() => {
      const li = [...document.querySelectorAll(".pets__list > li")], g = document.createRange();
      const top = (e) => Math.round(e.getBoundingClientRect().top * 10) / 10;
      const per = (x) => { g.selectNodeContents([...x.querySelector(".pets__s").childNodes].find((n) => n.nodeType === 3)); return Math.round(g.getBoundingClientRect().top * 10) / 10; };
      return { names: li.map((x) => top(x.querySelector(".pets__n"))), prices: li.map((x) => top(x.querySelector(".pets__s b"))), per: li.map(per), below: li.map((x) => per(x) >= x.querySelector(".pets__s b").getBoundingClientRect().bottom - 0.5), over: [] };
    });
    await check(`${engine} ${width}px: with a $23.99 small dog price the two dogs line up, names, figures and the per dog lines level, each per dog line under its figure`, () => {
      assert.deepEqual([new Set(s.names).size, new Set(s.prices).size, new Set(s.per).size, s.below], [1, 1, 1, [true, true]], JSON.stringify(s));
    });
    await ctx.close();
  }
  for (const [width, k] of [[360, 1.5], [360, 2], [390, 2]]) {
    const { ctx, p } = await page({ viewport: { width, height: 800 }, isMobile: true, hasTouch: true }, k);
    await p.evaluate(() => { document.querySelector(".pets__list > li:first-child .pets__s b").textContent = "$23.99"; });
    await p.waitForTimeout(100);
    const over = await p.evaluate(OVERLAPS, ".pets__list > li > :is(.pets__n,.pets__s)");
    await check(`${engine} ${width}px with text at ${k * 100} percent: the dog names and prices never print over each other`, () => assert.deepEqual(over, []));
    await ctx.close();
  }
  for (const width of [320, 390]) for (const k of [1, 1.35, 1.5, 2]) {
    const { ctx, p } = await page({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true }, k, "/rates");
    const tables = await p.evaluate(RATECELLS);
    await check(`${engine} ${width}px /rates with text at ${k * 100} percent: in the class and the Sprinter airport tables no airport name or price prints over another or past the edge, and neither table slides sideways${k === 1 ? ", with the four airports of a row on one line" : ""}`, () => {
      for (const t of tables) {
        assert.ok(t.cells >= 24 && t.size >= 12 * k - 0.5, JSON.stringify(t));
        assert.deepEqual([t.sel, t.hits, t.cut, t.slide], [t.sel, [], [], 0]);
        if (k === 1) assert.deepEqual([t.sel, t.lines], [t.sel, [1]]);
      }
    });
    await ctx.close();
  }
  for (const [width, k] of [[360, 1.5], [360, 1.75], [360, 2], [390, 1.75], [390, 2]]) {
    const { ctx, p } = await page({ viewport: { width, height: 780 }, isMobile: true, hasTouch: true }, k);
    const top = await p.evaluate(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); return { wide: document.documentElement.scrollWidth - document.documentElement.clientWidth, rate: r(".hero__rate").bottom, exp: r(".hero__exp").top, svc: r(".hero__tags--svc").top, expEnd: r(".hero__exp").bottom }; });
    const foot = await p.evaluate(OVERLAPS, ".site-footer .footer-links a");
    await p.evaluate(() => document.querySelector("[data-nav-toggle]").click());
    await p.waitForTimeout(700);
    const menu = await p.evaluate(() => { const box = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; }; return { close: box("[data-nav-close]"), panel: box(".nav-panel"), foot: box(".nav-panel__foot .btn:last-child"), vw: visualViewport ? visualViewport.width : innerWidth, vh: visualViewport ? visualViewport.height : innerHeight }; });
    await check(`${engine} ${width}px with text at ${k * 100} percent: the page does not scroll sideways, the reviews line, the experience line and the service list stack without touching, and the footer links do not print over each other`, () => {
      assert.equal(top.wide, 0);
      assert.ok(top.rate <= top.exp + 0.5 && top.expEnd <= top.svc + 0.5, JSON.stringify(top));
      assert.deepEqual(foot, []);
    });
    await check(`${engine} ${width}px with text at ${k * 100} percent: the open menu fits the screen with its close button and its bottom row on screen`, () => {
      assert.ok(menu.panel[2] <= menu.vw + 0.5 && menu.panel[3] <= menu.vh + 0.5, JSON.stringify(menu));
      assert.ok(menu.close[0] >= 0 && menu.close[2] <= menu.vw + 0.5 && menu.close[1] >= 0, JSON.stringify(menu));
      assert.ok(menu.foot && menu.foot[0] >= 0 && menu.foot[2] <= menu.vw + 0.5 && menu.foot[3] <= menu.vh + 0.5, JSON.stringify(menu));
    });
    await ctx.close();
  }
  await browser.close();
}

server.close();
if (failures) {
  console.error(`\n${failures} landing browser assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll landing browser tests passed");
process.exit(0);
