import { localById, typedZip, placeZip, classifyText, terminalOf, groundNamed } from "./_places.mjs";
import { GROUNDS } from "./_grounds.mjs";
import { placeDetails, googleUp } from "./_google.mjs";
import { rpc } from "./_portal.mjs";
import { keyProblem, secretKey, retrieveSession } from "./_stripe.mjs";
import { bookingData } from "./_trip.mjs";

const ENDS = ["from", "stop1", "stop2", "to", "return_from", "return_to"];
const PLACE_ID = /^[A-Za-z0-9_-]{2,300}$/;
const BUSINESS = ["establishment", "point_of_interest", "lodging", "airport"];
const STRIPE_MS = 5000;
const MAX_TEXT = 300;

const clip = (value, max = MAX_TEXT) => Array.from(String(value ?? "").replace(/\s+/g, " ").trim()).slice(0, max).join("").trim();
const shown = (value) => clip(value).replace(/,\s*(?:USA|United States)$/, "");
const kept = (entry) => Object.fromEntries(Object.entries(entry).filter(([, value]) => value !== "" && value !== null && value !== undefined));
const asksStripe = (end) => !end.place && !end.edited && ["from", "to", "return_from", "return_to"].includes(end.end);
const AIRPORT_KINDS = ["airport", "terminal"];
const terminalAirport = (text) => {
  if (!terminalOf(text)) return "";
  const hit = classifyText(text);
  const row = hit.id ? localById(hit.id) : null;
  return row && AIRPORT_KINDS.includes(row.kind) ? row.id : "";
};
const transient = (found) => !found.ok && (!found.status || found.status === 403 || found.status === 429 || found.status >= 500);

export function placesOf(metadata) {
  const data = bookingData(metadata);
  return Object.fromEntries(["from", "to", "return_from", "return_to"].map((end) => [end, PLACE_ID.test(String(data[`${end}_place`] || "")) ? data[`${end}_place`] : ""]));
}

export function listAddress(id) {
  const row = localById(id);
  if (!row) return null;
  const base = row.kind === "terminal" ? localById(row.parent) || row : row;
  return { source: "list", name: base.label, address: base.addr, zip: typedZip(base.addr) };
}

export async function googleAddress(id, text) {
  if (!googleUp()) return { busy: true };
  const found = await placeDetails(id);
  if (transient(found)) return { busy: true };
  const details = found.ok && found.details && typeof found.details === "object" ? found.details : null;
  const address = details ? shown(details.formattedAddress) : "";
  if (!address) return null;
  const types = Array.isArray(details.types) ? details.types : [];
  const lead = shown(String(text || "").split(",")[0]);
  const named = types.some((type) => BUSINESS.includes(type)) && lead && !/^\d/.test(lead) && !address.toLowerCase().startsWith(lead.toLowerCase());
  const ground = groundNamed(text);
  return { source: "google", name: [named ? lead : "", ground && GROUNDS[ground].name].filter(Boolean).join(", "), address, zip: placeZip(details) };
}

async function resolveEnd(end, id) {
  if (!id) return { text: end.text, source: "typed" };
  const listed = listAddress(id) || listAddress(terminalAirport(end.text));
  if (listed) return kept({ text: end.text, place: id, ...listed });
  const found = PLACE_ID.test(id) ? await googleAddress(id, end.text) : null;
  if (found && found.busy) return null;
  if (found) return kept({ text: end.text, place: id, ...found });
  return PLACE_ID.test(id) ? { text: end.text, place: id, source: "google", tries: Math.min(9, (Number(end.tries) || 0) + 1) } : { text: end.text, source: "typed" };
}

async function stripePlaces(session) {
  if (keyProblem() || typeof session !== "string" || !session) return null;
  const read = await retrieveSession(session, secretKey(), STRIPE_MS);
  return read.ok && read.body ? placesOf(read.body.metadata) : null;
}

export async function fillAddresses(settings, item, places = null, stripe = true) {
  const ends = Array.isArray(item && item.ends) ? item.ends.filter((end) => end && ENDS.includes(end.end) && typeof end.text === "string") : [];
  if (!ends.length) return 0;
  const known = places || (stripe && ends.some(asksStripe) ? await stripePlaces(item.session) : null);
  const work = ends.filter((end) => !asksStripe(end) || known).map(async (end) => [end.end, await resolveEnd(end, end.place || (asksStripe(end) ? known[end.end] : ""))]);
  const out = Object.fromEntries((await Promise.all(work)).filter(([, found]) => found));
  if (!Object.keys(out).length) return 0;
  const saved = await rpc(settings, "save_addresses", { p_booking: item.id, p_addresses: out });
  if (!saved.ok) console.error("trip-addresses", saved.status);
  return saved.ok && Number.isInteger(saved.body) ? saved.body : 0;
}

export async function addressesFor(settings, { booking = null, assignment = null, places = null, stripe = true } = {}) {
  try {
    const due = await rpc(settings, "addresses_due", { p_booking: booking, p_assignment: assignment });
    if (!due.ok || !Array.isArray(due.body)) {
      console.error("trip-addresses-due", due.status);
      return 0;
    }
    let saved = 0;
    for (const item of due.body) saved += await fillAddresses(settings, item, places, stripe);
    return saved;
  } catch {
    console.error("trip-addresses", "handler");
    return 0;
  }
}
