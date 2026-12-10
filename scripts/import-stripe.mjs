import { fileURLToPath } from "node:url";
import { listSessions } from "../api/_stripe.mjs";
import { portalSettings } from "../api/_portal.mjs";
import { refundedNow } from "../api/_price-steps.mjs";
import { bookingRecord, recordBooking } from "../api/_portal-ingest.mjs";
import { nycToUtc, validDate } from "../api/_trip.mjs";

const PAGE = 100;
const MAX_PAGES = 2000;
const STRIPE_MS = 20000;
const FIRST_DAY = "2025-01-01";
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const KEY_SHAPE = /^(rk|sk)_(live|test)_\S{10,}$/;
const LIVE_KEY = /^(rk|sk)_live_/;
const RESTRICTED_KEY = /^rk_/;
const EXPAND = "data.payment_intent.latest_charge";
const USAGE = "Usage: node scripts/import-stripe.mjs [--since YYYY-MM-DD] [--until YYYY-MM-DD] [--write]";
const SHOWN = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
const COUNTS = ["seen", "paid", "ready", "refunded", "skip", "created", "saved", "rejected", "failed"];

const dayStart = (day) => Math.floor(nycToUtc(day, "00:00").getTime() / 1000);

export function parseArgs(argv) {
  const options = { write: false, since: FIRST_DAY, until: "" };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--write") options.write = true;
    else if (arg === "--dry-run") options.write = false;
    else if (arg === "--since" || arg === "--until") {
      const day = String(argv[++i] || "");
      if (!DAY.test(day) || !validDate(day)) throw new Error(`${arg} needs a date like 2025-01-01. ${USAGE}`);
      options[arg.slice(2)] = day;
    } else throw new Error(`Unknown option ${arg}. ${USAGE}`);
  }
  if (options.until && dayStart(options.until) <= dayStart(options.since)) throw new Error("--until must be after --since.");
  return options;
}

export function stripeQuery({ since, until }) {
  const query = { status: "complete", limit: String(PAGE), "expand[]": EXPAND, "created[gte]": String(dayStart(since)) };
  if (until) query["created[lt]"] = String(dayStart(until));
  return query;
}

function line(record, state) {
  const { booking, money } = record;
  const refunded = money.total_cents > 0 && money.refunded_cents >= money.total_cents;
  return [booking.ref, SHOWN.format(new Date(booking.pickup_at)), booking.service, refunded ? "refunded" : "paid", booking.livemode ? "" : "test", state].filter(Boolean).join("  ");
}

export async function importSessions({ list, record, since = FIRST_DAY, until = "", write = false, report = () => {} }) {
  const counts = Object.fromEntries(COUNTS.map((name) => [name, 0]));
  const query = stripeQuery({ since, until });
  let after = "";
  for (let page = 0; page < MAX_PAGES; page++) {
    const result = await list(after ? { ...query, starting_after: after } : query);
    const sessions = result && result.ok && result.body && Array.isArray(result.body.data) ? result.body.data : null;
    if (!sessions) {
      const hint = result && (result.status === 401 || result.status === 403) ? " Check that the key can read Checkout Sessions, PaymentIntents and Charges." : "";
      throw new Error(`Stripe answered ${result ? result.status : 0} while listing Checkout Sessions.${hint}`);
    }
    for (const session of sessions) {
      counts.seen += 1;
      if (!session || session.payment_status !== "paid") continue;
      counts.paid += 1;
      const mapped = bookingRecord(session);
      if (!mapped) {
        counts.skip += 1;
        continue;
      }
      counts.ready += 1;
      if (mapped.money.total_cents > 0 && mapped.money.refunded_cents >= mapped.money.total_cents) counts.refunded += 1;
      if (!write) {
        report(line(mapped, ""));
        continue;
      }
      const state = await record(session);
      counts[state] = (counts[state] || 0) + 1;
      report(line(mapped, state));
    }
    after = sessions.length ? String(sessions.at(-1).id || "") : "";
    if (result.body.has_more !== true || !after) return counts;
  }
  throw new Error("Too many pages. Run again with a shorter --since and --until range.");
}

export async function main(argv, env = process.env, out = console) {
  const options = parseArgs(argv);
  const key = String(env.STRIPE_SECRET_KEY || "").trim();
  if (!KEY_SHAPE.test(key) || (LIVE_KEY.test(key) && !RESTRICTED_KEY.test(key))) throw new Error("Set STRIPE_SECRET_KEY to a restricted key that can read Checkout Sessions, PaymentIntents and Charges.");
  const settings = portalSettings(env);
  if (options.write && (settings.off || settings.bad)) throw new Error("Set SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY and SUPABASE_SECRET_KEY to save bookings.");
  const counts = await importSessions({
    ...options,
    list: (query) => listSessions(query, key, STRIPE_MS),
    record: async (session) => {
      const charge = session.payment_intent && typeof session.payment_intent === "object" ? session.payment_intent.latest_charge : null;
      const counted = charge && Number.isInteger(charge.amount) && Number.isInteger(charge.amount_refunded) && charge.amount_refunded > 0 ? await refundedNow({ ...charge, payment_intent: session.payment_intent.id }, key, settings) : undefined;
      if (counted === null) return "failed";
      return recordBooking(session, { source: "import", settings, ...(counted && { refundedCents: counted.cents, changeCents: counted.change }) });
    },
    report: (text) => out.log(text),
  });
  const range = options.until ? `${options.since} to before ${options.until}` : `since ${options.since}`;
  out.log(options.write ? `Import done, ${range}.` : `Dry run, ${range}. Nothing was saved. Add --write to save.`);
  out.log(JSON.stringify(counts));
  return options.write && (counts.failed || counts.rejected) ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error(error.message);
      process.exitCode = 1;
    },
  );
}
