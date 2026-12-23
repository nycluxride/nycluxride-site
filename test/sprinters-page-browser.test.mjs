import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { VEHICLES } from "../api/_rates.mjs";
import { SLUG, COACHES, coachMessage } from "../scripts/sprinter-pages.mjs";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const PAGE = `/${SLUG}`;
const SPRINTERS = Object.keys(VEHICLES).filter((key) => VEHICLES[key].cls === "sprinter");
const WIDTHS = [320, 390, 768, 1440];
const ENV_KEYS = ["BOOK_MOCK", "PAYMENTS_ENABLED", "PAY_BLACKOUT_DATES", "STRIPE_SECRET_KEY", "VERCEL_ENV", "GOOGLE_MOCK", "FLIGHT_MOCK", "MAP_MOCK", "GOOGLE_MAPS_JS", "GOOGLE_MAPS_SERVER_KEY", "GOOGLE_MAPS_BROWSER_KEY", "GOOGLE_MAPS_SIGNING_SECRET", "SMTP_USER", "SMTP_PASS", "SMTP_HOST"];

function freePort() {
  return new Promise((resolve) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

async function serve(env) {
  const port = await freePort();
  const clean = { ...process.env };
  for (const k of ENV_KEYS) delete clean[k];
  const child = spawn(process.execPath, [join(ROOT, "scripts", "serve.mjs"), String(port)], { cwd: ROOT, env: { ...clean, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  child.stdout.on("data", (d) => (log += d));
  child.stderr.on("data", (d) => (log += d));
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 200; i++) {
    try {
      if ((await fetch(`${base}/robots.txt`)).ok) return { base, child };
    } catch {}
    await new Promise((r) => setTimeout(r, 50));
  }
  child.kill();
  throw new Error(`dev server did not start\n${log}`);
}

const G = await serve({ BOOK_MOCK: "true", PAYMENTS_ENABLED: "true", GOOGLE_MOCK: "true", FLIGHT_MOCK: "true" });
process.on("exit", () => G.child.kill());

let failures = 0;
async function check(name, fn) {
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    console.error(`  FAIL ${name}\n       ${String(err.message).split("\n").slice(0, 12).join("\n       ")}`);
  }
}

async function open(browser, width, path = PAGE) {
  const ctx = await browser.newContext({ viewport: { width, height: 800 }, reducedMotion: "reduce", ...(width < 600 && browser.browserType().name() !== "firefox" ? { isMobile: browser.browserType().name() === "chromium", hasTouch: true } : {}) });
  await ctx.route((url) => !url.href.startsWith(G.base), (route) => route.fulfill({ status: 204, body: "" }));
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/Failed to (load resource|preconnect)/.test(m.text()) && page.errors.push(m.text()));
  page.on("response", (r) => r.url().startsWith(G.base) && !r.url().includes("/api/") && r.status() >= 400 && page.errors.push(`${r.status()} ${r.url()}`));
  await page.goto(`${G.base}${path}`, { waitUntil: "load" });
  return page;
}

const LAYOUT = () => {
  const vw = document.documentElement.clientWidth;
  const out = { scroll: document.documentElement.scrollWidth - vw, outside: [], wrapped: [], small: [] };
  for (const el of document.querySelectorAll("main *")) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || el.closest(".sr-only")) continue;
    if (r.right > vw + 1 || r.left < -1) out.outside.push(`${el.tagName.toLowerCase()}.${el.className} ${Math.round(r.left)}..${Math.round(r.right)}`);
  }
  const range = document.createRange();
  for (const a of document.querySelectorAll("main a.btn, main .jumps a, main .fleet-card__cta a.lnk")) {
    if (!a.checkVisibility()) continue;
    const tops = new Set();
    for (const n of a.childNodes) {
      if (n.nodeType !== 3 || !n.data.trim()) continue;
      range.selectNodeContents(n);
      for (const q of range.getClientRects()) if (q.width > 0.5) tops.add(Math.round(q.top));
    }
    if (tops.size > 1) out.wrapped.push(a.textContent.trim());
    const r = a.getBoundingClientRect();
    if (r.height < 24 || r.width < 24) out.small.push(`${a.textContent.trim()} ${Math.round(r.width)}x${Math.round(r.height)}`);
  }
  return out;
};

for (const [engine, type] of [["chromium", chromium], ["webkit", webkit]].filter(([name]) => !process.env.ENGINE || process.env.ENGINE === name)) {
  const browser = await type.launch();
  for (const width of WIDTHS) {
    await check(`${engine} ${width}: the page fits the screen, no button or chip label wraps, every target is at least 24 px, and nothing errors`, async () => {
      const page = await open(browser, width);
      const got = await page.evaluate(LAYOUT);
      assert.deepEqual([got.scroll <= 0, got.outside, got.wrapped, got.small, page.errors], [true, [], [], [], []]);
      await page.context().close();
    });
    await check(`${engine} ${width}: every Sprinter card shows its loaded photo, name, seats, a visible See rates link and a visible Book button, in VEHICLES order by group`, async () => {
      const page = await open(browser, width);
      const cards = await page.$$("main article.fleet-card");
      const seen = [];
      for (const card of cards) {
        await card.scrollIntoViewIfNeeded();
        const info = await card.evaluate(async (c) => {
          const img = c.querySelector("img");
          img.loading = "eager";
          await img.decode().catch(() => {});
          const box = img.getBoundingClientRect();
          const btn = c.querySelector("a.btn").getBoundingClientRect();
          const rates = c.querySelector("a.lnk[href^='/rates#sprinter-airport-']");
          const rr = rates?.getBoundingClientRect();
          return { id: c.id, name: c.querySelector("h3").textContent.trim(), loaded: img.complete && img.naturalWidth > 0, h: box.height, w: box.width, btn: btn.width > 0 && btn.height > 0 && btn.right <= document.documentElement.clientWidth, rates: !!rr && rates.checkVisibility() && rr.width > 0 && rr.right <= document.documentElement.clientWidth };
        });
        assert.ok(info.loaded && info.h >= 60 && info.w >= 90 && info.btn && info.rates, JSON.stringify(info));
        seen.push([info.id, info.name]);
      }
      const order = [...SPRINTERS.filter((k) => VEHICLES[k].seats <= 10), ...SPRINTERS.filter((k) => VEHICLES[k].seats > 10)];
      assert.deepEqual(seen, order.map((k) => [k, VEHICLES[k].name]));
      await page.context().close();
    });
    await check(`${engine} ${width}: the three coach sizes show Email us and WhatsApp us with their prefilled messages, the Mini coach photo loads, the Coach buses chip scrolls to them, and an FAQ answer opens and closes`, async () => {
      const page = await open(browser, width);
      await page.locator("#coach-buses").scrollIntoViewIfNeeded();
      const rows = await page.$$eval("#coach-sizes > li", (lis) => lis.map((li) => ({ id: li.id, links: [...li.querySelectorAll("a")].map((a) => ({ text: a.childNodes[1].textContent, href: a.href, shown: a.checkVisibility() })) })));
      assert.deepEqual(rows.map((r) => r.id), COACHES.map((c) => c.id));
      rows.forEach((r, i) => {
        assert.deepEqual(r.links.map((l) => [l.text, l.shown]), [["Email us", true], ["WhatsApp us", true]]);
        assert.equal(new URL(r.links[0].href).searchParams.get("body"), coachMessage(COACHES[i]));
        assert.equal(new URL(r.links[1].href).searchParams.get("text"), coachMessage(COACHES[i]));
      });
      const photo = await page.$eval("#coach-buses figure img", async (img) => {
        img.loading = "eager";
        await img.decode().catch(() => {});
        const r = img.getBoundingClientRect();
        return { loaded: img.naturalWidth > 0 && r.height > 60, w: Math.round(r.width), natural: img.naturalWidth, dpr: devicePixelRatio };
      });
      assert.ok(photo.loaded, "the Mini coach photo did not load");
      assert.ok(photo.w <= 260 && photo.w >= 200, `the Mini coach photo is drawn ${photo.w} px wide`);
      assert.ok(photo.natural >= photo.w * Math.min(photo.dpr, 1.5), `the Mini coach photo is upscaled: ${JSON.stringify(photo)}`);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.click('.jumps a[href="#coach-buses"]');
      await page.waitForFunction(() => { const t = document.getElementById("h-coach-buses").getBoundingClientRect().top; return t >= 0 && t < innerHeight / 2; });
      const q = page.locator("main details.acc").first();
      await q.locator("summary").scrollIntoViewIfNeeded();
      await q.locator("summary").click();
      assert.equal(await q.evaluate((d) => d.open && d.querySelector(".acc__body").checkVisibility()), true);
      await q.locator("summary").click();
      assert.equal(await q.evaluate((d) => d.open), false);
      assert.deepEqual(page.errors, []);
      await page.context().close();
    });
  }
  await check(`${engine} 1440: hovering a coach size row does not style it like a link, since only its buttons are links`, async () => {
    const page = await open(browser, 1440);
    const row = page.locator("#coach-mini");
    await row.scrollIntoViewIfNeeded();
    const look = () => row.evaluate((li) => [getComputedStyle(li).backgroundColor, getComputedStyle(li.querySelector(".ledger__name")).color, getComputedStyle(li.querySelector(".ledger__name")).textDecorationLine, getComputedStyle(li).cursor]);
    const before = await look();
    await row.locator(".ledger__name").hover();
    await page.waitForTimeout(400);
    assert.deepEqual(await look(), before);
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });
  await check(`${engine} 390: each Sprinter's See rates link opens the rates page at that Sprinter's airport rates`, async () => {
    for (const key of SPRINTERS) {
      const page = await open(browser, 390);
      const link = page.locator(`#${key} a.lnk`);
      await link.scrollIntoViewIfNeeded();
      const href = await link.getAttribute("href");
      assert.equal(href, `/rates#sprinter-airport-${key.replace(/^sprinter-/, "")}`);
      await Promise.all([page.waitForURL((u) => u.pathname === "/rates"), link.click()]);
      const id = href.split("#")[1];
      await page.waitForFunction((i) => { const el = document.getElementById(i); return !!el && el.getBoundingClientRect().bottom > 0 && el.getBoundingClientRect().top < innerHeight; }, id);
      assert.deepEqual(page.errors, [], key);
      await page.context().close();
    }
  });
  for (const width of [390, 1440]) {
    await check(`${engine} ${width}: each Sprinter's Book button opens the booking form with that Sprinter chosen`, async () => {
      for (const key of SPRINTERS) {
        const page = await open(browser, width);
        const book = page.locator(`#${key} a.btn`);
        await book.scrollIntoViewIfNeeded();
        const url = new URL(await book.getAttribute("href"), G.base);
        assert.deepEqual([url.pathname, url.searchParams.get("class"), url.searchParams.get("sprinter")], ["/book", "sprinter", key]);
        await Promise.all([page.waitForURL((u) => u.pathname === "/book"), book.click()]);
        await page.waitForFunction((k) => document.getElementById("bk-sprinter")?.value === k, key);
        const card = await page.$eval(`[name=class][data-v="${key}"]`, (r) => [r.value, r.closest("form").id]);
        assert.deepEqual([await page.inputValue("#bk-sprinter"), card], [key, ["sprinter", "book-form"]], key);
        assert.deepEqual(page.errors, [], key);
        await page.context().close();
      }
    });
  }
  await browser.close();
}

G.child.kill();
if (failures) {
  console.error(`\n${failures} sprinters page browser test(s) failed`);
  process.exit(1);
}
console.log("\nAll sprinters page browser tests passed");
process.exit(0);
