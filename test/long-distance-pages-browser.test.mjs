import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { chromium, webkit, firefox } from "playwright";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const SHOTS = process.env.LONG_PAGES_SHOTS || "";
const ENGINES = { chromium, webkit, firefox };
const ONLY = process.env.LONG_PAGES_ENGINE ? [process.env.LONG_PAGES_ENGINE] : ["chromium", "webkit", "firefox"];
const PAGES = ["nyc-to-niagara-falls", "nyc-to-toronto", "nyc-to-montreal", "nyc-to-baltimore", "nyc-to-virginia"];
const WIDTHS = [320, 390, 768, 1024, 1440];
const FROM = "350 5th Ave, New York, NY 10118", TOWN = "900 East Broad Street, Richmond, VA 23219";

let failures = 0;
async function check(name, fn) {
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    console.error(`  FAIL ${name}\n       ${String(err.message).split("\n").slice(0, 10).join("\n       ")}`);
  }
}

const port = await new Promise((ok) => { const s = createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => ok(p)); }); });
const env = { PATH: process.env.PATH, HOME: process.env.HOME, BOOK_MOCK: "true", PAYMENTS_ENABLED: "true", GOOGLE_MOCK: "true", FLIGHT_MOCK: "true" };
const server = spawn(process.execPath, [join(ROOT, "scripts/serve.mjs"), String(port)], { cwd: ROOT, env, stdio: "ignore" });
process.on("exit", () => server.kill());
const base = `http://127.0.0.1:${port}`;
for (let i = 0; i < 200; i++) {
  try { if ((await fetch(`${base}/robots.txt`)).ok) break; } catch {}
  await new Promise((ok) => setTimeout(ok, 50));
}
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const local = (page) => page.route((u) => !String(u).startsWith(base), (r) => r.abort());

const LAYOUT = () => {
  const box = (n) => n.getBoundingClientRect();
  const wide = document.documentElement.clientWidth;
  const main = document.querySelector("main");
  const parts = [...main.querySelectorAll(".prose.c1-8 > *, aside.rail, .loc-card, details.acc")];
  const scroll = main.querySelector(".table-scroll");
  return {
    sideways: document.documentElement.scrollWidth - wide,
    outside: parts.filter((n) => box(n).left < -1 || box(n).right > wide + 1).map((n) => n.textContent.trim().slice(0, 60)),
    empty: parts.filter((n) => box(n).height < 10).map((n) => n.textContent.trim().slice(0, 60)),
    overlap: [...main.querySelectorAll(".prose.c1-8 > *")].filter((n) => n.nextElementSibling && box(n).bottom > box(n.nextElementSibling).top + 1).map((n) => n.textContent.trim().slice(0, 60)),
    small: [...main.querySelectorAll(".prose.c1-8 > p > a.lnk, .prose.c1-8 table a")].filter((a) => box(a).height < 20).map((a) => a.textContent.trim()),
    photo: main.querySelector(".banner__photo picture img").naturalWidth > 0,
    table: scroll ? [scroll.scrollWidth - scroll.clientWidth, scroll.querySelectorAll("tbody tr").length] : null,
  };
};

for (const name of ONLY) {
  const browser = await ENGINES[name].launch();
  try {
    for (const slug of PAGES) {
      for (const width of WIDTHS) {
        const ctx = await browser.newContext({ viewport: { width, height: width < 768 ? 844 : 900 }, reducedMotion: "reduce" });
        const page = await ctx.newPage();
        const errors = [];
        page.on("pageerror", (e) => errors.push(e.message));
        await local(page);
        await check(`${name} ${slug} at ${width}: nothing is wider than the page, cut off, empty or over the next block, each booking link is easy to press, the photo loads and the page throws no error`, async () => {
          await page.goto(`${base}/long-distance-car-service/${slug}`, { waitUntil: "load" });
          await page.evaluate(() => document.fonts.ready.then(() => 1));
          const got = await page.evaluate(LAYOUT);
          assert.deepEqual([got.sideways, got.outside, got.empty, got.overlap, got.small, got.photo, errors], [0, [], [], [], [], true, []]);
          assert.equal(got.table === null, slug !== "nyc-to-virginia");
          if (got.table) assert.equal(got.table[1], 6);
          if (got.table && width >= 390) assert.ok(got.table[0] <= 1, `the table scrolls by ${got.table[0]}`);
          if (SHOTS && name === "chromium" && [390, 1440].includes(width)) await page.screenshot({ path: join(SHOTS, `${slug}-${width}.png`), fullPage: true });
        });
        await ctx.close();
      }
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
      const page = await ctx.newPage();
      page.setDefaultTimeout(12000);
      await local(page);
      await page.goto(`${base}/long-distance-car-service/${slug}`, { waitUntil: "load" });
      const hrefs = [...new Set(await page.$$eval('main a[href^="/book?"]', (all) => all.map((a) => a.getAttribute("href"))))];
      for (const href of hrefs) {
        const place = new URL(href, base).searchParams.get("dropoff");
        await check(`${name} ${slug}: pressing the link to ${place || "no town"} opens /book one way with ${place ? "the place filled in, and with a pickup" : "no town filled in, and with both addresses"} it reaches the prices with no question left`, async () => {
          await page.goto(`${base}/long-distance-car-service/${slug}`, { waitUntil: "load" });
          await page.locator(`main a[href="${href}"]`).first().click();
          await page.waitForFunction(() => location.pathname === "/book" && document.getElementById("book-form")?.classList.contains("is-js"));
          await page.waitForFunction((want) => document.getElementById("book-form").elements.to_text.value === want, place || "");
          assert.equal(await page.evaluate(() => document.getElementById("book-form").elements.trip_type.value), "one");
          await page.fill("[name=from_text]", FROM);
          await page.keyboard.press("Tab");
          if (!place) {
            await page.fill("[name=to_text]", TOWN);
            await page.keyboard.press("Tab");
          }
          await page.locator("#book-form button:visible", { hasText: "View prices" }).first().click();
          await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
          await page.waitForFunction(() => /\$\d/.test(document.querySelector("#book-form [name=class][value=suv]")?.closest("label")?.textContent || ""));
          const on = await page.evaluate(() => [...document.querySelectorAll("#book-form .bk-q.is-on")].map((n) => n.id));
          assert.deepEqual(on, []);
        });
      }
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
}
server.kill();

if (failures) {
  console.error(`\n${failures} long distance browser check(s) failed`);
  process.exit(1);
}
console.log("\nAll long distance browser checks passed");
process.exit(0);
