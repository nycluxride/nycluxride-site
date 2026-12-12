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
const HERO_LINE = GOOGLE.qualifier === "almost" ? `${GOOGLE.rating} from almost ${COUNT} reviews` : `${GOOGLE.rating} from ${COUNT} reviews on Google`;
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".webp": "image/webp", ".avif": "image/avif", ".png": "image/png", ".ico": "image/x-icon", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const INK = "rgb(15, 19, 25)";
const GOLD_700 = "rgb(133, 104, 35)";
const PHONES = [[320, 568], [325, 640], [360, 780], [375, 667], [390, 844], [430, 932], [568, 320], [667, 375], [844, 390], [932, 430], [768, 1024], [820, 1180], [1023, 768], [1024, 800], [1280, 1024]];
const DESK = [[1024, 640], [1024, 768], [1200, 600], [1280, 609], [1280, 650], [1280, 720], [1366, 657], [1366, 768], [1440, 790], [1440, 900], [1536, 730], [1920, 800], [1920, 950], [1920, 969], [1920, 1080], [2560, 1080], [2560, 1300], [2560, 1440]];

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

const settle = async (p) => {
  await p.evaluate(() => document.fonts.ready);
  await p.waitForFunction(() => {
    const img = document.querySelector(".hero__photo picture img");
    return img.complete && img.naturalWidth > 0;
  });
  await p.waitForTimeout(300);
};

const LINE = (desk) => {
  const hero = document.querySelector("main > section.hero"), h1 = hero.querySelector(":scope > h1"), rate = hero.querySelector(":scope > p.hero__rate");
  if (!rate) return null;
  rate.scrollIntoView({ block: "center", behavior: "instant" });
  const a = rate.querySelector(":scope > a"), tags = hero.querySelector(":scope > .hero__tags:not(.hero__tags--svc)"), promise = hero.querySelector(":scope > .hero__promise");
  const q = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, h: r.height }; };
  const range = document.createRange(), tops = new Set();
  for (const n of a.childNodes) {
    if (n.nodeType !== 3) continue;
    range.selectNodeContents(n);
    for (const r of range.getClientRects()) if (r.width > 1) tops.add(Math.round(r.top));
  }
  const ab = q(a), cs = getComputedStyle(a);
  const out = {
    lines: tops.size,
    font: [cs.fontSize, cs.lineHeight, cs.color, cs.fontWeight, cs.textDecorationLine],
    star: getComputedStyle(a.querySelector(":scope > svg:first-child")).color,
    line: q(rate),
    h1: q(h1),
    end: Math.max(...[...a.children].filter((e) => !e.classList.contains("sr-only")).map((e) => e.getBoundingClientRect().right)),
    link: ab,
    hit: [ab.t + 1, ab.b - 1].map((y) => a.contains(document.elementFromPoint(ab.l + 30, y))),
    flat: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
  };
  if (desk) return { ...out, promise: q(promise), photo: hero.querySelector(".hero__photo").getBoundingClientRect().left, rule: getComputedStyle(promise).backgroundImage.startsWith("linear-gradient(rgb(201, 162, 39)") };
  const boxes = () => [h1, tags, hero.querySelector(":scope > .hero__tags--svc"), promise, hero.querySelector(".hero__photo"), hero.querySelector(".hero__photo picture img"), hero.querySelector(":scope > .hero__book"), document.getElementById("bk-search"), document.getElementById("bk-view"), hero].map((e) => (e.getClientRects().length ? Object.values(q(e)).map((v) => Math.round(v * 10) / 10).join() : null));
  const with_ = boxes(), rule = getComputedStyle(tags).backgroundImage;
  rate.remove();
  return { ...out, tagsText: q(tags).t + parseFloat(getComputedStyle(tags).paddingTop), with: with_, without: boxes(), rule, ruleBack: getComputedStyle(tags).backgroundImage.startsWith("linear-gradient(") };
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

for (const [engine, type] of [["chromium", chromium], ["webkit", webkit]]) {
  const browser = await type.launch();
  const runs = [...PHONES.map(([w, h]) => [w, h, true, ""]), [390, 844, false, ""], [1023, 768, false, ""], [390, 844, true, "geist|castoro"], [360, 780, true, "geist|castoro"]];
  for (const [width, height, js, block] of runs) {
    const ctx = await browser.newContext({ viewport: { width, height }, javaScriptEnabled: js, reducedMotion: "reduce" });
    if (block) await ctx.route(new RegExp(`/(${block})-latin\\.[^/]+\\.woff2$`), (r) => r.abort());
    const p = await ctx.newPage();
    await p.goto(`${base}/`, { waitUntil: "load" });
    await settle(p);
    const named = await p.locator("main > section.hero").getByRole("link", { name: `${HERO_LINE} (opens in a new tab)`, exact: true }).count();
    const m = await p.evaluate(LINE, false);
    const how = `${js ? "" : ", without JavaScript"}${block ? ", with Geist and Castoro blocked" : ""}`;
    await check(`${engine} ${width}x${height}${how}: ${HERO_LINE} is one 13px ink line with a gold-700 star, 2px under the H1 at its left edge and at least 4px above Professional, Luxury, Reliable, inside the column and the screen, a 24px tap target named for the link, and the H1, the two lines, the promises, the photo and the booking card are where they are without it`, () => {
      assert.ok(m, "no reviews line in the hero");
      assert.equal(named, 1, "no hero link named for the reviews line");
      assert.equal(m.lines, 1, `${m.lines} lines`);
      assert.deepEqual(m.font, ["13px", "16px", INK, "500", "underline"]);
      assert.equal(m.star, GOLD_700);
      assert.ok(Math.abs(m.line.l - m.h1.l) < 0.5 && Math.abs(m.line.t - m.h1.b - 2) < 0.5 && Math.abs(m.line.h - 16) < 0.5, `line ${JSON.stringify(m.line)}, H1 ${JSON.stringify(m.h1)}`);
      assert.ok(m.tagsText - m.line.b >= 3.5, `the line ends ${Math.round((m.tagsText - m.line.b) * 10) / 10}px above Professional, Luxury, Reliable`);
      assert.ok(m.end <= m.h1.r + 0.5 && m.flat, `the line ends at ${m.end}, the column at ${m.h1.r}`);
      assert.ok(m.link.h >= 24 && m.hit.every(Boolean), `tap target ${m.link.h}px, hits ${m.hit}`);
      assert.deepEqual(m.with, m.without, "a hero box moves when the line is taken out");
      assert.ok(m.rule === "none" && m.ruleBack, "the first line keeps its gold rule under the reviews line, or loses it without the line");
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
    const m = await p.evaluate(LINE, true);
    await check(`${engine} ${width}x${height}: ${HERO_LINE} is one 15px ink line with a gold-700 star, 4px under the headline at its left edge, at least 8px above the promises' gold rule, 32px or more left of the photo, a 24px tap target named for the link`, () => {
      assert.ok(m, "no reviews line in the hero");
      assert.equal(named, 1, "no hero link named for the reviews line");
      assert.equal(m.lines, 1, `${m.lines} lines`);
      assert.deepEqual(m.font, ["15px", "20px", INK, "500", "underline"]);
      assert.equal(m.star, GOLD_700);
      assert.ok(Math.abs(m.line.l - m.h1.l) < 0.5 && Math.abs(m.line.t - m.h1.b - 4) < 0.5, `line ${JSON.stringify(m.line)}, headline ${JSON.stringify(m.h1)}`);
      assert.ok(m.rule && m.promise.t - m.line.b >= 7.5, `the promises' rule starts ${Math.round(m.promise.t - m.line.b)}px under the line`);
      assert.ok(m.end <= m.photo - 32 && m.flat, `the line ends ${Math.round(m.photo - m.end)}px from the photo`);
      assert.ok(m.link.h >= 24 && m.hit.every(Boolean), `tap target ${m.link.h}px, hits ${m.hit}`);
    });
    await ctx.close();
  }
  await browser.close();
}

server.close();
if (failures) {
  console.error(`\n${failures} hero reviews browser assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll hero reviews browser tests passed");
process.exit(0);
