import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const SITE = fileURLToPath(new URL("../", import.meta.url));
export const ORIGIN = "https://www.nycluxride.com";
export const OUT = "dist";
const BUILD_ONLY = ["api", "scripts", "test", OUT];
const PLATFORM_FILES = ["vercel.json", "vercel.toml", "now.json", "package.json", "package-lock.json", "yarn.lock", "pnpm-lock.yaml", "bun.lock", "bun.lockb", "README.md", "middleware.js", "middleware.ts"];

export function ignoreRules(root = SITE) {
  let text = "";
  try {
    text = readFileSync(join(root, ".vercelignore"), "utf8");
  } catch {
    return [];
  }
  return text.split("\n").map((line) => line.trim()).filter((line) => line && !line.startsWith("#")).map((line) => {
    const negate = line.startsWith("!");
    const path = line.slice(negate ? 1 : 0).replace(/^\//, "").replace(/\*$/, "");
    return { negate, match: path.endsWith("/") ? (file) => file.startsWith(path) : (file) => file === path || file.startsWith(`${path}/`) };
  });
}

export const ignored = (rules, file) => rules.reduce((out, rule) => (rule.match(file) ? !rule.negate : out), false);

export function staticFiles(root = SITE) {
  const rules = ignoreRules(root);
  const walk = (dir, prefix) => readdirSync(dir).sort().flatMap((name) => {
    const rel = prefix ? `${prefix}/${name}` : name;
    if (name.startsWith(".") || name === "node_modules" || (!prefix && (BUILD_ONLY.includes(name) || PLATFORM_FILES.includes(name)))) return [];
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return walk(full, rel);
    return ignored(rules, rel) ? [] : [rel];
  });
  return walk(root, "");
}

export function publish(root = SITE, out = join(root, OUT)) {
  const files = staticFiles(root);
  rmSync(out, { recursive: true, force: true });
  for (const file of files) {
    mkdirSync(dirname(join(out, file)), { recursive: true });
    copyFileSync(join(root, file), join(out, file));
  }
  return files;
}

const OFF_WORDS = ["links"];
const SEASON_TAG = /(\n?)<script defer src="\/assets\/season-home\.([A-Za-z0-9]{8})\.js"(?: data-[a-z]+="[^"]*")*><\/script>/g;
const SEASON_HOLDER = /\n<div data-season-strip data-nosnippet><\/div>/g;

export function seasonAttributes(env = process.env) {
  let bad = false;
  const words = (name, valid) => {
    const value = String(env[name] ?? "").trim();
    const list = value ? value.split(/ +/) : [];
    if (/^[a-z0-9 -]*$/.test(value) && list.every(valid)) return list;
    bad = true;
    return [];
  };
  const off = words("SEASON_OFF", (word) => word === "1" || OFF_WORDS.includes(word));
  const hide = words("SEASON_HIDE", (id) => /^c\d+-\d{4}$/.test(id));
  const nye = String(env.PAY_BLACKOUT_DATES ?? "").split(/[\s,;]+/).filter((date) => /^\d{4}-12-31$/.test(date)).map((date) => `c12-${date.slice(0, 4)}`);
  const attrs = [["off", OFF_WORDS.filter((word) => off.includes(word))], ["hide", [...new Set([...hide, ...nye])]]]
    .filter(([, list]) => list.length)
    .map(([name, list]) => ` data-${name}="${list.join(" ")}"`)
    .join("");
  return { remove: off.includes("1"), attrs, bad };
}

export function seasonSwitch(dir, env = process.env) {
  const { remove, attrs, bad } = seasonAttributes(env);
  if (bad) console.error("season-config");
  const changed = [];
  for (const file of staticFiles(dir).filter((name) => name.endsWith(".html"))) {
    const html = readFileSync(join(dir, file), "utf8");
    const tagged = html.replace(SEASON_TAG, (tag, line, hash) => (remove ? "" : `${line}<script defer src="/assets/season-home.${hash}.js"${attrs}></script>`));
    const next = remove ? tagged.replace(SEASON_HOLDER, "") : tagged;
    if (next === html) continue;
    writeFileSync(join(dir, file), next);
    changed.push(file);
  }
  return changed;
}

export async function renderPages({ root = SITE, origin = ORIGIN } = {}) {
  const file = join(root, "api", "_prices-snapshot.mjs");
  const url = pathToFileURL(file);
  const committed = readFileSync(file);
  let message = "page prices not written: the copy pass stopped";
  try {
    const { release } = await import("./prices-pull.mjs");
    const result = await release({ origin, file: url, root });
    if (result.ok) return { ok: true, message: result.message };
    message = result.message;
  } catch {
    message = "page prices not written: the copy pass stopped";
  }
  writeFileSync(file, committed);
  try {
    const { snapshotBook } = await import("./prices-pull.mjs");
    const { copyPages } = await import("./prices-copy.mjs");
    const kept = copyPages(snapshotBook(url), { root });
    return { ok: false, message: `${message}. Kept the committed snapshot. ${kept.message}` };
  } catch {
    return { ok: false, message: `${message}. Kept the committed snapshot and pages` };
  }
}

export async function writeLlms({ root = SITE, date } = {}) {
  const file = join(root, "llms.txt");
  try {
    const { snapshotBook } = await import("./prices-pull.mjs");
    const { tablesOf, pricingDay } = await import("../api/_prices.mjs");
    const { rateModel, llmsBlock, withLlms } = await import("../api/_rates-page.mjs");
    const book = snapshotBook(pathToFileURL(join(root, "api", "_prices-snapshot.mjs")));
    const text = readFileSync(file, "utf8");
    const next = withLlms(text, llmsBlock(await rateModel(tablesOf(book), date || pricingDay())));
    if (next === text) return { ok: true, message: "llms.txt prices already current" };
    writeFileSync(file, next);
    return { ok: true, message: "llms.txt prices written" };
  } catch {
    return { ok: false, message: "llms.txt prices not written: kept the committed file" };
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const rendered = await renderPages({ origin: process.argv[2] || ORIGIN }).catch(() => ({ message: "page prices not written" }));
  console.log(rendered.message);
  console.log((await writeLlms()).message);
  console.log(`${publish().length} files in ${OUT}`);
  seasonSwitch(join(SITE, OUT), process.env);
}
