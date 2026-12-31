import { classifyAICrawlerUserAgent } from "@datafast/ai-crawl";
import {
  generateSessionId, generateVisitorId, getDeviceInfo, isInIframe,
  isLikelyBot, isValidSessionId, type BaseEventPayload,
} from "datafast";
import { publicDataFastPage, websiteId, domain } from "./datafast-config";

const goals = new Set(["agenteta_plugin_install_clicked"] as const);
type Goal = typeof goals extends Set<infer T> ? T : never;
let active: { page: string; permitted: () => boolean } | undefined;
let lastPage = "";
let lastView = 0;
let memorySession = "";

// Exact owner opt-out also applies to manual SDK calls.
function ignored() {
  if (document.cookie.split(";").some((part) => part.trim() === "datafast_ignore=true")) return true;
  try { return localStorage.getItem("datafast_ignore") === "true"; }
  catch { return false; } // Existing cookieless consent remains usable without localStorage.
}
const knownAgent = /(?:^|[\s;(])(?:PetalBot|Bytespider|Googlebot|Google-InspectionTool|AhrefsBot|SemrushBot|Slackbot-LinkExpanding|facebookexternalhit|Twitterbot|LinkedInBot|Discordbot|TelegramBot)(?:\/[0-9.]+)?(?=$|[\s;,)])/i;
function doNotTrack() {
  return [navigator.doNotTrack, (window as Window & { doNotTrack?: string }).doNotTrack]
    .some((value) => ["1", "yes"].includes(String(value ?? "").trim().toLowerCase()));
}

// The cookieless SDK uses an ephemeral visitor ID per event and a tab session.
function session() {
  if (memorySession) return memorySession;
  try {
    const saved = sessionStorage.getItem("datafast_session_id");
    memorySession = saved && isValidSessionId(saved) ? saved : generateSessionId();
    sessionStorage.setItem("datafast_session_id", memorySession);
  } catch {
    memorySession ||= generateSessionId();
  }
  return memorySession;
}

// Manual payloads keep the SDK's default location and referrer capture off.
function send(goal?: Goal) {
  try {
    if (!active || !active.permitted() || ignored() || (goal !== undefined && !goals.has(goal))) return;
    const url = new URL(window.location.href);
    const href = publicDataFastPage(url);
    if (!href || href !== active.page || isInIframe() || isLikelyBot() ||
        classifyAICrawlerUserAgent(navigator.userAgent) || knownAgent.test(navigator.userAgent) ||
        doNotTrack() ||
        (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl ||
        ["qa", "__qa", "test_mode", "owner_preview", "preview_qa", "portfolio_internal"]
          .some((key) => url.searchParams.has(key))) return;
    if (goal === undefined && lastPage === href && Date.now() - lastView < 1000) return;
    const device = getDeviceInfo();
    const payload: BaseEventPayload = {
      websiteId, domain, href, referrer: null, cookieless: true,
      visitorId: generateVisitorId(), sessionId: session(), visitorSessionNumber: 0,
      viewport: device.viewport ?? { width: 0, height: 0 },
      screenWidth: device.screenWidth ?? 0, screenHeight: device.screenHeight ?? 0,
      language: device.language ?? "en", timezone: device.timezone ?? "UTC",
      type: goal === undefined ? "pageview" : "custom",
      ...(goal === undefined ? {} : { extraData: { eventName: goal } }),
    };
    void fetch("https://datafa.st/api/events", {
      method: "POST", headers: { "Content-Type": "application/json" },
      credentials: "omit", referrerPolicy: "no-referrer", keepalive: true,
      body: JSON.stringify(payload),
    }).catch(() => {});
    if (goal === undefined) { lastPage = href; lastView = Date.now(); }
  } catch { /* Optional analytics must never interrupt the product. */ }
}

export function mountDataFast(enabled: boolean, permitted: () => boolean) {
  active = undefined;
  if (!enabled || typeof window === "undefined") return;
  const page = publicDataFastPage(new URL(window.location.href));
  if (!page) return;
  const scope = { page, permitted };
  active = scope;
  send();
  return () => { if (active === scope) active = undefined; };
}

export function trackDataFast(goal: Goal) {
  if (goals.has(goal)) send(goal);
}
