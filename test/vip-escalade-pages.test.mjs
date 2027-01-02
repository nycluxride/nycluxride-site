import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { CLASSES, VEHICLES, LUGGAGE_FITS, NOTICE_MINUTES } from "../api/_rates.mjs";

const ROOT = process.env.SITE_ROOT || join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const ORIGIN = "https://www.nycluxride.com";
const VIP = "vip-transportation-nyc.html", ESC = "cadillac-escalade-chauffeur-service-nyc.html";
const BOOKING = {
  [VIP]: ["/book?trip-type=hour&hours=4&class=vip", "/book?trip-type=return&class=vip"],
  [ESC]: ["/book?trip-type=return&class=premium", "/book?trip-type=return&class=vip", "/book?trip-type=hour&hours=3&class=premium", "/book?trip-type=hour&hours=3&class=vip", "/book?trip-type=return&class=premium"],
};
const CLOSING = { [VIP]: "/book?trip-type=hour&hours=4&class=vip", [ESC]: "/book?trip-type=return&class=premium" };
const SECTIONS = {
  [VIP]: ["plan", "sign", "arrivals", "car", "party", "evening"],
  [ESC]: ["two-classes", "which", "esv", "not-an-escalade", "trips"],
};
const CARDS = {
  [VIP]: ["/cadillac-escalade-chauffeur-service-nyc", "/concert-sporting-event-transportation-nyc", "/private-jet-car-service-nyc"],
  [ESC]: ["/vip-transportation-nyc", "/luxury-shopping-car-service-nyc", "/fleet"],
};
const norm = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const read = (file) => readFileSync(join(ROOT, file), "utf8");
const docs = new Map([VIP, ESC, "book.html"].map((f) => [f, new JSDOM(read(f)).window.document]));
const mainText = (file) => {
  const main = docs.get(file).querySelector("main").cloneNode(true);
  for (const n of main.querySelectorAll("#book-form, script, style, svg")) n.remove();
  return norm(main.textContent);
};
const everything = (file) => {
  const d = docs.get(file);
  return [d.title, ...[...d.querySelectorAll("meta[content]")].map((m) => m.content), mainText(file), ...[...d.querySelectorAll('script[type="application/ld+json"]')].slice(1).map((s) => s.textContent)].join(" ");
};
const section = (file, id) => {
  const out = [];
  for (let n = docs.get(file).getElementById(id).nextElementSibling; n && n.tagName !== "H2"; n = n.nextElementSibling) out.push(n);
  return out;
};
const said = (file, id) => norm(section(file, id).map((n) => n.textContent).join(" "));
const answer = (file, id) => norm(docs.get(file).querySelector(`#${id} .acc__body`).textContent);
const bags = (cls) => {
  const [{ large, small }] = LUGGAGE_FITS[cls];
  return `${large} large and ${small} small bags`;
};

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

for (const file of [VIP, ESC]) {
  const d = docs.get(file);
  check(`${file}: its sections, in order, and the questions after them`, () => {
    assert.deepEqual([...d.querySelectorAll("main .prose.c1-8 > h2")].map((h) => h.id), SECTIONS[file]);
    assert.ok(d.querySelector("main #faq details"));
  });
  check(`${file}: each booking link in the copy is a planned one with its class, the closing button opens the main one and the box button opens /book`, () => {
    assert.deepEqual([...d.querySelectorAll('main .prose.c1-8 a[href^="/book?"]')].map((a) => a.getAttribute("href")).sort(), [...BOOKING[file]].sort());
    assert.equal(d.querySelector(".section--close .btn-row a.btn").getAttribute("href"), CLOSING[file]);
    assert.equal(d.querySelector("main aside.rail a.btn").getAttribute("href"), "/book");
    for (const href of BOOKING[file]) {
      const q = new URL(href, ORIGIN).searchParams;
      assert.ok(CLASSES[q.get("class")], href);
      assert.ok(["return", "hour"].includes(q.get("trip-type")), `${href} leaves the kind of trip to the last search in the tab`);
      if (q.has("hours")) assert.equal(q.get("trip-type"), "hour", href);
    }
  });
  check(`${file}: three cards, each to the planned page with a name and one line`, () => {
    const cards = [...d.querySelectorAll("main a.loc-card")];
    assert.deepEqual(cards.map((a) => a.getAttribute("href")), CARDS[file]);
    for (const a of cards) assert.ok(norm(a.querySelector("h3.loc-card__name").textContent) && norm(a.querySelector("p.loc-card__fact").textContent));
  });
  check(`${file}: no two links in the copy share their words and open different pages`, () => {
    const seen = new Map();
    for (const a of d.querySelectorAll("main .prose.c1-8 a[href]")) {
      const words = norm(a.textContent).toLowerCase();
      assert.equal(seen.get(words) ?? a.getAttribute("href"), a.getAttribute("href"), words);
      seen.set(words, a.getAttribute("href"));
    }
  });
  check(`${file}: no word on guards, famous riders, drinks, signed promises, licences or insurance, no review, no years in business and no Sprinter in its own copy`, () => {
    const own = everything(file).replace("3 hours for a Sprinter.", "");
    assert.doesNotMatch(own, /\b(security|bodyguards?|guards?|armou?red|celebrit(y|ies)|champagne|drinks?|NDA|confidential(ity)?|non-disclosure|discreet|licen[cs]ed?|insured|insurance|authority|DOT|partners?)\b/i);
    assert.doesNotMatch(own, /\b(reviews?|stars|rated|4\.9|5\.0|15 years|experienced|guaranteed?|best|Sprinter)\b/i);
    assert.doesNotMatch(own, /\$(?!20 per seat)/);
  });
  check(`${file}: seats and bags are the ones the booking rules give the class`, () => {
    for (const cls of ["premium", "vip"]) assert.deepEqual([CLASSES[cls].seats, bags(cls)], [6, "3 large and 2 small bags"]);
    assert.ok(mainText(file).includes(`6 passengers with ${bags("vip")}`));
  });
  check(`${file}: the photo caption names the car in the photo${file === VIP ? ", without the class the page does not sell" : " and its own class"}`, () => {
    assert.equal(norm(d.querySelector("main figcaption.slate").textContent), file === VIP ? VEHICLES.premium.model : `${VEHICLES.premium.model} ${CLASSES.premium.name}`);
  });
}

check("the VIP page names the VIP First Class SUV by the model in the rates and says so in the box, the section, the answer and the meta", () => {
  const model = VEHICLES.vip.model;
  const d = docs.get(VIP);
  assert.equal(norm(d.querySelector("aside.rail dl.facts--lead dd").textContent), `${model}, up to ${CLASSES.vip.seats} passengers.`);
  assert.ok(said(VIP, "car").includes(`Choose ${CLASSES.vip.name} when you book, and the car is a ${model}.`));
  assert.ok(answer(VIP, "q-vip-car").startsWith(`A ${model}, for up to ${CLASSES.vip.seats} passengers with ${bags("vip")}.`));
  assert.ok(d.querySelector('meta[name="description"]').content.includes(model));
});

check("what the VIP page says about the sign is what the booking form does: the field's name, any words, the rider's name when it is blank, and the five airports with meet and greet", () => {
  const book = docs.get("book.html");
  const input = book.getElementById("bk-sign");
  assert.ok(norm(book.querySelector('label[for="bk-sign"]').textContent).startsWith("Name for the sign"));
  assert.deepEqual([input.type, input.getAttribute("pattern"), input.maxLength], ["text", null, 45]);
  assert.ok(norm(book.getElementById("bk-sign-h").textContent).includes("Leave it blank to use the rider's name."));
  assert.ok(said(VIP, "sign").includes("The sign shows what you type under Name for the sign. Initials or a company name work too. If you leave it blank, the sign shows the rider's name."));
  assert.ok(said(VIP, "sign").includes("at JFK, LaGuardia, Newark, Teterboro or Westchester"));
  assert.ok(said(VIP, "sign").includes("any airport parking is charged after the ride"));
});

check("what the VIP page tells an assistant to do matches the booking form: Someone else is riding, the full name and the mobile with its country code, and notes the driver reads", () => {
  const form = norm(docs.get("book.html").querySelector("main").textContent);
  for (const words of ["Someone else is riding", "Passenger's full name", "Passenger's mobile number", "Passenger's country code", "Notes for your driver"]) assert.ok(form.includes(words), words);
  const plan = said(VIP, "plan");
  for (const words of ["Choose Someone else is riding, and the form asks for both.", "pick its country code", "Your driver reads them.", "Keep prices out"]) assert.ok(plan.includes(words), words);
  assert.equal(section(VIP, "plan").find((n) => n.tagName === "UL").children.length, 5);
});

check("each private terminal line of the VIP page carries subject to airport access and rules", () => {
  const lines = [...docs.get(VIP).querySelectorAll("main p, main dd, main li")].map((n) => norm(n.textContent)).filter((t) => /aircraft|lobby/i.test(t));
  assert.equal(lines.length, 2);
  for (const line of lines) assert.match(line, /in the lobby or at the aircraft, subject to airport access and rules\./);
});

check("the Escalade table sets the two classes side by side with the models, seats and bags of the rates, and each booking link names its class for screen readers", () => {
  const table = docs.get(ESC).querySelector("#two-classes ~ .table-scroll table");
  const text = (n) => norm(n.textContent);
  assert.deepEqual([...table.querySelectorAll("thead th")].map(text), ["Class", CLASSES.premium.name, CLASSES.vip.name]);
  const rows = Object.fromEntries([...table.querySelectorAll("tbody tr")].map((tr) => [text(tr.querySelector("th[scope=row]")), [...tr.querySelectorAll("td")]]));
  assert.deepEqual(Object.keys(rows), ["The car", "Passengers", "Bags", "Airport ride", "By the hour"]);
  assert.deepEqual(rows["The car"].map(text), [VEHICLES.premium.model, VEHICLES.vip.model]);
  assert.deepEqual(rows.Passengers.map(text), ["premium", "vip"].map((c) => `Up to ${CLASSES[c].seats}`));
  assert.deepEqual(rows.Bags.map(text), ["premium", "vip"].map((c) => `${LUGGAGE_FITS[c][0].large} large, ${LUGGAGE_FITS[c][0].small} small`));
  for (const [name, start] of [["Airport ride", "Book a ride in a "], ["By the hour", "Book by the hour in a "]]) assert.deepEqual(rows[name].map(text), [`${start}${CLASSES.premium.name}`, `${start}${CLASSES.vip.name}`]);
  assert.equal(docs.get(ESC).getElementById(table.parentElement.getAttribute("aria-labelledby")).tagName, "CAPTION");
});

check("the Escalade page gives a model year to the VIP First Class SUV alone", () => {
  for (const sentence of everything(ESC).split(/(?<=[.?!])\s+/).filter((s) => /\b20\d\d\b/.test(s))) assert.match(sentence, /2026 or 2027/);
  for (const p of docs.get(ESC).querySelectorAll("main p")) if (/\b20\d\d\b/.test(p.textContent)) assert.match(norm(p.textContent), /VIP/);
});

check("the Escalade page promises the long ESV in the VIP First Class SUV alone, as dispatch may send any Escalade in the Business Premium SUV class: outside the photo caption and the model row of the table, each sentence with ESV explains the word or names VIP", () => {
  const d = docs.get(ESC), main = d.querySelector("main").cloneNode(true);
  for (const n of main.querySelectorAll("#book-form, script, style, svg, figcaption, tbody tr:first-child")) n.remove();
  const blocks = [d.title, ...[...d.querySelectorAll("meta[content]:not([property='og:image:alt'])")].map((m) => m.content), ...[...main.querySelectorAll("h1, h2, h3, p, li, dd, td, summary")].map((n) => norm(n.textContent)), ...JSON.parse([...d.querySelectorAll('script[type="application/ld+json"]')][1].textContent)["@graph"].flatMap((n) => [n.name, n.description, ...(n.mainEntity || []).flatMap((q) => [q.name, q.acceptedAnswer.text])]).filter(Boolean)];
  const esv = blocks.flatMap((b) => b.split(/(?<=[.?!])\s+/)).filter((s) => /\bESV\b/.test(s));
  assert.ok(esv.length >= 4);
  for (const s of esv) assert.match(s, /VIP|^What ESV means$|^ESV is the longer one/, s);
  assert.equal(answer(ESC, "q-esc-class"), `${CLASSES.premium.name} or ${CLASSES.vip.name}. Both are a Cadillac Escalade. In the VIP class the car is a 2026 or 2027 Escalade ESV.`);
});

check("the Escalade page sends nobody to the Business SUV for an Escalade: the cars it names there are the class's cars in the rates, and no Escalade is among them", () => {
  const cars = Object.values(VEHICLES).filter((v) => v.cls === "suv").map((v) => v.model);
  assert.deepEqual(cars.filter((m) => /Escalade/.test(m)), []);
  const text = said(ESC, "not-an-escalade");
  assert.ok(text.startsWith(`Don't choose ${CLASSES.suv.name}. That class is a `));
  for (const model of cars) assert.ok(text.includes(model), model);
  assert.match(VEHICLES.electric.model, /^Cadillac Lyriq/);
  assert.ok(text.includes(`takes up to ${CLASSES.electric.seats} passengers with 2 large bags and 1 small bag`));
});

check("the bag mixes on the Escalade page are mixes the class takes", () => {
  const mixes = LUGGAGE_FITS.premium.map(({ large, medium, small }) => [large, medium, small].join());
  for (const mix of ["3,0,2", "0,4,2", "0,0,6"]) assert.ok(mixes.includes(mix), mix);
  assert.deepEqual(LUGGAGE_FITS.vip, LUGGAGE_FITS.premium);
  assert.ok(said(ESC, "esv").includes("3 large and 2 small bags. Other mixes fit too, like 4 medium and 2 small bags or 6 small ones."));
});

check("both classes book online 30 minutes ahead, as the box says for every class but First Class and the Sprinters", () => {
  assert.deepEqual([NOTICE_MINUTES.premium, NOTICE_MINUTES.vip], [30, 30]);
});

check("the share images of both pages are on disk", () => {
  for (const file of [VIP, ESC]) assert.ok(existsSync(join(ROOT, new URL(docs.get(file).querySelector('meta[property="og:image"]').content).pathname)), file);
});

if (failures) {
  console.error(`\n${failures} VIP and Escalade page test(s) failed`);
  process.exit(1);
}
console.log("\nAll VIP and Escalade page tests passed");
process.exit(0);
