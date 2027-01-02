import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const { VEHICLES } = await import(pathToFileURL(join(ROOT, "api", "_rates.mjs")).href);
const ENV_KEYS = ["BOOK_MOCK", "PAYMENTS_ENABLED", "DISCOUNT_CODES", "CODES_MOCK", "STRIPE_SECRET_KEY", "VERCEL_ENV", "GOOGLE_MOCK", "FLIGHT_MOCK", "MAP_MOCK", "PRICES_LIVE", "GOOGLE_MAPS_JS", "GOOGLE_MAPS_SERVER_KEY", "GOOGLE_MAPS_BROWSER_KEY", "GOOGLE_MAPS_SIGNING_SECRET", "SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY"];
const SHOTS = process.env.SHOTS || "";
const nyDate = (days) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + days * 864e5));
const VANS = Object.keys(VEHICLES).filter((k) => VEHICLES[k].cls === "sprinter");
const TRIP = { action: "options", trip_type: "one", from_text: "John F. Kennedy (JFK), Terminal 4", from_id: "jfk-t4", to_text: "350 5th Ave, New York, NY 10118", date: nyDate(4), time: "12:40", passengers: "2" };
const url = (extra = {}, path = "/book") => `${path}?${new URLSearchParams({ ...TRIP, ...extra })}`;
const SIZES = [[320, 568], [390, 844], [844, 390], [768, 1024], [1440, 900]];
const HOSTS = ["/book", "/", "/locations/jfk-airport", "/locations/laguardia-airport", "/locations/newark-airport", "/locations/teterboro-airport"];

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

const P = await serve({ BOOK_MOCK: "true", PAYMENTS_ENABLED: "true", GOOGLE_MOCK: "true", FLIGHT_MOCK: "true" });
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
    console.error(`  FAIL ${name}\n       ${String(err.message).split("\n").slice(0, 14).join("\n       ")}`);
  }
}

async function open(b, [width, height], path, extra = {}) {
  const ctx = await b.newContext({ reducedMotion: "reduce", locale: "en-US", timezoneId: "America/New_York", viewport: { width, height }, ...(width < 900 ? { hasTouch: true } : {}), ...extra });
  await ctx.route((u) => !u.href.startsWith(P.base), (route) => route.fulfill({ status: 204, body: "" }));
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  page.errors = [];
  page.bodies = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("request", (r) => r.url().endsWith("/api/book") && r.method() === "POST" && page.bodies.push(r.postDataJSON()));
  await page.goto(`${P.base}${path}`, { waitUntil: "load" });
  return page;
}
const settled = (page) => page.waitForFunction(() => document.getElementById("book-form").dataset.step !== "search" && !document.getElementById("price-total").getAttribute("aria-busy") && !document.getElementById("bk-wait").textContent.startsWith("Finding") && !document.querySelector(".bk-card__price .bk-sk"), null, { timeout: 15000 });
async function options(page) {
  if (await page.evaluate(() => document.getElementById("book-form").dataset.step === "search")) await page.click("#bk-view");
  await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
  await settled(page);
  await page.waitForTimeout(300);
}
const answered = (page) => page.waitForResponse((r) => r.url().endsWith("/api/book") && r.request().method() === "POST");
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const shot = async (page, name, el) => {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  if (el) await page.locator(el).scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(SHOTS, `${name}.png`) });
};
const shownCards = (page) => page.evaluate(() => [...document.querySelectorAll("#bk-cards label.bk-card")].filter((l) => l.checkVisibility() && l.getBoundingClientRect().height > 0).map((l) => [l.firstElementChild.value, l.firstElementChild.dataset.v || ""]));

const ENGINES = [["chromium", await chromium.launch()], ["webkit", await webkit.launch()]];

for (const [name, b] of ENGINES) {
  await check(`${name}: with JavaScript the five Sprinters are their own cards on the six booking forms, each radio posts class=sprinter with its key, and picking one prices that Sprinter`, async () => {
    for (const host of HOSTS) {
      const page = await open(b, [390, 844], host === "/book" ? url() : host);
      await page.waitForFunction(() => document.getElementById("book-form").classList.contains("is-js"));
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("#bk-cards [name=class]")].map((r) => [r.value, r.dataset.v || "", r.closest("label").classList.contains("bk-js-only")])), [["suv", "", false], ["premium", "", false], ["vip", "", false], ["first", "", false], ["sedan", "", false], ["electric", "", false], ...VANS.map((v) => ["sprinter", v, false])], host);
      assert.equal(await page.isVisible("#bk-sprinter-f"), false, host);
      if (host === "/book") {
        await options(page);
        assert.deepEqual(await shownCards(page), [["suv", ""], ["premium", ""], ["vip", ""], ["first", ""], ["sedan", ""], ["electric", ""], ...VANS.map((v) => ["sprinter", v])]);
        await page.locator('label[for="bk-c-sprinter-limo"]').scrollIntoViewIfNeeded();
        await Promise.all([answered(page), page.click('label[for="bk-c-sprinter-limo"]')]);
        await settled(page);
        const last = page.bodies.at(-1);
        assert.deepEqual([last.class, last.sprinter], ["sprinter", "sprinter-limo"]);
        assert.equal(await page.inputValue("#bk-sprinter"), "sprinter-limo");
        assert.match(await page.textContent("#bk-p-sprinter-limo"), /\$700\.00/);
      }
      assert.deepEqual(page.errors, [], host);
      await page.context().close();
    }
  });

  await check(`${name}: without JavaScript the five Sprinter cards show and post their own key, with no Luxury Sprinter row and no Sprinter select`, async () => {
    for (const host of HOSTS) {
      const page = await open(b, [390, 844], host, { javaScriptEnabled: false });
      assert.deepEqual((await shownCards(page)).slice(6), VANS.map((v) => [v, v]), host);
      assert.deepEqual([await page.isVisible("#bk-sprinter-f"), await page.locator("#bk-c-sprinter").count()], [false, 0], host);
      if (host === "/book") {
        await page.check("#bk-c-sprinter-white-limo", { force: true });
        const posted = await page.evaluate(() => Object.fromEntries(new FormData(document.getElementById("book-form"))));
        assert.equal(posted.class, "sprinter-white-limo");
        await shot(page, `${name}-nojs-sprinters`, 'label[for="bk-c-sprinter-white-limo"]');
      }
      await page.context().close();
    }
  });

  await check(`${name}: the three coach sizes end the car list, the Mini coach with the photo, each Quote only with Email us and WhatsApp us links that carry the trip and its size, never a price or a pick`, async () => {
    const page = await open(b, [1440, 900], url());
    await options(page);
    await page.locator("#bk-coach-mini img").scrollIntoViewIfNeeded();
    await page.waitForFunction(() => { const i = document.querySelector("#bk-coach-mini img"); return i.complete && i.naturalWidth > 0; });
    await page.evaluate(() => scrollTo(0, 0));
    const coaches = await page.evaluate(() => {
      const cards = [...document.querySelectorAll("#bk-cards label.bk-card")];
      return [...document.querySelectorAll(".bk-coach")].map((c, i, all) => {
        const img = c.querySelector("img");
        const prev = i ? all[i - 1] : cards.at(-1);
        return { id: c.id, after: prev.getBoundingClientRect().bottom <= c.getBoundingClientRect().top, text: c.innerText.replace(/\s+/g, " ").trim(), wa: decodeURIComponent(new URL(c.querySelector('a[href^="https://wa.me/"]').href).searchParams.get("text")), mail: c.querySelector('a[href^="mailto:"]').href, img: img ? img.complete && img.naturalWidth > 0 : null };
      });
    });
    assert.deepEqual(coaches.map((c) => [c.id, c.after, c.text, c.img]), [
      ["bk-coach-mini", true, "Mini coach, 24 to 35 passengers Quote only. Send us the trip. Email us about the mini coach WhatsApp us about the mini coach", true],
      ["bk-coach-standard", true, "Standard coach bus, 47 to 56 passengers Quote only. Send us the trip. Email us about the standard coach bus WhatsApp us about the standard coach bus", null],
      ["bk-coach-large", true, "Large coach bus, 55 to 60 passengers Quote only. Send us the trip. Email us about the large coach bus WhatsApp us about the large coach bus", null],
    ]);
    for (const [c, ask, name] of [[coaches[0], "mini coach", "Mini coach, 24 to 35 passengers"], [coaches[1], "standard coach bus", "Standard coach bus, 47 to 56 passengers"], [coaches[2], "large coach bus", "Large coach bus, 55 to 60 passengers"]]) {
      const lines = c.wa.split("\n");
      assert.equal(lines[0], `Hi NYC LUX RIDE, I would like a ${ask} quote for this trip.`);
      assert.ok(lines.includes(`Vehicle: ${name}`), c.wa);
      assert.ok(lines.some((l) => l.startsWith("Pickup: ") || l.startsWith("From: ")) && lines.some((l) => l.startsWith("Date: ")), c.wa);
      assert.ok(c.mail.startsWith(`mailto:info@nycluxride.com?subject=${encodeURIComponent(`${ask[0].toUpperCase()}${ask.slice(1)} quote`)}&body=${encodeURIComponent(`Hi NYC LUX RIDE, I would like a ${ask} quote`)}`), c.mail);
      assert.ok(!lines.some((l) => /^(Total shown|Gratuity|Code|Passengers): /.test(l)), c.wa);
      assert.doesNotMatch(c.wa + decodeURIComponent(c.mail), /\$\d/);
    }
    assert.match(decodeURIComponent(new URL(await page.getAttribute("#q-wa", "href")).searchParams.get("text")), /\nTotal shown: \$\d/, "the car's own request still carries its price");
    const before = await page.evaluate(() => [document.querySelector("[name=class]:checked").id, document.getElementById("price-total").textContent]);
    for (const id of ["mini", "standard", "large"]) await page.locator(`#bk-coach-${id} .bk-coach__name`).click();
    assert.deepEqual(await page.evaluate(() => [document.querySelector("[name=class]:checked").id, document.getElementById("price-total").textContent]), before, "the coach cards pick nothing");
    assert.deepEqual(page.errors, []);
    await page.context().close();
  });

  await check(`${name}: the coach links never carry a price, a gratuity, a code or the car's passenger count, one way with the Presidential Sprinter, Inside pickup and a $37 tip still chosen in the tip dialog, as after a refused payment, and by the hour with the Business SUV`, async () => {
    for (const [trip, setup] of [[{ passengers: "14" }, true], [{ trip_type: "hour", hours: "4" }, false]]) {
      const page = await open(b, [1440, 900], url(trip));
      await options(page);
      if (setup) {
        await page.locator('label[for="bk-c-sprinter-presidential"]').scrollIntoViewIfNeeded();
        await page.click('label[for="bk-c-sprinter-presidential"]');
        await page.waitForFunction(() => document.getElementById("bk-sprinter").value === "sprinter-presidential");
        await settled(page);
        await page.evaluate(() => { document.getElementById("bk-t-custom").checked = true; document.getElementById("bk-tipamt").value = "37"; });
        await page.click('label[for="bk-meet"]');
        await page.waitForTimeout(400);
        await settled(page);
      }
      const read = () => page.evaluate(() => ({ base: decodeURIComponent(new URL(document.getElementById("q-wa").href).searchParams.get("text")), coaches: [...document.querySelectorAll(".bk-coach")].map((c) => ({ wa: decodeURIComponent(new URL(c.querySelector('a[href^="https://wa.me/"]').href).searchParams.get("text")), mail: decodeURIComponent(c.querySelector('a[href^="mailto:"]').href) })) }));
      await page.waitForFunction(() => /\nTotal shown: \$\d/.test(decodeURIComponent(new URL(document.getElementById("q-wa").href).searchParams.get("text"))));
      const { base, coaches } = await read();
      assert.match(base, /\nPassengers: \d+\n/, base);
      if (setup) assert.match(base, /\nMeet and greet: Yes\nTotal shown: \$[\d,]+\.\d\d(\n|$)/, base);
      assert.doesNotMatch(base, /Gratuity/, "the car's own request carries the trip as priced, never a tip");
      assert.equal(coaches.length, 3);
      for (const c of coaches) {
        const lines = c.wa.split("\n");
        assert.ok(!lines.some((l) => /^(Total shown|Gratuity|Code|Passengers): /.test(l)), c.wa);
        assert.doesNotMatch(c.wa + c.mail, /\$\d/);
        assert.ok(lines.some((l) => /^Vehicle: (Mini coach|Standard coach bus|Large coach bus), /.test(l)) && lines.some((l) => l.startsWith("Date: ")), c.wa);
        assert.ok(c.mail.includes(lines.slice(0, 3).join("\n")), c.mail);
      }
      assert.deepEqual(page.errors, []);
      await page.context().close();
    }
  });

  await check(`${name}: at 14 passengers More passengers is aria-disabled and one hint under the stepper says For more than 14, ask for a coach below., its link moves to the Mini coach, a press on the plus at 14 reads the hint, 13 hides it, a ?passengers=30 link opens at 14 with the hint, and the hint is the same hidden paragraph on the six forms`, async () => {
    for (const size of [[390, 844], [1440, 900]]) {
      const page = await open(b, size, url({ passengers: "14" }));
      await options(page);
      const state = () => page.evaluate(() => { const s = document.querySelector("#bk-pax-f .bk-stepper"), h = document.getElementById("bk-pax-x"), r = h.getBoundingClientRect(), x = document.querySelector("#bk-party .bk-xr").getBoundingClientRect(), p = document.getElementById("bk-pax-h").getBoundingClientRect(); return { pax: document.getElementById("bk-pax").value, more: s.lastChild.getAttribute("aria-disabled"), hint: h.checkVisibility(), text: h.textContent, link: h.querySelector("a").getAttribute("href"), below: !h.checkVisibility() || (r.top >= p.bottom - 0.5 && r.bottom <= x.top + 0.5) }; });
      assert.deepEqual(await state(), { pax: "14", more: "true", hint: true, text: "For more than 14, ask for a coach below.", link: "#bk-coach-mini", below: true }, size.join("x"));
      await page.click('#bk-pax-f button[aria-label="More passengers"]', { force: true });
      await page.waitForFunction(() => document.getElementById("bk-status").textContent === "For more than 14, ask for a coach below.");
      assert.equal(await page.inputValue("#bk-pax"), "14");
      await page.click("#bk-pax-x a");
      await page.waitForFunction(() => document.activeElement && document.activeElement.id === "bk-coach-mini-mail");
      await page.waitForTimeout(400);
      assert.deepEqual(await page.evaluate(() => { const r = document.getElementById("bk-coach-mini").getBoundingClientRect(); return [location.hash, document.getElementById("book-form").dataset.step, r.top >= 0 && r.bottom <= innerHeight]; }), ["#options", "options", true], size.join("x"));
      await page.click('#bk-pax-f button[aria-label="Fewer passengers"]');
      await page.waitForFunction(() => document.getElementById("bk-pax").value === "13");
      assert.deepEqual([(await state()).more, (await state()).hint], ["false", false], size.join("x"));
      await shot(page, `${name}-pax-${size.join("x")}`, "#bk-party");
      assert.deepEqual(page.errors, []);
      await page.context().close();
    }
    for (const path of [url({ passengers: "30" }), `/book?trip-type=one&pickup=JFK&dropoff=${encodeURIComponent("350 5th Ave, New York, NY 10118")}&passengers=30`]) {
      const page = await open(b, [390, 844], path);
      if (path.includes("action=options")) await options(page);
      else await page.waitForFunction(() => document.getElementById("book-form").classList.contains("is-js"));
      assert.equal(await page.inputValue("#bk-pax"), "14", path);
      if (path.includes("action=options")) assert.equal(await page.isVisible("#bk-pax-x"), true, path);
      assert.deepEqual(page.errors, []);
      await page.context().close();
    }
    const hints = [];
    for (const host of HOSTS) {
      const page = await open(b, [390, 844], host, { javaScriptEnabled: false });
      hints.push(await page.evaluate(() => { const h = document.getElementById("bk-pax-x"); return [h.outerHTML, h.checkVisibility(), h.previousElementSibling.id]; }));
      await page.context().close();
    }
    assert.deepEqual(hints, HOSTS.map(() => ['<p class="field__hint" id="bk-pax-x" hidden="">For more than 14, <a class="lnk" href="#bk-coach-mini">ask for a coach below</a>.</p>', false, "bk-pax-h"]));
  });

  await check(`${name}: below 600 px the Mini coach photo is as tall as a car photo, its card is no taller than a Sprinter card, and its Email us and WhatsApp us start at the same left edge as the other two coach cards' buttons, side by side at 320 and 390`, async () => {
    for (const size of [[320, 568], [390, 844]]) {
      const page = await open(b, size, url());
      await options(page);
      await page.locator("#bk-coach-large").scrollIntoViewIfNeeded();
      const m = await page.evaluate(() => {
        const r = (s) => document.querySelector(s).getBoundingClientRect();
        return { photo: Math.round(r("#bk-coach-mini img").height), car: Math.round(r('label[for="bk-c-suv"] img').height), mini: r("#bk-coach-mini").height, van: r('label[for="bk-c-sprinter-white-limo"]').height, lefts: ["mini", "standard", "large"].map((k) => Math.round(r(`#bk-coach-${k}-mail`).left)), row: Math.round(r("#bk-coach-mini-mail").top) === Math.round(r("#bk-coach-mini-wa").top), photoAbove: r("#bk-coach-mini img").bottom <= r("#bk-coach-mini-mail").top + 0.5 };
      });
      assert.equal(m.photo, m.car, size.join("x"));
      assert.ok(m.mini <= m.van + 0.5, `${size.join("x")} ${JSON.stringify(m)}`);
      assert.deepEqual([new Set(m.lefts).size, m.photoAbove], [1, true], `${size.join("x")} ${JSON.stringify(m)}`);
      assert.equal(m.row, true, `${size.join("x")} ${JSON.stringify(m)}`);
      await page.context().close();
    }
  });

  await check(`${name}: on /fleet at 1440 and 1200 each Sprinter card's hourly line sits right under its bags or its last spec, while the button rows of a grid row line up`, async () => {
    for (const size of [[1440, 900], [1200, 900]]) {
      const page = await open(b, size, "/fleet");
      const cards = await page.evaluate(() => [...document.querySelectorAll("#luxury-sprinter .fleet-card")].map((c) => { const s = c.querySelector(".fleet-card__specs").getBoundingClientRect(), f = c.querySelector(".fleet-card__feats").getBoundingClientRect(), b = c.querySelector(".fleet-card__cta").getBoundingClientRect(), n = c.querySelector(".fleet-card__name").getBoundingClientRect(); return { top: Math.round(c.getBoundingClientRect().top), gap: f.top - s.bottom, cta: Math.round(b.bottom), name: Math.round(n.height) }; }));
      assert.equal(cards.length, 6);
      const gaps = cards.map((c) => Math.round(c.gap));
      assert.equal(new Set(gaps).size, 1, `${size[0]} ${JSON.stringify(cards)}`);
      for (const row of [cards.slice(0, 3), cards.slice(3)]) assert.equal(new Set(row.map((c) => c.cta)).size, 1, `${size[0]} ${JSON.stringify(row)}`);
      assert.equal(new Set(cards.map((c) => c.name)).size, 1, `${size[0]} names on one line`);
      await page.context().close();
    }
  });

  await check(`${name}: on the homepage below 375 px the services line puts Corporate Travel on its own line with no dot before it, and at 390 the three stay on one line with their dots`, async () => {
    for (const [w, lines] of [[320, 2], [359, 2], [374, 2], [390, 1]]) {
      const page = await open(b, [w, 700], "/");
      const svc = await page.evaluate(() => { const items = [...document.querySelectorAll(".hero__tags--svc > li")]; return { tops: [...new Set(items.map((li) => Math.round(li.getBoundingClientRect().top)))].length, dots: items.map((li) => getComputedStyle(li, "::before").display !== "none" && getComputedStyle(li, "::before").content !== "none") }; });
      assert.deepEqual(svc, { tops: lines, dots: [false, true, lines === 1] }, String(w));
      assert.equal(await sideways(page), 0, String(w));
      await page.context().close();
    }
  });

  await check(`${name}: a full 14-seat Sprinter with 14 small bags books online: the Presidential and the Executive Luxury Sprinter are priced, the Limo Sprinter for 14 says Too many bags for this car and the smaller ones say Seats N`, async () => {
    const page = await open(b, [390, 844], url({ passengers: "14", small_bags: "14" }));
    await options(page);
    const state = await page.evaluate((vans) => vans.map((v) => [v, document.querySelector(`label[for="bk-c-${v}"]`).classList.contains("is-small"), document.getElementById(`bk-p-${v}`).textContent.trim()]), VANS);
    for (const [v, small, price] of state) {
      if (v === "sprinter-limo") assert.deepEqual([small, price], [true, "Too many bags for this car"], v);
      else if (VEHICLES[v].seats >= 14) assert.ok(!small && /\$\d/.test(price), `${v} ${price}`);
      else assert.ok(small, v);
    }
    assert.equal(await page.isVisible("#bk-bagfit"), false);
    await page.context().close();
  });

  await check(`${name}: the homepage first screen says Extra luggage welcome with Book your ride still fully on a 390 by 844 phone, and the trust row says it again`, async () => {
    const page = await open(b, [390, 844], "/");
    const box = await page.evaluate(() => {
      const li = [...document.querySelectorAll(".hero__promise > li")].at(-1).getBoundingClientRect(), go = document.getElementById("bk-view").getBoundingClientRect();
      return { li: [li.top >= 0, li.bottom <= innerHeight], go: [go.top >= 0, go.bottom <= innerHeight], text: document.querySelector(".hero__promise > li:last-child").textContent.trim(), trust: [...document.querySelectorAll(".trust__more li")].at(-1).textContent };
    });
    assert.deepEqual(box, { li: [true, true], go: [true, true], text: "Extra luggage welcome", trust: "Extra luggage welcome" });
    await shot(page, `${name}-home-390`);
    await page.context().close();
  });

  await check(`${name}: at 320, 390, 844, 768 and 1440 wide the car list, the three coach cards, /fleet, the Teterboro banner and the homepage never scroll sideways, the coach buttons sit inside their card and every new photo loads`, async () => {
    for (const size of SIZES) {
      const page = await open(b, size, url());
      await options(page);
      await page.locator("#bk-coach-large").scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      const coach = await page.evaluate(() => {
        const inside = [...document.querySelectorAll(".bk-coach")].every((card) => { const c = card.getBoundingClientRect(); return [...card.querySelectorAll("a")].every((a) => { const r = a.getBoundingClientRect(); return r.left >= c.left - 0.5 && r.right <= c.right + 0.5 && r.bottom <= c.bottom + 0.5 && r.height >= 32; }); });
        const imgs = [...document.querySelectorAll("#bk-cards img")].filter((i) => i.closest("label, .bk-coach").getBoundingClientRect().top < innerHeight + 400 && i.closest("label, .bk-coach").getBoundingClientRect().bottom > -400);
        return { inside, loaded: imgs.every((i) => i.complete && i.naturalWidth > 0) };
      });
      assert.deepEqual(coach, { inside: true, loaded: true }, size.join("x"));
      assert.equal(await sideways(page), 0, `book ${size.join("x")}`);
      await shot(page, `${name}-coach-${size.join("x")}`);
      for (const path of ["/fleet#coach-bus", "/locations/teterboro-airport", "/"]) {
        await page.goto(`${P.base}${path}`, { waitUntil: "load" });
        assert.equal(await sideways(page), 0, `${path} ${size.join("x")}`);
        if (path.includes("teterboro")) {
          await page.waitForFunction(() => { const i = document.querySelector(".banner__photo picture img"); return i.complete && i.naturalWidth > 0; });
          assert.match(await page.evaluate(() => document.querySelector(".banner__photo picture img").currentSrc), /page-teterboro-airport-\d+\.(avif|webp)$/);
        }
      }
      assert.deepEqual(page.errors, [], size.join("x"));
      await page.context().close();
    }
  });

  await check(`${name}: /fleet shows the owner's photo on each Sprinter card, the studio photo on the new Limo Sprinter, 10 passengers, and the Coach buses entry with the three sizes, Email us and WhatsApp us`, async () => {
    const page = await open(b, [1440, 900], "/fleet");
    await page.locator("#luxury-sprinter").scrollIntoViewIfNeeded();
    for (const card of await page.locator("#luxury-sprinter .fleet-card").all()) {
      await card.scrollIntoViewIfNeeded();
      await page.waitForFunction((el) => { const i = el.querySelector("img"); return i.complete && i.naturalWidth > 0; }, await card.elementHandle());
    }
    const srcs = await page.evaluate(() => [...document.querySelectorAll("#luxury-sprinter .fleet-card img")].map((i) => i.currentSrc.replace(/^.*\/fleet\/|-\d+\.(avif|webp)$/g, "")));
    assert.deepEqual(srcs, ["sprinter-luxury-jet-street", "sprinter-limo-card", "sprinter-presidential-night", "sprinter-executive-lawn", "sprinter-limo-black-front", "sprinter-white-limo-castle"]);
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("#coach-bus a")].map((a) => a.innerText.trim())), ["Email us", "WhatsApp us"]);
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("#coach-bus ul li")].map((li) => li.innerText.trim())), ["Mini coach, 24 to 35 passengers", "Standard coach bus, 47 to 56 passengers", "Large coach bus, 55 to 60 passengers"]);
    await page.context().close();
  });
}

for (const [, b] of ENGINES) await b.close();
P.child.kill();
if (failures) {
  console.error(`\n${failures} frontend-f2-browser check(s) failed`);
  process.exit(1);
}
console.log("\nAll frontend-f2-browser checks passed");
process.exit(0);
