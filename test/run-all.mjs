import { spawnSync } from "node:child_process";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { cpus, loadavg } from "node:os";

const STATIC = [
  "asset-hashes",
  "vercel-config",
  "no-secrets",
  "no-moovs",
  "no-mayfair",
  "swap-resilience",
  "pay-rates",
  "fee-bands",
  "seat-price",
  "book-pricing",
  "book-params",
  "phone",
  "book-page",
  "tracking",
  "gtag",
  "rates-single-source",
  "chrome-consistency",
  "inner-pages",
  "seo",
  "airport-total",
  "places",
  "route-flight",
  "booking-component",
  "content-copy",
  "tokens",
  "seo-baseline",
  "pages-core",
  "pages-content",
  "twins",
  "policy-single-source",
  "prose-shape",
  "uniqueness",
  "landing",
  "hero-reviews",
  "trust",
  "map-api",
  "gmock",
  "mail",
  "sms",
  "calendar",
  "tolls",
  "seo-weekly",
  "ride-reminders",
  "release1",
  "sprinter",
  "search-fixes",
  "quotes",
  "canada",
  "long-trips",
  "airport-pairs",
  "true-north",
  "peak-dates",
  "true-north-caps",
  "compat",
  "owner-points",
  "prices-book",
  "prices-cache",
  "prices-rules",
  "prices-stripe",
  "rates-page",
  "codes-price",
  "codes-handler",
  "frontend-b2",
  "frontend-f2",
  "sprinter-meet",
  "prices-all-book",
  "prices-all-pricing",
  "prices-all-parity",
  "prices-all-rates",
  "prices-all-copy",
  "no-reserve",
  "sprinters-page",
  "sprinter-lineup",
  "pages-build",
  "pages-deploy",
  "ride-edits",
  "terminals",
  "hpn-prices",
  "price-check",
  "luggage-page",
  "llms-txt",
  "seo-pages",
  "tracking-funnel",
  "review-emails",
  "ride-back-link",
  "borough-prices",
  "lowest-fares",
  "waiting-rates",
  "rates-ai-labels",
  "llms-prices",
  "backup-link",
  "terminals-more",
  "airport-floors",
  "season-data",
  "season-copy",
  "season-home",
  "season-switch",
  "season-files",
  "vip-suv",
  "vip-prices",
  "return-rides",
  "return-frozen",
  "track-page",
  "vip-everywhere",
  "vip-everywhere-prices",
  "rates-tables",
  "restyle",
  "airport-grounds",
];
const BROWSER = ["redesign-browser", "book-browser", "sprinter-browser", "sprinter-note-browser", "meet-reserve-browser", "parity-browser", "lcp-budget", "motion-browser", "banners-browser", "pages-core-browser", "hero-browser", "hero-reviews-browser", "landing-browser", "panel-browser", "map-browser", "trust-browser", "bags-browser", "compat-browser", "device-browser", "owner-points-browser", "codes-browser", "frontend-a-browser", "frontend-b-browser", "frontend-b2-browser", "frontend-f2-browser", "sprinters-page-browser", "prices-all-browser", "terminals-browser", "meet-first-browser", "terminals-more-browser", "tip-dialog-browser", "season-browser", "return-browser", "track-browser", "car-browser", "states-browser", "after-booking-browser", "airport-grounds-browser", "rates-browser", "restyle-browser"];

const files = process.argv.includes("--static") ? STATIC : [...STATIC, ...BROWSER];
const failed = [];
for (const f of files) {
  console.log(`\n== ${f}`);
  if (BROWSER.includes(f) && loadavg()[0] >= cpus().length) {
    console.log(`  ..   load ${loadavg()[0].toFixed(0)} on ${cpus().length} cores, waiting up to 4 minutes for it to drop before the browser checks`);
    for (const end = Date.now() + 240000; loadavg()[0] >= cpus().length && Date.now() < end; ) await new Promise((r) => setTimeout(r, 5000));
  }
  const { status } = spawnSync(process.execPath, [`${f}.test.mjs`], { cwd: dirname(fileURLToPath(import.meta.url)), stdio: "inherit", env: { ...process.env, PRICES_STRICT: "1" } });
  if (status !== 0) failed.push(f);
}

if (failed.length) {
  console.error(`\n${failed.length} of ${files.length} test files failed: ${failed.join(", ")}`);
  process.exit(1);
}
console.log(`\nAll ${files.length} test files passed`);
