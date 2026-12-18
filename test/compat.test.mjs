import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const ROOT = process.env.SITE_ROOT || join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const ASSETS = join(ROOT, "assets");
const asset = (re) => readFileSync(join(ASSETS, readdirSync(ASSETS).find((n) => re.test(n))), "utf8");
const LUX = asset(/^lux\.[A-Za-z0-9_-]+\.css$/);
const BOOK = asset(/^book\.[A-Za-z0-9_-]+\.css$/);
const LUXJS = asset(/^lux\.[A-Za-z0-9_-]+\.js$/);
const PAY = asset(/^pay\.[A-Za-z0-9_-]+\.js$/);
const GATE = "@supports not (selector(:popover-open) and selector(:dir(ltr)))";
const NO_HAS = "@supports not selector(:has(*))";

let failures = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    console.error(`  FAIL ${name}\n       ${String(err.message).split("\n").slice(0, 8).join("\n       ")}`);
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
    const head = s.slice(k, open).replace(/^[\s;}]*/, "").trim();
    const end = blockEnd(s, open);
    if (head.startsWith("@")) {
      if (/^@(media|supports|layer|container)/.test(head)) out.push(...rules(s, open + 1, end - 1, [...at, head]));
    } else out.push({ selector: head, body: s.slice(open + 1, end - 1), at, end });
    k = end;
  }
  return out;
}

function topLevel(selector) {
  const parts = [];
  let d = 0, cur = "";
  for (const c of selector) {
    if (c === "(") d++;
    if (c === ")") d--;
    if (c === "," && !d) {
      parts.push(cur);
      cur = "";
    } else cur += c;
  }
  parts.push(cur);
  return parts;
}

const outsideIs = (part, pseudo) => {
  let rest = part;
  for (let i; (i = rest.search(/:(is|where)\(/)) >= 0; ) {
    const open = rest.indexOf("(", i);
    let d = 1, j = open + 1;
    for (; j < rest.length && d; j++) d += rest[j] === "(" ? 1 : rest[j] === ")" ? -1 : 0;
    rest = rest.slice(0, i) + rest.slice(j);
  }
  return rest.includes(pseudo);
};

for (const [name, css] of [["lux.css", LUX], ["book.css", BOOK]]) {
  const all = rules(css);

  test(`${name}: a selector an older browser does not know never sits in a list with other selectors or inside :has() outside a forgiving :is(), so the other selectors keep working`, () => {
    const bad = [];
    for (const { selector } of all) {
      const parts = topLevel(selector);
      for (const pseudo of [":popover-open", ":user-invalid", ":user-valid"]) {
        if (parts.length > 1 && parts.some((p) => outsideIs(p, pseudo))) bad.push(selector);
        if (parts.length > 1 && parts.some((p) => new RegExp(`:has\\([^()]*${pseudo}`).test(p))) bad.push(selector);
      }
      if (parts.length > 1 && parts.some((p) => p.includes("::-webkit-")) && parts.some((p) => !p.includes("::-webkit-"))) bad.push(selector);
    }
    assert.deepEqual(bad, []);
  });

  test(`${name}: every block for browsers with scripting is repeated, rule for rule, for browsers older than the scripting media feature, behind a gate that is false in every current browser`, () => {
    const re = /@media ([^{]*\(scripting:enabled\)[^{]*)\{/g;
    let m, count = 0;
    while ((m = re.exec(css))) {
      count++;
      const end = blockEnd(css, re.lastIndex - 1);
      const body = css.slice(re.lastIndex, end - 1);
      const rest = m[1].split(/,(?![^()]*\))/).map((q) => q.replace(/\s*\(scripting:enabled\)\s*(and\s*)?/, "").replace(/\s*and\s*$/, "").trim()).join(",");
      const copy = `${GATE}{${rest ? `@media ${rest}{${body}}` : body}}`;
      assert.ok(css.startsWith(copy, end), `no fallback right after @media ${m[1]}`);
      re.lastIndex = end;
    }
    assert.ok(count > 0, "no scripting block");
  });

  test(`${name}: every mask also has its -webkit-mask twin for Chrome before 120 and Samsung Internet before 25`, () => {
    const bad = all.filter(({ body, at }) => /(^|;)mask(-image)?:/.test(body) && !/-webkit-mask/.test(body) && !/(^|;)mask:[^;]*exclude/.test(body) && !at.some((a) => a.includes("mask-composite"))).map(({ selector }) => selector);
    assert.deepEqual(bad, []);
    if (/(^|;)mask:[^;]*exclude/.test(css)) assert.ok(css.includes("@supports not (mask-composite:exclude)"), "a mask with exclude has no fallback");
  });

  test(`${name}: every selected state drawn with :has(:checked) on a label or card has a class twin for browsers without :has(), which lux.js keeps on the label of a checked input`, () => {
    const HAS = /(label|\.bk-card|\.bk-mrow):has\(:checked\)/g;
    let count = 0;
    for (const { selector, body, end, at } of all) {
      if (at.includes(NO_HAS)) continue;
      const parts = topLevel(selector).filter((p) => p.match(HAS)).map((p) => p.replace(HAS, "$1.is-ck")).filter((p) => !p.includes(":has("));
      if (!parts.length) continue;
      count++;
      assert.ok(css.startsWith(`${NO_HAS}{${parts.join(",")}{${body}}}`, end), `no class twin after ${selector}`);
    }
    assert.ok(count > 0, "no selected state");
  });
}

test("lux.css: the menu panel shows from html[data-nav-open] in browsers that do not know :popover-open", () => {
  assert.ok(LUX.includes("html[data-nav-open] .nav-panel,.nav-panel:is(:popover-open){visibility:visible;opacity:1}"));
});

test("lux.css: an empty native date or time field reads muted in Firefox, with the WebKit edit field in its own rule", () => {
  assert.ok(LUX.includes(".field :is([type=date],[type=time]):invalid{color:var(--muted)}.field :is([type=date],[type=time]):invalid::-webkit-datetime-edit{color:var(--muted)}"));
});

test("lux.js: ARIA properties and role fall back to attributes in Firefox before 119, and checked labels get is-ck only where :has() is missing, also when a script checks an input", () => {
  const head = LUXJS.slice(0, LUXJS.indexOf("var d=document"));
  assert.match(head, /"role Current Disabled Expanded Label Modal"\.split\(" "\)/);
  assert.match(head, /p in EP\|\|Object\.defineProperty\(EP,p,/);
  assert.match(head, /CSS\.supports\("selector\(:has\(\*\)\)"\)\|\|\(Object\.defineProperty\(HI,"checked",\{\.\.\.CK,set\(v\)\{CK\.set\.call\(this,v\);queueMicrotask\(SC\)\}\}\),addEventListener\("change",SC,!0\),SC\(\)\)/);
  assert.match(head, /classList\.toggle\("is-ck",!!l\.querySelector\("input:checked"\)\)/);
  for (const prop of ["ariaExpanded", "ariaModal", "ariaLabel", "ariaCurrent", "ariaDisabled", "role"]) assert.ok(LUXJS.includes(`.${prop}=`) && head.includes(prop.replace("aria", "") === prop ? prop : prop.slice(4)), prop);
});

test("pay.js: Continue to payment, opened from the phone bar or the page, pays by a plain button press where the browser has no requestSubmit", () => {
  assert.ok(PAY.includes('BG.onclick=()=>F.dataset.step=="details"?JA(0,BG):NX.onclick();') && PAY.includes('P2<1?(bz(1),F.dataset.go=1,F.dispatchEvent(new Event("nlr:pay")),F.requestSubmit?F.requestSubmit(B):B.click()):pc()'));
  assert.ok(!/F\.requestSubmit\(B\)(?!:B\.click)/.test(PAY.replace("F.requestSubmit?F.requestSubmit(B):B.click()", "")));
});

if (failures) {
  console.error(`\n${failures} compat test(s) failed`);
  process.exit(1);
}
console.log("\nAll compat tests passed");
