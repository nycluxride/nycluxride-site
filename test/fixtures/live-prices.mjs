const EDITS = [
  ["nyc.sprinter-luxury-jet.jfk", 45000],
  ["nyc.sprinter-executive.jfk", 55000],
  ["nyc.sprinter-luxury-jet.lga", 45000],
  ["nyc.sprinter-luxury-jet.ewr", 48500],
  ["nyc.sprinter-luxury-jet.teb", 47500],
  ["nyc.sprinter-executive.lga", 52500],
  ["nyc.sprinter-executive.ewr", 58500],
  ["nyc.sprinter-executive.teb", 57500],
  ["hour.sprinter-luxury-jet", 17500],
  ["hour.sprinter-executive", 21500],
  ["air.sedan.ewr", 18000],
  ["undo", 11],
  ["nyc.sprinter-presidential.jfk", 64000],
  ["nyc.sprinter-presidential.lga", 61500],
  ["nyc.sprinter-limo.jfk", 69000],
  ["nyc.sprinter-white-limo.lga", 70000],
  ["hour.sprinter-presidential", 24000],
  ["air.suv.jfk", 18000],
  ["air.suv.jfk", 18500],
  ["nyc.electric.jfk", 24500],
  ["undo", 20],
  ["hour.premium", 11000],
  ["hour.sedan", 9000],
  ["nyc.sprinter-limo.lga", 66500],
  ["nyc.sprinter-limo.ewr", 72500],
  ["nyc.sprinter-limo.teb", 71500],
  ["nyc.sprinter-white-limo.jfk", 74000],
  ["nyc.sprinter-white-limo.ewr", 77500],
  ["nyc.sprinter-white-limo.teb", 76500],
  ["air.first.jfk", 30500],
  ["hour.sprinter-limo", 26000],
  ["hour.sprinter-white-limo", 27000],
  ["nyc.sprinter-presidential.ewr", 67500],
  ["nyc.sprinter-presidential.teb", 66500],
  ["air.premium.ewr", 22000],
];
const FIRST = Date.parse("2026-12-05T03:29:00.000Z");
const LAST = Date.parse("2026-12-05T09:38:00.000Z");

export const LIVE_VERSIONS = EDITS.length;

export function liveHistory(factory, keys) {
  let book = Object.fromEntries(keys.map((key) => [key, factory[key]]));
  const out = [];
  EDITS.forEach(([key, value], i) => {
    const prior = book;
    if (key === "undo") {
      const entry = out[value - 1];
      book = { ...book, ...Object.fromEntries(entry.changes.map((change) => [change.key, change.old])) };
    } else book = { ...book, [key]: value };
    const changes = keys.filter((k) => prior[k] !== book[k]).map((k) => ({ key: k, old: prior[k], new: book[k] }));
    if (!changes.length) throw new Error(`live history ${i + 1} changes nothing`);
    out.push({ id: i + 1, book, changes, kind: key === "undo" ? "undo" : "edit", undoes: key === "undo" ? value : null, at: new Date(FIRST + Math.round(((LAST - FIRST) * i) / (EDITS.length - 1))).toISOString() });
  });
  return out;
}
