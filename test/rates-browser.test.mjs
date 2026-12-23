import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { CLASSES, VEHICLES } from "../api/_rates.mjs";
import { factoryBook, checkBook } from "../api/_prices.mjs";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const ENV_KEYS = ["BOOK_MOCK", "PAYMENTS_ENABLED", "PAY_BLACKOUT_DATES", "STRIPE_SECRET_KEY", "VERCEL_ENV", "NODE_ENV", "GOOGLE_MOCK", "GOOGLE_MAPS_SERVER_KEY", "GOOGLE_MAPS_BROWSER_KEY", "GOOGLE_MAPS_SIGNING_SECRET", "GOOGLE_MAPS_JS", "DISCOUNT_CODES", "PRICES_LIVE", "SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY", "BOOKING_REF_SECRET", "SMTP_USER", "SMTP_PASS", "SMTP_HOST"];
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
const ENGINES = { chromium, webkit };
const RUN = process.env.ENGINE ? [process.env.ENGINE] : ["chromium", "webkit"];
const ROWS = ["suv", "premium", "vip", "first", "sedan", "electric"];
const VANS = Object.keys(VEHICLES).filter((key) => VEHICLES[key].cls === "sprinter");
const CAPTION = "Westchester (HPN) to or from any address in New York City, one way.";
const FOOT = "Tolls, airport fees and the service fee included. Sprinters show their total before you pay.";

const jet = Object.fromEntries(["jfk", "ewr", "teb", "lga"].map((a) => [`nyc.sprinter-luxury-jet.${a}`, 40000]));
const OWNER = { ...factoryBook(), ...jet, "pair.ewr-jfk.sprinter-luxury-jet": 40000, "air.sedan.hpn": 20700, "air.suv.hpn": 24000, "air.premium.hpn": 27000, "air.first.hpn": 36000 };
const MIXED = { ...factoryBook(), "boro.sedan.hpn.brooklyn": 29900, "air.first.hpn": null };
const PRICES = { suv: "$240", premium: "$270", vip: "$400", first: "$360", sedan: "$207", electric: "$350" };
for (const book of [OWNER, MIXED]) assert.deepEqual(checkBook(book), []);

const listen = (server) => new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));
const children = [];
const stores = [];

async function serve(book) {
  const env = { ...process.env };
  for (const k of ENV_KEYS) delete env[k];
  if (book) {
    const store = createServer((req, res) => {
      req.resume();
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ version: 1, book }));
    });
    stores.push(store);
    Object.assign(env, { PRICES_LIVE: "on", SUPABASE_URL: `http://127.0.0.1:${await listen(store)}`, SUPABASE_PUBLISHABLE_KEY: "sb_publishable_ratesBrowserRates00001", SUPABASE_SECRET_KEY: "sb_secret_testratesBrowserRates00001" });
  }
  const probe = createServer();
  const port = await listen(probe);
  await new Promise((resolve) => probe.close(resolve));
  const child = spawn(process.execPath, [join(ROOT, "scripts", "serve.mjs"), String(port)], { cwd: ROOT, env, stdio: ["ignore", "pipe", "pipe"] });
  children.push(child);
  let log = "";
  child.stdout.on("data", (d) => (log += d));
  child.stderr.on("data", (d) => (log += d));
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 200; i++) {
    try {
      if ((await fetch(`${base}/robots.txt`)).ok) return base;
    } catch {}
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`dev server did not start\n${log}`);
}

let failures = 0;
async function check(name, fn) {
  if (ONLY && !ONLY.test(name)) return;
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    console.error(`  FAIL ${name}\n       ${String(err.message).split("\n").slice(0, 14).join("\n       ")}`);
  }
}

process.on("exit", () => children.forEach((child) => child.kill()));
const [owner, mixed, factory] = [await serve(OWNER), await serve(MIXED), await serve(null)];
const browsers = {};
for (const name of RUN) browsers[name] = await ENGINES[name].launch();

async function open(engine, width, base, path = "/rates") {
  const phone = width < 600;
  const ctx = await browsers[engine].newContext({ viewport: { width, height: phone ? 844 : 900 }, reducedMotion: "reduce", ...(phone && { isMobile: true, hasTouch: true }) });
  await ctx.route((url) => !url.href.startsWith(base), (route) => route.fulfill({ status: 204, body: "" }));
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  await page.goto(`${base}${path}`, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready.then(() => 0));
  return page;
}

const table = (page) => page.evaluate(() => {
  const squash = (t) => t.replace(/\s+/g, " ").trim();
  const box = (n) => {
    const r = document.createRange();
    r.selectNodeContents(n);
    const l = [...r.getClientRects()].filter((x) => x.width > 0);
    return { left: Math.round(Math.min(...l.map((x) => x.left))), right: Math.round(Math.max(...l.map((x) => x.right))), top: l[0].top, bottom: l[0].bottom, lines: new Set(l.map((x) => Math.round(x.top))).size };
  };
  const t = document.getElementById("airport-hpn");
  const wrap = t.closest(".table-scroll");
  const edge = wrap.getBoundingClientRect();
  return {
    tag: t.tagName,
    caption: squash(t.caption.textContent),
    heads: [...t.tHead.rows[0].cells].map((c) => squash(c.textContent)),
    rows: [...t.tBodies[0].rows].map((tr) => ({ id: tr.id, cells: tr.cells.length, name: squash(tr.cells[0].firstChild.textContent), small: tr.querySelector("small")?.textContent ?? null, price: squash(tr.cells[1].textContent), at: box(tr.cells[0].firstChild), money: box(tr.cells[1]) })),
    foot: squash(t.tFoot.textContent),
    after: wrap.nextElementSibling.id,
    inside: [edge.left >= 0, edge.right <= document.documentElement.clientWidth, wrap.scrollWidth - wrap.clientWidth, document.documentElement.scrollWidth - document.documentElement.clientWidth],
    edge: Math.round(edge.right),
  };
});
const chosen = async (page, value) => {
  await page.click(`.fits label:has(input[value="${value}"])`);
  return page.evaluate(() => Object.fromEntries([...document.querySelectorAll("#airport-rates tbody tr, #sprinter-airport tbody tr, #pair-rates tbody tr, #airport-hpn tbody tr")].map((tr) => [tr.id, [...tr.querySelectorAll(".fits-yes, .fits-no")].filter((n) => n.checkVisibility()).map((n) => n.textContent).join()])));
};

for (const engine of RUN) {
  for (const width of [320, 390, 1440]) {
    const tag = `${engine} ${width}`;
    await check(`RB1 ${tag}: the Westchester prices are a table of two columns with each class name and its price on one row, every price on the same right edge, nothing scrolling sideways, and the Morristown line right under it`, async () => {
      const page = await open(engine, width, owner);
      const t = await table(page);
      assert.deepEqual([t.tag, t.caption, t.heads, t.foot, t.after, t.inside], ["TABLE", CAPTION, ["Class", "Price"], FOOT, "airport-mmu", [true, true, 0, 0]]);
      assert.deepEqual(t.rows.map((r) => [r.id, r.cells, r.name, r.small, r.price]), ROWS.map((cls) => [`hpn-${cls}`, 2, CLASSES[cls].name, null, PRICES[cls]]));
      assert.equal(new Set(t.rows.map((r) => r.money.right)).size, 1, JSON.stringify(t.rows.map((r) => r.money.right)));
      const gap = t.edge - t.rows[0].money.right;
      assert.ok(gap >= 12 && gap <= 40, `the prices end ${gap}px before the edge of the table`);
      for (const r of t.rows) {
        assert.deepEqual([r.at.lines, r.money.lines], [1, 1], r.id);
        assert.ok(r.money.top < r.at.bottom && r.at.top < r.money.bottom && r.money.left - r.at.right >= 12, `${r.id} ${JSON.stringify([r.at, r.money])}`);
      }
      assert.deepEqual(page.errors, []);
      await page.context().close();
    });

    await check(`RB2 ${tag}: with 11 to 14 chosen the two Luxury Sprinter rows say Seats 8 to 14 and never Fits your group while their lowest price is an 8 seat van's, the three 14 seat Sprinters fit and the Westchester classes do not, and with 4 to 6 both rows fit`, async () => {
      const page = await open(engine, width, owner);
      const big = await chosen(page, 14);
      assert.deepEqual([big["airport-sprinter"], big["pair-sprinter"]], ["Seats 8 to 14", "Seats 8 to 14"]);
      const vans = Object.fromEntries(VANS.map((key) => [key.replace("sprinter-", "sprinter-airport-"), VEHICLES[key].seats === 14 ? "Fits your group" : `Seats ${VEHICLES[key].seats}`]));
      assert.deepEqual(Object.fromEntries(Object.keys(vans).map((id) => [id, big[id]])), vans);
      assert.equal(Object.values(vans).filter((text) => text === "Fits your group").length, 3);
      assert.deepEqual(ROWS.map((cls) => big[`hpn-${cls}`]), ROWS.map((cls) => `Seats ${CLASSES[cls].seats}`));
      const t = await table(page);
      assert.deepEqual([new Set(t.rows.map((r) => r.money.right)).size, t.inside], [1, [true, true, 0, 0]]);
      const some = await chosen(page, 6);
      assert.deepEqual([some["airport-sprinter"], some["pair-sprinter"], some["hpn-suv"], some["hpn-sedan"]], ["Fits your group", "Fits your group", "Fits your group", "Seats 3"]);
      assert.deepEqual(page.errors, []);
      await page.context().close();
    });

    await check(`RB3 ${tag}: a link to the Westchester prices lands with the table's caption under the header, and one to Morristown with its line there`, async () => {
      for (const id of ["airport-hpn", "airport-mmu"]) {
        const page = await open(engine, width, owner, `/rates#${id}`);
        await page.waitForFunction((i) => Math.abs(document.getElementById(i).getBoundingClientRect().top) < innerHeight, id);
        const [top, head, at] = await page.evaluate((i) => [document.getElementById(i).getBoundingClientRect().top, Math.max(0, document.querySelector(".site-header").getBoundingClientRect().bottom), scrollY], id);
        assert.ok(at > 0 && top >= head && top <= head + 200, `${id} ${JSON.stringify([top, head, at])}`);
        await page.context().close();
      }
    });
  }

  await check(`RB4 ${engine}: a class whose Westchester price is only for Manhattan or only from Times Square says so under its name, at 320, 390 and 1440, with every price beside the first line of its class name, which is the only line from 390 up`, async () => {
    for (const width of [320, 390, 1440]) {
      const page = await open(engine, width, mixed);
      const t = await table(page);
      assert.deepEqual(t.rows.filter((r) => r.small).map((r) => [r.id, r.small]), [["hpn-first", "From Times Square"], ["hpn-sedan", "From any Manhattan address"]]);
      assert.deepEqual([new Set(t.rows.map((r) => r.money.right)).size, t.inside], [1, [true, true, 0, 0]]);
      for (const r of t.rows) assert.ok(r.at.lines <= (width < 390 ? 2 : 1) && r.money.lines === 1 && r.money.top < r.at.bottom && r.at.top < r.money.bottom, `${width} ${r.id} ${JSON.stringify([r.at, r.money])}`);
      await page.context().close();
    }
  });

  await check(`RB5 ${engine}: with the starting prices the cheapest Sprinter seats 14, so with 11 to 14 chosen both Luxury Sprinter rows fit`, async () => {
    const page = await open(engine, 390, factory);
    const big = await chosen(page, 14);
    assert.deepEqual([big["airport-sprinter"], big["pair-sprinter"]], ["Fits your group", "Fits your group"]);
    const seats = await page.$$eval("#airport-sprinter .fits-no, #pair-sprinter .fits-no", (n) => n.map((x) => x.textContent));
    assert.deepEqual(seats, ["Seats 8 to 14", "Seats 8 to 14"]);
    await page.context().close();
  });
}

for (const b of Object.values(browsers)) await b.close();
for (const child of children) child.kill();
for (const store of stores) store.close();
if (failures) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log("\nAll rates page browser checks passed");
process.exit(0);
