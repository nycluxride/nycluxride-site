import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(new URL(import.meta.url))), "..");
const SRC = readFileSync(join(ROOT, "portal", "portal.js"), "utf8");
const start = SRC.indexOf("const BACKUP_HOST");
const end = SRC.indexOf("function linkSheet");
const backupLink = new Function(`${SRC.slice(start, end)}; return backupLink;`)();
const waUrl = (number, message) => `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
const GUEST = "3a259f24-180f-45f8-ad68-e90fe967262b";
const link = (host) => `https://${host}/portal/ride#g=${GUEST}`;
const message = (url) => `Dispatch & Booking trip 12345678\nPickup Dec 12, 5:30 PM\nOpen ${url}`;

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

test("the link sheet builds the backup link from the driver link and shows it as its own step", () => {
  assert.ok(start > 0 && end > start);
  assert.match(SRC, /const backup = backupLink\(result\);/);
  assert.match(SRC, /backup \? step\(3, "If the link does not open on the driver's phone",/);
  assert.match(SRC, /"Send backup link on WhatsApp"/);
  assert.match(SRC, /"Copy backup link message"/);
});

test("a dispatchbooking.com link gets a www.nycluxride.com backup for the same ride, in the copied message and the WhatsApp text", () => {
  for (const host of ["dispatchbooking.com", "www.dispatchbooking.com"]) {
    const url = link(host);
    const backup = backupLink({ url, message: message(url), whatsapp: waUrl("15551234567", message(url)) });
    assert.equal(backup.url, link("www.nycluxride.com"));
    assert.equal(backup.message, message(link("www.nycluxride.com")));
    assert.equal(decodeURIComponent(backup.whatsapp.split("text=")[1]), message(link("www.nycluxride.com")));
    assert.ok(!backup.message.includes("dispatchbooking.com") && !backup.whatsapp.includes("dispatchbooking.com"));
  }
});

test("no backup when the link is already on www.nycluxride.com or is not a driver link", () => {
  assert.equal(backupLink({ url: link("www.nycluxride.com"), message: "m", whatsapp: "" }), null);
  assert.equal(backupLink({ url: "", message: "m", whatsapp: "" }), null);
  assert.equal(backupLink({ url: "https://dispatchbooking.com.evil.test/portal/ride#g=x", message: "m", whatsapp: "" }), null);
});

test("without a WhatsApp number, or when the WhatsApp text does not carry the link, the backup offers the copy button only", () => {
  const url = link("dispatchbooking.com");
  assert.equal(backupLink({ url, message: message(url), whatsapp: "" }).whatsapp, "");
  assert.equal(backupLink({ url, message: message(url), whatsapp: "https://wa.me/15551234567?text=hello" }).whatsapp, "");
});

if (failures) {
  console.error(`\n${failures} backup-link test(s) failed`);
  process.exit(1);
}
console.log("\nAll backup-link tests passed");
process.exit(0);
