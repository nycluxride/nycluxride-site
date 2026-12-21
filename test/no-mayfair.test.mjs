import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname, relative, extname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const ROOT = process.env.SITE_ROOT || join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const TREE = join(ROOT, "..");
const REL3 = existsSync(join(TREE, "tests")) && existsSync(join(TREE, "supabase"));
const SKIP = ["node_modules", ".git", ".vercel"];
const OUTPUTS = ["NOTES.md", "logs", "shots", "tests/ui/screens", "tests/driver/screens"];
const IMAGES = [".webp", ".avif", ".png", ".jpg", ".jpeg", ".gif", ".ico", ".woff2", ".woff", ".ttf", ".otf"];
const NAMES = /(?<!no-)m[a]yfair|b0[3]730/gi;
const ALLOWED = [];

function walk(base, dir, outputs = []) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const path = relative(base, full);
    if (SKIP.includes(name) || outputs.includes(path)) continue;
    if (statSync(full).isDirectory()) out.push(...walk(base, full, outputs));
    else if (!IMAGES.includes(extname(name).toLowerCase())) out.push(path);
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

const files = walk(ROOT, ROOT);
const treeFiles = REL3 ? walk(TREE, TREE, OUTPUTS).filter((f) => !f.startsWith(`${relative(TREE, ROOT)}/`)) : [];
const pages = files.filter((f) => f.endsWith(".html"));
const hits = (base, f) => (readFileSync(join(base, f), "latin1").match(NAMES) || []).length;
const named = (base, list) => list.filter((f) => !ALLOWED.includes(f)).flatMap((f) => (hits(base, f) ? [`${f} (${hits(base, f)})`] : []));

check("the walk found the pages, the assets, llms.txt, the sitemap, the email templates, the build scripts, the portal, the driver page and the site tests", () => {
  assert.ok(pages.length >= 100, `only ${pages.length} pages`);
  for (const f of ["index.html", "book.html", "booking-confirmed.html", "llms.txt", "sitemap.xml", "robots.txt", "vercel.json", "api/_mail.mjs", "api/_copy.mjs", "api/_portal.mjs", "portal/portal.js",
    "portal/ride/index.html", "portal/ride/ride.js", "scripts/pages-build.mjs", "scripts/season/content.json", "test/no-mayfair.test.mjs"]) assert.ok(files.includes(f), `${f} not walked`);
  for (const re of [/^assets\/pay\..+\.js$/, /^assets\/lux\..+\.css$/, /^assets\/book\..+\.css$/, /^assets\/season-home\..+\.js$/]) assert.ok(files.some((f) => re.test(f)), `no file matches ${re}`);
  if (REL3) for (const f of ["GUIDE.md", "PORTAL.md", "tests/api/waybill.test.mjs", "supabase/schema.sql"]) assert.ok(treeFiles.includes(f), `${f} not walked`);
  if (REL3) for (const f of OUTPUTS) assert.ok(!treeFiles.some((g) => g === f || g.startsWith(`${f}/`)), `${f} walked`);
});

check("no page, asset, portal or driver file, site test, email template or build script names the base or its TLC license, as the owner wants it on no website", () => {
  assert.deepEqual(ALLOWED, []);
  const found = named(ROOT, files);
  assert.deepEqual(found, [], found.join(", "));
});

if (REL3) {
  check("no guide, doc, test, patch, script or database file of the tree names the base or its TLC license, apart from the dated log in NOTES.md and the test outputs", () => {
    const found = named(TREE, treeFiles);
    assert.deepEqual(found, [], found.join(", "));
  });
}

if (failures) {
  console.error(`\n${failures} no-mayfair assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll no-mayfair tests passed");
process.exit(0);
