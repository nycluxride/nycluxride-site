import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const ASSETS = join(ROOT, "assets");
export const FIRST = 2026;
export const LAST = 2036;
export const BASE = 20423;
export const HOME_LINES = ["MO", "LK", "GJ", "LN"];
export const HOME_FILE = /^season-home\.[A-Za-z0-9_-]{6,}\.js$/;
export const TABLE_ROWS = ["ra", "ef", "ea", "ln"];
export const APPROVED = new Set([
  "Ramadan Mubarak", "Ramadan Kareem", "Eid Mubarak", "Happy Lunar New Year", "Merry Christmas", "Happy holidays",
  "Season's greetings", "Happy New Year", "Happy Fourth of July", "Happy Thanksgiving", "Happy Valentine's Day",
  "Happy St. Patrick's Day", "Happy Mother's Day", "Happy Father's Day", "Happy Labor Day", "Happy Halloween",
  "Happy Lunar New Year and Valentine's Day",
]);

const MS = 864e5;
export const day = (y, m, d) => Date.UTC(y, m - 1, d) / MS;
export const dow = (n) => new Date(n * MS).getUTCDay();
export const yearOf = (n) => new Date(n * MS).getUTCFullYear();
export const ymd = (n) => {
  const t = new Date(n * MS);
  return t.getUTCFullYear() * 10000 + (t.getUTCMonth() + 1) * 100 + t.getUTCDate();
};
export const fromYmd = (v) => day(Math.floor(v / 10000), Math.floor(v / 100) % 100, v % 100);
export const fromIso = (s) => day(+s.slice(0, 4), +s.slice(5, 7), +s.slice(8, 10));
const daysIn = (y, m) => day(y, m + 1, 1) - day(y, m, 1);
const pad = (n) => String(n).padStart(2, "0");
const isYmd = (v) => Number.isInteger(v) && v > 19700101 && ymd(fromYmd(v)) === v;
const years = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const b36 = (n, size) => n.toString(36).padStart(size, "0");

export function load(root = ROOT) {
  const dir = join(root, "scripts", "season");
  return {
    calendar: JSON.parse(readFileSync(join(dir, "calendar.json"), "utf8")),
    content: JSON.parse(readFileSync(join(dir, "content.json"), "utf8")),
  };
}

export function ruleDay(rule, y) {
  const off = rule.offset || 0;
  if (rule.type === "fixed") return day(y, rule.month, rule.day) + off;
  if (rule.type === "weekday") {
    if (rule.nth === -1) {
      const last = day(y, rule.month, daysIn(y, rule.month));
      return last - ((dow(last) - rule.weekday + 7) % 7) + off;
    }
    const first = day(y, rule.month, rule.from || 1);
    return first + ((rule.weekday - dow(first) + 7) % 7) + 7 * (rule.nth - 1) + off;
  }
  if (rule.type === "thanksgiving") {
    const first = day(y, 11, 1);
    return first + ((4 - dow(first) + 7) % 7) + 21 + off;
  }
  if (rule.type === "open") {
    const last = day(y, 8, 31);
    return last - ((dow(last) - 1 + 7) % 7) - 1 + off;
  }
  throw new Error(`unknown rule type ${rule.type}`);
}

export function w3Day(t, v) {
  const [, c, o] = /(\d+)(.*)/.exec(t);
  const n = day(v, +(c[0] + c[1]), +(c[2] + c[3]));
  return n + +o + (c[4] ? (+c[4] - (n % 7) + 10) % 7 : 0);
}

export function w3Windows(w, y, MO) {
  if (!w[1]) return MO.split("|")[w].match(/\w{4}/g).map((e) => {
    const x = parseInt(e, 36);
    const a = BASE + Math.floor(x / 36);
    return { s: a, e: a + (x % 36), v: yearOf(a), i: undefined };
  });
  return w.split(",").flatMap((z) => {
    const [a, b = a, i] = z.split(" ");
    return [y - 1, y].map((v) => {
      const s = w3Day(a, v);
      const e = w3Day(b, v);
      return { s, e: e < s ? w3Day(b, v + 1) : e, v, i };
    });
  });
}

export function w3Links(LN) {
  const out = [];
  let P = [];
  for (const row of LN) {
    const r = row.split("|");
    P = [...r, ...P.slice(r.length)].map((v, i) => v || P[i]);
    out.push(P);
  }
  return out;
}

export function build({ calendar, content } = load()) {
  const problems = [];
  const fail = (msg) => problems.push(msg);
  const OCC = new Map(calendar.occasions.map((o) => [o.id, o]));
  const entries = (id) => calendar.entries.filter((e) => e.id === id).sort((a, b) => (a.start || "").localeCompare(b.start || ""));
  const off = new Set(content.overrides.off);
  const keys = new Set([...content.looks.map((l) => l.id), ...content.links.map((l) => l.id)]);
  for (const k of off) if (!keys.has(k)) fail(`overrides.off names an unknown key ${k}`);
  const span = years(FIRST - 1, LAST + 1);
  const lo = day(FIRST, 1, 1);
  const hi = day(LAST, 12, 31);

  const homeCode = (rule, where) => {
    let c;
    if (rule.type === "fixed") c = pad(rule.month) + pad(rule.day);
    else if (rule.type === "weekday") {
      if (rule.nth === -1) {
        const lens = new Set(span.map((y) => daysIn(y, rule.month)));
        if (lens.size !== 1 || rule.from) {
          fail(`${where}: the last weekday of month ${rule.month} has no fixed first day`);
          return "0101";
        }
        c = pad(rule.month) + pad([...lens][0] - 6) + rule.weekday;
      } else {
        const start = (rule.from || 1) + 7 * (rule.nth - 1);
        if (!(rule.nth >= 1 && rule.nth <= 4) || start + 6 > 28) {
          fail(`${where}: weekday rule ${JSON.stringify(rule)} can run past the month`);
          return "0101";
        }
        c = pad(rule.month) + pad(start) + rule.weekday;
      }
    } else if (rule.type === "thanksgiving") c = "11224";
    else if (rule.type === "open") c = "08240";
    else {
      fail(`${where}: rule type ${rule.type} has no home code`);
      return "0101";
    }
    const o = rule.offset || 0;
    const out = c + (o > 0 ? `+${o}` : o < 0 ? `${o}` : "");
    for (const y of span) if (w3Day(out, y) !== ruleDay(rule, y)) fail(`${where}: code ${out} gives ${ymd(w3Day(out, y))} in ${y}, the rule gives ${ymd(ruleDay(rule, y))}`);
    return out;
  };

  const homeWindow = (w, where) => {
    const a = homeCode(w.from, `${where} from`);
    const b = homeCode(w.to, `${where} to`);
    const cond = w.only ? " i" : w.unless ? " h" : "";
    const text = (a === b && !cond ? a : `${a} ${b}`) + cond;
    for (const y of span) {
      const got = w3Windows(text, y, "").find((x) => x.v === y);
      let t = ruleDay(w.to, y);
      if (t < ruleDay(w.from, y)) t = ruleDay(w.to, y + 1);
      if (got.s !== ruleDay(w.from, y) || got.e !== t) fail(`${where}: window ${text} gives ${ymd(got.s)} to ${ymd(got.e)} in ${y}`);
      if (got.e - got.s > 120) fail(`${where}: window ${ymd(got.s)} to ${ymd(got.e)} runs longer than 120 days`);
    }
    return text;
  };

  const tableOf = (id) => entries(id).filter((e) => e.start && e.end).map((e) => [fromIso(e.start), fromIso(e.end)]);
  const rows = {};
  for (const m of content.moon) {
    if (!OCC.has(m.occasion)) fail(`moon row ${m.id}: unknown occasion ${m.occasion}`);
    rows[m.id] = tableOf(m.occasion);
    if (entries(m.occasion).some((e) => !e.start || !e.end)) fail(`moon row ${m.id}: ${m.occasion} has an entry without dates`);
  }
  if (TABLE_ROWS.some((k, i) => content.moon[i]?.id !== k)) fail(`content.json moon rows must be ${TABLE_ROWS.join(", ")} in that order`);
  for (const [key, start, end] of content.overrides.moon) {
    if (!TABLE_ROWS.includes(key) || !isYmd(start) || !isYmd(end) || end < start) {
      fail(`overrides.moon ${JSON.stringify([key, start, end])} is not a moon key with two YYYYMMDD days`);
      continue;
    }
    const [a, b] = [fromYmd(start), fromYmd(end)];
    const hit = rows[key].filter(([s, e]) => s <= b && a <= e);
    if (hit.length !== 1) fail(`overrides.moon ${JSON.stringify([key, start, end])} overlaps ${hit.length} windows of ${key}`);
    else rows[key] = rows[key].map((w) => (w === hit[0] ? [a, b] : w));
  }
  const extraQuiet = [...new Set(content.overrides.quiet)].sort((a, b) => a - b);
  for (const v of extraQuiet) if (!isYmd(v)) fail(`overrides.quiet ${v} is not a YYYYMMDD day`);
  if (extraQuiet.length) rows.xq = extraQuiet.filter(isYmd).map((v) => [fromYmd(v), fromYmd(v)]);
  for (const [key, list] of Object.entries(rows)) {
    if (!list.length) fail(`table ${key} has no windows`);
    list.forEach(([a, b], i) => {
      if (a - BASE < 0 || a - BASE >= 36 ** 3) fail(`table ${key}: ${ymd(a)} is outside the base 36 range`);
      if (b - a < 0 || b - a > 35) fail(`table ${key}: window ${ymd(a)} to ${ymd(b)} is longer than 36 days`);
      if (i && a <= list[i - 1][1]) fail(`table ${key}: windows ${ymd(list[i - 1][0])} and ${ymd(a)} overlap`);
    });
  }
  const MO = [...TABLE_ROWS, ...(rows.xq ? ["xq"] : [])].map((k) => (rows[k] || []).map(([a, b]) => b36((a - BASE) * 36 + (b - a), 4)).join("")).join("|");

  const parents = calendar.resolution.parents;
  const kidsOf = new Set(Object.values(parents).flat());
  const muslim = new Set(calendar.resolution.suppressDuring.flatMap((r) => r.when));
  const hidden = new Set(calendar.resolution.suppressDuring.flatMap((r) => r.hide));
  const looks = [];
  const lookDays = new Map();
  for (const l of content.looks) {
    const where = `look ${l.id}`;
    const occ = OCC.get(l.occasion);
    if (!occ) {
      fail(`${where}: unknown occasion ${l.occasion}`);
      continue;
    }
    const kind = { season: "s", light: "l", greeting: "g", quiet: "q" }[l.kind];
    if (!kind) fail(`${where}: unknown kind ${l.kind}`);
    if (kind === "s" && occ.type !== "season") fail(`${where}: ${l.occasion} is not a season`);
    if (kind === "q" && !occ.layers.includes("quiet")) fail(`${where}: ${l.occasion} has no quiet layer`);
    if (kind === "l" && !occ.layers.includes("look")) fail(`${where}: ${l.occasion} has no look layer`);
    if ((kind === "l" || kind === "g") && !occ.greeting) fail(`${where}: ${l.occasion} has no greeting`);
    if ((kind === "s" || kind === "q") && occ.greeting) fail(`${where}: a ${l.kind} row carries the greeting ${occ.greeting}`);
    const greeting = kind === "l" || kind === "g" ? occ.greeting || "" : "";
    if (greeting && !APPROVED.has(greeting)) fail(`${where}: greeting ${greeting} is not approved`);
    const flags = kind + (muslim.has(l.occasion) ? "m" : "") + (hidden.has(l.occasion) ? "h" : "") + (l.occasion in parents ? "p" : "") + (kidsOf.has(l.occasion) ? "c" : "");
    let win;
    let covered;
    if (l.window.table) {
      win = String(TABLE_ROWS.indexOf(l.window.table));
      if (win === "-1") fail(`${where}: unknown table row ${l.window.table}`);
      covered = rows[l.window.table] || [];
    } else {
      win = homeWindow(l.window, where);
      covered = span.map((y) => {
        const s = ruleDay(l.window.from, y);
        let e = ruleDay(l.window.to, y);
        if (e < s) e = ruleDay(l.window.to, y + 1);
        return [s, e];
      });
    }
    const own = new Set();
    for (const [a, b] of covered) for (let d = a; d <= b; d++) own.add(d);
    const set = lookDays.get(l.occasion) || new Set();
    for (const d of own) set.add(d);
    lookDays.set(l.occasion, set);
    if (kind === "s") {
      const first = { winter: 12, spring: 3, summer: 6, fall: 9 }[l.occasion];
      for (const y of span) {
        const [s, e] = covered[span.indexOf(y)];
        if (s !== day(y, first, 1) || e !== day(y, first + 3, 1) - 1) fail(`${where}: the home takes the season from the month, so it must run whole months`);
      }
    }
    const on = (l.on ?? occ.default !== false) && !off.has(l.id);
    if (on && kind !== "s") looks.push({ key: l.id, priority: occ.priority, win, greeting, flags, days: own });
  }
  if (rows.xq) looks.push({ key: "xq", priority: 100, win: "4", greeting: "", flags: "q", days: new Set(rows.xq.map(([a]) => a)) });
  for (const [occId, set] of lookDays) {
    const want = new Set();
    for (const e of entries(occId)) {
      if (!e.start || !e.end) continue;
      let [a, b] = [fromIso(e.start), fromIso(e.end)];
      const moved = content.overrides.moon.find(([k, s, t]) => content.moon.find((m) => m.id === k)?.occasion === occId && fromYmd(s) <= b && a <= fromYmd(t));
      if (moved) [a, b] = [fromYmd(moved[1]), fromYmd(moved[2])];
      for (let d = a; d <= b; d++) want.add(d);
    }
    for (let d = lo; d <= hi; d++) if (set.has(d) !== want.has(d)) {
      fail(`looks for ${occId}: cannot settle ${ymd(d)}, the rules ${set.has(d) ? "cover" : "miss"} it and calendar.json ${want.has(d) ? "has" : "lacks"} it`);
      break;
    }
  }
  looks.sort((a, b) => b.priority - a.priority || a.key.localeCompare(b.key));
  for (const [i, a] of looks.entries()) for (const b of looks.slice(i + 1)) {
    if (a.priority !== b.priority || a.flags.includes("q")) continue;
    const both = [...a.days].find((d) => b.days.has(d) && d >= lo && d <= hi);
    if (both !== undefined) fail(`looks ${a.key} and ${b.key} share priority ${a.priority} and both hold ${ymd(both)}, so the order cannot settle them`);
  }
  for (const l of looks) if ([l.key, l.win, l.greeting, l.flags].some((f) => f.includes("|"))) fail(`look ${l.key} holds a bar`);
  const LK = looks.map((l) => `${l.key}|${l.win}|${l.greeting}|${l.flags}`);
  for (const l of looks) for (const y of span) {
    for (const x of w3Windows(l.win, y, MO)) for (let d = Math.max(x.s, lo); d <= Math.min(x.e, hi); d++) if (!l.days.has(d)) {
      fail(`look ${l.key}: the home reads ${ymd(d)} into it`);
      break;
    }
  }
  const lkKeys = new Set(looks.map((l) => l.key));

  const GJ = [];
  for (const c of calendar.resolution.combine) {
    const pair = c.ids.map((id) => content.looks.filter((l) => l.occasion === id).map((l) => l.id));
    if (pair.length !== 2 || pair.some((p) => p.length !== 1)) fail(`greeting join ${c.ids.join(" + ")} does not name two single looks`);
    else if (!APPROVED.has(c.greeting)) fail(`greeting join ${c.greeting} is not approved`);
    else if (pair.every((p) => lkKeys.has(p[0]))) GJ.push(`${pair[0][0]}|${pair[1][0]}|${c.greeting}`);
  }

  const links = [];
  for (const l of content.links) {
    const where = `link ${l.id}`;
    if (!/^\/[a-z0-9/-]+$/.test(l.href) || /^\/book/.test(l.href)) fail(`${where}: href ${l.href} is not an allowed page`);
    if (!l.anchors.length || !l.anchors.some((a) => `${l.lead} ${l.line}`.toLowerCase().includes(a.toLowerCase()))) fail(`${where}: the line holds none of its anchor phrases`);
    if ([l.id, l.lead, l.line, l.label, l.href].some((f) => !f || /[|]/.test(f))) fail(`${where}: a field is empty or holds a bar`);
    const windows = l.windows.map((w, i) => {
      if (w.only && w.unless) fail(`${where} window ${i}: only and unless together`);
      if ((w.only || w.unless || "muslim") !== "muslim") fail(`${where} window ${i}: unknown condition`);
      return homeWindow(w, `${where} window ${i}`);
    });
    if (l.on !== false && !off.has(l.id)) links.push({ fields: [l.id, windows.join(","), l.lead, l.label, l.href, l.line], index: links.length });
  }
  links.sort((a, b) => a.fields[4].localeCompare(b.fields[4]) || a.fields[3].localeCompare(b.fields[3]) || a.fields[5].localeCompare(b.fields[5]) || a.index - b.index);
  const LN = [];
  let prev = [];
  for (const { fields } of links) {
    const row = fields.map((f, i) => (i > 2 && f === prev[i] ? "" : f));
    let n = row.length;
    while (n > 3 && row[n - 1] === "") n--;
    LN.push(row.slice(0, n).join("|"));
    prev = fields;
  }
  const back = w3Links(LN);
  for (const [i, { fields }] of links.entries()) if (back[i].join("|") !== fields.join("|")) fail(`link ${fields[0]}: the home reads it back as ${back[i].join("|")}`);
  const mDays = new Set();
  for (const l of looks) if (l.flags.includes("m")) for (const d of l.days) mDays.add(d);
  for (let d = lo; d <= hi; d++) {
    const y = yearOf(d);
    const live = back.filter((r) => w3Windows(r[1], y, MO).some((w) => w.s <= d && d <= w.e && (!w.i || (w.i === "i") === mDays.has(d))));
    if (live.length > 1) {
      fail(`links ${live.map((r) => r[0]).join(" and ")} both hold ${ymd(d)}`);
      break;
    }
  }

  const home = { MO, LK, GJ, LN };
  const line = (name, value) => `const ${name}=${JSON.stringify(value)};`;
  return {
    problems,
    home,
    lines: { home: Object.fromEntries(HOME_LINES.map((k) => [k, line(k, home[k])])) },
    tables: rows,
  };
}

export function nyToday(now = Date.now()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "numeric", day: "numeric" }).formatToParts(new Date(now)).map((x) => [x.type, x.value]));
  return day(+p.year, +p.month, +p.day);
}

export function reminders({ calendar, content } = load(), today = nyToday()) {
  const out = [];
  for (const m of content.moon) {
    if (!m.confirm) continue;
    for (const e of calendar.entries.filter((v) => v.id === m.occasion && v.day)) {
      const d = fromIso(e.day);
      if (today <= d && d <= today + 60 && !(m.checked || []).includes(ymd(d))) out.push(`confirm ${m.id} ${ymd(d)} on ${m.confirm}, then add ${ymd(d)} to its checked list in content.json`);
    }
  }
  return out;
}

export function targets(assets = ASSETS) {
  const names = existsSync(assets) ? readdirSync(assets) : [];
  return { home: names.filter((n) => HOME_FILE.test(n)) };
}

export function marked(text, name) {
  const found = [...text.matchAll(new RegExp(`^([ \\t]*)const ${name}=(.*);$`, "gm"))];
  return found.map((m) => {
    let json = true;
    try {
      JSON.parse(m[2]);
    } catch {
      json = false;
    }
    return { line: m[0], indent: m[1], value: m[2], json };
  });
}

export function apply(text, lines) {
  const problems = [];
  let out = text;
  for (const [name, fresh] of Object.entries(lines)) {
    const found = marked(out, name);
    if (found.length !== 1) problems.push(`${found.length} marked lines for ${name}, one wanted`);
    else if (!found[0].json) problems.push(`the ${name} line holds more than one generated value`);
    else out = out.replace(found[0].line, () => found[0].indent + fresh);
  }
  return { text: out, problems };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const data = load();
  const result = build(data);
  if (result.problems.length) {
    for (const p of result.problems) console.error(`  cannot settle: ${p}`);
    console.error(`  season-data: ${result.problems.length} rule(s) could not be settled, nothing written`);
    process.exit(1);
  }
  for (const r of reminders(data)) console.log(`  reminder: ${r}`);
  if (args.includes("--print")) {
    for (const l of Object.values(result.lines.home)) console.log(l);
    process.exit(0);
  }
  const names = targets().home;
  if (names.length !== 1) {
    console.error(`  ${names.length} home scripts in assets/, one wanted`);
    process.exit(1);
  }
  const file = join(ASSETS, names[0]);
  const before = readFileSync(file, "utf8");
  const { text, problems } = apply(before, result.lines.home);
  if (problems.length) {
    for (const p of problems) console.error(`  ${names[0]}: ${p}`);
    process.exit(1);
  }
  if (args.includes("--check")) {
    if (text !== before) {
      for (const [k, l] of Object.entries(result.lines.home)) if (marked(before, k)[0]?.line.trim() !== l) console.error(`  ${names[0]}: ${k} differs from a fresh run`);
      process.exit(1);
    }
    console.log("  season-data: every generated line matches a fresh run");
    process.exit(0);
  }
  if (text !== before) writeFileSync(file, text);
  console.log(`  ${names[0]}: ${Object.entries(result.lines.home).map(([k, l]) => `${k} ${Buffer.byteLength(l)}`).join(", ")} bytes of generated lines, ${Buffer.byteLength(text)} bytes in all${text !== before ? ", rewritten" : ", unchanged"}`);
}
