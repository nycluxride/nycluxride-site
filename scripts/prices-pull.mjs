import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { checkBook, fillBook, FACTORY_BOOK } from "../api/_prices.mjs";
import { copyPages } from "./prices-copy.mjs";

export const ORIGIN = "https://www.nycluxride.com";
export const SNAPSHOT_FILE = new URL("../api/_prices-snapshot.mjs", import.meta.url);
export const snapshotModule = (data) => `export const SNAPSHOT = ${JSON.stringify(data)};\n`;
const PULL_MS = 10000;

export async function pull({ origin = ORIGIN, file = SNAPSHOT_FILE } = {}) {
  let response;
  try {
    response = await fetch(`${origin}/api/rates-page?book=1`, { headers: { Accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(PULL_MS) });
  } catch {
    return { ok: false, message: "prices snapshot not pulled: no answer from the site" };
  }
  if (response.status === 404) return { ok: true, kept: true, message: "prices snapshot kept" };
  if (!response.ok) return { ok: false, message: `prices snapshot not pulled: the site answered ${response.status}` };
  let body = null;
  try {
    body = await response.json();
  } catch {
    return { ok: false, message: "prices snapshot not pulled: the answer is not JSON" };
  }
  if (body && ["defaults", "database"].includes(body.source) && body.version === 0) return { ok: true, kept: true, message: "prices snapshot kept" };
  if (!body || body.source !== "database") return { ok: false, message: `prices snapshot not pulled: the site served ${body && typeof body.source === "string" ? body.source : "no"} prices, not the database` };
  const book = fillBook(body.book);
  if (!Number.isInteger(body.version) || body.version < 0 || checkBook(book).length) return { ok: false, message: "prices snapshot not pulled: the price book is not valid" };
  writeFileSync(file, snapshotModule({ version: body.version, book }));
  return { ok: true, version: body.version, message: `prices snapshot written, version ${body.version}` };
}

export function snapshotBook(file = SNAPSHOT_FILE) {
  const data = JSON.parse(readFileSync(file, "utf8").replace(/^export const SNAPSHOT = /, "").replace(/;\n$/, ""));
  return data.book === null ? FACTORY_BOOK : fillBook(data.book);
}

export async function release({ origin = ORIGIN, file = SNAPSHOT_FILE, root } = {}) {
  const result = await pull({ origin, file });
  if (!result.ok) return result;
  const copied = copyPages(snapshotBook(file), root ? { root } : {});
  return { ...result, ok: copied.ok, message: `${result.message}. ${copied.message}` };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await pull({ origin: process.argv[2] || ORIGIN });
  const checked = result.ok ? copyPages(snapshotBook(), { write: false }) : { ok: false, message: "" };
  console.log(result.ok ? `${result.message}. ${checked.ok ? "page prices are written at the build" : checked.message}` : result.message);
  process.exit(checked.ok ? 0 : 1);
}
