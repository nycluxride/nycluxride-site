import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import assert from "node:assert/strict";
import { chromium } from "playwright";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const ENV_KEYS = ["BOOK_MOCK", "PAYMENTS_ENABLED", "PAY_BLACKOUT_DATES", "STRIPE_SECRET_KEY", "VERCEL_ENV", "GOOGLE_MOCK", "FLIGHT_MOCK", "MAP_MOCK", "GOOGLE_MAPS_JS", "GOOGLE_MAPS_SERVER_KEY", "GOOGLE_MAPS_BROWSER_KEY", "GOOGLE_MAPS_SIGNING_SECRET", "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SMTP_HOST", "SMTP_USER", "SMTP_PASS"];
const DATE = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + 3 * 864e5));
const JFK_URL = `/book?trip-type=one&pickup=JFK&dropoff=${encodeURIComponent("350 5th Ave, New York, NY 10118")}&date=${DATE}&time=12:40`;
const CITY_URL = `/book?trip-type=one&pickup=${encodeURIComponent("350 5th Ave, New York, NY 10118")}&dropoff=JFK&date=${DATE}&time=12:40`;
const SHOTS = process.env.MEET_SHOTS;
const CSS = readFileSync(join(ROOT, "assets", readdirSync(join(ROOT, "assets")).find((f) => /^book\.[A-Za-z0-9_-]+\.css$/.test(f))), "utf8");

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

let failures = 0;
function check(name, fn) {
  try {
    fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    console.error(`  FAIL ${name}\n       ${String(err.message).split("\n").slice(0, 12).join("\n       ")}`);
  }
}
async function acheck(name, fn) {
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    console.error(`  FAIL ${name}\n       ${String(err.message).split("\n").slice(0, 12).join("\n       ")}`);
  }
}

check("book.css: on phones the vehicle step puts Where we meet and the sign name after the passengers and luggage card and before the cards, in the plain phone block every browser reads", () => {
  const rule = ".bk-opts>:not(#bk-cards,#bk-cards~*),#bk-meet-f,#bk-sign-f{order:-1}";
  assert.equal(CSS.split(rule).length, 2);
  const open = CSS.lastIndexOf("@media (max-width:1023px){\n", CSS.indexOf(rule));
  assert.ok(open > 0 && !CSS.slice(open, CSS.indexOf(rule)).includes("}\n@"), "the rule sits in the plain max-width:1023px block");
  assert.ok(CSS.includes(".bk-opts>:is(#bk-tip-f,#bk-meet-f){margin-top:8px}") && !CSS.includes("#bk-tip,#bk-meet-f"), "Where we meet and the tip on step 1 keep their 8 px, and the dialog's choices take no vehicle step margin");
});

check("book.css: the scripting blocks still have their fallback copies rule for rule", () => {
  const blockEnd = (s, o) => { let d = 1, j = o + 1; for (; j < s.length && d; j++) d += s[j] === "{" ? 1 : s[j] === "}" ? -1 : 0; return j; };
  const re = /@media ([^{]*\(scripting:enabled\)[^{]*)\{/g;
  const GATE = "@supports not (selector(:popover-open) and selector(:dir(ltr)))";
  let m, n = 0;
  while ((m = re.exec(CSS))) {
    n++;
    const end = blockEnd(CSS, re.lastIndex - 1);
    const body = CSS.slice(re.lastIndex, end - 1);
    const rest = m[1].replace(/\s*\(scripting:enabled\)\s*(and\s*)?/, "").replace(/\s*and\s*$/, "").trim();
    assert.ok(CSS.startsWith(`${GATE}{${rest ? `@media ${rest}{${body}}` : body}}`, end), m[1]);
    re.lastIndex = end;
  }
  assert.ok(n > 0);
});

const G = await serve({ BOOK_MOCK: "true", PAYMENTS_ENABLED: "true", GOOGLE_MOCK: "true", FLIGHT_MOCK: "true" });
process.on("exit", () => G.child.kill());
const browser = await chromium.launch();

async function open(path, width) {
  const ctx = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, reducedMotion: "reduce" });
  await ctx.route((url) => !url.href.startsWith(G.base), (route) => route.fulfill({ status: 204, body: "" }));
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  await page.goto(`${G.base}${path}`, { waitUntil: "load" });
  return page;
}
async function view(page) {
  await page.click("#bk-view");
  await page.waitForFunction(() => document.getElementById("book-form").dataset.step === "options" && /\d/.test(document.getElementById("bk-p-suv").textContent));
  await page.waitForFunction(() => !document.getElementById("price-total").getAttribute("aria-busy") && !document.querySelector(".bk-card__price .bk-sk"));
  if (await page.isVisible("#bk-sx")) await page.click("#bk-sx");
}
const tops = (page, ids) => page.evaluate((ids) => ids.map((i) => { const e = document.getElementById(i); return e && e.getClientRects().length ? Math.round(e.getBoundingClientRect().top) : null; }), ids);
const events = (page) => page.evaluate(() => [...(window.nlrDataLayer || [])].filter((a) => a[0] === "event").map((a) => [a[1], JSON.parse(JSON.stringify(a[2] || {}))]));

await acheck("390: on an airport pickup Where we meet comes after Passengers and luggage and above the first vehicle card, the sign name under it once Inside pickup is chosen, and the tip on step 1 after the cards, with the dialog's choices off the vehicle step", async () => {
  const p = await open(JFK_URL, 390);
  await view(p);
  const [party, meet, cards, form, tip] = await tops(p, ["bk-party", "bk-meet-f", "bk-cards", "bk-tip-f", "bk-tip"]);
  assert.ok(party !== null && meet !== null && party < meet && meet < cards && cards < form && tip === null, `party ${party}, meet ${meet}, cards ${cards}, tip on step 1 ${form}, dialog choices ${tip}`);
  await p.click('label[for="bk-meet"]');
  await p.waitForFunction(() => document.getElementById("bk-sign-f").getClientRects().length > 0);
  const [m2, sign, c2] = await tops(p, ["bk-meet-f", "bk-sign-f", "bk-cards"]);
  assert.ok(m2 < sign && sign < c2, `meet ${m2}, sign ${sign}, cards ${c2}`);
  const first = await p.evaluate(() => Math.round(document.querySelector("#bk-cards .bk-card").getBoundingClientRect().top - document.getElementById("bk-meet-f").getBoundingClientRect().bottom));
  assert.ok(first > 0 && first < 400, `the first card follows Where we meet, ${first} px below it`);
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
  if (SHOTS) await p.screenshot({ path: join(SHOTS, "meet-first-390.png"), fullPage: false, clip: { x: 0, y: Math.max(0, m2 - 120 + (await p.evaluate(() => scrollY))), width: 390, height: 844 } });
  assert.deepEqual(p.errors, []);
  await p.context().close();
});

await acheck("1440: the desktop order stays the cards, the tip on step 1, then Where we meet, with the dialog's choices off the vehicle step", async () => {
  const p = await open(JFK_URL, 1440);
  await view(p);
  const [cards, form, tip, meet] = await tops(p, ["bk-cards", "bk-tip-f", "bk-tip", "bk-meet-f"]);
  assert.ok(cards < form && form < meet && tip === null, `cards ${cards}, tip on step 1 ${form}, dialog choices ${tip}, meet ${meet}`);
  assert.deepEqual(p.errors, []);
  await p.context().close();
});

await acheck("390: a city pickup has no Where we meet, and the cards follow the passengers and luggage card", async () => {
  const p = await open(CITY_URL, 390);
  await view(p);
  const [party, meet, cards] = await tops(p, ["bk-party", "bk-meet-f", "bk-cards"]);
  assert.equal(meet, null);
  assert.ok(party < cards);
  assert.deepEqual(p.errors, []);
  await p.context().close();
});

await acheck("the booking flow on the page sends view_item_list when prices show, begin_checkout on Continue and add_payment_info on Continue to payment in the tip dialog, never on a pay press with empty details, each to GA4 only and once", async () => {
  const p = await open(JFK_URL, 390);
  await view(p);
  await p.waitForFunction(() => (window.nlrDataLayer || []).some((a) => a[1] === "view_item_list"));
  await p.click("#bk-next");
  await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "details");
  await p.waitForFunction(() => (window.nlrDataLayer || []).some((a) => a[1] === "begin_checkout"));
  await p.click("#bk-submit");
  await p.waitForFunction(() => document.getElementById("e-name").classList.contains("is-on"));
  assert.ok(!(await events(p)).some(([n]) => n === "add_payment_info"), "a pay press with empty details sends nothing");
  for (const [k, v] of Object.entries({ name: "Ana Lopez", email: "ana.lopez@example.com", phone: "+1 212 555 0100" })) await p.fill(`#bk-${k}`, v);
  await p.route("**/api/book", (r) => (JSON.parse(r.request().postData() || "{}").action === "pay" ? r.abort() : r.continue()));
  await p.click("#bk-submit");
  await p.waitForSelector("#bk-tipd[open]");
  await p.check("#bk-t-0");
  await p.click("#bk-tipd-go");
  await p.waitForFunction(() => (window.nlrDataLayer || []).some((a) => a[1] === "add_payment_info"));
  const sent = (await events(p)).filter(([n]) => ["view_item_list", "begin_checkout", "add_payment_info"].includes(n));
  assert.deepEqual(sent, [["view_item_list", { send_to: "G-9MT2ZW7LPV" }], ["begin_checkout", { send_to: "G-9MT2ZW7LPV" }], ["add_payment_info", { send_to: "G-9MT2ZW7LPV" }]]);
  assert.equal(await p.evaluate(() => location.pathname), "/book", "the failed payment stays on the page");
  assert.deepEqual(p.errors, []);
  await p.context().close();
});

async function oneWay(page) {
  if (!page.keepReturn && (await page.isChecked("#bk-return").catch(() => false))) await page.click('label[for="bk-one"]');
}
async function addReturn(page) {
  if (await page.isChecked("#bk-return")) await page.click('label[for="bk-one"]');
  await page.click('label[for="bk-return"]');
  page.keepReturn = true;
}
async function removeReturn(page) {
  await page.click('label[for="bk-one"]');
  page.keepReturn = false;
}
async function type(page, end, text) {
  if (end === "from") await oneWay(page);
  await page.fill(`#bk-${end}`, "");
  await page.click(`#bk-${end}`);
  await page.keyboard.type(text);
}
async function place(page, end, text, label) {
  await type(page, end, text);
  if (label) await page.locator(`#bk-${end}-list [role=option][aria-label="${label}"], #bk-${end}-list [role=option][aria-label="${label.replace(/^(.*? \(\w+\)), (.+)$/, "$2, $1")}"], #bk-${end}-list [role=option]:has-text("${label}")`).first().click();
  else await page.keyboard.press("Escape");
}
const scrollIdle = (page) => page.waitForFunction(() => new Promise((ok) => { let y = scrollY, n = 0; const t0 = performance.now(); const t = () => (scrollY === y ? ++n : ((y = scrollY), (n = 0)), n > 8 && performance.now() - t0 > 200 ? ok(true) : requestAnimationFrame(t)); requestAnimationFrame(t); }), null, { timeout: 6000 });
async function pickDate(page, btn, iso) {
  if (!(await page.evaluate((b) => { const k = document.getElementById("bk-cal"); return !k.hidden && k.previousElementSibling === document.querySelector(b); }, btn))) await page.click(btn);
  await scrollIdle(page);
  for (let i = 0; i < 14 && !(await page.$(`#bk-cal [data-day="${iso}"]`)); i++) {
    const back = await page.evaluate((day) => { const first = document.querySelector("#bk-cal [data-day]"); return Boolean(first) && day < first.dataset.day; }, iso);
    await page.click(`#bk-cal .bk-cal__nav[data-dir="${back ? -1 : 1}"]`);
  }
  await page.click(`#bk-cal [data-day="${iso}"]`);
}
async function clickTime(page, v) {
  const o = page.locator(`#bk-tm [role=option][data-v="${v}"]`);
  await page.waitForFunction(() => getComputedStyle(document.getElementById("bk-tm")).opacity === "1");
  await scrollIdle(page);
  await o.evaluate((x) => { const l = x.closest("[role=listbox]"), a = x.getBoundingClientRect(), b = l.getBoundingClientRect(); l.scrollTop += a.top - b.top - (b.height - a.height) / 2; });
  await o.click();
}
async function setTime(page, v, sel = "#bk-time") {
  if (!(await page.isVisible(`${sel}-btn`))) return page.selectOption(sel, v);
  if (v === "") return page.selectOption(sel, v, { force: true });
  if ((await page.getAttribute(`${sel}-btn`, "aria-expanded")) !== "true") await page.click(`${sel}-btn`);
  await clickTime(page, v);
  await page.waitForFunction(([s, x]) => document.querySelector(s).value === x && document.getElementById("bk-tm").hidden, [sel, v]);
}

await acheck("a search on /pet-friendly-car-service-nyc hands off to /book#options, which sends view_item_list once to GA4 only, and a reload of the vehicle step sends no second one", async () => {
  const p = await open("/pet-friendly-car-service-nyc", 1440);
  await place(p, "from", "jfk", "John F. Kennedy (JFK), Terminal 4");
  await place(p, "to", "350 5th Ave, New York, NY 10118");
  await pickDate(p, "#bk-date-btn", DATE);
  await setTime(p, "14:00");
  await Promise.all([p.waitForURL(/\/book#options$/), p.click("#bk-view")]);
  await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options" && /\d/.test(document.getElementById("bk-p-suv").textContent));
  await p.waitForFunction(() => (window.nlrDataLayer || []).some((a) => a[1] === "view_item_list"));
  await p.waitForTimeout(500);
  assert.deepEqual((await events(p)).filter(([n]) => n === "view_item_list"), [["view_item_list", { send_to: "G-9MT2ZW7LPV" }]]);
  await p.reload({ waitUntil: "load" });
  await p.waitForFunction(() => document.getElementById("book-form").dataset.step === "options");
  await p.waitForTimeout(500);
  assert.deepEqual((await events(p)).filter(([n]) => n === "view_item_list"), [], "a reload is not a new search");
  assert.deepEqual(p.errors, []);
  await p.context().close();
});

await acheck("the ride back link of the confirmation email opens /book with the trip filled in, and the address is gone from the page address before the Google tag runs", async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  await ctx.route((url) => !url.href.startsWith(G.base), (route) => route.fulfill({ status: 204, body: "" }));
  await ctx.addInitScript(() => {
    let id;
    Object.defineProperty(window, "NLR_ADS_ID", { configurable: true, get: () => id, set: (v) => { id = v; window.__tagSaw = location.href; } });
  });
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(`${G.base}/book?pickup=${encodeURIComponent("350 5th Ave, New York, NY 10118")}&dropoff=${encodeURIComponent("John F. Kennedy (JFK)")}&passengers=3&class=suv`, { waitUntil: "load" });
  await p.waitForFunction(() => typeof window.__tagSaw === "string");
  const saw = await p.evaluate(() => window.__tagSaw);
  assert.equal(new URL(saw).search, "", `the tag saw ${saw}`);
  assert.doesNotMatch(saw, /5th|10118|Kennedy/);
  assert.equal(await p.inputValue("#bk-from"), "350 5th Ave, New York, NY 10118");
  assert.deepEqual(errors, []);
  await ctx.close();
});

await browser.close();
if (failures) {
  console.error(`\n${failures} meet first test(s) failed`);
  process.exit(1);
}
console.log("\nAll meet first tests passed");
process.exit(0);
