import { AsyncLocalStorage } from "node:async_hooks";
import { OWNER_FLATS, FLAT_KEEP, AIRPORT_TOTALS, AIRPORT_FARES, VEHICLES, TRUE_NORTH_HOURLY } from "./_rates.mjs";

const store = new AsyncLocalStorage();
let open = 0;
let warned = false;

export function deepFreeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const item of Object.values(value)) deepFreeze(item);
    Object.freeze(value);
  }
  return value;
}

export const FACTORY = deepFreeze(structuredClone({ OWNER_FLATS, FLAT_KEEP, AIRPORT_TOTALS, AIRPORT_FARES, VEHICLES, TRUE_NORTH_HOURLY }));

export function withTables(tables, fn) {
  open += 1;
  let result;
  try {
    result = store.run(tables, fn);
  } catch (error) {
    open -= 1;
    throw error;
  }
  if (result && typeof result.then === "function") return Promise.resolve(result).finally(() => (open -= 1));
  open -= 1;
  return result;
}

export function tables() {
  const found = store.getStore();
  if (found) return found;
  if (open > 0) {
    if (process.env.PRICES_STRICT === "1") throw new Error("prices-no-context");
    if (!warned) {
      warned = true;
      console.error("prices-no-context");
    }
  }
  return FACTORY;
}
