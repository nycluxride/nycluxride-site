import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { getTransformedRoutes } from "@vercel/routing-utils";
import { pathToRegexp } from "path-to-regexp";
import { CHECKOUT_ORIGINS } from "../api/_rates.mjs";
import { DRIVER_RULES } from "../api/_driver-host.mjs";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const config = JSON.parse(readFileSync(join(ROOT, "vercel.json"), "utf8"));

const HASHED = /\.[A-Za-z0-9_-]{6,}\.(?:js|css|webp|webmanifest)$/;
const INDEXNOW = "36d0159f27b612bc1f7d8ffbdd34f30d";

let failures = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    console.error(`  FAIL ${name}\n       ${err.message}`);
  }
}

test("vercel.json is accepted by vercel's route transformer", () => {
  const { error } = getTransformedRoutes(config);
  assert.equal(error, null, error && error.message);
});

test("every header source compiles under path-to-regexp", () => {
  for (const header of config.headers || []) pathToRegexp(header.source);
});

test("every redirect source compiles under path-to-regexp", () => {
  for (const redirect of config.redirects || []) pathToRegexp(redirect.source);
});

test("every literal redirect destination exists", () => {
  const missing = (config.redirects || [])
    .map((r) => r.destination.split("#")[0])
    .filter((d) => d.startsWith("/") && !d.includes(":"))
    .filter((d) => !existsSync(join(ROOT, d.slice(1))) && !existsSync(join(ROOT, `${d.slice(1)}.html`)));
  assert.deepEqual(missing, []);
});

const cacheRule = (config.headers || []).find((h) =>
  h.headers.some((x) => x.key === "Cache-Control" && x.value.includes("immutable"))
);

test("an immutable cache rule exists", () => {
  assert.ok(cacheRule);
});

if (cacheRule) {
  const re = pathToRegexp(cacheRule.source);
  const files = readdirSync(join(ROOT, "assets")).filter((f) => !f.startsWith("."));
  const hashed = files.filter((f) => HASHED.test(f));
  const unhashed = files.filter((f) => !HASHED.test(f) && f.includes("."));

  test(`content-hashed assets are cached immutably (${hashed.length} files)`, () => {
    assert.ok(hashed.length >= 2, `expected at least 2 hashed assets, found ${hashed.length}`);
    const missed = hashed.filter((f) => !re.test(`/assets/${f}`));
    assert.deepEqual(missed, []);
  });

  test(`hand-maintained assets are never cached immutably (${unhashed.length} files)`, () => {
    const frozen = unhashed.filter((f) => re.test(`/assets/${f}`));
    assert.deepEqual(frozen, []);
  });
}

function cacheRuleFor(path) {
  return (config.headers || []).find(
    (h) => h.headers.some((x) => x.key === "Cache-Control") && pathToRegexp(h.source).test(path)
  );
}

test("fleet image variants get a long cache lifetime and are never immutable", () => {
  const variants = readdirSync(join(ROOT, "fleet")).filter((f) => /-\d+\.(?:avif|webp)$/.test(f));
  assert.ok(variants.length >= 100, `expected the generated variants, found ${variants.length}`);
  for (const f of variants) {
    const rule = cacheRuleFor(`/fleet/${f}`);
    assert.ok(rule, `/fleet/${f} has no Cache-Control rule`);
    const value = rule.headers.find((x) => x.key === "Cache-Control").value;
    assert.ok(/max-age=(\d+)/.test(value) && Number(RegExp.$1) >= 86400, `${f}: ${value}`);
    assert.ok(!value.includes("immutable"), `${f} is not content-hashed, so it must not be immutable`);
  }
});

test("fonts get a long cache lifetime", () => {
  const fonts = readdirSync(join(ROOT, "assets/fonts")).filter((f) => f.endsWith(".woff2"));
  assert.ok(fonts.length > 0);
  for (const f of fonts) {
    const rule = cacheRuleFor(`/assets/fonts/${f}`);
    assert.ok(rule, `/assets/fonts/${f} has no Cache-Control rule`);
    assert.match(rule.headers.find((x) => x.key === "Cache-Control").value, /max-age=31536000/);
  }
});

test("cleanUrls and trailingSlash are unchanged", () => {
  assert.equal(config.cleanUrls, true);
  assert.equal(config.trailingSlash, false);
});

test("vercel's transformed routes redirect nothing on /book", () => {
  const { routes } = getTransformedRoutes(config);
  const hits = routes.filter((r) => !r.has && r.status >= 300 && r.status < 400 && new RegExp(r.src).test("/book"));
  assert.deepEqual(hits.map((r) => r.src), []);
});

test("the production alias nycluxride-site.vercel.app sends every path to the same path on www with 301, and no other host is redirected", () => {
  const { routes } = getTransformedRoutes(config);
  const driver = getTransformedRoutes({ headers: DRIVER_RULES }).routes.map((r) => JSON.stringify(r));
  const hosted = routes.filter((r) => r.has && !driver.includes(JSON.stringify(r)));
  assert.equal(hosted.length, 1);
  assert.equal(routes.filter((r) => r.has).length, 1 + driver.length);
  assert.deepEqual(routes.filter((r) => r.has && r.status).map((r) => r.has), [[{ type: "host", value: "nycluxride-site.vercel.app" }]]);
  assert.deepEqual(hosted[0].has, [{ type: "host", value: "nycluxride-site.vercel.app" }]);
  assert.equal(hosted[0].status, 301);
  assert.equal(hosted[0].headers.Location, "https://www.nycluxride.com/$1");
  for (const path of ["/", "/book", "/locations/manhattan", "/api/book"]) assert.ok(new RegExp(hosted[0].src).test(path), path);
  assert.equal(config.redirects.at(-1).source, "/:path(.*)");
});

test("a Cache-Control: no-store header rule matches /api/book", () => {
  const rules = (config.headers || []).filter((h) => pathToRegexp(h.source).test("/api/book"));
  const values = rules.flatMap((h) => h.headers.filter((x) => x.key === "Cache-Control").map((x) => x.value));
  assert.deepEqual(values, ["no-store"]);
});

test("vercel's transformed routes give /api/book only Cache-Control: no-store", () => {
  const { routes } = getTransformedRoutes(config);
  const values = routes
    .filter((r) => r.headers && "Cache-Control" in r.headers && new RegExp(r.src).test("/api/book"))
    .map((r) => r.headers["Cache-Control"]);
  assert.deepEqual(values, ["no-store"]);
});

test("vercel's transformed routes send nosniff, SAMEORIGIN framing and the referrer policy on every kind of response", () => {
  const { routes } = getTransformedRoutes(config);
  for (const path of ["/", "/book", "/booking-confirmed", "/rates", "/api/book", "/fleet/gmc-denali-300.webp", "/assets/tracking.js", `/${INDEXNOW}.txt`]) {
    const headers = Object.assign({}, ...routes.filter((r) => r.headers && new RegExp(r.src).test(path)).map((r) => r.headers));
    assert.equal(headers["X-Content-Type-Options"], "nosniff", path);
    assert.equal(headers["X-Frame-Options"], "SAMEORIGIN", path);
    assert.equal(headers["Referrer-Policy"], "strict-origin-when-cross-origin", path);
  }
});

test("vercel's transformed routes hand the IndexNow key file on www to the filesystem with no redirect, rewrite or Content-Type, so it is served as the text file it is", () => {
  const { routes } = getTransformedRoutes(config);
  const path = `/${INDEXNOW}.txt`;
  assert.ok(existsSync(join(ROOT, path)));
  const before = routes.slice(0, routes.findIndex((r) => r.handle === "filesystem")).filter((r) => r.src && !r.has && new RegExp(r.src).test(path));
  assert.ok(before.length > 0);
  assert.deepEqual(before.filter((r) => r.status || r.dest || !r.continue || Object.keys(r.headers || {}).some((key) => /^content-type$/i.test(key))), []);
  assert.deepEqual((config.rewrites || []).filter((rule) => pathToRegexp(rule.source).test(path)), []);
  assert.deepEqual((config.redirects || []).filter((rule) => !rule.has && pathToRegexp(rule.source).test(path)), []);
});

const policiesFor = (path) =>
  getTransformedRoutes(config)
    .routes.filter((r) => r.headers && "Content-Security-Policy" in r.headers && new RegExp(r.src).test(path))
    .map((r) => r.headers["Content-Security-Policy"]);

const SEARCH_PAGES = ["/services", "/chauffeur-service-nyc", "/limousine-service-nyc", "/black-car-service-brooklyn", "/car-service-with-car-seat-nyc", ...["manhattan", "brooklyn", "queens", "bronx", "staten-island", "financial-district", "soho", "upper-east-side", "upper-west-side", "long-island-city", "westchester-airport", "hoboken"].map((a) => `/locations/${a}`), "/long-distance-car-service", "/long-distance-car-service/nyc-to-philadelphia", ...["pet-friendly-car-service-nyc", "extra-luggage-car-service-nyc", "family-airport-transportation-nyc", "holiday-car-service-nyc", "hotel-car-service-nyc", "private-jet-car-service-nyc", "roadshow-transportation-nyc", "sprinter-van-service-nyc", "cruise-terminal-car-service-nyc", "wedding-car-service-nyc"].map((s) => `/${s}`), ...["philadelphia-airport", "long-island-macarthur-airport", "stewart-airport", "morristown-airport", "republic-airport", "bradley-airport", "midtown-manhattan", "long-island", "hamptons", "westchester-county", "greenwich-ct", "stamford-ct", "new-jersey", "jersey-city", "weehawken-north-bergen", "secaucus", "newark-nj", "fort-lee", "edgewater", "englewood", "paramus", "alpine-tenafly", "short-hills-livingston", "morristown", "summit", "princeton", "hudson-county-nj", "bergen-county-nj", "essex-county-nj", "morris-county-nj", "passaic-county-nj", "union-county-nj", "middlesex-county-nj", "somerset-county-nj", "monmouth-county-nj", "ocean-county-nj", "mercer-county-nj", "hunterdon-county-nj", "sussex-county-nj", "warren-county-nj", "burlington-county-nj", "camden-county-nj", "gloucester-county-nj", "salem-county-nj", "cumberland-county-nj", "atlantic-county-nj", "cape-may-county-nj"].map((a) => `/locations/${a}`), ...["nyc-to-boston", "nyc-to-washington-dc", "nyc-to-atlantic-city", "nyc-to-connecticut"].map((r) => `/long-distance-car-service/${r}`)];
const PAYMENT_PAGES = ["/", "/book", "/booking-confirmed", "/locations/jfk-airport", "/locations/laguardia-airport", "/locations/newark-airport", "/locations/teterboro-airport", ...SEARCH_PAGES];
const PAYMENT_FILES = ["index.html", "book.html", "booking-confirmed.html", "locations/jfk-airport.html", "locations/laguardia-airport.html", "locations/newark-airport.html", "locations/teterboro-airport.html", ...SEARCH_PAGES.map((p) => `${p.slice(1)}.html`)];

test("vercel's transformed routes send one identical Content-Security-Policy on the 87 payment pages and none elsewhere", () => {
  const book = policiesFor("/book");
  assert.equal(book.length, 1);
  assert.equal(PAYMENT_PAGES.length, 87);
  for (const path of PAYMENT_PAGES) assert.deepEqual(policiesFor(path), book, path);
  const paths = ["/rates", "/faq", "/about", "/blog", "/services/x", "/locations/manhattan/x", "/locations", "/locations/jfk-airport/x", "/locations/jfk-airports", "/locations/newark-airport/x", "/car-service-with-car-seat-nyc/x", "/booking", "/book/x", "/books", "/api/book", "/api/places", "/booking-confirmed-old", "/index", "/fleet"];
  for (const path of paths) assert.deepEqual(policiesFor(path), [], path);
});

test("the 87 payment pages use one header rule each with the same policy text in vercel.json", () => {
  const rules = (config.headers || []).filter((h) => h.headers.some((x) => x.key === "Content-Security-Policy") && !h.source.startsWith("/portal"));
  assert.deepEqual(rules.map((r) => r.source).sort(), [...PAYMENT_PAGES].sort());
  const values = new Set(rules.map((r) => r.headers.find((x) => x.key === "Content-Security-Policy").value));
  assert.equal(values.size, 1);
  for (const rule of rules) assert.equal(rule.headers.length, 1, rule.source);
});

test("the payment pages' policy limits scripts, form targets, framing, the base URL and plugins", () => {
  const [policy] = policiesFor("/book");
  const directives = Object.fromEntries(policy.split(";").map((d) => d.trim().split(/\s+/)).map(([name, ...values]) => [name, values]));
  assert.deepEqual(Object.keys(directives).sort(), ["base-uri", "form-action", "frame-ancestors", "object-src", "script-src"]);
  assert.deepEqual(directives["script-src"], ["'self'", "https://www.googletagmanager.com", "https://www.googleadservices.com", "https://www.google.com", "https://googleads.g.doubleclick.net", "https://www.gstatic.com", "https://maps.googleapis.com"]);
  assert.deepEqual(directives["form-action"], ["'self'", ...CHECKOUT_ORIGINS]);
  assert.deepEqual(directives["frame-ancestors"], ["'self'"]);
  assert.deepEqual(directives["base-uri"], ["'self'"]);
  assert.deepEqual(directives["object-src"], ["'none'"]);
});

test("the policy needs no new origin: no img-src, connect-src or default-src, so the signed map image and same-origin fetches load", () => {
  const [policy] = policiesFor("/");
  for (const directive of ["img-src", "connect-src", "default-src", "frame-src"]) assert.ok(!policy.includes(directive), directive);
  assert.ok(!policy.includes("unsafe-eval") && !policy.includes("unsafe-inline"));
});

test("the 87 payment pages hold no inline script and no inline event handler", () => {
  for (const file of PAYMENT_FILES) {
    const html = readFileSync(join(ROOT, file), "utf8");
    const inline = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)].filter(([, attrs, body]) => !/\bsrc=/.test(attrs) && !/type="application\/ld\+json"/.test(attrs) && body.trim());
    assert.deepEqual(inline.map(([tag]) => tag.slice(0, 60)), [], file);
    assert.doesNotMatch(html, /<[^>]+\son[a-z]+\s*=|javascript:/i, file);
  }
});

const REDIRECTS = {
  "/pricing": "/rates", "/prices": "/rates", "/booking": "/book", "/book-now": "/book", "/reserve": "/book", "/reservations": "/book", "/quote": "/book",
  "/contact-us": "/contact", "/about-us": "/about", "/airport-transfers": "/services#airport-transfers", "/jfk": "/locations/jfk-airport", "/lga": "/locations/laguardia-airport", "/newark": "/locations/newark-airport",
};

test("the 13 short paths redirect with 301 to their pages, and every fragment they name exists on its page", () => {
  for (const [from, to] of Object.entries(REDIRECTS)) {
    const rule = (config.redirects || []).find((r) => r.source === from);
    assert.ok(rule, `no redirect for ${from}`);
    assert.deepEqual([rule.destination, rule.statusCode], [to, 301], from);
    const [page, frag] = to.split("#");
    if (frag) assert.ok(readFileSync(join(ROOT, `${page.slice(1)}.html`), "utf8").includes(` id="${frag}"`), `${to}: no id ${frag}`);
  }
  for (const file of ["pricing", "prices", "booking", "book-now", "reserve", "reservations", "quote", "contact-us", "about-us", "airport-transfers", "jfk", "lga", "newark"]) {
    assert.equal(existsSync(join(ROOT, `${file}.html`)), false, `${file}.html exists, so a redirect would hide a page`);
  }
});

test("vercel's transformed routes send 301 for the short paths and nothing for the pages they point at", () => {
  const { routes } = getTransformedRoutes(config);
  const hit = (path) => routes.filter((r) => !r.has && r.status >= 300 && r.status < 400 && new RegExp(r.src).test(path));
  for (const from of Object.keys(REDIRECTS)) assert.deepEqual(hit(from).map((r) => r.status), [301], from);
  for (const path of ["/rates", "/book", "/contact", "/about", "/services", "/locations/jfk-airport", "/locations/laguardia-airport", "/locations/newark-airport", "/car-service-with-car-seat-nyc", "/pricing-old", "/jfk-airport"]) assert.deepEqual(hit(path), [], path);
});

test("the Speculation-Rules header points every page at /assets/speculation.json, and the rules file is served as speculation rules for an hour", () => {
  const rule = (config.headers || []).find((h) => h.headers.some((x) => x.key === "Speculation-Rules"));
  assert.ok(rule, "no Speculation-Rules header rule");
  assert.equal(rule.source, "/((?!api/|assets/|fleet/|portal(?:/|$)).*)");
  assert.deepEqual(rule.headers, [{ key: "Speculation-Rules", value: '"/assets/speculation.json"' }]);
  const file = (config.headers || []).find((h) => h.source === "/assets/speculation.json");
  assert.ok(file, "no header rule for /assets/speculation.json");
  assert.deepEqual(file.headers, [{ key: "Content-Type", value: "application/speculationrules+json" }, { key: "Cache-Control", value: "public, max-age=3600" }]);
  const { routes } = getTransformedRoutes(config);
  const sends = (path) => routes.filter((r) => r.headers && "Speculation-Rules" in r.headers && new RegExp(r.src).test(path)).length;
  for (const path of ["/", "/book", "/rates", "/locations/manhattan", "/blog/jfk-lga-ewr-airport-transfer-guide-april-17"]) assert.equal(sends(path), 1, path);
  for (const path of ["/api/book", "/assets/lux.css", "/fleet/gmc-denali-300.webp", "/portal", "/portal/ride", "/portal/portal.js"]) assert.equal(sends(path), 0, path);
});

test("assets/speculation.json prefetches same-site documents only, never prerenders, and skips the API, the confirmation page and new-tab or download links", () => {
  const rules = JSON.parse(readFileSync(join(ROOT, "assets/speculation.json"), "utf8"));
  assert.deepEqual(Object.keys(rules), ["prefetch"]);
  assert.deepEqual(rules, {"prefetch":[{"source":"document","where":{"and":[{"href_matches":"/*"},{"not":{"href_matches":"/api/*"}},{"not":{"href_matches":"/booking-confirmed*"}},{"not":{"selector_matches":"[target=_blank],[download],[rel~=nofollow]"}}]},"eagerness":"moderate"}]});
});

test("there is no root package.json", () => {
  assert.equal(existsSync(join(ROOT, "package.json")), false);
});

test(".vercelignore does not exclude api/", () => {
  const lines = readFileSync(join(ROOT, ".vercelignore"), "utf8").split("\n").map((l) => l.trim());
  assert.deepEqual(lines.filter((l) => /^\/?api(\/.*)?$/.test(l)), []);
});

test("the files in api/ without a leading underscore are exactly book, flight, owner-guide, places, portal, portal-sweep, rates-page, ride-reminders, ride-watch, route, seo-weekly, stripe-webhook and track", () => {
  assert.deepEqual(readdirSync(join(ROOT, "api")).filter((f) => !f.startsWith("_")).sort(), ["book.mjs", "flight.mjs", "owner-guide.mjs", "places.mjs", "portal-sweep.mjs", "portal.mjs", "rates-page.mjs", "ride-reminders.mjs", "ride-watch.mjs", "route.mjs", "seo-weekly.mjs", "stripe-webhook.mjs", "track.mjs"]);
});

test("every api route answers no-store through the /api rule", () => {
  for (const path of ["/api/book", "/api/places", "/api/route", "/api/flight", "/api/stripe-webhook", "/api/seo-weekly", "/api/ride-reminders", "/api/portal", "/api/portal-sweep", "/api/ride-watch", "/api/track", "/api/owner-guide"]) {
    const values = (config.headers || []).filter((h) => pathToRegexp(h.source).test(path)).flatMap((h) => h.headers.filter((x) => x.key === "Cache-Control").map((x) => x.value));
    assert.deepEqual(values, ["no-store"], path);
  }
});

test("the crons are the weekly search email at 13:00 UTC on Monday, 8 AM in New York in winter and 9 AM in summer, the ride reminders at 20:00, 21:00 and 22:00 UTC every day, so the 4 PM New York run has a 5 PM catch-up in winter and in summer, the portal sweep at minute 15 of every hour, the ride watch every 2 minutes, and their routes exist", () => {
  assert.deepEqual(config.crons, [
    { path: "/api/seo-weekly", schedule: "0 13 * * 1" },
    { path: "/api/ride-reminders", schedule: "0 20 * * *" },
    { path: "/api/ride-reminders", schedule: "0 21 * * *" },
    { path: "/api/ride-reminders", schedule: "0 22 * * *" },
    { path: "/api/portal-sweep", schedule: "15 * * * *" },
    { path: "/api/owner-guide", schedule: "0 5 * * *" },
    { path: "/api/ride-watch", schedule: "*/2 * * * *" },
  ]);
  for (const route of ["seo-weekly.mjs", "ride-reminders.mjs", "portal-sweep.mjs", "ride-watch.mjs", "owner-guide.mjs"]) assert.ok(existsSync(join(ROOT, "api", route)), route);
});

test("the one-time owner guide email has one route, one cron at an hour already past on its send day, its test file and one run-all entry, and the old owner update email is gone", () => {
  assert.equal(existsSync(join(ROOT, "api", "owner-update.mjs")), false);
  assert.equal(existsSync(join(ROOT, "test", "owner-update.test.mjs")), false);
  assert.equal(existsSync(join(ROOT, "api", "owner-guide.mjs")), true);
  assert.equal(existsSync(join(ROOT, "test", "owner-guide.test.mjs")), true);
  assert.deepEqual(config.crons.filter((c) => c.path.includes("owner")), [{ path: "/api/owner-guide", schedule: "0 5 * * *" }]);
  const runAll = readFileSync(join(ROOT, "test", "run-all.mjs"), "utf8");
  assert.ok(!runAll.includes("owner-update"));
  assert.equal(runAll.split('"owner-guide",').length, 2);
  for (const name of ["seo-weekly", "ride-reminders", "search-fixes", "quotes"]) assert.ok(runAll.includes(`"${name}",`), name);
});

test("every cron fits the Pro plan: at most 100 jobs, each with a fixed minute, the site's own crons at a fixed hour so they run at most once a day, the portal sweep once an hour, and the ride watch every 2 minutes", () => {
  assert.ok(config.crons.length <= 100);
  for (const { path, schedule } of config.crons) assert.match(schedule, path === "/api/ride-watch" ? /^\*\/2 \* \* \* \*$/ : path === "/api/portal-sweep" ? /^\d{1,2} \* \* \* \*$/ : /^\d{1,2} \d{1,2} \* \* [\d*]$/, schedule);
});

const shippedText = (() => {
  const out = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith(".") || ["node_modules", "test", "scripts", "fleet"].includes(e.name)) continue;
      const full = join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (/\.(html|css|js|mjs|json|xml|webmanifest|txt)$/.test(e.name)) out.push(readFileSync(full, "utf8"));
    }
  };
  walk(ROOT);
  return out.join("\n");
})();
const named = new Set([...shippedText.matchAll(/\/fleet\/([a-z0-9-]+\.(?:avif|webp))/g)].map((m) => m[1]));
const kept = readFileSync(join(ROOT, ".vercelignore"), "utf8").split("\n").map((l) => l.trim()).filter((l) => l.startsWith("fleet/") && l !== "fleet/MANIFEST.json");
const redirectTargets = (config.redirects || []).filter((r) => r.destination.startsWith("/fleet/")).flatMap((r) => {
  const params = Object.fromEntries([...r.source.matchAll(/:(\w+)\(((?:[^()]|\((?:[^()])*\))*)\)/g)].map((m) => [m[1], m[2]]));
  const names = [...r.destination.matchAll(/:(\w+)/g)].map((m) => m[1]);
  if (names.some((n) => !params[n])) return [];
  return [new RegExp(`^${r.destination.slice(7).replace(/\./g, "\\.").replace(/:(\w+)/g, (_, n) => `(?:${params[n]})`)}$`)];
});

test("every fleet file that .vercelignore keeps out of the deployment is on disk and named by no page, stylesheet, script, structured data, sitemap, manifest or fleet redirect", () => {
  assert.ok(kept.length >= 40, `${kept.length} fleet files kept out`);
  for (const line of kept) {
    const name = line.slice(6);
    assert.ok(existsSync(join(ROOT, line)), `${line} is not on disk`);
    assert.ok(!named.has(name), `${line} is used by a shipped file`);
    assert.ok(!redirectTargets.some((re) => re.test(name)), `${line} is a redirect destination`);
  }
  assert.ok(kept.includes("fleet/twins.json"), "the twins are read only by the image script and the tests");
});

test("every fleet image that ships is named by a page, stylesheet, script, structured data, sitemap or manifest, or is the destination of a fleet redirect, so a deployment carries no unused photo", () => {
  const shipped = readdirSync(join(ROOT, "fleet")).filter((f) => /\.(avif|webp)$/.test(f) && !kept.includes(`fleet/${f}`));
  assert.ok(shipped.length >= 600, `${shipped.length} fleet images ship`);
  assert.deepEqual(shipped.filter((f) => !named.has(f) && !redirectTargets.some((re) => re.test(f))), []);
  const moved = new Set((config.redirects || []).map((r) => r.source.replace(/^\/fleet\//, "")));
  assert.deepEqual([...named].filter((f) => !existsSync(join(ROOT, "fleet", f)) && !moved.has(f)), [], "a shipped file names a fleet image that is not on disk");
  assert.equal(existsSync(join(ROOT, "fleet", "crop")), false, "the unused hero crops are gone");
});

test("the old Limo Sprinter photo and its sizes, which the live homepage named, redirect with 301 to the shipped black Limo Sprinter photo, and no shipped fleet image is redirected", () => {
  const fleet = (config.redirects || []).filter((r) => r.source.startsWith("/fleet/"));
  const first = (path) => fleet.find((r) => pathToRegexp(r.source).test(path));
  for (const ext of ["webp", "avif"]) {
    for (const size of ["", "-300", "-400", "-600", "-900", "-1100", "-1236"]) {
      const rule = first(`/fleet/sprinter-limo${size}.${ext}`);
      assert.ok(rule && rule.statusCode === 301, `/fleet/sprinter-limo${size}.${ext} is not redirected`);
      assert.equal(rule.destination, `/fleet/sprinter-limo-black-lot-450.${ext}`);
      assert.ok(existsSync(join(ROOT, rule.destination.slice(1))) && !kept.includes(rule.destination.slice(1)), `${rule.destination} does not ship`);
    }
  }
  const shipped = readdirSync(join(ROOT, "fleet")).filter((f) => /\.(avif|webp)$/.test(f) && !kept.includes(`fleet/${f}`));
  assert.deepEqual(shipped.filter((f) => first(`/fleet/${f}`)), []);
});

test("the portal function may run 300 seconds, the Vercel default with fluid compute, so STOP can wait up to 8 seconds for Vercel and then up to 8 for its email after the password check, inside the screen's 20 second wait", () => {
  assert.deepEqual(config.functions, { "api/portal.mjs": { maxDuration: 300 }, "api/ride-watch.mjs": { maxDuration: 300 } });
  assert.match(readFileSync(join(ROOT, "api", "_site-stop.mjs"), "utf8"), /\nconst PAUSE_MS = 8000;\nconst MAIL_MS = 8000;\n/);
  assert.match(readFileSync(join(ROOT, "portal", "portal.js"), "utf8"), /\nconst API_MS = 20000;\n/);
});

if (failures) {
  console.error(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log("\nAll vercel config tests passed");
process.exit(0);
