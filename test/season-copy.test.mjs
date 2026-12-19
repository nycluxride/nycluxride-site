import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { build, load, w3Windows, w3Links, yearOf } from "../scripts/season-data.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SITE = process.env.SEASON_SITE || ROOT;
const MS = 864e5;
const { calendar: cal, content } = load(ROOT);
const fresh = build({ calendar: cal, content });
const words = JSON.parse(readFileSync(join(SITE, "test/fixtures/prose-words.json"), "utf8"));
const FAIL = words.fail.map(([n, s, f]) => [n, new RegExp(s, f || "i")]);
const REPORT = words.report.map(([n, s, f]) => [n, new RegExp(s, f || "i")]);
const CHECKS = [
  ["so", /, so (?!that\b)[a-z]+/i], ["So start", /(^|\. )So\b/], ["which", /, which\b/i], ["not y", /, not (a |an |the |by |from |at |on )?[a-z]+/i],
  ["places", /\b(sits|stands|holds|fills|closes|decides?|behaves?|shapes|shaped|settles?|settled)\b/i],
  ["dash or semicolon", /[\u2013\u2014;]/], ["colon", /:/], ["question", /\?/], ["exclamation", /!/],
  ["free minutes", /\bfree\b.*\bminutes\b|\bminutes\b.*\bfree\b/i], ["money", /\$\s*\d|\d\s*%|\bUSD\b|\b(price|fare|cost|rates?|cheap|discount|deal|offer|save|sale|promo|code|surge)\b/i],
  ["pressure", /\b(limited|only|hurry|last chance|few|sell out|selling fast|don't miss|act now|book now|exclusive)\b/i],
  ["non latin", /[^\x20-\x7E]/], ["curly quote", /[\u2018\u2019\u201c\u201d]/],
];
const TRACK = ["We track your flight and move the pickup if it lands early or late.", "We track your flight."];
const CHANGE = /\b(?:December|Dec\.?) 10\b|\b12-10\b|\b(?:from|before) December(?! \d{4}\b)|higher for rides/i;
const DOLLAR = /\$\s*\d|\bUSD\b/;
const sentences = (t) => t.replace(/\bSt\./g, "St\u00a7").split(/(?<=[.?!])\s+(?=[A-Z0-9])/).map((s) => s.replace(/\u00a7/g, "."));
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const DATE = new RegExp(`\\b(${WEEKDAYS.join("|")}), (${MONTHS.join("|")}) (\\d{1,2})(?:, (\\d{4}))?`, "g");
const intlWeekday = (y, m, d) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long" }).format(Date.UTC(y, m - 1, d));

function problems(kind, s, max, year) {
  const hits = [...FAIL.filter(([, re]) => re.test(s)).map(([n]) => `fail:${n}`), ...REPORT.filter(([, re]) => re.test(s)).map(([n]) => `report:${n}`), ...CHECKS.filter(([, re]) => re.test(s)).map(([n]) => n)];
  for (const x of sentences(s)) if (/\btrack\b/i.test(x) && /\bflight\b/i.test(x) && !TRACK.includes(x)) hits.push("track form");
  if ((s.match(/\bevery\b/gi) || []).length > 1) hits.push("every twice");
  const n = s.split(/\s+/).length;
  if (max && n > max) hits.push(`words ${n} > ${max}`);
  if (!/[.]$/.test(s) && kind !== "title" && kind !== "label") hits.push("no final period");
  if (kind === "title" && !/[.]$/.test(s)) hits.push("no final period");
  if (CHANGE.test(s)) hits.push("peak-dates");
  if (DOLLAR.test(s)) hits.push("dollar");
  for (const m of s.matchAll(DATE)) {
    const y = m[4] ? +m[4] : year;
    if (!y) hits.push(`date without a year to check, ${m[0]}`);
    else if (intlWeekday(y, MONTHS.indexOf(m[2]) + 1, +m[3]) !== m[1]) hits.push(`weekday ${m[0]} in ${y}`);
  }
  return hits;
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

await test("every greeting the home rules can give on a day from 2026 to 2036, and every greeting in the rules, is approved or one of the eight joins and passes the house copy rules in at most 8 words", () => {
  const { MO } = fresh.home;
  const LK = fresh.home.LK.map((r) => r.split("|"));
  const GJ = fresh.home.GJ.map((r) => r.split("|"));
  const allowed = new Set(["Ramadan Mubarak", "Ramadan Kareem", "Eid Mubarak", "Happy Lunar New Year", "Merry Christmas", "Happy holidays", "Season's greetings", "Happy New Year", "Happy Fourth of July", "Happy Thanksgiving", "Happy Valentine's Day", "Happy St. Patrick's Day", "Happy Mother's Day", "Happy Father's Day", "Happy Labor Day", "Happy Halloween", "Happy Lunar New Year and Valentine's Day"].map((g) => `${g}.`));
  const joins = ["Ramadan Mubarak. Happy Lunar New Year.", "Ramadan Mubarak. Merry Christmas.", "Ramadan Mubarak. Happy holidays.", "Ramadan Mubarak. Happy New Year.", "Ramadan Mubarak. Happy Thanksgiving.", "Eid Mubarak. Happy Lunar New Year.", "Eid Mubarak. Happy holidays.", "Eid Mubarak. Merry Christmas."];
  const shown = new Set();
  for (let d = Date.UTC(2026, 0, 1) / MS; d <= Date.UTC(2036, 11, 31) / MS; d++) {
    const y = yearOf(d);
    const on = LK.filter(([, w]) => w3Windows(w, y, MO).some(({ s, e }) => s <= d && d <= e));
    if (on.some((r) => r[3].includes("q"))) continue;
    const muslim = on.some((r) => r[3].includes("m"));
    const child = on.some((r) => r[3].includes("c"));
    const g = on.filter((r) => r[2] && !(muslim && r[3].includes("h")) && !(child && r[3].includes("p")));
    const j = g.length === 2 && GJ.find(([a, b]) => g.every((r) => r[0] === a || r[0] === b));
    if (g.length) shown.add(j ? `${j[2]}.` : g.slice(0, 2).map((r) => `${r[2]}.`).join(" "));
  }
  for (const r of LK) if (r[2]) shown.add(`${r[2]}.`);
  for (const [, , line] of GJ) shown.add(`${line}.`);
  for (const g of shown) {
    assert.ok(allowed.has(g) || joins.includes(g), `${g} is not approved`);
    assert.deepEqual(problems("greeting", g, 8), [], g);
  }
  assert.ok(joins.every((j) => shown.has(j)), "the eight joins all show");
  assert.ok(!shown.has("Happy holidays. Merry Christmas.") && !shown.has("Happy Memorial Day."), "parents and quiet days stay out");
});

await test("every home link lead, line and label passes the house copy rules, leads in at most 5 words with a final period, lines in at most 25, labels in at most 8", () => {
  for (const l of content.links) {
    assert.deepEqual(problems("title", l.lead, 5), [], `${l.id} lead`);
    assert.deepEqual(problems("line", l.line, 25), [], `${l.id} line`);
    assert.deepEqual(problems("label", l.label, 8), [], `${l.id} label`);
  }
  const rows = w3Links(fresh.home.LN);
  assert.deepEqual(rows.map((r) => r[0]).sort(), content.links.filter((l) => l.on !== false && !content.overrides.off.includes(l.id)).map((l) => l.id).sort());
  for (const [key, , lead, label, , line] of rows) {
    assert.deepEqual(problems("title", lead, 5), [], key);
    assert.deepEqual(problems("line", line, 25), [], key);
    assert.deepEqual(problems("label", label, 8), [], key);
  }
});

await test("no greeting, link lead, line or label, and no string of a season script, names a closure, a storm, snow, roads, traffic, a terminal, construction, a parade or the marathon, and nothing that ships names the weather or a delay, the topics the owner dropped on 2026-12-16", () => {
  const DROPPED = /\b(clos(e|es|ed|ing|ures?)|storms?|snow|roads?|traffic|terminals?|construction|gridlock|parades?|marathon)\b/i;
  const WEATHER = /\b(weather|delay(s|ed)?)\b/i;
  const copy = [...fresh.home.LK.map((r) => r.split("|")[2]), ...fresh.home.GJ.map((r) => r.split("|")[2]), ...content.links.flatMap((l) => [l.lead, l.line, l.label])].filter(Boolean);
  const shipped = [...fresh.home.LK.map((r) => r.split("|")[2]), ...fresh.home.GJ.map((r) => r.split("|")[2]), ...w3Links(fresh.home.LN).flatMap((r) => [r[2], r[3], r[5]])].filter(Boolean);
  assert.ok(copy.length > 40, `only ${copy.length} strings to check`);
  assert.deepEqual(copy.filter((t) => DROPPED.test(t)), []);
  assert.ok(shipped.length > 40, `only ${shipped.length} shipped strings to check`);
  assert.deepEqual(shipped.filter((t) => WEATHER.test(t)), []);
  const assets = readdirSync(join(ROOT, "assets")).filter((n) => /^season-home\.[A-Za-z0-9_-]{6,}\.js$/.test(n));
  assert.equal(assets.length, 1, assets.join(", "));
  for (const name of assets) {
    const strings = readFileSync(join(ROOT, "assets", name), "utf8").match(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g) || [];
    assert.deepEqual(strings.filter((t) => DROPPED.test(t) || WEATHER.test(t)), [], name);
  }
});

if (failures) {
  console.error(`\n${failures} season copy test(s) failed`);
  process.exit(1);
}
console.log("\nAll season copy tests passed");
process.exit(0);
