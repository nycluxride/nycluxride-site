import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const ENV_KEYS = ["BOOK_MOCK", "PAYMENTS_ENABLED", "PAY_BLACKOUT_DATES", "STRIPE_SECRET_KEY", "VERCEL_ENV", "GOOGLE_MOCK", "FLIGHT_MOCK", "MAP_MOCK", "GOOGLE_MAPS_JS", "GOOGLE_MAPS_SERVER_KEY", "GOOGLE_MAPS_BROWSER_KEY", "GOOGLE_MAPS_SIGNING_SECRET", "PRICES_LIVE", "DISCOUNT_CODES"];
const DATE = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + 5 * 864e5));
const SHOTS = process.env.SHOTS_DIR || "";
const SKIPPED = (process.env.SKIP_ENGINES || "").split(/[\s,]+/);
const TYPED = "67 Tower Road, West Harrison, NY 10604";
const NAMED = "67 Tower Road, Westchester County Airport, West Harrison, NY";
const NEWARK = "15 Brewster Road, Newark Liberty International Airport, Newark, NJ";
const TOWN = "Pelham, NY 10803";
const HOUSE = "38 Wolfe Lane, West Harrison, NY 10604";
const ME = { name: "Ana Lopez", email: "ana.lopez@example.com", phone: "+1 212 555 0100" };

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
const ONLY = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
async function check(name, fn) {
  if (ONLY && !ONLY.test(name)) return;
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    console.error(`  FAIL ${name}\n       ${String(err.message).split("\n").slice(0, 12).join("\n       ")}`);
  }
}

async function open(browser, path, viewport) {
  const ctx = await browser.newContext({ viewport, reducedMotion: "reduce" });
  await ctx.route((u) => !u.href.startsWith(G.base), (route) => route.fulfill({ status: 204, body: "" }));
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/Failed to (load resource|preconnect)/.test(m.text()) && page.errors.push(m.text()));
  await page.goto(`${G.base}${path}`, { waitUntil: "load" });
  return { ctx, page };
}

const path = (from) => `/book?trip-type=one&pickup=${encodeURIComponent(from)}&dropoff=${encodeURIComponent(TOWN)}&date=${DATE}&time=12:40`;
const ends = (page) => page.evaluate(() => ["from", "from-id"].map((id) => document.getElementById(`bk-${id}`).value));
const settled = (page) => page.waitForFunction(() => !document.getElementById("price-total").getAttribute("aria-busy") && !document.getElementById("bk-wait").textContent.startsWith("Finding") && !document.querySelector(".bk-card__price .bk-sk"));
async function pick(page, text, end = "from") {
  await page.fill(`#bk-${end}`, "");
  await page.click(`#bk-${end}`);
  await page.keyboard.type(text);
  await page.locator(`#bk-${end}-list [role=option][data-kind=google]`).first().click();
  await page.waitForFunction((k) => document.getElementById(`bk-${k}-ticket`).value, end);
}
async function cards(page) {
  await page.click("#bk-view");
  await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "options" && /\d/.test(document.getElementById("bk-p-suv").textContent));
  await settled(page);
  return page.evaluate(() => Object.fromEntries(["sedan", "suv", "premium", "vip", "first", "electric"].map((cls) => [cls, document.getElementById(`bk-p-${cls}`).textContent.trim()])));
}
async function details(page) {
  if (await page.isVisible("#bk-sx")) await page.click("#bk-sx");
  await page.waitForFunction(() => !document.getElementById("price").hidden && /\d/.test((document.getElementById("price-total").firstChild || {}).textContent));
  await page.click("#bk-next");
  await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
}
const snap = async (page, name) => {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${name}.png`), animations: "disabled" });
};

for (const [engine, kind] of [["chromium", chromium], ["webkit", webkit]]) {
  if (SKIPPED.includes(engine)) continue;
  const browser = await kind.launch();
  for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    const at = `${engine} at ${viewport.width}`;
    let list = null;

    await check(`GB1 ${at}: a private terminal's address picked from the list gains Westchester County Airport in the pickup field, and every car costs what the airport picked from the list costs, the VIP First Class SUV $400`, async () => {
      const airport = await open(browser, path("Westchester County Airport"), viewport);
      assert.equal((await ends(airport.page))[1], "hpn");
      list = await cards(airport.page);
      await airport.ctx.close();
      assert.match(list.vip, /\$400/);
      const { ctx, page } = await open(browser, path("Westchester County Airport"), viewport);
      await pick(page, "67 Tower Road");
      await page.waitForFunction((text) => document.getElementById("bk-from").value === text, NAMED);
      assert.deepEqual(await ends(page), [NAMED, ""]);
      await page.locator("#bk-flight").waitFor();
      await snap(page, `gb1-search-${engine}-${viewport.width}`);
      assert.deepEqual(await cards(page), list);
      await snap(page, `gb1-cards-${engine}-${viewport.width}`);
      await details(page);
      assert.ok(await page.isVisible("#bk-dflight"), "the flight field of an airport pickup");
      assert.ok((await page.evaluate(() => document.getElementById("bk-check-route").textContent)).includes(NAMED));
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
      assert.deepEqual(page.errors, []);
      await ctx.close();
    });

    await check(`GB2 ${at}: the same address typed with its ZIP code says Westchester County Airport under the field and costs the same`, async () => {
      const { ctx, page } = await open(browser, path("Westchester County Airport"), viewport);
      await page.fill("#bk-from", "");
      await page.click("#bk-from");
      await page.keyboard.type(TYPED);
      await page.locator("#bk-from-list [role=option][data-kind=typed]").filter({ hasText: "Westchester County Airport" }).click();
      await page.waitForFunction(() => document.getElementById("bk-from-area").textContent === "Westchester County Airport");
      assert.deepEqual(await ends(page), [TYPED, ""]);
      await snap(page, `gb2-typed-${engine}-${viewport.width}`);
      assert.deepEqual(await cards(page), list);
      assert.deepEqual(page.errors, []);
      await ctx.close();
    });

    await check(`GB3 ${at}: a picked address away from the airports keeps its words`, async () => {
      const { ctx, page } = await open(browser, path("Westchester County Airport"), viewport);
      await pick(page, "277 Bedford", "to");
      await settled(page);
      assert.equal(await page.inputValue("#bk-to"), "277 Bedford Avenue, Brooklyn, NY");
      assert.deepEqual(page.errors, []);
      await ctx.close();
    });

    await check(`GB5 ${at}: a private terminal at Newark picked from the list gains the airport's name and costs what Newark from the list costs`, async () => {
      const airport = await open(browser, path("Newark Airport"), viewport);
      assert.equal((await ends(airport.page))[1], "ewr");
      const newark = await cards(airport.page);
      await airport.ctx.close();
      const { ctx, page } = await open(browser, path("Newark Airport"), viewport);
      await pick(page, "15 Brewster Road");
      await page.waitForFunction((text) => document.getElementById("bk-from").value === text, NEWARK);
      assert.deepEqual(await ends(page), [NEWARK, ""]);
      assert.deepEqual(await cards(page), newark);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
      await snap(page, `gb5-cards-${engine}-${viewport.width}`);
      assert.deepEqual(page.errors, []);
      await ctx.close();
    });

    await check(`GB8 ${at}: the arrow of the trip summary keeps its 4 px from a name that ends in a bracket, John F. Kennedy (JFK) and the four other airports, as from any other name, also at 320 px`, async () => {
      for (const name of ["John F. Kennedy (JFK)", "LaGuardia (LGA)", "Newark Liberty (EWR)", "Teterboro (TEB)", "Westchester County (HPN)", "John F. Kennedy (JFK), Terminal 4"]) {
        const { ctx, page } = await open(browser, path(name), viewport);
        await page.click("#bk-view");
        await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "options" && document.querySelector("#bk-sum .bk-chip .bk-nb"));
        for (const width of viewport.width === 390 ? [390, 320] : [viewport.width]) {
          await page.setViewportSize({ ...viewport, width });
          const [text, gap] = await page.evaluate(() => {
            const box = document.querySelector("#bk-sum .bk-chip .bk-nb"), range = document.createRange(), arrow = box.nextElementSibling;
            range.selectNodeContents(box);
            const end = [...range.getClientRects()].at(-1), a = arrow.getBoundingClientRect();
            return [box.textContent, a.top > end.bottom ? null : a.left - end.right];
          });
          assert.ok(text.startsWith(name.split(" (")[0].split(",")[0]), text);
          assert.ok(gap === null ? width === 320 : gap >= 3 && gap <= 5, `${text} at ${width}: ${gap} px`);
        }
        assert.deepEqual(page.errors, []);
        await ctx.close();
      }
    });

    await check(`GB6 ${at}: a typed private terminal reads like a picked one in the trip summary: the airport follows the street in the chip, the route, the check of the last step and the WhatsApp message from the first frame of the vehicle step, also after a reload, from a link, from the home page and as the return pickup, with the typed words left in the field and nothing for a house next door`, async () => {
      const WITH = "67 Tower Road, Westchester County Airport, West Harrison, NY 10604", CHIP = "67 Tower Road, Westchester County Airport";
      const read = (page) => page.evaluate(() => {
        const t = (e) => (e ? e.textContent.replace(/\s+/g, " ").trim() : "");
        return { chip: t(document.querySelector("#bk-sum .bk-chip .bk-nb")), route: t(document.querySelector("#bk-route .bk-route__p")), check: t(document.querySelector("#bk-check-route .bk-route__p")), field: document.getElementById("bk-from").value };
      });
      const watch = (page) => page.addInitScript(() => {
        window.__seen = new Set();
        const f = () => {
          const form = document.getElementById("book-form"), chip = document.querySelector("#bk-sum .bk-chip .bk-nb"), route = document.querySelector("#bk-route:not([hidden]) .bk-route__p");
          if (form && form.dataset.step === "options") for (const e of [chip, route]) if (e) window.__seen.add(e.textContent.replace(/\s+/g, " ").trim());
          requestAnimationFrame(f);
        };
        requestAnimationFrame(f);
      });
      const write = async (page, id = "from") => {
        await page.fill(`#bk-${id}`, "");
        await page.click(`#bk-${id}`);
        await page.keyboard.type(TYPED);
        await page.locator(`#bk-${id}-list [role=option][data-kind=typed]`).filter({ hasText: "Westchester County Airport" }).click();
      };
      {
        const { ctx, page } = await open(browser, "/robots.txt", viewport);
        await watch(page);
        await page.goto(`${G.base}${path("Westchester County Airport")}`, { waitUntil: "load" });
        await write(page);
        await cards(page);
        const seen = { chip: CHIP, route: WITH, check: "", field: TYPED };
        assert.deepEqual({ ...(await read(page)), check: "" }, seen);
        assert.deepEqual(await page.evaluate(() => [...window.__seen].sort()), [CHIP, WITH], "from the first frame");
        await snap(page, `gb6-summary-${engine}-${viewport.width}`);
        await page.reload({ waitUntil: "load" });
        await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "options" && /\d/.test(document.getElementById("bk-p-suv").textContent));
        await settled(page);
        assert.deepEqual({ ...(await read(page)), check: "" }, seen, "after a reload");
        await details(page);
        assert.equal((await read(page)).check, WITH);
        assert.match(decodeURIComponent(await page.evaluate(() => { xl(); return document.getElementById("q-wa").href; })), /Pickup: 67 Tower Road, Westchester County Airport, West Harrison, NY 10604/);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
        assert.deepEqual(page.errors, []);
        await ctx.close();
      }
      for (const [typed, chip, whole] of [[TYPED, CHIP, WITH], ["101 Charles A Lindbergh Drive, Teterboro, NJ 07608", "101 Charles A Lindbergh Drive, Teterboro Airport", "101 Charles A Lindbergh Drive, Teterboro Airport, Teterboro, NJ 07608"]]) {
        const { ctx, page } = await open(browser, "/robots.txt", viewport);
        await watch(page);
        await page.goto(`${G.base}${path(typed)}`, { waitUntil: "load" });
        await cards(page);
        assert.deepEqual(await page.evaluate(() => [...window.__seen]), [chip], "from a link, from the first frame");
        await details(page);
        assert.deepEqual({ ...(await read(page)), route: "" }, { chip, route: "", check: whole, field: typed }, "from a link, where nobody typed");
        assert.deepEqual(page.errors, []);
        await ctx.close();
      }
      {
        const { ctx, page } = await open(browser, "/", viewport);
        await watch(page);
        await write(page);
        await page.fill("#bk-to", TOWN);
        await page.evaluate((day) => { for (const [id, v] of [["bk-date", day], ["bk-time", "12:40"]]) { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event("change", { bubbles: true })); } }, DATE);
        await page.click("#bk-view");
        await page.waitForURL(/\/book#options$/);
        await page.waitForFunction(() => /\d/.test((document.getElementById("bk-p-suv") || {}).textContent));
        await settled(page);
        assert.deepEqual({ ...(await read(page)), check: "" }, { chip: CHIP, route: WITH, check: "", field: TYPED }, "from the home page");
        assert.deepEqual(await page.evaluate(() => [...window.__seen].sort()), [CHIP, WITH], "from the home page, from the first frame");
        assert.deepEqual(page.errors, []);
        await ctx.close();
      }
      {
        const { ctx, page } = await open(browser, path("1535 Broadway, New York, NY 10036"), viewport);
        await page.click('label[for="bk-return"]');
        await page.click("#bk-ret-edit");
        await write(page, "rfrom");
        await cards(page);
        assert.match(await page.evaluate(() => document.querySelector("#bk-sum .bk-chip:last-of-type").textContent), /, 67 Tower Road, Westchester County Airport to 1535 Broadway, New York$/, "the return pickup");
        assert.deepEqual([await page.inputValue("#bk-rfrom"), page.errors], [TYPED, []]);
        await ctx.close();
      }
      {
        const { ctx, page } = await open(browser, path(HOUSE), viewport);
        await cards(page);
        await details(page);
        assert.deepEqual({ ...(await read(page)), route: "" }, { chip: HOUSE.split(", ").slice(0, 2).join(", "), route: "", check: HOUSE, field: HOUSE }, "a house next door keeps its words");
        await page.click("#bk-back");
        await page.click("#bk-edit");
        await page.fill("#bk-from", "constructor");
        await page.fill("#bk-to", TOWN);
        await page.waitForTimeout(700);
        assert.deepEqual(page.errors, []);
        await ctx.close();
      }
    });

    await check(`GB7 ${at}: a private terminal typed by its name has the airport in the chip too, from the first frame when it was typed and with the price when it came with a link, and the WhatsApp message written before the price names the airport once and keeps the area of any other typed address`, async () => {
      const NAME = "Million Air, White Plains, NY 10604", CHIP = "Million Air, Westchester County Airport", WHOLE = "Million Air, Westchester County Airport, White Plains, NY 10604", COURT = "100 Court St, Brooklyn, NY 11201";
      const read = (page) => page.evaluate(() => {
        const t = (e) => (e ? e.textContent.replace(/\s+/g, " ").trim() : "");
        return [t(document.querySelector("#bk-sum .bk-chip .bk-nb")), t(document.querySelector("#bk-route .bk-route__p")), document.getElementById("bk-from").value];
      });
      const message = (page) => page.evaluate(() => { const a = [...document.querySelectorAll('a[href*="wa.me"][href*="text="]')].map((e) => /^(?:Pickup|Drop-off): .*$/gm[Symbol.match](decodeURIComponent(e.href.split("text=")[1]))); return a.find((x) => x) || []; });
      const type = async (page, id, text, area) => {
        await page.fill(`#bk-${id}`, "");
        await page.click(`#bk-${id}`);
        await page.keyboard.type(text);
        await page.waitForFunction(([k, want, zone]) => C[k].ty && C[k].ty.t === want && C[k].ty.area === zone, [id, text, area]);
        await page.keyboard.press("Escape");
        await page.evaluate(() => document.activeElement.blur());
        await page.waitForTimeout(450);
      };
      const { ctx, page } = await open(browser, path("Westchester County Airport"), viewport);
      for (const [text, whole] of [[NAME, WHOLE], [TYPED, "67 Tower Road, Westchester County Airport, West Harrison, NY 10604"], ["67 tower rd, westchester county airport, west harrison, ny 10604", "67 tower rd, westchester county airport, west harrison, ny 10604"]]) {
        await type(page, "from", text, "Westchester County Airport");
        assert.equal((await message(page))[0], `Pickup: ${whole}`, "before the price");
      }
      await type(page, "to", COURT, "Brooklyn");
      assert.equal((await message(page))[1], `Drop-off: ${COURT} (Brooklyn)`);
      await type(page, "from", NAME, "Westchester County Airport");
      await page.evaluate(() => { window.__chips = new Set(); const f = () => { const c = document.querySelector("#bk-sum .bk-chip .bk-nb"); if (document.getElementById("book-form").dataset.step === "options" && c) window.__chips.add(c.textContent); requestAnimationFrame(f); }; f(); });
      await cards(page);
      assert.deepEqual([await read(page), await page.evaluate(() => [...window.__chips])], [[CHIP, WHOLE, NAME], [CHIP]], "from the first frame");
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
      await snap(page, `gb7-name-${engine}-${viewport.width}`);
      assert.deepEqual(page.errors, []);
      await ctx.close();
      const link = await open(browser, path(NAME), viewport);
      await cards(link.page);
      await details(link.page);
      assert.deepEqual([(await read(link.page))[0], await link.page.evaluate(() => document.querySelector("#bk-check-route .bk-route__p").textContent.replace(/\s+/g, " ").trim()), await link.page.inputValue("#bk-from")], [CHIP, WHOLE, NAME], "from a link");
      assert.deepEqual(link.page.errors, []);
      await link.ctx.close();
    });

    await check(`GB4 ${at}: paid, the confirmation page shows the pickup with the airport's name`, async () => {
      const { ctx, page } = await open(browser, path("Westchester County Airport"), viewport);
      await pick(page, "67 Tower Road");
      await cards(page);
      await details(page);
      await page.fill("#bk-name", ME.name);
      await page.fill("#bk-email", ME.email);
      await page.fill("#bk-phone", ME.phone);
      await page.click("#bk-submit");
      await page.waitForSelector("#bk-tipd[open]");
      await page.check("#bk-t-0");
      await Promise.all([page.waitForURL(/\/booking-confirmed/), page.click("#bk-tipd-go")]);
      await page.waitForFunction((text) => [...document.querySelectorAll("main *")].some((el) => el.checkVisibility() && el.textContent.replace(/\s+/g, " ").trim() === text), NAMED);
      await snap(page, `gb4-confirmed-${engine}-${viewport.width}`);
      assert.deepEqual(page.errors, []);
      await ctx.close();
    });
  }
  await browser.close();
}

if (failures) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log("\nAll airport grounds browser checks passed");
process.exit(0);
