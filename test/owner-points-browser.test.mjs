import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import assert from "node:assert/strict";
import { chromium, webkit, firefox } from "playwright";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const { TIP_SHARE, MAIL } = await import(pathToFileURL(join(ROOT, "api", "_copy.mjs")).href);
const ENV_KEYS = ["BOOK_MOCK", "PAYMENTS_ENABLED", "PAY_BLACKOUT_DATES", "STRIPE_SECRET_KEY", "VERCEL_ENV", "GOOGLE_MOCK", "FLIGHT_MOCK", "MAP_MOCK", "GOOGLE_MAPS_JS", "GOOGLE_MAPS_SERVER_KEY", "GOOGLE_MAPS_BROWSER_KEY", "GOOGLE_MAPS_SIGNING_SECRET"];
const DATE = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + 3 * 864e5));
const TRIP = { action: "options", trip_type: "one", from_text: "John F. Kennedy (JFK), Terminal 4", from_id: "jfk-t4", to_text: "350 5th Ave, New York, NY 10118", date: DATE, time: "12:40", passengers: "2" };
const LUGGAGE = "We accommodate and help with extra luggage.";
const NOTE = `Too many bags for this car. ${LUGGAGE} Choose a bigger car.`;
const NONE = `Too many bags for any of our cars. ${LUGGAGE} Send us the trip.`;
const FIVE = ["Low fares", `Tips optional, ${TIP_SHARE.short}`, "Child seats", "Pets welcome", "Extra luggage welcome"];
const ME = { name: "Ana Lopez", email: "ana.lopez@example.com", phone: "+1 212 555 0100" };

const freePort = () => new Promise((ok) => { const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => ok(port)); }); });
async function serve(env) {
  const port = await freePort();
  const clean = { ...process.env };
  for (const k of ENV_KEYS) delete clean[k];
  const child = spawn(process.execPath, [join(ROOT, "scripts", "serve.mjs"), String(port)], { cwd: ROOT, env: { ...clean, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 200; i++) {
    try {
      if ((await fetch(`${base}/robots.txt`)).ok) return { base, child };
    } catch {}
    await new Promise((r) => setTimeout(r, 50));
  }
  child.kill();
  throw new Error("dev server did not start");
}
const P = await serve({ BOOK_MOCK: "true", PAYMENTS_ENABLED: "true" });
process.on("exit", () => P.child.kill());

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

const quiet = async (page) => {
  await page.waitForTimeout(400);
  await page.waitForFunction(() => !document.getElementById("price-total").getAttribute("aria-busy") && !document.getElementById("bk-wait").textContent.startsWith("Finding") && !document.querySelector(".bk-card__price .bk-sk"));
};
async function open(ctx, path) {
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  await page.goto(`${P.base}${path}`, { waitUntil: "load" });
  return page;
}
async function options(ctx) {
  const page = await open(ctx, `/book?${new URLSearchParams(TRIP)}`);
  await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "options" && /\$/.test(document.getElementById("bk-p-suv").textContent));
  await quiet(page);
  return page;
}
async function bags(page, large, small) {
  if (!(await page.evaluate(() => document.getElementById("bk-xr-bags-d").open))) await page.click("#bk-xr-bags-b");
  for (const [k, n] of [["large", large], ["small", small]])
    for (let i = 0; i < 30 && +(await page.inputValue(`#bk-bags-${k}`)) !== n; i++) await page.click(`[aria-label="${+(await page.inputValue(`#bk-bags-${k}`)) < n ? "More" : "Fewer"} ${k} suitcases"]`);
  await page.waitForTimeout(300);
}
async function closeBags(page) {
  if (await page.isVisible("#bk-xr-bags-d .bk-xr__done")) await page.click("#bk-xr-bags-d .bk-xr__done");
  else await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.getElementById("bk-xr-bags-d").open);
}
const shown = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); return !!e && e.checkVisibility() && e.getBoundingClientRect().height > 0; }, sel);
const luggageShown = (page) => page.evaluate((l) => { let n = 0; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); while (w.nextNode()) { const t = w.currentNode, e = t.parentElement, b = e.getBoundingClientRect(); if (t.data.includes(l) && e.checkVisibility() && b.width > 1 && b.height > 1) n += t.data.split(l).length - 1; } return n; }, LUGGAGE);

for (const [engine, type] of [["chromium", chromium], ["webkit", webkit], ["firefox", firefox]]) {
  let browser;
  try {
    browser = await type.launch();
  } catch (e) {
    console.log(`  ..   ${engine} not run: ${e.message.split("\n")[0]}`);
    continue;
  }
  for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    const at = `${engine} ${viewport.width}`;
    const ctx = await browser.newContext({ viewport, reducedMotion: "reduce" });
    await ctx.route((url) => !url.href.startsWith(P.base), (route) => route.fulfill({ status: 204, body: "" }));

    await check(`${at}: the homepage trust section shows the five points under the four items, ${viewport.width < 600 ? "one per line" : "in one row"}, inside the card`, async () => {
      const page = await open(ctx, "/");
      await page.locator("ul.trust__more").scrollIntoViewIfNeeded();
      const r = await page.evaluate(() => {
        const list = document.querySelector("section.trust > ul.trust__more"), card = list.parentElement.getBoundingClientRect(), four = document.querySelector("ul.trust__list").getBoundingClientRect();
        const items = [...list.children].map((li) => { const b = li.getBoundingClientRect(); return { text: li.textContent.trim(), top: Math.round(b.top), left: b.left, right: b.right, icon: Math.round(li.querySelector("svg").getBoundingClientRect().width) }; });
        return { items, inside: items.every((i) => i.left >= card.left && i.right <= card.right), below: list.getBoundingClientRect().top >= four.bottom, scroll: document.documentElement.scrollWidth - innerWidth };
      });
      assert.deepEqual(r.items.map((i) => i.text), FIVE);
      assert.ok(r.inside && r.below && r.scroll <= 0, JSON.stringify(r));
      assert.ok(r.items.every((i) => i.icon === 16), "16 px check icons");
      const tops = new Set(r.items.map((i) => i.top));
      assert.equal(tops.size, viewport.width < 600 ? 5 : 1, JSON.stringify(r.items));
      assert.deepEqual(page.errors, []);
      await page.close();
    });

    await check(`${at}: the hero's third promise says Tips optional, ${TIP_SHARE.short} on the first screen, with Book your ride still on it`, async () => {
      const page = await open(ctx, "/");
      const r = await page.evaluate(() => {
        const li = document.querySelectorAll("main > section.hero > ul.hero__promise > li")[2], b = li.getBoundingClientRect(), v = document.getElementById("bk-view").getBoundingClientRect();
        return { text: li.textContent, top: b.top, bottom: b.bottom, view: v.bottom, h: innerHeight, scroll: document.documentElement.scrollWidth - innerWidth, icon: Math.round(li.querySelector("svg").getBoundingClientRect().width) > 0 };
      });
      assert.equal(r.text, FIVE[1]);
      assert.ok(r.top >= 0 && r.bottom <= r.h && r.view <= r.h && r.scroll <= 0 && r.icon, JSON.stringify(r));
      assert.deepEqual(page.errors, []);
      await page.close();
    });

    const page = await options(ctx);
    await check(`${at}: bags that fit show the hint with ${LUGGAGE}, bags that do not show the note with it and the hint drops its copy, and the note stays under the cars once the sheet closes`, async () => {
      await bags(page, 2, 1);
      assert.deepEqual([await shown(page, "#bk-bags-h .bk-lug"), await shown(page, "#bk-bagfit")], [true, false]);
      await closeBags(page);
      await page.click('label[for="bk-c-sedan"]');
      await quiet(page);
      await bags(page, 3, 1);
      assert.deepEqual([await shown(page, "#bk-bagfit"), await page.textContent("#bk-bagfit"), await shown(page, "#bk-bags-h .bk-lug"), await page.evaluate(() => document.getElementById("bk-xr-bags-d").contains(document.getElementById("bk-bagfit")))], [true, NOTE, false, true]);
      await closeBags(page);
      assert.deepEqual([await shown(page, "#bk-bagfit"), await page.evaluate(() => document.getElementById("bk-xr-bags-d").contains(document.getElementById("bk-bagfit")))], [true, false]);
      assert.deepEqual([await shown(page, "#q-too-many-bags"), (await page.textContent("#q-too-many-bags p")).trim(), await luggageShown(page)], [true, "Choose a bigger car to see its price and book online.", 1], "the request block under the note does not repeat the luggage line");
      await bags(page, 11, 2);
      assert.deepEqual([await page.textContent("#bk-bagfit"), await luggageShown(page)], [NONE, 1], "no car fits: the sheet says it once");
      await closeBags(page);
      assert.equal(await luggageShown(page), 1, "no car fits: the page says it once");
      await bags(page, 0, 0);
      await closeBags(page);
      await page.click('label[for="bk-c-suv"]');
      await quiet(page);
    });

    await check(`${at}: Book and pay online opens the tip dialog, which reads Add a tip?, then Optional, ${TIP_SHARE.form}., above the six choices, with nothing chosen`, async () => {
      await page.click("#bk-next");
      await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
      for (const [k, v] of Object.entries(ME)) await page.fill(`#bk-${k}`, v);
      await page.click("#bk-submit");
      await page.waitForSelector("#bk-tipd[open]");
      const r = await page.evaluate(() => {
        const box = (e) => e.getBoundingClientRect();
        const head = document.getElementById("bk-tipd-h"), lead = document.getElementById("bk-tipd-p"), chips = document.getElementById("bk-tip");
        return { head: head.textContent, lead: lead.textContent, order: box(head).bottom <= box(lead).top + 1 && box(lead).bottom <= box(chips).top, choices: chips.querySelectorAll("input").length, checked: [...document.querySelectorAll("[name=tip]:checked")].map((x) => x.value), visible: lead.checkVisibility() };
      });
      assert.deepEqual(r, { head: "Add a tip?", lead: `Optional, ${TIP_SHARE.form}.`, order: true, choices: 6, checked: [], visible: true });
    });

    await check(`${at}: with 15% the tip dialog shows no dollar figure on the choice and the total with the tip, and the price box names the line Tip (15%) with its amount and shows ${TIP_SHARE.form} under it, and no other line gets a note`, async () => {
      const cents = (t) => Math.round(Number(t.replace(/[^\d.]/g, "")) * 100);
      const ride = await page.evaluate(() => document.getElementById("price-total").firstChild.textContent);
      await page.check("#bk-t-15");
      const [label, total] = await page.evaluate(() => [document.querySelector('label[for="bk-t-15"]').textContent, document.getElementById("bk-tipd-t").textContent.replace(/\s+/g, " ")]);
      const rows = await page.evaluate(() => [...document.querySelectorAll("#price-lines th")].map((th) => [th.textContent, th.dataset.sub || "", getComputedStyle(th, "::after").content, getComputedStyle(th, "::after").display, th.getBoundingClientRect().height, th.nextElementSibling.textContent]));
      const tip = rows.find((r) => r[0].startsWith("Tip"));
      const fig = tip[5];
      assert.ok(label === "15%" && /^\$\d+\.\d\d$/.test(fig) && total.startsWith("Total $") && cents(total) === cents(ride) + cents(fig), `${label} ${fig} ${total} ${ride}`);
      assert.deepEqual(tip.slice(0, 2), ["Tip (15%)", TIP_SHARE.form]);
      assert.ok(!rows.some((r) => /gratuity|chauffeur/i.test(r[0])), rows.join(" | "));
      assert.ok([`"${TIP_SHARE.form}"`, "attr(data-sub)"].includes(tip[2]) && tip[3] === "block", tip.join(" | "));
      assert.ok(tip[4] > rows[0][4] + 12, "the note takes its own line under the label");
      assert.deepEqual(rows.filter((r) => r !== tip).map((r) => [r[1], r[3]]), rows.filter((r) => r !== tip).map((r) => ["", r[3] === "none" ? "none" : r[3]]));
      assert.equal(await page.evaluate(() => document.getElementById("price-total").firstChild.textContent), total.slice(6), "the price box total is the dialog's total");
    });

    await check(`${at}: Your trip on the details step has no Tip row, and after Continue to payment with 15% the confirmation receipt names the line Tip (15%) and says ${MAIL.tip}`, async () => {
      assert.deepEqual([await page.$$eval("#bk-check-rows dt", (o) => o.some((x) => /^(Tip|Gratuity)$/.test(x.textContent))), await page.$$eval('#bk-check-rows button[data-c="gratuity"]', (b) => b.length)], [false, 0], "the tip is chosen in its dialog, not in Your trip");
      await Promise.all([page.waitForURL(/\/booking-confirmed/), page.click("#bk-tipd-go")]);
      await page.waitForSelector("#cf-receipt", { state: "visible" });
      assert.deepEqual([await shown(page, "#cf-tip"), await page.textContent("#cf-tip")], [true, MAIL.tip]);
      const lines = await page.$$eval("#cf-lines th", (t) => t.map((x) => x.textContent));
      assert.ok(lines.includes("Tip (15%)") && !lines.some((l) => /gratuity/i.test(l)), lines.join(", "));
      assert.deepEqual(page.errors, []);
    });
    await page.close();
    await ctx.close();

    const nojs = await browser.newContext({ viewport, reducedMotion: "reduce", javaScriptEnabled: false });
    await check(`${at}, without JavaScript: the form shows the six tip choices in place with nothing chosen, and the bag hint says ${LUGGAGE}`, async () => {
      const p = await open(nojs, "/book");
      assert.deepEqual([await shown(p, "#bk-tip"), await shown(p, "#bk-bags-h"), (await p.textContent("#bk-bags-h .bk-lug")).trim()], [true, true, LUGGAGE]);
      assert.deepEqual(await p.$$eval("input[name=tip]", (i) => i.map((x) => [x.required, x.checked])), Array(6).fill([true, false]));
      await p.close();
    });
    await nojs.close();
  }
  const tablet = await browser.newContext({ viewport: { width: 768, height: 1024 }, reducedMotion: "reduce" });
  await tablet.route((url) => !url.href.startsWith(P.base), (route) => route.fulfill({ status: 204, body: "" }));
  await check(`${engine} 600 to 1000: the five points wrap three and two, never one alone, and the tip promise shows on the first screen at 768x1024`, async () => {
    const page = await open(tablet, "/");
    const first = await page.evaluate(() => { const b = document.querySelectorAll(".hero__promise > li")[2].getBoundingClientRect(); return [b.top >= 0 && b.bottom <= innerHeight, document.getElementById("bk-view").getBoundingClientRect().bottom <= innerHeight]; });
    assert.deepEqual(first, [true, true]);
    for (const width of [600, 700, 768, 820, 900, 1000]) {
      await page.setViewportSize({ width, height: 1024 });
      const rows = await page.evaluate(() => { const m = new Map(); for (const li of document.querySelectorAll(".trust__more > li")) { const t = Math.round(li.getBoundingClientRect().top); m.set(t, (m.get(t) || 0) + 1); } return [...m.values()]; });
      assert.deepEqual(rows, [3, 2], `${width}: ${rows.join("+")}`);
    }
    assert.deepEqual(page.errors, []);
    await page.close();
  });
  await tablet.close();
  await browser.close();
}

if (failures) {
  console.error(`\n${failures} owner points browser test(s) failed`);
  process.exit(1);
}
console.log("\nAll owner points browser tests passed");
process.exit(0);
