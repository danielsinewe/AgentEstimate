import assert from "node:assert/strict";
import { mountDataFast, trackDataFast, setDataFastAnonymousContext } from "../apps/web/src/lib/public-datafast.ts";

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
setDataFastAnonymousContext(true);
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
// Dedicated crawler declarations, independent of the production expression.
const addedAgents = [
  "GeedoShopProductFinder", "GeedoProductFinder", "Epochal-Search", "ibou-search",
  "MJ12bot", "Baiduspider-render", "SemrushBot-BA", "Barkrowler", "BraveSearchBot",
  "Stripebot", "BingPreview", "MojeekBot", "deSearchBot", "RiverBot", "KyprosaBot",
  "SeznamBot", "SERankingBacklinksBot", "Qwantbot", "HaloBot", "WebXtrendBot",
  "DotBot", "ISONSearchBot", "FeedFetcher-Google", "Pinterestbot", "ZoominfoBot",
  "KamataBot", "StackScopeBot", "Coccocbot-web", "AprycoBot", "BufferLinkPreviewBot",
  "HarkBot", "AIWebIndex",
];
for (const agent of [
  "Mozilla/5.0 (compatible; PetalBot; +https://webmaster.petalsearch.com/site/petalbot)",
  "PetalBot/1.0", "Bytespider", "Googlebot/2.1", "Google-InspectionTool/1.0",
  "AhrefsBot/7.0", "SemrushBot/7", "Slackbot-LinkExpanding 1.0", "facebookexternalhit/1.1",
  "Twitterbot/1.0", "LinkedInBot/1.0", "Discordbot/2.0", "TelegramBot/1.0",
  ...["ChatGPT-User", "Claude-User", "Perplexity-User", "OAI-SearchBot",
    "Chrome-Lighthouse", "AhrefsSiteAudit", "meta-webindexer", "Googlebot-Image",
    "ReflectionBot"].map((name) => `${ua} (compatible; ${name}/1.0)`),
  ...addedAgents.flatMap((name) => [
    name,
    `${name}/1.0`,
    `${name} 1.0`,
    `Mozilla/5.0 (compatible; ${name}/1.0)`,
    `${ua} (compatible; ${name}/1.0)`,
    `${ua},${name.toUpperCase()}/1.0`,
  ]),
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
for (const agent of [
  ua, ua + " [FBAN/FBIOS;FBAV/500.0;FBBV/1234]", "Mozilla/5.0 ProductPetalBotReader/1.0",
  ...["ChatGPT", "Gemini", "Claude", "Perplexity", "Copilot", "Grok", "Mistral",
    "OpenAI", "Anthropic", "DeepSeek", "Kimi", "Qwen"].map((name) => `${ua} ${name}/1.0`),
  "Mozilla/5.0 (Linux; Android 15; Pixel 9; wv) AppleWebKit/537.36 Version/4.0 Chrome/145.0.0.0 Mobile Safari/537.36 Claude/1.0",
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1 Copilot/1.0",
  ...["NotGPTBot", "GPTBotanical", "PetalBotanical", "Meta-WebIndexerReader",
    "Chrome-LighthouseTheme", "Other-GPTBot", "GPTBot_Reader"].map((name) => `${ua} ${name}/1.0`),
  ...["Bravebot", "Google-Lens", "Dataprovider.com", "WoxaSearch", "Geedo",
    "Epochal", "ibou", "Brave", "Stripe", "Bing", "Mojeek", "Qwant", "Pinterest",
    "Zoominfo", "Buffer"].map((name) => `${ua} ${name}/1.0`),
  ...addedAgents.flatMap((name) => [
    `Not${name}`, `${name}Reader`, `${name}-Reader`, `${name}_Reader`,
    `Other-${name}`, `Other_${name}`,
  ]).map((name) => `${ua} ${name}/1.0`),
]) {
  nav.userAgent = agent;
  document.cookie = "datafast_ignore=false; other_datafast_ignore=true";
  ignoredValue = "false";
  consent = false;
  const beforeChoice = requests.length;
  mountDataFast(true, () => consent);
  trackDataFast(firstGoal);
  assert.equal(requests.length, beforeChoice, "no grant: " + agent);
  consent = true;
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
console.log("Passed named agents and audits, Singapore/mobile/AI browser fixtures, owner opt-out and legacy DNT guards");

// A failed withdrawal cannot revive a stale grant in another module/tab or reload.
const consentKey = "agentestimate-datafast-consent-v1";
const denialCookie = "__Host-agentestimate-datafast-denied";
const { datafastChoice, chooseDataFastConsent } = await import("../apps/web/src/lib/public-datafast.ts");
const jar = new Map();
const cookieWrites = [];
Object.defineProperty(document, "cookie", {
  configurable: true,
  get: () => Array.from(jar, ([key, value]) => key + "=" + value).join("; "),
  set(value) {
    cookieWrites.push(value);
    const pair = value.split(";", 1)[0];
    const at = pair.indexOf("=");
    if (/Max-Age=0(?:;|$)/.test(value)) jar.delete(pair.slice(0, at));
    else jar.set(pair.slice(0, at), pair.slice(at + 1));
  },
});
const saved = new Map([["other-vendor-choice", "declined"]]);
let writesFail = false;
let removalsFail = false;
let removalAttempts = 0;
globalThis.localStorage = {
  getItem(key) { return saved.get(key) ?? null; },
  setItem(key, value) { if (writesFail) throw new Error("write denied"); saved.set(key, value); },
  removeItem(key) { removalAttempts++; if (removalsFail) throw new Error("remove denied"); saved.delete(key); },
};
nav.userAgent = ua;
assert.equal(chooseDataFastConsent(true), "granted");
const staleGrant = saved.get(consentKey);
const granted = JSON.parse(staleGrant);
assert.ok(granted.expiresAt > Date.now() && granted.expiresAt <= Date.now() + 30 * 86400000);
mountDataFast(true, () => datafastChoice() === "granted");
const beforeWithdrawal = requests.length;
writesFail = removalsFail = true;
assert.equal(chooseDataFastConsent(false), "denied");
assert.ok(removalAttempts > 0);
assert.equal(saved.get(consentKey), staleGrant);
assert.equal(jar.get(denialCookie), "1");
assert.ok(cookieWrites.some((value) => value === denialCookie + "=1; Max-Age=2678400; Path=/; Secure; SameSite=Lax"));
trackDataFast(firstGoal);
assert.equal(requests.length, beforeWithdrawal);
const reloaded = await import("../apps/web/src/lib/public-datafast.ts?withdrawal-reload=1");
reloaded.setDataFastAnonymousContext(true);
assert.notEqual(reloaded.datafastChoice, datafastChoice);
assert.equal(reloaded.datafastChoice(), "denied");
assert.equal(reloaded.chooseDataFastConsent(true), "denied");
assert.equal(jar.get(denialCookie), "1");
writesFail = removalsFail = false;
assert.equal(reloaded.chooseDataFastConsent(true), "granted");
assert.equal(jar.has(denialCookie), false);
assert.equal(saved.get("other-vendor-choice"), "declined");
// A successful persisted choice permits only the new instance; the old memory veto is safe.
reloaded.mountDataFast(true, () => reloaded.datafastChoice() === "granted");
const beforeRegrant = requests.length;
reloaded.trackDataFast(firstGoal);
assert.equal(requests.length, beforeRegrant + 1);
// Only the updated, explicitly accepted disclosure permits the demo link goal.
const demoGoal = "agenteta_demo_clicked";
const legacyGrant = saved.get(consentKey);
const legacyExpiry = JSON.parse(legacyGrant).expiresAt;
let beforeDemo = requests.length;
reloaded.trackDataFast(demoGoal);
assert.equal(requests.length, beforeDemo, "legacy grants keep installation scope only");
assert.equal(saved.get(consentKey), legacyGrant, "tracking never rewrites old choices");
assert.equal(reloaded.chooseDataFastConsent(true, true), "granted");
assert.equal(JSON.parse(saved.get(consentKey)).expiresAt, legacyExpiry, "scope upgrade preserves expiry");
assert.equal(saved.get("other-vendor-choice"), "declined");
reloaded.trackDataFast(demoGoal);
assert.equal(requests.length, beforeDemo + 1);
assert.deepEqual(requests.at(-1).event.extraData, { eventName: demoGoal });
assert.equal(requests.at(-1).event.href, origin + "/");
assert.doesNotMatch(requests.at(-1).options.body, /#demo|secret|private/);
beforeDemo = requests.length;
for (const href of [origin + "/overview", origin + "/?owner_preview=1", "https://unrelated.invalid/"]) {
  window.location.href = href;
  reloaded.trackDataFast(demoGoal);
}
window.location.href = origin + "/";
for (const change of [{ globalPrivacyControl: true }, { doNotTrack: "1" }, { userAgent: "GPTBot/1.2" }]) {
  const prior = { ...nav };
  Object.assign(nav, change);
  reloaded.trackDataFast(demoGoal);
  for (const key of Object.keys(change)) delete nav[key];
  Object.assign(nav, prior);
}
jar.set("datafast_ignore", "true");
reloaded.trackDataFast(demoGoal);
jar.delete("datafast_ignore");
assert.equal(requests.length, beforeDemo, "current path and privacy vetoes remain effective");
assert.equal(reloaded.chooseDataFastConsent(false), "denied");
reloaded.trackDataFast(demoGoal);
assert.equal(requests.length, beforeDemo, "withdrawal blocks the new goal at send time");
assert.equal(reloaded.chooseDataFastConsent(true, true), "granted");
const scopedGrant = saved.get(consentKey);
saved.set(consentKey, JSON.stringify({ allowed: true, expiresAt: Date.now() - 1, demoClickAllowed: true }));
reloaded.trackDataFast(demoGoal);
assert.equal(requests.length, beforeDemo, "expired scope cannot send");
saved.set(consentKey, scopedGrant);
reloaded.trackDataFast(demoGoal);
assert.equal(requests.length, beforeDemo + 1, "explicit regrant restores the new scope");
console.log("Passed demo-link scope, unchanged legacy choices, expiry, withdrawal and send-time vetoes");
// Only a fresh independent disclosure grants the exact published portfolio link.
const portfolioPage = origin + "/?utm_source=daniel_portfolio&utm_medium=referral&utm_campaign=launch_2026_11&utm_content=agenteta_forecast_review_guide";
const portfolioSource = portfolioPage + "#demo";
window.location.href = portfolioSource;
let clock = Date.now();
const realNow = Date.now;
Date.now = () => clock;
function pageview(expected) {
  clock += 2000;
  const before = requests.length;
  reloaded.mountDataFast(true, () => reloaded.datafastChoice() === "granted");
  assert.equal(requests.length, before + 1, "one genuine pageview");
  assert.equal(requests.at(-1).event.href, expected);
  assert.equal(requests.at(-1).event.referrer, null);
  assert.equal(requests.at(-1).event.type, "pageview");
}
const oldChoice = saved.get(consentKey);
pageview(origin + "/");
assert.equal(saved.get(consentKey), oldChoice, "visits never upgrade consent");
const expiry = JSON.parse(oldChoice).expiresAt;
assert.equal(reloaded.chooseDataFastConsent(true, false, true), "granted");
assert.equal(JSON.parse(saved.get(consentKey)).expiresAt, expiry);
assert.equal(JSON.parse(saved.get(consentKey)).demoClickAllowed, undefined);
pageview(portfolioPage);
const beforeUnacceptedDemo = requests.length;
reloaded.trackDataFast(demoGoal);
assert.equal(requests.length, beforeUnacceptedDemo, "portfolio permission cannot grant demo goal");
reloaded.trackDataFast(firstGoal);
assert.equal(requests.at(-1).event.href, origin + "/", "installation goal remains canonical");
assert.deepEqual(requests.at(-1).event.extraData, { eventName: firstGoal });
assert.equal(reloaded.chooseDataFastConsent(true, true, true), "granted");
reloaded.trackDataFast(demoGoal);
assert.equal(requests.at(-1).event.href, origin + "/", "demo goal remains canonical");
const fixedGrant = saved.get(consentKey);
for (const href of [
  portfolioPage, portfolioPage + "#other", portfolioSource + "extra",
  portfolioPage + "&extra=secret#demo", portfolioPage + "&utm_source=daniel_portfolio#demo",
  origin + "/?utm_medium=referral&utm_source=daniel_portfolio&utm_campaign=launch_2026_11&utm_content=agenteta_forecast_review_guide#demo",
  portfolioSource.replace("daniel_portfolio", "Daniel_portfolio"),
  portfolioSource.replace("daniel_portfolio", "%64aniel_portfolio"),
  origin + "/?email=private@example.invalid#demo",
  origin + "/",
]) {
  window.location.href = href;
  pageview(origin + "/");
  assert.equal(saved.get(consentKey), fixedGrant, "rejected source never mutates grant");
}
window.location.href = portfolioSource;
for (const record of [
  { allowed: true, expiresAt: expiry, demoClickAllowed: true },
  { allowed: true, expiresAt: expiry, returningVisits: true, portfolioNotice: true },
  { allowed: true, expiresAt: expiry, portfolioNotice: 2 },
]) {
  saved.set(consentKey, JSON.stringify(record));
  pageview(origin + "/");
}
saved.set(consentKey, fixedGrant);
assert.equal(reloaded.chooseDataFastConsent(true, true), "granted");
assert.equal(JSON.parse(saved.get(consentKey)).portfolioNotice, undefined, "ordinary renewal cannot spread an old marker");
pageview(origin + "/");
assert.equal(reloaded.chooseDataFastConsent(true, true, true), "granted");
pageview(portfolioPage);
const beforePrivacy = requests.length;
for (const change of [{ globalPrivacyControl: true }, { doNotTrack: "1" }, { userAgent: "GPTBot/1.2" }]) {
  const prior = { ...nav };
  Object.assign(nav, change);
  reloaded.mountDataFast(true, () => reloaded.datafastChoice() === "granted");
  for (const key of Object.keys(change)) delete nav[key];
  Object.assign(nav, prior);
}
for (const href of [portfolioSource.replace(origin, "https://unrelated.invalid"), portfolioSource.replace("/?", "/overview?"), portfolioSource.replace("/?", "/ahrefs-public?"), portfolioPage + "&owner_preview=1#demo"]) {
  window.location.href = href;
  reloaded.mountDataFast(true, () => reloaded.datafastChoice() === "granted");
}
window.location.href = portfolioSource;
reloaded.setDataFastAnonymousContext(false);
reloaded.mountDataFast(true, () => reloaded.datafastChoice() === "granted");
reloaded.setDataFastAnonymousContext(true);
assert.equal(requests.length, beforePrivacy);
const accepted = saved.get(consentKey);
// Revalidate after the caller permission callback immediately before dispatch.
let permissionChecks = 0;
clock += 2000;
reloaded.mountDataFast(true, () => {
  if (++permissionChecks === 2) window.location.href = origin + "/overview";
  return true;
});
assert.equal(requests.length, beforePrivacy, "live private navigation vetoes dispatch");
window.location.href = portfolioSource;
clock += 2000;
permissionChecks = 0;
reloaded.mountDataFast(true, () => {
  if (++permissionChecks === 2)
    saved.set(consentKey, JSON.stringify({ allowed: true, expiresAt: JSON.parse(accepted).expiresAt }));
  return true;
});
assert.equal(requests.length, beforePrivacy + 1);
assert.equal(requests.at(-1).event.href, origin + "/", "dispatch rejects a withdrawn referral scope without losing the visit");
saved.set(consentKey, accepted);
const beforeExpiry = requests.length;
saved.set(consentKey, JSON.stringify({ ...JSON.parse(accepted), expiresAt: clock - 1 }));
reloaded.mountDataFast(true, () => reloaded.datafastChoice() === "granted");
assert.equal(requests.length, beforeExpiry, "expired grant cannot send attribution");
saved.set(consentKey, accepted);
assert.equal(reloaded.chooseDataFastConsent(false), "denied");
reloaded.mountDataFast(true, () => reloaded.datafastChoice() === "granted");
assert.equal(requests.length, beforeExpiry, "withdrawal blocks attribution");
assert.equal(reloaded.chooseDataFastConsent(true), "granted");
writesFail = true;
assert.equal(reloaded.chooseDataFastConsent(true, true, true), "granted");
writesFail = false;
pageview(origin + "/");
assert.equal(JSON.parse(saved.get(consentKey)).portfolioNotice, undefined, "failed upgrade cannot grant attribution");
Date.now = realNow;
console.log("Passed exact portfolio referral, independent notice, canonical goals, rejection, privacy, expiry and failed persistence");

// Both stores unavailable: never turn a failed new Allow into permission.
const beforeUnavailableStores = requests.length;
saved.delete(consentKey);
writesFail = true;
Object.defineProperty(document, "cookie", { configurable: true, get() { throw new Error("cookies unavailable"); }, set() { throw new Error("cookies unavailable"); } });
assert.notEqual(reloaded.chooseDataFastConsent(true), "granted");
reloaded.trackDataFast(firstGoal);
assert.equal(requests.length, beforeUnavailableStores);
console.log("Passed persisted failed-withdrawal veto, reload, failed/successful regrant and unavailable stores");
