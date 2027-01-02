import { createPublicReturningVisits } from "./public-returning-visits";
import {
  generateSessionId,
  generateVisitorId,
  getDeviceInfo,
  isInIframe,
  isLikelyBot,
  isValidSessionId,
  type BaseEventPayload,
} from "datafast";
import { publicDataFastPage, websiteId, domain } from "./datafast-config";

const goals = new Set([
  "agenteta_plugin_install_clicked",
  "agenteta_demo_clicked",
] as const);
type Goal = typeof goals extends Set<infer T> ? T : never;
let active: { page: string; permitted: () => boolean } | undefined;
let lastPage = "";
let lastView = 0;
let memorySession = "";

const datafastConsentKey = "agentestimate-datafast-consent-v1";
const datafastDenialCookie = "__Host-agentestimate-datafast-denied";
const consentLifetime = 30 * 86400000;
// Only the published portfolio link is eligible; outgoing attribution is fixed.
const portfolioPage =
  "https://agentestimate.vercel.app/?utm_source=daniel_portfolio&utm_medium=referral&utm_campaign=launch_2026_11&utm_content=agenteta_forecast_review_guide";
const portfolioSource = portfolioPage + "#demo";
let deniedInMemory = false;
export function datafastChoice(): "granted" | "denied" | "unselected" {
  try {
    if (
      deniedInMemory ||
      document.cookie
        .split(";")
        .some((part) => part.trim() === datafastDenialCookie + "=1")
    )
      return "denied";
    const saved = JSON.parse(
      localStorage.getItem(datafastConsentKey) || "null",
    );
    const now = Date.now();
    const valid =
      typeof saved?.expiresAt === "number" &&
      Number.isFinite(saved.expiresAt) &&
      saved.expiresAt > now &&
      saved.expiresAt <= now + consentLifetime;
    return valid
      ? saved.allowed === true
        ? "granted"
        : "denied"
      : "unselected";
  } catch {
    return "unselected";
  }
}
export function chooseDataFastConsent(
  allowed: boolean,
  demoDisclosureAccepted = false,
  portfolioDisclosureAccepted = false,
) {
  let previous: { expiresAt: number } | undefined;
  try {
    if (datafastChoice() === "granted")
      previous = JSON.parse(localStorage.getItem(datafastConsentKey) || "null");
  } catch {
    /* Optional preference storage may be unavailable. */
  }
  if (!allowed) {
    deniedInMemory = true;
    returningVisits.reconcile();
    // Outlasts every existing 30-day grant without storing an analytics identity.
    try {
      document.cookie =
        datafastDenialCookie +
        "=1; Max-Age=2678400; Path=/; Secure; SameSite=Lax";
    } catch {
      /* Optional preference storage may be unavailable. */
    }
    memorySession = "";
    try {
      sessionStorage.removeItem("datafast_session_id");
    } catch {
      /* Optional preference storage may be unavailable. */
    }
  }
  let persisted = false;
  try {
    const value = JSON.stringify({
      allowed,
      expiresAt:
        allowed && previous ? previous.expiresAt : Date.now() + consentLifetime,
      ...(allowed && demoDisclosureAccepted ? { demoClickAllowed: true } : {}),
      ...(allowed && portfolioDisclosureAccepted ? { portfolioNotice: 1 } : {}),
    });
    localStorage.setItem(datafastConsentKey, value);
    persisted = localStorage.getItem(datafastConsentKey) === value;
  } catch {
    /* Optional preference storage may be unavailable. */
  }
  if (!allowed && !persisted) {
    try {
      localStorage.removeItem(datafastConsentKey);
    } catch {
      /* Optional preference storage may be unavailable. */
    }
  }
  if (allowed && persisted) {
    try {
      document.cookie =
        datafastDenialCookie + "=; Max-Age=0; Path=/; Secure; SameSite=Lax";
      if (
        !document.cookie
          .split(";")
          .some((part) => part.trim() === datafastDenialCookie + "=1")
      )
        deniedInMemory = false;
    } catch {
      /* A denial remains effective until it can be safely cleared. */
    }
  }
  return datafastChoice();
}

function demoClickPermitted() {
  if (datafastChoice() !== "granted") return false;
  try {
    return (
      JSON.parse(localStorage.getItem(datafastConsentKey) || "null")
        ?.demoClickAllowed === true
    );
  } catch {
    return false;
  }
}

function portfolioPermitted() {
  if (datafastChoice() !== "granted") return false;
  try {
    return (
      JSON.parse(localStorage.getItem(datafastConsentKey) || "null")
        ?.portfolioNotice === 1
    );
  } catch {
    return false;
  }
}

// Exact owner opt-out also applies to manual SDK calls.
function ignored() {
  if (
    document.cookie
      .split(";")
      .some((part) => part.trim() === "datafast_ignore=true")
  )
    return true;
  try {
    return localStorage.getItem("datafast_ignore") === "true";
  } catch {
    return false;
  } // Existing cookieless consent remains usable without localStorage.
}
// Reviewed against ai-crawl 1.0.9. Only named crawlers, previews and audits
// trigger this veto. AI product names and longer lookalikes stay eligible.
const knownAgent =
  /(?:^|[\s;(,])(?:ChatGPT-User|OAI-SearchBot|OAI-AdsBot|GPTBot|Claude-User|Claude-SearchBot|ClaudeBot|Perplexity-User|PerplexityBot|Google-InspectionTool|GoogleOther|Google-Extended|Google-CloudVertexBot|Google-Agent|Google-NotebookLM|Google-Read-Aloud|Googlebot|GoogleAgent|MistralAI-User|MistralAI-Index|Bingbot|msnbot|Applebot-Extended|Applebot|Amazonbot|Amzn-SearchBot|Amzn-User|DuckAssistBot|xAI-SearchBot|Grok-DeepSearch|GrokBot|xAI-Bot|xAI-Grok|xAI-Web-Crawler|meta-externalagent|meta-externalfetcher|FacebookBot|Kimi-User|Kimi-SearchBot|KimiBot|Doubaobot|Bytespider|TikTokSpider|ERNIEBot|YiyanBot|Baiduspider|Qwen-User|QwenBot|TongyiBot|AliyunBot|ChatGLM-Spider|DeepSeekBot|cohere-ai|cohere-training-data-crawler|AI2Bot|YouBot|CCBot|Googlebot-Image|Googlebot-Video|Googlebot-News|GoogleOther-Image|GoogleOther-Video|AdsBot-Google|AdsBot-Google-Mobile|Mediapartners-Google|anthropic-ai|PetalBot|Slackbot-LinkExpanding|facebookexternalhit|Twitterbot|LinkedInBot|Discordbot|TelegramBot|AhrefsBot|SemrushBot|Chrome-Lighthouse|AhrefsSiteAudit|meta-webindexer|HeadlessChrome|PhantomJS|YandexBot|DuckDuckBot|DataForSeoBot|ExaSearchBot|LinkupBot|ShapBot|KeenableBot|SofyaBot|CartographerBot|ReflectionBot|GeedoShopProductFinder|GeedoProductFinder|Epochal-Search|ibou-search|MJ12bot|Baiduspider-render|SemrushBot-BA|Barkrowler|BraveSearchBot|Stripebot|BingPreview|MojeekBot|deSearchBot|RiverBot|KyprosaBot|SeznamBot|SERankingBacklinksBot|Qwantbot|HaloBot|WebXtrendBot|DotBot|ISONSearchBot|FeedFetcher-Google|Pinterestbot|ZoominfoBot|KamataBot|StackScopeBot|Coccocbot-web|AprycoBot|BufferLinkPreviewBot|HarkBot|AIWebIndex)(?=$|[\s;/),])/i;
function doNotTrack() {
  return [
    navigator.doNotTrack,
    (window as Window & { doNotTrack?: string }).doNotTrack,
  ].some((value) =>
    ["1", "yes"].includes(
      String(value ?? "")
        .trim()
        .toLowerCase(),
    ),
  );
}

let anonymousPublicContext = false;
export function setDataFastAnonymousContext(anonymous: boolean) {
  anonymousPublicContext = anonymous;
}
export function publicDataFastContext() {
  if (typeof window === "undefined") return false;
  try {
    const url = new URL(window.location.href);
    return (
      anonymousPublicContext &&
      !/(?:access_token|refresh_token|error_description)=/u.test(url.hash) &&
      publicDataFastPage(url) !== null &&
      Reflect.get(window, "__agentEtaAnalyticsAllowed") !== false &&
      !["owner", "qa"].includes(
        String(Reflect.get(window, "__agentEtaAnalyticsContext") ?? ""),
      ) &&
      !ignored() &&
      !isInIframe() &&
      !isLikelyBot() &&
      !knownAgent.test(navigator.userAgent) &&
      !doNotTrack() &&
      !(navigator as Navigator & { globalPrivacyControl?: boolean })
        .globalPrivacyControl &&
      ![
        "qa",
        "__qa",
        "test_mode",
        "owner_preview",
        "preview_qa",
        "portfolio_internal",
      ].some((key) => url.searchParams.has(key))
    );
  } catch {
    return false;
  }
}
function returningGrant() {
  if (!publicDataFastContext() || datafastChoice() !== "granted") return null;
  try {
    const value = JSON.parse(
      localStorage.getItem(datafastConsentKey) || "null",
    );
    return {
      signature: JSON.stringify([value.allowed, value.expiresAt]),
      expires: value.expiresAt as number,
    };
  } catch {
    return null;
  }
}
export const publicReturningVisitsKey =
  "agentestimate-public-returning-visits-v1";
const returningVisits = createPublicReturningVisits({
  key: publicReturningVisitsKey,
  grant: returningGrant,
  eligible: () => publicDataFastContext() && !!returningGrant(),
  publicPage: publicDataFastContext,
  consentEvent: "agent-eta:ahrefs-consent",
});
export const publicReturningVisitsEnabled = returningVisits.enabled;
export const publicReturningVisitsContext = returningVisits.context;
export const savePublicReturningVisits = returningVisits.save;
export const subscribePublicReturningVisits = returningVisits.subscribe;
export const reconcilePublicReturningVisits = returningVisits.reconcile;

// The default uses an ephemeral visitor ID per event and a tab session.
function session() {
  if (memorySession) return memorySession;
  try {
    const saved = sessionStorage.getItem("datafast_session_id");
    memorySession =
      saved && isValidSessionId(saved) ? saved : generateSessionId();
    sessionStorage.setItem("datafast_session_id", memorySession);
  } catch {
    memorySession ||= generateSessionId();
  }
  return memorySession;
}

// Manual payloads keep the SDK's default location and referrer capture off.
function send(goal?: Goal) {
  try {
    if (
      !active ||
      !active.permitted() ||
      ignored() ||
      (goal !== undefined && !goals.has(goal))
    )
      return;
    if (goal === "agenteta_demo_clicked" && !demoClickPermitted()) return;
    const url = new URL(window.location.href);
    const href = publicDataFastPage(url);
    if (
      !href ||
      href !== active.page ||
      isInIframe() ||
      isLikelyBot() ||
      knownAgent.test(navigator.userAgent) ||
      doNotTrack() ||
      (navigator as Navigator & { globalPrivacyControl?: boolean })
        .globalPrivacyControl ||
      [
        "qa",
        "__qa",
        "test_mode",
        "owner_preview",
        "preview_qa",
        "portfolio_internal",
      ].some((key) => url.searchParams.has(key))
    )
      return;
    if (goal === undefined && lastPage === href && Date.now() - lastView < 1000)
      return;
    if (!publicDataFastContext()) return;
    const device = getDeviceInfo();
    const remembered = returningVisits.activeVisit();
    const payload: BaseEventPayload = {
      websiteId,
      domain,
      href,
      referrer: null,
      cookieless: !remembered,
      visitorId: remembered?.visitorId ?? generateVisitorId(),
      sessionId: remembered?.sessionId ?? session(),
      visitorSessionNumber: remembered?.count ?? 0,
      viewport: device.viewport ?? { width: 0, height: 0 },
      screenWidth: device.screenWidth ?? 0,
      screenHeight: device.screenHeight ?? 0,
      language: device.language ?? "en",
      timezone: device.timezone ?? "UTC",
      type: goal === undefined ? "pageview" : "custom",
      ...(goal === undefined ? {} : { extraData: { eventName: goal } }),
    };
    if (
      !active?.permitted() ||
      (remembered && !returningVisits.enabled()) ||
      !publicDataFastContext()
    )
      return;
    // Recheck the live source and independent grant at dispatch. Goals retain
    // their canonical address; rejected attribution still permits a pageview.
    if (
      goal === undefined &&
      window.location.href === portfolioSource &&
      portfolioPermitted()
    )
      payload.href = portfolioPage;
    void fetch("https://datafa.st/api/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "omit",
      referrerPolicy: "no-referrer",
      keepalive: true,
      body: JSON.stringify(payload),
    }).catch(() => {});
    if (goal === undefined) {
      lastPage = href;
      lastView = Date.now();
    }
  } catch {
    /* Optional analytics must never interrupt the product. */
  }
}

export function mountDataFast(enabled: boolean, permitted: () => boolean) {
  active = undefined;
  if (!enabled || typeof window === "undefined") return;
  const page = publicDataFastPage(new URL(window.location.href));
  if (!page) return;
  const scope = { page, permitted };
  active = scope;
  send();
  return () => {
    if (active === scope) active = undefined;
  };
}

export function trackDataFast(goal: Goal) {
  if (goals.has(goal)) send(goal);
}
