import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { checkBook, fillBook } from "../api/_prices.mjs";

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

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = await pull({ origin: process.argv[2] || ORIGIN });
  console.log(result.message);
  process.exit(result.ok ? 0 : 1);
}
