import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { FACTORY_BOOK, keySpec } from "../api/_prices.mjs";

export const SITE = fileURLToPath(new URL("../", import.meta.url));
export const FIXTURE = new URL("../test/fixtures/page-prices.json", import.meta.url);
const SKIP_DIRS = ["test", "portal", "api", "scripts", "assets", "node_modules", "dist"];
const SKIP_PAGES = ["rates.html"];

export const PHRASES = [
  "<b>{extra.seat}</b> per seat",
  "{extra.seat} per seat",
  "{extra.dog-small} per small dog and {extra.dog-large} per large dog",
  "<p class=\"pets__n\">Small dog</p><p class=\"pets__s\"><b>{extra.dog-small}</b> per dog</p>",
  "<p class=\"pets__n\">Large dog</p><p class=\"pets__s\"><b>{extra.dog-large}</b> per dog</p>",
  "add-on</a> of {extra.meet}, or {extra.meet-sprinter} in a Sprinter",
  "add-on of {extra.meet}, or {extra.meet-sprinter} in a Sprinter",
  "<dd>{extra.meet-sprinter} in a Sprinter</dd>",
  "{extra.meet-sprinter} in a Sprinter.",
  "Yes, {hours.sprinter} hours in every Sprinter.",
  "{hours.car}-hour minimum, or {hours.sprinter} hours in a Sprinter",
  "<span class=\"nowrap\">{hours.car}-hour</span> minimum, or {hours.sprinter} hours in a Sprinter",
  "<span class=\"nowrap\">{hours.car} hours</span>, or {hours.sprinter} in a Sprinter",
  "Hourly bookings start at {hours.car} hours, or {hours.sprinter} in a Sprinter",
  "an SUV by the hour, with a {hours.car}-hour minimum.",
  "{hours.car} to 12 hours online, with a {hours.car}-hour minimum.",
  "table, with a {hours.car}-hour minimum.",
  "A Sprinter by the hour has a {hours.sprinter}-hour minimum",
  "seat up to 14 and book by the hour, with a {hours.sprinter}-hour minimum",
  "Yes, online, with a {hours.sprinter}-hour minimum",
  "Book it by the hour, with a {hours.sprinter}-hour minimum",
  "A Sprinter is booked for {hours.sprinter} hours or more",
  "data-min=\"{hours.sprinter}\"",
  "Hourly, <span class=\"nowrap\">{=hours.car}-hour</span> minimum</li>",
  "Hourly, <span class=\"nowrap\">{=hours.sprinter}-hour</span> minimum</li>",
  "{hours.car} to <span class=\"nowrap\">12 hours</span> online, with a <span class=\"nowrap\">{hours.car}-hour</span> minimum.",
  "Book by the hour from <span class=\"nowrap\">{hours.car} to 12 hours</span> online",
  "<b>Hours</b><span><span class=\"nowrap\">{hours.car} to 12 hours</span> online",
  "Online you can book from {hours.car} to 12 hours.",
  "by the hour, from {hours.car} to 12 hours online",
  "start at <span class=\"nowrap\">{hours.car} hours</span>",
  "Hourly bookings are at least <span class=\"nowrap\">{hours.car} hours</span>",
  "billed for at least <span class=\"nowrap\">{hours.car} hours</span>",
  "by the hour, from {hours.car} hours,",
  "hourly cars from {hours.car} hours",
  "hourly chauffeur service from {hours.car} hours",
  "A <span class=\"nowrap\">{hours.car}-hour</span> booking that ends after <span class=\"nowrap\">2 hours</span> is billed as {hours.car}.",
  "A ceremony with a short drive and photos fits in {hours.car} hours.",
  "Sprinter by the hour has a <span class=\"nowrap\">{hours.sprinter}-hour</span> minimum",
  "Sprinter</span> by the hour has a <span class=\"nowrap\">{hours.sprinter}-hour</span> minimum",
  "every Sprinter has a <span class=\"nowrap\">{hours.sprinter}-hour</span> minimum",
  "You book them by the hour, with a <span class=\"nowrap\">{hours.sprinter}-hour</span> minimum",
  "Sprinter by the hour, with a <span class=\"nowrap\">{hours.sprinter}-hour</span> minimum",
  "Sprinter by the hour online, with a <span class=\"nowrap\">{hours.sprinter}-hour</span> minimum",
  "fits <span class=\"nowrap\">{hours.sprinter} hours</span>, the shortest Sprinter booking",
];

const SLOT = /\{=?([a-z.-]+)\}/g;
const PARTS = /\{(=?[a-z.-]+)\}/g;
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const dollars = (cents) => `$${cents % 100 ? (cents / 100).toFixed(2) : cents / 100}`;
const shown = (key, book) => (keySpec(key).unit === "hours" ? String(book[key]) : dollars(book[key]));
const slotsOf = (phrase) => [...phrase.matchAll(SLOT)].map((m) => m[1]);
const slotPattern = (part) => (part.startsWith("=") ? escape(shown(part.slice(1), FACTORY_BOOK)) : keySpec(part).unit === "hours" ? "\\d+" : "\\$\\d+(?:\\.\\d\\d)?");
const patternOf = (phrase) => new RegExp(phrase.split(PARTS).map((part, i) => (i % 2 ? slotPattern(part) : escape(part))).join(""), "g");
export const render = (phrase, book) => phrase.replace(SLOT, (_, key) => shown(key, book));

const walk = (dir) => readdirSync(dir).flatMap((name) => {
  const full = join(dir, name);
  if (SKIP_DIRS.includes(name)) return [];
  return statSync(full).isDirectory() ? walk(full) : name.endsWith(".html") && !SKIP_PAGES.includes(name) ? [full] : [];
});
export const pages = (root = SITE) => walk(root).map((file) => relative(root, file)).sort();

const HOLD = (n) => `\u0000${String.fromCharCode(0xe000 + n)}\u0001`;

export function scan(text, book = FACTORY_BOOK) {
  const held = [];
  const counts = {};
  let next = text;
  for (const phrase of PHRASES) {
    next = next.replace(patternOf(phrase), () => {
      counts[phrase] = (counts[phrase] || 0) + 1;
      held.push(render(phrase, book));
      return HOLD(held.length - 1);
    });
  }
  return { text: next.replace(/\u0000([\ue000-\uf8ff])\u0001/g, (_, c) => held[c.charCodeAt(0) - 0xe000]), counts };
}

export function countsOf(root = SITE) {
  const out = {};
  for (const page of pages(root)) {
    const { counts } = scan(readFileSync(join(root, page), "utf8"));
    for (const phrase of PHRASES) if (counts[phrase]) (out[phrase] ||= {})[page] = counts[phrase];
  }
  return out;
}

export const PAGE_KEYS = [...new Set(PHRASES.flatMap(slotsOf))];

export function copyPages(book = FACTORY_BOOK, { root = SITE, fixture = JSON.parse(readFileSync(FIXTURE, "utf8")), write = true } = {}) {
  const counts = countsOf(root);
  if (JSON.stringify(counts) !== JSON.stringify(fixture)) return { ok: false, message: "page prices not written: the pages changed, run node scripts/prices-copy.mjs --fixture after checking them" };
  const changed = [];
  for (const page of pages(root)) {
    const file = join(root, page);
    const text = readFileSync(file, "utf8");
    const next = scan(text, book).text;
    if (next !== text) {
      if (write) writeFileSync(file, next);
      changed.push(page);
    }
  }
  return { ok: true, changed, message: changed.length ? `page prices written on ${changed.length} pages` : "page prices already current" };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--fixture")) {
    writeFileSync(FIXTURE, `${JSON.stringify(countsOf(), null, 2)}\n`);
    console.log("page prices fixture written");
  } else {
    const { SNAPSHOT } = await import("../api/_prices-snapshot.mjs");
    const { fillBook } = await import("../api/_prices.mjs");
    const result = copyPages(SNAPSHOT.book === null ? FACTORY_BOOK : fillBook(SNAPSHOT.book));
    console.log(result.message);
    process.exit(result.ok ? 0 : 1);
  }
}
