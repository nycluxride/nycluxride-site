import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname, relative, extname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const ROOT = process.env.SITE_ROOT || join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const SKIP = ["node_modules", ".git", "test", "scripts"];
const TYPES = [".html", ".css", ".js", ".mjs", ".json", ".xml", ".txt", ".webmanifest"];
const BOOK = 'href="/book"';

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (SKIP.includes(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (TYPES.includes(extname(name))) out.push(relative(ROOT, full));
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
const pages = files.filter((f) => f.endsWith(".html") && !f.startsWith("assets/"));

check("the walk found the site, its assets and its config", () => {
  assert.ok(pages.length >= 39, `only ${pages.length} pages`);
  for (const f of ["vercel.json", "sitemap.xml", "assets/tracking.js"]) assert.ok(files.includes(f), `${f} not walked`);
});

check("no file outside test and scripts mentions Moovs", () => {
  const hits = files.flatMap((f) => {
    const text = readFileSync(join(ROOT, f), "utf8");
    const n = (text.match(/moovs/gi) || []).length;
    return n ? [`${f} (${n})`] : [];
  });
  assert.deepEqual(hits, [], hits.join(", "));
});

const reviewQuotes = (html) => html.replace(/<ul class="rev" role="list">[\s\S]*?<\/ul>/, (list) => list.replace(/<blockquote>[\s\S]*?<\/blockquote>/g, ""));

check("no shipped file names a rideshare company outside the riders' own words in the homepage reviews and the private one-time email to the owner, so the airport pickup copy says rideshare pickup areas", () => {
  const home = readFileSync(join(ROOT, "index.html"), "utf8");
  assert.equal((home.match(/\b(uber|lyft)\b/gi) || []).length - (reviewQuotes(home).match(/\b(uber|lyft)\b/gi) || []).length, 1, "the one mention is in a review quote");
  assert.ok(home.includes("<blockquote><p>An excellent Car Service with a super helpful driver. We needed a suburban sized car that would accept babies and pets. So much better than Uber.</p></blockquote>"));
  const email = readFileSync(join(ROOT, "api", "owner-update.mjs"), "utf8");
  assert.ok(email.includes('const TO = "info@nycluxride.com";') && email.includes("cronAllowed(request, MIN_SECRET)"), "the one-time owner email is private and cron-gated");
  const hits = files.filter((f) => f !== "api/owner-update.mjs").flatMap((f) => {
    const text = readFileSync(join(ROOT, f), "utf8");
    const n = ((f === "index.html" ? reviewQuotes(text) : text).match(/\b(uber|lyft)\b/gi) || []).length;
    return n ? [`${f} (${n})`] : [];
  });
  assert.deepEqual(hits, [], hits.join(", "));
  for (const f of ["locations/newark-airport.html", "blog/whatsapp-airport-pickup-coordination-nyc-april-24.html"]) assert.ok(readFileSync(join(ROOT, f), "utf8").includes("They lead to the rideshare pickup areas, like "), f);
});

const config = JSON.parse(readFileSync(join(ROOT, "vercel.json"), "utf8"));

check("vercel.json has no redirect from /book", () => {
  const bad = (config.redirects || []).filter((r) => r.source === "/book" || r.source.startsWith("/book/"));
  assert.deepEqual(bad, []);
});

check("vercel.json has no redirect to Moovs", () => {
  const bad = (config.redirects || []).filter((r) => /moovs/i.test(r.destination));
  assert.deepEqual(bad, []);
});

let total = 0;
for (const file of pages) {
  const html = readFileSync(join(ROOT, file), "utf8");
  const count = html.split(BOOK).length - 1;
  total += count + html.split('href="/book?').length - 1;
  if (!html.includes('<header class="site-header">')) continue;
  check(`${file}: at least four links to /book`, () => assert.ok(count >= 4, `${count} links`));
}

check(`the site links to /book at least 248 times (${total})`, () => assert.ok(total >= 248, `${total} links`));

check("the six booking pages carry the booking form posting to /api/book", () => {
  const forms = pages.filter((f) => readFileSync(join(ROOT, f), "utf8").includes('<form id="book-form" class="bk" method="post" action="/api/book"'));
  assert.deepEqual(forms, ["book.html", "index.html", "locations/jfk-airport.html", "locations/laguardia-airport.html", "locations/newark-airport.html", "locations/teterboro-airport.html"]);
});

if (failures) {
  console.error(`\n${failures} no-moovs assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll no-moovs tests passed");
process.exit(0);
