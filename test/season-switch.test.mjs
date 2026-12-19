import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const B = await import("../scripts/pages-build.mjs");
const HOME = /(<script defer src="\/assets\/season-home\.[A-Za-z0-9]{8}\.js")><\/script>/g;
const LINES = /\n<script defer src="\/assets\/season-home\.[A-Za-z0-9]{8}\.js"[^>]*><\/script>/g;
const HOLDER = /\n<div data-season-strip data-nosnippet><\/div>/g;
const PAGES = B.staticFiles().filter((file) => file.endsWith(".html"));
const SOURCE = Object.fromEntries(PAGES.map((file) => [file, readFileSync(join(ROOT, file), "utf8")]));
const TAGGED = PAGES.filter((file) => new RegExp(HOME.source).test(SOURCE[file]));
const SAMPLE = ["index.html", "about.html", "contact.html", "locations/jfk-airport.html", "sprinters-and-coach-buses-nyc.html", "book.html", "portal/index.html"].filter((file) => PAGES.includes(file));
const withHome = (html, attrs) => html.replace(HOME, (tag, open) => `${open}${attrs}></script>`);
const bare = (html) => html.replace(LINES, "").replace(HOLDER, "");
const ENV = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^SEASON_|^PAY_BLACKOUT_DATES$/.test(key)));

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

function makeDist(files) {
  const dir = mkdtempSync(join(tmpdir(), "nlr-season-switch-"));
  fill(dir, files);
  return dir;
}
function fill(dir, files) {
  for (const file of files) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), SOURCE[file]);
  }
}
const read = (dir, files) => Object.fromEntries(files.map((file) => [file, readFileSync(join(dir, file), "utf8")]));
const want = (files, change) => Object.fromEntries(files.map((file) => [file, change(SOURCE[file], file)]));

function run(dir, env) {
  const said = [];
  const real = [console.log, console.error, console.warn, console.info];
  console.log = (...args) => said.push(["log", args.join(" ")]);
  console.error = (...args) => said.push(["error", args.join(" ")]);
  console.warn = (...args) => said.push(["warn", args.join(" ")]);
  console.info = (...args) => said.push(["info", args.join(" ")]);
  try {
    return { changed: B.seasonSwitch(dir, env), said };
  } finally {
    [console.log, console.error, console.warn, console.info] = real;
  }
}

async function cases(files, list) {
  const dir = makeDist(files);
  try {
    for (const [env, attrs, said = []] of list) {
      fill(dir, files);
      const out = run(dir, env);
      const label = JSON.stringify(env);
      assert.deepEqual(out.said, said, label);
      assert.deepEqual(read(dir, files), want(files, (html) => (attrs === null ? bare(html) : withHome(html, attrs))), label);
      assert.deepEqual([...out.changed].sort(), attrs === "" ? [] : files.filter((file) => TAGGED.includes(file)).sort(), label);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

await test("the tree carries one bare home tag and one empty strip holder on index.html alone and no other season tag on any published page, so every case below has a tag to switch", () => {
  assert.deepEqual(TAGGED, ["index.html"]);
  assert.equal(SOURCE["index.html"].split("/assets/season").length, 2);
  assert.equal(SOURCE["index.html"].match(HOLDER).length, 1);
  assert.equal(SOURCE["index.html"].split("data-season").length, 2);
  assert.deepEqual(PAGES.filter((file) => file !== "index.html" && /\/assets\/season|data-season/.test(SOURCE[file])), []);
  assert.ok(PAGES.length >= 108, String(PAGES.length));
});

await test("pages-build.mjs keeps no staff text and reads no SEASON_STAFF, so the storm, roads and flights notices are gone", () => {
  const src = readFileSync(join(ROOT, "scripts", "pages-build.mjs"), "utf8");
  assert.doesNotMatch(src, /SEASON_STAFF|STAFF_TEXTS|WhatsApp|snow|storm|flights|roads/);
  assert.equal("STAFF_TEXTS" in B, false);
});

await test("with no season setting the switch writes no byte of dist and prints nothing, also beside other settings, empty values, a blackout with no December 31 and a SEASON_STAFF left over from before", async () => {
  const dir = makeDist(PAGES);
  try {
    for (const env of [{}, { ...ENV }, { PAYMENTS_ENABLED: "true", PAY_BLACKOUT_DATES: "2026-12-24, 2027-01-01" }, { SEASON_OFF: "", SEASON_HIDE: " " }, { SEASON_STAFF: "snow 2026122318" }]) {
      const out = run(dir, env);
      assert.deepEqual(out, { changed: [], said: [] }, JSON.stringify(env).slice(0, 80));
      assert.deepEqual(read(dir, PAGES), SOURCE);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

await test("SEASON_OFF=1 removes the season tag line and the empty strip holder and changes nothing else, silently", async () => {
  const dir = makeDist(PAGES);
  try {
    const out = run(dir, { SEASON_OFF: "1" });
    assert.deepEqual(out.said, []);
    assert.deepEqual(out.changed, TAGGED);
    const after = read(dir, PAGES);
    assert.deepEqual(after, want(PAGES, bare));
    assert.deepEqual(PAGES.filter((file) => /\/assets\/season|data-season/.test(after[file])), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  await cases(SAMPLE, [[{ SEASON_OFF: "1 links" }, null], [{ SEASON_OFF: "links 1" }, null]]);
});

await test("SEASON_OFF=links writes data-off on the home tag once, however often and with whatever spaces it is given", () =>
  cases(SAMPLE, [
    [{ SEASON_OFF: "links" }, ' data-off="links"'],
    [{ SEASON_OFF: "links links" }, ' data-off="links"'],
    [{ SEASON_OFF: "  links   " }, ' data-off="links"'],
  ]));

await test("SEASON_HIDE writes data-hide with its link line ids in order, and a December 31 in PAY_BLACKOUT_DATES adds that year's c12 line once", () =>
  cases(SAMPLE, [
    [{ SEASON_HIDE: "c11-2026 c12-2026" }, ' data-hide="c11-2026 c12-2026"'],
    [{ SEASON_HIDE: "c2-2027" }, ' data-hide="c2-2027"'],
    [{ PAY_BLACKOUT_DATES: "2026-12-24, 2026-12-31" }, ' data-hide="c12-2026"'],
    [{ PAY_BLACKOUT_DATES: "2026-12-31;2027-12-31" }, ' data-hide="c12-2026 c12-2027"'],
    [{ SEASON_HIDE: "c11-2026", PAY_BLACKOUT_DATES: "2026-12-31" }, ' data-hide="c11-2026 c12-2026"'],
    [{ SEASON_HIDE: "c12-2026", PAY_BLACKOUT_DATES: "2026-12-31" }, ' data-hide="c12-2026"'],
    [{ PAY_BLACKOUT_DATES: "Dec 31, 2026-12-31" }, ' data-hide="c12-2026"'],
  ]));

await test("both switches combine in the order data-off, data-hide", async () => {
  const dir = makeDist(PAGES);
  try {
    const out = run(dir, { SEASON_OFF: "links", SEASON_HIDE: "c11-2026", PAY_BLACKOUT_DATES: "2026-12-31" });
    assert.deepEqual(out.said, []);
    assert.deepEqual(out.changed, TAGGED);
    assert.deepEqual(read(dir, PAGES), want(PAGES, (html) => withHome(html, ' data-off="links" data-hide="c11-2026 c12-2026"')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

await test("a rejected value is ignored, and the build logs one season-config line on stderr however many values are bad, the retired notice ids and the retired fx and motion words included", async () => {
  const one = [["error", "season-config"]];
  const bad = [
    ...["FX", "fx;motion", "off", "true", "0", "fx,motion", "fx\tmotion", "fx 2", "notices", "fx", "motion", "links fx", "motion links", "1 fx"].map((SEASON_OFF) => ({ SEASON_OFF })),
    ...["c12", "C12-2026", "c12-26", "c12_2026", "2026", "-2026", "c12-2026,c11-2026", "<b>", "nye-2026", "gl-20261223", "hol-2026", "c12-20261231"].map((SEASON_HIDE) => ({ SEASON_HIDE })),
  ];
  await cases(SAMPLE, [
    ...bad.map((env) => [env, "", one]),
    [{ SEASON_OFF: "FX", SEASON_HIDE: "nye-2026" }, "", one],
    [{ SEASON_OFF: "links", SEASON_HIDE: "NYE" }, ' data-off="links"', one],
    [{ SEASON_OFF: "Fx", SEASON_HIDE: "c12-2026" }, ' data-hide="c12-2026"', one],
  ]);
});

await test("a rerun changes nothing, a later setting replaces the earlier attributes, and no setting puts the tag back as published", async () => {
  const dir = makeDist(PAGES);
  try {
    const env = { SEASON_OFF: "links", SEASON_HIDE: "c12-2026" };
    const attrs = ' data-off="links" data-hide="c12-2026"';
    assert.deepEqual(run(dir, env).changed, TAGGED);
    const first = read(dir, PAGES);
    assert.deepEqual(first, want(PAGES, (html) => withHome(html, attrs)));
    assert.deepEqual(run(dir, env), { changed: [], said: [] });
    assert.deepEqual(read(dir, PAGES), first);
    assert.deepEqual(run(dir, { SEASON_OFF: "links" }).changed, TAGGED);
    assert.deepEqual(read(dir, PAGES), want(PAGES, (html) => withHome(html, ' data-off="links"')));
    assert.deepEqual(run(dir, {}).changed, TAGGED);
    assert.deepEqual(read(dir, PAGES), SOURCE);
    assert.deepEqual(run(dir, { SEASON_OFF: "1" }).changed, TAGGED);
    assert.deepEqual(run(dir, { SEASON_OFF: "1" }), { changed: [], said: [] });
    assert.deepEqual(run(dir, { SEASON_OFF: "links" }), { changed: [], said: [] });
    assert.deepEqual(read(dir, PAGES), want(PAGES, bare));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

await test("run as Vercel runs it, the build switches the tag in dist after publish, adds no line to its output, keeps every other file and the source pages as they are, and logs season-config once for a bad value", () => {
  const dir = mkdtempSync(join(tmpdir(), "nlr-season-build-"));
  try {
    cpSync(ROOT, dir, { recursive: true, filter: (src) => {
      const rel = src.slice(ROOT.length).replace(/^[\\/]/, "");
      if (/(^|[\\/])node_modules([\\/]|$)/.test(rel) || /^(dist|fleet)([\\/]|$)/.test(rel)) return false;
      if (/^test([\\/]|$)/.test(rel)) return ["test", "test/fixtures", "test/fixtures/page-prices.json"].includes(rel.replace(/\\/g, "/"));
      return true;
    } });
    const build = (env) => spawnSync(process.execPath, ["scripts/pages-build.mjs", "http://127.0.0.1:9"], { cwd: dir, encoding: "utf8", timeout: 120000, env: { ...ENV, ...env } });
    const plain = build({});
    assert.equal(plain.status, 0, plain.stderr);
    assert.match(plain.stdout, /\n\d+ files in dist\n$/);
    assert.doesNotMatch(plain.stderr, /season-config/);
    const listed = B.staticFiles(dir);
    for (const file of listed) assert.ok(readFileSync(join(dir, "dist", file)).equals(readFileSync(join(dir, file))), file);
    const set = build({ SEASON_OFF: "links", SEASON_HIDE: "c12-2026" });
    assert.equal(set.status, 0, set.stderr);
    assert.equal(set.stdout, plain.stdout);
    assert.doesNotMatch(set.stderr, /season-config/);
    const attrs = ' data-off="links" data-hide="c12-2026"';
    for (const file of listed.filter((name) => !name.endsWith(".html"))) assert.ok(readFileSync(join(dir, "dist", file)).equals(readFileSync(join(dir, file))), file);
    for (const file of PAGES) {
      assert.equal(readFileSync(join(dir, file), "utf8"), SOURCE[file], `${file} changed in the source tree`);
      assert.equal(readFileSync(join(dir, "dist", file), "utf8"), withHome(SOURCE[file], attrs), file);
    }
    assert.ok(readFileSync(join(dir, "dist", "index.html"), "utf8").includes(attrs));
    const wrong = build({ SEASON_OFF: "FX" });
    assert.equal(wrong.status, 0, wrong.stderr);
    assert.equal(wrong.stdout, plain.stdout);
    assert.deepEqual(wrong.stderr.split("\n").filter((line) => line.includes("season-config")), ["season-config"]);
    for (const file of listed) assert.ok(readFileSync(join(dir, "dist", file)).equals(readFileSync(join(dir, file))), file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

if (failures) {
  console.error(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log("\nAll season switch tests passed");
