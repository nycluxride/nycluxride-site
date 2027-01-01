import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const { HEADINGS, REASONS } = await import(pathToFileURL(join(ROOT, "api", "_copy.mjs")).href);
const read = (f) => readFileSync(join(ROOT, f), "utf8");
const asset = (prefix) => read(join("assets", readdirSync(join(ROOT, "assets")).find((f) => f.startsWith(prefix))));
const PAY = asset("pay.");
const CSS = asset("book.");
const HOSTS = ["book.html", "index.html", "locations/jfk-airport.html", "locations/laguardia-airport.html", "locations/newark-airport.html", "locations/teterboro-airport.html"];
const OFFER = /reserve|without paying|pay later|confirm your booking/i;
const ASK = "Ask us about this trip";
const HIDE = ".bk.is-js #bk-go:has(#q-mail.btn--ghost)>.bk-alt,.bk:not(.is-js):not(:has(:is(.bk-q,#e-sprinter-notice,#e-first-notice,#e-form):target)) .bk-alt,.bk.is-js:has(#q-mail.btn--ghost) :is(#q-body,#bk-bar-mail){display:none}";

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
const form = (f) => new JSDOM(read(f)).window.document.getElementById("book-form");

check("no booking form offers to reserve without paying: Book and pay online is followed by the fix button and the contact buttons with no Or reserve without paying now line, the buttons read Email us and WhatsApp us, and every contact block asks about the trip, the same on all six pages", () => {
  const go = HOSTS.map((f) => form(f).querySelector("#bk-go").outerHTML);
  assert.equal(new Set(go).size, 1, "the same #bk-go on the six pages");
  for (const f of HOSTS) {
    const d = form(f);
    assert.equal(d.querySelector(".bk-alt__h"), null, f);
    assert.doesNotMatch(d.textContent, OFFER, f);
    assert.deepEqual([...d.querySelector("#bk-go").children].slice(0, 5).map((e) => e.id || e.className), ["bk-next", "bk-submit", "bk-fix", "bk-alt", "bk-nopay"], f);
    assert.deepEqual([...d.querySelectorAll(".bk-alt > a")].map((a) => [a.id, a.textContent, a.className]), [["q-mail", "Email us", "btn btn--ghost"], ["q-wa", "WhatsApp us", "btn btn--ghost"]], f);
    assert.equal(d.querySelector("#bk-bar-mail").textContent, "Email us", f);
    for (const k of Object.keys(REASONS).filter((k) => REASONS[k].group === "phone")) assert.equal(d.querySelector(`#q-${k} h3`).textContent, ASK, `${f} ${k}`);
    assert.equal(d.querySelector("#q-hours-range p").textContent, REASONS["hours-range"].text, f);
  }
  assert.equal(HEADINGS.phone, ASK);
  assert.equal(REASONS["hours-range"].text, "You can book 3 to 12 hours online. For more than 12 hours, email or WhatsApp us.");
});

check("book.css shows Email us and WhatsApp us only where the site cannot book the trip online: hidden with JavaScript while Email us is an outline button, hidden without JavaScript unless a request block or the Sprinter, First Class or form error is the target, and the Or reserve heading rule is gone", () => {
  assert.ok(CSS.includes(HIDE));
  assert.ok(CSS.includes("#bk-go.is-far .bk-alt,.bk-bar.is-far>#bk-bar-mail{display:none}"));
  assert.ok(CSS.includes(":is(.bk:not(.is-js),#bk-go:has(#q-mail:not(.btn--ghost))) .bk-alt .sr-only{display:contents;white-space:normal}"), "the main contact buttons read Email us and WhatsApp us");
  assert.doesNotMatch(CSS, /bk-alt__h|\.bk-alt:has\(#q-mail\.btn--ghost\)\{grid-template-columns/);
});

check("pay.js never promises to confirm a booking before payment, and a state another car fixes drops the or send us the trip ending from the seats, child seats and one adult texts", () => {
  assert.doesNotMatch(PAY, OFFER);
  assert.ok(PAY.includes(`"Press send there, and we'll reply "+(P.hidden?"with the fare and a payment link.":"with a payment link.")`));
  assert.ok(PAY.includes('QZ=()=>{let y=!!fc(+PA.value);Z("#q-seats>p,#q-child-seats>p,#q-one-adult>p",e=>(e.dataset.t||(e.dataset.t=e.textContent),tc(e,y?e.dataset.t.replace(/,? or send (us )?the trip( for a price)?\\./,"."):e.dataset.t)),Q)}'));
  const d = form("book.html");
  const strip = (id) => d.querySelector(`#${id} p`).textContent.replace(/,? or send (us )?the trip( for a price)?\./, ".");
  assert.deepEqual(["q-seats", "q-child-seats", "q-one-adult"].map(strip), ["This car doesn't seat that many people. Choose a larger car.", "An Executive Sedan, Electric Class or First Class takes 1 child seat, an SUV up to 3, none with 6 passengers. Choose another car.", "With only 1 adult, an SUV takes up to 2 child seats. With 2 adults, choose 5 passengers. Otherwise choose another car."]);
});

check("the new copy is short and plain: no em dash, en dash or semicolon", () => {
  for (const t of [ASK, "Email us", "WhatsApp us", REASONS["hours-range"].text, "Press send there, and we'll reply with a payment link."]) assert.doesNotMatch(t, /[–—;]/, t);
});

if (failures) {
  console.error(`\n${failures} no-reserve check(s) failed`);
  process.exit(1);
}
console.log("\nAll no-reserve checks passed");
