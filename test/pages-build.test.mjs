import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { spawnSync, spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { JSDOM } from "jsdom";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const B = await import("../scripts/pages-build.mjs");
const C = await import("../scripts/prices-copy.mjs");
const P = await import("../api/_prices.mjs");
const FIXTURE = JSON.parse(readFileSync(join(ROOT, "test", "fixtures", "page-prices.json"), "utf8"));
const OWNER = JSON.parse(readFileSync(join(ROOT, "test", "fixtures", "owner-book.json"), "utf8"));
const SNAPSHOT = readFileSync(join(ROOT, "api", "_prices-snapshot.mjs"), "utf8");
const SEAT = C.PHRASES.filter((phrase) => phrase.includes("{extra.seat}"));
const SEAT_PAGES = Object.entries(FIXTURE).filter(([phrase]) => phrase.includes("{extra.seat}")).flatMap(([, pages]) => Object.keys(pages));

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

function copySite() {
  const dir = mkdtempSync(join(tmpdir(), "nlr-pages-build-"));
  cpSync(ROOT, dir, { recursive: true, filter: (src) => {
    const rel = src.slice(ROOT.length).replace(/^[\\/]/, "");
    if (/(^|[\\/])node_modules([\\/]|$)/.test(rel) || /^(dist|fleet)([\\/]|$)/.test(rel)) return false;
    if (/^test([\\/]|$)/.test(rel)) return ["test", "test/fixtures", "test/fixtures/page-prices.json"].includes(rel.replace(/\\/g, "/"));
    return true;
  } });
  return dir;
}
const pagesOf = (root) => Object.fromEntries(C.pages(root).map((page) => [page, readFileSync(join(root, page), "utf8")]));
const snapshotOf = (root) => readFileSync(join(root, "api", "_prices-snapshot.mjs"), "utf8");
const squash = (text) => text.replace(/\s+/g, " ").trim();
function faqParity(html, label) {
  const { document } = new JSDOM(html).window;
  const shown = squash(document.body.textContent);
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    const data = JSON.parse(script.textContent);
    for (const node of (data["@graph"] || [data]).filter((n) => n["@type"] === "FAQPage")) {
      for (const q of node.mainEntity) assert.ok(shown.includes(squash(q.acceptedAnswer.text.replace(/<[^>]+>/g, ""))), `${label}: ${q.acceptedAnswer.text.slice(0, 120)}`);
    }
  }
}

async function build(answer, root) {
  const real = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (url, init) => {
    asked.push(String(url));
    return answer(url, init);
  };
  try {
    const rendered = await B.renderPages({ root, origin: "http://127.0.0.1:9" });
    return { rendered, files: B.publish(root), asked };
  } finally {
    globalThis.fetch = real;
  }
}
const live = (body) => async () => Response.json(body);

await test("vercel.json runs the page build with Node and serves dist, the build reads only files that are uploaded, and every other file the site never served stays out of the upload", () => {
  const config = JSON.parse(readFileSync(join(ROOT, "vercel.json"), "utf8"));
  assert.deepEqual([config.buildCommand, config.outputDirectory, config.framework, config.installCommand], ["node scripts/pages-build.mjs", "dist", undefined, undefined]);
  assert.equal(B.OUT, config.outputDirectory);
  const rules = B.ignoreRules();
  for (const file of ["scripts/pages-build.mjs", "scripts/prices-copy.mjs", "scripts/prices-pull.mjs", "test/fixtures/page-prices.json", "api/_prices.mjs", "index.html"]) assert.equal(B.ignored(rules, file), false, file);
  for (const file of ["scripts/rehash.mjs", "scripts/serve.mjs", "test/run-all.mjs", "test/pages-build.test.mjs", "test/fixtures/owner-book.json", "test/node_modules/jsdom/package.json", "rates.html", "assets/icons.svg.html", "fleet/MANIFEST.json"]) assert.equal(B.ignored(rules, file), true, file);
  const imports = (file) => [...readFileSync(join(ROOT, file), "utf8").matchAll(/(?:from |import\()"(\.[^"]+)"/g)].map((m) => join(dirname(file), m[1]).replace(/\\/g, "/"));
  for (const file of ["scripts/pages-build.mjs", "scripts/prices-pull.mjs", "scripts/prices-copy.mjs"]) {
    for (const dep of imports(file)) assert.ok(dep.startsWith("api/") || !B.ignored(rules, dep), `${file} imports ${dep}, which is not uploaded`);
  }
  assert.match(readFileSync(join(ROOT, ".gitignore"), "utf8"), /^dist\/$/m);
});

await test("the static output is the files the site serves today: every page, asset and image, and no api, scripts or test file, no ignored file, no dot file, no vercel.json and no rates.html, which the rates function renders", () => {
  const files = B.staticFiles();
  const set = new Set(files);
  for (const page of C.pages()) assert.ok(set.has(page), page);
  for (const file of ["index.html", "book.html", "sitemap.xml", "robots.txt", "36d0159f27b612bc1f7d8ffbdd34f30d.txt", "favicon.ico", "portal/portal.js", "portal/index.html", "fleet/bmw-7-series-1100.avif"]) assert.ok(set.has(file), file);
  assert.ok(files.some((file) => /^assets\/pay\.[A-Za-z0-9]{8}\.js$/.test(file)));
  assert.deepEqual(files.filter((file) => /^(api|scripts|test|dist|node_modules)\//.test(file) || /(^|\/)\./.test(file) || ["vercel.json", "rates.html", "assets/icons.svg.html", "fleet/MANIFEST.json", "fleet/twins.json"].includes(file)), []);
  const rules = B.ignoreRules();
  assert.deepEqual(files.filter((file) => B.ignored(rules, file)), []);
  const ignoredImages = readFileSync(join(ROOT, ".vercelignore"), "utf8").split("\n").filter((line) => line.startsWith("fleet/"));
  assert.ok(ignoredImages.length > 150, String(ignoredImages.length));
  assert.deepEqual(ignoredImages.filter((file) => set.has(file)), []);
});

await test("with no saved book, with a saved factory book, with the owner's saved book, with today's 217 key book and with a 230 key book holding a VIP price, the build writes no byte of any page, dist holds the pages as they are, and the snapshot is the book the site answered, filled to 230 keys", async () => {
  const owner = P.fillBook(OWNER.book);
  const today = Object.fromEntries(P.KEY_NAMES.slice(0, 217).map((key) => [key, owner[key]]));
  const vip = { ...P.fillBook(today), "nyc.vip.jfk": 36000 };
  assert.deepEqual([Object.keys(owner).length, Object.keys(today).length, Object.keys(P.fillBook(today)).length, Object.keys(vip).length], [230, 217, 230, 230]);
  for (const [name, body, snapshot] of [
    ["no saved book", { version: 0, source: "database", book: P.FACTORY_BOOK }, SNAPSHOT],
    ["prices off", { version: 0, source: "defaults", book: P.FACTORY_BOOK }, SNAPSHOT],
    ["a saved factory book", { version: 12, source: "database", book: Object.fromEntries(P.SAVED_SHAPES[1].map((key) => [key, P.FACTORY_BOOK[key]])) }, `export const SNAPSHOT = ${JSON.stringify({ version: 12, book: P.FACTORY_BOOK })};\n`],
    ["the owner's book", { version: 35, source: "database", book: OWNER.book }, `export const SNAPSHOT = ${JSON.stringify({ version: 35, book: owner })};\n`],
    ["today's 217 key book", { version: 36, source: "database", book: today }, `export const SNAPSHOT = ${JSON.stringify({ version: 36, book: P.fillBook(today) })};\n`],
    ["a 230 key book with a VIP price", { version: 37, source: "database", book: vip }, `export const SNAPSHOT = ${JSON.stringify({ version: 37, book: vip })};\n`],
  ]) {
    const dir = copySite();
    try {
      const before = pagesOf(dir);
      const { rendered, files, asked } = await build(live(body), dir);
      assert.deepEqual(asked, ["http://127.0.0.1:9/api/rates-page?book=1"], name);
      assert.equal(rendered.ok, true, `${name}: ${rendered.message}`);
      assert.match(rendered.message, /page prices already current$/, name);
      assert.deepEqual(pagesOf(dir), before, name);
      assert.equal(snapshotOf(dir), snapshot, name);
      for (const page of C.pages(dir)) assert.equal(readFileSync(join(dir, "dist", page), "utf8"), before[page], `${name} ${page}`);
      assert.deepEqual(files, B.staticFiles(dir), name);
      assert.ok(!existsSync(join(dir, "dist", "api")) && !existsSync(join(dir, "dist", "scripts")), name);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

await test("a child seat at $25 in the saved book shows on every page that names the seat, in dist, with each FAQ answer in a page's JSON-LD still on the page word for word, and nothing else on any page moves", async () => {
  const dir = copySite();
  try {
    const before = pagesOf(dir);
    const book = { ...P.fillBook(OWNER.book), "extra.seat": 2500 };
    const { rendered } = await build(live({ version: 36, source: "database", book }), dir);
    assert.equal(rendered.ok, true, rendered.message);
    assert.equal(snapshotOf(dir), `export const SNAPSHOT = ${JSON.stringify({ version: 36, book })};\n`);
    assert.ok(SEAT_PAGES.length >= 85, String(SEAT_PAGES.length));
    const changed = C.pages(dir).filter((page) => readFileSync(join(dir, "dist", page), "utf8") !== before[page]);
    assert.deepEqual(changed, [...new Set(SEAT_PAGES)].sort());
    for (const page of changed) {
      const after = readFileSync(join(dir, "dist", page), "utf8");
      assert.ok(SEAT.some((phrase) => after.includes(C.render(phrase, book))), page);
      assert.ok(!SEAT.some((phrase) => after.includes(C.render(phrase, P.FACTORY_BOOK))), page);
      assert.equal(C.PHRASES.reduce((text, phrase) => text.split(C.render(phrase, book)).join(C.render(phrase, P.FACTORY_BOOK)), after), before[page], `${page} changed outside the seat price`);
      faqParity(after, page);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

await test("when the pull fails the build still passes and keeps the committed snapshot and the committed page text, for no answer, an error status, an answer that is not JSON, a stale answer and a book with an unknown key", async () => {
  const answers = {
    "no answer": async () => {
      throw new TypeError("fetch failed");
    },
    "a 500": async () => new Response("down", { status: 500 }),
    "not JSON": async () => new Response("<html>", { status: 200 }),
    "a stale book": live({ version: 40, source: "stale", book: P.FACTORY_BOOK }),
    "an unknown key": live({ version: 41, source: "database", book: { ...P.FACTORY_BOOK, "extra.wine": 100, "extra.seat": 2500 } }),
  };
  for (const [name, answer] of Object.entries(answers)) {
    const dir = copySite();
    try {
      const before = pagesOf(dir);
      const { rendered, files } = await build(answer, dir);
      assert.equal(rendered.ok, false, name);
      assert.match(rendered.message, /^prices snapshot not pulled: .*\. Kept the committed snapshot\. page prices already current$/, `${name}: ${rendered.message}`);
      assert.equal(snapshotOf(dir), SNAPSHOT, name);
      assert.deepEqual(pagesOf(dir), before, name);
      assert.ok(files.includes("index.html") && existsSync(join(dir, "dist", "index.html")), name);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

await test("when the pull fails after a release whose snapshot holds a $25 seat, the pages show that snapshot, and when a page no longer matches the page copy fixture the pulled snapshot is put back and no page is written", async () => {
  const dir = copySite();
  try {
    const kept = `export const SNAPSHOT = ${JSON.stringify({ version: 30, book: { ...P.FACTORY_BOOK, "extra.seat": 2500 } })};\n`;
    writeFileSync(join(dir, "api", "_prices-snapshot.mjs"), kept);
    const { rendered } = await build(async () => new Response("down", { status: 503 }), dir);
    assert.match(rendered.message, /Kept the committed snapshot\. page prices written on \d+ pages$/, rendered.message);
    assert.equal(snapshotOf(dir), kept);
    assert.ok(readFileSync(join(dir, "dist", "about.html"), "utf8").includes("$25 per seat"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const odd = copySite();
  try {
    const file = join(odd, "faq.html");
    writeFileSync(file, readFileSync(file, "utf8").replace("$20 per seat", "twenty dollars per seat"));
    const before = pagesOf(odd);
    const { rendered } = await build(live({ version: 36, source: "database", book: { ...P.FACTORY_BOOK, "extra.seat": 2500 } }), odd);
    assert.equal(rendered.ok, false);
    assert.match(rendered.message, /^prices snapshot written, version 36\. page prices not written: .*Kept the committed snapshot\. page prices not written/, rendered.message);
    assert.equal(snapshotOf(odd), SNAPSHOT);
    assert.deepEqual(pagesOf(odd), before);
  } finally {
    rmSync(odd, { recursive: true, force: true });
  }
});

await test("run as Vercel runs it, the build exits 0 and fills dist when the site cannot be reached, and a second run gives the same dist", () => {
  const dir = copySite();
  try {
    const run = () => spawnSync(process.execPath, ["scripts/pages-build.mjs", "http://127.0.0.1:9"], { cwd: dir, encoding: "utf8", timeout: 60000 });
    const first = run();
    assert.equal(first.status, 0, first.stderr);
    assert.match(first.stdout, /^prices snapshot not pulled: no answer from the site\. Kept the committed snapshot\. page prices already current\nllms\.txt prices already current\n\d+ files in dist\n$/);
    const listed = B.staticFiles(dir);
    for (const file of listed) assert.ok(readFileSync(join(dir, "dist", file)).equals(readFileSync(join(dir, file))), file);
    const second = run();
    assert.equal(second.status, 0, second.stderr);
    assert.equal(second.stdout, first.stdout);
    assert.deepEqual(B.staticFiles(dir), listed);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

await test("the ship pull writes only the snapshot, leaves every page as committed for the build to write, and stops with exit 1 on a page that no longer matches the fixture", async () => {
  const book = { ...P.FACTORY_BOOK, "extra.seat": 2500 };
  const server = createServer((req, res) => {
    res.writeHead(req.url === "/api/rates-page?book=1" ? 200 : 404, { "content-type": "application/json" });
    res.end(JSON.stringify({ version: 37, source: "database", book }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const pull = (cwd) => new Promise((resolve) => {
    const child = spawn(process.execPath, ["scripts/prices-pull.mjs", origin], { cwd });
    let out = "";
    child.stdout.on("data", (chunk) => (out += chunk));
    child.on("close", (status) => resolve({ status, out }));
  });
  const dir = copySite();
  try {
    const before = pagesOf(dir);
    const result = await pull(dir);
    assert.equal(result.status, 0, result.out);
    assert.equal(result.out, "prices snapshot written, version 37. page prices are written at the build\n");
    assert.equal(snapshotOf(dir), `export const SNAPSHOT = ${JSON.stringify({ version: 37, book })};\n`);
    assert.deepEqual(pagesOf(dir), before);
    const file = join(dir, "faq.html");
    writeFileSync(file, readFileSync(file, "utf8").replace("$20 per seat", "twenty dollars per seat"));
    const stopped = await pull(dir);
    assert.equal(stopped.status, 1);
    assert.match(stopped.out, /^prices snapshot written, version 37\. page prices not written: the pages changed/);
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

await test("once this release is live the site answers the owner's saved version as a filled 230 key book, which this release's pull takes and today's production pull refuses, so a back out cannot be shipped from the previous folder", async () => {
  const OLD = await import("/Users/alghuman/nycluxride-work/pages-release-2026-12-06/site/scripts/prices-pull.mjs");
  const OLD_P = await import("/Users/alghuman/nycluxride-work/pages-release-2026-12-06/site/api/_prices.mjs");
  const answer = { version: 35, source: "database", book: P.fillBook(OWNER.book) };
  assert.equal(Object.keys(answer.book).length, 230);
  const dir = mkdtempSync(join(tmpdir(), "nlr-old-pull-"));
  const file = pathToFileURL(join(dir, "snapshot.mjs"));
  const real = globalThis.fetch;
  globalThis.fetch = async () => Response.json(answer);
  try {
    writeFileSync(file, "export const SNAPSHOT = {\"version\":0,\"book\":null};\n");
    assert.deepEqual(await OLD.pull({ origin: "http://127.0.0.1:9", file }), { ok: false, message: "prices snapshot not pulled: the price book is not valid" });
    assert.equal(readFileSync(file, "utf8"), "export const SNAPSHOT = {\"version\":0,\"book\":null};\n");
    assert.equal(OLD_P.checkBook(OLD_P.fillBook(answer.book)).filter((p) => p.code === "unknown").length, 173);
    const pulled = await (await import("../scripts/prices-pull.mjs")).pull({ origin: "http://127.0.0.1:9", file });
    assert.deepEqual(pulled, { ok: true, version: 35, message: "prices snapshot written, version 35" });
  } finally {
    globalThis.fetch = real;
    rmSync(dir, { recursive: true, force: true });
  }
});

if (failures) {
  console.error(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log("\nAll page build tests passed");
