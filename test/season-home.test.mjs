import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, dirname } from "node:path";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const NAMES = readdirSync(join(ROOT, "assets")).filter((f) => /^season-home\.[A-Za-z0-9_-]{6,}\.js$/.test(f));
const SRC = readFileSync(join(ROOT, "assets", NAMES[0]), "utf8");
const PAGE = readFileSync(join(ROOT, "index.html"), "utf8");
const LAYOUT_L = "(min-width:928px) and (min-aspect-ratio:4/3) and (min-height:501px)";
const LUX = /<link rel="stylesheet" href="(\/assets\/lux\.[A-Za-z0-9_-]{6,}\.css)">/.exec(PAGE)[1];
const HEAD = `<link rel="stylesheet" href="${LUX}"><link rel="stylesheet" href="/assets/book.css">`;
const HOLDER = "<div data-season-strip data-nosnippet></div>";
const HERO = '<section class="frame hero" aria-labelledby="hero-h"><h1 class="h-hero" id="hero-h">Travel in <span class="hero__gold">First Class</span></h1><div class="hero__book"></div><figure class="hero__photo"></figure></section>';
const BAND = '<section class="section section--band frame" aria-labelledby="wait-h"><h2 class="h-caps" id="wait-h">Free waiting time</h2></section>';
const HOME = `<main id="main" tabindex="-1">${HERO}${HOLDER}${BAND}</main>`;
const INNER = '<main id="main" tabindex="-1"><section class="banner" aria-labelledby="page-h"><h1 id="page-h">About</h1></section><section class="section section--close frame" aria-labelledby="close-h"><h2 id="close-h">Book a car</h2></section></main>';
const OWN = "@layer h{.section{display:none}}.section.frame{padding-block:var(--section-y-home)}@media print{:host{display:none}}";
const symbol = (id) => new RegExp(`<symbol id="${id}" viewBox="0 0 24 24"><path d="([^"]+)"/></symbol>`).exec(PAGE)[1];
const flat = (s) => s.replace(/\s+/g, "");
const NY = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const ny = (s) => {
  const [y, m, d, h, min] = s.split(/[- :]/).map(Number);
  for (const off of [4, 5]) {
    const t = Date.UTC(y, m - 1, d, h, min) + off * 36e5;
    const p = Object.fromEntries(NY.formatToParts(t).map((x) => [x.type, x.value]));
    if (`${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}` === s) return t;
  }
  throw new Error(`${s} is not a New York wall time`);
};
const noon = (ymd) => ny(`${String(ymd).slice(0, 4)}-${String(ymd).slice(4, 6)}-${String(ymd).slice(6, 8)} 12:00`);

function boot({ ymd = 20261216, at, attrs = "", media = [], body = HOME, head = HEAD, url = "https://www.nycluxride.com/", src = SRC, script = true, idle = "now" } = {}) {
  const { window: w } = new JSDOM(`<!doctype html><html lang="en" class="home"><head>${head}</head><body>${body}<nav class="actionbar" aria-label="Quick actions"><a class="actionbar__cell" href="/book">Book a car</a></nav><script defer src="/assets/${NAMES[0]}"${attrs}></script></body></html>`, { url, runScripts: "outside-only" });
  const d = w.document;
  let now = at === undefined ? noon(ymd) : typeof at === "number" ? at : ny(at);
  w.Date.now = () => now;
  w.matchMedia = (q) => ({ matches: q.split(",").some((part) => media.map(flat).includes(flat(part))), media: q, addEventListener() {}, removeEventListener() {} });
  const observers = [];
  const idles = [];
  w.requestIdleCallback = (fn) => (idle === "now" ? fn() : idles.push(fn));
  w.IntersectionObserver = class {
    constructor(cb) {
      this.cb = cb;
      this.targets = [];
      this.disconnected = false;
      observers.push(this);
    }
    observe(target) {
      this.targets.push(target);
    }
    disconnect() {
      this.disconnected = true;
    }
  };
  Object.defineProperty(w, "innerHeight", { configurable: true, value: 900 });
  const tag = d.querySelector("body > script");
  Object.defineProperty(d, "currentScript", { configurable: true, get: () => (script ? tag : null) });
  const before = d.querySelector("main").innerHTML;
  const headBefore = d.head.innerHTML;
  w.eval(src);
  Object.defineProperty(d, "currentScript", { configurable: true, get: () => null });
  const flush = (top = 5000) => {
    for (const o of observers) for (const target of o.targets) target.getBoundingClientRect = () => ({ top, bottom: top + 400 });
    for (const o of observers.splice(0)) o.cb(o.targets.map((target) => ({ target, isIntersecting: top < 900, boundingClientRect: { top, bottom: top + 400 } })), o);
  };
  return {
    w, d, Z: w.nlrSeason, observers, idles, flush, before, headBefore,
    idle: () => idles.splice(0).forEach((fn) => fn()),
    added: () => d.head.innerHTML !== headBefore,
    holder: () => d.querySelector("[data-season-strip]"),
    strip: () => {
      const root = d.querySelector("[data-season-strip]")?.shadowRoot;
      return (root && [...root.children].find((e) => e.matches("div.section"))) || null;
    },
    load: () => w.dispatchEvent(new w.Event("load")),
    move: (next) => (now = typeof next === "number" ? next : ny(next)),
    show: (persisted) => w.dispatchEvent(new w.PageTransitionEvent("pageshow", { persisted })),
  };
}

const text = (el) => el.textContent.replace(/\s+/g, " ").trim();
const kids = (strip) => [...strip.querySelector(".prose").children].map((e) => e.tagName.toLowerCase() + (e.className ? "." + e.className : ""));
const placed = (o) => {
  o.flush();
  return o.strip();
};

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

test("exactly one season-home asset exists, in one function scope, at most 6,000 bytes", () => {
  assert.equal(NAMES.length, 1, NAMES.join(" "));
  assert.match(SRC.trim(), /^\(\(\)=>\{/);
  assert.match(SRC.trim(), /\}\)\(\);$/);
  assert.ok(Buffer.byteLength(SRC) <= 6000, `${Buffer.byteLength(SRC)} bytes`);
});

test("the generated const lines MO, LK, GJ and LN are each one filled line", () => {
  for (const k of ["MO", "LK", "GJ", "LN"]) assert.equal((SRC.match(new RegExp(`^const ${k}=.*;$`, "gm")) || []).length, 1, k);
  assert.doesNotMatch(SRC, /@@/, "a placeholder is left, run node scripts/season-data.mjs");
});

test("the script has no comments, storage, cookies, analytics, network calls, timers, frame loops or style writes", () => {
  const code = SRC.replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g, '""');
  assert.doesNotMatch(code, new RegExp("(^|\\s)//\\s|/\\*|<!--|^\\s*-- ", "m"));
  assert.doesNotMatch(SRC, /localStorage|sessionStorage|indexedDB|cookie|nlrGtag|dataLayer|gtag\(|sendBeacon|fetch\(|XMLHttpRequest|WebSocket/);
  assert.doesNotMatch(SRC, /setInterval|setTimeout|requestAnimationFrame|\bunload\b|beforeunload|eval\(|new Function|\.animate\(|\.style\b|style=|aria-live|role=|autofocus|tabindex/);
  assert.doesNotMatch(SRC, /\$\s*\d/);
  assert.doesNotMatch(SRC, /[^\x20-\x7E\n]/);
});

test("the script names no asset and no outside address, creates no element of its own and leaves head alone, and takes the stylesheet its strip links from the page's own lux stylesheet", () => {
  assert.equal(SRC.match(/\/assets\//g), null);
  assert.deepEqual(SRC.match(/https?:\/\/[^"'<>\s]+/g), null);
  assert.doesNotMatch(SRC, /createElement|\.append\(|appendChild|insertBefore|\.before\(|\.after\(|\bhead\b/);
  assert.match(SRC, /link\[rel=stylesheet\]\[href\*="\/lux\."\]/);
});

test("the strip carries data-nosnippet in the markup that fills the holder, and the holder carries it in index.html before any script runs", () => {
  const at = SRC.search(/<div class=\\"section frame\\" data-nosnippet><div class=prose>/);
  assert.ok(at > 0 && at < SRC.indexOf("attachShadow("), "data-nosnippet is not in the strip markup ahead of the fill");
  assert.equal(PAGE.split(HOLDER).length, 2);
});

test("the home script stands alone: with no other season script on the page it publishes window.nlrSeason itself, and it throws nothing without document.currentScript", () => {
  const o = boot({ ymd: 20261224 });
  assert.equal(o.d.documentElement.dataset.season, "xm");
  assert.deepEqual(Object.keys(o.Z).sort(), ["done", "greet", "icon", "link", "look", "off", "strip", "ymd"]);
  assert.deepEqual([o.Z.ymd, o.Z.off, o.Z.done, o.Z.look, o.Z.greet, o.Z.link, o.Z.strip], [20261224, "", 0, "xm", "Merry Christmas.", "c11-2026", o.holder()]);
  const bare = boot({ ymd: 20261224, script: false, attrs: ' data-off="links"' });
  assert.equal(bare.Z.off, "");
  assert.deepEqual(kids(placed(bare)), ["p.eyebrow", "p", "p"]);
  const wide = boot({ ymd: 20261224, media: [LAYOUT_L] });
  assert.deepEqual(Object.keys(wide.Z).sort(), ["done", "greet", "icon", "link", "look", "off", "strip", "ymd"]);
});

const PINS = [
  [20261216, "hs", "Happy holidays.", "c11-2026"], [20261223, "hs", "Happy holidays.", "c11-2026"], [20261224, "xm", "Merry Christmas.", "c11-2026"],
  [20261225, "xm", "Merry Christmas.", "c11-2026"], [20261226, "hs", "Happy holidays.", "c12-2026"], [20261231, "ny-e", "Happy New Year.", "c12-2026"],
  [20270101, "ny-d", "Happy New Year.", "c1-2027"], [20270103, "wi", "", "c1-2027"], [20270104, "wi", "", ""],
  [20270205, "ln", "Happy Lunar New Year.", "c3-2027"], [20270207, "ra", "Ramadan Mubarak. Happy Lunar New Year.", ""], [20270214, "ra", "Ramadan Mubarak.", ""],
  [20270309, "ef", "Eid Mubarak.", ""], [20270313, "sp", "", ""], [20270317, "sp", "Happy St. Patrick's Day.", ""],
  [20270401, "sp", "", "c5-2027"], [20270509, "sp", "Happy Mother's Day.", "c5-2027"], [20270516, "ea", "Eid Mubarak.", "c5-2027"],
  [20270531, "quiet", "", ""], [20270615, "su", "", "c5-2027"], [20270616, "su", "", "c6-2027"],
  [20270620, "su", "Happy Father's Day.", "c6-2027"], [20270704, "jl", "Happy Fourth of July.", "c6-2027"], [20270822, "su", "", "c6-2027"],
  [20270823, "su", "", "c7-2027"], [20270906, "fa", "Happy Labor Day.", "c7-2027"], [20270911, "quiet", "", ""],
  [20270912, "fa", "", "c7-2027"], [20270913, "fa", "", "c8-2027"], [20271031, "hw", "Happy Halloween.", "c8-2027"],
  [20271111, "quiet", "", ""], [20271120, "fa", "", "c9-2027"], [20271121, "fa", "", "c10-2027"],
  [20271124, "tg", "Happy Thanksgiving.", "c10-2027"], [20271126, "hs", "Happy holidays.", "c10-2027"], [20271128, "hs", "Happy holidays.", "c10-2027"],
  [20271129, "hs", "Happy holidays.", "c11-2027"], [20271201, "hs", "Happy holidays.", "c11-2027"], [20290214, "ef", "Eid Mubarak. Happy Lunar New Year.", ""],
  [20301225, "ra", "Ramadan Mubarak. Merry Christmas.", "c11-2030"], [20320213, "ln", "Happy Lunar New Year and Valentine's Day.", "c3-2032"], [20331224, "ef", "Eid Mubarak. Merry Christmas.", "c11-2033"],
  [20341111, "quiet", "", ""], [20351031, "ra", "Ramadan Mubarak.", "c8-2035"], [20361231, "ny-e", "Happy New Year.", "c12-2036"],
];

test("nlrSeason gives the look, greeting and link line of SPEC 4.3 and 5.3 on 45 pinned New York days", () => {
  assert.deepEqual(PINS.map(([ymd]) => {
    const { Z } = boot({ ymd });
    return [ymd, Z.look, Z.greet, Z.link];
  }), PINS);
});

test("the New York day comes from Date.now through one America/New_York formatter, in any visitor time zone, across midnight and both clock changes", () => {
  const zone = process.env.TZ;
  const cases = [
    ["2026-12-25T04:30:00Z", 20261224, "xm"],
    ["2027-01-01T04:59:59Z", 20261231, "ny-e"],
    ["2027-01-01T05:00:00Z", 20270101, "ny-d"],
    ["2027-03-14T06:30:00Z", 20270314, "sp"],
    ["2027-07-04T03:59:00Z", 20270703, "jl"],
    ["2027-07-04T04:00:00Z", 20270704, "jl"],
    ["2027-11-07T05:30:00Z", 20271107, "fa"],
  ];
  try {
    for (const tz of ["America/New_York", "Europe/London", "Asia/Dubai", "Pacific/Kiritimati", "America/Los_Angeles"]) {
      process.env.TZ = tz;
      for (const [utc, ymd, look] of cases) {
        const { Z, d } = boot({ at: Date.parse(utc) });
        assert.deepEqual([Z.ymd, d.documentElement.dataset.season], [ymd, look], `${utc} in ${tz}`);
      }
    }
  } finally {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  }
  assert.equal((SRC.match(/new Intl\.DateTimeFormat\(/g) || []).length, 1, "one New York formatter");
});

test("the preview date works on every host but www.nycluxride.com and nycluxride.com, the script names no hosting vendor, a season-hour changes nothing, and bad values are ignored", () => {
  const on = (url) => boot({ ymd: 20260615, url }).Z;
  assert.deepEqual([on("http://127.0.0.1:4173/?season-date=20261231").ymd, on("http://127.0.0.1:4173/?season-date=20261231").look], [20261231, "ny-e"]);
  assert.deepEqual([on("http://localhost:4173/?season-date=20271125").ymd, on("http://localhost:4173/?season-date=20271125").look], [20271125, "tg"]);
  assert.equal(on("https://season-1-nycluxride.vercel.app/?x=1&season-date=20301225").greet, "Ramadan Mubarak. Merry Christmas.");
  for (const url of ["https://www.vercel.app.example.com/?season-date=20301225", "https://preview.example.org/?season-date=20301225", "https://www.nycluxride.com.example.org/?season-date=20301225", "https://nycluxride.co/?season-date=20301225"]) assert.equal(on(url).greet, "Ramadan Mubarak. Merry Christmas.", url);
  assert.doesNotMatch(SRC, /vercel|netlify|cloudflare|supabase/i, "the home script names no vendor");
  assert.equal(on("http://127.0.0.1:4173/?season-date=20270704&season-hour=09").ymd, 20270704);
  for (const url of ["https://www.nycluxride.com/?season-date=20261231", "https://nycluxride.com/?season-date=20261231", "https://www.nycluxride.com./?season-date=20261231", "https://nycluxride.com./?season-date=20261231", "https://WWW.NYCLUXRIDE.COM/?season-date=20261231", "https://www.nycluxride.com/?x=1&season-date=20261231", "http://127.0.0.1:4173/?season-date=2026-12-31", "http://127.0.0.1:4173/?season-date=202612311", "http://127.0.0.1:4173/?season-date=20261231x", "http://127.0.0.1:4173/?season-hour=9"]) {
    const Z = on(url);
    assert.deepEqual([Z.ymd, Z.look], [20260615, "su"], url);
  }
});

test("on December 24 the strip waits for the first observer callback, then fills the empty holder after the hero through an open shadow root that links the page's lux stylesheet, with the greeting eyebrow and the link line, and nothing joins head", () => {
  const o = boot({ ymd: 20261224 });
  const { d, Z, observers } = o;
  const hero = d.querySelector("main>section.hero"), band = d.querySelector(".section--band"), holder = o.holder();
  assert.equal(d.documentElement.dataset.season, "xm");
  assert.equal(Z.look, "xm");
  assert.equal(holder.shadowRoot, null);
  assert.equal(observers.length, 1);
  assert.deepEqual(observers[0].targets, [holder]);
  const watch = observers[0];
  const strip = placed(o);
  assert.equal(watch.disconnected, true);
  assert.equal(hero.nextElementSibling, holder);
  assert.equal(holder.nextElementSibling, band);
  assert.equal(Z.strip, holder);
  assert.equal(Z.done, 1);
  assert.deepEqual([holder.tagName, holder.attributes.length, holder.getAttribute("data-nosnippet"), holder.childNodes.length], ["DIV", 2, "", 0]);
  const root = holder.shadowRoot;
  assert.equal(root.mode, "open");
  assert.deepEqual([...root.children].map((e) => e.tagName), ["STYLE", "LINK", "DIV"]);
  assert.equal(root.children[0].textContent, OWN);
  assert.deepEqual([root.children[1].getAttribute("rel"), root.children[1].getAttribute("href")], ["stylesheet", LUX]);
  assert.equal(root.children[2], strip);
  assert.equal(strip.className, "section frame");
  assert.equal(strip.getAttribute("data-nosnippet"), "");
  assert.deepEqual(kids(strip), ["p.eyebrow", "p", "p"]);
  const [eyebrow, lead, line] = strip.querySelector(".prose").children;
  assert.equal(text(eyebrow), "Merry Christmas.");
  const icon = eyebrow.querySelector("svg");
  assert.equal(icon.getAttribute("class"), "icon");
  assert.equal(icon.getAttribute("aria-hidden"), "true");
  assert.equal(icon.getAttribute("focusable"), "false");
  assert.equal(icon.getAttribute("color"), "#856823");
  assert.equal(icon.getAttribute("viewBox"), "0 0 24 24");
  assert.deepEqual([...icon.children].map((e) => [e.tagName.toLowerCase(), e.getAttribute("d"), e.getAttribute("vector-effect")]), [["path", symbol("i-sparkle"), null]], "the sparkle is not the sprite's own path");
  assert.equal(lead.querySelector("b").textContent, "Holiday lights by car.");
  assert.equal(text(lead), "Holiday lights by car. See the lights by the hour. The same car and chauffeur stay with you for the whole booking.");
  const a = line.querySelector("a");
  assert.equal(a.className, "lnk");
  assert.equal(a.getAttribute("href"), "/chauffeur-service-nyc");
  assert.equal(text(a), "Chauffeur service by the hour");
  assert.deepEqual([...a.children].map((e) => e.tagName), ["SPAN"]);
  assert.equal(a.firstElementChild.lastElementChild.tagName.toLowerCase(), "svg");
  assert.equal(a.firstElementChild.firstChild.data, "Chauffeur service by the hour", "a space before the arrow takes the link underline with it");
  const arrow = a.firstElementChild.lastElementChild;
  assert.deepEqual([arrow.getAttribute("class"), arrow.getAttribute("aria-hidden"), arrow.getAttribute("focusable"), arrow.getAttribute("overflow")], ["icon", "true", "false", "visible"]);
  const inner = arrow.firstElementChild;
  assert.deepEqual([arrow.children.length, inner.tagName.toLowerCase(), inner.getAttribute("x"), inner.getAttribute("viewBox")], [1, "svg", "8", "0 0 24 24"]);
  assert.deepEqual([...inner.children].map((e) => [e.tagName.toLowerCase(), e.getAttribute("d"), e.getAttribute("vector-effect")]), [["path", symbol("i-arrow"), null]], "the arrow is not the sprite's own path");
  assert.equal(a.hasAttribute("target"), false);
  assert.equal(root.querySelectorAll("use, [id]").length, 0);
  assert.equal(o.added(), false);
  assert.equal(d.querySelector("main").innerHTML, o.before);
  assert.equal(d.querySelectorAll("[data-season-note]").length, 0);
});

test("the strip fills the holder only when the holder is wholly below the view, and one observer looks once", () => {
  const edge = boot({ ymd: 20261223 });
  edge.flush(900);
  assert.ok(edge.strip(), "a holder at the bottom edge of the view stays empty");
  for (const top of [899, 300, -300]) {
    const o = boot({ ymd: 20261223 });
    const watch = o.observers[0];
    o.flush(top);
    assert.deepEqual([o.holder().shadowRoot, o.Z.done, watch.disconnected, o.added()], [null, 0, true, false], `holder at ${top}`);
  }
});

test("the script reads only its tag before the first idle callback, then sets the day, the look and one observer, and fills the holder from a second idle callback only while the holder is still wholly below the view", () => {
  const o = boot({ ymd: 20261224, idle: "manual" });
  assert.deepEqual([o.w.nlrSeason, o.d.documentElement.hasAttribute("data-season"), o.observers.length, o.idles.length], [undefined, false, 0, 1]);
  o.idle();
  assert.deepEqual([o.w.nlrSeason.ymd, o.d.documentElement.dataset.season, o.observers.length, o.idles.length], [20261224, "xm", 1, 0]);
  o.flush(5000);
  assert.deepEqual([o.holder().shadowRoot, o.w.nlrSeason.done, o.idles.length], [null, 0, 1]);
  o.idle();
  assert.deepEqual([o.strip() && text(o.strip().querySelector(".eyebrow")), o.w.nlrSeason.done], ["Merry Christmas.", 1]);
  const late = boot({ ymd: 20261224, idle: "manual" });
  late.idle();
  late.flush(5000);
  late.holder().getBoundingClientRect = () => ({ top: 300, bottom: 700 });
  late.idle();
  assert.deepEqual([late.holder().shadowRoot, late.w.nlrSeason.done, late.idles.length], [null, 0, 0]);
  const seen = boot({ ymd: 20261224, idle: "manual" });
  seen.idle();
  seen.flush(300);
  assert.deepEqual([seen.holder().shadowRoot, seen.idles.length], [null, 0]);
});

test("the strip's own style, ahead of the lux stylesheet, keeps the strip out of layout until lux.css draws its frame, gives it the home page's section spacing and hides it in print, so nothing joins head before or after the fill", () => {
  const o = boot({ ymd: 20261216 });
  assert.equal(o.added(), false);
  o.flush();
  assert.equal(o.added(), false);
  assert.deepEqual([...o.holder().shadowRoot.querySelectorAll("style")].map((x) => x.textContent), [OWN]);
});

test("at layout L the home page gets the same strip as a phone, with the greeting and the link line, and nothing joins head", () => {
  const o = boot({ ymd: 20261224, media: [LAYOUT_L] });
  assert.equal(o.observers.length, 1);
  const strip = placed(o);
  assert.deepEqual(kids(strip), ["p.eyebrow", "p", "p"]);
  assert.equal(text(strip.querySelector(".eyebrow")), "Merry Christmas.");
  assert.equal(o.added(), false);
});

test("SEASON_OFF=links drops the link line and keeps the greeting", () => {
  const strip = placed(boot({ ymd: 20261224, attrs: ' data-off="links"' }));
  assert.deepEqual(kids(strip), ["p.eyebrow"]);
  assert.equal(strip.className, "section frame");
});

test("a hidden c12 line for that year disappears, and a hide for another year or another line changes nothing", () => {
  assert.deepEqual(kids(placed(boot({ ymd: 20261231, attrs: ' data-hide="c12-2026"' }))), ["p.eyebrow"]);
  const strip = placed(boot({ ymd: 20261231, attrs: ' data-hide="c11-2026 c12-2027"' }));
  assert.deepEqual(kids(strip), ["p.eyebrow", "p", "p"]);
  assert.equal(strip.querySelector("b").textContent, "New Year's Eve.");
  assert.equal(strip.querySelector("a").getAttribute("href"), "/chauffeur-service-nyc");
});

test("Memorial Day is quiet: data-season is quiet, there is no strip or observer, and the holder stays empty", () => {
  const o = boot({ ymd: 20270531, media: [LAYOUT_L] });
  assert.equal(o.d.documentElement.dataset.season, "quiet");
  assert.deepEqual([o.Z.greet, o.Z.link, o.Z.strip || null], ["", "", null]);
  assert.deepEqual(o.observers, []);
  assert.deepEqual([o.holder().shadowRoot, o.added()], [null, false]);
});

test("Veterans Day in Ramadan 2034 is quiet: no greeting, strip or link, and the holder stays empty after load", () => {
  const o = boot({ ymd: 20341111 });
  assert.equal(o.d.documentElement.dataset.season, "quiet");
  assert.deepEqual([o.Z.look, o.Z.greet, o.Z.link, o.observers.length, o.added()], ["quiet", "", "", 0, false]);
  o.load();
  assert.equal(placed(o), null);
  assert.equal(o.holder().shadowRoot, null);
});

test("an ordinary day in March has no greeting or link, so there is no strip and nothing joins head", () => {
  const o = boot({ ymd: 20270313 });
  assert.equal(o.d.documentElement.dataset.season, "sp");
  assert.equal(placed(o), null);
  assert.deepEqual(o.observers, []);
  assert.equal(o.added(), false);
});

test("the eyebrow carries the lantern on Lunar New Year and no icon on Valentine's Day or Halloween", () => {
  const ln = placed(boot({ ymd: 20270206 })).querySelector(".eyebrow");
  assert.equal(text(ln), "Happy Lunar New Year.");
  assert.equal(ln.querySelectorAll("svg path").length, 1);
  assert.equal(ln.querySelector("use"), null);
  for (const [ymd, words] of [[20260214, "Happy Valentine's Day."], [20271031, "Happy Halloween."]]) {
    const e = placed(boot({ ymd })).querySelector(".eyebrow");
    assert.equal(text(e), words);
    assert.equal(e.querySelector("svg"), null);
  }
});

test("the eyebrow draws its own crescent and lantern, a barrel lantern with flat caps, a hanger and a tassel and nothing through its center", () => {
  const ra = boot({ ymd: 20270214 }).Z.icon, ln = boot({ ymd: 20270206 }).Z.icon;
  assert.match(ra, /^<svg class=icon aria-hidden=true focusable=false color=#856823 viewBox="0 0 24 24"><path d="M11 4\.1A8 8 0 1 0 19\.4 15\.1 7 7 0 0 1 11 4\.1z"\/><\/svg>$/);
  const d = /<path d="([^"]+)"\/>/.exec(ln)[1];
  assert.equal(d, "M8 6a5 6 0 0 0 0 12h8a5 6 0 0 0 0-12zM12 3v3m0 12v3");
  assert.doesNotMatch(d, /v1[5-9]|v2\d|V1[5-9]|V2\d/, "a stroke runs through the lantern body");
});

test("a persisted pageshow on a new New York day updates ymd, data-season and the nlrSeason look, greeting and icon, and adds nothing to head, while a fresh pageshow changes nothing", () => {
  const o = boot({ ymd: 20261225, media: [LAYOUT_L] });
  const { d, Z } = o;
  o.move("2026-12-26 09:00");
  o.show(false);
  assert.deepEqual([Z.ymd, d.documentElement.dataset.season], [20261225, "xm"]);
  o.show(true);
  assert.deepEqual([Z.ymd, d.documentElement.dataset.season, Z.look, Z.greet], [20261226, "hs", "hs", "Happy holidays."]);
  assert.match(Z.icon, /<path d="M10 3\.5/);
  assert.equal(o.added(), false);
  assert.equal(o.w.nlrSeason, Z);
  o.move("2030-12-25 12:00");
  o.show(true);
  assert.equal(Z.greet, "Ramadan Mubarak. Merry Christmas.");
  assert.doesNotMatch(Z.icon, /<use/);
  o.move("2027-01-02 12:00");
  o.show(true);
  assert.deepEqual([Z.ymd, d.documentElement.dataset.season, Z.greet, Z.icon], [20270102, "wi", "", ""]);
  assert.equal(o.added(), false);
});

test("a persisted pageshow on a new New York day empties the filled holder when its greeting or link line changes, as into Memorial Day, December 26 or New Year's Day, and keeps the strip when both stay the same", () => {
  for (const [from, to, keep, look] of [["2027-05-30 23:55", "2027-05-31 00:05", false, "quiet"], ["2026-12-25 23:55", "2026-12-26 00:05", false, "hs"], ["2026-12-31 23:55", "2027-01-01 00:05", false, "ny-d"], ["2026-12-27 23:55", "2026-12-28 00:05", true, "hs"]]) {
    for (const media of [[], [LAYOUT_L]]) {
      const o = boot({ at: from, media });
      const strip = placed(o);
      assert.ok(strip && strip.isConnected, `${from}: no strip placed`);
      const words = text(strip), root = o.holder().shadowRoot;
      o.move(to);
      o.show(false);
      assert.equal(strip.isConnected, true, `${from}: a fresh pageshow`);
      o.show(true);
      assert.equal(o.d.documentElement.dataset.season, look, from);
      assert.equal(o.strip(), keep ? strip : null, `${from} to ${to}${media.length ? " at layout L" : ""}`);
      assert.deepEqual([o.holder().shadowRoot, root.childNodes.length > 0], [root, keep], `${from}: the holder's shadow root`);
      if (keep) assert.equal(text(strip), words);
      assert.equal(o.added(), false, `${from}: the restore added to head`);
      assert.equal(o.d.querySelector("main").innerHTML, o.before, `${from}: the restore changed the page outside the holder`);
    }
  }
});

test("the strip stays small, plain and in reading order: no ids, headings, roles, styles or focus traps, and the page outside the holder's shadow root is untouched", () => {
  const o = boot({ ymd: 20261223 });
  const strip = placed(o);
  const all = [strip, ...strip.querySelectorAll("*")];
  assert.ok(all.length <= 40, `${all.length} elements`);
  assert.deepEqual(all.filter((e) => e.matches("[id],[style],[role],[aria-live],[tabindex],h1,h2,h3,h4,h5,h6,button,img")).map((e) => e.outerHTML), []);
  assert.equal(o.d.querySelector("main").innerHTML, o.before);
  assert.equal(o.d.head.innerHTML, o.headBefore);
});

test("on a page without the home hero, or a home page without the strip holder, it places nothing and observes nothing", () => {
  const inner = boot({ ymd: 20261224, body: INNER, media: [LAYOUT_L] });
  assert.deepEqual([inner.observers, inner.holder(), inner.added()], [[], null, false]);
  const old = boot({ ymd: 20261224, body: `<main id="main" tabindex="-1">${HERO}${BAND}</main>` });
  assert.deepEqual([old.observers, old.Z.strip, old.added()], [[], null, false]);
  assert.equal(old.d.querySelector("main").innerHTML, old.before);
  const nolux = boot({ ymd: 20261224, head: "" });
  assert.deepEqual([nolux.observers, nolux.holder().shadowRoot], [[], null]);
});

if (failures) {
  console.error(`\n${failures} season-home test(s) failed`);
  process.exit(1);
}
console.log("\nAll season-home tests passed");
process.exit(0);
