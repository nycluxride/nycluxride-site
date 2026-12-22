import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { JSDOM } from "jsdom";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const C = await import(pathToFileURL(join(ROOT, "scripts", "prices-copy.mjs")).href);
const PULL = await import(pathToFileURL(join(ROOT, "scripts", "prices-pull.mjs")).href);
const P = await import(pathToFileURL(join(ROOT, "api", "_prices.mjs")).href);
const FIXTURE = JSON.parse(readFileSync(join(ROOT, "test", "fixtures", "page-prices.json"), "utf8"));
const BOOK = { ...P.FACTORY_BOOK, "extra.seat": 2350, "extra.dog-small": 2200, "extra.dog-large": 5000, "extra.meet": 3000, "extra.meet-sprinter": 9000, "hours.car": 4, "hours.sprinter": 5 };
const SWAP = { ...P.FACTORY_BOOK, "hours.car": 4, "hours.sprinter": 3 };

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
  const dir = mkdtempSync(join(tmpdir(), "nlr-page-prices-"));
  cpSync(ROOT, dir, { recursive: true, filter: (src) => !/[\\/](node_modules|test|assets|api|scripts|portal)([\\/]|$)/.test(src.slice(ROOT.length)) && (!/\.[a-z0-9]+$/i.test(src) || src.endsWith(".html")) });
  return dir;
}
const squash = (text) => text.replace(/\s+/g, " ").trim();
function faqParity(html, label) {
  const { document } = new JSDOM(html).window;
  const shown = squash(document.body.textContent);
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    const data = JSON.parse(script.textContent);
    const nodes = data["@graph"] || [data];
    for (const node of nodes.filter((n) => n["@type"] === "FAQPage")) {
      for (const q of node.mainEntity) {
        const answer = squash(q.acceptedAnswer.text.replace(/<[^>]+>/g, ""));
        assert.ok(shown.includes(answer), `${label}: ${answer.slice(0, 140)}`);
      }
    }
  }
}

await test("with the factory book the page copy pass changes no byte on any page, and the phrase counts are the fixture", () => {
  assert.deepEqual(C.countsOf(), FIXTURE);
  const result = C.copyPages(P.FACTORY_BOOK, { write: false });
  assert.deepEqual([result.ok, result.changed], [true, []]);
  for (const page of C.pages()) assert.equal(C.scan(readFileSync(join(ROOT, page), "utf8")).text, readFileSync(join(ROOT, page), "utf8"), page);
});

await test("the copy pass covers the pages that state a price the owner sets: the child seat on the footer of most pages, the dogs, the inside pickup and every shortest booking, and never /rates, which renders live", () => {
  const pagesOf = (key) => new Set(Object.entries(FIXTURE).filter(([phrase]) => phrase.includes(`${key}}`)).flatMap(([, pages]) => Object.keys(pages)));
  assert.ok(pagesOf("extra.seat").size >= 85, String(pagesOf("extra.seat").size));
  assert.ok(pagesOf("hours.car").size >= 40, String(pagesOf("hours.car").size));
  assert.ok(pagesOf("hours.sprinter").size >= 80, String(pagesOf("hours.sprinter").size));
  for (const key of ["extra.dog-small", "extra.dog-large", "extra.meet", "extra.meet-sprinter"]) assert.ok(pagesOf(key).size >= 1, key);
  assert.ok(!C.pages().includes("rates.html"));
  for (const phrase of C.PHRASES) assert.doesNotMatch(phrase, /ahead|notice|close to|takes/, "lead and drive times are never rewritten");
  assert.deepEqual([...new Set(C.PAGE_KEYS)].sort(), ["extra.dog-large", "extra.dog-small", "extra.meet", "extra.meet-sprinter", "extra.seat", "hours.car", "hours.sprinter"]);
  assert.deepEqual(P.KEYS.filter((spec) => spec.pages).map((spec) => spec.key).sort(), [...C.PAGE_KEYS].sort(), "the screen warns on exactly the keys other pages state");
});

await test("with a changed book only the listed phrases change, each to the new price, every FAQ answer in a page's JSON-LD is still on the page word for word, and a second run on the rewritten pages stops", () => {
  const dir = copySite();
  try {
    const before = Object.fromEntries(C.pages(dir).map((page) => [page, readFileSync(join(dir, page), "utf8")]));
    const result = C.copyPages(BOOK, { root: dir });
    assert.equal(result.ok, true, result.message);
    assert.ok(result.changed.length >= 85, String(result.changed.length));
    for (const page of C.pages(dir)) {
      const after = readFileSync(join(dir, page), "utf8");
      if (after === before[page]) {
        assert.ok(!result.changed.includes(page), page);
        continue;
      }
      let back = after;
      for (const phrase of C.PHRASES) back = back.split(C.render(phrase, BOOK)).join(C.render(phrase, P.FACTORY_BOOK));
      assert.equal(back, before[page], `${page} changed outside the listed phrases`);
      faqParity(after, page);
      assert.ok(!/\$20 per seat|\$45 per large dog/.test(after), page);
    }
    const footer = readFileSync(join(dir, "about.html"), "utf8");
    assert.ok(footer.includes("$23.50 per seat"), "the footer line shows the new seat price");
    const fleet = readFileSync(join(dir, "fleet.html"), "utf8");
    assert.ok(fleet.includes('Hourly, <span class="nowrap">4-hour</span> minimum</li>') && fleet.includes('Hourly, <span class="nowrap">5-hour</span> minimum</li>'));
    const book = readFileSync(join(dir, "book.html"), "utf8");
    assert.ok(book.includes('data-min="5"') && !book.includes('data-min="4"'), "the Sprinter cards on the booking form carry the new minimum");
    assert.ok(readFileSync(join(dir, "faq.html"), "utf8").includes("$30, or $90 in a Sprinter"));
    assert.ok(!/A Sprinter is booked for 4 hours or more/.test(readFileSync(join(dir, "book.html"), "utf8")));
    assert.equal(C.copyPages(BOOK, { root: dir }).ok, false, "the counts no longer match a page that was already rewritten, so a second run stops instead of guessing");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

await test("after a longer shortest booking for cars, every page that states the hours online starts them at the car minimum, and only the request block for more than 12 hours keeps 3 to 12", async () => {
  const { REASONS } = await import("../api/_copy.mjs");
  const dir = copySite();
  try {
    assert.equal(C.copyPages({ ...P.FACTORY_BOOK, "hours.car": 4 }, { root: dir }).ok, true);
    const said = {};
    for (const page of C.pages(dir)) {
      const text = squash(new JSDOM(readFileSync(join(dir, page), "utf8")).window.document.body.textContent).split(REASONS["hours-range"].text).join("");
      const found = [...text.matchAll(/(?<!\d)(\d+) to 12 hours/g)].map((m) => m[1]);
      if (found.length) said[page] = [...new Set(found)];
    }
    for (const page of ["chauffeur-service-nyc.html", "wedding-car-service-nyc.html", "roadshow-transportation-nyc.html", "services.html", "blog/roadshow-day-manhattan-planning-november-19.html"]) assert.deepEqual(said[page], ["4"], page);
    assert.deepEqual(Object.entries(said).filter(([, found]) => found.join() !== "4"), []);
    const chauffeur = readFileSync(join(dir, "chauffeur-service-nyc.html"), "utf8");
    assert.ok(chauffeur.includes('4 to <span class="nowrap">12 hours</span> online, with a <span class="nowrap">4-hour</span> minimum.'));
    assert.ok(readFileSync(join(dir, "blog/roadshow-day-manhattan-planning-november-19.html"), "utf8").includes("Online you can book from 4 to 12 hours."));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

await test("the chauffeur page's early finish example and the wedding page's ceremony answer, in the page and in its JSON-LD, follow the shortest booking for cars, and read as today with the factory book", () => {
  const early = (hours) => `A <span class="nowrap">${hours}-hour</span> booking that ends after <span class="nowrap">2 hours</span> is billed as ${hours}.`;
  const ceremony = (hours) => `A ceremony with a short drive and photos fits in ${hours} hours.`;
  const count = (text, part) => text.split(part).length - 1;
  const chauffeur = readFileSync(join(ROOT, "chauffeur-service-nyc.html"), "utf8");
  const wedding = readFileSync(join(ROOT, "wedding-car-service-nyc.html"), "utf8");
  assert.deepEqual([count(chauffeur, early(3)), count(wedding, ceremony(3))], [1, 2]);
  assert.deepEqual([C.scan(chauffeur).text, C.scan(wedding).text], [chauffeur, wedding]);
  const dir = copySite();
  try {
    assert.equal(C.copyPages({ ...P.FACTORY_BOOK, "hours.car": 4 }, { root: dir }).ok, true);
    const longer = readFileSync(join(dir, "chauffeur-service-nyc.html"), "utf8");
    const day = readFileSync(join(dir, "wedding-car-service-nyc.html"), "utf8");
    assert.deepEqual([count(longer, early(4)), count(longer, early(3)), count(day, ceremony(4)), count(day, ceremony(3))], [1, 0, 2, 0]);
    faqParity(day, "wedding-car-service-nyc.html");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

await test("when the two shortest bookings trade places, each fleet card keeps its own car: car cards show the car minimum and Sprinter cards the Sprinter minimum", () => {
  const dir = copySite();
  try {
    const before = readFileSync(join(dir, "fleet.html"), "utf8");
    assert.equal(C.copyPages(SWAP, { root: dir }).ok, true);
    const after = readFileSync(join(dir, "fleet.html"), "utf8");
    const cards = (html, hours) => html.split(`Hourly, <span class="nowrap">${hours}-hour</span> minimum</li>`).length - 1;
    assert.deepEqual([cards(after, 4), cards(after, 3)], [cards(before, 3), cards(before, 4)]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

await test("a page whose phrases changed since the fixture stops the copy pass with exit 1 and writes nothing", () => {
  const dir = copySite();
  try {
    const file = join(dir, "faq.html");
    writeFileSync(file, readFileSync(file, "utf8").replace("$20 per seat", "twenty dollars per seat"));
    const kept = readFileSync(join(dir, "about.html"), "utf8");
    const result = C.copyPages(BOOK, { root: dir });
    assert.equal(result.ok, false);
    assert.match(result.message, /^page prices not written/);
    assert.equal(readFileSync(join(dir, "about.html"), "utf8"), kept);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

await test("the release pull writes the filled snapshot and then the page copy from it, and a bad book stops before any page is written", async () => {
  const dir = copySite();
  const snap = join(mkdtempSync(join(tmpdir(), "nlr-snap-")), "_prices-snapshot.mjs");
  const real = globalThis.fetch;
  try {
    const saved = Object.fromEntries(Object.entries(BOOK).filter(([key]) => !/^(long|trip|pair|route|rule|boro|low|wait)\./.test(key) && ![...P.VIP_KEYS, ...P.VIP_ADDED_KEYS].includes(key)));
    globalThis.fetch = async () => Response.json({ version: 36, source: "database", book: saved });
    const result = await PULL.release({ origin: "http://127.0.0.1:9", file: pathToFileURL(snap), root: dir });
    assert.equal(result.ok, true, result.message);
    assert.match(result.message, /^prices snapshot written, version 36\. page prices written on \d+ pages$/);
    assert.deepEqual(PULL.snapshotBook(pathToFileURL(snap)), P.fillBook(saved));
    assert.ok(readFileSync(join(dir, "about.html"), "utf8").includes("$23.50 per seat"));
    const dir2 = copySite();
    try {
      globalThis.fetch = async () => Response.json({ version: 37, source: "database", book: { ...saved, "extra.wine": 100 } });
      const bad = await PULL.release({ origin: "http://127.0.0.1:9", file: pathToFileURL(snap), root: dir2 });
      assert.equal(bad.ok, false);
      assert.ok(readFileSync(join(dir2, "about.html"), "utf8").includes("$20 per seat"));
    } finally {
      rmSync(dir2, { recursive: true, force: true });
    }
  } finally {
    globalThis.fetch = real;
    rmSync(dir, { recursive: true, force: true });
    rmSync(dirname(snap), { recursive: true, force: true });
  }
});

if (failures) {
  console.error(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log("\nAll page copy tests passed");
