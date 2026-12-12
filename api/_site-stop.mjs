import { createHash } from "node:crypto";
import { mailSettings, textOf, htmlOf } from "./_mail.mjs";
import { buildMessage, smtpSend, addressOk } from "./_smtp.mjs";
import { isUuid } from "./_portal.mjs";

const TOKEN = /^[A-Za-z0-9_-]{20,200}$/;
const PROJECT = /^prj_[A-Za-z0-9]{8,64}$/;
const TEAM = /^team_[A-Za-z0-9]{8,64}$/;
const VERCEL = "https://api.vercel.com";
const PAUSE_MS = 8000;
const MAIL_MS = 8000;
const TRIES = 3;
const WINDOW_MS = 600000;
const MAX_PEOPLE = 100;
const tries = new Map();

export const STOP_WORD = "STOP";
export const RESUME = "To turn it back on, go to vercel.com, open nycluxride-site, then Settings, General, Resume Project.";
const SUBJECT = "The website is going offline now";
const FAILED = "STOP did not take the website offline";
const WHEN = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });

const text = (value) => String(value ?? "").trim();

export function stopUsers(env = process.env) {
  const users = text(env.SITE_STOP_USERS).split(",").map((entry) => text(entry).toLowerCase());
  return users.every((entry) => isUuid(entry) || addressOk(entry)) ? users : null;
}

export function stopSettings(env = process.env) {
  const token = text(env.VERCEL_STOP_TOKEN);
  const project = text(env.VERCEL_STOP_PROJECT);
  const team = text(env.VERCEL_STOP_TEAM);
  const users = stopUsers(env);
  if (!TOKEN.test(token) || !PROJECT.test(project) || !TEAM.test(team) || !users) return null;
  return { token, project, team, users };
}

const emailOf = (person) => (person && typeof person.email === "string" ? person.email.trim().toLowerCase() : "");

export const listed = (users, person) => Boolean(users && person && ((isUuid(person.id) && users.includes(person.id)) || (addressOk(emailOf(person)) && users.includes(emailOf(person)))));

export const mayStop = (stop, person, role) => Boolean(stop && role === "owner" && listed(stop.users, person));

export function stopTry(id, now = Date.now()) {
  const recent = (tries.get(id) || []).filter((at) => at > now - WINDOW_MS);
  tries.delete(id);
  const ok = recent.length < TRIES;
  if (ok) recent.push(now);
  tries.set(id, recent);
  if (tries.size > MAX_PEOPLE) tries.delete(tries.keys().next().value);
  return ok;
}

export function stopLetter(name, at, result = "paused") {
  const paused = result === "paused";
  const subject = paused ? SUBJECT : FAILED;
  const said = paused
    ? [{ p: "The website, online booking and the Dispatch Portal stop within a few minutes. Riders cannot book until you turn it back on." }, { p: RESUME }, { p: "If this was not you, turn the site back on and change your portal password." }]
    : [{ p: "Vercel did not take the website offline. The website, online booking and the Dispatch Portal are still on." }, { p: "Try STOP again in a minute." }, { p: "If this was not you, change your portal password." }];
  const blocks = [{ h1: subject }, { rows: [["Who", name], ["When", WHEN.format(new Date(at))]] }, ...said, { footer: true }];
  return { subject, text: textOf(blocks), html: htmlOf(subject, blocks) };
}

export async function mailStop(address, name, at, outcome) {
  const settings = mailSettings();
  if (settings.off || settings.bad || !addressOk(address)) return "off";
  const letter = stopLetter(name, at, outcome);
  const id = `site-stop.${createHash("sha256").update(`${address} ${at}`).digest("hex").slice(0, 32)}`;
  try {
    const data = buildMessage({ from: settings.from, to: [{ name: "", address }], replyTo: null, ...letter, id });
    const [result] = await smtpSend(settings, [{ from: settings.from.address, to: [address], data }], MAIL_MS);
    return result.ok ? "sent" : "failed";
  } catch {
    return "failed";
  }
}

export async function pauseSite(stop, ms = PAUSE_MS) {
  const url = `${VERCEL}/v1/projects/${encodeURIComponent(stop.project)}/pause?teamId=${encodeURIComponent(stop.team)}`;
  try {
    const res = await fetch(url, { method: "POST", headers: { Authorization: `Bearer ${stop.token}`, Accept: "application/json" }, redirect: "error", signal: AbortSignal.timeout(ms) });
    await res.arrayBuffer().catch(() => null);
    return res.ok ? "paused" : `refused-${res.status}`;
  } catch {
    return "no-answer";
  }
}
