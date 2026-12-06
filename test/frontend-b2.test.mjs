import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const { HEADINGS, REASONS, CODE_COPY } = await import(pathToFileURL(join(ROOT, "api", "_copy.mjs")).href);
const read = (f) => readFileSync(join(ROOT, f), "utf8");
const asset = (prefix) => read(join("assets", readdirSync(join(ROOT, "assets")).find((f) => f.startsWith(prefix))));
const PAY = asset("pay.");
const CSS = asset("book.");
const HOSTS = ["book.html", "index.html", "locations/jfk-airport.html", "locations/laguardia-airport.html", "locations/newark-airport.html", "locations/teterboro-airport.html"];
const OFFER = /reserve|without paying|pay later|request without|confirm your booking/i;
const ASK = "Ask us about this trip";
const STEP_Q = "Send us the trip";
const HELD_EARLY = "This code is in use right now. If you started paying with it, enter your email and phone first.";
const NEW_COPY = [ASK, STEP_Q, HELD_EARLY, "Email us", "WhatsApp us", REASONS["hours-range"].text, "with a payment link."];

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

check("the six booking pages carry the same step line: each step count is followed by a hidden Send us the trip line for a trip the site cannot book online", () => {
  for (const f of HOSTS) {
    const d = form(f);
    for (const [id, step] of [["bk-opt-h", "Step 1 of 2"], ["bk-det-h", "Step 2 of 2"]]) {
      const spans = [...d.querySelector(`#${id}`).children];
      assert.deepEqual(spans.map((s) => [s.tagName, s.className, s.textContent]), [["SPAN", "bk-stepno", step], ["SPAN", "bk-stepq", STEP_Q]], `${f} ${id}`);
    }
  }
});

check("no booking form offers to reserve or book without paying: no Or reserve without paying now line, no to reserve labels, and the contact blocks ask about the trip", () => {
  for (const f of HOSTS) {
    const d = form(f);
    assert.equal(d.querySelector(".bk-alt__h"), null, f);
    assert.doesNotMatch(d.textContent, OFFER, f);
    assert.deepEqual([...d.querySelectorAll(".bk-alt > a")].map((a) => [a.id, a.textContent]), [["q-mail", "Email us"], ["q-wa", "WhatsApp us"]], f);
    assert.equal(d.querySelector("#bk-bar-mail").textContent, "Email us", f);
    const phone = Object.keys(REASONS).filter((k) => REASONS[k].group === "phone");
    for (const k of phone) assert.equal(d.querySelector(`#q-${k} h3`).textContent, ASK, `${f} ${k}`);
    assert.equal(d.querySelector("#q-hours-range p").textContent, REASONS["hours-range"].text, f);
  }
  assert.equal(HEADINGS.phone, ASK);
  assert.equal(REASONS["hours-range"].text, "You can book 3 to 12 hours online. For more than 12 hours, email or WhatsApp us.");
});

check("book.css shows every Sprinter card at once and has no rule left for the 4 more Sprinters row", () => {
  assert.doesNotMatch(CSS, /is-sx|bk-sx/);
  assert.doesNotMatch(CSS, /\.bk-cards:not\([^)]*\)>\.bk-card:is\(\[for=bk-c-sprinter/);
  assert.ok(CSS.includes(".bk-cards.is-big>:is(.bk-card:has(>[value=sprinter]),.bk-card:has(>[value=sprinter])+:is(#bk-bagfit,#bk-busy)){order:-1}"), "past every car's seats the Sprinters still lead");
});

check("book.css swaps Step 1 of 2 for Send us the trip at the same size only while Email us is the main action, and shows the contact buttons only then", () => {
  assert.ok(CSS.includes(".bk-stepno,.bk-stepq{display:block;margin-bottom:8px;font:var(--t5);letter-spacing:.15px;color:var(--muted)}"));
  assert.ok(CSS.includes(".bk-stepq,.bk.is-js:has(#q-mail:not(.btn--ghost)) .bk-stepno{display:none}"));
  assert.ok(CSS.includes(".bk.is-js:has(#q-mail:not(.btn--ghost)) .bk-stepq{display:block}"));
  assert.ok(!CSS.includes(".bk-stepno{visibility:hidden}"));
  assert.ok(CSS.includes(".bk.is-js #bk-go:has(#q-mail.btn--ghost)>.bk-alt,.bk:not(.is-js):not(:has(:is(.bk-q,#e-sprinter-notice,#e-first-notice,#e-form):target)) .bk-alt,.bk.is-js:has(#q-mail.btn--ghost) :is(#q-body,#bk-bar-mail){display:none}"));
  assert.doesNotMatch(CSS, /bk-alt__h/);
});

check("pay.js has no 4 more Sprinters row, never promises to confirm a booking without payment, and handles the code messages", () => {
  assert.doesNotMatch(PAY, /more Sprinters|bk-sx|is-sx|confirm your booking/);
  assert.equal(PAY.split(HELD_EARLY).length - 1, 1);
  assert.ok(PAY.includes('e.reason=="held"&&!(vt(E.email)&&vt(E.phone))?'), "the email and phone hint only while either is empty");
  assert.ok(PAY.includes('tc(N("code-x"),"Clear"),tc(N("code-m"),""),$("price-save").hidden=!0,CT(qt),pQ());'), "a code refused at Pay drops the applied line and prices again without it");
  assert.ok(PAY.includes('x.hidden=!g&&!e&&!cs($("e-code"),"is-on");'), "Clear stays under a refused code after the new prices");
  assert.equal(CODE_COPY.reasons.held, "This code is in use right now. Try again in 30 minutes.");
});

check("the new copy is plain: no em dash, en dash or semicolon", () => {
  for (const t of NEW_COPY) assert.doesNotMatch(t, /[–—;]/, t);
});

if (failures) {
  console.error(`\n${failures} frontend-b2 check(s) failed`);
  process.exit(1);
}
console.log("\nAll frontend-b2 checks passed");
