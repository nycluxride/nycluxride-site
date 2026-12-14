import { readFileSync, existsSync, statSync } from "node:fs";
import { join, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const GOOGLE = JSON.parse(readFileSync(join(ROOT, "test/fixtures/google-reviews.json"), "utf8"));
const AS_OF = GOOGLE.checked === null ? "N" : new Date(`${GOOGLE.checked}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const COUNT = GOOGLE.count === null ? "N" : GOOGLE.count;
const SHOWN = new Map([[undefined, `${COUNT}`], [null, `${COUNT}`], ["almost", `almost ${COUNT}`], ["plus", `${COUNT}+`]]);
const HERO_LINE = `${GOOGLE.rating} from ${SHOWN.get(GOOGLE.qualifier)} reviews${GOOGLE.qualifier === "almost" ? "" : " on Google"}`;
const EXP = "Our team has 15 years in transportation";
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".webp": "image/webp", ".avif": "image/avif", ".png": "image/png", ".ico": "image/x-icon", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const INK = "rgb(15, 19, 25)";
const INK_2 = "rgb(80, 80, 85)";
const GOLD_700 = "rgb(133, 104, 35)";
const CLEAR = "rgba(0, 0, 0, 0)";
const PLANES = { "home-hero-phone-v3": [0.64, 0.955, 0.15, 0.22], "home-hero-v3": [0.745, 0.958, 0.2, 0.31] };
const PHONES = [[320, 568], [325, 640], [360, 780], [375, 667], [390, 844], [430, 932], [568, 320], [667, 375], [844, 390], [932, 430], [768, 1024], [820, 1180], [1023, 768], [1024, 800], [1280, 1024]];
const DESK = [[1024, 640], [1024, 768], [1200, 600], [1280, 609], [1280, 650], [1280, 720], [1366, 657], [1366, 768], [1440, 790], [1440, 900], [1536, 730], [1920, 800], [1920, 950], [1920, 969], [1920, 1080], [2560, 1080], [2560, 1300], [2560, 1440]];
const STATE_RUNS = [[320, 568, ""], [390, 844, ""], [1440, 900, ""], [320, 568, "geist|castoro"], [1440, 900, "geist|castoro"]];
const LINE_RUNS = [[320, 568], [360, 780], [375, 667], [390, 844], [768, 1024], [1024, 768], [1440, 900], [1680, 1050]].flatMap(([w, h]) => [1, 2].flatMap((dpr) => ["", "geist|castoro"].map((block) => [w, h, dpr, block])));
const BARE = ".home .hero__rate .lnk{text-decoration-color:transparent!important;transition:none!important}.home .hero__rate .lnk::before,.home .hero__rate .lnk *::before,.home .hero__rate .lnk *::after{visibility:hidden!important;transition:none!important}";
const NO_RING = ".home .hero__rate .lnk:focus-visible{outline:0!important;box-shadow:none!important}";
const NO_EXP = ".home .hero__exp{color:transparent!important}";
const SEL = "main > section.hero > .hero__rate > a";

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

await check(`test/fixtures/google-reviews.json has almost, plus or no qualifier, with plus a whole number of reviews seen on Google at least its count, and its line is ${HERO_LINE}, the line the page must show`, () => {
  assert.ok(SHOWN.has(GOOGLE.qualifier), "the qualifier in test/fixtures/google-reviews.json is not almost, plus or none");
  if (GOOGLE.qualifier === "plus") assert.ok(Number.isInteger(GOOGLE.seen) && Number.isInteger(GOOGLE.count) && GOOGLE.seen >= GOOGLE.count, `with plus, seen in test/fixtures/google-reviews.json is ${JSON.stringify(GOOGLE.seen)}, not a whole number of reviews at least the count ${GOOGLE.count}`);
  assert.equal(GOOGLE.line, HERO_LINE, "the line in test/fixtures/google-reviews.json is not its rating, qualifier and count");
});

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

const settle = async (p) => {
  await p.evaluate(() => document.fonts.ready);
  await p.waitForFunction(() => {
    const img = document.querySelector(".hero__photo picture img");
    return img.complete && img.naturalWidth > 0;
  });
  await p.waitForTimeout(300);
};
const quiet = (loc) => loc.evaluate(async (a) => {
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  for (const t0 = performance.now(); a.getAnimations({ subtree: true }).some((x) => x.playState === "running") && performance.now() - t0 < 3000; ) await new Promise((r) => requestAnimationFrame(r));
});

const LINE = ([desk, planes]) => {
  const hero = document.querySelector("main > section.hero"), h1 = hero.querySelector(":scope > h1"), rate = hero.querySelector(":scope > p.hero__rate");
  if (!rate) return null;
  rate.scrollIntoView({ block: "center", behavior: "instant" });
  const a = rate.querySelector(":scope > a"), exp = hero.querySelector(":scope > p.hero__exp"), tags = hero.querySelector(":scope > .hero__tags:not(.hero__tags--svc)"), promise = hero.querySelector(":scope > .hero__promise");
  const q = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, h: r.height }; };
  const range = document.createRange();
  const text = (el) => {
    const out = [];
    for (const n of el.childNodes) {
      if (n.nodeType !== 3) continue;
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) if (r.width > 1) out.push({ l: r.left, r: r.right, t: r.top, b: r.bottom });
    }
    return out;
  };
  const rows = (list) => new Set(list.map((r) => Math.round(r.t))).size;
  const name = a.querySelector(":scope > .lnk__name"), said = text(name), icons = [...a.querySelectorAll(":scope > svg")].map(q), told = exp ? text(exp) : [];
  const ab = q(a), cs = getComputedStyle(a), under = getComputedStyle(name, "::before");
  const out = {
    lines: rows(said),
    font: [cs.fontSize, cs.lineHeight, cs.color, cs.fontWeight, cs.textDecorationLine, `${under.borderBottomWidth} ${under.borderBottomStyle} ${under.borderBottomColor}`],
    star: getComputedStyle(a.querySelector(":scope > svg:first-child")).color,
    line: q(rate),
    h1: q(h1),
    end: Math.max(...[...a.children].filter((e) => !e.classList.contains("sr-only")).map((e) => e.getBoundingClientRect().right)),
    link: ab,
    hit: [ab.t + 1, ab.b - 1].map((y) => a.contains(document.elementFromPoint(ab.l + 30, y))),
    flat: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    tagsShown: tags.getClientRects().length > 0,
    exp: exp && { shown: exp.getClientRects().length > 0, lines: rows(told), font: [getComputedStyle(exp).fontSize, getComputedStyle(exp).lineHeight, getComputedStyle(exp).color, getComputedStyle(exp).fontWeight], box: q(exp), end: told.length ? Math.max(...told.map((r) => r.r)) : null },
  };
  const img = hero.querySelector(".hero__photo picture img"), slug = /\/fleet\/([a-z0-9-]+?)-\d+\.(?:avif|webp)$/.exec(img.currentSrc)?.[1];
  out.plane = { slug, known: Boolean(planes[slug]), clear: null };
  if (planes[slug]) {
    const ib = img.getBoundingClientRect(), ic = getComputedStyle(img);
    const s = Math.max(ib.width / img.naturalWidth, ib.height / img.naturalHeight), rw = img.naturalWidth * s, rh = img.naturalHeight * s;
    const at = (v, free) => (v.endsWith("%") ? (free * parseFloat(v)) / 100 : parseFloat(v));
    const [px, py] = ic.objectPosition.split(" ");
    const ox = ib.left + at(px, ib.width - rw), oy = ib.top + at(py, ib.height - rh);
    const [x0, x1, y0, y1] = planes[slug], box = { l: ox + x0 * rw, r: ox + x1 * rw, t: oy + y0 * rh, b: oy + y1 * rh };
    const lifted = icons.slice(1, 2).map((r) => ({ l: r.l + 2, r: r.r + 2, t: r.t - 2, b: r.b - 2 }));
    const under = [...said, ...icons, ...lifted, ...told].filter((r) => Math.min(r.r, box.r) - Math.max(r.l, box.l) > 0);
    if (under.length) out.plane.clear = Math.round(Math.min(...under.map((r) => Math.max(r.t - box.b, box.t - r.b))) * 10) / 10;
  }
  if (desk) return { ...out, promise: q(promise), photo: hero.querySelector(".hero__photo").getBoundingClientRect().left, rule: getComputedStyle(promise).backgroundImage.startsWith("linear-gradient(rgb(201, 162, 39)"), tab: q(document.getElementById("bk-mode")) };
  const boxes = () => [h1, tags, hero.querySelector(":scope > .hero__tags--svc"), promise, hero.querySelector(".hero__photo"), hero.querySelector(".hero__photo picture img"), hero.querySelector(":scope > .hero__book"), document.getElementById("bk-search"), document.getElementById("bk-view"), hero].map((e) => (e.getClientRects().length ? Object.values(q(e)).map((v) => Math.round(v * 10) / 10).join() : null));
  const all = boxes();
  exp?.remove();
  const back = { shown: tags.getClientRects().length > 0, text: q(tags).t + parseFloat(getComputedStyle(tags).paddingTop), rule: getComputedStyle(tags).backgroundImage };
  const noExp = boxes();
  rate.remove();
  return { ...out, all, noExp, noRate: boxes(), back, ruleBack: getComputedStyle(tags).backgroundImage.startsWith("linear-gradient(") };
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
  const n = color.match(/[\d.]+/g).slice(0, 3).map(Number);
  const lin = (c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(n[0]) + 0.7152 * lin(n[1]) + 0.0722 * lin(n[2]);
};
const expContrast = async (p, cmp) => {
  const q = await p.evaluate(() => {
    const e = document.querySelector("main > section.hero > .hero__exp");
    if (!e || !e.getClientRects().length) return null;
    e.scrollIntoView({ block: "center", behavior: "instant" });
    const r = document.createRange();
    r.selectNodeContents(e);
    const b = r.getBoundingClientRect(), color = getComputedStyle(e).color;
    const hide = document.createElement("style");
    hide.id = "exp-hide";
    hide.textContent = ".hero__exp { color: transparent !important }";
    document.head.append(hide);
    return { x: Math.floor(b.left), y: Math.floor(b.top), w: Math.ceil(b.right) - Math.floor(b.left), h: Math.ceil(b.bottom) - Math.floor(b.top), color };
  });
  if (!q) return null;
  await p.waitForTimeout(100);
  const png = await p.screenshot({ clip: { x: Math.max(0, q.x), y: Math.max(0, q.y), width: q.w, height: q.h } });
  await p.evaluate(() => document.getElementById("exp-hide").remove());
  const bg = await cmp.evaluate(DARKEST, `data:image/png;base64,${png.toString("base64")}`), fg = lum(q.color);
  return Math.round(((Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05)) * 100) / 100;
};

const BAND = () => {
  const score = document.querySelector('main section[aria-labelledby="rev-h"] > p.rev__score'), label = score?.querySelector(":scope > .rev__g");
  if (!label) return null;
  const walk = document.createTreeWalker(label, NodeFilter.SHOW_TEXT), range = document.createRange(), lines = new Map();
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    for (let i = 0; i < n.length; i++) {
      range.setStart(n, i);
      range.setEnd(n, i + 1);
      const r = [...range.getClientRects()].find((x) => x.width > 0);
      if (r) lines.set(Math.round(r.top), (lines.get(Math.round(r.top)) || "") + n.data[i]);
    }
  }
  const box = score.getBoundingClientRect();
  return { lines: [...lines.values()].map((s) => s.replace(/\s+/g, " ").trim()), inside: box.left >= 0 && box.right <= document.documentElement.clientWidth, icons: score.querySelectorAll("svg").length };
};

const STATE = (sel) => {
  const a = document.querySelector(sel), hero = a.closest("section.hero"), [star, ext] = a.querySelectorAll(":scope > svg"), name = a.querySelector(":scope > .lnk__name");
  const cs = getComputedStyle(a), under = getComputedStyle(name, "::before"), drawn = getComputedStyle(name, "::after");
  const range = document.createRange();
  range.selectNodeContents(name);
  const t = range.getBoundingClientRect(), lb = a.getBoundingClientRect(), left = name.getBoundingClientRect().left + parseFloat(drawn.left);
  const thick = (s) => `${parseFloat(s.borderBottomWidth) * (s.scale === "none" ? 1 : Number(s.scale.split(" ")[1] ?? s.scale))}px`;
  const R = (q) => [q.left, q.top, q.right, q.bottom].map((v) => Math.round(v * 100) / 100).join();
  return {
    on: [a.matches(":hover"), a.matches(":focus-visible"), a.matches(":active")],
    star: getComputedStyle(star).translate,
    ext: getComputedStyle(ext).translate,
    scale: drawn.scale,
    line: drawn.borderBottomColor,
    span: drawn.content === "none" ? null : [left - t.left, left + parseFloat(drawn.width) - t.right].map((v) => Math.round(v * 100) / 100),
    deco: [under.borderBottomColor, thick(under)],
    plain: cs.textDecorationLine,
    color: cs.color,
    ring: [cs.outlineStyle, cs.outlineWidth, cs.outlineOffset],
    running: a.getAnimations({ subtree: true }).filter((x) => x.playState === "running").length,
    keyframes: [cs, getComputedStyle(star), getComputedStyle(ext), under, drawn].map((s) => s.animationName),
    boxes: [R(lb), R(t), ...[":scope > h1", ":scope > .hero__rate", ":scope > .hero__exp", ":scope > .hero__tags--svc", ":scope > .hero__promise", ":scope > .hero__photo", ":scope > .hero__book"].map((s) => {
      const e = hero.querySelector(s);
      return e && e.getClientRects().length ? R(e.getBoundingClientRect()) : null;
    })].join(" "),
  };
};
const spans = (s) => Boolean(s.span) && s.span.every((v) => Math.abs(v) <= 0.5);
const ROWS = async ([a, b, x0, x1, cover]) => {
  const load = async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const cv = document.createElement("canvas");
    cv.width = img.width;
    cv.height = img.height;
    const g = cv.getContext("2d");
    g.drawImage(img, 0, 0);
    return g.getImageData(0, 0, cv.width, cv.height);
  };
  const A = await load(a), B = await load(b), out = [];
  for (let y = 0; y < A.height; y++) {
    let n = 0;
    for (let x = x0; x < x1; x++) {
      const i = (y * A.width + x) * 4;
      if (Math.abs(A.data[i] - B.data[i]) + Math.abs(A.data[i + 1] - B.data[i + 1]) + Math.abs(A.data[i + 2] - B.data[i + 2]) > 30) n++;
    }
    if (n > (x1 - x0) * cover) out.push(y);
  }
  return out;
};

for (const [engine, type] of [["chromium", chromium], ["webkit", webkit]]) {
  const browser = await type.launch();
  const cmp = await (await browser.newContext()).newPage();
  const runs = [...PHONES.map(([w, h]) => [w, h, true, ""]), [390, 844, false, ""], [1023, 768, false, ""], ...[[320, 568], [360, 780], [375, 667], [390, 844], [430, 932]].map(([w, h]) => [w, h, true, "geist|castoro"])];
  for (const [width, height, js, block] of runs) {
    const ctx = await browser.newContext({ viewport: { width, height }, javaScriptEnabled: js, reducedMotion: "reduce" });
    if (block) await ctx.route(new RegExp(`/(${block})-latin\\.[^/]+\\.woff2$`), (r) => r.abort());
    const p = await ctx.newPage();
    await p.goto(`${base}/`, { waitUntil: "load" });
    await settle(p);
    const named = await p.locator("main > section.hero").getByRole("link", { name: `${HERO_LINE} (opens in a new tab)`, exact: true }).count();
    const ratio = await expContrast(p, cmp);
    const m = await p.evaluate(LINE, [false, PLANES]);
    const how = `${js ? "" : ", without JavaScript"}${block ? ", with Geist and Castoro blocked" : ""}`;
    await check(`${engine} ${width}x${height}${how}: ${HERO_LINE} is one 13px ink line underlined by a drawn 1px ink line and no text decoration, with a gold-700 star, 2px under the H1 at its left edge and at least 4px above Professional, Luxury, Reliable when that row shows, inside the column and the screen, a 24px tap target named for the link, and the H1, the two lines, the promises, the photo and the booking card are where they are without it`, () => {
      assert.ok(m, "no reviews line in the hero");
      assert.equal(named, 1, "no hero link named for the reviews line");
      assert.equal(m.lines, 1, `${m.lines} lines`);
      assert.deepEqual(m.font, ["13px", "16px", INK, "500", "none", `1px solid ${INK}`]);
      assert.equal(m.star, GOLD_700);
      assert.ok(Math.abs(m.line.l - m.h1.l) < 0.5 && Math.abs(m.line.t - m.h1.b - 2) < 0.5 && Math.abs(m.line.h - 16) < 0.5, `line ${JSON.stringify(m.line)}, H1 ${JSON.stringify(m.h1)}`);
      assert.ok(m.back.text - m.line.b >= 3.5, `the line ends ${Math.round((m.back.text - m.line.b) * 10) / 10}px above Professional, Luxury, Reliable`);
      assert.ok(m.end <= m.h1.r + 0.5 && m.flat, `the line ends at ${m.end}, the column at ${m.h1.r}`);
      assert.ok(m.link.h >= 24 && m.hit.every(Boolean), `tap target ${m.link.h}px, hits ${m.hit}`);
      assert.deepEqual(m.noRate, m.noExp, "a hero box moves when the line is taken out");
      assert.ok(m.back.rule === "none" && m.ruleBack, "the first line keeps its gold rule under the reviews line, or loses it without the line");
    });
    await check(`${engine} ${width}x${height}${how}: ${EXP} is one 12px ink line 7px under the reviews line at its left edge, inside the column and the screen, at least 4.5:1 over the darkest 1% behind it, in the place of Professional, Luxury, Reliable, which comes back without the line${block ? "" : " with no box moved"}`, () => {
      assert.ok(m?.exp?.shown, "no experience line under the reviews line");
      assert.equal(m.tagsShown, false, "Professional, Luxury, Reliable shows with the experience line");
      assert.equal(m.exp.lines, 1, `${m.exp.lines} lines`);
      assert.deepEqual(m.exp.font, ["12px", "14px", INK, "400"]);
      assert.ok(Math.abs(m.exp.box.l - m.h1.l) < 0.5 && Math.abs(m.exp.box.t - m.line.b - 7) < 0.5, `experience line ${JSON.stringify(m.exp.box)}, reviews line ${JSON.stringify(m.line)}`);
      assert.ok(m.exp.end <= m.h1.r + 0.5 && m.flat, `the experience line ends at ${m.exp.end}, the column at ${m.h1.r}`);
      assert.ok(ratio >= 4.5, `${ratio}:1`);
      assert.ok(m.back.shown, "Professional, Luxury, Reliable does not come back without the experience line");
      if (!block) assert.deepEqual(m.noExp.filter((_, i) => i !== 1), m.all.filter((_, i) => i !== 1), "a hero box moves when the experience line gives its row back");
    });
    await check(`${engine} ${width}x${height}${how}: the reviews line, its arrow lifted as on hover, and ${EXP} keep at least 4px from the plane in the photo`, () => {
      assert.ok(m?.exp?.shown, "no experience line under the reviews line");
      assert.ok(m.plane.known, `no plane box for the ${m.plane.slug} photo`);
      assert.ok(m.plane.clear === null || m.plane.clear >= 4, `${m.plane.clear}px from the plane`);
    });
    const b = await p.evaluate(BAND);
    await check(`${engine} ${width}x${height}${how}: the Reviews band reads On Google, as of ${AS_OF} on one line or breaks only before the date, inside the screen and with no star`, () => {
      assert.ok(b, "no label in the Reviews band");
      assert.ok([[`On Google, as of ${AS_OF}`], ["On Google, as of", AS_OF]].some((l) => JSON.stringify(l) === JSON.stringify(b.lines)), `the label reads ${JSON.stringify(b.lines)}`);
      assert.ok(b.inside, "the band's score box leaves the screen");
      assert.equal(b.icons, 0, "a star sits by the Google name");
    });
    await ctx.close();
  }
  for (const [width, height] of DESK) {
    const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce" });
    const p = await ctx.newPage();
    await p.goto(`${base}/`, { waitUntil: "load" });
    await settle(p);
    const named = await p.locator("main > section.hero").getByRole("link", { name: `${HERO_LINE} (opens in a new tab)`, exact: true }).count();
    const m = await p.evaluate(LINE, [true, PLANES]);
    await check(`${engine} ${width}x${height}: ${HERO_LINE} is one 15px ink line underlined by a drawn 1px ink line and no text decoration, with a gold-700 star, 4px under the headline at its left edge, at least 8px above the promises' gold rule, 32px or more left of the photo, a 24px tap target named for the link`, () => {
      assert.ok(m, "no reviews line in the hero");
      assert.equal(named, 1, "no hero link named for the reviews line");
      assert.equal(m.lines, 1, `${m.lines} lines`);
      assert.deepEqual(m.font, ["15px", "20px", INK, "500", "none", `1px solid ${INK}`]);
      assert.equal(m.star, GOLD_700);
      assert.ok(Math.abs(m.line.l - m.h1.l) < 0.5 && Math.abs(m.line.t - m.h1.b - 4) < 0.5, `line ${JSON.stringify(m.line)}, headline ${JSON.stringify(m.h1)}`);
      assert.ok(m.rule && m.promise.t - m.line.b >= 7.5, `the promises' rule starts ${Math.round(m.promise.t - m.line.b)}px under the line`);
      assert.ok(m.end <= m.photo - 32 && m.flat, `the line ends ${Math.round(m.photo - m.end)}px from the photo`);
      assert.ok(m.link.h >= 24 && m.hit.every(Boolean), `tap target ${m.link.h}px, hits ${m.hit}`);
    });
    await check(`${engine} ${width}x${height}: ${EXP} is one 14px ink-2 line 7px under the reviews line at the headline's left edge, at least 8px above the promises' gold rule and 32px or more left of the photo, and the trip type tab starts at least 8px under the promises`, () => {
      assert.ok(m?.exp?.shown, "no experience line under the reviews line");
      assert.equal(m.exp.lines, 1, `${m.exp.lines} lines`);
      assert.deepEqual(m.exp.font, ["14px", "15px", INK_2, "400"]);
      assert.ok(Math.abs(m.exp.box.l - m.h1.l) < 0.5 && Math.abs(m.exp.box.t - m.line.b - 7) < 0.5, `experience line ${JSON.stringify(m.exp.box)}, reviews line ${JSON.stringify(m.line)}`);
      assert.ok(m.rule && m.promise.t - m.exp.box.b >= 7.5, `the promises' rule starts ${Math.round(m.promise.t - m.exp.box.b)}px under the experience line`);
      assert.ok(m.exp.end <= m.photo - 32 && m.flat, `the experience line ends ${Math.round(m.photo - m.exp.end)}px from the photo`);
      assert.ok(m.tab.t - m.promise.b >= 8, `the tab starts ${Math.round(m.tab.t - m.promise.b)}px under the promises`);
    });
    await ctx.close();
  }
  for (const motion of ["no-preference", "reduce"]) {
    for (const [width, height, block] of STATE_RUNS) {
      const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: motion });
      await ctx.route((url) => !url.href.startsWith(base), (r) => r.abort());
      if (block) await ctx.route(new RegExp(`/(${block})-latin\\.[^/]+\\.woff2$`), (r) => r.abort());
      const p = await ctx.newPage();
      await p.goto(`${base}/`, { waitUntil: "load" });
      await settle(p);
      await p.waitForFunction(() => document.querySelector(".hero__photo picture img").getAnimations().every((x) => x.playState !== "running"), null, { timeout: 5000 });
      const link = p.locator(SEL);
      await link.evaluate((a) => a.scrollIntoView({ block: "center", behavior: "instant" }));
      await p.mouse.move(2, 2);
      await quiet(link);
      const rest = await p.evaluate(STATE, SEL);
      await link.hover();
      await quiet(link);
      const hover = await p.evaluate(STATE, SEL);
      await p.mouse.down();
      await quiet(link);
      const press = await p.evaluate(STATE, SEL);
      await p.mouse.move(2, 2);
      await p.mouse.up();
      await quiet(link);
      const exit = await p.evaluate(STATE, SEL);
      await p.evaluate(() => {
        document.activeElement?.blur();
        document.getElementById("main").focus();
      });
      await p.keyboard.press(engine === "webkit" ? "Alt+Tab" : "Tab");
      await quiet(link);
      const focus = await p.evaluate(STATE, SEL);
      const size = `${width}x${height}${block ? ", with Geist and Castoro blocked" : ""}`;
      const moved = (...states) => states.filter((s) => s.boxes !== rest.boxes).map((s) => s.boxes);
      const atRest = (s) => [s.star, s.ext, s.scale, s.deco, s.color];
      if (motion === "no-preference") {
        await check(`${engine} ${size}, motion allowed: at rest ${HERO_LINE} has an ink underline and runs no animation, hovering it keeps the star still, lifts the arrow 2px up and right and draws a gold-700 line under the text in place of the underline, pressing it gives a 2px gold-700 underline, leaving puts it back, and no box moves`, () => {
          assert.deepEqual([...atRest(rest), rest.running, rest.keyframes], ["none", "none", "0 1", [INK, "1px"], INK, 0, ["none", "none", "none", "none", "none"]], "at rest");
          assert.deepEqual([hover.on[0], hover.star, hover.ext, hover.scale, hover.line, spans(hover), hover.deco, hover.color], [true, "none", "2px -2px", "1", GOLD_700, true, [CLEAR, "1px"], INK], `hover ${JSON.stringify(hover.span)}`);
          assert.deepEqual([press.on[2], press.star, press.deco], [true, "none", [GOLD_700, "2px"]], "press");
          assert.deepEqual(atRest(exit), atRest(rest), "after leaving");
          assert.deepEqual(moved(hover, press, exit), [], `rest ${rest.boxes}`);
          assert.deepEqual([rest, hover, press, exit].map((s) => s.plain), ["none", "none", "none", "none"], "a text decoration underlines the line as well");
        });
        await check(`${engine} ${size}, motion allowed: keyboard focus on ${HERO_LINE} ends as hover does, the star still, the arrow 2px up and right and the gold-700 line under the text in place of the underline, inside a 2px focus ring, and no box moves`, () => {
          assert.equal(focus.on[1], true, "the line has no keyboard focus");
          assert.deepEqual([focus.star, focus.ext, focus.scale, focus.line, spans(focus), focus.deco, focus.color, focus.ring], ["none", "2px -2px", "1", GOLD_700, true, [CLEAR, "1px"], INK, ["solid", "2px", "0px"]], `focus ${JSON.stringify(focus.span)}`);
          assert.deepEqual(moved(focus), [], `rest ${rest.boxes}`);
          assert.equal(focus.plain, "none", "a text decoration underlines the line as well");
        });
      } else {
        await check(`${engine} ${size}, reduced motion: hovering ${HERO_LINE} moves nothing and draws no line, it turns its underline gold-700 at once, pressing it gives a 2px gold-700 underline, leaving puts it back, and no box moves`, () => {
          assert.deepEqual([...atRest(rest), rest.running, rest.keyframes], ["none", "none", "0 1", [INK, "1px"], INK, 0, ["none", "none", "none", "none", "none"]], "at rest");
          assert.deepEqual([hover.on[0], ...atRest(hover), hover.running], [true, "none", "none", "0 1", [GOLD_700, "1px"], INK, 0], "hover");
          assert.deepEqual([press.on[2], press.star, press.ext, press.deco], [true, "none", "none", [GOLD_700, "2px"]], "press");
          assert.deepEqual(atRest(exit), atRest(rest), "after leaving");
          assert.deepEqual(moved(hover, press, exit), [], `rest ${rest.boxes}`);
          assert.deepEqual([rest, hover, press, exit].map((s) => s.plain), ["none", "none", "none", "none"], "a text decoration underlines the line as well");
        });
        await check(`${engine} ${size}, reduced motion: keyboard focus on ${HERO_LINE} moves nothing and draws no line, it turns the underline gold-700 inside a 2px focus ring, and no box moves`, () => {
          assert.equal(focus.on[1], true, "the line has no keyboard focus");
          assert.deepEqual([...atRest(focus), focus.running, focus.ring], ["none", "none", "0 1", [GOLD_700, "1px"], INK, 0, ["solid", "2px", "0px"]], "focus");
          assert.deepEqual(moved(focus), [], `rest ${rest.boxes}`);
          assert.equal(focus.plain, "none", "a text decoration underlines the line as well");
        });
      }
      await ctx.close();
    }
  }
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: engine === "chromium", reducedMotion: "no-preference" });
    await ctx.route((url) => !url.href.startsWith(base), (r) => r.abort());
    const p = await ctx.newPage();
    await p.goto(`${base}/`, { waitUntil: "load" });
    await settle(p);
    const link = p.locator(SEL);
    const c = await link.evaluate((a) => {
      a.addEventListener("click", (e) => e.preventDefault());
      a.scrollIntoView({ block: "center", behavior: "instant" });
      const r = a.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, touch: matchMedia("(hover: none)").matches };
    });
    const rest = await p.evaluate(STATE, SEL);
    let held;
    if (engine === "chromium") {
      const cdp = await ctx.newCDPSession(p);
      const tap = cdp.send("Input.synthesizeTapGesture", { x: c.x, y: c.y, duration: 600, tapCount: 1, gestureSourceType: "touch" });
      await p.waitForTimeout(400);
      held = await p.evaluate(STATE, SEL);
      await tap;
    } else {
      await p.mouse.move(c.x, c.y);
      await p.mouse.down();
      await quiet(link);
      held = await p.evaluate(STATE, SEL);
      await p.mouse.up();
    }
    await quiet(link);
    const after = await p.evaluate(STATE, SEL);
    await check(`${engine} 390x844 touch: a finger held on ${HERO_LINE} gives a 2px gold-700 underline with the star and arrow still and no line drawn, letting go leaves nothing lifted or drawn, and no box moves`, () => {
      assert.ok(c.touch, "the touch context reports a hovering pointer");
      assert.deepEqual([held.on[2], held.deco, held.star, held.ext, held.scale, held.plain], [true, [GOLD_700, "2px"], "none", "none", "0 1", "none"], "held");
      assert.deepEqual([after.ext, after.scale], ["none", "0 1"], "after");
      assert.deepEqual([held.boxes, after.boxes].filter((x) => x !== rest.boxes), [], `rest ${rest.boxes}`);
    });
    await ctx.close();
  }
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "no-preference" });
    await ctx.route((url) => !url.href.startsWith(base), (r) => r.abort());
    const p = await ctx.newPage();
    const ends = [];
    for (const [path, sel] of [["/about", 'main .lnk:has(use[href="#i-external"])'], ["/services", 'main .lnk:has(use[href="#i-arrow"])']]) {
      await p.goto(`${base}${path}`, { waitUntil: "load" });
      await p.evaluate(() => document.fonts.ready);
      const link = p.locator(sel).first();
      await link.scrollIntoViewIfNeeded();
      await p.mouse.move(2, 2);
      await link.hover();
      await quiet(link);
      ends.push([path, await link.evaluate((a) => getComputedStyle(a.querySelector("svg.icon")).translate)]);
    }
    await check(`${engine} 1440x900: a hovered external link on /about lifts its icon 2px up and right, and a hovered arrow link on /services still slides its arrow 3px right`, () => assert.deepEqual(ends, [["/about", "2px -2px"], ["/services", "3px"]]));
    await ctx.close();
  }
  await browser.close();
  const fresh = await type.launch();
  const ref = await (await fresh.newContext()).newPage();
  for (const [width, height, dpr, block] of LINE_RUNS) {
    const ctx = await fresh.newContext({ viewport: { width, height }, deviceScaleFactor: dpr, reducedMotion: "no-preference" });
    await ctx.route((url) => !url.href.startsWith(base), (r) => r.abort());
    if (block) await ctx.route(new RegExp(`/(${block})-latin\\.[^/]+\\.woff2$`), (r) => r.abort());
    const p = await ctx.newPage();
    await p.goto(`${base}/`, { waitUntil: "load" });
    await settle(p);
    const link = p.locator(SEL);
    const g = await link.evaluate((a) => {
      a.addEventListener("click", (e) => e.preventDefault());
      a.scrollIntoView({ block: "center", behavior: "instant" });
      const walk = document.createTreeWalker(a, NodeFilter.SHOW_TEXT), range = document.createRange();
      let n = walk.nextNode();
      while (n && (!n.data.trim() || n.parentElement.closest(".sr-only"))) n = walk.nextNode();
      range.selectNodeContents(n);
      const t = range.getBoundingClientRect(), l = a.getBoundingClientRect();
      range.selectNodeContents(document.querySelector("main > section.hero > .hero__exp"));
      const x = range.getBoundingClientRect();
      return { t: [t.left, t.right], l: [l.left, l.top, l.right, l.bottom], x: [x.right, x.bottom] };
    });
    const snap = async (clip, css) => {
      const tag = css && (await p.addStyleTag({ content: css }));
      if (tag) await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const png = `data:image/png;base64,${(await p.screenshot({ clip })).toString("base64")}`;
      if (tag) {
        await tag.evaluate((e) => e.remove());
        await quiet(link);
      }
      return png;
    };
    const clip = { x: Math.floor(g.l[0] - 6), y: Math.floor(g.l[1] - 4), width: Math.ceil(g.l[2] - g.l[0] + 12), height: Math.ceil(g.l[3] - g.l[1] + 8) };
    const span = [Math.round((g.t[0] - clip.x + 2) * dpr), Math.round((g.t[1] - clip.x - 2) * dpr)];
    const over = [(g.t[0] + g.t[1]) / 2, (g.l[1] + g.l[3]) / 2];
    await p.mouse.move(2, 2);
    await quiet(link);
    const rest = await snap(clip), bare = await snap(clip, BARE);
    await p.mouse.move(...over);
    await p.waitForTimeout(50);
    await link.evaluate((a) => a.getAnimations({ subtree: true }).forEach((x) => { x.pause(); x.currentTime = 100; }));
    const mid = await snap(clip);
    await link.evaluate((a) => a.getAnimations({ subtree: true }).forEach((x) => x.play()));
    await quiet(link);
    const hover = await snap(clip);
    await p.mouse.down();
    await quiet(link);
    const press = await snap(clip);
    await p.mouse.up();
    await p.mouse.move(2, 2);
    await quiet(link);
    await p.evaluate(() => {
      document.activeElement?.blur();
      document.getElementById("main").focus();
    });
    await p.keyboard.press(engine === "webkit" ? "Alt+Tab" : "Tab");
    await quiet(link);
    const focused = await link.evaluate((a) => a.matches(":focus-visible"));
    const focus = await snap(clip, NO_RING);
    const ringClip = { ...clip, width: Math.ceil(Math.min(g.l[2], g.x[0]) - clip.x + 6), height: Math.ceil(g.x[1] + 2 - clip.y) };
    const across = [Math.round((g.l[0] - clip.x) * dpr), Math.round((Math.min(g.l[2], g.x[0]) - clip.x) * dpr)];
    const ringed = await snap(ringClip);
    const ring = await ref.evaluate(ROWS, [ringed, await snap(ringClip, NO_RING), ...across, 0]), ink = await ref.evaluate(ROWS, [ringed, await snap(ringClip, NO_EXP), ...across, 0]);
    await p.evaluate(() => document.activeElement?.blur());
    await p.emulateMedia({ reducedMotion: "reduce" });
    await p.mouse.move(...over);
    await quiet(link);
    const calm = await snap(clip);
    const R = {};
    for (const [k, png] of Object.entries({ rest, mid, hover, focus, calm, press })) R[k] = await ref.evaluate(ROWS, [png, bare, ...span, 0.3]);
    const size = `${width}x${height} at ${dpr}x${block ? ", with Geist and Castoro blocked" : ""}`;
    await check(`${engine} ${size}: ${HERO_LINE} has a 1px underline at rest, 100ms into a hover, at the hover's end, at keyboard focus and on a hover with reduced motion its line sits on the same device pixel rows, and a press makes it 2px from that top row, so the line never hops or doubles`, () => {
      assert.equal(R.rest.length, dpr, `rest rows ${R.rest}`);
      assert.deepEqual({ mid: R.mid, hover: R.hover, focus: R.focus, calm: R.calm }, { mid: R.rest, hover: R.rest, focus: R.rest, calm: R.rest }, `rest rows ${R.rest}`);
      assert.deepEqual(R.press, Array.from({ length: 2 * dpr }, (_, i) => R.rest[0] + i), `press rows ${R.press}, rest rows ${R.rest}`);
    });
    await check(`${engine} ${size}: the keyboard focus ring of ${HERO_LINE} ends at least 2px above the ink of ${EXP}`, () => {
      assert.ok(focused, "the line has no keyboard focus");
      assert.ok(ring.length && ink.length, `ring rows ${ring}, experience line rows ${ink}`);
      assert.ok(ink[0] - ring[ring.length - 1] - 1 >= 2 * dpr, `${(ink[0] - ring[ring.length - 1] - 1) / dpr}px between the ring and the experience line`);
    });
    await ctx.close();
  }
  await fresh.close();
}

server.close();
if (failures) {
  console.error(`\n${failures} hero reviews browser assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll hero reviews browser tests passed");
process.exit(0);
