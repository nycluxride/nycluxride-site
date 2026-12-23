export const VIP_CARD = { start: 27600, near: 512, far: 867 };
export const VIP_AIRPORTS = { jfk: 35000, lga: 35000, ewr: 35000, teb: 35000, hpn: 40000 };
export const VIP_FIELD = 40000;
export const VIP_PAIR = 45700;
export const VIP_ROUTES = { hudson: 39600, westfield: 43300, boston: 157800 };
export const VIP_TRIP = 94741;
export const VIP_ADDED = ["nyc.vip.mmu", "trip.vip", "pair.ewr-jfk.vip", "route.hudson.vip", "route.westfield.vip", "route.boston.vip"];
export const VIP_ADDED_FACTORY = [VIP_FIELD, VIP_TRIP, VIP_PAIR, VIP_ROUTES.hudson, VIP_ROUTES.westfield, VIP_ROUTES.boston];
export const VIP_SEVEN = ["nyc.vip.jfk", "nyc.vip.lga", "nyc.vip.ewr", "nyc.vip.teb", "nyc.vip.hpn", "hour.vip", "wait.vip"];
export const VIP_SEVEN_FACTORY = [35000, 35000, 35000, 35000, 40000, 15000, 180];
export const VIP_TOLLS = { jfk: 0, lga: 0, ewr: 0, teb: 0, hpn: 0 };

const feeOf = (fare) => Math.round((fare * 120000) / 1000000);

export function vipSplit(total, tolls = 0) {
  let fare = Math.max(0, Math.floor((total - tolls) / 1.12) + 2);
  while (fare > 0 && fare + feeOf(fare) > total - tolls) fare--;
  return { fare, fee: total - tolls - fare, tolls };
}

export function vipCard(tenths, states, { factor = 1, nynj = 2000 } = {}) {
  const at = Math.max(tenths, 20);
  const home = states.some((state) => ["NY", "NJ", "CT"].includes(state));
  const near = home ? Math.min(at, 400) - 20 : 0;
  const far = home ? Math.max(at - 400, 0) : at - 20;
  const base = VIP_CARD.start + Math.round((VIP_CARD.near * near + VIP_CARD.far * far) / 10);
  return Math.round(((base + (states.includes("NY") && states.includes("NJ") ? nynj : 0)) * Math.round(factor * 100000)) / 100000);
}

export const vipLines = (total, tolls = 0) => {
  const { fare, fee } = vipSplit(total, tolls);
  return [{ label: "Fare", cents: fare }, { label: "Service fee", cents: fee }, ...(tolls ? [{ label: "Tolls", cents: tolls }] : [])];
};
const [INCLUDED, FLAT_NOTE] = ["Tolls, airport fees and the service fee are included.", "Tolls and airport fees are included."];
const RIDE_PARTS = ["Fare", "Service fee", "Tolls"];
const PERCENT_TIP = /^Tip for your driver \(\d+%\)$/;
const ONE_TEXT = /Fare: (\$[\d,.]+)\nService fee: (\$[\d,.]+)\n(?:Tolls: (\$[\d,.]+)\n)?/g;
const htmlRow = (name) => `<tr><th [^>]*>${name}</th><td [^>]*>(\\$[\\d,.]+)</td></tr>`;
const ONE_HTML = new RegExp(`${htmlRow("Fare")}${htmlRow("Service fee")}(?:${htmlRow("Tolls")})?`, "g");
const addUp = (found, ...parts) => `Ride: ${parts.slice(0, 3).reduce((sum, part) => sum + Math.round(Number((part || "$0").replace(/[$,]/g, "")) * 100), 0)}\n`;
export const oneText = (text) => text.replace(ONE_TEXT, addUp).replace(ONE_HTML, addUp).replaceAll(INCLUDED, FLAT_NOTE);
export const oneLetter = (letter) => ({ ...letter, text: oneText(letter.text), html: oneText(letter.html) });
export const oneLines = (list) => {
  const parts = list.filter((item) => RIDE_PARTS.includes(item.label));
  return parts.length ? [{ label: "Ride", cents: parts.reduce((sum, item) => sum + item.cents, 0) }, ...list.filter((item) => !parts.includes(item))] : list;
};
export const hasTolls = (answer) => Boolean(answer.price) && answer.price.lines.some((item) => item.label === "Tolls");
export function oneAnswer(answer) {
  if (!answer.price) return answer;
  const { tips_cents, rides, notes, lines, ...rest } = answer.price;
  const tip = lines.find((item) => PERCENT_TIP.test(item.label));
  const said = (link) => (tip ? link.replace(/(Total%20shown%3A%20%24)(?:[\d.]|%2C)+/, "$1") : link);
  return { ...answer, whatsapp: said(answer.whatsapp), mailto: said(answer.mailto), price: { ...rest, total_cents: rest.total_cents - (tip ? tip.cents : 0), lines: oneLines(lines.filter((item) => item !== tip)), notes: notes.map(oneText), ...(rides && { rides: rides.map((item) => item.cents) }) } };
}
export function oneForm(entries) {
  const [items, rest, sums] = [[], [], {}];
  const read = new Map(entries);
  for (const [key, value] of entries) {
    const [, i, part] = /^line_items\[(\d+)\](.*)$/.exec(key) || [];
    const [, where, name] = /^((?:payment_intent_data\[)?metadata\]?)\[(fare_cents|tax_cents|tolls_cents|return_ride|tip_cents|total_cents)\]$/.exec(key) || [];
    const percent = where && Number(read.get(`${where}[tip_percent]`)) > 0;
    if (i) (items[i] ||= {})[part] = value;
    else if (name === "return_ride") {
      const [fare, fee, tolls, share, ...others] = value.split("\n")[0].split(" ");
      rest.push([key, [Number(fare) + Number(fee) + Number(tolls), ...others, ...value.split("\n").slice(1)]]);
    } else if (name === "tip_cents" || name === "total_cents") rest.push([key, percent ? Number(value) - Number(read.get(`${where}[tip_cents]`)) : Number(value)]);
    else if (name) sums[where] = (sums[where] || 0) + Number(value);
    else rest.push([key, value]);
  }
  const [cents, title] = ["[price_data][unit_amount]", "[price_data][product_data][name]"];
  const ride = items.filter((item) => RIDE_PARTS.includes(item[title]));
  for (const item of ride.slice(1)) if (Object.keys(item).sort().join() !== ["[quantity]", "[price_data][currency]", cents, title].sort().join()) throw new Error(`a ride line with more than its name and amount: ${JSON.stringify(item)}`);
  const first = ride.length ? [{ ...ride[0], [title]: "Ride", [cents]: ride.reduce((sum, item) => sum + Number(item[cents]), 0) }] : [];
  return { items: [...first, ...items.filter((item) => !ride.includes(item) && !PERCENT_TIP.test(item[title]))], rest, sums };
}
export function tipShares(metadata) {
  const [fare, , , share] = metadata.return_ride.split("\n")[0].split(" ").map(Number);
  return [share, Math.round((Number(metadata.tip_cents || 0) * fare) / Number(metadata.fare_cents))];
}
export const withoutVip = (rows, key = "class") => rows.filter((item) => item[key] !== "vip");

const CITY = ["manhattan", "brooklyn", "queens", "bronx", "staten-island"];
const ZONE_STATE = { ...Object.fromEntries([...CITY, "jfk", "lga", "hpn"].map((zone) => [zone, "NY"])), ewr: "NJ", teb: "NJ" };
const ZIPS = { hoboken: ["07030"], jersey: ["07302", "07304", "07305", "07306", "07307", "07310", "07311"], bayonne: ["07002"], bergen: ["07047", "07087"], westfield: ["07090", "07091"], boston: /^02[12]\d\d$/ };
const HAMPTONS = /\b(?:11968|11976|11932|11962|11975|11937|11930|11954|11963)\b/;

function stateOf(end) {
  if (ZONE_STATE[end.zone]) return ZONE_STATE[end.zone];
  if (/^[A-Z]{2}$/.test(end.region || "") && end.region !== "US") return end.region;
  if (/^\d{4}$/.test(end.region || "")) return "NY";
  const typed = /(?:,|\s)([A-Z]{2})(?:\s+[A-Z0-9][A-Z0-9 -]*)?(?:,?\s*(?:USA|US|Canada))?\s*$/.exec(end.text || "");
  return typed ? typed[1] : "";
}
const zipOf = (end) => end.zip || (/\b(\d{5})\b(?!.*\b\d{5}\b)/.exec(end.text || "") || [])[1] || "";
const inTown = (end, zips, names) => ["outside", "airport-other"].includes(end.zone) && ((Array.isArray(zips) ? zips.includes(zipOf(end)) : zips.test(zipOf(end))) || names.test(end.text || ""));
const isArea = (end) => CITY.includes(end.zone) || inTown(end, [...ZIPS.hoboken, ...ZIPS.jersey, ...ZIPS.bayonne], /(?:^|,\s*)(?:Hoboken|Jersey City|Bayonne),\s*NJ\b/);
const isHudson = (end) => (isArea(end) && !CITY.includes(end.zone)) || inTown(end, ZIPS.bergen, /(?:^|,\s*)(?:North Bergen|Union City),\s*NJ\b/);
const routeFor = (from, to, tenths) => [
  ["hudson", ["jfk", "lga", "queens", "brooklyn"], isHudson, 740],
  ["westfield", ["lga"], (end) => inTown(end, ZIPS.westfield, /(?:^|,\s*)Westfield,\s*NJ\b/), 600],
  ["boston", [...CITY, "jfk", "lga"], (end) => stateOf(end) === "MA" && inTown(end, ZIPS.boston, /(?:^|,\s*)Boston,\s*MA\b/), 2600],
].find(([, zones, fits, most]) => tenths <= most && ((zones.includes(from.zone) && fits(to)) || (zones.includes(to.zone) && fits(from))));

export function vipTotals(trip, { airports: PRICES = VIP_AIRPORTS, nynj = 2000, hamptons = 1.15297, stop = 2000 } = {}) {
  const ends = trip.ends;
  const stops = [ends.stop1, ends.stop2].filter(Boolean);
  const all = [ends.from, ...stops, ends.to];
  const factor = all.some((end) => ["outside", "airport-other"].includes(end.zone) && HAMPTONS.test(zipOf(end))) && all.some((end) => CITY.includes(end.zone) || ["jfk", "lga"].includes(end.zone)) ? hamptons : 1;
  return trip.legs.map((leg) => {
    const own = trip.return && ends.return_from && (ends.return_from !== ends.to || ends.return_to !== ends.from);
    const [from, to] = leg.back ? (own ? [ends.return_from, ends.return_to] : [ends.to, ends.from]) : [ends.from, ends.to];
    const through = leg.back ? [] : stops;
    const airports = [from, ...through, to].map((end) => end.zone).filter((zone) => PRICES[zone]);
    const [airport, other] = PRICES[from.zone] ? [from.zone, to] : [to.zone, from];
    if (!through.length && PRICES[airport] && CITY.includes(other.zone)) return PRICES[airport];
    const tenths = Number.isInteger(leg.ride.free) ? leg.ride.free : leg.ride.tenths;
    const route = stops.length ? null : routeFor(from, to, tenths);
    const most = route ? VIP_ROUTES[route[0]] : Infinity;
    if (!through.length && PRICES[airport] && isArea(other)) return Math.min(PRICES[airport], most);
    if (!through.length && !trip.ends.stop1 && [from.zone, to.zone].sort().join("-") === "ewr-jfk") return VIP_PAIR;
    const card = Math.min(vipCard(tenths, [from, ...through, to].map(stateOf), { factor, nynj }), most);
    return Math.max(card, Math.min(most, Math.max(0, ...airports.map((zone) => PRICES[zone])))) + through.length * stop;
  });
}
export const vipWant = (trip, rules = {}) => vipTotals(trip, rules).reduce((sum, cents) => sum + cents, 0);
