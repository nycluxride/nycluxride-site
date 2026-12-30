import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const ROOT = process.env.SITE_ROOT || join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const ASSETS = join(ROOT, "assets");
const asset = (re) => readFileSync(join(ASSETS, readdirSync(ASSETS).find((n) => re.test(n))), "utf8");
const CSS = { "lux.css": asset(/^lux\.[A-Za-z0-9_-]+\.css$/), "book.css": asset(/^book\.[A-Za-z0-9_-]+\.css$/) };
const KEPT = [
  /^main:has\(\.fits \[value="\d+"\]:checked\) /,
  /^main:has\(:is\(#airport-[a-z]+,#[a-z-]+\):target\) :is\(#airport-[a-z]+,#[a-z-]+\)>th$/,
];
const KEPT_COUNT = 17;
const BEFORE_LUX = ":is(html:not(.hdr-ready) main):focus-within:has(:is(input:not([type=checkbox],[type=radio]),textarea,select):focus)~.actionbar";
const WAS_BEFORE_LUX = "html:not(.hdr-ready):has(:is(input:not([type=checkbox],[type=radio]),textarea,select):focus) .actionbar";
const HEAD_KIN = ["P", "UL", "OL", "DL", "H3"];

let failures = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    console.error(`  FAIL ${name}\n       ${String(err.message).split("\n").slice(0, 12).join("\n       ")}`);
  }
}

function blockEnd(s, open) {
  let d = 1, j = open + 1, str = null;
  for (; j < s.length && d; j++) {
    const c = s[j];
    if (str) {
      if (c === "\\") j++;
      else if (c === str) str = null;
      continue;
    }
    if (c === '"' || c === "'") str = c;
    else if (c === "{") d++;
    else if (c === "}") d--;
  }
  return j;
}

function rules(s, from = 0, to = s.length, at = []) {
  const out = [];
  let k = from;
  while (k < to) {
    const open = s.indexOf("{", k);
    if (open < 0 || open >= to) break;
    const head = s.slice(k, open).replace(/^[\s;}]*/, "").replace(/^@layer [^;{]*;/, "").trim();
    const end = blockEnd(s, open);
    if (head.startsWith("@")) {
      if (/^@(media|supports|layer|container|starting-style)/.test(head)) out.push(...rules(s, open + 1, end - 1, [...at, head]));
    } else out.push({ selector: head, at });
    k = end;
  }
  return out;
}

function split(s, stop) {
  const parts = [];
  let d = 0, cur = "", str = null, mark = "";
  for (const c of s) {
    if (str) {
      cur += c;
      if (c === str) str = null;
      continue;
    }
    if (c === '"' || c === "'") str = c;
    if (c === "(" || c === "[") d++;
    if (c === ")" || c === "]") d--;
    if (!d && stop.test(c)) {
      if (cur) parts.push([mark, cur]);
      if (cur) mark = "";
      if (c.trim()) mark = c;
      cur = "";
    } else cur += c;
  }
  if (cur) parts.push([mark, cur]);
  return parts;
}
const list = (s) => split(s, /,/).map(([, x]) => x.trim());
const compounds = (s) => split(s, /[\s>+~]/);
const pseudo = (s, i) => {
  const open = s.indexOf("(", i);
  let d = 1, j = open + 1;
  for (; j < s.length && d; j++) d += s[j] === "(" ? 1 : s[j] === ")" ? -1 : 0;
  return [s.slice(open + 1, j - 1), j];
};
const bare = (s) => {
  let rest = s;
  for (let i; (i = rest.search(/:(is|where|not|has|nth-[a-z-]+)\(/)) >= 0; ) rest = rest.slice(0, i) + rest.slice(pseudo(rest, i)[1]);
  return rest;
};
const named = (s) => {
  if (/[.#\[]/.test(bare(s))) return true;
  for (const m of s.matchAll(/:(is|where)\(/g)) if (list(pseudo(s, m.index)[0]).every((a) => named(compounds(a).at(-1)[1]))) return true;
  return false;
};
const tagged = (s) => {
  if (/^[a-z]/i.test(s)) return true;
  for (const m of s.matchAll(/:(is|where)\(/g)) if (list(pseudo(s, m.index)[0]).every((a) => named(compounds(a).at(-1)[1]) || tagged(compounds(a).at(-1)[1]))) return true;
  return false;
};
const WIDE = /^(html|body|main)?$/;
function wide(selector, outer = "") {
  for (const [, c] of compounds(selector)) {
    for (const m of c.matchAll(/:(is|where)\(/g)) {
      const [args, end] = pseudo(c, m.index);
      if (list(args).some((a) => a.includes(":has(") && wide(a, outer + c.slice(0, m.index) + c.slice(end)))) return true;
    }
    for (const m of c.matchAll(/:has\(/g)) {
      const before = outer + c.slice(0, m.index);
      if (!insideIs(c, m.index) && !named(before) && WIDE.test(bare(before).replace(/:[a-z-]+\(?/g, ""))) return true;
    }
  }
  return false;
}
function insideIs(c, at) {
  for (const m of c.matchAll(/:(is|where)\(/g)) if (m.index < at && pseudo(c, m.index)[1] > at) return true;
  return false;
}

test("the scope checks below catch the selectors this release took out", () => {
  for (const s of ["html:has(#nav-panel:popover-open) main", ".hdr-ready :has(.bk)>.actionbar", ":has(.bk:not([data-step=search]))>.actionbar", "body:has(.bk-page) .site-header", ":root:has(.hero__book)", ".band.frame+.frame+.section.frame>.grid12>:is(.toc,:has(.toc)):first-child", ".home :has(>.waits)", "main:has(>.bk-page)", "html:has(#bk-pills.is-on)", ".fleet-sets:not(:has(.fleet-set:target))>:has(.fleet-card:only-child)", ":is(#luxury-sprinter,:has(>.fleet-card:only-child)) .fleet-card", WAS_BEFORE_LUX, BEFORE_LUX]) assert.ok(wide(s), s);
  for (const s of [".bk:has(#q-error.is-on) #bk-kids", ".site-header:has(#nav-panel:is(:popover-open))~:is(main,footer)", ".rail:has(>.toc) a", ".bk-act:not(:has(.bk-q.is-on))>#q-body", ".steps>li:not(:has(>p))", ".band:has(#resume:target)+.bk-page .bk", "#bk-check .bk-trip__rows>div:is(:first-child,:has([data-c=rd]))", ":is(.tpick,.fits) label:has(:checked)", ".fleet-sets:not(:has(.fleet-set:target))>.fleet-set:has(.fleet-card:only-child)", ":is(#luxury-sprinter,.fleet-grid:has(>.fleet-card:only-child)) .fleet-card"]) assert.ok(!wide(s), s);
  for (const s of [".prose>*+*", ".facts--lead>*+*", "[aria-labelledby=related-reading]>div~*", ".prose :is(h2,h3)+*"]) assert.ok(loose(s), s);
  for (const s of [".eyebrow+*", ".bk-q0~*", "p+p", ".band .lede+*", ".prose>:not(.eyebrow,h2,h3)+:is(h2,h3)", ".prose>:where(:not(:first-child))"]) assert.ok(!loose(s), s);
});

function loose(selector) {
  const c = compounds(selector);
  return c.some(([mark, x], i) => i && /[+~]/.test(mark) && !named(c[i - 1][1]) && !named(x) && !tagged(x));
}

for (const [name, css] of Object.entries(CSS)) {
  const all = rules(css).flatMap(({ selector, at }) => list(selector).map((part) => ({ part, at })));

  test(`${name}: no selector asks html, body, main or an unnamed element what it holds with :has(), so a change in one place does not restyle the page`, () => {
    const found = all.filter(({ part }) => wide(part));
    const kept = found.filter(({ part }) => KEPT.some((re) => re.test(part)));
    const typing = found.filter(({ part }) => part === BEFORE_LUX);
    const bad = found.filter((r) => !kept.includes(r) && !typing.includes(r));
    assert.deepEqual(bad.map(({ part }) => part), []);
    assert.equal(kept.length, name === "lux.css" ? KEPT_COUNT : 0, "the seat chips and link highlights of /fleet and /rates, which take no insertion");
    assert.deepEqual(typing.map(({ at }) => at.filter((a) => !a.startsWith("@layer"))), name === "lux.css" ? [[]] : [], "the bar while typing, until lux.js has run, in every browser and window");
  });

  test(`${name}: no sibling rule leaves both sides unnamed, since one such rule restyles everything under the parent of an inserted element`, () => {
    assert.deepEqual(all.filter(({ part }) => loose(part)).map(({ part }) => part), []);
  });
}

for (const [name, css] of Object.entries(CSS)) {
  test(`${name}: no rule with :has() ends in an unnamed element, since browsers keep one list of what every :has() may restyle and such a rule makes it everything inside`, () => {
    const found = rules(css).filter(({ at }) => !at.some((a) => a.includes("forced-colors:active"))).flatMap(({ selector }) => list(selector)).filter((part) => {
      const c = compounds(part), last = c.at(-1)[1];
      return c.slice(0, -1).some(([, x]) => x.includes(":has(")) && !named(last) && !tagged(last);
    });
    assert.deepEqual(found, []);
  });
}

function htmlFiles(dir) {
  return readdirSync(dir).flatMap((n) => {
    if (["node_modules", ".git", "test", "scripts", "api", "assets", "portal", "fleet"].includes(n)) return [];
    const full = join(dir, n);
    return statSync(full).isDirectory() ? htmlFiles(full) : n.endsWith(".html") ? [full] : [];
  });
}
const PAGES = htmlFiles(ROOT).map((f) => [relative(ROOT, f), new JSDOM(readFileSync(f, "utf8")).window.document]);

test("each page carries the class its content asks for: is-book with the booking page, is-conf with the confirmation, home with the home card, assure-on with a banner form and no lead facts", () => {
  const bad = [];
  for (const [f, d] of PAGES) {
    const h = d.documentElement.classList, has = (s) => !!d.querySelector(s);
    for (const [cls, on] of [["is-book", has("main>.bk-page .bk")], ["is-conf", has("main>.bk-conf")], ["home", has(".hero__book")], ["assure-on", has(".banner--book #bk-assure") && !has(".facts--lead")]]) if (h.contains(cls) !== on) bad.push(`${f}: ${cls} ${h.contains(cls)}`);
    if (has(".bk") !== has("#book-form")) bad.push(`${f}: .bk is not #book-form`);
  }
  assert.deepEqual(bad, []);
  assert.deepEqual(PAGES.filter(([, d]) => d.documentElement.matches(".is-book,.is-conf,.assure-on")).map(([f]) => f).sort(), ["book.html", "booking-confirmed.html", "services.html"]);
});

test("the bar while typing before lux.js has run asks for the focus in main first and for lux.js before that, so no page is searched at rest or once lux.js has run, and every page has its text fields in the one main that the bar follows", () => {
  const [, c] = compounds(BEFORE_LUX)[0], at = (s) => c.indexOf(s);
  assert.ok(at(":is(html:not(.hdr-ready) main)") === 0 && at(":focus-within") > 0 && at(":focus-within") < at(":has("), c);
  const bad = [];
  for (const [f, d] of PAGES) {
    const field = "input:not([type=checkbox],[type=radio]),textarea,select";
    if (d.querySelectorAll("main").length !== 1 || !d.querySelector("body>main~.actionbar")) bad.push(`${f}: the bar does not follow main`);
    if ([...d.querySelectorAll(field)].some((x) => !x.closest("body>main"))) bad.push(`${f}: a text field outside main`);
  }
  assert.deepEqual(bad, []);
});

test("the named rules reach the same elements as the ones they replace", () => {
  const bad = [], seen = { heads: 0, related: 0, facts: 0, waits: 0, toc: 0, cards: 0, sets: 0 };
  for (const [f, d] of PAGES) {
    for (const e of d.querySelectorAll(".prose h2,.prose h3")) {
      const n = e.nextElementSibling;
      if (!n) continue;
      seen.heads++;
      if (!HEAD_KIN.includes(n.tagName)) bad.push(`${f}: ${n.tagName} follows ${e.tagName}`);
    }
    for (const r of d.querySelectorAll("[aria-labelledby=related-reading]")) {
      const kids = [...r.children], at = kids.findIndex((x) => x.tagName === "DIV");
      if (at < 0) continue;
      seen.related++;
      kids.forEach((x, i) => (i > at) !== /^(P|A)$/.test(x.tagName) && bad.push(`${f}: ${x.tagName} in the related block`));
    }
    seen.facts += d.querySelectorAll(".facts--lead").length;
    for (const w of d.querySelectorAll(".waits")) {
      seen.waits++;
      if (w.parentElement.getAttribute("aria-labelledby") !== "wait-h") bad.push(`${f}: the waiting list left #wait-h's section`);
    }
    for (const r of d.querySelectorAll(".grid12")) {
      if (!r.firstElementChild.querySelector(".toc")) continue;
      seen.toc++;
      if (!r.firstElementChild.matches(".rail")) bad.push(`${f}: a contents list outside .rail`);
    }
    for (const c of d.querySelectorAll(".fleet-card")) {
      seen.cards++;
      if (!c.parentElement.matches(".fleet-grid")) bad.push(`${f}: a class card outside .fleet-grid`);
    }
    for (const s of d.querySelectorAll(".fleet-sets>*")) {
      seen.sets++;
      if (!s.matches(".fleet-set")) bad.push(`${f}: ${s.tagName} in .fleet-sets is no .fleet-set`);
    }
  }
  assert.deepEqual(bad, []);
  assert.ok(seen.heads > 800 && seen.related >= 17 && seen.facts > 80 && seen.waits === 1 && seen.toc >= 2 && seen.cards >= 14 && seen.sets === 8, JSON.stringify(seen));
});

console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
