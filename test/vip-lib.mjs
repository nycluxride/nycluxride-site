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
export const VIP_TOLLS = { jfk: 1276, lga: 1276, ewr: 2250, teb: 1276, hpn: 1276 };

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
