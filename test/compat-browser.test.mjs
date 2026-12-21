import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import assert from "node:assert/strict";
import { chromium } from "playwright";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const ENV_KEYS = ["BOOK_MOCK", "PAYMENTS_ENABLED", "STRIPE_SECRET_KEY", "VERCEL_ENV", "GOOGLE_MOCK", "FLIGHT_MOCK", "MAP_MOCK", "GOOGLE_MAPS_JS", "GOOGLE_MAPS_SERVER_KEY", "GOOGLE_MAPS_BROWSER_KEY", "GOOGLE_MAPS_SIGNING_SECRET", "FLIGHT_API_KEY", "PLACE_TICKET_SECRET"];

const freePort = () => new Promise((ok) => { const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => ok(port)); }); });
async function serve(env) {
  const port = await freePort();
  const clean = { ...process.env };
  for (const k of ENV_KEYS) delete clean[k];
  const child = spawn(process.execPath, [join(ROOT, "scripts", "serve.mjs"), String(port)], { cwd: ROOT, env: { ...clean, ...env }, stdio: "ignore" });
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

const NO = "(x-unsupported-feature)";
const CSS = {
  scripting: (s) => s.replace(/\(scripting:\s*(enabled|none)\)/g, NO),
  popoverOpen: (s) => s.replace(/:popover-open/g, ":x-popover-open").replace(/\[popover\]/g, "[data-xpopover]"),
  startingStyle: (s) => s.replace(/@starting-style\s*\{/g, `@media ${NO}{`),
  container: (s) => s.replace(/@container[^{]*\{/g, `@media ${NO}{`),
  colorMix: (s) => s.replace(/color-mix\(/g, "x-color-mix("),
  subgrid: (s) => s.replace(/\bsubgrid\b/g, "x-subgrid"),
  userInvalid: (s) => s.replace(/:user-(in)?valid/g, ":x-user-$1valid"),
  noHas: (s) => s.replace(/:has\(/g, ":x-has(").replace(/@supports selector\(:x-has\(\*\)\)/g, "@supports (x-no:1)"),
  noDir: (s) => s.replace(/:dir\(/g, ":x-dir("),
  unprefixedMask: (s) => s.replace(/(^|[;{\s])mask(-image|-size|-position|-repeat|-composite|-mode|-clip|-origin)?:/g, "$1x-mask$2:").replace(/@supports not \(mask-composite:exclude\)/g, "@supports not (x-no:1)"),
};
const HTML = { popoverAttr: (s) => s.replace(/(<[a-z][^>]*?)\s(popover|popovertarget|popovertargetaction)(?=[\s=>])/g, "$1 data-x$2") };
const JS = {
  noVT: "delete Document.prototype.startViewTransition;",
  noPopover: "for (const k of ['showPopover','hidePopover','togglePopover','popover']) delete HTMLElement.prototype[k];",
  noAria: "for (const k of Object.getOwnPropertyNames(Element.prototype)) if (/^aria[A-Z]|^role$/.test(k)) delete Element.prototype[k];",
  noRequestSubmit: "delete HTMLFormElement.prototype.requestSubmit;",
  noHasJs: "{const o=CSS.supports;CSS.supports=function(a){return arguments.length===1&&/selector\\(:has/.test(a)?false:o.apply(CSS,arguments)}}",
  noAbortTimeout: "delete AbortSignal.timeout;",
};
const PROFILES = {
  "iOS 16 Safari": { css: ["startingStyle", "scripting", "popoverOpen"], html: ["popoverAttr"], js: ["noVT", "noPopover"] },
  "iOS 15 Safari": { css: ["startingStyle", "scripting", "popoverOpen", "container", "colorMix", "subgrid", "userInvalid"], html: ["popoverAttr"], js: ["noVT", "noPopover", "noRequestSubmit", "noAbortTimeout"] },
  "Chrome 119": { css: ["unprefixedMask", "scripting", "noDir"], html: [], js: ["noVT"] },
  "Firefox 115": { css: ["noHas", "popoverOpen", "startingStyle"], html: ["popoverAttr"], js: ["noVT", "noPopover", "noAria", "noHasJs"] },
};

async function context(browser, base, profile, options) {
  const ctx = await browser.newContext({ reducedMotion: "reduce", ...options });
  const p = PROFILES[profile];
  if (p && p.js.length) await ctx.addInitScript(p.js.map((k) => JS[k]).join("\n"));
  await ctx.route((u) => !u.href.startsWith(base), (r) => r.fulfill({ status: 204, body: "" }));
  if (p) {
    await ctx.route((u) => u.href.startsWith(base), async (r) => {
      if (r.request().method() !== "GET") return r.continue();
      const resp = await r.fetch();
      const type = resp.headers()["content-type"] || "";
      let rules = type.includes("text/css") ? p.css.map((k) => CSS[k]) : type.includes("text/html") ? p.html.map((k) => HTML[k]) : [];
      if (!rules.length) return r.fulfill({ response: resp });
      let body = await resp.text();
      for (const f of rules) body = f(body);
      return r.fulfill({ response: resp, body, headers: { ...resp.headers(), "content-length": String(Buffer.byteLength(body)) } });
    });
  }
  return ctx;
}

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

const S = await serve({ BOOK_MOCK: "true", PAYMENTS_ENABLED: "true", GOOGLE_MOCK: "true", FLIGHT_MOCK: "true" });
process.on("exit", () => S.child.kill());
const browser = await chromium.launch();
const PHONE = { viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true };
const DESK = { viewport: { width: 1440, height: 900 } };
const PAGES = [["/", PHONE, "phone"], ["/book", PHONE, "phone"], ["/book", DESK, "desktop"], ["/locations/jfk-airport", DESK, "desktop"]];

const look = async (profile, path, options) => {
  const ctx = await context(browser, S.base, profile, options);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(S.base + path, { waitUntil: "load" });
  await page.waitForTimeout(500);
  const seen = await page.evaluate(() => {
    const shown = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden";
    return {
      height: document.documentElement.scrollHeight,
      nojs: [...document.querySelectorAll(".bk-nojs")].filter(shown).map((e) => e.textContent.trim().slice(0, 40)),
      unshown: [...document.querySelectorAll("#book-form [data-show]:not(.is-shown)")].filter(shown).map((e) => e.id || e.className),
    };
  });
  return { ctx, page, errors, seen };
};

const modern = {};
for (const [path, options, kind] of PAGES) {
  const { ctx, seen } = await look(null, path, options);
  modern[`${path} ${kind}`] = seen.height;
  await ctx.close();
}

for (const profile of Object.keys(PROFILES)) {
  for (const [path, options, kind] of PAGES) {
    await check(`${profile}, ${path} on a ${kind}: no field meant for browsers without JavaScript shows, no step part shows out of turn, no script error, and the page is about as tall as in a current browser, within 10% on a phone and 25% on a desktop`, async () => {
      const { ctx, errors, seen } = await look(profile, path, options);
      assert.deepEqual(seen.nojs, []);
      assert.deepEqual(seen.unshown, []);
      assert.deepEqual(errors, []);
      const want = modern[`${path} ${kind}`];
      assert.ok(Math.abs(seen.height - want) <= want * (kind === "phone" ? 0.1 : 0.25), `${seen.height} px against ${want} px`);
      await ctx.close();
    });
  }
  await check(`${profile}: the phone menu opens and shows its links after a tap on the menu button`, async () => {
    const { ctx, page } = await look(profile, "/", PHONE);
    await page.locator("[data-nav-toggle]").first().click();
    await page.waitForTimeout(400);
    assert.deepEqual(await page.evaluate(() => { const p = document.getElementById("nav-panel"), s = getComputedStyle(p); return [s.visibility, s.opacity, p.getClientRects().length > 0]; }), ["visible", "1", true]);
    assert.ok(await page.evaluate(() => [...document.querySelectorAll("#nav-panel a")].filter((a) => { const r = a.getBoundingClientRect(); return r.width > 0 && r.bottom > 0 && r.top < innerHeight; }).length >= 5));
    await ctx.close();
  });
}

await check("Chrome 119: the breadcrumb arrow keeps its shape through -webkit-mask", async () => {
  const { ctx, page } = await look("Chrome 119", "/rates", DESK);
  assert.equal(await page.evaluate(() => { const a = getComputedStyle(document.querySelector(".crumbs li:not(:last-child)"), "::after"); return a.webkitMaskImage !== "none" || a.maskImage !== "none"; }), true);
  await ctx.close();
});

await check("Firefox 115: Return carries the selected look through its is-ck class, then One way once chosen through is-ck and the sliding mark, Hourly does not", async () => {
  const { ctx, page } = await look("Firefox 115", "/book", DESK);
  const state = () => page.evaluate(() => { const [ret, one, hour] = ["bk-return", "bk-one", "bk-hour"].map((i) => document.querySelector(`label[for="${i}"]`)), s = (l) => [getComputedStyle(l).borderColor, getComputedStyle(l).backgroundColor, getComputedStyle(l).boxShadow].join(); return [ret.classList.contains("is-ck"), one.classList.contains("is-ck"), hour.classList.contains("is-ck"), s(ret) !== s(hour), s(one) !== s(hour)]; });
  const under = () => { const g = document.getElementById("bk-mode"), f = g.querySelector("label"), s = getComputedStyle(f, "::before"), m = new DOMMatrixReadOnly(s.transform === "none" ? undefined : s.transform), a = f.getBoundingClientRect(), b = document.querySelector('label[for="bk-one"]').getBoundingClientRect(); return g.classList.contains("bk-ix") && Math.abs(a.left + f.clientLeft + parseFloat(s.left) + m.m41 - b.left) <= 1 && Math.abs(parseFloat(s.width) - b.width) <= 1; };
  assert.deepEqual(await state(), [true, false, false, true, false]);
  await page.click('label[for="bk-one"]');
  await page.mouse.move(0, 0);
  await page.waitForFunction(under, null, { timeout: 3000 });
  assert.deepEqual((await state()).slice(0, 3), [false, true, false]);
  await ctx.close();
});

await browser.close();
S.child.kill();
if (failures) {
  console.error(`\n${failures} old browser assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll old browser tests passed");
process.exit(0);
