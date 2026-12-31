import assert from "node:assert/strict";
import { mountDataFast, trackDataFast } from "../apps/web/src/lib/public-datafast.ts";

// Run in an isolated Bun process. All network traffic is intercepted before mounting.
const origin = "https://agentestimate.vercel.app";
const firstGoal = "agenteta_plugin_install_clicked";
const requests = [];
globalThis.fetch = async (url, options) => {
  requests.push({ url, options, event: JSON.parse(options.body) });
  return new Response("{}");
};
const ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36";
const nav = { userAgent: ua, language: "en-SG", webdriver: false };
Object.defineProperty(globalThis, "navigator", { value: nav, configurable: true });
globalThis.window = { navigator: nav, location: { href: origin + "/?token=secret#private" } };
window.self = window.top = window.parent = window;
globalThis.document = { cookie: "", referrer: "https://private.invalid/path?secret=1" };
globalThis.sessionStorage = { getItem: () => null, setItem: () => {} };
let consent = false;
mountDataFast(false, () => true);
trackDataFast(firstGoal);
mountDataFast(true, () => consent);
assert.equal(requests.length, 0);
consent = true;
const stop = mountDataFast(true, () => consent);
trackDataFast(firstGoal);
assert.equal(requests.length, 2);
assert.equal(requests[0].event.type, "pageview");
assert.equal(requests[1].event.extraData.eventName, firstGoal);
assert.equal(requests[0].event.sessionId, requests[1].event.sessionId);
for (const { event, options } of requests) {
  assert.equal(event.href, origin + "/");
  assert.equal(event.cookieless, true);
  assert.equal(event.referrer, null);
  assert.equal(options.referrerPolicy, "no-referrer");
  assert.equal(options.credentials, "omit");
  assert.doesNotMatch(options.body, /secret|private/);
}
trackDataFast("unknown-event");
consent = false;
trackDataFast(firstGoal);
consent = true;
for (const change of [{ globalPrivacyControl: true }, { doNotTrack: "1" }, { webdriver: true }, { userAgent: "GPTBot/1.2" }, { userAgent: "HeadlessChrome/124" }]) {
  const prior = { ...nav };
  Object.assign(nav, change);
  trackDataFast(firstGoal);
  for (const key of Object.keys(change)) delete nav[key];
  Object.assign(nav, prior);
}
for (const href of [origin + "/private/secret", origin + "/?owner_preview=1", "https://unrelated.invalid/"]) {
  window.location.href = href;
  trackDataFast(firstGoal);
}
stop();
window.location.href = origin + "/";
trackDataFast(firstGoal);
assert.equal(requests.length, 2);
console.log("Passed public browser SDK checks for agentestimate");

// Browser SDK guard regressions; no production requests are made.
window.location.href = origin + "/";
consent = true;
let ignoredValue = null;
globalThis.localStorage = { getItem: () => ignoredValue };
document.cookie = "";
const guardBase = requests.length;
for (const agent of [
  "Mozilla/5.0 (compatible; PetalBot; +https://webmaster.petalsearch.com/site/petalbot)",
  "PetalBot/1.0", "Bytespider", "Googlebot/2.1", "Google-InspectionTool/1.0",
  "AhrefsBot/7.0", "SemrushBot/7", "Slackbot-LinkExpanding 1.0", "facebookexternalhit/1.1",
  "Twitterbot/1.0", "LinkedInBot/1.0", "Discordbot/2.0", "TelegramBot/1.0",
]) {
  nav.userAgent = agent;
  mountDataFast(true, () => consent);
  trackDataFast(firstGoal);
  assert.equal(requests.length, guardBase, agent);
}
nav.userAgent = ua;
for (const source of ["cookie", "localStorage"]) {
  document.cookie = source === "cookie" ? "other=1; datafast_ignore=true" : "";
  ignoredValue = source === "localStorage" ? "true" : null;
  mountDataFast(true, () => consent);
  trackDataFast(firstGoal);
  assert.equal(requests.length, guardBase, source);
}
document.cookie = "";
ignoredValue = null;
for (const owner of [nav, window]) {
  owner.doNotTrack = " YES ";
  mountDataFast(true, () => consent);
  trackDataFast(firstGoal);
  delete owner.doNotTrack;
  assert.equal(requests.length, guardBase, "legacy DNT");
}
for (const agent of [ua, ua + " [FBAN/FBIOS;FBAV/500.0;FBBV/1234]", "Mozilla/5.0 ProductPetalBotReader/1.0"]) {
  nav.userAgent = agent;
  document.cookie = "datafast_ignore=false; other_datafast_ignore=true";
  ignoredValue = "false";
  mountDataFast(true, () => consent);
  const before = requests.length;
  trackDataFast(firstGoal);
  assert.equal(requests.length, before + 1, agent);
}
globalThis.localStorage = { getItem() { throw new Error("storage unavailable"); } };
document.cookie = "datafast_ignore=true";
const beforeCookieVeto = requests.length;
mountDataFast(true, () => consent);
trackDataFast(firstGoal);
assert.equal(requests.length, beforeCookieVeto);
console.log("Passed bounded agents, Singapore/Facebook people, owner opt-out and legacy DNT guards");
