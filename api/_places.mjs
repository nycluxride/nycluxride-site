import { PLACES, AIRPORT_STATES, CANADA_PROVINCES, TAX_AREAS, NYC_TAX_AREA, COUNTY_AREAS, CITY_AREAS, CITY_ZIPS, ZIP_AREAS } from "./_rates.mjs";
import { GROUNDS, STATE_WORDS, groundAt, inShape } from "./_grounds.mjs";

const JFK = "John F. Kennedy International Airport, Queens, NY 11430";
const LGA = "LaGuardia Airport, East Elmhurst, NY 11371";
const EWR = "Newark Liberty International Airport, Newark, NJ 07114";
const HPN = "240 Airport Road, White Plains, NY 10604";
const HPN_ADDR = "Westchester County Airport, 240 Airport Road, White Plains, NY 10604";
const ROWS = [
  ["jfk", "John F. Kennedy (JFK)", JFK, "jfk", "JFK", "airport", "", "jfk|jfk airport|kennedy airport|jfk international airport|john f. kennedy international airport|john f kennedy international airport|john f. kennedy airport|jfk international|jfk intl|jfk intl airport|kennedy international airport", "jfk|kennedy|john f kennedy|john f. kennedy|jfk airport|kennedy airport", JFK],
  ["jfk-t1", "John F. Kennedy (JFK), Terminal 1", JFK, "jfk", "JFK", "terminal", "jfk", "jfk terminal 1|terminal 1 jfk|jfk t1|jfk airport terminal 1|kennedy airport terminal 1", "terminal 1|t1", "John F. Kennedy International Airport Terminal 1, Queens, NY 11430"],
  ["jfk-t4", "John F. Kennedy (JFK), Terminal 4", JFK, "jfk", "JFK", "terminal", "jfk", "jfk terminal 4|terminal 4 jfk|jfk t4|jfk airport terminal 4|kennedy airport terminal 4", "terminal 4|t4", "John F. Kennedy International Airport Terminal 4, Queens, NY 11430"],
  ["jfk-t5", "John F. Kennedy (JFK), Terminal 5", JFK, "jfk", "JFK", "terminal", "jfk", "jfk terminal 5|terminal 5 jfk|jfk t5|jfk airport terminal 5|kennedy airport terminal 5", "terminal 5|t5", "John F. Kennedy International Airport Terminal 5, Queens, NY 11430"],
  ["jfk-t6", "John F. Kennedy (JFK), Terminal 6", JFK, "jfk", "JFK", "terminal", "jfk", "jfk terminal 6|terminal 6 jfk|jfk t6|jfk airport terminal 6|kennedy airport terminal 6", "terminal 6|t6", "John F. Kennedy International Airport Terminal 6, Queens, NY 11430"],
  ["jfk-t7", "John F. Kennedy (JFK), Terminal 7", JFK, "jfk", "JFK", "terminal", "jfk", "jfk terminal 7|terminal 7 jfk|jfk t7|jfk airport terminal 7|kennedy airport terminal 7", "terminal 7|t7", "John F. Kennedy International Airport Terminal 7, Queens, NY 11430"],
  ["jfk-t8", "John F. Kennedy (JFK), Terminal 8", JFK, "jfk", "JFK", "terminal", "jfk", "jfk terminal 8|terminal 8 jfk|jfk t8|jfk airport terminal 8|kennedy airport terminal 8", "terminal 8|t8", "John F. Kennedy International Airport Terminal 8, Queens, NY 11430"],
  ["lga", "LaGuardia (LGA)", LGA, "lga", "LGA", "airport", "", "lga|laguardia|la guardia|laguardia airport|la guardia airport|lga airport", "lga|laguardia|la guardia|laguardia airport", LGA],
  ["lga-ta", "LaGuardia (LGA), Terminal A", LGA, "lga", "LGA", "terminal", "lga", "lga terminal a|laguardia terminal a|terminal a lga|laguardia airport terminal a|lga airport terminal a", "terminal a", "LaGuardia Airport Terminal A, East Elmhurst, NY 11371"],
  ["lga-tb", "LaGuardia (LGA), Terminal B", LGA, "lga", "LGA", "terminal", "lga", "lga terminal b|laguardia terminal b|terminal b lga|laguardia airport terminal b|lga airport terminal b", "terminal b", "LaGuardia Airport Terminal B, East Elmhurst, NY 11371"],
  ["lga-tc", "LaGuardia (LGA), Terminal C", LGA, "lga", "LGA", "terminal", "lga", "lga terminal c|laguardia terminal c|terminal c lga|laguardia airport terminal c|lga airport terminal c", "terminal c", "LaGuardia Airport Terminal C, East Elmhurst, NY 11371"],
  ["ewr", "Newark Liberty (EWR)", EWR, "ewr", "EWR", "airport", "", "ewr|newark airport|newark liberty|newark liberty airport|newark international airport|newark liberty international airport|ewr airport|newark liberty international|newark international", "ewr|newark|newark liberty|newark airport|newark liberty international", EWR],
  ["ewr-ta", "Newark Liberty (EWR), Terminal A", EWR, "ewr", "EWR", "terminal", "ewr", "ewr terminal a|newark terminal a|newark airport terminal a|terminal a ewr|ewr airport terminal a|newark liberty terminal a|newark liberty airport terminal a", "terminal a", "Newark Liberty International Airport Terminal A, Newark, NJ 07114"],
  ["ewr-tb", "Newark Liberty (EWR), Terminal B", EWR, "ewr", "EWR", "terminal", "ewr", "ewr terminal b|newark terminal b|newark airport terminal b|terminal b ewr|ewr airport terminal b|newark liberty terminal b|newark liberty airport terminal b", "terminal b", "Newark Liberty International Airport Terminal B, Newark, NJ 07114"],
  ["ewr-tc", "Newark Liberty (EWR), Terminal C", EWR, "ewr", "EWR", "terminal", "ewr", "ewr terminal c|newark terminal c|newark airport terminal c|terminal c ewr|ewr airport terminal c|newark liberty terminal c|newark liberty airport terminal c", "terminal c", "Newark Liberty International Airport Terminal C, Newark, NJ 07114"],
  ["teb", "Teterboro (TEB)", "Teterboro Airport, Teterboro, NJ 07608", "teb", "TEB", "airport", "", "teb|teterboro|teterboro airport|teb airport", "teb|teterboro|teterboro airport", "Teterboro Airport, Teterboro, NJ 07608"],
  ["teb-atlantic", "Teterboro (TEB), Atlantic Aviation", "233 Industrial Ave, Teterboro, NJ 07608", "teb", "TEB", "fbo", "teb", "atlantic aviation teterboro", "atlantic aviation", "233 Industrial Ave, Teterboro, NJ 07608"],
  ["teb-jet", "Teterboro (TEB), Jet Aviation", "112 Charles A. Lindbergh Dr, Teterboro, NJ 07608", "teb", "TEB", "fbo", "teb", "jet aviation teterboro", "jet aviation", "112 Charles A. Lindbergh Dr, Teterboro, NJ 07608"],
  ["teb-sig-east", "Teterboro (TEB), Signature Aviation East", "200 Fred Wehran Dr, Teterboro, NJ 07608", "teb", "TEB", "fbo", "teb", "", "signature|signature aviation|signature east", "200 Fred Wehran Dr, Teterboro, NJ 07608"],
  ["teb-sig-south", "Teterboro (TEB), Signature Aviation South", "101 Charles A Lindbergh Drive, Teterboro, NJ 07608", "teb", "TEB", "fbo", "teb", "", "signature|signature aviation|signature south", "101 Charles A Lindbergh Drive, Teterboro, NJ 07608"],
  ["teb-sig-west", "Teterboro (TEB), Signature Aviation West", "485 Industrial Ave, Teterboro, NJ 07608", "teb", "TEB", "fbo", "teb", "", "signature|signature aviation|signature west", "485 Industrial Ave, Teterboro, NJ 07608"],
  ["hpn", "Westchester County (HPN)", HPN, "hpn", "HPN", "airport", "", "hpn|westchester airport|westchester county airport|white plains airport", "hpn|westchester|westchester airport|westchester county airport|white plains", HPN_ADDR],
  ["hpn-million", "Westchester County (HPN), Million Air", HPN, "hpn", "HPN", "fbo", "hpn", "", "million air", HPN_ADDR],
  ["hpn-atlantic", "Westchester County (HPN), Atlantic Aviation", HPN, "hpn", "HPN", "fbo", "hpn", "", "atlantic aviation", HPN_ADDR],
  ["hpn-signature", "Westchester County (HPN), Signature Flight Support", HPN, "hpn", "HPN", "fbo", "hpn", "", "signature|signature flight support", HPN_ADDR],
  ["isp", "Long Island MacArthur (ISP)", "100 Arrival Ave, Ronkonkoma, NY 11779", "airport-other", "ISP", "airport", "", "isp|islip airport|macarthur airport|mac arthur airport|long island macarthur airport", "isp|macarthur|mac arthur|long island macarthur|islip|ronkonkoma", "Long Island MacArthur Airport, 100 Arrival Ave, Ronkonkoma, NY 11779"],
  ["swf", "New York Stewart (SWF)", "1180 1st St, New Windsor, NY 12553", "airport-other", "SWF", "airport", "", "swf|stewart airport|stewart international airport|new york stewart international airport", "swf|stewart|new york stewart|stewart airport|new windsor|newburgh", "New York Stewart International Airport, 1180 1st St, New Windsor, NY 12553"],
  ["swf-atlantic", "New York Stewart (SWF), Atlantic Aviation", "1032 First Street (Building 112), New Windsor, NY 12553", "airport-other", "SWF", "fbo", "swf", "", "atlantic aviation", "1032 First Street, New Windsor, NY 12553"],
  ["swf-signature", "New York Stewart (SWF), Signature Flight Support", "1188 First Street, New Windsor, NY 12553", "airport-other", "SWF", "fbo", "swf", "", "signature|signature flight support", "1188 First Street, New Windsor, NY 12553"],
  ["frg", "Republic (FRG)", "7150 Republic Airport, East Farmingdale, NY 11735", "airport-other", "FRG", "airport", "", "frg|republic airport", "frg|republic|republic airport|farmingdale|east farmingdale", "Republic Airport, 7150 Republic Airport, East Farmingdale, NY 11735"],
  ["frg-main", "Republic (FRG), Main Terminal", "7150 Republic Airport, Farmingdale, NY 11735", "airport-other", "FRG", "terminal", "frg", "", "main terminal", "Republic Airport, 7150 Republic Airport, Farmingdale, NY 11735"],
  ["frg-atlantic", "Republic (FRG), Atlantic Aviation Long Island", "9100 Republic Airport, East Farmingdale, NY 11735", "airport-other", "FRG", "fbo", "frg", "", "atlantic aviation", "9100 Republic Airport, East Farmingdale, NY 11735"],
  ["frg-modern", "Republic (FRG), Modern Aviation Farmingdale", "1100 New Highway, East Farmingdale, NY 11735", "airport-other", "FRG", "fbo", "frg", "", "modern aviation", "1100 New Highway, East Farmingdale, NY 11735"],
];
const split = (text) => Object.freeze(text ? text.split("|") : []);
export const PLACE_LIST = Object.freeze(
  ROWS.map(([id, label, sub, zone, iata, kind, parent, aliases, keys, addr]) =>
    Object.freeze({ id, label, sub, zone, iata, kind, parent, aliases: split(aliases), keys: split(keys), addr, gid: "" }),
  ),
);
export const ZONES = ["manhattan", "brooklyn", "queens", "bronx", "staten-island", "jfk", "lga", "ewr", "teb", "hpn", "airport-other", "outside", "abroad", "unknown"];
export const AIRPORT_ZONES = ["jfk", "lga", "ewr", "teb", "hpn", "airport-other"];
export const AREA_LABELS = { ...PLACES, "airport-other": "Other airport", abroad: "Outside the United States", unknown: "ZIP code needed" };

const STATE_CODES = "al ak az ar ca co ct de fl ga hi id il in ia ks ky la me md ma mi mn ms mo mt ne nv nh nj nm nc nd oh ok or pa ri sc sd tn tx ut vt va wa wv wi wy dc pr vi gu as mp";
const STATE_NAMES =
  "alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|west virginia|wisconsin|wyoming|district of columbia|puerto rico|virgin islands|us virgin islands|guam|american samoa|northern mariana islands";
const WORD_CODES = ["in", "or", "me", "hi", "ok", "oh", "as"];
const ZIP_TAIL = "\\s+\\d{5}(?:-\\d{4})?";
const AFTER_COMMA = new RegExp(`,\\s*(?:${STATE_CODES.split(" ").join("|")}|${STATE_NAMES})(?=$|,|${ZIP_TAIL}(?:$|,))`);
const BEFORE_ZIP = new RegExp(`(?:^|[\\s,])(?:${STATE_CODES.split(" ").filter((code) => !WORD_CODES.includes(code)).join("|")})${ZIP_TAIL}(?![\\d-])`);
const LAST_ZIP = /(?:^|\D)(\d{5})(?:-\d{4})?$/;
const NYC_TAIL = /(?:^|\D)(\d{5})(?:-\d{4})?(?:[\s,]+(?:ny|new york|nyc|new york city))+$/;
const TYPED_AIRPORT = /\b(?:international|regional|municipal|county) airport\b|\bairport,/;
const AIRPORT_HOTEL = /\b(?:hotel|inn|suites|marriott|hilton|hyatt|sheraton|westin|courtyard|plaza|motel|parking)\b/;
const STREET_WORDS = "ave|avenue|av|blvd|boulevard|st|street|rd|road|pl|place|plaza|pkwy|parkway|expy|expressway|dr|drive|ln|lane|ct|court|ter|terrace|bridge|beach|college|mall|crossing|center|centre";
const BOROUGH_WORDS = new RegExp(`(?:^|[^a-z0-9'])(the bronx|bronx|manhattan|brooklyn|bklyn|queens|staten island)(?![a-z0-9'])(?!\\s+(?:${STREET_WORDS})(?![a-z0-9']))`, "g");
const BOROUGH_ZONES = { manhattan: "manhattan", brooklyn: "brooklyn", bklyn: "brooklyn", queens: "queens", bronx: "bronx", "the bronx": "bronx", "staten island": "staten-island" };
const CITY_STATE = /(?:^|,)\s*new york,?\s+(?:ny|new york)(?![a-z0-9'])/;
const NYC_CONFIRM = /,\s*ny(?:\s+\d{5}(?:-\d{4})?)?$|,\s*new york(?![a-z0-9'])|(?:^|[^a-z0-9'])nyc(?![a-z0-9'])|new york city/;
const COUNTY_ZONES = { "New York": "manhattan", Kings: "brooklyn", Queens: "queens", Bronx: "bronx", Richmond: "staten-island" };
const SUB_ZONES = { Manhattan: "manhattan", Brooklyn: "brooklyn", Queens: "queens", Bronx: "bronx", "The Bronx": "bronx", "Staten Island": "staten-island" };
const TEB_NAMES = ["teterboro airport", "(teb)", "atlantic aviation", "jet aviation", "signature aviation", "signature flight support", "flexjet"];
const EWR_GROUNDS = /Newark Liberty|\bEWR\b|\bBrewster R(?:oa)?d\b/i;
const HPN_NAMES = ["westchester county airport", "(hpn)", "million air", "atlantic aviation", "signature flight support", "signature aviation"];
const TEB_GROUNDS = /\bFred Wehran\b|\bLindbergh? Dr(?:ive)?\b|^(?:233|485) Industrial Ave/i;
const AREA_TAIL = new RegExp(`(?:(?:^| )(?:usa|us|united states|ny|new york city|new york|nyc|${STATE_CODES.split(" ").join("|")}|${STATE_NAMES}|\\d{5}(?: \\d{4})?))+$`);
const AREA_NAME = /^(?:(?:borough of )?(?:manhattan|brooklyn|queens|(?:the )?bronx|staten island)(?: borough)?|(?:[a-z']+ ){1,2}county)?$/;
const CITY_ZONES = ["manhattan", "brooklyn", "queens", "bronx", "staten-island"];
const US_COUNTRIES = ["US", "PR", "VI", "GU", "AS", "MP"];
const POSTAL = "[abceghj-nprstvxy]\\d[abceghj-nprstv-z] ?\\d[abceghj-nprstv-z]\\d";
const PROVINCE_CODES = "ab|bc|mb|nb|nl|ns|nt|nu|on|pe|qc|sk|yt";
const PROVINCE_NAMES = "alberta|british columbia|manitoba|new brunswick|newfoundland(?: and labrador)?|nova scotia|northwest territories|nunavut|prince edward island|qu[eé]bec|saskatchewan|yukon";
const ABROAD = new RegExp(`(?:^|[\\s,])${POSTAL}(?:,?\\s*ca)?$|,\\s*(?:${PROVINCE_CODES})(?:\\s+(?:${POSTAL}|\\d{5}))?(?:,\\s*ca)?$|,\\s*(?:${PROVINCE_NAMES})(?:\\s+${POSTAL})?(?:,\\s*ca)?$|,\\s*ontario(?:\\s+${POSTAL})?$|,\\s*(?:canada|m[eé]xico)$`);
const PROVINCE_KEYS = { ab: "AB", alberta: "AB", bc: "BC", "british columbia": "BC", mb: "MB", manitoba: "MB", nb: "NB", "new brunswick": "NB", nl: "NL", newfoundland: "NL", "newfoundland and labrador": "NL", ns: "NS", "nova scotia": "NS", nt: "NT", "northwest territories": "NT", nu: "NU", nunavut: "NU", on: "ON", ontario: "ON", pe: "PE", "prince edward island": "PE", qc: "QC", quebec: "QC", "québec": "QC", sk: "SK", saskatchewan: "SK", yt: "YT", yukon: "YT" };
const POSTAL_PROVINCES = { a: "NL", b: "NS", c: "PE", e: "NB", g: "QC", h: "QC", j: "QC", k: "ON", l: "ON", m: "ON", n: "ON", p: "ON", r: "MB", s: "SK", t: "AB", v: "BC", x: "NT NU", y: "YT" };
const PROVINCE_AT = new RegExp(`(?:,\\s*|\\s)(${PROVINCE_CODES}|${PROVINCE_NAMES}|ontario)(?:\\s+(${POSTAL}))?$`);
const POSTAL_AT = new RegExp(`(?:^|[\\s,])(${POSTAL})$`);
const CANADA_TAIL = /,?\s*(?:canada|ca)$/;
const US_TAIL = /(?:,\s*|\s+)(?:usa|us|united states(?: of america)?)$/;

export const norm = (text) =>
  String(text ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[^a-z0-9' ]/g, " ")
    .replace(/ +/g, " ")
    .trim();

export const lite = (text) =>
  String(text ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .replace(/(?:,\s*|\s+)(?:usa|us|united states(?: of america)?)$/, "")
    .trim();

export function textProvince(text) {
  const plain = lite(text).replace(/\./g, "");
  if (US_TAIL.test(String(text ?? "").toLowerCase().trim()) || !ABROAD.test(plain)) return "";
  const rest = plain.replace(CANADA_TAIL, "");
  const named = PROVINCE_AT.exec(rest);
  const postal = (named && named[2]) || (POSTAL_AT.exec(rest) || [])[1] || "";
  const fromPostal = postal ? POSTAL_PROVINCES[postal[0]].split(" ") : [];
  if (named) return !postal || fromPostal.includes(PROVINCE_KEYS[named[1]]) ? PROVINCE_KEYS[named[1]] : "";
  return rest !== plain && fromPostal.length === 1 ? fromPostal[0] : "";
}
export const canadaRoad = (region) => CANADA_PROVINCES.includes(region || "");
const canadaRest = (text) => lite(text).replace(/\./g, "").replace(CANADA_TAIL, "");
export const provinceNamed = (text) => PROVINCE_AT.test(canadaRest(text)) || POSTAL_AT.test(canadaRest(text));
export const provinceMissing = (text) => /(?:^|[\s,])canada$/.test(lite(text).replace(/\./g, "")) && !provinceNamed(text);

export const areaText = (text) => AREA_NAME.test(norm(text).replace(AREA_TAIL, ""));
const ADDRESS_TYPES = ["street_address", "premise", "point_of_interest", "establishment", "airport"];
const STREET_TYPES = ["street_address", "premise", "airport"];
const UNIT_TYPES = ["subpremise", "floor", "room"];
const STATE_ZIP = /\b[A-Z]{2} \d{5}(?:-\d{4})?\b/g;
const UNIT_WORD = "(?:^|[\\s,])(?:suites?|stes?|apartments?|apts?|units?|rooms?|rms?|ph|offices?|ofc|levels?|lvl)";
const UNIT_TEXT = [
  /#\s*\w|\bfloors?\b|\d+(?:st|nd|rd|th)?\s*fl\b(?!-)|(?:^|[\s,])fl(?:\.?\s*\d|\b\.?\s*[a-z](?!\w))|\b(?:lower|upper|ground|main|street|concourse)\s+level\b|\b(?:penthouse|lobby|lbby|basement|bsmt|mezzanine)\b/i,
  new RegExp(`${UNIT_WORD}\\.?\\s*-?\\d|${UNIT_WORD}\\b\\.?\\s*(?:[a-z]{1,3}-?\\d|[a-z](?!\\w))`, "i"),
  /\s(?:S(?:uite|UITE|te|TE)|A(?:pt|PT)|U(?:nit|NIT)|R(?:oom|OOM|m|M)|PH)\.?\s+[A-Z]{2,3}(?!\w)|\sPH[A-Z]?\s*(?:,|$)|\sPH-[A-Z](?!\w)/,
];
const BARE_UNIT = /^[\s-]+(?:(?:no|spc|space|store|shop|studio)\b\.?\s*)?[a-z]{0,2}-?\d|^[\s,-]+(?:suite|ste|apartment|apt|unit|room|rm|office|ofc)\b/;
const typesOf = (item) => (item && Array.isArray(item.types) ? item.types : []);
const partsOf = (item) => (item && Array.isArray(item.addressComponents) ? item.addressComponents : []);
const partText = (item, type, key = "longText") => String((partsOf(item).find((part) => typesOf(part).includes(type)) || {})[key] || "").toLowerCase();
const building = (item, key) => (partText(item, "street_number", key) && partText(item, "route", key) ? `${partText(item, "street_number", key)} ${partText(item, "route", key)}` : "");
const bareUnit = (item, text) => ["longText", "shortText"].some((key) => building(item, key) && BARE_UNIT.test(text.toLowerCase().split(building(item, key))[1] || ""));
export function hasSuite(item) {
  const text = String((item && item.formattedAddress) || "").replace(STATE_ZIP, "");
  return [item, ...partsOf(item)].some((entry) => typesOf(entry).some((type) => UNIT_TYPES.includes(type))) || UNIT_TEXT.some((shape) => shape.test(text)) || bareUnit(item, text);
}
export function bestAddress(results) {
  const typed = (item, types) => typesOf(item).some((type) => types.includes(type));
  const found = results.filter((item) => typed(item, [...ADDRESS_TYPES, ...UNIT_TYPES]));
  const open = found.filter((item) => !hasSuite(item));
  const suite = found[0] && hasSuite(found[0]) ? found[0] : null;
  const street = suite && ((building(suite) && open.find((item) => building(item) === building(suite))) || open.find((item) => typed(item, STREET_TYPES)));
  return street || open[0] || results.find((item) => typed(item, ["intersection"]) && !hasSuite(item)) || null;
}
const AREA_KINDS = /^(?:locality|sublocality(?:_level_\d)?|neighborhood|colloquial_area|postal_town|route|postal_code(?:_prefix|_suffix)?|administrative_area_level_\d|country)$/;
const BROAD_KINDS = /^(?:postal_code(?:_prefix|_suffix)?|administrative_area_level_\d|country)$/;
export function placeLevel(types, zone) {
  const kinds = Array.isArray(types) ? types.filter((type) => typeof type === "string") : [];
  if (kinds.some((type) => type === "subpremise" || ADDRESS_TYPES.includes(type)) || !kinds.some((type) => AREA_KINDS.test(type))) return 0;
  const city = !["outside", "abroad"].includes(zone);
  return kinds.some((type) => BROAD_KINDS.test(type) || (city && (type === "locality" || type === "sublocality_level_1"))) ? 1 : 2;
}
export function clearMatch(text, item) {
  const typed = norm(text).split(" ").filter(Boolean);
  const main = norm(item && item.main).split(" ");
  const place = norm(item && item.secondary).split(" ");
  const start = (part, word, last) => part === word || (last && !/^\d/.test(word) && part.startsWith(word));
  let at = 0;
  while (at < typed.length && typed[at] === main[at]) at++;
  if (at < typed.length && main[at] && start(main[at], typed[at], true)) at++;
  return typed.slice(0, at).some((word) => !/^\d/.test(word)) && typed.slice(at).every((word, i) => /^\d{5}$/.test(word) || place.some((part) => start(part, word, at + i === typed.length - 1)));
}
const CITY_TOWNS = ["new york", "new york city", "nyc", "ny", "lic", "saint albans", "floral park", "bellerose", "rockaway point", "fort totten", "chelsea", "murray hill", "inwood", "washington heights", "nolita", "noho", "nomad", "yorkville", "koreatown", "theater district", "garment district", "meatpacking district", "seaport", "south street seaport", "alphabet city", "sutton place", "tudor city", "red hook", "kensington", "vinegar hill", "navy yard", "bed stuy", "prospect park south", "fort hamilton", "governors island", "randalls island", "randall's island", "wards island", "ellis island", "liberty island", "rikers island", "central park", "battery park", "prospect park", "seaport district", "the seaport", "flatiron district", "hudson heights", "fort george", "spanish harlem", "el barrio", "west chelsea", "clinton", "hells kitchen", "midtown east", "midtown west", "east side", "west side", "uptown", "downtown", "rockaway", "the rockaways", "south bronx", "penn station", "gramercy park", "rose hill", "beekman", "central harlem", "the village", "fidi", "bowery", "columbus circle", "grand central", "little germany", "saint george", "clifton", "silver lake", "west brighton", "mariners harbor", "elm park", "grant city", "oakwood", "huguenot", "princes bay", "charleston", "travis", "heartland village", "fort wadsworth", "shore acres", "ward hill", "concord", "old town", "melrose", "concourse", "mount hope", "east tremont", "belmont", "norwood", "fieldston", "throggs neck", "eastchester", "schuylerville", "woodlawn", "bronxdale", "laconia", "boro park", "columbia street waterfront district", "wingate", "weeksville", "stuyvesant heights", "madison", "georgetown", "ditmars", "steinway", "neponsit", "roxbury", "hillcrest", "utopia", "malba", "lefrak city", "addisleigh park", "rochdale", "bellaire", "brookville"];
const STREET_END = new RegExp(`(?:^| )(?:${STREET_WORDS}|way|broadway|square|sq|tpke|turnpike|hwy|highway|suite|ste|apt|unit|floor|fl|level|entrance|lobby|mezzanine)$`);
const streetPart = (part) => /\d/.test(part) || STREET_END.test(norm(part));
const TOWN_ZIP = /(?:[\s,]+\d{5}(?:-\d{4})?)+$/;
function foreignTown(plain) {
  const parts = ` ${plain.replace(/\./g, "")}`.replace(TOWN_ZIP, "").replace(/[\s,]+(?:ny|new york)$/, "").replace(TOWN_ZIP, "").split(",");
  const town = norm(parts.pop());
  if (!town || !parts.some(streetPart) || streetPart(town)) return false;
  return !CITY_TOWNS.includes(town) && !owns(NEIGHBORHOODS, town) && !hasBorough(town);
}
const cityText = (plain) => CITY_STATE.test(plain) || (plain.match(/[\s,]\d{5}(?!\d)/g) || []).some((zip) => CITY_ZONES.includes(zipBorough(zip.slice(1))));
const hasBorough = (text) => [...lite(text).matchAll(BOROUGH_WORDS)].length > 0;
export const routeText = (text, zone) => (!CITY_ZONES.includes(zone) || /\b\d{5}\b|\bny\b|new york|\bnyc\b/i.test(text) ? text : hasBorough(text) ? `${text}, NY` : `${text}, ${AREA_LABELS[zone]}, NY`);

const BY_ID = new Map(PLACE_LIST.map((row) => [row.id, row]));
const BY_NAME = new Map();
for (const row of PLACE_LIST) for (const name of [row.label, ...row.aliases]) if (!BY_NAME.has(norm(name))) BY_NAME.set(norm(name), row);

export function localById(id) {
  return (typeof id === "string" && BY_ID.get(id)) || null;
}

const NAMED_ZONES = ["jfk", "lga", "ewr", "teb"];
const GROUND_NAMES = Object.keys(GROUNDS);
const FBO_STREET = /(?:^| )(\d{1,4}[a-z]?) (?:(?:fred (wehran)|(?:charles (?:a )?)?(lindberg)h?) dr(?:ive)?|(industrial) ave(?:nue)?)\b/;
const streetOf = (text) => (FBO_STREET.exec(norm(text)) || []).slice(1).filter(Boolean).join(" ");
const FBO_STREETS = new Map(PLACE_LIST.filter((row) => row.kind === "fbo" && row.zone === "teb").map((row) => [streetOf(row.sub), row.id]));
const FBO_NAMES = { "teb-atlantic": /\batlantic aviation\b/, "teb-jet": /\bjet aviation\b/, "teb-sig-east": /\bsignature\b.* (?:east|wehran)\b/, "teb-sig-south": /\bsignature\b.* (?:south|lindbergh?)\b/, "teb-sig-west": /\bsignature\b.* (?:west|industrial)\b/ };
function fboRow(label, address = "") {
  const street = streetOf(label) || streetOf(address);
  return street ? FBO_STREETS.get(street) || "" : Object.keys(FBO_NAMES).find((id) => FBO_NAMES[id].test(norm(label))) || "";
}
const partsAfter = (text) => String(text ?? "").split(",").slice(1).map(norm);
export const groundFor = (name) => (owns(GROUNDS, name) ? GROUNDS[name] : BY_ID.has(name) && owns(GROUNDS, BY_ID.get(name).zone) ? GROUNDS[BY_ID.get(name).zone] : null);

function inTown(text, { name, state, zip, towns = [] }) {
  if (!["", "US", state].includes(textState(text))) return false;
  if (partsAfter(text).includes(norm(name))) return true;
  const found = typedZip(text);
  return found ? found === zip : towns.length > 0 && new RegExp(`(?:^| )(?:${towns.join("|")}) (?:${STATE_WORDS[state]})$`).test(norm(lite(text)));
}
const groundBy = (text, part) => GROUND_NAMES.find((name) => GROUNDS[name][part] && GROUNDS[name][part].test(norm(text)) && inTown(text, GROUNDS[name])) || "";
export const groundNamed = (text) => GROUND_NAMES.find((name) => partsAfter(text).includes(norm(GROUNDS[name].name))) || "";
const groundStreet = (text) => groundBy(text, "streets") || groundBy(text, "main") || (/^\d/.test(norm(text)) ? groundNamed(text) : "");
export const groundText = (text) => groundStreet(text) || groundBy(text, "names");
export const privateTerminal = (text) => Boolean(groundBy(text, "streets") || groundBy(text, "names"));
export const lobbyAt = ({ zone, place, text }) => zone === "teb" || (localById(place) || {}).kind === "fbo" || privateTerminal(text);
export const apart = (ways, own) => ways.map((way, i) => (way && way.address && [ways.at(i - 1), ways[(i + 1) % ways.length]].some((next) => next && next !== way && next.address === way.address) ? own(i) : way));
export const groundAddress = (name) => (owns(GROUNDS, name) && GROUNDS[name].addr) || BY_ID.get(name).addr;
const listedAt = (zone, text) => ["streets", "names"].some((part) => GROUNDS[zone][part] && GROUNDS[zone][part].test(norm(text)));

export function groundOf(zone, given, text) {
  if (given) return groundFor(given).zone === zone ? given : "";
  if (NAMED_ZONES.includes(zone)) return "";
  const named = groundNamed(text);
  return named && GROUNDS[named].zone === zone ? named : groundText(text);
}

export function groundSaved(zone, text) {
  const counts = NAMED_ZONES.includes(zone) && (listedAt(zone, text) || (groundNamed(text) === zone && !terminalOf(text) && !AIRPORT_HOTEL.test(lite(text))));
  return counts ? (zone === "teb" && fboRow(text)) || zone : "";
}

export function groundLabel(text, ground) {
  if (!ground) return text;
  const { name } = groundFor(ground);
  const row = BY_ID.get(ground);
  const street = row && row.kind === "fbo" && fboRow(text) !== ground ? row.sub.split(",")[0] : "";
  const named = ` ${norm(text)} `.includes(` ${norm(name)} `);
  if (named && !street) return text;
  const [head, ...rest] = String(text).split(",");
  const label = [head, street, named ? "" : name, ...rest].map((part) => part.trim()).filter(Boolean).join(", ");
  return Array.from(label).length > 200 ? text : label;
}

function groundSite(text) {
  const name = groundStreet(text);
  if (!name) return null;
  return { zone: GROUNDS[name].zone, id: name === "teb" ? fboRow(text) : !privateTerminal(text) && groundBy(text, "main") === name && BY_ID.has(name) ? name : "" };
}

export const TERMINALS = Object.freeze({ jfk: Object.freeze(["1", "4", "5", "6", "8"]), lga: Object.freeze(["B", "C"]), ewr: Object.freeze(["A", "B", "C"]) });
const TERMINAL_NAMES = { jfk: "123456789", lga: "ABCD", ewr: "ABC" };
const TERMINAL_TEXT = /\bterminal\s*([1-9]|[a-e])\b|\bt([1-9])\b/i;
const TERMINAL_WORDS = / (?:terminal ?([1-9a-e])|t([1-9]))(?= |$)/;

export function terminalOf(text) {
  const hit = TERMINAL_WORDS.exec(` ${norm(text)}`);
  return hit ? (hit[1] || hit[2]).toUpperCase() : "";
}

export function withTerminal(text, terminal) {
  const value = String(text ?? "").trim();
  const hit = TERMINAL_TEXT.exec(value);
  if (!hit) return terminal ? `${value}, Terminal ${terminal}` : value;
  const before = value.slice(0, hit.index);
  const after = value.slice(hit.index + hit[0].length);
  if (terminal) return `${before}Terminal ${terminal}${after}`;
  return /,\s*$/.test(before) ? before.replace(/,\s*$/, "") + after : before ? before.replace(/\s+$/, "") + after : after.replace(/^[\s,]+/, "");
}

export const terminalFree = (text) => ` ${norm(text)}`.replace(TERMINAL_WORDS, "").trim();

export const terminalPlace = (row, text) => Boolean(row) && Object.hasOwn(TERMINALS, row.zone) && [row.label, ...row.aliases].some((name) => terminalFree(name) === terminalFree(text));

const STREET_SHORT = { avenue: "ave", street: "st", road: "rd", drive: "dr", boulevard: "blvd", place: "pl", lane: "ln", east: "e", west: "w", north: "n", south: "s" };
const streetText = (text) =>
  String(text ?? "")
    .replace(/,? USA$/, "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[^\p{L}\p{M}\p{N}' ]/gu, " ")
    .replace(/ +/g, " ")
    .trim()
    .replace(/[a-z]+/g, (word) => (Object.hasOwn(STREET_SHORT, word) ? STREET_SHORT[word] : word));

const OTHER_LETTER = /(?![a-z])\p{L}/iu;

function placeKey({ text, place }) {
  const row = place ? localById(place) : null;
  if (!row) return place || "";
  if (OTHER_LETTER.test(text) || ![row.label, ...row.aliases].some((name) => terminalFree(name) === terminalFree(text))) return "";
  return `${row.kind === "terminal" && Object.hasOwn(TERMINALS, row.parent) ? row.parent : row.id} ${terminalOf(text)}`;
}

export function samePlace(from, to) {
  if (!from || !to || !from.text || !to.text) return false;
  const [a, b] = [placeKey(from), placeKey(to)];
  const text = streetText(from.text);
  return a && b ? a === b : text !== "" && text === streetText(to.text);
}

export function terminalVariants(text, zone) {
  if (!Object.hasOwn(TERMINAL_NAMES, zone)) return [];
  const words = norm(text).split(" ").filter(Boolean);
  const at = words.findIndex((word, i) => (word === "terminal" && /^[1-9a-e]$/.test(words[i + 1] || "")) || /^(?:terminal[1-9a-e]|t[1-9])$/.test(word));
  const width = at < 0 ? 0 : words[at] === "terminal" ? 2 : 1;
  const bare = at < 0 ? words : [...words.slice(0, at), ...words.slice(at + width)];
  const phrases = [...TERMINAL_NAMES[zone].toLowerCase()].flatMap((name) => [["terminal", name], ...(/\d/.test(name) ? [[`t${name}`]] : [])]);
  const out = new Set([bare.join(" ")]);
  for (const phrase of phrases) {
    if (at >= 0) out.add([...words.slice(0, at), ...phrase, ...words.slice(at + width)].join(" "));
    for (let i = 0; i <= bare.length; i++) out.add([...bare.slice(0, i), ...phrase, ...bare.slice(i)].join(" "));
  }
  return [...out];
}

export function zipBorough(zip) {
  const code = String(zip ?? "");
  if (!/^\d{5}$/.test(code) || code === "11430" || code === "11371") return "";
  if (/^10[0-2]\d\d$/.test(code)) return "manhattan";
  if (/^103\d\d$/.test(code)) return "staten-island";
  if (/^104\d\d$/.test(code)) return "bronx";
  if (/^112\d\d$/.test(code)) return "brooklyn";
  if (/^11[1346]\d\d$/.test(code) || code === "11004" || code === "11005") return "queens";
  return "outside";
}

function airportPart(part) {
  const coded = / (jfk|lga|ewr|teb)$/.exec(part);
  const hit = BY_NAME.get(coded ? part.slice(0, coded.index) : part);
  if (!hit || !AIRPORT_ZONES.includes(hit.zone) || (coded && hit.zone !== coded[1])) return null;
  return coded || /\b(?:airport|international)\b/.test(part) ? hit : null;
}

export function classifyText(text) {
  const key = norm(text);
  const exact = BY_NAME.get(key);
  if (exact) return { zone: exact.zone, id: exact.id };
  const site = groundSite(text);
  if (site) return site;
  const head = BY_NAME.get(norm(String(text ?? "").split(",")[0]));
  if (head) return { zone: head.zone, id: head.id };
  for (const part of String(text ?? "").split(",")) {
    const hit = airportPart(norm(part));
    if (hit) return { zone: hit.zone, id: hit.id };
  }
  const words = ` ${key} `;
  if (words.includes(" 11430 ") && /\s(?:jfk|kennedy)\s/.test(words)) return { zone: "jfk", id: "jfk" };
  if (words.includes(" 11371 ") && /\s(?:lga|laguardia|la guardia)\s/.test(words)) return { zone: "lga", id: "lga" };
  if (words.includes(" 07114 ") && /\s(?:ewr|newark liberty|newark airport|newark international)\s/.test(words)) return { zone: "ewr", id: "ewr" };
  const named = groundBy(text, "names");
  const row = named === "teb" ? fboRow(text) : "";
  if (row) return { zone: "teb", id: row };
  if (words.includes(" 07608 ") && /\s(?:teb|teterboro airport|aviation)\s/.test(words)) return { zone: "teb", id: "teb" };
  if (named) return { zone: GROUNDS[named].zone, id: "" };
  const plain = lite(text);
  if (ABROAD.test(plain.replace(/\./g, ""))) return { zone: !canadaRoad(textProvince(text)) ? "abroad" : TYPED_AIRPORT.test(plain) && !AIRPORT_HOTEL.test(plain) ? "airport-other" : "outside", id: "" };
  if (TYPED_AIRPORT.test(plain) && !AIRPORT_HOTEL.test(plain) && ["", "outside"].includes(zipBorough(zipOf(plain)))) return zipOf(plain) === "10604" && ["", "US", "NY"].includes(textState(text)) ? { zone: "hpn", id: "" } : { zone: "airport-other", id: "" };
  if (AFTER_COMMA.test(plain) || BEFORE_ZIP.test(plain) || spaceState(plain)) return { zone: cityText(plain) ? "unknown" : "outside", id: "" };
  const zip = LAST_ZIP.exec(plain) || NYC_TAIL.exec(plain);
  if (zip) {
    const zone = zipBorough(zip[1]) || "unknown";
    if (CITY_ZONES.includes(zone) && foreignTown(plain)) return { zone: "outside", id: "" };
    return { zone: zone === "outside" && cityText(plain) ? "unknown" : zone, id: "" };
  }
  const boroughs = [...plain.matchAll(BOROUGH_WORDS)];
  if (boroughs.length) return { zone: BOROUGH_ZONES[boroughs[boroughs.length - 1][1]], id: "" };
  if (CITY_STATE.test(plain)) return { zone: "manhattan", id: "" };
  if (NYC_CONFIRM.test(plain)) {
    for (const part of plain.split(",")) {
      const zone = Object.prototype.hasOwnProperty.call(NEIGHBORHOODS, norm(part)) ? NEIGHBORHOODS[norm(part)] : "";
      if (zone) return { zone, id: "" };
    }
  }
  const first = norm(plain.split(",")[0]);
  const rest = plain.split(",").slice(1).map(norm).filter(Boolean);
  const nycPart = /^(?:ny|new york|nyc|new york city|manhattan|brooklyn|queens|bronx|the bronx|staten island|usa|us|united states)$/;
  if (first.includes(" ") && Object.prototype.hasOwnProperty.call(NEIGHBORHOODS, first) && rest.every((part) => nycPart.test(part))) return { zone: NEIGHBORHOODS[first], id: "" };
  return { zone: "unknown", id: "" };
}

const NY_ZIP = /^(?:1[0-4]\d{3}|00501|00544|06390)$/;
const NY_TAIL = /(?:^|,|\s)(?:ny|new york)$/;
const NY_PART = /^(?:(?:.*\s)?(?:ny|nyc)|new york(?: city)?)(?:\s+\d{5}(?:-\d{4})?)?$|\snew york(?: city)?\s+\d{5}(?:-\d{4})?$/;
const zipMap = (table) => new Map(Object.entries(table).flatMap(([area, zips]) => zips.split(" ").map((zip) => [zip, area])));
const ZIP_AREA = zipMap(ZIP_AREAS);
const CITY_ZIP = zipMap(CITY_ZIPS);
const PLACE_TAIL = /(?:[\s,]+(?:ny|new york|\d{5}(?:-\d{4})?))+$/;
const owns = (object, key) => typeof key === "string" && Object.prototype.hasOwnProperty.call(object, key);
export const inNewYork = (region) => region === "NY" || owns(TAX_AREAS, region);

export function zoneRegion(zone) {
  if (CITY_ZONES.includes(zone) || zone === "jfk" || zone === "lga") return NYC_TAX_AREA;
  if (owns(AIRPORT_STATES, zone) && AIRPORT_STATES[zone] !== "NY") return AIRPORT_STATES[zone];
  return "";
}

export function zipRegion(zip) {
  const code = String(zip ?? "");
  if (!/^\d{5}$/.test(code)) return "";
  if (code === "11430" || code === "11371" || CITY_ZONES.includes(zipBorough(code))) return NYC_TAX_AREA;
  return ZIP_AREA.get(code) || (NY_ZIP.test(code) ? "NY" : "US");
}

function cityRegion(plain, zip) {
  const area = CITY_ZIP.get(zip);
  const parts = ` ${plain}`.replace(PLACE_TAIL, "").split(",");
  const place = norm(parts.at(-1));
  if (` ${place}`.endsWith(` ${norm(TAX_AREAS[area].name)}`)) return area;
  return parts.length > 1 && place ? ZIP_AREA.get(zip) : "NY";
}

const zipOf = (plain) => (LAST_ZIP.exec(plain) || NYC_TAIL.exec(plain) || [])[1] || "";
export const typedZip = (text) => zipOf(lite(text));

export function textRegion(text) {
  const province = textProvince(text);
  if (province) return canadaRoad(province) ? province : "";
  const plain = lite(text);
  const zip = zipOf(plain);
  const found = zipRegion(zip);
  if (CITY_ZONES.includes(zipBorough(zip)) && foreignTown(plain)) return "";
  const named = plain.split(",").some((part) => NY_PART.test(part.trim()));
  if (AFTER_COMMA.test(plain) || BEFORE_ZIP.test(plain) || spaceState(plain)) return inNewYork(found) || named ? "" : "US";
  if (named && found && !inNewYork(found)) return "";
  if (CITY_ZIP.has(zip)) return cityRegion(plain, zip);
  return found || (NY_TAIL.test(plain) ? "NY" : "");
}

export function placeZip(details) {
  const parts = details && Array.isArray(details.addressComponents) ? details.addressComponents : [];
  const found = parts.find((item) => item && Array.isArray(item.types) && item.types.includes("postal_code")) || {};
  const zip = String(found.shortText || found.longText || "");
  return /^\d{5}$/.test(zip) ? zip : "";
}

export function placeRegion(details) {
  const parts = details && Array.isArray(details.addressComponents) ? details.addressComponents : [];
  const part = (type) => parts.find((item) => item && Array.isArray(item.types) && item.types.includes(type)) || {};
  const country = String(part("country").shortText || "");
  const state = String(part("administrative_area_level_1").shortText || "");
  const county = String(part("administrative_area_level_2").longText || "").replace(/ County$/, "");
  const city = String(part("locality").longText || "");
  const zip = String(part("postal_code").shortText || part("postal_code").longText || "");
  if (country && !US_COUNTRIES.includes(country)) return country === "CA" && canadaRoad(state) ? state : "";
  if (state && state !== "NY") return /^[A-Z]{2}$/.test(state) ? state : "US";
  const area = owns(COUNTY_AREAS, county) ? COUNTY_AREAS[county] : "";
  const split = CITY_ZIP.get(zip);
  if (split && (!area || area === ZIP_AREA.get(zip))) return city === TAX_AREAS[split].name ? split : city ? ZIP_AREA.get(zip) : "NY";
  if (!state) return zipRegion(zip);
  if (area) return owns(CITY_AREAS, county) && owns(CITY_AREAS[county], city) ? CITY_AREAS[county][city] : area;
  const known = zipRegion(zip);
  return owns(TAX_AREAS, known) ? known : "NY";
}

export const endRegion = (zone, given, text) => zoneRegion(zone) || given || textRegion(text);

const STATE_KEYS = { ...Object.fromEntries(STATE_CODES.split(" ").map((code) => [code, code.toUpperCase()])), ny: "NY", "new york": "NY", "new jersey": "NJ", connecticut: "CT", pennsylvania: "PA", massachusetts: "MA" };
const STATE_AT = new RegExp(`(?:,\\s*(${STATE_CODES.split(" ").join("|")}|ny|${STATE_NAMES}|new york)|\\s(nj|ct|ny|pa|new jersey|connecticut|new york|pennsylvania))(?:${ZIP_TAIL})?$`);

const spaceState = (plain) => !/^\d/.test(plain.split(",").pop().trim()) && !["", "NY"].includes(textState(plain));

export function textState(text) {
  const found = STATE_AT.exec(lite(text).replace(/\./g, ""));
  return found ? STATE_KEYS[found[1] || found[2]] || "US" : "";
}

const PLACE_BOXES = {
  bronx: [40.78, 40.925, -73.94, -73.74],
  brooklyn: [40.56, 40.745, -74.05, -73.825],
  queens: [40.535, 40.81, -73.965, -73.69],
  "staten-island": [40.49, 40.655, -74.27, -74.045],
  jfk: [40.615, 40.675, -73.835, -73.735],
  lga: [40.755, 40.795, -73.895, -73.845],
  ewr: [40.655, 40.715, -74.205, -74.145],
  teb: [40.835, 40.875, -74.085, -74.045],
};
const STATE_BOXES = { NY: [40.47, 45.03, -79.78, -71.84], NJ: [38.91, 41.37, -75.57, -73.88], CT: [40.94, 42.06, -73.74, -71.77], PA: [39.71, 42.28, -80.53, -74.68], ON: [41.67, 56.86, -95.16, -74.34], QC: [44.99, 62.59, -79.77, -57.1] };
const MANHATTAN_SHAPE = [[40.6788, -74.0192], [40.6856, -74.0077], [40.6856, -74.0054], [40.6897, -74.0025], [40.6893, -73.9997], [40.6919, -74.0011], [40.6938, -74.0002], [40.7037, -73.9941], [40.7049, -73.9924], [40.7043, -73.9866], [40.7048, -73.9808], [40.707, -73.975], [40.7085, -73.9728], [40.7065, -73.9705], [40.7073, -73.9687], [40.7093, -73.9691], [40.7162, -73.9668], [40.7237, -73.9607], [40.7288, -73.9601], [40.7329, -73.9615], [40.7389, -73.9618], [40.7457, -73.9584], [40.7665, -73.9407], [40.7701, -73.9346], [40.7721, -73.934], [40.773, -73.9368], [40.7735, -73.9369], [40.7765, -73.9357], [40.7775, -73.9337], [40.7773, -73.9322], [40.7755, -73.9301], [40.776, -73.9282], [40.7838, -73.9165], [40.7875, -73.9136], [40.7905, -73.9094], [40.7965, -73.9118], [40.7998, -73.9193], [40.803, -73.9226], [40.8032, -73.9268], [40.8088, -73.9315], [40.8332, -73.9326], [40.8355, -73.9322], [40.8453, -73.9274], [40.8563, -73.9193], [40.8663, -73.9101], [40.8713, -73.9084], [40.8727, -73.9063], [40.8765, -73.9063], [40.8794, -73.909], [40.88, -73.9117], [40.8763, -73.9155], [40.8771, -73.9194], [40.8793, -73.9221], [40.883, -73.9342], [40.8513, -73.9536], [40.8269, -73.9643], [40.7578, -74.0148], [40.7182, -74.0245], [40.7003, -74.0272], [40.6848, -74.0365]];
const MANHATTAN_ISLES = [[40.6872, 40.6925, -74.049, -74.0415], [40.6955, 40.702, -74.045, -74.0365]];
const inBox = ([south, north, west, east], lat, lng) => lat >= south && lat <= north && lng >= west && lng <= east;

export function placeFits(zone, location, region = "") {
  const lat = location && location.latitude;
  const lng = location && location.longitude;
  if (![lat, lng].every((n) => typeof n === "number" && Number.isFinite(n))) return true;
  const state = inNewYork(region) ? "NY" : String(region || "");
  if (owns(STATE_BOXES, state) && !inBox(STATE_BOXES[state], lat, lng)) return false;
  if (/^[A-Z]{2}$/.test(state) && state !== "NY" && inShape(MANHATTAN_SHAPE, lat, lng)) return false;
  if (zone === "manhattan") return inShape(MANHATTAN_SHAPE, lat, lng) || MANHATTAN_ISLES.some((box) => inBox(box, lat, lng));
  return !owns(PLACE_BOXES, zone) || inBox(PLACE_BOXES[zone], lat, lng);
}

function placeZone(details, label) {
  const parts = details && Array.isArray(details.addressComponents) ? details.addressComponents : [];
  const part = (type) => parts.find((item) => item && Array.isArray(item.types) && item.types.includes(type)) || {};
  const types = details && Array.isArray(details.types) ? details.types : [];
  const state = String(part("administrative_area_level_1").shortText || "");
  const county = String(part("administrative_area_level_2").longText || "").replace(/ County$/, "");
  const sub = String(part("sublocality_level_1").longText || part("sublocality").longText || "");
  const zip = String(part("postal_code").shortText || part("postal_code").longText || "");
  const name = String(label ?? "");
  const address = String((details && details.formattedAddress) || "");
  const airport = types.includes("airport") || types.includes("international_airport");
  const country = String(part("country").shortText || "");
  if (country && !US_COUNTRIES.includes(country)) return country !== "CA" || !canadaRoad(state) ? "abroad" : airport || types.includes("airstrip") ? "airport-other" : "outside";
  if (state === "NY" && zip === "11430") return "jfk";
  if (state === "NY" && zip === "11371") return "lga";
  if (state === "NJ" && zip === "07114" && EWR_GROUNDS.test(`${name} ${address}`)) return "ewr";
  if (state === "NJ" && !zip && /Newark Liberty|\(EWR\)/.test(`${name} ${address}`)) return "ewr";
  if (zip === "07608" && (types.includes("airport") || TEB_NAMES.some((fbo) => name.toLowerCase().includes(fbo)) || TEB_GROUNDS.test(name) || TEB_GROUNDS.test(address))) return "teb";
  if (state === "NY" && zip === "10604" && (airport || HPN_NAMES.some((fbo) => name.toLowerCase().includes(fbo)))) return "hpn";
  if (airport || types.includes("airstrip")) return "airport-other";
  if (state === "NY") {
    if (Object.prototype.hasOwnProperty.call(COUNTY_ZONES, county)) return COUNTY_ZONES[county];
    if (Object.prototype.hasOwnProperty.call(SUB_ZONES, sub)) return SUB_ZONES[sub];
    const borough = zipBorough(zip);
    if (borough && borough !== "outside") return borough;
    if (!county && !sub && !zip && /^New York(?: City)?, NY(?:, USA)?$/.test(name)) return "manhattan";
  }
  return "outside";
}

function fieldOf(details, label, zone) {
  if (zone === "abroad" || !details || placeLevel(details.types, zone)) return "";
  if (NAMED_ZONES.includes(zone)) return [label, details.formattedAddress].some((text) => listedAt(zone, text)) ? (zone === "teb" && fboRow(label, details.formattedAddress)) || zone : "";
  const name = groundAt(details.location) || groundText(label) || groundText(details.formattedAddress);
  const state = String((partsOf(details).find((part) => typesOf(part).includes("administrative_area_level_1")) || {}).shortText || "");
  return name && GROUNDS[name].state === state ? name : "";
}

export function classifyPlace(details, label) {
  const zone = placeZone(details, label);
  const name = fieldOf(details, label, zone);
  return name ? groundFor(name).zone : zone;
}

export function placeGround(details, label) {
  const name = fieldOf(details, label, placeZone(details, label));
  return name && (!typesOf(details).includes("airport") || !owns(GROUNDS, name) || listedAt(name, label)) ? name : "";
}

export const NEIGHBORHOODS = Object.freeze({
  allerton: "bronx", annadale: "staten-island", "arden heights": "staten-island", arrochar: "staten-island", arverne: "queens", astoria: "queens", auburndale: "queens", "baisley park": "queens",
  "bath beach": "brooklyn", "battery park city": "manhattan", "bay ridge": "brooklyn", "bay terrace": "queens", baychester: "bronx", bayside: "queens", bayswater: "queens", "bedford park": "bronx",
  "bedford stuyvesant": "brooklyn", beechhurst: "queens", "belle harbor": "queens", bensonhurst: "brooklyn", "bergen beach": "brooklyn", "boerum hill": "brooklyn", "borough park": "brooklyn", "breezy point": "queens",
  briarwood: "queens", "brighton beach": "brooklyn", "broad channel": "queens", "broadway flushing": "queens", "bronx river": "bronx", "brooklyn heights": "brooklyn", brownsville: "brooklyn", "bulls head": "staten-island",
  bushwick: "brooklyn", "cambria heights": "queens", canarsie: "brooklyn", "carnegie hill": "manhattan", "carroll gardens": "brooklyn", "castle hill": "bronx", "castleton corners": "staten-island", chinatown: "manhattan",
  "city island": "bronx", "city line": "brooklyn", "civic center": "manhattan", claremont: "bronx", "claremont village": "bronx", "clason point": "bronx", clearview: "queens", "clinton hill": "brooklyn",
  "co op city": "bronx", "cobble hill": "brooklyn", "college point": "queens", "concourse village": "bronx", "coney island": "brooklyn", corona: "queens", "country club": "bronx", "crotona park east": "bronx",
  "crown heights": "brooklyn", "cypress hills": "brooklyn", "ditmas park": "brooklyn", "dongan hills": "staten-island", douglaston: "queens", "downtown brooklyn": "brooklyn", dumbo: "brooklyn", "dutch kills": "queens",
  "dyker heights": "brooklyn", "east elmhurst": "queens", "east flatbush": "brooklyn", "east flushing": "queens", "east harlem": "manhattan", "east midtown": "manhattan", "east new york": "brooklyn", "east village": "manhattan",
  "east williamsburg": "brooklyn", edenwald: "bronx", edgemere: "queens", electchester: "queens", elmhurst: "queens", eltingville: "staten-island", "emerson hill": "staten-island", "far rockaway": "queens",
  "financial district": "manhattan", flatbush: "brooklyn", flatiron: "manhattan", flatlands: "brooklyn", flushing: "queens", fordham: "bronx", "fordham heights": "bronx", "forest hills": "queens",
  "fort greene": "brooklyn", "fox hills": "staten-island", "fresh meadows": "queens", "gerritsen beach": "brooklyn", "glen oaks": "queens", glendale: "queens", gowanus: "brooklyn", gramercy: "manhattan",
  graniteville: "staten-island", grasmere: "staten-island", gravesend: "brooklyn", "great kills": "staten-island", greenpoint: "brooklyn", "greenwich village": "manhattan", "grymes hill": "staten-island", "hallets point": "queens",
  "hamilton heights": "manhattan", harlem: "manhattan", "hell's kitchen": "manhattan", highbridge: "bronx", hollis: "queens", "hollis hills": "queens", holliswood: "queens", homecrest: "brooklyn",
  "howard beach": "queens", "hudson square": "manhattan", "hudson yards": "manhattan", "hunters point": "queens", "hunts point": "bronx", "jackson heights": "queens", jamaica: "queens", "jamaica estates": "queens",
  "jamaica hills": "queens", "kew gardens": "queens", "kew gardens hills": "queens", kingsbridge: "bronx", "kingsbridge heights": "bronx", "kips bay": "manhattan", laurelton: "queens", "lenox hill": "manhattan",
  "lighthouse hill": "staten-island", "lincoln square": "manhattan", lindenwood: "queens", "little italy": "manhattan", "little neck": "queens", "long island city": "queens", longwood: "bronx", "lower east side": "manhattan",
  "manhattan beach": "brooklyn", "manhattan valley": "manhattan", manhattanville: "manhattan", "manor heights": "staten-island", mapleton: "brooklyn", "marble hill": "bronx", "marine park": "brooklyn", "mariner's harbor": "staten-island",
  maspeth: "queens", "middle village": "queens", "midland beach": "staten-island", midtown: "manhattan", "midtown south": "manhattan", midwood: "brooklyn", "mill basin": "brooklyn", "morningside heights": "manhattan",
  "morris heights": "bronx", "morris park": "bronx", morrisania: "bronx", "mott haven": "bronx", "mount eden": "bronx", "new brighton": "staten-island", "new dorp": "staten-island", "new lots": "brooklyn",
  "new springville": "staten-island", "north corona": "queens", "oakland gardens": "queens", "ocean hill": "brooklyn", "old astoria": "queens", olinville: "bronx", "ozone park": "queens", "park slope": "brooklyn",
  parkchester: "bronx", parkville: "brooklyn", "pelham bay": "bronx", "pelham gardens": "bronx", "pelham parkway": "bronx", "peter cooper village": "manhattan", pomonok: "queens", "port morris": "bronx",
  "port richmond": "staten-island", "prince's bay": "staten-island", "prospect heights": "brooklyn", "prospect lefferts gardens": "brooklyn", "queens village": "queens", "queensboro hill": "queens", queensbridge: "queens", ravenswood: "queens",
  "rego park": "queens", "remsen village": "brooklyn", "richmond hill": "queens", richmondtown: "staten-island", ridgewood: "queens", riverdale: "bronx", "rochdale village": "queens", "rockaway beach": "queens",
  "rockaway park": "queens", "roosevelt island": "manhattan", rosebank: "staten-island", rosedale: "queens", rossville: "staten-island", "sea gate": "brooklyn", "sheepshead bay": "brooklyn", soho: "manhattan",
  soundview: "bronx", "south beach": "staten-island", "south jamaica": "queens", "south ozone park": "queens", "south richmond hill": "queens", "south slope": "brooklyn", "south williamsburg": "brooklyn", "spring creek": "brooklyn",
  "springfield gardens": "queens", "spuyten duyvil": "bronx", "st albans": "queens", "st george": "staten-island", stapleton: "staten-island", "starrett city": "brooklyn", "stuyvesant town": "manhattan", "sugar hill": "manhattan",
  sunnyside: "queens", "sunset park": "brooklyn", "throgs neck": "bronx", "times square": "manhattan", "todt hill": "staten-island", tompkinsville: "staten-island", tottenville: "staten-island", tremont: "bronx",
  tribeca: "manhattan", "turtle bay": "manhattan", "two bridges": "manhattan", "union square": "manhattan", unionport: "bronx", "university heights": "bronx", "upper east side": "manhattan", "upper west side": "manhattan",
  "van cortlandt village": "bronx", "van nest": "bronx", wakefield: "bronx", "west farms": "bronx", "west harlem": "manhattan", "west new brighton": "staten-island", "west village": "manhattan", "westchester square": "bronx",
  westerleigh: "staten-island", whitestone: "queens", "willets point": "queens", williamsbridge: "bronx", williamsburg: "brooklyn", willowbrook: "staten-island", "windsor terrace": "brooklyn", woodhaven: "queens",
  woodrow: "staten-island", woodside: "queens",
});
