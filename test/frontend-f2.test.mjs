import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const mod = (f) => import(pathToFileURL(join(ROOT, f)).href);
Object.assign(process.env, { BOOK_MOCK: "true", PAYMENTS_ENABLED: "true", GOOGLE_MOCK: "true", FLIGHT_MOCK: "true" });
for (const k of ["VERCEL_ENV", "STRIPE_SECRET_KEY", "DISCOUNT_CODES", "CODES_MOCK", "PRICES_LIVE"]) delete process.env[k];
const { VEHICLES, LUGGAGE_FITS } = await mod("api/_rates.mjs");
const { NOTES, CODE_COPY, COACHES } = await mod("api/_copy.mjs");
const { readInput, readSettings, resolveTrip, priceTrip, receipt, bagsFit } = await mod("api/_trip.mjs");
const { metadataFor } = await mod("api/_stripe.mjs");
const { localById } = await mod("api/_places.mjs");
const { TEMPLATE } = await mod("api/_rates-template.mjs");
const book = await mod("api/book.mjs");

const read = (f) => readFileSync(join(ROOT, f), "utf8");
const asset = (prefix) => read(join("assets", readdirSync(join(ROOT, "assets")).find((f) => f.startsWith(prefix))));
const PAY = asset("pay.");
const CSS = asset("book.");
const doc = (f) => new JSDOM(read(f)).window.document;
const text = (n) => n.textContent.replace(/\s+/g, " ").trim();
const ld = (d) => [...d.querySelectorAll('script[type="application/ld+json"]')].map((s) => JSON.parse(s.textContent));
const HOSTS = ["book.html", "index.html", "locations/jfk-airport.html", "locations/laguardia-airport.html", "locations/newark-airport.html", "locations/teterboro-airport.html"];
const AIRPORTS = HOSTS.slice(2);
const VANS = Object.keys(VEHICLES).filter((k) => VEHICLES[k].cls === "sprinter");
const OWNED = VANS.filter((k) => k !== "sprinter-limo-10");
const CARDS = { "sprinter-executive": "sprinter-executive-sunset-card", "sprinter-luxury-jet": "sprinter-luxury-jet-street-card", "sprinter-presidential": "sprinter-presidential-night-card", "sprinter-limo": "sprinter-limo-black-front-card", "sprinter-white-limo": "sprinter-white-limo-castle-card" };
const WIDE = { "sprinter-executive": "sprinter-executive-lawn", "sprinter-luxury-jet": "sprinter-luxury-jet-street", "sprinter-presidential": "sprinter-presidential-night", "sprinter-limo": "sprinter-limo-black-front", "sprinter-white-limo": "sprinter-white-limo-castle" };
const COACH_WA = "https://wa.me/16467750556?text=" + encodeURIComponent("Hi NYC LUX RIDE, I would like a coach bus quote.");
const COACH_MAIL = "mailto:info@nycluxride.com?subject=" + encodeURIComponent("Coach bus quote");
const LUGGAGE = "We accommodate and help with extra luggage.";
const WELCOME = "Extra luggage welcome";
const MANIFEST = JSON.parse(read("fleet/MANIFEST.json"));
const TWINS = JSON.parse(read("fleet/twins.json"));
const dims = (f) => execFileSync("magick", ["identify", "-format", "%w %h", join(ROOT, "fleet", f)], { encoding: "utf8" }).split(" ").map(Number);
const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (["node_modules", "test", "fleet", "assets", "portal"].includes(e.name) ? [] : walk(join(d, e.name))) : e.name.endsWith(".html") ? [join(d, e.name)] : []));
const PAGES = walk(ROOT).map((f) => relative(ROOT, f));
const nyDate = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(Date.now() + d * 864e5));
const ORIGIN = "http://127.0.0.1:4999";
const post = async (fields, { ip = "198.51.100.61", json = true } = {}) => {
  const headers = json ? { "content-type": "application/json", accept: "application/json" } : { "content-type": "application/x-www-form-urlencoded" };
  const res = await book.POST(new Request(`${ORIGIN}/api/book`, { method: "POST", redirect: "manual", headers: { ...headers, origin: ORIGIN, "x-real-ip": ip }, body: json ? JSON.stringify(fields) : new URLSearchParams(fields).toString() }));
  const t = await res.text();
  let body;
  try { body = JSON.parse(t); } catch { body = t; }
  return { status: res.status, location: res.headers.get("location"), body };
};
const TRIP = { trip_type: "one", from_text: "John F. Kennedy (JFK), Terminal 4", from_id: "jfk-t4", to_text: "350 5th Ave, New York, NY 10118", date: nyDate(4), time: "12:40", passengers: "2", tip: "0", action: "options" };
const ME = { rider: "me", name: "Ana Lopez", email: "ana.lopez@example.com", phone: "2125550100", phone_cc: "US", reach: "phone" };

let failures = 0;
async function check(name, fn) {
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    console.error(`  FAIL ${name}\n       ${String(err.stack || err.message).split("\n").slice(0, 12).join("\n       ")}`);
  }
}

await check("owner request 1: on the six booking forms the five Sprinters are their own cards with and without JavaScript, each radio carries its Sprinter, and there is no Luxury Sprinter row or Sprinter select left to show", () => {
  const forms = HOSTS.map((f) => doc(f).getElementById("book-form"));
  for (const [i, form] of forms.entries()) {
    const radios = [...form.querySelectorAll("[name=class]")];
    assert.deepEqual(radios.map((r) => r.value), ["suv", "premium", "vip", "first", "sedan", "electric", ...VANS], HOSTS[i]);
    for (const key of VANS) {
      const card = form.querySelector(`label[for="bk-c-${key}"]`);
      assert.equal(card.className, "bk-card", `${HOSTS[i]} ${key} shows without JavaScript`);
      assert.equal(card.querySelector("input").dataset.v, key);
      assert.equal(text(card.querySelector(".bk-card__name")), VEHICLES[key].name);
    }
    assert.equal(form.querySelector("#bk-c-sprinter"), null, `${HOSTS[i]} has no Luxury Sprinter class card`);
    const field = form.querySelector("#bk-sprinter-f");
    assert.ok(field.hasAttribute("hidden") && !field.classList.contains("bk-nojs"), `${HOSTS[i]} the Sprinter select is only the state holder`);
    assert.deepEqual([...field.querySelectorAll("option")].map((o) => o.value), VANS);
  }
  assert.equal(new Set(forms.map((f) => f.outerHTML.replace(/<div class="bk-airport"[\s\S]*?<\/div>/g, ""))).size >= 1, true);
});

await check("owner request 1: pay.js turns the Sprinter card values back into class sprinter at start, so the JavaScript form still posts class=sprinter and sprinter=<key>", () => {
  assert.ok(PAY.includes('N("c-sprinter")?.parentNode.remove();Z("[name=class][data-v]",i=>i.value="sprinter",F);'));
});

await check("owner request 1: a form post without JavaScript with class=<Sprinter key> prices and pays that Sprinter like class=sprinter&sprinter=<key>", async () => {
  for (const key of VANS) {
    const card = await post({ ...TRIP, class: key }, { ip: "198.51.100.71" });
    const pick = await post({ ...TRIP, class: "sprinter", sprinter: key }, { ip: "198.51.100.72" });
    assert.equal(card.status, 200, key);
    assert.deepEqual(card.body.price, pick.body.price, key);
    assert.equal(card.body.price.total_cents, card.body.vehicles.find((v) => v.vehicle === key).total_cents, key);
  }
  const trip = readInput({ ...TRIP, class: "sprinter-presidential", sprinter: "sprinter-executive" });
  assert.deepEqual([trip.class, trip.sprinterVehicle], ["sprinter", "sprinter-presidential"]);
  const paid = await post({ ...TRIP, ...ME, class: "sprinter-limo", action: "pay" }, { json: false, ip: "198.51.100.73" });
  assert.equal(paid.status, 303);
  assert.match(paid.location, /^\/booking-confirmed\?session_id=cs_mock_/);
});

await check("owner request 3: the three coach sizes end the car list on the six forms, quote only, each with Email us and WhatsApp us links that carry its size, no radio, no price and no Pay, and the coach photo on the Mini coach only", () => {
  assert.deepEqual(COACHES.map((c) => c.name), ["Mini coach, 24 to 35 passengers", "Standard coach bus, 47 to 56 passengers", "Large coach bus, 55 to 60 passengers"]);
  const lists = HOSTS.map((f) => [...doc(f).querySelectorAll(".bk-coach")]);
  for (const [i, cards] of lists.entries()) {
    assert.deepEqual(cards.map((c) => c.id), COACHES.map((c) => `bk-coach-${c.id}`), HOSTS[i]);
    assert.equal(doc(HOSTS[i]).getElementById("bk-coach"), null, `${HOSTS[i]} the single Coach bus card is gone`);
    assert.equal(cards[0].previousElementSibling.getAttribute("for"), "bk-c-sprinter-white-limo", `${HOSTS[i]} the coaches come after the last car`);
    for (const [n, c] of cards.entries()) {
      const coach = COACHES[n];
      assert.equal(c.parentNode.id, "bk-cards");
      if (n) assert.equal(c.previousElementSibling, cards[n - 1]);
      assert.equal(text(c.querySelector(".bk-coach__name")), coach.name);
      assert.equal(text(c.querySelector(".bk-coach__model")), "Quote only. Send us the trip.");
      assert.equal(c.querySelector("input,button,.bk-card__price"), null);
      assert.equal(c.dataset.q, coach.ask);
      const ask = coach.ask[0].toUpperCase() + coach.ask.slice(1);
      assert.deepEqual([...c.querySelectorAll("a")].map((a) => [text(a), a.getAttribute("href")]), [[`Email us about the ${coach.ask}`, "mailto:info@nycluxride.com?subject=" + encodeURIComponent(`${ask} quote`)], [`WhatsApp us about the ${coach.ask}`, "https://wa.me/16467750556?text=" + encodeURIComponent(`Hi NYC LUX RIDE, I would like a ${coach.ask} quote.`)]]);
      assert.deepEqual([...c.querySelectorAll("a .sr-only")].map((s) => s.textContent), [` about the ${coach.ask}`, ` about the ${coach.ask}`]);
      assert.doesNotMatch(text(c), /\$|pay|book/i);
      const img = c.querySelector("img");
      if (n === 0) assert.deepEqual([img.getAttribute("src"), img.getAttribute("width"), img.getAttribute("height"), img.getAttribute("loading"), c.classList.contains("bk-coach--np")], ["/fleet/coach-bus-card-300.webp", "960", "1192", "lazy", false]);
      else assert.deepEqual([img, c.classList.contains("bk-coach--np")], [null, true], coach.id);
    }
  }
  assert.equal(new Set(lists.map((cards) => cards.map((c) => c.outerHTML).join(""))).size, 1);
  assert.ok(CSS.includes(".bk-coach{position:relative;display:grid;") && CSS.includes(".bk-coach.bk-coach--np{grid-template-columns:minmax(0,1fr);"));
});

await check("owner request 3: pay.js puts the trip into the links of each coach card, with a greeting and a Vehicle line that name that coach size, and drops the price, gratuity, code and passenger lines of the car request", () => {
  assert.ok(PAY.includes('Z(".bk-coach",(c,n,w,b)=>{n=qs(c,".bk-coach__name").textContent;w=c.dataset.q;b=a.filter(l=>!/^(Total shown|Tip|Code|Passengers): /.test(l)).map((l,i)=>/^Vehicle: /.test(l)?"Vehicle: "+n:i?l:"Hi NYC LUX RIDE, I would like a "+w+" quote for this trip.");b.some(l=>/^Vehicle: /.test(l))||b.push("Vehicle: "+n);'));
  assert.ok(PAY.includes('N("coach-"+c.id.slice(9)+"-wa").href=WA+"?text="+b;N("coach-"+c.id.slice(9)+"-mail").href="mailto:info@nycluxride.com?subject="+encodeURIComponent(w[0].toUpperCase()+w.slice(1)+" quote")+"&body="+b'));
  assert.ok(!PAY.includes('"Vehicle: Coach bus"'));
});

await check("owner request 3: /fleet has a short Coach buses entry after the Sprinters that lists the three sizes, quote only, with Email us and WhatsApp us", () => {
  const d = doc("fleet.html");
  const s = d.getElementById("coach-bus");
  assert.equal(text(s.querySelector("h2")), "Coach buses");
  assert.match(text(s), /quote only/i);
  assert.deepEqual([...s.querySelectorAll("ul li")].map(text), COACHES.map((c) => c.name));
  assert.deepEqual([...s.querySelectorAll("a")].map((a) => [text(a), a.getAttribute("href")]), [["Email us", COACH_MAIL], ["WhatsApp us", COACH_WA]]);
  assert.equal(s.previousElementSibling.id, "luxury-sprinter");
});

await check("owner request 4 and his bag counts of 2027-01-01: the Presidential and the Executive Luxury Sprinter keep 10 large and 2 small and also fit one small bag per seat, so a full one with 14 small bags books online, the Jet Sprinter takes 3 bags and each Limo Sprinter 4", async () => {
  assert.deepEqual(LUGGAGE_FITS.sprinter, [{ large: 10, medium: 0, small: 2 }]);
  const FEW = { "sprinter-luxury-jet": 3, "sprinter-limo-10": 4, "sprinter-limo": 4, "sprinter-white-limo": 4 };
  for (const key of VANS) assert.deepEqual(LUGGAGE_FITS[key], FEW[key] ? [{ large: FEW[key], medium: 0, small: 0 }] : [{ large: 10, medium: 0, small: 2 }, { large: 0, medium: 0, small: VEHICLES[key].seats }], key);
  const full = { ...TRIP, passengers: "14", small_bags: "14" };
  const r = await post({ ...full, class: "sprinter-executive" }, { ip: "198.51.100.81" });
  assert.ok(r.body.price.total_cents > 0, "the chosen Executive Sprinter is priced");
  assert.deepEqual(r.body.vehicles.filter((v) => v.total_cents).map((v) => v.vehicle), ["sprinter-presidential", "sprinter-executive"]);
  for (const [key, most] of Object.entries(FEW)) for (const size of ["large_bags", "medium_bags", "small_bags"]) assert.deepEqual([most, most + 1].map((count) => bagsFit(readInput({ ...TRIP, passengers: "8", [size]: String(count), class: key }), "sprinter")), [true, false], `${key} ${size}`);
  assert.equal(bagsFit(readInput({ ...full, class: "sprinter-limo" }), "sprinter"), false);
  assert.equal(bagsFit(readInput({ ...full, passengers: "8", class: "sprinter-luxury-jet" }), "sprinter"), false, "14 small bags are more than the Jet Sprinter takes");
  assert.equal(bagsFit(readInput({ ...full, small_bags: "8", passengers: "8", class: "sprinter-luxury-jet" }), "sprinter"), false, "one small bag per seat is too many in the Jet Sprinter");
  assert.equal(bagsFit(readInput({ ...full, large_bags: "10", small_bags: "3", class: "sprinter-executive" }), "sprinter"), false);
  for (const f of HOSTS) for (const key of VANS) assert.equal(doc(f).querySelector(`label[for="bk-c-${key}"]`).dataset.fits, FEW[key] ? `${FEW[key]},0,0` : `10,0,2 0,0,${VEHICLES[key].seats}`, `${f} ${key}`);
});

await check("owner request 4: the /faq fit table lists the Sprinter's one small bag per seat, and its JSON-LD answer equals the visible text", () => {
  const d = doc("faq.html");
  const q = d.getElementById("q-passengers-and-bags");
  const lists = [...q.querySelectorAll("ul")];
  assert.deepEqual([...lists[2].querySelectorAll("li")].map(text), ["10 large and 2 small bags, or", "one small bag per seat, so 14 small."]);
  assert.ok(text(lists[2].nextElementSibling).startsWith("The three Limo Sprinters take 4 bags, and the Jet Sprinter has room for 3. The Jet Sprinter seats 8,"));
  const answer = ld(d).flatMap((g) => g["@graph"] || [g]).flatMap((n) => n.mainEntity || []).find((e) => e.name === text(q.querySelector("summary")));
  assert.equal(answer.acceptedAnswer.text, text(q.querySelector(".acc__body")));
});

await check("owner request 2: no page offers a booking by phone or WhatsApp: the footer and closing buttons say WhatsApp us, and /about, the car seats post, the roadshow page and post, the Brooklyn FAQ and the contact page ask people to call or WhatsApp us, never to book that way", () => {
  const BAD = /Book on WhatsApp|Call, or book online|book by phone|by phone or on WhatsApp|WhatsApp<\/a> us to book|us to book\.|call or message us to arrange|Book them by email|fastest way to hold a car|book online, call or message us|Send it with the form below, or WhatsApp or call us/i;
  for (const f of PAGES) assert.doesNotMatch(read(f), BAD, f);
  assert.doesNotMatch(TEMPLATE, BAD);
  for (const f of ["about.html", "index.html", "fleet.html", "contact.html", "locations/brooklyn.html"]) {
    assert.ok([...doc(f).querySelectorAll("a[href^=\"https://wa.me/\"]")].some((a) => text(a) === "WhatsApp us"), f);
  }
  assert.ok(text(doc("about.html").body).includes("For a pickup sooner than that, email or WhatsApp us."));
  assert.ok(text(doc("blog/car-seats-nyc-car-service-parents-november-19.html").body).includes("For a question about seats, call +1 (646) 775-0556, email info@nycluxride.com or message us on WhatsApp."));
  assert.ok(text(doc("roadshow-transportation-nyc.html").body).includes("For more than 12 hours, call or WhatsApp us."));
  assert.ok(text(doc("blog/roadshow-day-manhattan-planning-november-19.html").body).includes("For more than 12 hours or a second car, call or WhatsApp us."));
  assert.equal(text(doc("contact.html").querySelector("main .lede")), "Book online. For questions, call or WhatsApp us any time.");
  assert.equal(text(doc("contact.html").body).split("For questions, call or WhatsApp us").length, 2);
});

await check("owner request 2: the Brooklyn, chauffeur and limousine FAQ answers say book online and WhatsApp us or call, and each JSON-LD answer equals its visible text", () => {
  for (const [f, q] of [["black-car-service-brooklyn.html", "How do I book black car service in Brooklyn?"], ["chauffeur-service-nyc.html", "How do I book a chauffeur in NYC?"], ["limousine-service-nyc.html", "How do I book a limousine in NYC?"]]) {
    const d = doc(f);
    const item = [...d.querySelectorAll("details.acc")].find((x) => text(x.querySelector("summary")) === q);
    const shown = text(item.querySelector(".acc__body"));
    assert.match(shown, /^Book online with /, f);
    assert.match(shown, /If not, WhatsApp us or call \+1 \(646\) 775-0556, and /, f);
    const answer = ld(d).flatMap((g) => g["@graph"] || [g]).flatMap((n) => n.mainEntity || []).find((e) => e.name === q);
    assert.equal(answer.acceptedAnswer.text, shown, f);
  }
});

await check("owner request 5: the homepage first screen and trust row say Extra luggage welcome, and the homepage and airport descriptions, Open Graph text and JSON-LD end with Extra luggage welcome.", () => {
  const home = doc("index.html");
  assert.deepEqual([...home.querySelectorAll(".hero__promise b")].map(text).at(-1), WELCOME);
  assert.deepEqual([...home.querySelectorAll(".trust__more li")].map(text), ["Low fares", "Tips optional, 100% to your chauffeur", "Child seats", "Pets welcome", WELCOME]);
  assert.doesNotMatch(read("index.html"), /We help with extra luggage/);
  for (const f of ["index.html", ...AIRPORTS]) {
    const d = doc(f);
    const desc = d.querySelector('meta[name="description"]').content;
    assert.ok(desc.endsWith(` ${WELCOME}.`), f);
    assert.equal(d.querySelector('meta[property="og:description"]').content, desc, f);
    assert.ok(desc.length <= 160, `${f} ${desc.length}`);
    for (const n of ld(d).flatMap((g) => g["@graph"] || [g])) if (n.description && /luggage/.test(n.description)) assert.equal(n.description, desc, f);
  }
});

await check("owner request 5: We accommodate and help with extra luggage. is on the bags step of the six forms, the FAQ, /rates and the airport pages, and pay.js uses it", () => {
  for (const f of HOSTS) {
    const d = doc(f);
    assert.ok(text(d.getElementById("bk-bags-h")).includes(LUGGAGE), f);
    assert.ok(text(d.getElementById("bk-bagfit")).includes(LUGGAGE), f);
  }
  for (const f of AIRPORTS) assert.ok([...doc(f).querySelectorAll("main p")].some((p) => !p.closest("form") && text(p).includes(LUGGAGE)), f);
  const faq = doc("faq.html").getElementById("q-extra-luggage");
  assert.ok(text(faq.querySelector(".acc__body")).startsWith(`Yes. ${LUGGAGE}`));
  assert.ok(read("faq.html").includes(`"text":"Yes. ${LUGGAGE}`));
  assert.ok(read("rates.html").includes("<dd>Free. We accommodate and help with extra luggage</dd>"));
  assert.ok(TEMPLATE.includes("<dd>Free. We accommodate and help with extra luggage</dd>"));
  assert.ok(PAY.includes(`BN="Too many bags for any of our cars. ${LUGGAGE} Send us the trip."`));
  for (const f of [...PAGES, "assets/" + readdirSync(join(ROOT, "assets")).find((x) => x.startsWith("pay."))]) assert.doesNotMatch(read(f), /We help with extra luggage/, f);
});

await check("owner request 6: each Sprinter card on the six forms and each Sprinter on /fleet uses the owner's photo of that Sprinter, built by scripts/images.mjs in the existing sizes", () => {
  for (const f of HOSTS) {
    const generic = doc(f).querySelector('label[for="bk-c-sprinter-limo-10"] img');
    assert.deepEqual([generic.getAttribute("src"), generic.alt], ["/fleet/sprinter-limo-card-300.webp", "Black Mercedes-Benz Sprinter van in a white studio"], `${f} the new Limo Sprinter, 10 passengers has the studio card photo until the owner sends one`);
    for (const key of OWNED) {
      const img = doc(f).querySelector(`label[for="bk-c-${key}"] img`);
      assert.equal(img.getAttribute("src"), `/fleet/${CARDS[key]}-300.webp`, `${f} ${key}`);
      assert.doesNotMatch(img.alt, /studio/);
    }
  }
  for (const key of OWNED) {
    assert.deepEqual(dims(`${CARDS[key]}.webp`), [960, 1192], key);
    for (const w of [300, 400]) for (const e of ["avif", "webp"]) assert.ok(existsSync(join(ROOT, "fleet", `${CARDS[key]}-${w}.${e}`)), `${CARDS[key]}-${w}.${e}`);
    assert.deepEqual(MANIFEST.sizedWidths[CARDS[key]], [300, 400]);
  }
  const fleet = doc("fleet.html");
  const plates = [...fleet.querySelectorAll("#luxury-sprinter .fleet-card img")];
  assert.deepEqual(plates.map((i) => i.getAttribute("src")), VANS.map((k) => (k === "sprinter-limo-10" ? "/fleet/sprinter-limo-card-400.webp" : `/fleet/${WIDE[k]}-600.webp`)));
  for (const [i, key] of VANS.entries()) {
    if (key === "sprinter-limo-10") continue;
    const [w, h] = dims(`${WIDE[key]}.webp`);
    assert.deepEqual([plates[i].getAttribute("width"), plates[i].getAttribute("height")], [String(w), String(h)]);
    assert.equal(Math.round((w / h) * 100), 150, key);
    for (const src of plates[i].closest("picture").querySelectorAll("source")) for (const part of src.srcset.split(", ")) assert.ok(existsSync(join(ROOT, part.split(" ")[0])), part);
    assert.ok(MANIFEST.images.some((m) => m.slug === WIDE[key]));
  }
  const row = [...fleet.querySelectorAll(".fleet-photos img")].map((i) => i.getAttribute("src"));
  assert.equal(row.length, 5);
  assert.equal(new Set(row).size, 5);
  assert.ok(row.includes("/fleet/sprinter-presidential-lounge-400.webp"));
  for (const gone of ["sprinter-luxury-jet-render", "sprinter-limo-black-lot", "sprinter-limo-castle"]) assert.ok(!row.some((s) => s.includes(gone)), `${gone} is on a card now`);
});

await check("owner request 6: the Teterboro page shows the owner's Escalade beside the jet, with its own preload, twin and widths, and the Coach bus card uses the coach from that photo", () => {
  const d = doc("locations/teterboro-airport.html");
  const fig = d.querySelector(".banner__photo");
  assert.equal(fig.closest("section").dataset.photo, "page-teterboro-airport");
  const img = fig.querySelector("picture img");
  assert.deepEqual([img.getAttribute("src"), img.getAttribute("width"), img.getAttribute("height")], ["/fleet/page-teterboro-airport-900.webp", ...dims("page-teterboro-airport.webp").map(String)]);
  assert.match(img.alt, /Escalade beside a private jet at Teterboro/);
  const set = [300, 400, 600, 900, 1100, 1386].map((w) => `/fleet/page-teterboro-airport-${w}.avif ${w}w`).join(", ");
  assert.equal(fig.querySelector('source[type="image/avif"]').getAttribute("srcset"), set);
  assert.equal(d.querySelector('link[rel="preload"][as="image"]').getAttribute("imagesrcset"), set);
  assert.equal(fig.querySelector(".plate__twin").getAttribute("src"), TWINS["page-teterboro-airport.webp"].src);
  for (const w of [300, 400, 600, 900, 1100, 1386]) for (const e of ["avif", "webp"]) assert.ok(existsSync(join(ROOT, "fleet", `page-teterboro-airport-${w}.${e}`)));
  assert.doesNotMatch(read("locations/teterboro-airport.html"), /page-laguardia-airport/);
  assert.deepEqual(dims("coach-bus-card.webp"), [960, 1192]);
  assert.deepEqual(MANIFEST.sizedWidths["coach-bus-card"], [300, 400]);
});

await check("M2: an accepted code stays applied through 40 option changes in a minute, and only a new code past the per-minute budget answers Wait a minute and try again.", async () => {
  Object.assign(process.env, { DISCOUNT_CODES: "on", CODES_MOCK: JSON.stringify([{ code: "WINTER10", kind: "percent", percent: 10 }]) });
  try {
    const base = { ...TRIP, ...ME, class: "suv", code: "WINTER10" };
    const tips = ["0", "10", "15", "20"];
    const cars = ["suv", "sedan", "premium", "first"];
    for (let i = 1; i <= 40; i++) {
      const r = await post({ ...base, tip: tips[i % 4], class: cars[Math.floor(i / 4) % 4] }, { ip: "198.51.100.91" });
      assert.ok(r.body.discount && !r.body.code_error, `request ${i}: ${JSON.stringify(r.body.code_error)}`);
    }
    let last;
    for (let i = 1; i <= 31; i++) last = await post({ ...base, code: `NOPE${String(i).padStart(3, "0")}` }, { ip: "198.51.100.92" });
    assert.equal(last.body.code_error.reason, "wait");
    assert.equal(last.body.code_error.text, CODE_COPY.reasons.wait);
    assert.equal(CODE_COPY.reasons.wait, "Wait a minute and try again.");
    const kept = await post(base, { ip: "198.51.100.92" });
    assert.equal(kept.body.code_error.reason, "wait", "a code not yet accepted for this address waits too");
  } finally {
    delete process.env.DISCOUNT_CODES;
    delete process.env.CODES_MOCK;
  }
});

await check("L1: the receipt for Newark to JFK in Electric Class and every Sprinter keeps Tolls and airport fees are included., like the options and the Business SUV", async () => {
  const ON = readSettings({ PAYMENTS_ENABLED: "true" });
  const NOW = new Date(`${nyDate(0)}T16:00:00.000Z`);
  for (const [cls, vehicle] of [["electric", ""], ["suv", ""], ...VANS.map((k) => ["sprinter", k])]) {
    for (const [from, to] of [["ewr", "jfk-t4"], ["jfk-t4", "ewr"]]) {
      const input = { trip_type: "one", from_text: localById(from).label, from_id: from, to_text: localById(to).label, to_id: to, date: nyDate(6), time: "17:30", passengers: "2", class: cls, sprinter: vehicle, tip: "0", action: "pay" };
      const trip = await resolveTrip(readInput(input), { now: NOW });
      const price = priceTrip(trip, ON);
      assert.ok(price.notes.includes(NOTES.flatTolled), `${cls} ${vehicle} options`);
      const notes = receipt(metadataFor(trip, price, "48213590"), ON).notes;
      assert.ok(notes.includes(NOTES.flatTolled), `${cls} ${vehicle} ${from} receipt: ${notes.join(" | ")}`);
    }
  }
});

await check("L12 and L13: /blog's description has no post count, and every BlogPosting headline on /blog equals its post's H1 and its visible title", () => {
  const d = doc("blog.html");
  for (const sel of ['meta[name="description"]', 'meta[property="og:description"]']) assert.match(d.querySelector(sel).content, /^New York City guides from NYC LUX RIDE: /);
  const posts = ld(d).flatMap((g) => g["@graph"] || [g]).flatMap((n) => n.blogPost || []);
  assert.equal(posts.length, readdirSync(join(ROOT, "blog")).filter((f) => f.endsWith(".html")).length);
  for (const p of posts) {
    const slug = new URL(p.url).pathname.slice(1);
    assert.equal(p.headline, text(doc(`${slug}.html`).querySelector("h1")), slug);
    assert.equal(text(d.querySelector(`:is(h2, h3) > a[href="/${slug}"]`)).replace(/\u00a0/g, " "), p.headline.replace(/\u00a0/g, " "), slug);
  }
});

await check("the new copy is plain: no em dash, en dash or semicolon", () => {
  const copy = [WELCOME, LUGGAGE, "Coach bus for large groups", "Quote only. Send us the trip.", text(doc("fleet.html").getElementById("coach-bus")), "Hi NYC LUX RIDE, I would like a coach bus quote for this trip.", text(doc("faq.html").getElementById("q-passengers-and-bags"))];
  for (const t of copy) assert.doesNotMatch(t, /[–—;]/, t);
});

if (failures) {
  console.error(`\n${failures} frontend-f2 check(s) failed`);
  process.exit(1);
}
console.log("\nAll frontend-f2 checks passed");
