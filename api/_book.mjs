import { AsyncLocalStorage } from "node:async_hooks";
import {
  OWNER_FLATS, FLAT_KEEP, AIRPORT_TOTALS, AIRPORT_FARES, VEHICLES, TRUE_NORTH_HOURLY, DISTANCE_RATES, LONG_RATES, ALL_IN_RATES, CARD_RATES, AIRPORT_PAIRS, ROUTE_CAPS, FIELD_TOTALS,
  CHILD_SEAT_CENTS, SMALL_DOG_CENTS, LARGE_DOG_CENTS, STOP_FEE_CENTS, MEET_AND_GREET, MEET_AND_GREET_SPRINTER, TRUE_NORTH_LESS_CENTS, HOURLY_CREDIT_CENTS, ALL_IN_HAMPTONS_FACTOR, HAMPTONS_FACTOR, FEE_PERCENT, NY_NJ_CENTS, WAIT_CENTS_PER_MINUTE,
} from "./_rates.mjs";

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

export const FACTORY = deepFreeze(structuredClone({
  OWNER_FLATS, FLAT_KEEP, AIRPORT_TOTALS, AIRPORT_FARES, VEHICLES, TRUE_NORTH_HOURLY, DISTANCE_RATES, LONG_RATES, ALL_IN_RATES, CARD_RATES, AIRPORT_PAIRS, ROUTE_CAPS, FIELD_TOTALS,
  EXTRAS: { seat: CHILD_SEAT_CENTS, "dog-small": SMALL_DOG_CENTS, "dog-large": LARGE_DOG_CENTS, stop: STOP_FEE_CENTS, meet: MEET_AND_GREET, "meet-sprinter": MEET_AND_GREET_SPRINTER },
  NORTH: { on: true, less: TRUE_NORTH_LESS_CENTS, credit: HOURLY_CREDIT_CENTS },
  HAMPTONS: { allIn: ALL_IN_HAMPTONS_FACTOR, long: HAMPTONS_FACTOR },
  FEE_PERCENT,
  DISTANCE_SCALE: {},
  ALL_IN_SCALE: {},
  ZONE_FLATS: {},
  LOW_FARES: {},
  NY_NJ: NY_NJ_CENTS,
  WAIT: WAIT_CENTS_PER_MINUTE,
  HPN_OUT: false,
  AIR_LOW: {},
}));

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
