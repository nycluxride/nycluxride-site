import { CLASSES, VEHICLES, AIRFIELDS, FLAT_TOWNS } from "./_rates.mjs";
import { TIP_SHARE } from "./_copy.mjs";
import { timesSquare, hourRate, exampleFigures, CARS, SPRINTERS, CARD_KEYS, AIRPORTS, pricingDay, routeNote } from "./_prices.mjs";
import { withTables } from "./_book.mjs";
import { minHoursOf, RATE_KEYS } from "./_trip.mjs";

const AIRPORT_NAMES = { jfk: "JFK", lga: "LaGuardia", ewr: "Newark", teb: "Teterboro", hpn: "Westchester", mmu: "Morristown" };
const AIRPORT_JSON = {
  jfk: { "@type": "Airport", name: "John F. Kennedy International Airport", iataCode: "JFK" },
  lga: { "@type": "Airport", name: "LaGuardia Airport", iataCode: "LGA" },
  ewr: { "@type": "Airport", name: "Newark Liberty International Airport", iataCode: "EWR" },
  teb: { "@type": "Airport", name: "Teterboro Airport", iataCode: "TEB" },
};
const COLUMNS = ["jfk", "ewr", "teb", "lga"];
const CITY_AIRPORT = "hpn";
const SUVS = Object.keys(VEHICLES).filter((key) => VEHICLES[key].cls === "suv");
const HOURLY_ROWS = ["suv", "premium", "vip", "first", "sedan", "electric"];
const FAQ_ORDER = ["suv", "sedan", "first", "premium"];
const ARTICLE = { suv: "a ", premium: "a ", first: "", sedan: "an " };

const dollars = (cents, decimals) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: decimals ? 2 : cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
export const money = (cents) => dollars(cents, false);
export const money2 = (cents) => dollars(cents, true);
const plain = (cents) => String(cents % 100 ? (cents / 100).toFixed(2) : cents / 100);
const nowrap = (text) => `<span class="nowrap">${text}</span>`;
const list = (items, word = "and") => (items.length > 1 ? `${items.slice(0, -1).join(", ")} ${word} ${items.at(-1)}` : items.join(""));
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const both = (parts) => ({ html: parts.map((part) => (typeof part === "string" ? part : nowrap(part.name))).join(""), text: parts.map((part) => (typeof part === "string" ? part : part.name)).join("") });
const named = (name) => ({ name });
const order = (rows) => rows.map((row, i) => [row, i]).sort((a, b) => a[0].cents - b[0].cents || a[1] - b[1]).map(([row]) => row);

const ROUTE = "hudson";
const PAIR = "ewr-jfk";
const PAIR_TRIP = "Newark Airport (EWR) to JFK";
const PAIR_ROUTE = `${PAIR_TRIP}, either direction`;
const PLACES = { jfk: "JFK Airport", lga: "LaGuardia Airport", ewr: "Newark Airport (EWR)", teb: "Teterboro Airport", hpn: "Westchester Airport (HPN)", mmu: "Morristown Airport (MMU)" };
const ALL_IN = ", with tolls, airport fees and the service fee included.";
const CITY = "any New York City address, Manhattan included";
const MIDTOWN = "Times Square in Manhattan";
const FIELD_KEYS = Object.keys(AIRFIELDS);
const cardArea = (cls, word) => list(["New York City", ...FLAT_TOWNS[cls].towns], word);
const transfer = (where, to) => `${where} to or from ${to}, one way${ALL_IN}`;
const PAIR_TEXT = `${PAIR_ROUTE}, one way with no stops${ALL_IN} This price is only for this airport-to-airport trip.`;
const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const word = (n) => WORDS[n] || String(n);

export async function rateModel(table, date = pricingDay()) {
  const [figures, examples] = await Promise.all([timesSquare(table, date), exampleFigures(table, date, [PAIR])]);
  const flat = (cls, airport) => ((table.FLAT_KEEP[cls] || {})[airport] || []).includes("manhattan");
  const city = (cls, airport) => flat(cls, airport) && Object.values((table.ZONE_FLATS[cls] || {})[airport] || {}).every((cents) => cents === figures.air[cls][airport]);
  const lowest = (airport) => Math.min(...SPRINTERS.map((key) => figures.nyc[key][airport]));
  const hour = Object.fromEntries(Object.entries(figures.hour).map(([key, figure]) => [key, { ...figure, rate: hourRate(figure) }]));
  const hours = withTables(table, () => ({ car: minHoursOf("sedan"), sprinter: minHoursOf(SPRINTERS[0]) }));
  const pairs = Object.fromEntries(RATE_KEYS.map((key) => [key, examples[PAIR][key].total]));
  const seatsAt = (cents, low) => Math.max(...SPRINTERS.filter((key) => cents[key] === low).map((key) => VEHICLES[key].seats));
  const seats = { airport: Math.min(...COLUMNS.map((airport) => seatsAt(Object.fromEntries(SPRINTERS.map((key) => [key, figures.nyc[key][airport]])), lowest(airport)))), pair: seatsAt(pairs, Math.min(...SPRINTERS.map((key) => pairs[key]))) };
  return { ...figures, hour, flat, city, lowest, seats, hours, pairs, routes: table.ROUTE_CAPS[ROUTE].totals, extras: table.EXTRAS, fee: table.FEE_PERCENT, wait: table.WAIT };
}

const TIP_TAIL = ` A tip is optional and ${TIP_SHARE.field}.`;

function airportAnswer(model, airport, tail) {
  const lead = "It's ";
  const flats = FAQ_ORDER.filter((cls) => model.flat(cls, airport));
  const others = FAQ_ORDER.filter((cls) => !model.flat(cls, airport));
  const rest = (rows) => order(rows).flatMap((row, i, all) => [i === 0 ? "" : i === all.length - 1 ? " and " : ", ", named(row.name), i === 0 ? ` is ${row.money}` : ` ${row.money}`]);
  const row = (cls) => ({ name: CLASSES[cls].name, cents: model.air[cls][airport], money: money(model.air[cls][airport]) });
  const city = [{ name: CLASSES.electric.name, cents: model.nyc.electric[airport], money: money(model.nyc.electric[airport]) }, { name: CLASSES.sprinter.name, cents: model.lowest(airport), money: `from ${money(model.lowest(airport))}` }];
  const included = ", with tolls, airport fees and the service fee included.";
  const parts = flats.length
    ? [lead, ...flats.flatMap((cls, i) => [i === 0 ? "" : i === flats.length - 1 ? " and " : ", ", `${money(model.air[cls][airport])} in ${ARTICLE[cls]}`, named(CLASSES[cls].name)]), ` from anywhere in Manhattan${included} From Times Square, `, ...rest([...others.map(row), ...city]), "."]
    : [lead, `${money(model.air[others[0]][airport])} in ${ARTICLE[others[0]]}`, named(CLASSES[others[0]].name), ` from Times Square${included} `, ...rest([...others.slice(1).map(row), ...city]), "."];
  return both([...parts, tail]);
}

function costAnswer(model) {
  const rows = order(COLUMNS.map((airport) => ({ airport, cents: model.air.sedan[airport] })));
  const prices = list(rows.map((row, i) => `${money(model.air.sedan[row.airport])} ${i === 0 ? "from Times Square " : ""}to ${AIRPORT_NAMES[row.airport]}`));
  return both(["It's ", `${prices} in an `, named(CLASSES.sedan.name), ". Tolls, airport fees and the service fee are included, and the price stays the same in any traffic. Other addresses show their total before you pay."]);
}

function hourlyAnswer(model) {
  const suv = SUVS.map((key) => model.hour[key].rate);
  const from = Math.min(...suv) === Math.max(...suv) ? "" : "from ";
  return both(["It's ", `${money(model.hour.sedan.rate)} per hour in an `, named(CLASSES.sedan.name), ` and ${from}${money(Math.min(...suv))} in a `, named(CLASSES.suv.name), ", with a ", named(`${model.hours.car}-hour`), ` minimum, or ${model.hours.sprinter} hours in a Sprinter. A ${model.fee}% service fee is added at booking, and tolls and parking are charged after the ride.`]);
}

const minimumAnswer = (model) => both([`${capital(word(model.hours.car))} hours, or ${word(model.hours.sprinter)} in a Sprinter. For an `, named(CLASSES.sedan.name), ` that's ${money(model.hour.sedan.fare)} plus the service fee, with tolls and parking after the ride.`]);

function groupsOf(model, pick) {
  const byClass = CARS.map((cls) => [cls, COLUMNS.filter((airport) => pick(cls, airport))]).filter(([, airports]) => airports.length);
  const groups = [];
  for (const [cls, airports] of byClass) {
    const found = groups.find((group) => group.airports.join() === airports.join());
    if (found) found.classes.push(cls);
    else groups.push({ airports, classes: [cls] });
  }
  groups.sort((a, b) => b.airports.length - a.airports.length || COLUMNS.indexOf(a.airports[0]) - COLUMNS.indexOf(b.airports[0]));
  return { one: byClass.length === 1, groups };
}

const namesOf = (group) => `${group.classes[0] === "first" ? "" : "the "}${list(group.classes.map((cls) => CLASSES[cls].name))}`;

function flatFoot(model) {
  const { one, groups } = groupsOf(model, model.flat);
  if (!groups.length) return "";
  const phrases = groups.map((group) => `${namesOf(group)} between Manhattan and ${list(group.airports.map((airport) => AIRPORT_NAMES[airport]), "or")}`);
  return capital(`${list(phrases)} ${one ? "has" : "have"} one flat price for every address. `);
}

function cityLine(model) {
  const row = (cls) => ({ name: CLASSES[cls].name, cents: CARS.includes(cls) ? model.air[cls][CITY_AIRPORT] : model.nyc[cls][CITY_AIRPORT] });
  const prices = (rows) => list(order(rows).map((item) => `${nowrap(item.name)} ${money(item.cents)}`));
  const others = CARS.filter((cls) => !model.flat(cls, CITY_AIRPORT));
  const manhattan = CARS.filter((cls) => model.flat(cls, CITY_AIRPORT) && !model.city(cls, CITY_AIRPORT));
  const fixed = [...CARS.filter((cls) => model.city(cls, CITY_AIRPORT)), "electric", ...CARD_KEYS];
  return `${AIRPORT_NAMES[CITY_AIRPORT]} (HPN) to or from any address in ${nowrap("New York City")}, one way: ${prices(fixed.map(row))}, with tolls, airport fees and the service fee included.${manhattan.length ? ` From any Manhattan address, ${prices(manhattan.map(row))}.` : ""}${others.length ? ` From Times Square, ${prices(others.map(row))}.` : ""} Sprinters show their total before you pay.`;
}

const fieldLine = (model, field) => `${AIRPORT_NAMES[field]} (${field.toUpperCase()}) to or from any address in ${cardArea(CARD_KEYS[0], "or").replace("New York City", nowrap("New York City"))}, one way: ${list(CARD_KEYS.map((cls) => `${nowrap(CLASSES[cls].name)} ${money(model.nyc[cls][field])}`))}, with tolls, airport fees and the service fee included. Other classes show their total before you pay.`;

const range = (values, unit = "") => (Math.min(...values) === Math.max(...values) ? money(values[0]) : `${money(Math.min(...values))} <small class="unit">to</small> ${money(Math.max(...values))}${unit}`);

const lowestAirport = (model) => Math.min(...COLUMNS.flatMap((airport) => [...CARS.map((cls) => model.air[cls][airport]), model.nyc.electric[airport], model.lowest(airport)]));

export function rateSlots(model) {
  const slots = {
    "lede-from": money(lowestAirport(model)),
    "flat-foot": flatFoot(model),
    "city-airport": cityLine(model),
    ...Object.fromEntries(FIELD_KEYS.map((field) => [`field-${field}`, fieldLine(model, field)])),
    "range.suv": range(SUVS.map((key) => model.hour[key].rate), ' <small class="unit">by vehicle</small>'),
    "three.suv": range(SUVS.map((key) => model.hour[key].fare)),
    "hourly-foot": `For example, ${word(model.hours.car)} hours of Executive Sedan is ${money(model.hour.sedan.fare)}, or ${money(model.hour.sedan.total)} with the service fee.`,
    "faq.q-airport-cost": costAnswer(model).html,
    "faq.q-jfk": airportAnswer(model, "jfk", TIP_TAIL).html,
    "faq.q-laguardia": airportAnswer(model, "lga", "").html,
    "faq.q-hourly-cost": hourlyAnswer(model).html,
    "faq.q-minimum": minimumAnswer(model).html,
  };
  for (const airport of COLUMNS) {
    for (const cls of CARS) slots[`cell.${cls}.${airport}`] = money2(model.air[cls][airport]);
    slots[`cell.electric.${airport}`] = money2(model.nyc.electric[airport]);
    for (const cls of CARD_KEYS) slots[`cell.${cls}.${airport}`] = money2(model.nyc[cls][airport]);
    slots[`cell.sprinter.${airport}`] = money2(model.lowest(airport));
    for (const key of SPRINTERS) slots[`van.${key}.${airport}`] = money(model.nyc[key][airport]);
  }
  for (const key of Object.keys(VEHICLES)) {
    slots[`rate.${key}`] = money(model.hour[key].rate);
    if (!SUVS.includes(key)) slots[`three.${key}`] = money(model.hour[key].fare);
  }
  return slots;
}

function headText(model) {
  const rows = order(COLUMNS.map((airport) => ({ airport, cents: Math.min(...CARS.map((cls) => model.air[cls][airport]), model.nyc.electric[airport], model.lowest(airport)) })));
  return {
    title: `Car Service Rates and Airport Cost from ${money(lowestAirport(model))} | NYC LUX RIDE`,
    description: `Airport car service to or from Times Square ${list(rows.map((row, i) => `${i === 0 ? "from " : ""}${money(row.cents)} for ${AIRPORT_NAMES[row.airport]}`))}, tolls and fees included.`,
  };
}

const escapeAttr = (text) => text.replace(/&/g, "&amp;").replace(/"/g, "&quot;");

function catalog(graph, model, head) {
  const page = graph.find((node) => node["@type"] === "WebPage");
  page.description = head.description;
  const offers = graph.find((node) => node["@type"] === "OfferCatalog");
  const answers = { "How much does a car service to the airport cost?": costAnswer(model), "How much is a car from Manhattan to JFK?": airportAnswer(model, "jfk", TIP_TAIL), "How much is a car to LaGuardia?": airportAnswer(model, "lga", ""), "How much is a car service by the hour in NYC?": hourlyAnswer(model), "What is the shortest hourly booking?": minimumAnswer(model) };
  const byName = new Map(offers.itemListElement.map((offer) => [offer.name, offer]));
  const set = (name, fn) => {
    if (!byName.has(name)) throw new Error(`rates-offer ${name}`);
    fn(byName.get(name));
  };
  const price = (offer, cents) => {
    offer.price = plain(cents);
    offer.priceSpecification.price = plain(cents);
  };
  const spread = (offer, values) => {
    offer.priceSpecification.minPrice = plain(Math.min(...values));
    offer.priceSpecification.maxPrice = plain(Math.max(...values));
  };
  for (const airport of COLUMNS) {
    for (const cls of CARS) set(`Airport transfer, ${AIRPORT_NAMES[airport]}, ${CLASSES[cls].name}`, (offer) => {
      price(offer, model.air[cls][airport]);
      offer.description = transfer(PLACES[airport], model.flat(cls, airport) ? "any Manhattan address" : MIDTOWN);
    });
    set(`Airport transfer, ${AIRPORT_NAMES[airport]}, ${CLASSES.electric.name}`, (offer) => {
      price(offer, model.nyc.electric[airport]);
      offer.description = transfer(PLACES[airport], CITY);
    });
  }
  for (const cls of CARS) set(`Airport transfer, ${AIRPORT_NAMES[CITY_AIRPORT]}, ${CLASSES[cls].name}`, (offer) => {
    price(offer, model.air[cls][CITY_AIRPORT]);
    offer.description = transfer(PLACES[CITY_AIRPORT], model.city(cls, CITY_AIRPORT) ? CITY : model.flat(cls, CITY_AIRPORT) ? "any Manhattan address" : MIDTOWN);
  });
  set(`Airport transfer, ${AIRPORT_NAMES[CITY_AIRPORT]}, ${CLASSES.electric.name}`, (offer) => {
    price(offer, model.nyc.electric[CITY_AIRPORT]);
    offer.description = transfer(PLACES[CITY_AIRPORT], CITY);
  });
  for (const cls of CARD_KEYS) for (const airport of [...COLUMNS, CITY_AIRPORT, ...FIELD_KEYS]) set(`Airport transfer, ${AIRPORT_NAMES[airport]}, ${CLASSES[cls].name}`, (offer) => {
    price(offer, model.nyc[cls][airport]);
    offer.description = transfer(PLACES[airport], `any address in ${cardArea(cls, "or")}`);
  });
  for (const key of SPRINTERS) set(`Airport transfer, ${VEHICLES[key].name}`, (offer) => {
    spread(offer, COLUMNS.map((airport) => model.nyc[key][airport]));
    offer.description = transfer(list(COLUMNS.filter((airport) => Object.hasOwn(model.nyc[key], airport)).map((airport) => PLACES[airport]), "or"), CITY);
  });
  for (const cls of HOURLY_ROWS) set(`Hourly and as directed, ${CLASSES[cls].name}`, (offer) => {
    if (cls === "suv") spread(offer, SUVS.map((key) => model.hour[key].rate));
    else price(offer, model.hour[cls].rate);
  });
  set(`Hourly and as directed, ${CLASSES.sprinter.name}`, (offer) => spread(offer, SPRINTERS.map((key) => model.hour[key].rate)));
  for (const cls of [...HOURLY_ROWS, "sprinter"]) set(`Hourly and as directed, ${CLASSES[cls].name}`, (offer) => (offer.priceSpecification.eligibleQuantity.minValue = cls === "sprinter" ? model.hours.sprinter : model.hours.car));
  for (const cls of [...CARS, ...CARD_KEYS, "electric"]) set(`Fixed-price route, ${routeNote(ROUTE)}, ${CLASSES[cls].name}`, (offer) => (offer.priceSpecification.maxPrice = plain(model.routes[cls])));
  for (const cls of [...CARS, ...CARD_KEYS, "electric"]) set(`Fixed-price route, ${PAIR_ROUTE}, ${CLASSES[cls].name}`, (offer) => {
    price(offer, model.pairs[cls]);
    offer.description = PAIR_TEXT;
  });
  set(`Fixed-price route, ${PAIR_ROUTE}, ${CLASSES.sprinter.name}`, (offer) => {
    spread(offer, SPRINTERS.map((key) => model.pairs[key]));
    offer.description = PAIR_TEXT;
  });
  set("Meet and greet", (offer) => spread(offer, [model.extras.meet, model.extras["meet-sprinter"]]));
  set("Child seat", (offer) => price(offer, model.extras.seat));
  set("Small dog", (offer) => price(offer, model.extras["dog-small"]));
  set("Large dog", (offer) => price(offer, model.extras["dog-large"]));
  const faq = graph.find((node) => node["@type"] === "FAQPage");
  for (const question of faq.mainEntity) if (Object.hasOwn(answers, question.name)) question.acceptedAnswer.text = answers[question.name].text;
}

function once(source, from, to) {
  const count = typeof from === "string" ? source.split(from).length - 1 : (source.match(new RegExp(from.source, `${from.flags.replace("g", "")}g`)) || []).length;
  if (count !== 1) throw new Error(`rates-template ${from}`);
  return typeof from === "string" ? source.replace(from, () => (typeof to === "function" ? to() : to)) : source.replace(from, to);
}

const inRow = (source, id, edit) => once(source, new RegExp(`(<tr id="${id}"[^>]*>\\n)([\\s\\S]*?)(\\n</tr>)`), (_, a, body, b) => `${a}${edit(body)}${b}`);
export const sprinterRow = (key) => key.replace(/^sprinter-/, "");
const SPRINTER_ROWS = Object.fromEntries(SPRINTERS.map((key) => [sprinterRow(key), key]));
const HOURLY_IDS = { "business-premium-suv": "premium", "vip-first-class-suv": "vip", "first-class": "first", "executive-sedan": "sedan", "electric-class": "electric", ...Object.fromEntries(Object.entries(SPRINTER_ROWS).map(([id, key]) => [`hourly-${id}`, key])) };
const COLUMN_OF = { JFK: "jfk", Newark: "ewr", Teterboro: "teb", LaGuardia: "lga" };

export function fillSlots(source, put) {
  let out = once(source, /(<p class="lede">Airport rides from )(\$[\d,.]+)(, with tolls and fees included\.)/, (_, a, price, b) => `${a}${put("lede-from", price)}${b}`);
  for (const cls of ["suv", "premium", "vip", "first", "sedan", "electric", "sprinter"]) {
    out = inRow(out, `airport-${cls}`, (body) => {
      let at = 0;
      const next = body.replace(/(<td class="num"[^>]*>)(\$[\d,]+\.\d\d)/g, (_, a, price) => `${a}${put(`cell.${cls}.${COLUMNS[at++]}`, price)}`);
      if (at !== 4) throw new Error(`rates-template airport-${cls}`);
      return next;
    });
  }
  out = once(out, /(<p class="prose" id="airport-hpn">)([^\n]*)(<\/p>)/, (_, a, text, b) => `${a}${put("city-airport", text)}${b}`);
  for (const field of FIELD_KEYS) out = once(out, new RegExp(`(<p class="prose" id="airport-${field}">)([^\\n]*)(</p>)`), (_, a, text, b) => `${a}${put(`field-${field}`, text)}${b}`);
  out = once(out, /(Other addresses show their total before you pay\. )(The [^<]*? have one flat price for every address\. )(Electric Class and Luxury Sprinter have one flat price)/, (_, a, sentence, b) => `${a}${put("flat-foot", sentence)}${b}`);
  for (const [id, key] of Object.entries(SPRINTER_ROWS)) {
    out = inRow(out, `sprinter-airport-${id}`, (body) => {
      let at = 0;
      const next = body.replace(/(<td class="num" data-label="(JFK|Newark|Teterboro|LaGuardia)">)(\$[\d,.]+)(<\/td>)/g, (_, a, name, price, b) => {
        at += 1;
        return `${a}${put(`van.${key}.${COLUMN_OF[name]}`, price)}${b}`;
      });
      if (at !== 4) throw new Error(`rates-template sprinter-airport-${id}`);
      return next;
    });
  }
  out = inRow(out, "business-suv", (body) => {
    let next = once(body, /<small>Chevrolet Suburban or similar (\$\d+), GMC Denali (\$\d+), Lincoln Navigator (\$\d+)<\/small>/, (_, a, b, c) => `<small>Chevrolet Suburban or similar ${put("rate.suv-suburban", a)}, GMC Denali ${put("rate.suv-denali", b)}, Lincoln Navigator ${put("rate.suv-navigator", c)}</small>`);
    next = once(next, /(<td class="num" role="cell"[^>]*>)(\$\d+ <small class="unit">to<\/small> \$\d+ <small class="unit">by vehicle<\/small>)(<\/td>)/, (_, a, text, b) => `${a}${put("range.suv", text)}${b}`);
    return once(next, /(<td class="num" role="cell"[^>]*>)(\$\d+ <small class="unit">to<\/small> \$\d+)(<a )/, (_, a, text, b) => `${a}${put("three.suv", text)}${b}`);
  });
  for (const [id, key] of Object.entries(HOURLY_IDS)) {
    out = inRow(out, id, (body) => {
      const next = once(body, /(<td class="num" role="cell"[^>]*>)(\$[\d,.]+)(<\/td>)/, (_, a, price, b) => `${a}${put(`rate.${key}`, price)}${b}`);
      return once(next, /(<td class="num" role="cell"[^>]*>)(\$[\d,.]+)(<a )/, (_, a, price, b) => `${a}${put(`three.${key}`, price)}${b}`);
    });
  }
  out = once(out, /(<td colspan="4" role="cell">)(For example, three hours of Executive Sedan is \$[\d.]+, or \$[\d.]+ with the service fee\.)(<\/td>)/, (_, a, text, b) => `${a}${put("hourly-foot", text)}${b}`);
  for (const id of ["q-airport-cost", "q-jfk", "q-laguardia", "q-hourly-cost", "q-minimum"]) {
    out = once(out, new RegExp(`(<details class="acc" id="${id}">\\n<summary>[^\\n]*\\n<div class="acc__body">\\n<p>)([^\\n]*)(</p>\\n</div>)`), (_, a, text, b) => `${a}${put(`faq.${id}`, text)}${b}`);
  }
  return out;
}

export function renderPage(template, model) {
  const slots = rateSlots(model);
  const used = new Set();
  let html = fillSlots(template, (name) => {
    if (!Object.hasOwn(slots, name) || used.has(name)) throw new Error(`rates-slot ${name}`);
    used.add(name);
    return slots[name];
  });
  const missing = Object.keys(slots).filter((name) => !used.has(name));
  if (missing.length) throw new Error(`rates-template ${missing.join(" ")}`);
  const head = headText(model);
  const swap = (pattern, value) => {
    if ((html.match(pattern) || []).length !== 1) throw new Error(`rates-head ${pattern}`);
    html = html.replace(pattern, (whole, a, b) => `${a}${value}${b}`);
  };
  swap(/(<title>)[^<]*(<\/title>)/g, head.title);
  swap(/(<meta name="description" content=")[^"]*(">)/g, escapeAttr(head.description));
  swap(/(<meta property="og:title" content=")[^"]*(">)/g, escapeAttr(head.title));
  swap(/(<meta property="og:description" content=")[^"]*(">)/g, escapeAttr(head.description));
  let found = 0;
  html = html.replace(/(<script type="application\/ld\+json">\n)([^\n]*)(\n<\/script>)/g, (whole, a, body, b) => {
    const data = JSON.parse(body);
    if (!data["@graph"].some((node) => node["@type"] === "OfferCatalog")) return whole;
    found += 1;
    catalog(data["@graph"], model, head);
    return `${a}${JSON.stringify(data)}${b}`;
  });
  if (found !== 1) throw new Error("rates-catalog");
  return liveText(html, model);
}

function every(source, pattern, value) {
  if (!pattern.test(source)) throw new Error(`rates-text ${pattern}`);
  return source.replace(new RegExp(pattern.source, "g"), value);
}

function liveText(source, model) {
  const { car, sprinter } = model.hours;
  const extras = model.extras;
  let html = source;
  for (const cls of [...CARS, ...CARD_KEYS, "electric"]) {
    html = inRow(html, `route-${cls}`, (body) => once(body, /(<td class="num">)\$[\d,]+\.\d\d(<\/td>)/, (_, a, b) => `${a}${money2(model.routes[cls])}${b}`));
    html = inRow(html, `pair-${cls}`, (body) => once(body, /(<td class="num">)\$[\d,.]+(<\/td>)/, (_, a, b) => `${a}${money(model.pairs[cls])}${b}`));
  }
  html = inRow(html, "pair-sprinter", (body) => once(body, /(<td class="num">)[^\n]*(<\/td>)/, (_, a, b) => `${a}${range(SPRINTERS.map((key) => model.pairs[key]))}${b}`));
  for (const [id, seats] of [["airport-sprinter", model.seats.airport], ["pair-sprinter", model.seats.pair]]) html = once(html, new RegExp(`(<tr id="${id}" data-seats=")\\d+(">\\n<th scope="row">[^\\n]*?<span class="fits-no">Seats )\\d+(</span>)`), (_, a, b, c) => `${a}${seats}${b}${seats}${c}`);
  html = every(html, /\d+(?:\.\d+)?% service fee/, `${model.fee}% service fee`);
  html = every(html, /<dd>\d+(?:\.\d+)?% of the fare/, `<dd>${model.fee}% of the fare`);
  html = every(html, /Each stop adds \$[\d.]+,/, `Each stop adds ${money(extras.stop)},`);
  html = every(html, /<dd>\$[\d.]+ per stop/, `<dd>${money(extras.stop)} per stop`);
  html = every(html, /with a name sign, \$[\d.]+, or \$[\d.]+ in a Sprinter/, `with a name sign, ${money(extras.meet)}, or ${money(extras["meet-sprinter"])} in a Sprinter`);
  html = every(html, /booster seats<\/a> are \$[\d.]+ per seat/, `booster seats</a> are ${money(extras.seat)} per seat`);
  html = every(html, /\$[\d.]+ per small dog and \$[\d.]+ per large dog/, `${money(extras["dog-small"])} per small dog and ${money(extras["dog-large"])} per large dog`);
  for (const [cls, cents] of Object.entries(model.wait)) html = once(html, new RegExp(`(<tr id="waiting-${cls}"><th scope="row">[^\\n]*?</th><td class="num">)\\$[\\d,.]+(</td></tr>)`), (_, a, b) => `${a}${money2(cents)}${b}`);
  const waits = Object.values(model.wait);
  const [least, most] = [Math.min(...waits), Math.max(...waits)];
  html = once(html, /(<a href="#waiting">)\$[\d,.]+(?: to \$[\d,.]+)? a minute after the free waiting/, (_, a) => `${a}${least === most ? money2(least) : `${money2(least)} to ${money2(most)}`} a minute after the free waiting`);
  html = every(html, /Hourly minimums start at \d+ hours/, `Hourly minimums start at ${car} hours`);
  html = every(html, /by the hour, with a <span class="nowrap">\d+-hour<\/span> minimum\. Sprinters have a <span class="nowrap">\d+-hour<\/span> minimum/, `by the hour, with a <span class="nowrap">${car}-hour</span> minimum. Sprinters have a <span class="nowrap">${sprinter}-hour</span> minimum`);
  html = every(html, /the cost of the <span class="nowrap">\d+-hour<\/span> minimum/, `the cost of the <span class="nowrap">${car}-hour</span> minimum`);
  html = every(html, /Every Sprinter has a <span class="nowrap">\d+-hour<\/span> minimum/, `Every Sprinter has a <span class="nowrap">${sprinter}-hour</span> minimum`);
  html = every(html, /href="\/book\?trip-type=hour&amp;hours=\d+&amp;class=(?!sprinter)/, `href="/book?trip-type=hour&amp;hours=${car}&amp;class=`);
  html = every(html, /href="\/book\?trip-type=hour&amp;hours=\d+&amp;class=sprinter/, `href="/book?trip-type=hour&amp;hours=${sprinter}&amp;class=sprinter`);
  html = every(html, /data-label="Three hours"/, 'data-label="\u0000car"');
  html = every(html, /data-label="Four hours"/, 'data-label="\u0000sprinter"');
  html = once(html, /(<th scope="col" role="columnheader">)Three hours(<\/th>)/, (_, a, b) => `${a}\u0000car${b}`);
  html = once(html, /(<th scope="col" role="columnheader">)Four hours(<\/th>)/, (_, a, b) => `${a}\u0000sprinter${b}`);
  return html.replaceAll("\u0000car", `${capital(word(car))} hours`).replaceAll("\u0000sprinter", `${capital(word(sprinter))} hours`);
}

export async function renderRates(template, table, date = pricingDay()) {
  return renderPage(template, await rateModel(table, date));
}

export const LLMS_HEAD = "## Fixed airport prices";
const LLMS_AIRPORTS = { jfk: "JFK", lga: "LaGuardia (LGA)", ewr: "Newark (EWR)", teb: "Teterboro (TEB)", hpn: "Westchester (HPN)" };

export function llmsBlock(model) {
  const line = (airport) => {
    const cars = order([...CARS.map((cls) => ({ name: CLASSES[cls].name, cents: model.air[cls][airport] })), { name: CLASSES.electric.name, cents: model.nyc.electric[airport] }, ...CARD_KEYS.map((cls) => ({ name: CLASSES[cls].name, cents: model.nyc[cls][airport] }))]).map((row) => `${row.name} ${money(row.cents)}`);
    const vans = SPRINTERS.filter((key) => Object.hasOwn(model.nyc[key], airport)).map((key) => model.nyc[key][airport]);
    if (vans.length) cars.push(`${CLASSES.sprinter.name} from ${money(Math.min(...vans))}`);
    return `- ${LLMS_AIRPORTS[airport]} to or from Manhattan: ${cars.join(", ")}.`;
  };
  return [
    LLMS_HEAD,
    "",
    `One way, per car, in either direction${ALL_IN} Each price is to or from ${MIDTOWN}. Some classes cost the same from any Manhattan address, and ${list(CARD_KEYS.map((cls) => `the ${CLASSES[cls].name} from anywhere in ${cardArea(cls, "and")}`))}.`,
    "",
    ...Object.keys(LLMS_AIRPORTS).map(line),
    ...FIELD_KEYS.map((field) => `- ${AIRPORT_NAMES[field]} (${field.toUpperCase()}) to or from Manhattan: ${CARD_KEYS.map((cls) => `${CLASSES[cls].name} ${money(model.nyc[cls][field])}`).join(", ")}.`),
    "",
    `${PAIR_TRIP}, in either direction, has its own price. Other one-way trips are priced by distance. Every price: https://www.nycluxride.com/rates`,
  ].join("\n");
}

export function withLlms(text, block) {
  const start = text.indexOf(`\n${LLMS_HEAD}\n`);
  const end = start < 0 ? -1 : text.indexOf("\n## ", start + 1);
  if (end < 0) throw new Error("llms-block");
  return `${text.slice(0, start + 1)}${block}\n${text.slice(end)}`;
}
