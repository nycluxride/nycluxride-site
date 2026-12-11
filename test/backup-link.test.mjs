import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const SRC = readFileSync(join(ROOT, "portal", "portal.js"), "utf8");
const API = readFileSync(join(ROOT, "api", "portal.mjs"), "utf8");

let failures = 0;
function test(name, fn) {
  try {
    fn();
    process.stdout.write(`  ok   ${name}\n`);
  } catch (err) {
    failures++;
    process.stderr.write(`  FAIL ${name}\n       ${String(err.stack || err.message).split("\n").slice(0, 8).join("\n       ")}\n`);
  }
}

test("the link sheet shows the backup link the server sends as its own third step, and only when it is there", () => {
  assert.match(SRC, /const backup = result\.backup \|\| null;/);
  assert.match(SRC, /backup \? step\(3, "If the link does not open on the driver's phone",/);
  assert.match(SRC, /backup\.whatsapp \? wa\(backup\.whatsapp, "Send backup link on WhatsApp"\) : null/);
  assert.match(SRC, /copyButton\("Copy backup link message", backup\.message,/);
});

test("the portal script names no site address, the server builds the backup link from SITE", () => {
  assert.doesNotMatch(SRC, /dispatchbooking|https?:\/\/www\.nycluxride\.com/i);
  assert.match(API, /const backupUrl = `\$\{SITE\}\/portal\/ride#g=\$\{link\.guest_id\}`;/);
  assert.match(API, /\.\.\.\(driverLink && \{ backup: \{ url: backupUrl, message: backupMessage, whatsapp: waUrl\(wa, backupMessage\) \} \}\)/);
});

if (failures) {
  console.error(`\n${failures} backup-link test(s) failed`);
  process.exit(1);
}
console.log("\nAll backup-link tests passed");
process.exit(0);
