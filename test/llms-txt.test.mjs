import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const ORIGIN = "https://www.nycluxride.com";
const TXT = readFileSync(join(ROOT, "llms.txt"), "utf8");
const R = await import(pathToFileURL(join(ROOT, "api", "_rates.mjs")).href);
const { CHILD_LIMITS, VIP_NOTE } = await import(pathToFileURL(join(ROOT, "api", "_copy.mjs")).href);
const { staticFiles } = await import(pathToFileURL(join(ROOT, "scripts", "pages-build.mjs")).href);
const WORDS = JSON.parse(readFileSync(join(ROOT, "test/fixtures/prose-words.json"), "utf8"));
const SITEMAP = [...readFileSync(join(ROOT, "sitemap.xml"), "utf8").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
const lines = TXT.split("\n");
const line = (start) => lines.filter((l) => l.startsWith(start));
const PRICED = TXT.indexOf("\n## Fixed airport prices\n");
const OUTSIDE = TXT.slice(0, PRICED) + TXT.slice(TXT.indexOf("\n## ", PRICED + 1));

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

check("llms.txt is published from the site root: the build copies it and nothing ignores it", () => {
  assert.ok(staticFiles(ROOT).includes("llms.txt"));
});

check("llms.txt follows the llms.txt shape: one H1 with the business name, a quoted summary, then H2 sections", () => {
  assert.equal(lines[0], "# NYC LUX RIDE");
  assert.equal(lines.filter((l) => l.startsWith("# ")).length, 1);
  assert.match(lines[2], /^> NYC LUX RIDE is a chauffeur and black car service in New York City\. /);
  assert.deepEqual(line("## "), ["## Services", "## Fixed airport prices", "## Areas", "## Cars", "## Child seats, dogs and extra luggage", "## Families", "## Holidays", "## How to book", "## Main pages"]);
  assert.ok(TXT.endsWith("\n") && !TXT.endsWith("\n\n"));
});

check("every link is a live page of the site that the sitemap lists, apart from WhatsApp", () => {
  const urls = [...TXT.matchAll(/https?:\/\/[^\s)]+/g)].map((m) => m[0].replace(/[.,]$/, ""));
  assert.ok(urls.length >= 20, `${urls.length} links`);
  const bad = urls.filter((u) => u !== "https://wa.me/16467750556" && !(u.startsWith(`${ORIGIN}/`) && SITEMAP.includes(u.replace(/\/$/, "") === ORIGIN ? `${ORIGIN}/` : u)));
  assert.deepEqual(bad, []);
  for (const u of urls.filter((x) => x.startsWith(ORIGIN))) {
    const path = new URL(u).pathname;
    assert.ok(existsSync(join(ROOT, path === "/" ? "index.html" : `${path.slice(1)}.html`)), u);
  }
  for (const page of ["book", "rates", "fleet", "faq", "car-service-with-car-seat-nyc", "pet-friendly-car-service-nyc", "extra-luggage-car-service-nyc", "sprinters-and-coach-buses-nyc", "family-airport-transportation-nyc", "holiday-car-service-nyc", "hotel-car-service-nyc", "black-car-service-nyc", "sightseeing-car-service-nyc", "luxury-shopping-car-service-nyc", "vip-transportation-nyc", "cadillac-escalade-chauffeur-service-nyc", "conference-transportation-nyc", "travel-agency-car-service-nyc", "concert-sporting-event-transportation-nyc", "long-distance-car-service/nyc-to-niagara-falls", "long-distance-car-service/nyc-to-baltimore", "long-distance-car-service/nyc-to-virginia"]) assert.ok(TXT.includes(`(${ORIGIN}/${page})`), page);
});

check("the contact lines are the site's phone, WhatsApp and email", () => {
  const home = readFileSync(join(ROOT, "index.html"), "utf8");
  assert.ok(home.includes('href="tel:+16467750556"') && home.includes("https://wa.me/16467750556") && home.includes("mailto:info@nycluxride.com"));
  assert.deepEqual(line("- Phone:"), ["- Phone: +1 (646) 775-0556. WhatsApp: https://wa.me/16467750556. Email: info@nycluxride.com."]);
});

check("the car lines name the models and seats of VEHICLES and CLASSES", () => {
  const suv = Object.values(R.VEHICLES).filter((v) => v.cls === "suv").map((v) => v.model);
  assert.deepEqual(line("- Business SUV:"), [`- Business SUV: ${suv[1]}, ${suv[0]}, or ${suv[2]}. Up to ${R.CLASSES.suv.seats} passengers.`]);
  assert.deepEqual(line("- Business Premium SUV:"), [`- Business Premium SUV: ${R.VEHICLES.premium.model}. Up to ${R.CLASSES.premium.seats} passengers.`]);
  assert.deepEqual(line("- VIP First Class SUV:"), [`- VIP First Class SUV: ${R.VEHICLES.vip.model}. Up to ${R.CLASSES.vip.seats} passengers.`]);
  assert.ok(VIP_NOTE === "The latest model." && R.CLASSES.vip.name === "VIP First Class SUV" && R.CLASSES.vip.seats === 6, VIP_NOTE);
  assert.equal(lines.indexOf(line("- VIP First Class SUV:")[0]), lines.indexOf(line("- Business Premium SUV:")[0]) + 1);
  assert.deepEqual(line("- Executive Sedan:"), [`- Executive Sedan: ${R.VEHICLES.sedan.model}. Up to ${R.CLASSES.sedan.seats} passengers.`]);
  assert.deepEqual(line("- Electric Class:"), [`- Electric Class: ${R.VEHICLES.electric.model}. Up to ${R.CLASSES.electric.seats} passengers.`]);
  assert.deepEqual(line("- First Class:"), [`- First Class: Mercedes-Benz S-Class or BMW 7 Series. Up to ${R.CLASSES.first.seats} passengers.`]);
  const vans = Object.values(R.VEHICLES).filter((v) => v.cls === "sprinter");
  const seats = vans.map((v) => v.seats);
  assert.deepEqual(line("- Luxury Sprinter:"), [`- Luxury Sprinter: Jet Sprinter, Limo Sprinter, Presidential Sprinter, Executive Luxury Sprinter and White Limo Sprinter. ${Math.min(...seats)} to ${Math.max(...seats)} passengers.`]);
  assert.ok(TXT.includes(`- Groups: six Luxury Sprinters for ${Math.min(...seats)} to ${Math.max(...seats)} passengers`));
  assert.equal(vans.length, 6);
  assert.equal(new Set(vans.map((v) => v.name.replace(/, \d+ passengers$/, ""))).size, 5);
});

check("the luggage, child seat and dog lines come from LUGGAGE_FITS, CHILD_SEAT_LIMITS and MAX_DOGS, the child seat line ends with CHILD_LIMITS word for word, and its SUV seat counts come from SEATS_BY_PASSENGERS", () => {
  const [sedan, suv, van] = ["sedan", "suv", "sprinter"].map((k) => R.LUGGAGE_FITS[k][0]);
  assert.deepEqual(line("- Extra luggage:"), [`- Extra luggage: bags are free. An Executive Sedan, Electric Class or First Class car takes ${sedan.large} large and ${sedan.small} small bag, a Business SUV or Business Premium SUV ${suv.large} large and ${suv.small} small, and a Presidential or Executive Luxury Sprinter ${van.large} large and ${van.small} small. The three Limo Sprinters take ${R.LUGGAGE_FITS["sprinter-limo"][0].large} bags, and the Jet Sprinter has room for ${R.LUGGAGE_FITS["sprinter-luxury-jet"][0].large}. The booking form shows if your bags fit the car you pick.`]);
  const L = R.CHILD_SEAT_LIMITS;
  assert.deepEqual([L.sedan.seats, L.electric.seats, L.first.seats, L.suv.seats, L.premium.seats, L.vip.seats, L.suv.byPassengers, L.premium.byPassengers, L.vip.byPassengers], [1, 1, 1, 3, 3, 3, R.SEATS_BY_PASSENGERS, R.SEATS_BY_PASSENGERS, R.SEATS_BY_PASSENGERS]);
  assert.deepEqual([L.premium.oneAdult, L.vip.oneAdult, L.premium.adults, L.vip.adults], [L.suv.oneAdult, L.suv.oneAdult, L.suv.adults, L.suv.adults]);
  assert.deepEqual(line("- Child seats:"), [`- Child seats: child, infant and booster seats, chosen when you book and fitted before the car leaves. ${CHILD_LIMITS.sedan} ${CHILD_LIMITS.suv}`]);
  assert.ok(CHILD_LIMITS.sedan.endsWith(`takes ${L.sedan.seats} child seat.`) && CHILD_LIMITS.suv.includes(`takes up to ${L.suv.seats} child seats, or ${L.suv.oneAdult} with only ${L.suv.adults} adult.`));
  const most = Math.max(...Object.values(R.SEATS_BY_PASSENGERS));
  const fewer = Object.entries(R.SEATS_BY_PASSENGERS).filter(([, n]) => n < most).map(([p, n]) => `${n || "none"} with ${p}`);
  assert.deepEqual([most, fewer], [L.suv.seats, ["none with 6"]]);
  assert.ok(line("- Child seats:")[0].endsWith(` takes 1 child seat. An SUV takes up to ${most} child seats, or ${L.suv.oneAdult} with only ${L.suv.adults} adult. It takes ${fewer.join(", ")} passengers. Every car needs at least ${L.suv.adults} adult.`));
  assert.deepEqual(line("- Dogs:"), [`- Dogs: up to ${R.MAX_DOGS} small and ${R.MAX_DOGS} large dogs on one booking, in any class. Service animals ride free.`]);
  const rates = readFileSync(join(ROOT, "rates.html"), "utf8");
  assert.ok(rates.includes("<dt>Bags</dt><dd>Free. We accommodate and help with extra luggage</dd>"), "the rates page still says bags are free");
});

check("the hourly line names no minimum, since the owner sets it on the Prices screen and a build rewrites only the airport price section of llms.txt, and the online notice comes from NOTICE_MINUTES", () => {
  const book = readFileSync(join(ROOT, "api", "_prices.mjs"), "utf8");
  assert.ok(book.includes('keyOf("hours.car"') && book.includes('keyOf("hours.sprinter"'), "the shortest bookings are owner prices");
  assert.deepEqual(line("- By the hour:"), ["- By the hour: any class, with the shortest booking shown when you book."]);
  assert.doesNotMatch(TXT, /\d+-hour|\d+ hours in a|minimum/i);
  assert.ok(TXT.includes(`at least ${R.MIN_NOTICE_MINUTES} minutes ahead, ${R.NOTICE_MINUTES.first} for First Class and ${R.SPRINTER_NOTICE_HOURS} hours for a Sprinter.`));
});

check("the airports with a fixed price are the AIRPORT_PLACES, Westchester's is for cars, and Westchester is not listed with the other airports", () => {
  assert.deepEqual(R.AIRPORT_PLACES, ["jfk", "lga", "ewr", "teb", "hpn"]);
  assert.ok(line("- Airport transfers:")[0].startsWith("- Airport transfers: JFK, LaGuardia, Newark and Teterboro have a fixed price by vehicle class to or from Manhattan, and Westchester for cars,"));
  assert.doesNotMatch(line("- Westchester (HPN)")[0], /Sprinter/);
  assert.ok(!line("- Other airports and airfields:")[0].includes("Westchester"));
});

check("the Families and Holidays sections link their pages and carry no figure, since a build rewrites only the airport price section, and nothing names a closed street", () => {
  assert.doesNotMatch(TXT, /\bclos(?:ed|ures?)\b|\bclose to cars\b/i);
  const section = (name) => { const at = TXT.indexOf(`\n## ${name}\n`); assert.ok(at > 0, name); return TXT.slice(at, TXT.indexOf("\n## ", at + 1)); };
  for (const [name, page] of [["Families", "family-airport-transportation-nyc"], ["Holidays", "holiday-car-service-nyc"]]) {
    const body = section(name);
    assert.ok(body.includes(`Details: ${ORIGIN}/${page}\n`), name);
    assert.doesNotMatch(body.replace(/https?:\/\/\S+/g, " "), /\d/, name);
  }
});

check("no price that can go stale: no dollar figure outside the airport price section a build rewrites, prices link to /rates", () => {
  assert.ok(PRICED > 0 && OUTSIDE.length < TXT.length);
  assert.match(TXT.slice(PRICED), /\$\d/);
  assert.doesNotMatch(OUTSIDE, /\$\s*\d|\d+ ?(dollars|USD)\b/i);
  assert.ok(TXT.includes(`Prices: ${ORIGIN}/rates`));
});

check("plain copy: no em dash, en dash, semicolon, fail-list word or exclamation", () => {
  const prose = TXT.replace(/https?:\/\/\S+/g, " ");
  assert.doesNotMatch(prose, /[—–;]/);
  const fail = WORDS.fail.map(([name, source, flags]) => [name, new RegExp(source, flags || "i")]);
  assert.deepEqual(fail.filter(([, re]) => re.test(prose)).map(([name]) => name), []);
  assert.doesNotMatch(prose, /, not (a |an |the )?[a-z]+|, which\b/i);
});

if (failures) {
  console.error(`\n${failures} llms.txt test(s) failed`);
  process.exit(1);
}
console.log("\nAll llms.txt tests passed");
process.exit(0);
