import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import vm from "node:vm";
import { build, load, marked, w3Links, HOME_LINES, HOME_FILE } from "../scripts/season-data.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SITE = process.env.SEASON_SITE || ROOT;
const { JSDOM, VirtualConsole } = createRequire(join(SITE, "test", "package.json"))("jsdom");
const MS = 864e5;
const { calendar: cal, content } = load(ROOT);
const fresh = build({ calendar: cal, content });
const ASSETS = join(ROOT, "assets");
const assetNames = existsSync(ASSETS) ? readdirSync(ASSETS) : [];
const homeNames = assetNames.filter((n) => HOME_FILE.test(n));
const SHIPPED = homeNames.length === 1;
const WAIT = `waits for assembly: assets/ holds ${homeNames.length} home scripts, one wanted`;
const HOME = SHIPPED ? readFileSync(join(ASSETS, homeNames[0]), "utf8") : "";

const U = (y, m, d) => Date.UTC(y, m - 1, d) / MS;
const iso = (s) => U(+s.slice(0, 4), +s.slice(5, 7), +s.slice(8, 10));
const wd = (n) => new Date(n * MS).getUTCDay();
const yr = (n) => new Date(n * MS).getUTCFullYear();
const mo = (n) => new Date(n * MS).getUTCMonth() + 1;
const str = (n) => new Date(n * MS).toISOString().slice(0, 10);
const ymdOf = (n) => +str(n).replace(/-/g, "");
const fromYmd = (v) => U(Math.floor(v / 10000), Math.floor(v / 100) % 100, v % 100);
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const nth = (y, m, w, k) => {
  if (k > 0) {
    const f = U(y, m, 1);
    return f + ((w - wd(f) + 7) % 7) + 7 * (k - 1);
  }
  const l = U(y, m + 1, 1) - 1;
  return l - ((wd(l) - w + 7) % 7);
};
const thanksgiving = (y) => nth(y, 11, 4, 4);
const openSunday = (y) => nth(y, 8, 1, -1) - 1;
const YEARS = range(2026, 2036);
const DAYS = range(U(2026, 1, 1), U(2036, 12, 31));
const SEASON = (n) => ["wi", "wi", "sp", "sp", "sp", "su", "su", "su", "fa", "fa", "fa", "wi"][mo(n) - 1];

const nyParts = (ms) => Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" }).formatToParts(new Date(ms)).map((p) => [p.type, +p.value]));
const nyMs = (n, hour = 12, minute = 0) => {
  for (const off of [4, 5]) {
    const t = n * MS + (hour + off) * 3600000 + minute * 60000;
    const p = nyParts(t);
    if (U(p.year, p.month, p.day) === n && p.hour % 24 === hour && p.minute === minute) return t;
  }
  throw new Error(`${str(n)} ${hour}:${minute} is not a New York wall time`);
};

const OCC = new Map(cal.occasions.map((o) => [o.id, o]));
const RES = cal.resolution;
const dated = cal.entries.filter((e) => e.start).map((e) => ({ ...e, s: iso(e.start), t: iso(e.end), occ: OCC.get(e.id) }));
const enabled = dated.filter((e) => e.occ.default !== false);
const hasLayer = (o, l) => o.layers.includes(l);
const byPriority = (a, b) => b.occ.priority - a.occ.priority || (a.t - a.s) - (b.t - b.s) || a.id.localeCompare(b.id);
function resolve(n, pool = enabled) {
  const act = pool.filter((e) => e.s <= n && n <= e.t);
  const season = act.find((e) => e.occ.type === "season");
  const quiet = act.filter((e) => hasLayer(e.occ, "quiet"));
  let decor = act.filter((e) => e.occ.type !== "season" && (hasLayer(e.occ, "look") || hasLayer(e.occ, "greeting")));
  for (const [parent, kids] of Object.entries(RES.parents)) if (decor.some((e) => kids.includes(e.id))) decor = decor.filter((e) => e.id !== parent);
  const hidden = [];
  for (const rule of RES.suppressDuring) {
    if (decor.some((e) => rule.when.includes(e.id))) {
      for (const e of decor) if (rule.hide.includes(e.id)) hidden.push(e.id);
      decor = decor.filter((e) => !rule.hide.includes(e.id));
    }
  }
  decor.sort(byPriority);
  let look = season ? season.id : null;
  let greetings = [];
  if (quiet.length) look = `${season.id} (still)`;
  else {
    const looks = decor.filter((e) => hasLayer(e.occ, "look"));
    if (looks.length) look = looks[0].id;
    const withGreeting = decor.filter((e) => e.occ.greeting);
    const ids = withGreeting.map((e) => e.id);
    const combo = RES.combine.find((c) => c.ids.length === ids.length && c.ids.every((i) => ids.includes(i)));
    greetings = combo ? [combo.greeting] : withGreeting.slice(0, RES.maxGreetings).map((e) => e.occ.greeting);
  }
  const muslim = act.some((e) => ["ramadan", "eid-al-fitr", "eid-al-adha"].includes(e.id));
  return { look, season: season && season.id, greetings, quiet: quiet.map((e) => e.id), hidden, muslim };
}
const LOOK_KEY = { winter: "wi", spring: "sp", summer: "su", fall: "fa", "holiday-season": "hs", christmas: "xm", "lunar-new-year": "ln", "valentines-day": "va", ramadan: "ra", "eid-al-fitr": "ef", "eid-al-adha": "ea", "independence-day": "jl", halloween: "hw", thanksgiving: "tg" };
const GREETING_ONLY = new Set(["st-patricks-day", "mothers-day", "fathers-day", "labor-day"]);
const expectedLook = (n, r) => {
  if (r.quiet.length) return "quiet";
  if (r.look === "new-year") return mo(n) === 12 ? "ny-e" : "ny-d";
  if (GREETING_ONLY.has(r.look)) return LOOK_KEY[r.season];
  return LOOK_KEY[r.look];
};
const expectedGreeting = (r) => r.greetings.map((g) => `${g}.`).join(" ");

const ALLOWED = ["Ramadan Mubarak", "Ramadan Kareem", "Eid Mubarak", "Happy Lunar New Year", "Merry Christmas", "Happy holidays", "Season's greetings", "Happy New Year", "Happy Fourth of July", "Happy Thanksgiving", "Happy Valentine's Day", "Happy St. Patrick's Day", "Happy Mother's Day", "Happy Father's Day", "Happy Labor Day", "Happy Halloween", "Happy Lunar New Year and Valentine's Day"].map((g) => `${g}.`);
const JOINS = ["Ramadan Mubarak. Happy Lunar New Year.", "Ramadan Mubarak. Merry Christmas.", "Ramadan Mubarak. Happy holidays.", "Ramadan Mubarak. Happy New Year.", "Ramadan Mubarak. Happy Thanksgiving.", "Eid Mubarak. Happy Lunar New Year.", "Eid Mubarak. Happy holidays.", "Eid Mubarak. Merry Christmas."];
const PHRASES = [...JOINS, ...ALLOWED].sort((a, b) => b.length - a.length);
const greetingsIn = (text) => {
  let rest = ` ${text} `;
  const found = [];
  for (const p of PHRASES) if (rest.includes(p)) {
    found.push(p);
    rest = rest.split(p).join(" | ");
  }
  return found;
};
const OUT_OF_SCOPE = /\b(easter|passover|pesach|rosh hashanah|yom kippur|hanukkah|chanukah|diwali|holi|vesak|good friday|ash wednesday|lent|ashura|mawlid|muharram|islamic new year|hijri new year|kwanzaa|three kings|epiphany)\b/i;

const LINK_RULES = (y) => {
  const jan = U(y, 1, 1);
  const sundayAfter = jan + (7 - wd(jan));
  const t = thanksgiving(y);
  const s = openSunday(y);
  return [
    ["c1", jan, sundayAfter, ""], ["c2", sundayAfter + 1, U(y, 1, 31), ""], ["c2", U(y, 2, 15), U(y, 3, 1) - 1, ""], ["c2", U(y, 2, 1), U(y, 2, 14), "muslim"],
    ["c3", U(y, 2, 1), U(y, 2, 14), "not muslim"], ["c5", U(y, 4, 1), U(y, 6, 15), ""], ["c6", U(y, 6, 16), s - 7, ""], ["c7", s - 6, s + 14, ""],
    ["c8", s + 15, U(y, 10, 31), ""], ["c9", U(y, 11, 1), t - 5, ""], ["c10", t - 4, t + 3, ""], ["c11", t + 4, U(y, 12, 25), ""], ["c12", U(y, 12, 26), U(y, 12, 31), ""],
  ];
};
const expectedLink = (n, r) => {
  if (r.quiet.length) return null;
  const live = LINK_RULES(yr(n)).filter(([, a, b, c]) => a <= n && n <= b && (c !== "muslim" || r.muslim) && (c !== "not muslim" || !r.muslim));
  assert.ok(live.length <= 1, `${str(n)}: the 5.3 table gives ${live.map((l) => l[0]).join(" and ")}`);
  return live.length && !OFF.has(live[0][0]) ? live[0][0] : null;
};
const OFF = new Set(content.overrides.off);
const LINKS = new Map(content.links.map((l) => [l.id, l]));

const CHROME_TOP = '<header class="site-header"><a class="logo" href="/">NYC LUX RIDE</a></header>';
const CHROME_END = '<footer class="site-footer"><div class="frame"><p>NYC LUX RIDE</p></div></footer>\n<nav class="actionbar" aria-label="Quick actions"><a class="btn" href="/book">Book a car</a></nav>';
const MAIN = '<main><section class="frame hero"><h1 class="h-hero">Car service in New York</h1><div class="hero__book"><form id="book-form"></form></div><section class="trust"><p>Trust</p></section><figure class="hero__photo"></figure></section><div data-season-strip data-nosnippet></div><section class="section section--band frame"><h2>Fleet</h2></section><div class="section frame"><p>Cards</p></div><section class="section frame"><h2>Reviews</h2></section></main>';
const script = SHIPPED ? new vm.Script(HOME, { filename: homeNames[0] }) : null;

const LUX = '<link rel="stylesheet" href="/assets/lux.AbCdEf12.css">';
const own = (e) => (e.shadowRoot && e.shadowRoot.querySelector("div.section")) || e;

async function visit(ms) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>NYC LUX RIDE</title>${LUX}</head><body>${CHROME_TOP}${MAIN}${CHROME_END}\n<script defer src="/assets/${homeNames[0]}"></script>\n</body></html>`;
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on("jsdomError", (e) => errors.push(String(e && e.message)));
  virtualConsole.on("error", (...a) => errors.push(a.map(String).join(" ")));
  const dom = new JSDOM(html, { url: "https://www.nycluxride.com/", runScripts: "outside-only", virtualConsole });
  const w = dom.window;
  const Real = w.Date;
  w.Date = class extends Real {
    constructor(...a) {
      super(...(a.length ? a : [ms]));
    }
    static now() {
      return ms;
    }
  };
  w.IntersectionObserver = class {
    constructor(cb) {
      this.cb = cb;
    }
    observe(target) {
      w.setTimeout(() => this.cb([{ target, isIntersecting: false, intersectionRatio: 0, time: 1, boundingClientRect: { top: 4000, bottom: 4200, left: 0, right: 800, width: 800, height: 200, x: 0, y: 4000 }, rootBounds: { top: 0, bottom: 800, left: 0, right: 1280, width: 1280, height: 800, x: 0, y: 0 } }], this), 0);
    }
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return [];
    }
  };
  w.Element.prototype.getBoundingClientRect = () => ({ top: 4000, bottom: 4200, left: 0, right: 800, width: 800, height: 200, x: 0, y: 4000 });
  const ctx = dom.getInternalVMContext();
  const tag = w.document.querySelector(`script[src="/assets/${homeNames[0]}"]`);
  Object.defineProperty(w.document, "currentScript", { configurable: true, get: () => tag });
  try {
    script.runInContext(ctx);
    Object.defineProperty(w.document, "currentScript", { configurable: true, get: () => null });
  } catch (e) {
    errors.push(String(e && e.stack));
  }
  await new Promise((ok) => (w.document.readyState === "complete" ? ok() : w.addEventListener("load", () => ok())));
  for (let i = 0; i < 3; i++) await new Promise((ok) => w.setTimeout(ok, 0));
  const doc = w.document;
  const tops = [...doc.querySelectorAll("[data-nosnippet]")].filter((e) => !e.parentElement.closest("[data-nosnippet]"));
  const S = w.nlrSeason || null;
  const out = {
    look: doc.documentElement.getAttribute("data-season"),
    text: tops.map((e) => own(e).textContent.replace(/\s+/g, " ").trim()).filter(Boolean).join(" | "),
    links: tops.flatMap((e) => [...own(e).querySelectorAll("a[href]")]).map((a) => a.getAttribute("href")).filter((h) => h.startsWith("/")),
    notes: doc.querySelectorAll("[data-season-note]").length,
    ymd: S ? S.ymd : undefined,
    heads: [...doc.head.querySelectorAll("link[href], script[src]")].map((e) => e.getAttribute("href") || e.getAttribute("src")),
    filled: !!doc.querySelector("main > section.hero + [data-season-strip]")?.shadowRoot,
    errors,
  };
  w.close();
  return out;
}

let failures = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    console.error(`  FAIL ${name}\n       ${String(err.stack || err.message).split("\n").slice(0, 14).join("\n       ")}`);
  }
}

const port = new Map(DAYS.map((n) => [n, resolve(n)]));
const daily = new Map();
let runError = null;
if (SHIPPED) {
  try {
    for (const n of DAYS) daily.set(n, await visit(nyMs(n, 12)));
  } catch (err) {
    runError = err;
  }
}
const needShipped = () => {
  assert.ok(SHIPPED, WAIT);
  if (runError) throw runError;
};

await test("the generator settles every rule in content.json and calendar.json for 2026 to 2036 with no problem", () => {
  assert.deepEqual(fresh.problems, []);
});

await test("content.json holds only the looks, the home link lines, the moon table and the overrides, and nothing in it or in the generated lines names a notice, a staff text, a closure or a Gridlock day", () => {
  assert.deepEqual(Object.keys(content), ["about", "version", "from", "to", "base", "rules", "lines", "moon", "looks", "links", "overrides"]);
  assert.deepEqual(Object.keys(content.lines), HOME_LINES);
  assert.deepEqual(Object.keys(content.rules).sort(), ["fixed", "open", "table", "thanksgiving", "weekday"]);
  const NOTICE = /\b(notices?|gridlock|staff|parades?|marathon|closures?|closed|storms?|snow)\b/i;
  for (const [name, text] of [["content.json", JSON.stringify(content)], ...Object.entries(fresh.lines.home)]) assert.doesNotMatch(text, NOTICE, name);
});

await test("on all 4,018 days of 2026 to 2036 the shipped home script, run in node:vm on the home page at noon New York time, matches the port of resolve from verify.mjs over calendar.json for the look, the greetings and the quiet flag, with the calendar's St. Patrick's, Mother's, Father's and Labor Day looks mapped to the season", () => {
  needShipped();
  assert.equal(daily.size, 4018);
  const bad = [];
  for (const n of DAYS) {
    const r = port.get(n);
    const got = daily.get(n);
    const want = { look: expectedLook(n, r), greeting: expectedGreeting(r), quiet: r.quiet.length > 0 };
    const found = greetingsIn(got.text);
    const have = { look: got.look, greeting: found.join(" + "), quiet: got.look === "quiet" };
    if (got.errors.length || got.notes || got.ymd !== ymdOf(n) || have.look !== want.look || have.greeting !== want.greeting || have.quiet !== want.quiet) bad.push(`${str(n)} want ${JSON.stringify(want)} got ${JSON.stringify(have)}${got.errors.length ? ` errors ${got.errors.slice(0, 2).join(" / ")}` : ""}`);
  }
  assert.deepEqual(bad.slice(0, 8), [], `${bad.length} of 4018 days differ`);
});

await test("quiet days give no look, greeting or link, leave the strip holder empty and add nothing to head, no look, greeting or link outlasts its window on any of the 4,018 days, and the seasons turn on the first of December, March, June and September", async () => {
  needShipped();
  const bad = [];
  for (const n of DAYS) {
    const r = port.get(n);
    const got = daily.get(n);
    const want = expectedLink(n, r);
    const leads = content.links.filter((l) => got.text.includes(l.lead) && got.links.includes(l.href)).map((l) => l.id);
    const have = leads.length === 1 ? leads[0] : leads.length ? leads.join("+") : null;
    if (have !== want) bad.push(`${str(n)} link want ${want} got ${have}`);
    if (want && got.links.filter((h) => h === LINKS.get(want).href).length !== 1) bad.push(`${str(n)} link ${want} shows ${got.links.length} links`);
    if (r.quiet.length && (got.look !== "quiet" || greetingsIn(got.text).length || got.links.length)) bad.push(`${str(n)} quiet day shows ${got.look} ${got.text}`);
    if (["wi", "sp", "su", "fa"].includes(got.look) && got.look !== SEASON(n)) bad.push(`${str(n)} plain season ${got.look}`);
  }
  for (const y of YEARS) for (const [m, before, after] of [[3, "wi", "sp"], [6, "sp", "su"], [9, "su", "fa"]]) {
    const n = U(y, m, 1);
    for (const [d, s] of [[n - 1, before], [n, after]]) if (expectedLook(d, port.get(d)).length === 2 && ["wi", "sp", "su", "fa"].includes(expectedLook(d, port.get(d))) && daily.get(d).look !== s) bad.push(`${str(d)} season ${daily.get(d).look}, want ${s}`);
  }
  assert.deepEqual(fresh.home.LK.filter((r) => /\|s[a-z]*$/.test(r)), [], "plain seasons come from the month, not from rows");
  for (const [k, first, last] of [["wi", [12, 1], [3, 1, -1]], ["sp", [3, 1], [5, 31]], ["su", [6, 1], [8, 31]], ["fa", [9, 1], [11, 30]]]) {
    const w = content.looks.find((l) => l.id === k).window;
    assert.deepEqual([w.from.type, w.from.month, w.from.day, w.from.offset || 0, w.to.type, w.to.month, w.to.day, w.to.offset || 0], ["fixed", ...first, 0, "fixed", ...last.slice(0, 2), last[2] || 0], k);
  }
  const quietDays = DAYS.filter((n) => port.get(n).quiet.length);
  assert.equal(quietDays.length, 33);
  for (const n of quietDays) {
    const got = daily.get(n);
    if (got.look !== "quiet" || got.filled || got.heads.join(" ") !== "/assets/lux.AbCdEf12.css" || greetingsIn(got.text).length || got.links.length) bad.push(`${str(n)} shows ${got.look}, ${got.filled ? "a filled strip holder" : "an empty strip holder"}, ${got.heads.join(" ")}`);
  }
  const control = daily.get(U(2026, 12, 24));
  if (!control.filled || !greetingsIn(control.text).length) bad.push(`2026-12-24 leaves the strip holder empty, so the quiet check proves nothing: ${JSON.stringify(control.text)}`);
  assert.deepEqual(bad.slice(0, 10), [], `${bad.length} problems`);
});

await test("the generated lines in the shipped home script equal a fresh run of scripts/season-data.mjs, each on its own line", () => {
  assert.ok(SHIPPED, WAIT);
  for (const name of HOME_LINES) {
    const found = marked(HOME, name);
    assert.equal(found.length, 1, `${homeNames[0]} has ${found.length} ${name} lines`);
    assert.equal(found[0].line.trim(), fresh.lines.home[name], `${homeNames[0]} ${name}`);
  }
});

await test("nothing in content.json, the generated lines or the season assets matches the out of scope pattern of verify.mjs, and every greeting is approved or one of the eight joins", () => {
  const texts = [["content.json", readFileSync(join(ROOT, "scripts/season/content.json"), "utf8")], ...Object.entries(fresh.lines.home)];
  for (const name of assetNames.filter((n) => /^season/.test(n))) texts.push([name, readFileSync(join(ASSETS, name), "utf8")]);
  for (const [name, text] of texts) assert.doesNotMatch(text, OUT_OF_SCOPE, name);
  const allowed = new Set([...ALLOWED, ...JOINS]);
  for (const r of fresh.home.LK) if (r.split("|")[2]) assert.ok(ALLOWED.includes(`${r.split("|")[2]}.`), r);
  for (const r of fresh.home.GJ) assert.ok(ALLOWED.includes(`${r.split("|")[2]}.`), r);
  const portGreetings = new Set([...port.values()].map(expectedGreeting).filter(Boolean));
  for (const g of portGreetings) assert.ok(allowed.has(g), g);
  assert.ok(JOINS.every((j) => portGreetings.has(j)), "every join shows on some day");
  if (SHIPPED) for (const [n, got] of daily) {
    const found = greetingsIn(got.text);
    assert.ok(found.length <= 1, `${str(n)} shows ${found.length} greetings, ${found.join(" + ")}`);
    for (const g of found) assert.ok(allowed.has(g), `${str(n)} ${g}`);
  }
});

await test("every home link line points at a page that exists, never at /book, holds its anchor phrase word for word, and the target page shows every anchor phrase", () => {
  const pages = new Map(htmlPages().map((p) => [p.path, p.full]));
  const text = (file) => readFileSync(file, "utf8").replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&#39;|&rsquo;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
  const rows = [];
  let prev = [];
  for (const row of fresh.home.LN) {
    const r = row.split("|");
    prev = [...r, ...prev.slice(r.length)].map((v, i) => v || prev[i]);
    rows.push(prev);
  }
  assert.deepEqual(rows, w3Links(fresh.home.LN));
  assert.ok(fresh.home.LN.some((row) => row.includes("||")), "no row takes a middle field from the row before, so the test proves nothing about that reading");
  assert.deepEqual(rows.map((r) => r[0]).sort(), content.links.filter((l) => l.on !== false && !OFF.has(l.id)).map((l) => l.id).sort());
  for (const [key, , lead, label, href, line] of rows) {
    const l = LINKS.get(key);
    assert.deepEqual([lead, line, label, href], [l.lead, l.line, l.label, l.href], key);
    assert.doesNotMatch(href, /^\/book/, key);
    assert.ok(pages.has(href), `${key}: ${href} has no page in ${SITE}`);
    const page = text(pages.get(href));
    for (const a of l.anchors) assert.ok(page.includes(a), `${key}: ${href} does not show "${a}"`);
    assert.ok(l.anchors.some((a) => `${lead} ${line} ${label}`.toLowerCase().includes(a.toLowerCase())), `${key}: the line holds no anchor phrase`);
  }
});

await test("the New York day is right at the six instants verify.mjs checks, the day number moves by one at New York midnight, and the canary holds: every moon row's last start plus 354 days is at least 400 days after today's New York date", async () => {
  const today = (() => {
    const p = nyParts(Date.now());
    return U(p.year, p.month, p.day);
  })();
  const rows = fresh.home.MO.split("|").slice(0, 4).map((r) => r.match(/\w{4}/g).map((w) => U(2025, 12, 1) + Math.floor(parseInt(w, 36) / 36)));
  for (const [i, r] of rows.entries()) assert.ok(r.at(-1) + 354 >= today + 400, `moon row ${["ra", "ef", "ea", "ln"][i]} ends with a start on ${str(r.at(-1))}, so the table needs its next years now`);
  needShipped();
  const instants = [[Date.UTC(2027, 0, 1, 4, 59, 59), 20261231], [Date.UTC(2027, 0, 1, 5, 0, 0), 20270101], [Date.UTC(2027, 2, 14, 6, 30), 20270314], [Date.UTC(2027, 6, 4, 3, 59), 20270703], [Date.UTC(2027, 6, 4, 4, 0), 20270704], [Date.UTC(2027, 10, 7, 5, 30), 20271107]];
  const got = [];
  for (const [ms] of instants) got.push(await visit(ms));
  assert.deepEqual(got.map((g) => g.ymd), instants.map(([, v]) => v));
  assert.deepEqual(got.flatMap((g) => g.errors), []);
  assert.equal(fromYmd(got[1].ymd) - fromYmd(got[0].ymd), 1);
  assert.equal(fromYmd(got[4].ymd) - fromYmd(got[3].ymd), 1);
});

function htmlPages(dir = SITE) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (["node_modules", "test", "dist", "api", "scripts", ".git", ".vercel"].includes(name) || name.startsWith(".")) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...htmlPages(full));
    else if (name.endsWith(".html")) {
      const file = relative(SITE, full);
      const path = file === "index.html" ? "/" : `/${file.replace(/(\/index)?\.html$/, "")}`;
      out.push({ file, full, path });
    }
  }
  return out;
}

if (failures) {
  console.error(`\n${failures} season data test(s) failed`);
  process.exit(1);
}
console.log("\nAll season data tests passed");
process.exit(0);
