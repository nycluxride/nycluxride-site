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
const HERO_LINE = GOOGLE.qualifier === "almost" ? `${GOOGLE.rating} from almost ${COUNT} reviews` : `${GOOGLE.rating} from ${COUNT} reviews on Google`;
const AS_OF = GOOGLE.checked === null ? "N" : new Date(`${GOOGLE.checked}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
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

check("test/fixtures/google-reviews.json holds the review count, the date it was read on the Google listing and almost or no qualifier", () => {
  assert.ok(GOOGLE.count !== null && GOOGLE.checked !== null, "google-reviews.json count and checked date are not set");
  assert.ok(Number.isInteger(GOOGLE.count) && GOOGLE.count > 0 && /^\d{4}-\d{2}-\d{2}$/.test(GOOGLE.checked), "test/fixtures/google-reviews.json is not a rating, a count and a date");
  assert.ok([undefined, null, "almost"].includes(GOOGLE.qualifier), "the qualifier in test/fixtures/google-reviews.json is neither almost nor none");
});

check(`index.html: right under the H1 and before Professional, Luxury, Reliable, one line reads ${HERO_LINE}, a link to the Google listing like Read all reviews on Google that opens in a new tab, a gold star first and the external icon last, named ${HERO_LINE} (opens in a new tab)`, () => {
  const h1 = hero.querySelector(":scope > h1#hero-h");
  const rate = h1.nextElementSibling;
  assert.ok(rate?.matches("p.hero__rate"), "no reviews line right after the H1");
  assert.ok(rate.nextElementSibling.matches("ul.hero__tags:not(.hero__tags--svc)"), "Professional, Luxury, Reliable does not follow the reviews line");
  assert.equal(doc.querySelectorAll(".hero__rate").length, 1);
  const a = rate.querySelector(":scope > a.lnk:only-child");
  const all = [...band.querySelectorAll(":scope > p.btn-row > a")].find((x) => norm(x.textContent).startsWith("Read all reviews on Google"));
  assert.equal(all.getAttribute("href"), GOOGLE.source);
  assert.deepEqual([a?.getAttribute("href"), a?.getAttribute("target"), a?.getAttribute("rel")], [GOOGLE.source, "_blank", "noopener"]);
  assert.deepEqual([...a.children].map((n) => [n.tagName.toLowerCase(), n.getAttribute("class"), n.getAttribute("aria-hidden"), n.querySelector("use")?.getAttribute("href") ?? null]), [["svg", "icon icon--fill", "true", "#i-star"], ["svg", "icon", "true", "#i-external"], ["span", "sr-only", null, null]]);
  assert.equal(shown(a), HERO_LINE);
  assert.equal(norm(a.textContent), `${HERO_LINE} (opens in a new tab)`);
  assert.equal(GOOGLE.line, HERO_LINE, "the line in test/fixtures/google-reviews.json is not its rating, qualifier and count");
  assert.ok(GOOGLE.line.length <= 36, `${GOOGLE.line.length} characters, more than fit 272px on a 320px phone`);
  assert.doesNotMatch(rate.textContent, /[\u2013\u2014;:!?]/);
});

check(`index.html: the Reviews band reads On Google, as of ${AS_OF}, able to break only before the date, and gives the hero line's Google rating, ${GOOGLE.rating}, with no star by the Google name`, () => {
  const line = hero.querySelector(":scope > p.hero__rate");
  assert.ok(line, "no reviews line in the hero");
  const score = band.querySelector(":scope > p.rev__score");
  const label = score.querySelector(":scope > .rev__g");
  assert.equal(norm(label.textContent), `On Google, as of ${AS_OF}`, "the band does not give the checked date");
  assert.deepEqual([...label.childNodes].map((n) => (n.nodeType === 3 ? n.data : n.nodeType === 1 ? `${n.localName}.${n.className} ${norm(n.textContent)}` : n.nodeName)), ["span.nowrap On Google, as of", " ", `span.nowrap ${AS_OF}`], "On Google, as of and the date are not each a span.nowrap with one space between, so a 320px phone can break inside one");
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
  assert.deepEqual(hits, GOOGLE.count === null ? [] : [`index.html: ${COUNT} reviews`]);
});

const cssFile = readdirSync(join(ROOT, "assets")).find((f) => /^lux\.[A-Za-z0-9_-]+\.css$/.test(f));
const css = read(`assets/${cssFile}`);
check(`assets/${cssFile}: on phones the reviews line takes the top of the first line's row, whose gold rule gives way to the line's underline, and on desktop it sits between the headline and the promises' rule, with the headline budget 20px larger`, () => {
  const pages = css.slice(css.indexOf("@layer pages{"));
  for (const r of [".home .hero__rate{grid-row:2;align-self:start;z-index:1;margin:2px 0 0}", ".home .hero__rate .lnk{display:flex;gap:6px;min-block-size:0;margin-block:-4px;padding-block:4px;font:500 13px/16px var(--font-sans);color:var(--ink);white-space:nowrap}", ".home .hero__rate+.hero__tags{background:none}"]) assert.ok(pages.includes(`\n${r}\n`), r);
  const at = pages.indexOf(".home .hero__promise{grid-area:4/content-start/5/text-end;");
  const desk = pages.slice(pages.lastIndexOf("@media (min-width:928px) and (min-aspect-ratio:4/3) and (min-height:501px){", at), pages.indexOf("}}", at) + 2);
  for (const r of [".home .hero__rate{grid-area:4/content-start/5/text-end;margin:4px 0 0}", ".home .hero__rate .lnk{font-size:15px;line-height:20px}", ".home .hero__rate~.hero__promise{margin-block-start:calc(clamp(16px,var(--h1) * .26,24px) + 16px)}"]) assert.ok(desk.includes(`\n${r}\n`), r);
  assert.equal(css.split("(var(--ph) - 240px) / 2.04").length - 1, 1, "the desktop headline budget is not 240px");
});

if (failures) {
  console.error(`\n${failures} hero reviews assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll hero reviews tests passed");
process.exit(0);
