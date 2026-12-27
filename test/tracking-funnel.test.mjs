import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const SRC = readFileSync(fileURLToPath(new URL("../assets/tracking.js", import.meta.url)), "utf8");
const PRIVACY = readFileSync(fileURLToPath(new URL("../privacy-policy.html", import.meta.url)), "utf8");
const SITEMAP = readFileSync(fileURLToPath(new URL("../sitemap.xml", import.meta.url)), "utf8");
const ADS_ID = "AW-18190711813";
const GA4_ID = "G-9MT2ZW7LPV";
const GA4 = { send_to: GA4_ID };
const LABELS = { book_now_click: "0YD2COGt8L8cEIX4gOJD", call_click: "Sz9RCOSt8L8cEIX4gOJD", whatsapp_click: "yIstCOet8L8cEIX4gOJD" };
const FUNNEL = ["view_item_list", "begin_checkout", "add_payment_info"];

function boot(url, body = "", nav = null) {
  const dom = new JSDOM(`<!doctype html><html><body>${body}</body></html>`, { url, runScripts: "outside-only" });
  const { window } = dom;
  const calls = [];
  window.performance.getEntriesByType = (type) => (type === "navigation" && nav ? [{ type: nav }] : []);
  window.NLR_ADS_ID = ADS_ID;
  window.nlrGtag = (...args) => calls.push(JSON.parse(JSON.stringify(args)));
  window.eval(SRC);
  window.document.addEventListener("click", (e) => e.preventDefault());
  return { window, calls };
}

const tick = (window) => new Promise((r) => window.setTimeout(r, 0));
const step = async (window, s) => {
  window.document.getElementById("book-form").setAttribute("data-step", s);
  await tick(window);
};
const click = (window, sel) => window.document.querySelector(sel).dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
const submit = (window, sel) => {
  const b = window.document.querySelector(sel);
  b.form.addEventListener("submit", (e) => e.preventDefault());
  b.form.requestSubmit(b);
};
const pay = (window) => window.document.getElementById("book-form").dispatchEvent(new window.Event("nlr:pay"));
const named = (calls, name) => calls.filter((c) => c[0] === "event" && c[1] === name);
const funnel = (calls) => calls.filter((c) => c[0] === "event" && FUNNEL.includes(c[1]));

const LINKS = '<a id="book" href="/book">Book a car</a><a id="tel" href="tel:+16467750556">Call</a><a id="wa" href="https://wa.me/16467750556">WhatsApp</a><a id="mail" href="mailto:info@nycluxride.com">Email</a>';
const FULL = (stepName) => `<form id="book-form" class="bk" method="post" action="/api/book" data-step="${stepName}"><input name="name" value="Ana Lopez"><input name="email" value="ana.lopez@example.com"><input name="phone" value="2125550123"><input name="from_text" value="350 5th Ave, New York, NY 10118"><button class="btn" id="bk-view" type="submit" name="action" value="options">View prices</button><button class="btn" id="bk-next" type="button">Continue</button><button class="btn" id="bk-submit" type="submit" name="action" value="pay">Book and pay online</button><div id="bk-bar"><button class="btn" id="bk-bar-go" type="button">Continue</button></div></form>`;
const SEARCH = '<form id="book-form" class="bk bk--go" method="get" action="/book#from-search" data-step="search"><button class="btn" id="bk-view" type="submit" name="action" value="options">View prices</button></form>';

let failures = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    console.error(`  FAIL ${name}\n       ${String(err.message).split("\n").slice(0, 12).join("\n       ")}`);
  }
}

await test("item 6: book_now_click, call_click and whatsapp_click go to GA4 only, and each Ads click conversion keeps its own label", async () => {
  const { window, calls } = boot("https://www.nycluxride.com/rates", LINKS);
  for (const id of ["#book", "#tel", "#wa"]) click(window, id);
  for (const name of Object.keys(LABELS)) {
    assert.deepEqual(named(calls, name), [["event", name, GA4]], name);
  }
  assert.deepEqual(named(calls, "conversion").map((c) => c[2].send_to), Object.values(LABELS).map((l) => `${ADS_ID}/${l}`));
  assert.ok(calls.filter((c) => c[0] === "event" && c[1] !== "conversion").every((c) => c[2] && c[2].send_to === GA4_ID), JSON.stringify(calls));
});

await test("item 6: View prices on a search form sends book_now_click to GA4 only, once per page view", async () => {
  const { window, calls } = boot("https://www.nycluxride.com/car-service-with-car-seat-nyc", SEARCH);
  submit(window, "#bk-view");
  submit(window, "#bk-view");
  assert.deepEqual(named(calls, "book_now_click"), [["event", "book_now_click", GA4]]);
  assert.equal(named(calls, "conversion").length, 1);
  assert.deepEqual(funnel(calls), [], "a search form has no funnel step");
});

for (const path of ["/book"]) {
  await test(`item 14 on ${path}: prices shown sends view_item_list, Continue to details sends begin_checkout, Book and pay online that opens the tip dialog sends nothing, and Continue to payment, the nlr:pay event, sends add_payment_info, each to GA4 only with no parameter but send_to`, async () => {
    const { window, calls } = boot(`https://www.nycluxride.com${path}`, FULL("search"));
    await step(window, "options");
    assert.deepEqual(funnel(calls), [["event", "view_item_list", GA4]]);
    await step(window, "details");
    assert.deepEqual(funnel(calls).map((c) => c[1]), ["view_item_list", "begin_checkout"]);
    submit(window, "#bk-submit");
    assert.deepEqual(funnel(calls).map((c) => c[1]), ["view_item_list", "begin_checkout"], "Book and pay online only opens the tip dialog");
    pay(window);
    assert.deepEqual(funnel(calls), FUNNEL.map((n) => ["event", n, GA4]));
    assert.deepEqual(named(calls, "conversion"), [], "the funnel sends no Ads conversion");
    assert.deepEqual(calls.filter((c) => c[0] !== "event"), []);
  });
}

for (const path of ["/", "/locations/jfk-airport", "/pet-friendly-car-service-nyc"]) {
  await test(`item 14 from ${path}: View prices hands the trip to /book, which opens on the vehicle step and sends view_item_list once, then begin_checkout and add_payment_info`, async () => {
    const host = boot(`https://www.nycluxride.com${path}`, SEARCH, "navigate");
    submit(host.window, "#bk-view");
    assert.deepEqual(funnel(host.calls), [], "the search page itself sends no funnel event");
    const { window, calls } = boot("https://www.nycluxride.com/book#options", FULL("options"), "navigate");
    assert.deepEqual(funnel(calls), [["event", "view_item_list", GA4]]);
    await step(window, "options");
    await step(window, "details");
    submit(window, "#bk-submit");
    pay(window);
    assert.deepEqual(funnel(calls), FUNNEL.map((n) => ["event", n, GA4]));
    assert.deepEqual(named(calls, "conversion"), [], "the funnel sends no Ads conversion");
  });
}

await test("item 14: each funnel event goes once per page view, even when the rider goes back and forth or presses pay again", async () => {
  const { window, calls } = boot("https://www.nycluxride.com/book", FULL("search"));
  for (const s of ["options", "details", "options", "search", "options", "details"]) await step(window, s);
  submit(window, "#bk-submit");
  pay(window);
  submit(window, "#bk-submit");
  pay(window);
  assert.deepEqual(funnel(calls).map((c) => c[1]), FUNNEL);
});

await test("item 14: the funnel events carry no personal data, even with the name, email, phone and address filled in", async () => {
  const { window, calls } = boot("https://www.nycluxride.com/book", FULL("search"));
  await step(window, "options");
  await step(window, "details");
  submit(window, "#bk-submit");
  pay(window);
  const sent = JSON.stringify(funnel(calls));
  for (const s of ["Ana", "Lopez", "example.com", "2125550123", "5th Ave", "10118"]) assert.ok(!sent.includes(s), s);
  for (const c of funnel(calls)) assert.deepEqual(Object.keys(c[2]), ["send_to"]);
  assert.doesNotMatch(SRC, /user_data|email_address|phone_number|first_name|last_name|"items"|value:/);
});

await test("item 14: a reload, back or forward, or a browser that cannot tell, onto a step sends nothing, opening on details sends nothing, setting the same step again sends nothing, and a step with no funnel name sends nothing", async () => {
  for (const [start, nav] of [["options", "reload"], ["options", "back_forward"], ["options", null], ["details", "navigate"], ["details", "reload"]]) {
    const { window, calls } = boot("https://www.nycluxride.com/book", FULL(start), nav);
    await step(window, start);
    await step(window, "search");
    assert.deepEqual(calls, [], `${start} ${nav}`);
  }
  const fresh = boot("https://www.nycluxride.com/book", FULL("options"), "navigate");
  await step(fresh.window, "search");
  await step(fresh.window, "options");
  assert.deepEqual(funnel(fresh.calls), [["event", "view_item_list", GA4]], "a fresh visit that opens on prices counts once");
  const { window, calls } = boot("https://www.nycluxride.com/book", FULL("options"), "reload");
  await step(window, "details");
  assert.deepEqual(funnel(calls), [["event", "begin_checkout", GA4]], "a page restored on the vehicle step still counts Continue");
  await step(window, "weird");
  assert.equal(funnel(calls).length, 1);
});

await test("the clicks that fired nothing still fire nothing: Continue on the card column or the phone bar, and Continue to payment on a form with no step", async () => {
  for (const s of ["options", "details"]) {
    const { window, calls } = boot("https://www.nycluxride.com/book", FULL(s));
    click(window, "#bk-next");
    click(window, "#bk-bar-go");
    await tick(window);
    assert.deepEqual(calls, [], s);
  }
  const form = '<form id="book-form" class="bk" method="post" action="/api/book"><button class="btn" id="bk-submit" type="submit" name="action" value="pay">Continue to payment</button></form>';
  for (const path of ["/", "/book"]) {
    const { window, calls } = boot(`https://www.nycluxride.com${path}`, form);
    submit(window, "#bk-submit");
    assert.deepEqual(calls, [], path);
  }
});

await test("pay pressed counts only on the details step: View prices there is not a payment, and a pay press or a payment event on the vehicle step is not one either, nor is the Back of the tip dialog", async () => {
  const { window, calls } = boot("https://www.nycluxride.com/book", FULL("options"));
  submit(window, "#bk-submit");
  pay(window);
  assert.deepEqual(calls, []);
  await step(window, "details");
  submit(window, "#bk-view");
  click(window, "#bk-bar-go");
  assert.deepEqual(named(calls, "add_payment_info"), []);
  pay(window);
  assert.deepEqual(named(calls, "add_payment_info").length, 1, "the payment event on the details step counts once");
  const back = boot("https://www.nycluxride.com/book", FULL("details"));
  submit(back.window, "#bk-submit");
  click(back.window, "#bk-bar-go");
  back.window.document.body.dispatchEvent(new back.window.Event("nlr:pay"));
  assert.deepEqual(named(back.calls, "add_payment_info"), [], "Book and pay online, the bar and an event off the form send nothing, so Back from the tip dialog sends nothing either");
  assert.deepEqual(named(calls, "book_now_click"), [], "a details submit is never a book_now_click");
});

await test("a step change on the homepage form does not double the book_now_click of View prices", async () => {
  const { window, calls } = boot("https://www.nycluxride.com/", FULL("search"));
  submit(window, "#bk-view");
  await step(window, "options");
  assert.deepEqual(calls.filter((c) => c[0] === "event" && c[1] !== "conversion").map((c) => c[1]), ["book_now_click", "view_item_list"]);
});

await test("without the tag, without MutationObserver or without a booking form, tracking.js throws nothing and sends nothing", async () => {
  const bare = new JSDOM(`<!doctype html><body>${FULL("options")}</body>`, { url: "https://www.nycluxride.com/book", runScripts: "outside-only" });
  bare.window.performance.getEntriesByType = () => [{ type: "navigate" }];
  bare.window.eval(SRC);
  bare.window.document.getElementById("book-form").setAttribute("data-step", "options");
  await tick(bare.window);
  const noMo = new JSDOM(`<!doctype html><body>${FULL("options")}</body>`, { url: "https://www.nycluxride.com/book", runScripts: "outside-only" });
  const calls = [];
  noMo.window.nlrGtag = (...a) => calls.push(a);
  noMo.window.eval("window.MutationObserver = undefined;");
  noMo.window.performance.getEntriesByType = () => [{ type: "navigate" }];
  noMo.window.eval(SRC);
  noMo.window.document.getElementById("book-form").setAttribute("data-step", "options");
  await tick(noMo.window);
  assert.deepEqual(calls, []);
  const { window, calls: c2 } = boot("https://www.nycluxride.com/rates", LINKS);
  await tick(window);
  assert.deepEqual(c2, []);
});

await test("tracking.js still carries no comments and names GA4 only through GA4_ID", () => {
  assert.doesNotMatch(SRC, /\/\*|(^|[^:"'])\/\/(?!wa\.me)/m);
  assert.equal(SRC.split("G-9MT2ZW7LPV").length, 2);
  assert.doesNotMatch(SRC, /gtag\/js|"config"/);
});

await test("the privacy policy names the Book a car, View prices and funnel events, says they carry no personal data, and carries the new date in the page, its JSON-LD and the sitemap", () => {
  const doc = new JSDOM(PRIVACY).window.document;
  const tag = [...doc.querySelectorAll("main p")].map((p) => p.textContent.replace(/\s+/g, " ").trim()).find((t) => t.startsWith("Every page loads the Google Ads tag"));
  assert.ok(tag.includes("in your browser's local storage. The tag also sends each page view to Google Analytics, and an event when you tap Book a car or View prices, tap to call, message us on WhatsApp or email us. In the booking form it also sends Google Analytics an event when the prices show, when you continue to your details and when you press pay. These events carry no name, email, phone number or trip details. When you pay for a booking, Google gets a count of paid bookings with the booking reference, not the amount. Google Analytics sets the _ga and _ga_9MT2ZW7LPV cookies on this site. Third-party vendors"), tag);
  assert.deepEqual([...doc.querySelectorAll("main p")].map((p) => p.textContent.trim()).filter((t) => t.startsWith("Last Updated:")), ["Last Updated: December 27, 2026"]);
  const page = [...doc.querySelectorAll('script[type="application/ld+json"]')].flatMap((s) => JSON.parse(s.textContent)["@graph"] || []).find((n) => n["@type"] === "WebPage");
  assert.equal(page.dateModified, "2026-12-27");
  assert.match(SITEMAP, /<loc>https:\/\/www\.nycluxride\.com\/privacy-policy<\/loc>\s*<lastmod>2026-12-27<\/lastmod>/);
  assert.doesNotMatch(tag, /[—–;]/);
});

await test("the privacy policy says live tracking is on unless you turn it off, who sees the driver's first name, the car with its plate and the car's last location, also when you book for someone else, how to turn it off, and how long the route and the stops are kept, word for word after the use paragraph and the 7 year line, and the old paragraph with the box to uncheck is gone", () => {
  const doc = new JSDOM(PRIVACY).window.document;
  const words = (node) => node.textContent.replace(/\s+/g, " ").trim();
  const use = doc.getElementById("how-we-use").nextElementSibling;
  assert.ok(words(use).startsWith("We use personal information to provide and coordinate chauffeur services"));
  assert.equal(use.nextElementSibling.outerHTML, "<p>Live location tracking is on for every ride unless you turn it off. From the time your driver heads to your pickup until drop-off, dispatch can see where the car is. Our drivers must use a tracker app on their phone, unless we let a ride go without it. The location comes from that app or from our driver page. You, and anyone you share your Track your driver link with, can see the driver's first name, the car with its plate and, on a map image from Google, the car's last location. If you book for someone else, you and anyone you share the link with can see the car during their ride. It helps with safety, on-time pickups, service coordination and checking how long a ride took. To turn it off, tap Turn off tracking in your confirmation or reminder email or on the confirmation page, or ask us.</p>");
  const maps = use.nextElementSibling.nextElementSibling;
  assert.equal(maps.outerHTML, "<p>We also use Google Maps to check that the car is at your pickup and to show our dispatch team the car and the pickup on a map.</p>");
  assert.equal(words(maps.nextElementSibling), "The day after your first ride, we may send you one email asking for a Google review.");
  const messages = maps.nextElementSibling.nextElementSibling;
  assert.equal(words(messages), "We email you when your driver is on the way and when the car is at your pickup. We may send the same messages by text to the mobile number on the booking, and to the passenger's when you book for someone else. Message and data rates may apply. Reply STOP to end the texts or HELP for help. We never share mobile numbers, or your agreement to get texts, with anyone for their marketing.");
  const years = doc.getElementById("data-retention").nextElementSibling.nextElementSibling;
  assert.equal(words(years), "Trip and payment records are kept for 7 years after the ride.");
  assert.equal(years.nextElementSibling.outerHTML, "<p>The car's route on a ride is deleted after 90 days. The places where the driver arrived, picked you up and dropped you off stay with the trip record. So do the distance between the car and your pickup when the driver arrived and the time we first saw it there. If you turn tracking off, the car's locations for that booking are deleted within an hour.</p>");
  assert.equal(years.nextElementSibling.nextElementSibling.id, "international-transfers");
  const page = words(doc.querySelector("main"));
  for (const gone of ["During an active trip", "authorized dispatch", "may be unchecked", "tracking preference", "retention and deletion are explained"]) assert.ok(!page.includes(gone), gone);
  for (const node of [use.nextElementSibling, messages, years.nextElementSibling]) assert.doesNotMatch(node.textContent, /[—–;]/);
  assert.equal(doc.querySelectorAll("nav.toc a").length, 14);
});

if (failures) {
  console.error(`\n${failures} tracking funnel test(s) failed`);
  process.exit(1);
}
console.log("\nAll tracking funnel tests passed");
process.exit(0);
