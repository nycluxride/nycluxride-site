import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { TIP_PERCENTS, TIP_DEFAULT } from "../api/_rates.mjs";
import { TIP_SHARE, MAIL, ERRORS, REASONS, LABELS } from "../api/_copy.mjs";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const read = (f) => readFileSync(join(ROOT, f), "utf8");
const norm = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const cache = new Map();
const load = (f) => (cache.has(f) ? cache.get(f) : cache.set(f, new JSDOM(read(f)).window.document).get(f));
const graph = (doc) => [...doc.querySelectorAll('script[type="application/ld+json"]')].flatMap((s) => { const j = JSON.parse(s.textContent); return j["@graph"] || [j]; });
const content = (doc, sel) => doc.querySelector(sel)?.getAttribute("content");
const asset = (re) => read(`assets/${readdirSync(join(ROOT, "assets")).find((f) => re.test(f))}`);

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

const LUGGAGE = "We accommodate and help with extra luggage.";
const WELCOME = "Extra luggage welcome";
const FORM_PAGES = ["index.html", "book.html", "locations/jfk-airport.html", "locations/laguardia-airport.html", "locations/newark-airport.html", "locations/teterboro-airport.html"];
const AIRPORTS = {
  "locations/jfk-airport.html": "Chauffeur pickups at every JFK terminal, timed to your flight. Fixed prices by class, hourly bookings, car seats and dogs. Extra luggage welcome.",
  "locations/laguardia-airport.html": "LaGuardia black car service at a fixed price by class, with curbside pickups, meet and greet, car seats and dogs. Extra luggage welcome.",
  "locations/newark-airport.html": "Pickups at Newark Liberty Terminals A, B and C, timed to your flight, with the total shown before you book. Add child seats. Extra luggage welcome.",
  "locations/teterboro-airport.html": "Car service between Teterboro FBOs and any NYC address, with the total shown before you pay. Atlantic, Jet Aviation and Signature. Extra luggage welcome.",
};
const HOME_DESCRIPTION = "Luxury airport transfers and chauffeur service in NYC. Fixed prices to JFK, LaGuardia, Newark and Teterboro, and hourly rides. Extra luggage welcome.";
const BAG_LINES = {
  "locations/jfk-airport.html": "Tell us how many bags you have when you book, and we'll send the right class. We accommodate and help with extra luggage.",
  "locations/laguardia-airport.html": "With a family and a lot of luggage, an SUV is the easy choice. We accommodate and help with extra luggage.",
  "locations/newark-airport.html": "Count children and infants as passengers, and tell us how many bags you have when you book. We accommodate and help with extra luggage.",
  "locations/teterboro-airport.html": "has room for 10 large and 2 small bags. We accommodate and help with extra luggage.",
};
const FIVE = ["Low fares", `Tips optional, ${TIP_SHARE.short}`, "Child seats", "Pets welcome", WELCOME];
const TIP_SENTENCE = `, and the tip is optional, with ${TIP_SHARE.short}.`;
const outsideForm = (doc) => {
  const body = doc.body.cloneNode(true);
  body.querySelectorAll("#book-form, script, template, datalist, svg").forEach((e) => e.remove());
  return norm(body.textContent);
};
const count = (text, part) => text.split(part).length - 1;

check("the tip share copy is one source: the form, the price box, the receipt and the emails use TIP_SHARE, and the Stripe and receipt line labels stay Gratuity for your chauffeur", () => {
  assert.deepEqual(TIP_SHARE, { field: "100% goes to your chauffeur", paid: "100% of any tip goes to your chauffeur", short: "100% to your chauffeur" });
  assert.equal(MAIL.tip, `${TIP_SHARE.paid}.`);
  assert.deepEqual([LABELS.gratuity, LABELS.gratuityAmount, LABELS.gratuityDescription], ["Gratuity for your chauffeur ({rate}%)", "Gratuity for your chauffeur", "Paid in full to your chauffeur."]);
  assert.deepEqual([TIP_PERCENTS, TIP_DEFAULT], [[0, 10, 15, 20, 25], 0], "no tip option or default changed");
  assert.deepEqual([ERRORS.tip.text, ERRORS.tip_amount.text], ["Choose a tip from the list.", "Type the tip in whole dollars, or choose None."]);
  assert.equal(REASONS["too-many-bags"].text, "Choose a bigger car to see its price and book online.", "the request block under the note does not repeat the luggage line");
});

for (const file of FORM_PAGES) {
  const doc = load(file);
  check(`${file}: the tip field opens with Optional tip and ${TIP_SHARE.field}, before the choices, with None the only default and nothing chosen in the page`, () => {
    const tip = doc.getElementById("bk-tip");
    assert.ok(tip.matches("fieldset.bk-tip.bk-js-only"));
    assert.equal(tip.getAttribute("aria-describedby"), "bk-tip-h");
    assert.deepEqual([...tip.children].slice(0, 3).map((e) => e.id || e.tagName.toLowerCase()), ["legend", "bk-tip-h", "bk-tip-opts"]);
    assert.equal(norm(tip.querySelector("legend").textContent), "Optional tip");
    assert.equal(norm(doc.getElementById("bk-tip-h").textContent), `${TIP_SHARE.field}.`);
    assert.equal(doc.getElementById("bk-tip-opts").dataset.d, String(TIP_DEFAULT));
    assert.equal(doc.querySelectorAll("#bk-tip-opts *, [name=tip]:checked").length, 0);
    assert.deepEqual([norm(doc.getElementById("e-tip").textContent), norm(doc.getElementById("e-tip_amount").textContent)], [ERRORS.tip.text, ERRORS.tip_amount.text]);
    assert.doesNotMatch(norm(doc.getElementById("book-form").textContent), /gratuity/i);
  });
  check(`${file}: the bags step says ${LUGGAGE} in the hint and, where bags do not fit, before Choose a bigger car, and the request block under it does not repeat it`, () => {
    const hint = doc.getElementById("bk-bags-h");
    assert.ok(hint.matches("p.field__hint:not(.bk-js-only)"), "the hint shows without JavaScript too");
    assert.equal(norm(hint.textContent), `Bags are free. ${LUGGAGE} See what fits in each car (opens in a new tab)`);
    assert.equal(norm(hint.querySelector(".bk-lug").textContent), LUGGAGE);
    assert.equal(norm(doc.getElementById("bk-bagfit").textContent), `Too many bags for this car. ${LUGGAGE} Choose a bigger car.`);
    assert.equal(norm(doc.querySelector("#q-too-many-bags p").textContent), REASONS["too-many-bags"].text);
    assert.ok(!doc.getElementById("q-too-many-bags").textContent.includes(LUGGAGE));
  });
  check(`${file}: without JavaScript the form has no tip field to fill in, so no tip is sent, and the bag hint with ${LUGGAGE} stays`, () => {
    const form = doc.getElementById("book-form");
    assert.ok(form.querySelector("#bk-tip").closest(".bk-js-only"));
    assert.equal(form.querySelectorAll("input[name=tip]").length, 0);
    assert.equal(doc.getElementById("bk-bags-h").closest(".bk-js-only"), null);
  });
}

check(`pay.js and done.js: the price box and the receipt show the Stripe tip label as Tip with ${TIP_SHARE.field} under it in the price box, the trip rows say Tip, and the no-fit note and status say ${LUGGAGE} before Send us the trip`, () => {
  const pay = asset(/^pay\.[A-Za-z0-9_-]+\.js$/);
  assert.ok(pay.includes(`(/^Gratuity/.test(x[0])?' data-sub="${TIP_SHARE.field}"':"")+">"+ES(x[0].replace(/^Gratuity for your chauffeur/,"Tip"))+"</th>`));
  assert.ok(asset(/^done\.[A-Za-z0-9_-]+\.js$/).includes('tr=(a,c)=>"<tr><th scope=row>"+a.replace(/^Gratuity for your chauffeur/,"Tip")+"</th>'));
  assert.ok(pay.includes('rw("Tip",(t=>') && pay.includes('car:"car",gratuity:"tip"}') && pay.includes('tip_amount:"tip amount"'));
  assert.ok(pay.includes(`BN="Too many bags for any of our cars. ${LUGGAGE} Send us the trip.",BQ="Too many bags for any of our cars. Send us the trip.",`) && pay.includes('tc(p,r=="too-many-bags"&&!y?BQ:p.dataset.t)'), "the request block under the no-fit note does not repeat the luggage line");
  assert.ok(!/Gratuity: |gratuity amount/.test(pay.replace(/l\.push\("Gratuity: "/, "")), "only the message line to the dispatcher keeps Gratuity");
  const css = asset(/^book\.[A-Za-z0-9_-]+\.css$/);
  assert.ok(css.includes(".bk-lines th[data-sub]::after{content:attr(data-sub);display:block;"));
  assert.ok(css.includes(".bk-xr__d:has(#bk-bagfit:not([hidden])) .bk-lug{display:none}"), "the hint drops its luggage line while the no-fit note shows it in the same sheet");
  assert.ok(css.includes("@media (min-width:600px) and (max-width:1023px){.banner--book .trust{margin-inline:24px}.trust__more{max-inline-size:560px;margin-inline:auto}}"), "on tablets the five points wrap three and two");
});

check("booking-confirmed.html: the receipt says 100% of any tip goes to the chauffeur, between the lines and the notes", () => {
  const doc = load("booking-confirmed.html");
  const p = doc.getElementById("cf-tip");
  assert.equal(norm(p.textContent), MAIL.tip);
  assert.ok(p.previousElementSibling.matches("table.bk-lines") && p.nextElementSibling.id === "cf-notes" && p.closest("#cf-receipt"));
});

check("index.html: the hero's third promise is the optional tip and its fourth Extra luggage welcome, the trust section lists the owner's five points in a few plain words, and each point is said once on the page, the tip and the luggage twice", () => {
  const doc = load("index.html");
  const hero = [...doc.querySelectorAll("section.hero > ul.hero__promise > li")];
  assert.deepEqual([hero.length, norm(hero[2].querySelector("p").innerHTML), hero[2].querySelector("use").getAttribute("href")], [4, `<b>${FIVE[1]}</b>`, "#i-check"]);
  assert.deepEqual([norm(hero[3].querySelector("p").innerHTML), hero[3].querySelector("use").getAttribute("href")], [`<b>${WELCOME}</b>`, "#i-check"]);
  assert.deepEqual([...doc.querySelectorAll("section.trust > ul.trust__more > li")].map((li) => norm(li.textContent)), FIVE);
  const text = outsideForm(doc);
  for (const point of ["Low fares", "Pets welcome"]) assert.equal(count(text, point), 1, point);
  for (const point of [FIVE[1], WELCOME]) assert.equal(count(text, point), 2, `${point}: the hero promise and the trust row`);
});

check(`index.html and the four airport pages: the description and og:description name ${WELCOME}. once, within budget, and the airport Service JSON-LD description equals it`, () => {
  const home = load("index.html");
  assert.deepEqual([content(home, 'meta[name="description"]'), content(home, 'meta[property="og:description"]')], [HOME_DESCRIPTION, HOME_DESCRIPTION]);
  assert.ok(HOME_DESCRIPTION.length <= 154);
  for (const [file, want] of Object.entries(AIRPORTS)) {
    const doc = load(file);
    assert.deepEqual([content(doc, 'meta[name="description"]'), content(doc, 'meta[property="og:description"]')], [want, want], file);
    assert.ok(want.length <= 160 && count(want, `${WELCOME}.`) === 1, file);
    const service = graph(doc).find((n) => n["@type"] === "Service");
    if (file !== "locations/teterboro-airport.html") assert.equal(service.description, want, file);
    else assert.ok(!service.description.includes(WELCOME), "the Teterboro Service text was never the description");
    assert.ok(norm(doc.title).length <= 59, file);
  }
});

for (const [file, line] of Object.entries(BAG_LINES))
  check(`${file}: the bag paragraph ends with ${LUGGAGE}, its one mention outside the booking form`, () => {
    const text = outsideForm(load(file));
    assert.ok(text.includes(line), line);
    assert.equal(count(text, LUGGAGE), 1);
  });

check("faq.html: the extra luggage question closes the Fleet and amenities group, built from the bag facts, equal in the page and in JSON-LD, and the tolls answer says tips are optional with 100% to the chauffeur", () => {
  const doc = load("faq.html");
  const q = doc.getElementById("q-extra-luggage");
  assert.equal(q.previousElementSibling.id, "q-smoking");
  assert.equal(q.nextElementSibling, null, "it closes the Fleet and amenities group");
  const want = "Yes. We accommodate and help with extra luggage. Each class lists the bags it takes, and the SUVs and Sprinters take more than the sedans. If your bags don't fit, the booking form offers a bigger car, or you can send us the trip.";
  const ld = Object.fromEntries(graph(doc).filter((n) => n["@type"] === "FAQPage").flatMap((n) => n.mainEntity).map((x) => [x.name, x.acceptedAnswer.text]));
  assert.deepEqual([norm(q.querySelector("summary").textContent), norm(q.querySelector(".acc__body").textContent), ld["Do you help with extra luggage?"]], ["Do you help with extra luggage?", want, want]);
  assert.deepEqual([...q.querySelectorAll("a")].map((a) => a.getAttribute("href")), ["/extra-luggage-car-service-nyc", "#q-passengers-and-bags"]);
  const tolls = norm(doc.querySelector("#q-tolls-and-gratuity .acc__body").textContent);
  assert.ok(tolls.endsWith(`Tips are optional, and ${TIP_SHARE.field}.`) && ld["Are tolls and tips included in the rate?"] === tolls);
  assert.equal(content(doc, 'meta[name="description"]'), "Answers on booking notice, cancellation, meet and greet, flight tracking, waiting time, vehicle capacity, tolls, tips and corporate accounts.");
});

check("rates.html: the Tip fact says 100% goes to the chauffeur, the Bags fact says bags are free and we accommodate and help with extra luggage, the add-on lines say tip, and the JFK answer says the tip goes 100% to the chauffeur in the page and in JSON-LD", () => {
  const doc = load("rates.html");
  const facts = Object.fromEntries([...doc.querySelectorAll("#add-ons dt")].map((dt) => [norm(dt.textContent), norm(dt.nextElementSibling.textContent)]));
  assert.equal(facts.Tip, `Optional, and ${TIP_SHARE.field}. Choose 10%, 15%, 20% or 25% of the fare, or your own amount, before you pay`);
  assert.equal(facts.Bags, "Free. We accommodate and help with extra luggage");
  assert.equal(facts.Gratuity, undefined);
  assert.equal(count(norm(doc.body.textContent), "pets and your tip are added when you book."), 3);
  const ld = graph(doc).filter((n) => n["@type"] === "FAQPage").flatMap((n) => n.mainEntity).find((x) => x.name === "How much is a car from Manhattan to JFK?").acceptedAnswer.text;
  assert.ok(ld.endsWith(`A tip is optional and ${TIP_SHARE.field}.`) && norm(doc.body.textContent).includes(ld));
});

check("about, contact, schedule and the blog posts that state the tip policy say it is optional with 100% to the chauffeur, and no page says the tip is up to you", () => {
  for (const file of ["about.html", "contact.html", "schedule.html"]) assert.ok(norm(load(file).body.textContent).includes(TIP_SENTENCE), file);
  const tip = [...load("about.html").querySelectorAll("dt")].find((dt) => norm(dt.textContent) === "Tip");
  assert.equal(norm(tip.nextElementSibling.textContent), `Optional, and ${TIP_SHARE.field}. Chosen when you book, with None as the default.`);
  const files = [...readdirSync(ROOT).filter((f) => f.endsWith(".html")), ...readdirSync(join(ROOT, "blog")).map((f) => `blog/${f}`), ...readdirSync(join(ROOT, "locations")).map((f) => `locations/${f}`)];
  assert.deepEqual(files.filter((f) => /tip is up to you/i.test(read(f))), []);
});

if (failures) {
  console.error(`\n${failures} owner points assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll owner points tests passed");
process.exit(0);
