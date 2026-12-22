import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const read = (f) => readFileSync(join(ROOT, f), "utf8");
const norm = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const GOOGLE = JSON.parse(read("test/fixtures/google-reviews.json"));
const COUNT = GOOGLE.count === null ? "N" : GOOGLE.count;
const SHOWN = new Map([[undefined, `${COUNT}`], [null, `${COUNT}`], ["almost", `almost ${COUNT}`], ["plus", `${COUNT}+`]]);
const HERO_LINE = `${GOOGLE.rating} from ${SHOWN.get(GOOGLE.qualifier)} reviews${GOOGLE.qualifier === "almost" ? "" : " on Google"}`;
const EXP = "Our team has 15 years in transportation";
const doc = new JSDOM(read("index.html")).window.document;
const hero = doc.querySelector("main > section.hero");
const band = doc.querySelector('main section[aria-labelledby="rev-h"]');
const shown = (el) => {
  const c = el.cloneNode(true);
  for (const n of c.querySelectorAll(".sr-only, script, style, svg")) n.remove();
  return norm(c.textContent);
};
function htmlFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (["node_modules", ".git", "scripts", "test", "assets", "fleet", "portal", ".vercel", "dist"].includes(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...htmlFiles(full));
    else if (name.endsWith(".html")) out.push(relative(ROOT, full));
  }
  return out.sort();
}

let failures = 0;
function check(name, fn) {
  try {
    fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    console.error(`  FAIL ${name}\n       ${String(err.message).split("\n").slice(0, 12).join("\n       ")}`);
  }
}

check("test/fixtures/google-reviews.json holds the review count, the date it was read on the Google listing and almost, plus or no qualifier, and with plus the count seen on Google that day, a whole number at least the count", () => {
  assert.ok(GOOGLE.count !== null && GOOGLE.checked !== null, "google-reviews.json count and checked date are not set");
  assert.ok(Number.isInteger(GOOGLE.count) && GOOGLE.count > 0 && /^\d{4}-\d{2}-\d{2}$/.test(GOOGLE.checked), "test/fixtures/google-reviews.json is not a rating, a count and a date");
  assert.ok(SHOWN.has(GOOGLE.qualifier), "the qualifier in test/fixtures/google-reviews.json is not almost, plus or none");
  if (GOOGLE.qualifier === "plus") assert.ok(Number.isInteger(GOOGLE.seen) && GOOGLE.seen >= GOOGLE.count, `with plus, seen in test/fixtures/google-reviews.json is ${JSON.stringify(GOOGLE.seen)}, not a whole number of reviews at least the count ${GOOGLE.count}`);
});

check(`index.html: right under the H1 and before the experience line, one line reads ${HERO_LINE}, a link to the Google listing like Read all reviews on Google that opens in a new tab, a gold star first, the text in the span.lnk__name its underline is drawn from and the external icon last, named ${HERO_LINE} (opens in a new tab)`, () => {
  const h1 = hero.querySelector(":scope > h1#hero-h");
  const rate = h1.nextElementSibling;
  assert.ok(rate?.matches("p.hero__rate"), "no reviews line right after the H1");
  assert.ok(rate.nextElementSibling?.matches("p.hero__exp"), "the experience line does not follow the reviews line");
  assert.equal(doc.querySelectorAll(".hero__rate").length, 1);
  const a = rate.querySelector(":scope > a.lnk:only-child");
  const all = [...band.querySelectorAll(":scope > p.btn-row > a")].find((x) => norm(x.textContent).startsWith("Read all reviews on Google"));
  assert.equal(all.getAttribute("href"), GOOGLE.source);
  assert.deepEqual([a?.getAttribute("href"), a?.getAttribute("target"), a?.getAttribute("rel")], [GOOGLE.source, "_blank", "noopener"]);
  assert.deepEqual([...a.children].map((n) => [n.tagName.toLowerCase(), n.getAttribute("class"), n.getAttribute("aria-hidden"), n.querySelector("use")?.getAttribute("href") ?? null]), [["svg", "icon icon--fill", "true", "#i-star"], ["span", "lnk__name", null, null], ["svg", "icon", "true", "#i-external"], ["span", "sr-only", null, null]]);
  assert.deepEqual([[...a.childNodes].filter((n) => n.nodeType !== 1).length, a.querySelector(":scope > .lnk__name").innerHTML], [0, HERO_LINE], `the line's text is not the span.lnk__name alone reading ${HERO_LINE}`);
  assert.equal(shown(a), HERO_LINE);
  assert.equal(norm(a.textContent), `${HERO_LINE} (opens in a new tab)`);
  assert.equal(GOOGLE.line, HERO_LINE, "the line in test/fixtures/google-reviews.json is not its rating, qualifier and count");
  assert.ok(GOOGLE.line.length <= 36, `${GOOGLE.line.length} characters, more than fit 272px on a 320px phone`);
  assert.doesNotMatch(rate.textContent, /[\u2013\u2014;:!?]/);
});

check(`index.html: right after the reviews line and before Professional, Luxury, Reliable, a plain p.hero__exp reads ${EXP}, once on the site, with no dash, semicolon, colon, ! or ?`, () => {
  const exp = hero.querySelector(":scope > p.hero__rate")?.nextElementSibling;
  assert.ok(exp?.matches("p.hero__exp"), "no experience line right after the reviews line");
  assert.ok(exp.nextElementSibling?.matches("ul.hero__tags:not(.hero__tags--svc)"), "Professional, Luxury, Reliable does not follow the experience line");
  assert.equal(exp.outerHTML, `<p class="hero__exp">${EXP}</p>`);
  assert.doesNotMatch(exp.textContent, /[-\u2010-\u2015;:!?]/);
  const seen = [];
  for (const f of [...htmlFiles(ROOT), "llms.txt"]) {
    const s = read(f);
    for (const k of [EXP, 'class="hero__exp"']) for (let n = s.split(k).length - 1; n > 0; n--) seen.push(`${f}: ${k}`);
  }
  assert.deepEqual(seen, [`index.html: ${EXP}`, 'index.html: class="hero__exp"']);
});

check(`index.html: the Reviews band reads On Google with no date, and gives the hero line's Google rating, ${GOOGLE.rating}, with no star by the Google name`, () => {
  const line = hero.querySelector(":scope > p.hero__rate");
  assert.ok(line, "no reviews line in the hero");
  const score = band.querySelector(":scope > p.rev__score");
  const label = score.querySelector(":scope > .rev__g");
  assert.equal(norm(label.textContent), "On Google", "the band label is not just On Google");
  assert.deepEqual([...label.childNodes].map((n) => (n.nodeType === 3 ? n.data : n.nodeName)), ["On Google"], "the band label holds more than the words On Google, such as a date");
  assert.deepEqual([score.querySelector(":scope > b").textContent, norm(score.textContent).match(/\b\d\.\d\b/g), score.querySelectorAll("svg, [aria-label]").length], [GOOGLE.rating, [GOOGLE.rating], 0], "the band gives another rating, or a star or a label by the Google name");
  assert.deepEqual((line.textContent.match(/\b\d\.\d\b/g) || []).filter((r) => r !== GOOGLE.rating), [], "the hero line gives another rating");
  assert.ok(/^\d\.\d$/.test(GOOGLE.rating), "test/fixtures/google-reviews.json is not a rating, a count and a date");
});

check(`${GOOGLE.count === null ? "no page shows a review count while the count is not set" : "the review count shows once on the site, in the hero line"}, and no page's JSON-LD carries a rating or a review`, () => {
  const hits = [];
  for (const f of htmlFiles(ROOT)) {
    const d = new JSDOM(read(f)).window.document;
    for (const m of shown(d.body).matchAll(/\b\d[\d,]*\+?\s+(?:Google\s+|customer\s+|rider\s+)?reviews\b/gi)) hits.push(`${f}: ${m[0]}`);
    for (const s of d.querySelectorAll('script[type="application/ld+json"]')) assert.doesNotMatch(s.textContent, /aggregateRating|"Review"|"review"|ratingValue|reviewCount|ratingCount/, f);
  }
  for (const m of read("llms.txt").matchAll(/\b\d[\d,]*\+?\s+(?:Google\s+|customer\s+|rider\s+)?reviews\b/gi)) hits.push(`llms.txt: ${m[0]}`);
  assert.deepEqual(hits, GOOGLE.count === null ? [] : [`index.html: ${GOOGLE.qualifier === "plus" ? `${COUNT}+` : COUNT} reviews`]);
});

check("no page, llms.txt or structured data dates the company to 2011 or gives it 15 years: no 2011 at all, no 15 years of chauffeur service, trusted for 15 years, decade and a half or foundingDate, and 15 years, 15-year, 15 yrs or fifteen years shows only in the experience line, in the source and in the text with tags and entities resolved", () => {
  const BAD = /\b2011\b|\b(?:15|fifteen)\+?[\s\u2010-\u2015-]+(?:years?|yrs?)\s+of\s+(?:trusted\s+)?chauffeur|trusted\s+for\s+(?:15|fifteen)\b|decade\s+and\s+a\s+half|foundingDate/gi;
  const YEARS = /\b(?:15|fifteen)(?:\+|[\s\u2010-\u2015-]*plus)?[\s\u2010-\u2015-]+(?:years?|yrs?)\b/gi;
  const decode = (s) => s.replace(/&nbsp;/gi, "\u00a0").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([\da-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)));
  const parts = (root) => [root.textContent, ...[...root.querySelectorAll("*")].flatMap((e) => [...e.attributes].map((x) => x.value)), ...[...root.querySelectorAll("template")].flatMap((t) => parts(t.content))];
  const bad = [], years = { source: [], text: [] };
  for (const f of [...htmlFiles(ROOT), "llms.txt"]) {
    const source = decode(read(f));
    const text = f.endsWith(".html") ? parts(new JSDOM(read(f)).window.document.documentElement).join("\n") : source;
    for (const m of `${source}\n${text}`.matchAll(BAD)) bad.push(`${f}: ${m[0]}`);
    for (const [k, s] of Object.entries({ source, text })) for (const m of s.matchAll(YEARS)) years[k].push(`${f}: ${m[0]}`);
  }
  assert.deepEqual(bad, []);
  assert.deepEqual(years, { source: ["index.html: 15 years"], text: ["index.html: 15 years"] });
});

const cssFile = readdirSync(join(ROOT, "assets")).find((f) => /^lux\.[A-Za-z0-9_-]+\.css$/.test(f));
const css = read(`assets/${cssFile}`);
check(`assets/${cssFile}: on phones the reviews line takes the top of the first line's row, whose gold rule gives way to the line's underline, and on desktop it sits between the headline and the promises' rule, with the headline budget at 262px for it and the experience line`, () => {
  const pages = css.slice(css.indexOf("@layer pages{"));
  for (const r of [".home .hero__rate{grid-row:2;align-self:start;z-index:1;margin:2px 0 0}", ".home .hero__rate .lnk{display:flex;gap:6px;min-block-size:0;margin-block:-4px;padding-block:4px;font:500 13px/16px var(--font-sans);color:var(--ink)}", ".home .hero__rate+.hero__tags{background:none}"]) assert.ok(pages.includes(`\n${r}\n`), r);
  const at = pages.indexOf(".home .hero__promise{grid-area:6/content-start/7/text-end;");
  const desk = pages.slice(pages.lastIndexOf("@media (min-width:928px) and (min-aspect-ratio:4/3) and (min-height:501px),(min-width:1024px) and (max-height:500px){", at), pages.indexOf("}}", at) + 2);
  for (const r of [".home .hero__rate{grid-area:4/content-start/5/text-end;margin:4px 0 0}", ".home .hero__rate .lnk{font-size:15px;line-height:20px}", ".home .hero__rate~.hero__promise{margin-block-start:calc(clamp(16px,var(--h1) * .26,24px) - 8px)}"]) assert.ok(desk.includes(`\n${r}\n`), r);
  assert.equal(css.split("(var(--ph) - 262px) / 2.04").length - 1, 1, "the desktop headline budget is not 262px");
});

const EXP_CSS = {
  pages: [
    ".home .hero__exp{grid-row:2;align-self:start;margin:calc(9px + 4em / 3) 0 -1px;font:400 12px/14px var(--font-sans);color:var(--ink)}",
    ".home .hero__exp+.hero__tags{display:none}",
    "@media (max-width:767px),(max-width:1023px) and (max-height:500px){.home .hero::after{grid-row:2/5}.home .hero__exp{grid-row:3;margin-block-start:7px}.home .hero__tags--svc{grid-row:4}}",
    ".home .hero__rate .lnk{position:relative;margin-inline:-2px;padding-inline:2px;text-decoration:none}",
    ".home .hero__rate .lnk__name{position:relative}",
    '.home .hero__rate .lnk__name::before,.home .hero__rate .lnk__name::after{content:"";position:absolute;inset-inline:0;inset-block-end:-1px;border-block-end:1px solid;transform-origin:0 0;transition:border-color var(--tb)}',
    ".home .hero__rate .lnk__name::after{border-color:var(--gold-700);scale:0 1;transition:scale var(--tb)}",
  ],
  desk: [
    ".home .hero__exp{grid-area:5/content-start/6/text-end;margin:7px 0 0;font-size:14px;line-height:15px;color:var(--ink-2)}",
    ".home .hero__rate .lnk__name::before,.home .hero__rate .lnk__name::after{inset-block-end:0}",
  ],
  motion: ['.home .hero__rate .lnk:focus-visible .icon:has(>[href="#i-external"]){translate:2px -2px;transition:translate var(--dur-quick) var(--ease-quick)}'],
  hover: ['.lnk:hover .icon:has(>[href="#i-external"]){translate:2px -2px}', ".home .hero__rate .lnk:hover .icon--fill{translate:none}"],
  states: [
    "@media (hover:hover){.home .hero__rate .lnk:hover .lnk__name::before{border-color:var(--gold-700)}}",
    ".home .hero__rate .lnk:focus-visible{outline-offset:0}",
    ".home .hero__rate .lnk:focus-visible .lnk__name::before{border-color:var(--gold-700)}",
    "@media (prefers-reduced-motion:no-preference) and (prefers-contrast:no-preference) and (forced-colors:none){.home .hero__rate .lnk:focus-visible .lnk__name::before{border-color:#0000}.home .hero__rate .lnk:focus-visible .lnk__name::after{scale:1;transition:scale var(--dur-quick) var(--ease-quick)}@media (hover:hover){.home .hero__rate .lnk:hover .lnk__name::before{border-color:#0000}.home .hero__rate .lnk:hover .lnk__name::after{scale:1;transition:scale var(--dur-quick) var(--ease-quick)}}}",
    ".home .hero__rate .lnk:active .lnk__name::before{border-color:var(--gold-700);scale:1 2;transition:none}",
  ],
};
const depthAt = (i) => [...css.slice(0, i)].reduce((d, c) => d + (c === "{") - (c === "}"), 0);
const blockAt = (i) => {
  for (let k = css.indexOf("{", i), d = 0; k >= 0 && k < css.length; k++) {
    if (css[k] === "{") d++;
    else if (css[k] === "}" && --d === 0) return css.slice(i, k + 1);
  }
  return "";
};
const topBlock = (head) => {
  assert.equal(css.split(head).length - 1, 1, `${head.trim()} is not in the stylesheet once`);
  const i = css.indexOf(head) + 1;
  assert.equal(depthAt(i), 0, `${head.trim()} is inside another block`);
  return blockAt(i);
};
check(`assets/${cssFile}: on phones and tablets the experience line takes the row of Professional, Luxury, Reliable and on desktop it sits between the reviews line and the promises, 2px lower than before so the focus ring clears it, the reviews line draws its underline and its gold line as two 1px borders of the span.lnk__name at one inset in place of a text decoration, and unlayered, it lifts only its external arrow and draws the gold line in place of the underline on hover and keyboard focus with motion, turns the underline gold-700 at once with reduced motion and makes it a 2px gold-700 line on press`, () => {
  const layer = blockAt(css.indexOf("@layer pages{"));
  for (const r of EXP_CSS.pages) assert.ok(layer.includes(`\n${r}\n`), r);
  const at = layer.indexOf(".home .hero__promise{grid-area:6/content-start/7/text-end;");
  const desk = layer.slice(layer.lastIndexOf("@media (min-width:928px) and (min-aspect-ratio:4/3) and (min-height:501px),(min-width:1024px) and (max-height:500px){", at), layer.indexOf("}}", at) + 2);
  for (const r of EXP_CSS.desk) assert.ok(desk.includes(`\n${r}\n`), r);
  const motion = topBlock("\n@media (prefers-reduced-motion:no-preference){\n");
  for (const r of EXP_CSS.motion) assert.ok(motion.includes(`\n${r}\n`), r);
  const hover = topBlock("\n@media (hover:hover) and (prefers-reduced-motion:no-preference){\n");
  for (const r of EXP_CSS.hover) assert.ok(hover.includes(`\n${r}\n`), r);
  assert.ok(css.slice(css.indexOf(hover) + hover.length).startsWith(`\n${EXP_CSS.states.join("\n")}\n@keyframes vt-out{`), "the hover, focus and press states do not follow the hover block, outside every layer");
});

check(`assets/${cssFile}: the desktop hero gives the reviews line, the experience line and the promises a row each, so larger text pushes the lines apart, the photo spans the text rows, the trip type tab's row follows its text, and the booking bar, the trust section and the two cards keep their order with and without scripts`, () => {
  const head = "@media (min-width:928px) and (min-aspect-ratio:4/3) and (min-height:501px),(min-width:1024px) and (max-height:500px){";
  const comp = blockAt(css.indexOf("@layer components{")), pages = blockAt(css.indexOf("@layer pages{"));
  const blocks = (layer) => layer.split(head).slice(1).map((_, i) => {
    let at = -1;
    for (let k = 0; k <= i; k++) at = layer.indexOf(head, at + 1);
    let d = 0;
    for (let k = layer.indexOf("{", at + head.length - 1); k < layer.length; k++) if (layer[k] === "{") d++;
      else if (layer[k] === "}" && --d === 0) return layer.slice(at, k + 1);
    return "";
  }).join("\n");
  const c = blocks(comp), p = blocks(pages);
  for (const r of ["--pg:22px;--tab:2.75em;", "grid-template-rows:1fr auto auto auto auto auto 1.25fr var(--tab) repeat(4,auto)", ".hero__photo{grid-area:1/photo-start/9/photo-end;"]) assert.equal(c.split(r).length - 1, 1, r);
  for (const r of [".home .hero__promise{grid-area:6/content-start/7/text-end;", "\n.home .hero__book{grid-area:9/content;margin:0}\n.home .hero>.trust{grid-row:10}\n.home .seats{grid-row:11}\n.home .pets{grid-row:12}}"]) assert.equal(p.split(r).length - 1, 1, r);
  assert.equal(css.split("{.home .hero{--tab:0px}.home .seats{grid-row:9}.home .pets{grid-row:10}.home .hero__book{grid-row:11;margin-block-start:16px}.home .hero>.trust{grid-row:12}}").length - 1, 1);
  assert.ok(!css.includes(".hero__exp~.hero__promise"), "the rule the three rows replace is back");
});

if (failures) {
  console.error(`\n${failures} hero reviews assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll hero reviews tests passed");
process.exit(0);
