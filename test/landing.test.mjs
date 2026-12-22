import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { CHILD_SEAT_CENTS, SMALL_DOG_CENTS, LARGE_DOG_CENTS } from "../api/_rates.mjs";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const read = (f) => readFileSync(join(ROOT, f), "utf8");
const load = (f) => new JSDOM(read(f)).window.document;
const norm = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const nums = (s) => (norm(s).match(/\d+/g) || []).map(Number);
const GOOGLE = JSON.parse(read("test/fixtures/google-reviews.json"));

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

const WAITS = [
  ["45 min", "Domestic flights", "From touchdown"],
  ["60 min", "International flights", "From touchdown"],
  ["15 min", "Other pickups", "From the pickup time"],
];
const SEATS = [
  ["i-seat-toddler", "Child seat"],
  ["i-seat-infant", "Infant seat"],
  ["i-seat-booster", "Booster seat"],
];
const DOGS = [
  ["i-dog-small", "Small dog", `<b>$${SMALL_DOG_CENTS / 100}</b> per dog`],
  ["i-dog-large", "Large dog", `<b>$${LARGE_DOG_CENTS / 100}</b> per dog`],
];
const PET_CHECKS = ["Advance notice recommended", "Pets must be well behaved and on a leash or in a carrier", "The car is cleaned after every trip with a pet"];
const SEAT_NOTE = "Choose them when you book, and we'll fit them before the car leaves.";
const AMENITIES = [
  ["i-bottle", "Bottled water", ""],
  ["i-wifi", "Free Wi-Fi", "Every class"],
  ["i-charge", "Charging", "Executive fleet"],
  ["i-armchair", "Comfortable interior", ""],
  ["i-case", "Help with bags", ""],
  ["i-climate", "Climate control", ""],
  ["i-sparkle", "Clean and sanitized", ""],
  ["i-chauffeur", "Professional", "at the wheel"],
];
const ARROW = '<svg class="icon" aria-hidden="true" focusable="false"><use href="#i-arrow"></use></svg>';
const LINKS = `<p class="btn-row"><a class="lnk" href="/rates#add-ons">See all add-ons and terms ${ARROW}</a> <a class="lnk" href="/faq">Read the FAQ ${ARROW}</a></p>`;

const doc = load("index.html");
const rates = load("rates.html");
const faq = load("faq.html");
const use = (el) => el.querySelector("svg.icon > use")?.getAttribute("href").slice(1);
const art = (el) => use(el) ?? el.querySelector(":scope > picture > img")?.getAttribute("src").replace(/^\/fleet\/(seat-[a-z]+)-\d+\.webp$/, "i-$1");
const shown = (el) => {
  if (!el) return "";
  const c = el.cloneNode(true);
  c.querySelectorAll(".sr-only").forEach((x) => x.remove());
  return norm(c.textContent);
};
const fact = (label) => norm([...rates.querySelectorAll("#add-ons dl.facts dt")].find((dt) => norm(dt.textContent) === label)?.nextElementSibling?.textContent);
const answer = (question) => {
  const d = [...faq.querySelectorAll("main details")].find((x) => norm(x.querySelector("summary").textContent) === question);
  return d ? norm(d.textContent.replace(d.querySelector("summary").textContent, "")) : "";
};
const REVIEWS = [
  ["An excellent Car Service with a super helpful driver. We needed a suburban sized car that would accept babies and pets. So much better than Uber.", "Lori B.", "LB"],
  ["The service was beyond five star, and the drivers are professional and extremely reliable. I will use this car service every time without hesitation and highly recommend them.", "Francesca K.", "FK"],
  ["Exceeded my expectations. Service was timely and drivers were polite and professional.", "Katherine E.", "KE"],
  ["It was a comfortable ride and chauffeur was very professional. Definitely use this service again.", "Sameer V.", "SV"],
  ["Great company. Great service and amazing drivers", "Greg G.", "GG"],
  ["Always reliable, clean cars, and smooth rides.", "Haroon I.", "HI"],
  ["Great service.", "Javier A.", "JA"],
];
check(`index.html: a reviews band sits between From booking to pickup and Where we pick up, with a ${GOOGLE.rating} rating banner that reads On Google with no date and shows no stars, a scrollable row of seven five star Google reviews quoted word for word, each card a link to the reviews on Google, with previous and next buttons, the outlined Read all reviews on Google button before the Leave a review on Google link, and no review count`, () => {
  const rev = doc.querySelector('main section[aria-labelledby="how-h"]')?.nextElementSibling;
  assert.ok(rev?.matches('section.section.section--band.frame[aria-labelledby="rev-h"]'), "no reviews band right after From booking to pickup");
  assert.ok(rev.nextElementSibling?.matches('section[aria-labelledby="areas-h"]'), "Where we pick up does not follow the reviews");
  assert.equal(norm(rev.querySelector("h2#rev-h").textContent), "What riders say");
  const score = rev.querySelector(":scope > p.rev__score");
  assert.deepEqual([norm(score?.textContent), [...score.children].map((n) => n.localName).join(" "), score.querySelector(":scope > b").getAttribute("aria-hidden"), score.querySelectorAll("svg, [role], [aria-label], [aria-hidden]").length], [`On Google ${GOOGLE.rating}`, "span b", null, 0]);
  const region = rev.querySelector(':scope > div.rev-scroll[role=region][tabindex="0"][aria-label="Review cards"]:not([aria-labelledby])');
  assert.ok(region, "the reviews row is not a focusable region named Review cards, apart from the band the heading names");
  const cards = [...region.querySelectorAll(":scope > ul.rev[role=list] > li > figure.rev__card")];
  assert.deepEqual(cards.map((f) => [norm(f.querySelector("blockquote").textContent), norm(f.querySelector(".rev__who").firstChild.textContent), f.querySelector(".rev__by").textContent]), REVIEWS);
  assert.deepEqual(cards.map((f) => [f.querySelector(".rev__stars").getAttribute("role"), f.querySelector(".rev__stars").getAttribute("aria-label"), [...f.querySelectorAll(".rev__stars use")].map((u) => u.getAttribute("href")).join(" "), f.querySelector(".rev__by").getAttribute("aria-hidden")]), Array(7).fill(["img", "5 out of 5 stars", "#i-star #i-star #i-star #i-star #i-star", "true"]));
  assert.deepEqual(cards.map((f) => { const a = f.querySelector(".rev__who > a.rev__link"); return [norm(a?.textContent), a?.getAttribute("href"), a?.getAttribute("target"), a?.getAttribute("rel"), !!a?.querySelector('svg[aria-hidden="true"] use[href="#i-external"]')]; }), REVIEWS.map(([, n]) => [`Google review by ${n} (opens in a new tab)`, "https://search.google.com/local/reviews?placeid=ChIJd2fKeAwPQKYRUi7uSFuSzNY", "_blank", "noopener", true]));
  assert.ok(doc.querySelector("svg symbol#i-star") && doc.querySelector("svg symbol#i-chevron"), "the sprite lacks the star or the chevron");
  const nav = [...rev.querySelectorAll(":scope > p.rev__nav > button")].map((b) => [b.getAttribute("type"), b.getAttribute("aria-label"), b.dataset.rev, b.getAttribute("aria-disabled")]);
  assert.deepEqual(nav, [["button", "Previous reviews", "-1", "true"], ["button", "Next reviews", "1", "false"]]);
  const links = [...rev.querySelectorAll(":scope > p.btn-row > a")].map((a) => [norm(a.textContent), a.getAttribute("href"), a.getAttribute("target"), a.getAttribute("rel"), a.className]);
  assert.deepEqual(links, [["Read all reviews on Google (opens in a new tab)", "https://www.google.com/maps?cid=15477906940128800338", "_blank", "noopener", "btn btn--ghost"], ["Leave a review on Google (opens in a new tab)", "https://search.google.com/local/writereview?placeid=ChIJd2fKeAwPQKYRUi7uSFuSzNY", "_blank", "noopener", "lnk"]]);
  assert.ok(!/\d+\s+reviews/i.test(norm(rev.textContent)), "the band shows a review count");
  assert.equal(rev.querySelectorAll("img, form, input, textarea, script").length, 0);
});
const hero = doc.querySelector("main > section.hero");
const holder = hero?.nextElementSibling;
const band = holder?.nextElementSibling;
const perks = band?.nextElementSibling;

check("index.html: the waiting band follows the hero, with only the empty seasonal strip holder between them, and has its heading and the three times in order, each a big number with min, a short label and its start", () => {
  assert.ok(holder?.matches("div[data-season-strip][data-nosnippet]") && holder.getAttributeNames().length === 2 && holder.childNodes.length === 0, "the hero is not followed by the empty seasonal strip holder alone");
  assert.ok(band?.matches('section.section.section--band.frame[aria-labelledby="wait-h"]'), "no waiting band right after the hero and its strip holder");
  assert.equal(norm(band.querySelector(":scope > h2.h-caps#wait-h").textContent), "Free waiting time");
  const items = [...band.querySelectorAll(":scope > ul.waits[role=list] > li")];
  assert.deepEqual(items.map((li) => [...li.children].map((c) => `${c.tagName.toLowerCase()}.${c.className}`)), Array(3).fill(["p.waits__n", "p.waits__l", "p.waits__s"]));
  assert.deepEqual(items.map((li) => [...li.children].map((p) => norm(p.textContent))), WAITS);
  assert.deepEqual(items.map((li) => li.querySelector(".waits__n > span").textContent), ["45", "60", "15"]);
});

check("index.html: the band's minutes are the ones rates.html and the FAQ state", () => {
  const airports = fact("Free waiting at airports"), other = fact("Other pickups");
  assert.deepEqual([...nums(airports), ...nums(other)], [45, 60, 15], `${airports} | ${other}`);
  assert.match(airports, /touchdown/);
  assert.match(other, /pickup time/);
  assert.deepEqual(nums(answer("Do you offer free waiting time for pickups?")), [45, 60, 15]);
  assert.deepEqual(WAITS.map(([n]) => nums(n)[0]), [45, 60, 15]);
});

check("index.html: the child seats card sits in the hero right after the trust section under the booking card, Child seats available with available in upright gold, the client's line, the child, infant and booster seat in the owner's order with their icons, and one price per seat of api/_rates.mjs, with the rates add-on at that price and the FAQ line on choosing them when you book", () => {
  const seats = hero.querySelector(':scope > section.seats[aria-labelledby="seats-h"]');
  assert.ok(seats, "no child seats card in the hero");
  assert.equal(seats.previousElementSibling, hero.querySelector(":scope > section.trust"), "the card does not follow the trust section");
  assert.equal(seats.previousElementSibling.previousElementSibling, hero.querySelector(":scope > div.hero__book"), "the trust section does not follow the booking card");
  assert.equal(seats.nextElementSibling, hero.querySelector(":scope > section.pets"), "the pets card does not follow the card");
  const h = seats.querySelector(":scope > h2.seats__h#seats-h");
  assert.equal(norm(h.textContent), "Child seats available");
  assert.equal(h.innerHTML, "Child seats <span>available</span>");
  assert.equal(norm(seats.querySelector(":scope > p.seats__line").textContent), "Safe and comfortable travel for your family");
  const items = [...seats.querySelectorAll(":scope > ul.seats__list[role=list] > li")];
  assert.deepEqual(items.map((li) => [use(li), ...[...li.querySelectorAll(":scope > p")].map((p) => norm(p.textContent))]), SEATS);
  assert.deepEqual([...seats.querySelectorAll(".seats__s")].map((p) => [p.parentElement === seats, p.innerHTML]), [[true, `<b>$${CHILD_SEAT_CENTS / 100}</b> per seat`]]);
  assert.equal(doc.querySelectorAll(".seats__note").length, 0, "the old seats note is still on the page");
  assert.equal(fact("Child seats"), "Child, infant and booster seats are $20 per seat for each ride, charged at booking. A round trip counts as two rides");
  assert.doesNotMatch(seats.textContent, /free/i);
  assert.ok(answer("Do your cars have car seats?").includes(SEAT_NOTE), "the FAQ no longer says how to ask for a seat");
});

check("index.html: the child seats card ends with one link, Car service with car seats with the arrow, to the car seat page", () => {
  const seats = hero.querySelector(":scope > section.seats");
  assert.equal(seats.lastElementChild.outerHTML, `<p class="seats__more"><a class="lnk" href="/car-service-with-car-seat-nyc">Car service with car seats ${ARROW}</a></p>`);
  assert.equal(seats.querySelectorAll("a").length, 1);
});

check("index.html: the pets card sits in the hero right after the child seats card and before the photo, a gold paw ring and Pet-friendly rides with rides in upright gold, the client's line, a small and a large dog with their icons and the prices of api/_rates.mjs, the service animal line, three checks and the FAQ link", () => {
  const pets = hero.querySelector(':scope > section.pets[aria-labelledby="pets-h"]');
  assert.ok(pets, "no pets card in the hero");
  assert.equal(pets.previousElementSibling, hero.querySelector(":scope > section.seats"), "the card does not follow the child seats card");
  assert.equal(pets.nextElementSibling, hero.querySelector(":scope > figure.hero__photo"), "the photo does not follow the card");
  assert.deepEqual([...pets.children].map((c) => `${c.tagName.toLowerCase()}.${c.className}`), ["h2.pets__h", "p.pets__line", "ul.pets__list", "p.pets__svc", "ul.pets__checks", "p.pets__more"]);
  const h = pets.querySelector(":scope > h2.pets__h#pets-h");
  assert.equal(norm(h.textContent), "Pet-friendly rides");
  assert.equal(h.innerHTML, '<svg class="icon pets__paw" aria-hidden="true" focusable="false"><use href="#i-paw"></use></svg>Pet-friendly <span>rides</span>');
  assert.equal(norm(pets.querySelector(":scope > p.pets__line").textContent), "Travel comfortably with your furry companion");
  const items = [...pets.querySelectorAll(":scope > ul.pets__list[role=list] > li")];
  assert.deepEqual(items.map((li) => [...li.children].map((c) => `${c.tagName.toLowerCase()}.${c.className}`)), Array(2).fill(["span.pets__art", "p.pets__n", "p.pets__s"]));
  assert.deepEqual(items.map((li) => [use(li.querySelector(".pets__art")), norm(li.querySelector(".pets__n").textContent), li.querySelector(".pets__s").innerHTML]), DOGS);
  assert.deepEqual([SMALL_DOG_CENTS, LARGE_DOG_CENTS], [2000, 4500]);
  assert.equal(fact("Pets"), `$${SMALL_DOG_CENTS / 100} per small dog and $${LARGE_DOG_CENTS / 100} per large dog, charged once at booking, even on a round trip. Service animals ride free`);
  const svc = pets.querySelector(":scope > p.pets__svc");
  assert.deepEqual([svc.firstElementChild.querySelector("use").getAttribute("href"), norm(svc.textContent)], ["#i-dog-service", "Service animals ride free, as the law requires."]);
  const checks = [...pets.querySelectorAll(":scope > ul.pets__checks[role=list] > li")];
  assert.deepEqual(checks.map((li) => [li.firstElementChild.querySelector("use").getAttribute("href"), norm(li.textContent)]), PET_CHECKS.map((t) => ["#i-check", t]));
  assert.deepEqual([...pets.querySelectorAll("svg")].map((x) => [x.getAttribute("aria-hidden"), x.getAttribute("focusable")]), Array(8).fill(["true", "false"]));
  assert.equal(pets.querySelectorAll("img, form, input, button, script").length, 0);
  assert.doesNotMatch(norm(pets.textContent), /[\u2013\u2014;]/);
});

check("index.html: the pets card ends with one link, Rides with your dog with the arrow, to the pet page, and the FAQ keeps its pets question", () => {
  const pets = hero.querySelector(":scope > section.pets");
  assert.equal(pets.lastElementChild.outerHTML, `<p class="pets__more"><a class="lnk" href="/pet-friendly-car-service-nyc">Rides with your dog ${ARROW}</a></p>`);
  assert.equal(pets.querySelectorAll("a").length, 1);
  assert.equal(norm(pets.querySelector("a").textContent), "Rides with your dog");
  const q = faq.getElementById("q-pets");
  assert.ok(q?.matches("details"), "no #q-pets question on faq.html");
  assert.equal(norm(q.querySelector("summary").textContent), "Can I bring my dog?");
  assert.ok(answer("Can I bring my dog?").endsWith("Service animals ride free."), "the FAQ answer no longer says service animals ride free");
});

check("index.html: the small, large and service dog and the paw are single path symbols on the 24 grid in the page sprite, right after i-seat-booster, and the service dog is the large dog with a harness", () => {
  const sprite = read("assets/icons.svg.html");
  const ids = [...sprite.matchAll(/<symbol id="([^"]+)"/g)].map((m) => m[1]);
  const at = ids.indexOf("i-seat-infant");
  assert.deepEqual(ids.slice(at, at + 7), ["i-seat-infant", "i-seat-toddler", "i-seat-booster", "i-dog-small", "i-dog-large", "i-dog-service", "i-paw"]);
  for (const id of ["i-dog-small", "i-dog-large", "i-dog-service", "i-paw"]) {
    const sym = doc.querySelector(`svg > defs > symbol#${id}`);
    assert.equal(sym?.getAttribute("viewBox"), "0 0 24 24", id);
    assert.deepEqual([...sym.children].map((c) => [c.tagName, [...c.attributes].map((a) => a.name)]), [["path", ["d"]]], id);
    assert.ok(sprite.includes(`<symbol id="${id}" viewBox="0 0 24 24"><path d="${sym.firstElementChild.getAttribute("d")}"/></symbol>`), `${id} differs from assets/icons.svg.html`);
  }
  const d = (id) => doc.querySelector(`symbol#${id} > path`).getAttribute("d");
  assert.ok(d("i-dog-service").startsWith(d("i-dog-large")) && d("i-dog-service").length > d("i-dog-large").length, "the service dog is not the large dog with a harness");
});

check("index.html: the amenities are the owner's eight, each an icon and a caption of at most three words, with Comfortable interior fourth so its long first word shares a column with Professional on phones", () => {
  const amen = perks.querySelector(':scope > .perks > section.amen[aria-labelledby="amen-h"]');
  assert.ok(amen, "no amenities block");
  assert.equal(norm(amen.querySelector(":scope > h2.h-caps#amen-h").textContent), "On board");
  const items = [...amen.querySelectorAll(":scope > ul.amen__list[role=list] > li")];
  assert.deepEqual(items.map((li) => [use(li), norm(li.querySelector(":scope > span")?.textContent), shown(li.querySelector(":scope > small"))]), AMENITIES);
  const at = (t) => AMENITIES.findIndex(([, c]) => c.startsWith(t));
  assert.equal(at("Comfortable") % 4, at("Professional") % 4, "Comfortable and Professional are the widest words, on a phone they must sit in the same column");
  assert.deepEqual(items.map((li) => [...li.children].map((c) => c.tagName.toLowerCase()).join(" ")), AMENITIES.map(([, , s]) => (s ? "svg span small" : "svg span")));
  assert.deepEqual(AMENITIES.flatMap(([, t, s]) => [t, s]).filter((x) => x && x.split(" ").length > 3), []);
  assert.equal(norm(items.at(-1).textContent), "Professional at the wheel", "the chauffeur tile keeps the owner's words, a professional at the wheel");
  assert.doesNotMatch(norm(amen.textContent), /\blicen[cs]/i, "the strip must not claim a licence the site does not promise for every ride");
});

check("index.html: the perks block holds only the amenity strip, and the one child seats card sits inside the hero, before the waiting band", () => {
  assert.deepEqual([...perks.querySelector(":scope > .perks").children].map((c) => `${c.tagName.toLowerCase()}.${c.className}`), ["section.amen"]);
  assert.deepEqual([...doc.querySelectorAll("section.seats, section.pets")].map((c) => c.parentElement), [hero, hero]);
  assert.ok(hero.querySelector(":scope > section.pets").compareDocumentPosition(band) & 4, "the pets card does not come before the band");
  assert.ok(hero.querySelector(":scope > section.seats").compareDocumentPosition(band) & 4, "the card does not come before the band");
});

check("index.html: Wi-Fi is promised in every class and charging ports in the executive fleet only, as the FAQ and the booking form say, and screen readers hear in Every class and in the Executive fleet", () => {
  assert.deepEqual(AMENITIES.filter(([, , s]) => s === "Executive fleet" || s === "Every class").map(([id, , s]) => [id, s]), [["i-wifi", "Every class"], ["i-charge", "Executive fleet"]]);
  const tiles = [...doc.querySelectorAll("#amen-h ~ ul.amen__list > li")].filter((li) => ["Executive fleet", "Every class"].includes(shown(li.querySelector(":scope > small"))));
  assert.deepEqual(tiles.map((li) => li.querySelector(":scope > small").innerHTML), ['<span class="sr-only">in </span>Every class', '<span class="sr-only">in the </span>Executive fleet']);
  assert.deepEqual(tiles.map((li) => norm(li.textContent)), ["Free Wi-Fi in Every class", "Charging in the Executive fleet"]);
  assert.doesNotMatch(norm(doc.getElementById("amen-h").textContent), /\bevery\b/i, "the heading over the tiles must not promise every ride");
  assert.equal(answer("Do your vehicles include Wi-Fi?"), "Yes. Every class has free Wi-Fi, and the Cadillac Escalade has high-speed Wi-Fi. The executive fleet also has charging ports.");
  assert.ok([...doc.querySelectorAll("#bk-incl > li")].some((li) => norm(li.textContent) === "Free Wi-Fi in every class"), "the booking form no longer says it");
  assert.ok(![...doc.querySelectorAll("#bk-incl > li")].some((li) => /executive fleet/i.test(li.textContent)), "the booking form still limits Wi-Fi to the executive fleet");
});

check("index.html: the perks block ends with meet and greet as an extra and the add-ons and FAQ links", () => {
  assert.deepEqual([...perks.children].map((c) => c.tagName.toLowerCase() + "." + c.className), ["div.perks", "p.perks__note", "p.btn-row"]);
  assert.equal(norm(perks.querySelector(".perks__note").textContent), "Meet and greet inside the terminal with a name sign costs extra.");
  assert.equal(perks.lastElementChild.outerHTML, LINKS);
  assert.equal(perks.nextElementSibling, doc.querySelector('main > section[aria-labelledby="svc-h"]'));
});

check("index.html: the old What is included lines are not said again outside the booking form", () => {
  const main = doc.querySelector("main").cloneNode(true);
  main.querySelector("#book-form").remove();
  const text = norm(main.textContent);
  const count = (s) => text.split(s).length - 1;
  assert.deepEqual(
    ["What is included", "Free waiting after you land", "15 minutes of free waiting at other pickups", "Live flight tracking", "Child, infant and booster seats", "Free Wi-Fi in every class"].map(count),
    [0, 0, 0, 0, 0, 0],
  );
  assert.equal(count("Meet and greet inside the terminal with a name sign"), 1);
  assert.equal(count("We track your flight and move the pickup if it lands early or late."), 1);
});

check("index.html: every icon of the band, the strip and the hero's child seats and pets cards is a symbol of assets/icons.svg.html", () => {
  const sprite = read("assets/icons.svg.html");
  const ids = [...band.querySelectorAll("use"), ...perks.querySelectorAll("use"), ...hero.querySelectorAll(":scope > :is(section.seats, section.pets) use")].map((u) => u.getAttribute("href").slice(1));
  assert.deepEqual(ids.filter((id) => !sprite.includes(`<symbol id="${id}" viewBox="0 0 24 24">`)), []);
});

check("index.html: the H1 reads NYC luxury airport transfers and chauffeur service. Travel in First Class, with First Class the one gold span", () => {
  const h1 = doc.querySelector("main > section.hero > h1#hero-h");
  assert.equal(norm(h1.textContent), "NYC luxury airport transfers and chauffeur service. Travel in First Class");
  assert.deepEqual([...h1.querySelectorAll(".hero__gold")].map((s) => s.outerHTML), ['<span class="hero__gold">First Class</span>']);
});

check("index.html: under the H1 the Google reviews line and the experience line, then the two lines read Professional, Luxury, Reliable and Airport Transfers, Hourly Service, Corporate Travel, with no lede and no visible eyebrow", () => {
  const h1 = hero.querySelector(":scope > h1#hero-h");
  assert.deepEqual([...h1.children].map((x) => [x.className, x.textContent]), [["sr-only", "NYC luxury airport transfers and chauffeur service."], ["hero__gold", "First Class"]]);
  const lists = [...hero.querySelectorAll(":scope > ul.hero__tags")];
  assert.deepEqual(lists.map((l) => [l.className, l.getAttribute("role"), [...l.children].map((li) => [li.tagName, li.textContent])]), [
    ["hero__tags", "list", [["LI", "Professional"], ["LI", "Luxury"], ["LI", "Reliable"]]],
    ["hero__tags hero__tags--svc", "list", [["LI", "Airport Transfers"], ["LI", "Hourly Service"], ["LI", "Corporate Travel"]]],
  ]);
  assert.ok(h1.nextElementSibling?.matches("p.hero__rate") && h1.nextElementSibling.nextElementSibling?.matches("p.hero__exp") && h1.nextElementSibling.nextElementSibling.nextElementSibling === lists[0], "the reviews line, the experience line, then the first line, do not follow the H1");
  assert.equal(lists[1].nextElementSibling, hero.querySelector(":scope > ul.hero__promise"), "the promises do not follow the second line");
  assert.equal(lists[1].nextElementSibling.nextElementSibling, hero.querySelector(":scope > div.hero__book"), "the booking card does not follow the promises");
  assert.equal(hero.querySelectorAll(".hero__lede, .eyebrow").length, 0, "the hero still has a lede or an eyebrow");
});

const cssFile = readdirSync(join(ROOT, "assets")).find((f) => /^lux\.[A-Za-z0-9_-]+\.css$/.test(f));
const css = read(`assets/${cssFile}`);
const parse = (s) => [...s.matchAll(/([^{}]*)\{([^{}]*)\}/g)].map(([, sel, body]) => [norm(sel), body]);
const rules = parse(css);
const block = (src, head) => {
  const a = src.indexOf(head);
  let d = 0;
  for (let i = a; a >= 0 && i < src.length; i++) {
    if (src[i] === "{") d++;
    if (src[i] === "}" && !--d) return src.slice(a, i + 1);
  }
  return "";
};
const layer = (name) => block(css, `@layer ${name}{`);

check(`assets/${cssFile}: the pets card shares the child seats card rules, the white card with the gold metallic edge, the gold rings, the upright gold word, the ring, sheen and star only with motion allowed outside forced colors, the hover sparkle, a Canvas card and a CanvasText paw ring in forced colors, and rows 9 and 10 after the trust section with scripting, rows 6 and 7 before the form without`, () => {
  const pages = layer("pages");
  const comp = layer("components");
  const has = (list, sel, ...want) => {
    const got = (list.find(([s]) => s === sel)?.[1] || "").split(";");
    assert.deepEqual(want.filter((d) => !got.includes(d)), [], sel);
  };
  const base = parse(pages);
  const all = (src, head) => {
    let out = "";
    for (let i = src.indexOf(head); i >= 0; i = src.indexOf(head, i + 1)) out += block(src.slice(i), head);
    return parse(out);
  };
  has(parse(comp), ".hero>:is(.seats,.pets)", "justify-self:stretch", "border:1px solid var(--gold-300)", "background:var(--white)");
  has(base, ".home :is(.seats,.pets)", "grid-row:9", "display:grid", "margin-block-start:16px", "padding:20px", "border-radius:var(--radius-lg)");
  has(base, ".home .pets", "grid-row:10");
  has(base, ".home .pets__list", "grid-template-columns:repeat(auto-fit,minmax(min(100%,7em),1fr))");
  has(base, ".home :is(.seats__list,.pets__list)>li", "display:grid", "align-content:start", "justify-items:center");
  has(base, ".home .pets__s b", "display:block", "margin-inline-end:0");
  has(base, ".home :is(.seats__art,.pets__art)", "position:relative", "inline-size:56px", "border:1px solid var(--gold-300)", "border-radius:50%", "background:var(--gold-50)");
  has(base, ".home :is(.seats__list,.pets__list) .icon", "font-size:31px", "color:var(--gold-700)", "stroke-width:1.25");
  has(base, ".home :is(.seats__h,.pets__h)>span", "font-synthesis:none", "color:var(--gold-700)");
  assert.doesNotMatch(css, /font-style:\s*(?:italic|oblique)|font:\s*(?:italic|oblique)/, "no italic face is loaded");
  has(base, ".home :is(.seats__s,.pets__s) b", "font:400 34px/1 var(--font-display)", "color:var(--gold-700)");
  has(base, ".home .pets__paw", "inline-size:40px", "block-size:40px", "border:1px solid var(--gold-300)", "border-radius:50%", "background:var(--gold-50)", "color:var(--gold-700)");
  const motion = all(pages, "@media screen and (prefers-reduced-motion:no-preference) and (forced-colors:none){");
  has(motion, '.home :is(.seats,.pets)[data-rv="1"] :is(.seats__art,.pets__art)::after', "animation:seat-ring 1.1s var(--ease-quick) calc(var(--d,0s) + .2s)");
  has(motion, '.home :is(.seats,.pets)[data-rv="1"] :is(.seats__h,.pets__h)>span::after', "animation:seat-sheen 1.3s var(--ease-quick) .1s");
  has(motion, '.home :is(.seats,.pets)[data-rv="1"] :is(.seats__h,.pets__h)>span::before', "animation:seat-star .9s var(--ease-quick) .55s");
  has(motion, ".home :is(.seats,.pets__list) li:hover .icon", "animation:seat-glow .9s var(--ease-quick)");
  has(motion, ".home li:hover>:is(.seats__art,.pets__art)::before", "animation:seat-star .8s var(--ease-quick) .1s");
  has(all(pages, "@media screen and (forced-colors:none){"), ".home :is(.rev__card,.rev__score),.home .hero>:is(.seats,.pets)", "border:1.5px solid #0000");
  has(all(comp, "@media (forced-colors:active){"), ".hero>:is(.seats,.pets)", "background:Canvas");
  has(all(pages, "@media (forced-colors:active){"), ".home .pets__paw", "border-color:CanvasText", "background:Canvas");
  has(all(pages, "@media (scripting:none){"), ".home .pets", "grid-row:7");
  has(all(comp, "@media (scripting:none){"), ".hero__book", "grid-row:8");
  assert.deepEqual([...css.matchAll(/[^{}]*\{[^{}]*animation:[^{}]*\}/g)].map(([r]) => r).filter((r) => /pets/.test(r) && !/seat-(ring|sheen|star|glow)/.test(r)), []);
});

check(`index.html + assets/${cssFile}: the hero form's trust row says free waiting second, and the homepage hides that line because the band says it right below`, () => {
  assert.equal(norm(doc.querySelectorAll("#bk-assure > li")[1]?.textContent), "Free waiting after you land");
  assert.ok(rules.some(([sel, body]) => sel === ".home .hero__book #bk-assure>li:nth-child(2)" && body === "display:none"));
});

check(`index.html + assets/${cssFile}: the staged light hero is retired, no element and no rule names hero--light, and test/fixtures/hero-light.css is gone`, () => {
  assert.equal(doc.querySelector("main > section.hero").className, "frame hero");
  assert.equal(doc.querySelectorAll(".hero--light").length, 0);
  assert.ok(!/hero--light/.test(css), "lux.css ships light hero rules");
  assert.ok(!existsSync(join(ROOT, "test/fixtures/hero-light.css")), "test/fixtures/hero-light.css still exists");
});

check(`assets/${cssFile}: with scripting on, the homepage booking card is solid ink with a gold-500 edge and no blur, with gold-300 pins, icons and One way pill outside forced colors, pins in CanvasText in forced colors, and no card rule reaches another page`, () => {
  const pages = layer("pages");
  const [on, pill, forced, wide] = ["(scripting:enabled)", "(scripting:enabled) and (forced-colors:none)", "(scripting:enabled) and (forced-colors:active)", "(min-width:1024px) and (scripting:enabled)"].map((m) => parse(block(pages, `@media ${m}{`)));
  const has = (list, sel, ...want) => {
    const got = (list.find(([s]) => s === sel)?.[1] || "").split(";");
    assert.deepEqual(want.filter((d) => !got.includes(d)), [], sel);
  };
  has(on, ".home .hero__book>.bk>.bk-search::before", "inset:0", "background:var(--ink)", "-webkit-backdrop-filter:none", "backdrop-filter:none", "box-shadow:inset 0 0 0 1px var(--gold-500),var(--shadow-3)");
  has(on, ".home .hero__book :is(#bk-from-f,#bk-to-f)>label::before", 'content:""', "inline-size:16px", "block-size:16px", "background:var(--gold-300)", "-webkit-mask:var(--i-pin) center/contain no-repeat", "mask:var(--i-pin) center/contain no-repeat");
  has(on, ".home .hero__book :is(.bk-pick,#bk-adds) .icon", "color:var(--gold-300)");
  has(pill, ".home .hero__book .bk-mode label:has(:checked)", "background:var(--gold-300)", "color:var(--ink)");
  has(pill, ".home .hero__book .bk-ix label:has(:checked)", "background:none");
  has(pill, ".home .hero__book .bk-ix>label:first-of-type::before", "background:var(--gold-300)", "box-shadow:none");
  has(forced, ".home .hero__book :is(#bk-from-f,#bk-to-f)>label::before", "forced-color-adjust:none", "background:CanvasText");
  has(wide, ".home .hero__book>.bk>.bk-search", "padding:12px 24px 24px");
  assert.deepEqual([on, pill, forced, wide].flat().flatMap(([sel]) => sel.split(/,(?![^()]*\))/).map((s) => s.trim())).filter((s) => !s.startsWith(".home .hero__book")), []);
});

check(`assets/${cssFile}: the --i-pin mask, right before --i-alert in the tokens layer, draws the i-pin path of assets/icons.svg.html`, () => {
  const path = read("assets/icons.svg.html").match(/<symbol id="i-pin" viewBox="0 0 24 24"><path d="([^"]+)"\/><\/symbol>/)?.[1];
  const pin = layer("tokens").match(/\n--i-pin:url\("data:image\/svg\+xml,([^"]+)"\);\n--i-alert:/)?.[1];
  assert.ok(path, "no i-pin symbol in the sprite");
  assert.ok(pin, "no --i-pin token right before --i-alert");
  assert.ok(decodeURIComponent(pin).includes(`<path d='${path}'/>`), decodeURIComponent(pin));
});

check(`assets/${cssFile}: the hero is ink on a cream floor with First Class in the warm gold #946620, a cream veil of .4 to .8 (.92 for more contrast or less transparency), the homepage header in ink and the booking card ink with a gold-500 edge`, () => {
  const alpha = (body) => [...body.matchAll(/--veil:rgb\(251 248 242\/(\.\d+)\)/g)].map(([, a]) => Number(a));
  const base = rules.find(([sel, body]) => sel === ".hero" && body.startsWith("--measure:"))?.[1] || "";
  assert.ok(base.split(";").includes("background:var(--cream)") && base.split(";").includes("color:var(--ink)"), base);
  assert.ok(rules.some(([sel, body]) => sel === ".hero__gold" && body.split(";").includes("color:#946620")), "no #946620 rule for .hero__gold");
  const veils = [...alpha(base), ...parse(block(css, "@media (min-width:600px){.hero{")).flatMap(([, body]) => alpha(body))];
  assert.ok(veils.length >= 1 && veils.length <= 2 && veils.every((a) => a >= 0.4 && a <= 0.8), `veil alphas ${veils.join(", ")}`);
  assert.deepEqual(parse(block(css, "@media (prefers-contrast:more),(prefers-reduced-transparency:reduce){")).map(([sel, body]) => [sel, alpha(body)]), [[".hero", [0.92]]]);
  const header = parse(block(css, "@media (scripting:enabled){\n.home .site-header{")).find(([sel]) => sel === ".home .site-header")?.[1] || "";
  assert.ok(header.split(";").includes("--hdr-fg:var(--ink)"), header);
  const card = parse(block(layer("pages"), "@media (scripting:enabled){")).find(([sel]) => sel === ".home .hero__book>.bk>.bk-search::before")?.[1] || "";
  assert.ok(card.split(";").includes("background:var(--ink)") && card.includes("inset 0 0 0 1px var(--gold-500)"), card);
});

check(`assets/${cssFile}: outside the hero block and the print block no rule sets the hero's photo, text or veil variables on a selector that matches .hero`, () => {
  const a = css.indexOf(".hero{--measure:");
  const land = "@media (max-width:1023px) and (orientation:landscape) and (max-height:500px){";
  const end = css.indexOf(land) + block(css, land).length;
  assert.ok(a >= 0 && end > a, "no hero block");
  const rest = css.slice(0, a) + css.slice(end).replace(block(css.slice(end), "@media print{"), "");
  const hero = (sel) => sel.split(/,(?![^()]*\))/).some((one) => /(^|[^\w-])\.hero(?![\w-])/.test(one.trim().split(/[\s>+~]+(?![^()]*\))/).pop()));
  const vars = /(^|;)--(pt|pb|py|lt|lb|ly|pw|lw|band|pave|veil|cut|ct|cb|ph|tt|h1):/;
  assert.deepEqual(parse(rest).filter(([sel, body]) => hero(sel) && vars.test(body)).map(([sel]) => sel), []);
});

const PRELOADS = [...doc.querySelectorAll('head link[rel="preload"][as="image"]')];
const SOURCES = [...doc.querySelectorAll("main > section.hero > figure.hero__photo picture > source")];
const SPLIT = "min(60vw, 709px)";
check(`index.html: three hero preloads, for layout L sized ${SPLIT} like the framed photo, for 600 px and wider in layout P, and for screens under 600 px, each with the AVIF list of its source, and 1200w for 3x phones but nothing above 1400w under 600 px`, () => {
  const L = "(min-width: 928px) and (min-aspect-ratio: 4/3) and (min-height: 501px), (min-width: 1024px) and (max-height: 500px)";
  assert.deepEqual(PRELOADS.map((l) => [l.getAttribute("type"), l.getAttribute("media"), l.getAttribute("imagesizes"), l.getAttribute("fetchpriority")]), [
    ["image/avif", L, SPLIT, "high"],
    ["image/avif", "(min-width: 600px) and (not ((min-width: 928px) and (min-aspect-ratio: 4/3) and (min-height: 501px))) and (not ((min-width: 1024px) and (max-height: 500px)))", "100vw", "high"],
    ["image/avif", "(max-width: 599px)", "100vw", "high"],
  ]);
  const avif = SOURCES.filter((x) => x.getAttribute("type") === "image/avif");
  assert.deepEqual(avif.map((x) => x.getAttribute("media")), [L, "(min-width: 600px)", null]);
  assert.deepEqual(PRELOADS.map((l) => l.getAttribute("imagesrcset")), avif.map((x) => x.getAttribute("srcset")));
  assert.deepEqual(SOURCES.map((x) => x.getAttribute("sizes")), [SPLIT, SPLIT, ...Array(4).fill("100vw")]);
  const small = [PRELOADS[2].getAttribute("imagesrcset"), ...SOURCES.filter((x) => !x.hasAttribute("media")).map((x) => x.getAttribute("srcset"))];
  assert.deepEqual(small.flatMap((list) => nums(list.replace(/\/fleet\/[a-z0-9-]+?-(?=\d+\.(?:avif|webp))/g, "")).filter((w, i) => i % 2 === 0 && w > 1400)), []);
  assert.deepEqual(small.filter((list) => !/-1200\.(?:avif|webp) 1200w,/.test(list)), [], "no 1200w candidate for 3x phones");
});

check(`index.html + assets/${cssFile}: no wide stylesheet is linked, and ${SPLIT} is the framed photo's widest box in layout L, its share of the 1181px column, rounded up, so the photo never draws from a smaller file than it needs`, () => {
  assert.equal(doc.querySelectorAll('head link[rel="stylesheet"][href^="/assets/wide."]').length, 0);
  const fit = block(css, "@media (min-width:928px) and (min-aspect-ratio:4/3) and (min-height:501px),(min-width:1024px) and (max-height:500px){");
  const hero = parse(fit).find(([sel]) => sel === ".hero")?.[1] || "";
  const col = Number(hero.match(/--cw:min\((\d+)px,100cqi - var\(--gutter\) \* 2\)/)?.[1]);
  const share = Number(hero.match(/--pw:min\(var\(--cw\) \* ([\d.]+),/)?.[1]);
  assert.ok(col > 0 && share > 0 && share < 1, `column ${col}px, photo share ${share}: ${hero.slice(0, 160)}`);
  assert.equal(SPLIT, `min(${Math.round(share * 100)}vw, ${Math.ceil(col * share)}px)`);
});

const depthIn = (src, line) => {
  const at = src.indexOf(`\n${line}\n`);
  assert.ok(at >= 0 && src.indexOf(`\n${line}\n`, at + 1) < 0, `not once on its own line: ${line}`);
  return [...src.slice(0, at)].reduce((d, c) => d + (c === "{") - (c === "}"), 0);
};
check(`assets/${cssFile}: the six section labels of the home page share the banner's gold capitals, and the seasonal greeting stays a sentence, centered, semibold and gold`, () => {
  const comp = layer("components");
  for (const rule of [
    ".home .section :is(.sec-head>.prose,.grid12>.prose:first-child,.cta-panel__body)>.eyebrow{font:600 12px/16px var(--font-sans);letter-spacing:.16em;text-transform:uppercase;color:var(--gold-700)}",
    ":host([data-season-strip]) :is(.prose,.prose>*){margin-inline:auto;text-align:center}",
    ":host([data-season-strip]) .prose>.eyebrow{font-weight:600;color:var(--gold-700);text-wrap:balance}",
  ]) assert.equal(depthIn(comp, rule), 1, rule);
  assert.match(comp, /\n:is\(\.banner,[^{}\n]*\) \.eyebrow\{font:600 12px\/16px var\(--font-sans\);letter-spacing:\.16em;text-transform:uppercase;color:var\(--gold-700\);max-inline-size:none\}\n/);
  const labels = [...doc.querySelectorAll("main .section .eyebrow")].filter((e) => !e.closest(".slide, form"));
  assert.deepEqual(labels.map((e) => [norm(e.textContent), e.matches(".sec-head>.prose>.eyebrow,.grid12>.prose:first-child>.eyebrow,.cta-panel__body>.eyebrow")]), ["Services", "Fleet", "How it works", "Reviews", "Coverage", "Contact"].map((name) => [name, true]));
});

check("index.html: the fleet section asks nothing to choose and reads What you ride in, and the closing panel is labelled Contact above Talk to us, day or night", () => {
  assert.equal(norm(doc.getElementById("fleet-h").textContent), "What you ride in");
  assert.equal(doc.getElementById("fleet-h").closest("section").querySelectorAll(".slide").length, 7);
  const close = doc.getElementById("close-h");
  assert.deepEqual([norm(close.textContent), close.previousElementSibling.className, norm(close.previousElementSibling.textContent)], ["Talk to us, day or night", "eyebrow", "Contact"]);
  assert.deepEqual([...close.closest(".cta-panel__body").querySelectorAll("a.btn")].map((a) => norm(a.textContent)), ["Book a car", "WhatsApp us"]);
});

check("index.html: link previews show the hero photo of the page at its own size", () => {
  const og = Object.fromEntries([...doc.querySelectorAll('meta[property^="og:image"]')].map((m) => [m.getAttribute("property"), m.content]));
  assert.deepEqual([og["og:image"], og["og:image:width"], og["og:image:height"]], ["https://www.nycluxride.com/fleet/home-hero-v3-1400.webp", "1400", "939"]);
  const file = readFileSync(join(ROOT, "fleet/home-hero-v3-1400.webp"));
  const at = file.indexOf("VP8 ");
  assert.deepEqual([file.readUInt16LE(at + 14) & 0x3fff, file.readUInt16LE(at + 16) & 0x3fff], [1400, 939]);
  assert.equal(og["og:image:alt"], doc.querySelector("main > section.hero .hero__photo picture img").alt);
});

check(`assets/${cssFile}: the four promises read as one plain line each at every width, 14/20 medium ink with no capitals, and the longer sentences of the first two stay for screen readers only, one line box each, outside every media query`, () => {
  const pages = layer("pages");
  for (const rule of [
    ".home .hero__promise .icon{inline-size:16px;block-size:16px;margin-block-start:2px;color:var(--gold-600)}",
    ".home .hero__promise p{max-inline-size:none;margin:0;font:500 var(--type-body-sm) var(--font-sans);color:var(--ink)}",
    ".home .hero__promise b{font:inherit}",
    ".home .hero__promise span{position:absolute;inline-size:1px;block-size:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}",
  ]) assert.equal(depthIn(pages, rule), 1, rule);
  assert.equal(css.split(".hero__promise span{").length - 1, 1);
  assert.deepEqual([...doc.querySelectorAll("main > section.hero > ul.hero__promise span")].map((s) => norm(s.textContent)), ["Pay online and get your booking reference right away.", "Compare car prices before you book."]);
});

if (failures) {
  console.error(`\n${failures} landing assertion(s) failed`);
  process.exit(1);
}
console.log("\nAll landing tests passed");
process.exit(0);
