import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const TEMPLATE_FILE = join(ROOT, "api", "_rates-template.mjs");
export const templateModule = (html) => `export const TEMPLATE = ${JSON.stringify(html)};\n`;

export function writeTemplate() {
  const body = templateModule(readFileSync(join(ROOT, "rates.html"), "utf8"));
  writeFileSync(TEMPLATE_FILE, body);
  return body.length;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(`api/_rates-template.mjs ${writeTemplate()} bytes`);
