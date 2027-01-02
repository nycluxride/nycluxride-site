import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { chromium, webkit, firefox } from "playwright";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const ENGINES = { chromium, webkit, firefox };
const ONLY = process.env.SERVICE_PAGES_ENGINE ? [process.env.SERVICE_PAGES_ENGINE] : ["chromium", "webkit", "firefox"];
const PAGES = ["black-car-service-nyc", "sightseeing-car-service-nyc", "luxury-shopping-car-service-nyc", "vip-transportation-nyc", "cadillac-escalade-chauffeur-service-nyc", "conference-transportation-nyc", "travel-agency-car-service-nyc", "concert-sporting-event-transportation-nyc"];
const WIDTHS = [320, 390, 768, 1024, 1440];
const FROM = "350 5th Ave, New York, NY 10118", TO = "277 Bedford Ave, Brooklyn, NY 11211";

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
const local = (page) => page.route((u) => !String(u).startsWith(base), (r) => r.abort());

const LAYOUT = () => {
  const box = (n) => n.getBoundingClientRect(), wide = document.documentElement.clientWidth, main = document.querySelector("main");
  const parts = [...main.querySelectorAll(".prose.c1-8 > *, aside.rail, .loc-card, details.acc")], ids = [...document.querySelectorAll("[id]")].map((n) => n.id);
  const name = (n) => n.textContent.trim().slice(0, 60);
  return {
    sideways: document.documentElement.scrollWidth - wide,
    outside: parts.filter((n) => box(n).left < -1 || box(n).right > wide + 1).map(name),
    empty: parts.filter((n) => box(n).height < 10).map(name),
    overlap: [...main.querySelectorAll(".prose.c1-8 > *")].filter((n) => n.nextElementSibling && box(n).bottom > box(n.nextElementSibling).top + 1).map(name),
    small: [...main.querySelectorAll(".prose.c1-8 a.lnk, .prose.c1-8 td a")].filter((a) => box(a).height < 20).map(name),
    twice: ids.filter((id, i) => ids.indexOf(id) !== i),
    tables: [...main.querySelectorAll(".table-scroll")].filter((t) => t.scrollWidth > t.clientWidth).map(name),
    photo: main.querySelector(".banner__photo picture img").naturalWidth > 0,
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
        page.on("response", (r) => { if (r.url().startsWith(base) && r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
        await local(page);
        await check(`${name} ${slug} at ${width}: nothing is wider than the page, empty or over the next block, no table scrolls from 390 up, no id is used twice, each booking link is easy to press, the photo loads and the page throws no error`, async () => {
          await page.goto(`${base}/${slug}`, { waitUntil: "load" });
          await page.evaluate(() => document.fonts.ready.then(() => 1));
          const { tables, ...got } = await page.evaluate(LAYOUT);
          assert.deepEqual([got, errors], [{ sideways: 0, outside: [], empty: [], overlap: [], small: [], twice: [], photo: true }, []]);
          if (width >= 390) assert.deepEqual(tables, []);
        });
        await ctx.close();
      }
      const open = async () => {
        const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" })).newPage();
        page.setDefaultTimeout(12000);
        await local(page);
        await page.goto(`${base}/${slug}`, { waitUntil: "load" });
        return page;
      };
      const first = await open();
      const hrefs = [...new Set(await first.$$eval('main .prose.c1-8 a[href^="/book"]', (all) => all.filter((a) => !a.closest("#book-form, aside")).map((a) => a.getAttribute("href"))))];
      await first.context().close();
      await check(`${name} ${slug}: the copy has a booking link`, async () => assert.ok(hrefs.length >= 1));
      for (const href of hrefs) {
        const want = new URL(href, base).searchParams, type = want.get("trip-type") || "return";
        await check(`${name} ${slug}: pressing ${href} opens /book with its trip, hours, class and place filled in, and with the addresses it reaches the prices with no question left`, async () => {
          const page = await open();
          await page.locator(`main .prose.c1-8 a[href="${href}"]`).first().click();
          await page.waitForFunction(() => location.pathname === "/book" && document.getElementById("book-form")?.classList.contains("is-js"));
          await page.waitForFunction(([t, h, place, start]) => { const f = document.getElementById("book-form").elements; return f.trip_type.value === t && (!h || f.hours.value === h) && (!place || f.to_text.value === place) && (!start || f.from_text.value === start); }, [type, want.get("hours"), want.get("dropoff"), want.get("pickup")]);
          if (!want.get("pickup")) {
            await page.fill("[name=from_text]", FROM);
            await page.keyboard.press("Tab");
          }
          if (type !== "hour" && !want.get("dropoff")) {
            await page.fill("[name=to_text]", TO);
            await page.keyboard.press("Tab");
          }
          await page.locator("#book-form button:visible", { hasText: "View prices" }).first().click();
          await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
          await page.waitForFunction(() => /\$\d/.test(document.querySelector("#book-form [name=class][value=suv]")?.closest("label")?.textContent || ""));
          const got = await page.evaluate(() => { const f = document.getElementById("book-form"); return [f.elements.class.value, [...f.querySelectorAll(".bk-q.is-on, .bk-e.is-on")].map((n) => n.id || n.textContent.trim())]; });
          if (want.get("class")) assert.equal(got[0], want.get("class"));
          assert.deepEqual(got[1], []);
          await page.context().close();
        });
      }
      const rides = hrefs.filter((href) => /trip-type=return/.test(href)), hours = hrefs.filter((href) => /trip-type=hour/.test(href));
      if (rides.length) await check(`${name} ${slug}: after prices by the hour in the same tab, each link to a ride still opens on Return and reaches the prices with its class picked`, async () => {
        for (const href of rides) {
          const page = await open(), pick = new URL(href, base).searchParams.get("class");
          await page.locator(`main .prose.c1-8 a[href="${hours[0]}"]`).first().click();
          await page.waitForFunction(() => location.pathname === "/book" && document.getElementById("book-form")?.classList.contains("is-js") && document.getElementById("book-form").elements.trip_type.value === "hour");
          await page.fill("[name=from_text]", FROM);
          await page.keyboard.press("Tab");
          await page.locator("#book-form button:visible", { hasText: "View prices" }).first().click();
          await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
          await page.goto(`${base}/${slug}`, { waitUntil: "load" });
          await page.locator(`main .prose.c1-8 a[href="${href}"]`).first().click();
          await page.waitForFunction(() => { const f = document.getElementById("book-form"); return location.pathname === "/book" && f?.classList.contains("is-js") && f.elements.trip_type.value === "return"; });
          for (const [field, text] of [["from_text", FROM], ["to_text", TO]]) {
            await page.fill(`[name=${field}]`, text);
            await page.keyboard.press("Tab");
          }
          await page.locator("#book-form button:visible", { hasText: "View prices" }).first().click();
          await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
          await page.waitForFunction(() => /\$\d/.test(document.querySelector("#book-form [name=class][value=suv]")?.closest("label")?.textContent || ""));
          assert.deepEqual(await page.evaluate(() => { const f = document.getElementById("book-form").elements; return [f.trip_type.value, f.class.value]; }), ["return", pick], href);
          await page.context().close();
        }
      });
    }
  } finally {
    await browser.close();
  }
}
server.kill();

if (failures) {
  console.error(`\n${failures} service page browser check(s) failed`);
  process.exit(1);
}
console.log("\nAll service page browser checks passed");
process.exit(0);
