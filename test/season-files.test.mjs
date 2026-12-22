import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { Script } from "node:vm";
import { JSDOM, ResourceLoader, VirtualConsole } from "jsdom";
import { HOME, HOLDER, assetNames, tagged } from "../scripts/season-tags.mjs";
import { build } from "../scripts/sprinter-pages.mjs";
import { DRIVER_FILES } from "../api/_driver-host.mjs";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const CLOSED = ["404.html", "book.html", "booking-confirmed.html", "card-authorization.html", "privacy-policy.html", "rates.html", "terms-of-service.html"];
const EVENTS = ["DOMContentLoaded", "load", "error", "pageshow", "pagehide", "visibilitychange", "prerenderingchange", "change", "finish", "animationend"];
const read = (file) => readFileSync(join(ROOT, file), "utf8");
const walk = (dir, skip) => readdirSync(join(ROOT, dir)).flatMap((name) => {
  const rel = dir ? `${dir}/${name}` : name;
  if (name.startsWith(".") || skip.includes(name)) return [];
  return statSync(join(ROOT, rel)).isDirectory() ? walk(rel, skip) : [rel];
});
const PAGES = walk("", ["node_modules", "scripts", "test", "assets", "fleet", "portal", "cdn-cgi", "api", "dist"]).filter((file) => file.endsWith(".html")).sort();
const EVERY_HTML = walk("", ["node_modules", "scripts", "test", "fleet", "dist"]).filter((file) => file.endsWith(".html")).sort();
const ASSETS = readdirSync(join(ROOT, "assets"));
const HOMES = ASSETS.filter((name) => /^season-home\.[A-Za-z0-9]{8}\.js$/.test(name));
const NAME = HOMES[0] || "missing-home";
const SRC = existsSync(join(ROOT, "assets", NAME)) ? read(`assets/${NAME}`) : "";

let failures = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    console.error(`  FAIL ${name}\n       ${String(err.message).split("\n").slice(0, 14).join("\n       ")}`);
  }
}

const box = (top, height = 0) => ({ x: 0, y: top, top, left: 0, right: 1280, bottom: top + height, width: 1280, height });

class SeasonOnly extends ResourceLoader {
  fetch(url) {
    const name = new URL(url).pathname.replace(/^\/assets\//, "");
    return name === NAME && existsSync(join(ROOT, "assets", name)) ? Promise.resolve(readFileSync(join(ROOT, "assets", name))) : null;
  }
}

const snipped = (node) => {
  let found = false;
  for (let e = node.parentElement; e; ) {
    if (e.hasAttribute("data-nosnippet")) found = true;
    const next = e.parentElement;
    if (!next && e.getRootNode().host) {
      if (!found) return false;
      found = false;
      e = e.getRootNode().host;
    } else e = next;
  }
  return found;
};

function watch(w, log) {
  let seen = null;
  const visible = (t) => Boolean(t.data.trim()) && !["STYLE", "SCRIPT", "TEMPLATE"].includes(t.parentNode && t.parentNode.nodeName);
  const texts = () => {
    const out = [];
    const roots = [w.document];
    for (let i = 0; i < roots.length; i++) {
      const walker = w.document.createTreeWalker(roots[i], 5);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (n.nodeType === 3) out.push(n);
        else if (n.shadowRoot) roots.push(n.shadowRoot);
      }
    }
    return out;
  };
  const mark = (t) => log.push({ text: t.data.trim().slice(0, 60), ok: snipped(t) });
  const prime = () => {
    if (!seen) seen = new WeakSet(texts());
  };
  const check = (node) => {
    for (const t of texts()) {
      if (seen.has(t)) continue;
      seen.add(t);
      if (visible(t)) mark(t);
    }
    if (node && node.nodeType === 3 && node.isConnected && visible(node)) mark(node);
  };
  for (const [proto, names] of [[w.Node.prototype, ["appendChild", "insertBefore", "replaceChild"]], [w.Element.prototype, ["append", "prepend", "before", "after", "replaceWith", "replaceChildren", "insertAdjacentElement", "insertAdjacentHTML", "insertAdjacentText", "attachShadow"]], [w.DocumentFragment.prototype, ["append", "prepend", "replaceChildren"]], [w.CharacterData.prototype, ["appendData", "insertData", "replaceData", "before", "after", "replaceWith"]]]) {
    for (const name of names) {
      const real = proto[name];
      if (typeof real !== "function") continue;
      proto[name] = function (...args) {
        prime();
        const out = real.apply(this, args);
        check(/Data$/.test(name) ? this : null);
        return out;
      };
    }
  }
  for (const [proto, name] of [[w.Node.prototype, "textContent"], [w.Node.prototype, "nodeValue"], [w.Element.prototype, "innerHTML"], [w.Element.prototype, "outerHTML"], [w.ShadowRoot.prototype, "innerHTML"], [w.CharacterData.prototype, "data"]]) {
    const d = Object.getOwnPropertyDescriptor(proto, name);
    if (!d || !d.set) continue;
    Object.defineProperty(proto, name, { ...d, set(value) {
      prime();
      d.set.call(this, value);
      check(this);
    } });
  }
}

async function visit(file, iso, { spot = 5000 } = {}) {
  const log = [];
  const errors = [];
  const quiet = new VirtualConsole();
  quiet.on("jsdomError", (err) => errors.push(String(err.message || err)));
  quiet.on("error", (...args) => errors.push(args.join(" ")));
  const at = Date.parse(iso);
  const dom = new JSDOM(read(file), {
    url: `https://www.nycluxride.com${file === "index.html" ? "/" : `/${file.replace(/\.html$/, "")}`}`,
    runScripts: "dangerously",
    resources: new SeasonOnly(),
    pretendToBeVisual: true,
    virtualConsole: quiet,
    beforeParse(w) {
      const Real = w.Date;
      w.Date = class extends Real {
        constructor(...args) {
          super(...(args.length ? args : [at]));
        }
        static now() {
          return at;
        }
      };
      w.matchMedia = (query) => ({ media: query, matches: false, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false });
      w.requestIdleCallback = (fn) => w.setTimeout(() => fn({ didTimeout: false, timeRemaining: () => 50 }), 1);
      w.cancelIdleCallback = (id) => w.clearTimeout(id);
      w.Element.prototype.getBoundingClientRect = () => box(spot, 200);
      w.IntersectionObserver = class {
        constructor(fn) {
          this.fn = fn;
        }
        observe(target) {
          w.setTimeout(() => this.fn([{ target, time: 0, isIntersecting: spot < w.innerHeight, intersectionRatio: 0, boundingClientRect: box(spot, 200), intersectionRect: box(0), rootBounds: box(0, w.innerHeight) }], this), 0);
        }
        unobserve() {}
        disconnect() {}
        takeRecords() {
          return [];
        }
      };
      watch(w, log);
    },
  });
  await new Promise((done) => dom.window.addEventListener("load", done));
  await new Promise((done) => dom.window.setTimeout(done, 100));
  const doc = dom.window.document;
  const holders = [...doc.querySelectorAll("[data-season-strip]")];
  const filled = holders.filter((h) => h.shadowRoot && h.shadowRoot.querySelector("div.section"));
  const out = { log, errors: errors.filter((e) => !/^Not implemented/.test(e)), season: !!dom.window.nlrSeason || doc.documentElement.hasAttribute("data-season"), notes: doc.querySelectorAll("[data-season-note]").length, holders: holders.length, strips: filled.length, unmarked: holders.filter((h) => !h.hasAttribute("data-nosnippet")).length + filled.filter((h) => !h.shadowRoot.querySelector("div.section").hasAttribute("data-nosnippet")).length };
  dom.window.close();
  return out;
}

await test("assets/ holds exactly one season-home.*.js and no other season file, so neither the sky script nor the season stylesheet ships, and scripts/season-tags.mjs tags with the home script", () => {
  assert.deepEqual(HOMES.length, 1, HOMES.join(" "));
  assert.deepEqual(ASSETS.filter((name) => /^season/.test(name) && name !== NAME), []);
  assert.deepEqual(assetNames(ROOT), { home: NAME });
});

await test("index.html alone carries a season tag: one bare home tag right after the action bar's </nav>, the last thing before </body>, and one empty strip holder with data-nosnippet right after the hero, ahead of the waiting band", () => {
  assert.equal(HOME, "index.html");
  const html = read("index.html");
  const close = html.indexOf("</nav>", html.lastIndexOf('<nav class="actionbar"'));
  assert.ok(html.lastIndexOf('<nav class="actionbar"') > 0);
  assert.equal(html.slice(close, html.indexOf("</body>", close)), `</nav>\n<script defer src="/assets/${NAME}"></script>\n`);
  assert.equal(html.split("/assets/season").length, 2);
  assert.equal(html.split("</body>").length, 2);
  assert.equal(HOLDER, "<div data-season-strip data-nosnippet></div>");
  assert.equal(html.split(HOLDER).length, 2);
  assert.equal(html.split("data-season").length, 2);
  const doc = new JSDOM(html).window.document;
  const holder = doc.querySelector("[data-season-strip]");
  assert.equal(doc.querySelector("main > section.hero").nextElementSibling, holder);
  assert.ok(holder.nextElementSibling.matches('section.section--band[aria-labelledby="wait-h"]'));
  assert.deepEqual([holder.parentElement.tagName, holder.childNodes.length, holder.getAttributeNames()], ["MAIN", 0, ["data-season-strip", "data-nosnippet"]]);
  assert.ok(PAGES.length >= 115 && PAGES.includes("sprinters-and-coach-buses-nyc.html"), String(PAGES.length));
});

await test("every other page, the seven closed pages of the spec among them, every portal page, the sprite partial and the driver host files name no season file or attribute, and no head names one anywhere", () => {
  assert.deepEqual(CLOSED.filter((file) => !PAGES.includes(file)), []);
  const off = EVERY_HTML.filter((file) => file !== "index.html");
  assert.ok(off.includes("assets/icons.svg.html") && off.includes("portal/ride/index.html") && off.includes("portal/index.html") && CLOSED.every((file) => off.includes(file)), off.join(", "));
  assert.deepEqual(off.filter((file) => /\/assets\/season|data-season/.test(read(file))), []);
  assert.deepEqual(DRIVER_FILES.filter((path) => path.includes("season")), []);
  const driver = DRIVER_FILES.map((path) => [path.slice(1), `${path.slice(1)}/index.html`].find((file) => existsSync(join(ROOT, file)) && statSync(join(ROOT, file)).isFile())).filter(Boolean);
  assert.ok(driver.includes("portal/ride/index.html"), driver.join(", "));
  assert.deepEqual(driver.filter((file) => /\/assets\/season|data-season/.test(read(file))), []);
  assert.deepEqual(EVERY_HTML.filter((file) => /\/assets\/season|data-season/.test(read(file).split("</head>")[0])), []);
});

await test("a rerun of scripts/season-tags.mjs changes no page, and the Sprinters page equals a fresh build from fleet.html", () => {
  const names = assetNames(ROOT);
  assert.deepEqual(PAGES.filter((file) => tagged(read(file), file, names) !== read(file)), []);
  assert.equal(build(), read("sprinters-and-coach-buses-nyc.html"));
});

await test("the /rates template, llms.txt and sitemap.xml name no season file, and lux and book CSS name data-season only in the two lines that center the strip's text and set its greeting from inside the holder's shadow root, so the empty holder has no box of its own", () => {
  for (const file of ["api/_rates-template.mjs", "llms.txt", "sitemap.xml"]) assert.doesNotMatch(read(file), /\/assets\/season|data-season/, file);
  const HOST = [":host([data-season-strip]) :is(.prose,.prose>*){margin-inline:auto;text-align:center}", ":host([data-season-strip]) .prose>.eyebrow{font-weight:600;color:var(--gold-700);text-wrap:balance}"];
  for (const name of ASSETS.filter((n) => /^(lux|book)\.[A-Za-z0-9]{8}\.css$/.test(n))) assert.deepEqual(read(`assets/${name}`).split("\n").filter((line) => /data-season/.test(line)), name.startsWith("lux.") ? HOST : [], name);
});

await test("the home script stays within 6,000 bytes, and in gzip the first view of / stays under 6,000 bytes at every width, while every other page loads no season file", () => {
  const raw = Buffer.byteLength(SRC);
  assert.ok(raw > 0 && raw <= 6000, `${NAME} ${raw}`);
  const zip = gzipSync(SRC).length;
  assert.ok(zip < 6000, `/ ${zip}, not under 6000`);
  assert.deepEqual(PAGES.filter((file) => file !== "index.html" && read(file).includes("/assets/season")), []);
});

await test("asset-hashes.test.mjs budgets the home script once, at its measured size plus at most 100 bytes, and holds no other season row", () => {
  const source = read("test/asset-hashes.test.mjs");
  const found = [...source.matchAll(/\[\/\^season-home\\\.\.\*\\\.js\$\/, (\d+), true\]/g)].map((m) => Number(m[1]));
  const size = existsSync(join(ROOT, "assets", NAME)) ? statSync(join(ROOT, "assets", NAME)).size : 0;
  assert.ok(found.length === 1 && size && found[0] >= size && found[0] <= size + 100, `budget ${found.join(", ") || "missing"} for ${size} bytes`);
  assert.equal((source.match(/\[\/\^season/g) || []).length, 1, "a budget row for another season file is left");
});

await test("the home script is one IIFE, the house form that keeps its names in its own scope", () => {
  const t = SRC.trim();
  assert.ok(/^\((\(\)=>\{|function ?\(\) ?\{)/.test(t) && /\}\)\(\);$/.test(t), NAME);
  assert.doesNotThrow(() => new Script(`[${t.slice(0, -1)}]`), NAME);
});

await test("the home script holds no unload, eval, a string timer, setInterval, a frame loop, a live region, role, autofocus, storage, cookies, analytics, a network call, .animate(, a style write, a dollar figure or a third-party address", () => {
  const banned = [["unload", /unload/], ["eval", /\beval\b/], ["new Function", /\bFunction\s*\(/], ["string timer", /setTimeout\(\s*["'`]/], ["setInterval", /setInterval/], ["requestAnimationFrame", /requestAnimationFrame/], ["live region", /aria-live|ariaLive/], ["role", /\brole\b/], ["autofocus", /autofocus/i], ["storage", /localStorage|sessionStorage|indexedDB|cookie|\bcaches\b|navigator\.storage/i], ["analytics", /nlrGtag|dataLayer|\bgtag\b|sendBeacon/], ["network", /\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|\bimport\s*\(|importScripts|\bWorker\s*\(|new Image\b/], [".animate(", /\.animate\(/], ["style write", /\.style\b|style=|cssText|setAttribute\(\s*["'`]style["'`]/], ["dollar", /\$\s*\d/], ["address", /https?:\/\/|["'`]\/\//]];
  assert.deepEqual(banned.filter(([, re]) => re.test(SRC)).map(([name]) => `${NAME}: ${name}`), []);
});

await test("the home script listens only to page lifecycle, load, media and animation events, never to input, scroll, hover or focus", () => {
  const bad = [];
  for (const [, name] of SRC.matchAll(/addEventListener\(\s*["'`]([A-Za-z]+)["'`]/g)) if (!EVENTS.includes(name)) bad.push(`${NAME}: ${name}`);
  for (const [, name] of SRC.matchAll(/\.on(load|error|change|finish|cancel|abort|scroll|wheel|click|dblclick|contextmenu|pointer[a-z]*|mouse[a-z]*|touch[a-z]*|key[a-z]*|drag[a-z]*|focus[a-z]*|blur|input|resize|animationend|transitionend|pageshow|pagehide|visibilitychange)\s*=(?!=)/g)) if (!EVENTS.map((e) => e.toLowerCase()).includes(name)) bad.push(`${NAME}: on${name}`);
  assert.deepEqual(bad, []);
});

await test("the home script names no /assets/ file: the strip links the lux stylesheet the page already uses, read from the page", () => {
  assert.equal(SRC.match(/\/assets\//g), null);
  assert.match(SRC, /link\[rel=stylesheet\]\[href\*="\/lux\."\]/);
  assert.equal(ASSETS.filter((n) => /^lux\.[A-Za-z0-9]{8}\.css$/.test(n)).length, 1);
  assert.equal(read("index.html").split('<link rel="stylesheet" href="/assets/lux.').length, 2);
});

await test("on the home page every seasonal text joins the page inside the holder's shadow root, under an element there that carries data-nosnippet and a holder that carries it too, a holder already in view stays empty, and an airport page and /contact load nothing seasonal and add no seasonal text", async () => {
  const home = await visit("index.html", "2026-12-24T20:00:00Z");
  assert.deepEqual(home.errors, [], home.errors.join(" | ").slice(0, 300));
  assert.deepEqual([home.season, home.holders, home.strips, home.notes], [true, 1, 1, 0]);
  assert.ok(home.log.some((entry) => entry.text === "Merry Christmas."), JSON.stringify(home.log.map((e) => e.text)));
  assert.deepEqual(home.log.filter((entry) => !entry.ok).map((entry) => entry.text), [], "text added outside data-nosnippet");
  assert.equal(home.unmarked, 0, "a holder or a strip without data-nosnippet");
  const tall = await visit("index.html", "2026-12-24T20:00:00Z", { spot: 300 });
  assert.deepEqual(tall.errors, [], tall.errors.join(" | ").slice(0, 300));
  assert.deepEqual([tall.season, tall.holders, tall.strips, tall.log.length], [true, 1, 0, 0]);
  for (const file of ["locations/jfk-airport.html", "contact.html"]) {
    const out = await visit(file, "2026-12-23T13:00:00Z");
    assert.deepEqual(out.errors, [], `${file}: ${out.errors.join(" | ").slice(0, 300)}`);
    assert.deepEqual([out.season, out.holders, out.strips, out.notes, out.log.filter((entry) => entry.ok).length], [false, 0, 0, 0, 0], file);
  }
});

if (failures) {
  console.error(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log("\nAll season files tests passed");
