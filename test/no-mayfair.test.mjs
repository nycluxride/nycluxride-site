import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname, relative, extname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const ROOT = process.env.SITE_ROOT || join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const SKIP = ["node_modules", ".git", ".vercel", "test"];
const BINARY = [".webp", ".avif", ".png", ".jpg", ".jpeg", ".gif", ".ico", ".woff2", ".woff", ".pdf"];
const NAMES = /mayfair|b03730/gi;
const ALLOWED = ["api/_portal.mjs"];

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (SKIP.includes(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (!BINARY.includes(extname(name).toLowerCase())) out.push(relative(ROOT, full));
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

const files = walk(ROOT);
const pages = files.filter((f) => f.endsWith(".html"));
const hits = (f) => (readFileSync(join(ROOT, f), "utf8").match(NAMES) || []).length;

check("the walk found the pages, the assets, llms.txt, the sitemap, the email templates and the build scripts", () => {
  assert.ok(pages.length >= 100, `only ${pages.length} pages`);
  for (const f of ["index.html", "book.html", "booking-confirmed.html", "llms.txt", "sitemap.xml", "robots.txt", "vercel.json", "api/_mail.mjs", "api/_copy.mjs", "api/_portal.mjs", "portal/ride/index.html", "scripts/pages-build.mjs", "scripts/season/content.json"]) assert.ok(files.includes(f), `${f} not walked`);
  for (const re of [/^assets\/pay\..+\.js$/, /^assets\/lux\..+\.css$/, /^assets\/book\..+\.css$/, /^assets\/season-home\..+\.js$/]) assert.ok(files.some((f) => re.test(f)), `no file matches ${re}`);
});

check("no public page, asset, llms.txt, the sitemap, an email template or a build script names Mayfair or B03730 (the owner: \"Don't show Mayfair online or website\")", () => {
  const found = files.filter((f) => !ALLOWED.includes(f)).flatMap((f) => (hits(f) ? [`${f} (${hits(f)})`] : []));
  assert.deepEqual(found, [], found.join(", "));
});

if (failures) {
  console.error(`\n${failures} no-mayfair assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll no-mayfair tests passed");
process.exit(0);
