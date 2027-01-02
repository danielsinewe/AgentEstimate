import {
  mountDataFast,
  datafastChoice,
  chooseDataFastConsent,
  publicDataFastContext,
  publicReturningVisitsEnabled,
  publicReturningVisitsContext,
  savePublicReturningVisits,
  subscribePublicReturningVisits,
  reconcilePublicReturningVisits,
  setDataFastAnonymousContext,
} from "./lib/public-datafast";
import { useEffect, useState, useSyncExternalStore } from "react";
import { subscribeToAuth } from "./lib/supabase";
import {
  AHREFS_CONSENT_KEY,
  AHREFS_GRANT_MESSAGE,
  ahrefsConsent,
  publicAhrefsLocation,
} from "./publicAhrefs";

const datafastConsentKey = "agentestimate-datafast-consent-v1";

const consentEvent = "agent-eta:ahrefs-consent";
function readChoice() {
  try {
    return (
      ahrefsConsent(localStorage.getItem(AHREFS_CONSENT_KEY)) ?? "unselected"
    );
  } catch {
    return "unselected";
  }
}
function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(consentEvent, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(consentEvent, onChange);
  };
}

function ReturningVisitsControls() {
  const remembered = useSyncExternalStore(
    (onChange) =>
      publicDataFastContext()
        ? subscribePublicReturningVisits(onChange)
        : () => {},
    publicReturningVisitsEnabled,
    () => false,
  );
  const [context, setContext] = useState(publicReturningVisitsContext);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    reconcilePublicReturningVisits();
  }, []);
  function save(enabled: boolean, trusted: boolean) {
    const saved = savePublicReturningVisits(enabled, trusted, context);
    setFailed(!saved);
    if (saved) setContext(publicReturningVisitsContext());
  }
  return (
    <div className="space-y-2">
      <p className="text-sm">
        Optional: recognize returning visits. Random visitor and session IDs and
        a session count stay in this browser on this website only, for up to 30
        days and never beyond your DataFast permission. A new session starts
        after 30 minutes without activity. DataFast receives these IDs; accounts
        and other websites are not linked. Forget visits removes them. An
        essential refusal preference may remain as a cookie for 30 days if
        storage fails. If that also fails, withdrawal can only apply in this
        tab.
      </p>
      <p role="status">
        {failed
          ? "The change could not be saved safely. Reopen preferences and try again."
          : remembered
            ? "Returning visits are enabled."
            : "Default: anonymous events without a returning visitor ID."}
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={(event) => save(true, event.nativeEvent.isTrusted)}
        >
          Remember visits
        </button>
        <button
          type="button"
          onClick={(event) => save(false, event.nativeEvent.isTrusted)}
        >
          Forget visits
        </button>
      </div>
    </div>
  );
}

export default function PublicAhrefs() {
  const [datafastSelection, setDatafastSelection] = useState<
    "granted" | "denied" | "unselected"
  >("unselected");
  useEffect(() => {
    const refresh = (event?: StorageEvent) => {
      if (!event || event.key === datafastConsentKey || event.key === null)
        setDatafastSelection(datafastChoice());
    };
    refresh();
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, []);
  function chooseDataFast(allowed: boolean, trusted = false) {
    if (!publicDataFastContext() || (allowed && !trusted)) return;
    setDatafastSelection(chooseDataFastConsent(allowed, allowed, allowed));
    setOpen(false);
  }

  const stored = useSyncExternalStore(subscribe, readChoice, () => "unready");
  const [anonymous, setAnonymous] = useState(false);
  const [callbackAtEntry] = useState(() =>
    /(?:access_token|refresh_token|error_description)=/u.test(
      window.location.hash,
    ),
  );
  const [sessionChoice, setSessionChoice] = useState<
    "granted" | "denied" | null
  >(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const subscription = subscribeToAuth((_event, session) => {
      setDataFastAnonymousContext(session === null && !callbackAtEntry);
      setAnonymous(session === null);
    });
    if (!subscription) {
      setDataFastAnonymousContext(!callbackAtEntry);
      setAnonymous(true);
    }
    return () => {
      setDataFastAnonymousContext(false);
      subscription?.unsubscribe();
    };
  }, []);
  const choice = sessionChoice ?? stored;
  const ready = stored !== "unready" && anonymous && !callbackAtEntry;
  const href = ready ? window.location.href : "";
  const eligible = ready && publicAhrefsLocation(href, "granted") !== null;
  const page = ready
    ? publicAhrefsLocation(
        href,
        choice,
        navigator as Navigator & { globalPrivacyControl?: boolean },
        Reflect.get(window, "__agentEtaAnalyticsAllowed") !== false &&
          !["owner", "qa"].includes(
            String(Reflect.get(window, "__agentEtaAnalyticsContext") ?? ""),
          ),
      )
    : null;
  useEffect(
    () =>
      mountDataFast(
        eligible && datafastSelection === "granted",
        () =>
          datafastChoice() === "granted" &&
          Reflect.get(window, "__agentEtaAnalyticsAllowed") !== false &&
          !["owner", "qa"].includes(
            String(Reflect.get(window, "__agentEtaAnalyticsContext") ?? ""),
          ),
      ),
    [eligible, href, datafastSelection],
  );
  // Keep withdrawal/expiry reconciliation alive when the preferences panel is closed.
  useEffect(() => {
    if (!ready || !eligible || !publicDataFastContext()) return;
    reconcilePublicReturningVisits();
    return subscribePublicReturningVisits(() => {});
  }, [ready, eligible, href]);

  function choose(next: "granted" | "denied") {
    if (!publicDataFastContext()) return;
    if (next === "denied") chooseDataFast(false);
    try {
      localStorage.setItem(
        AHREFS_CONSENT_KEY,
        JSON.stringify({
          choice: next,
          expires: Date.now() + 180 * 86_400_000,
        }),
      );
      setSessionChoice(null);
      window.dispatchEvent(new Event(consentEvent));
    } catch {
      setSessionChoice(next);
    }
    setOpen(false);
  }
  if (!eligible) return null;
  const tracker = page ? (
    <iframe
      data-ahrefs-public=""
      hidden
      title="Optional public website analytics"
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      src="/ahrefs-public"
      onLoad={(event) =>
        event.currentTarget.contentWindow?.postMessage(
          { type: AHREFS_GRANT_MESSAGE },
          "*",
        )
      }
    />
  ) : null;
  return (
    <>
      {tracker}
      {["granted", "denied"].includes(choice) &&
      datafastSelection !== "unselected" &&
      !open ? (
        <button
          className="public-ahrefs-preferences"
          type="button"
          onClick={() => setOpen(true)}
        >
          Visit analytics preferences
        </button>
      ) : (
        <section
          className="public-ahrefs-panel"
          style={{ maxHeight: "calc(100dvh - 32px)", overflowY: "auto" }}
          aria-labelledby="public-ahrefs-title"
        >
          <h2 id="public-ahrefs-title">Optional visit analytics</h2>
          <p>
            Allow Ahrefs to measure visits to this public landing page? It
            receives a fixed public path, a generic title and browser/device
            information in an isolated document. Private runs, accounts, form
            entries, queries, fragments and referring URLs are excluded. This
            choice lasts 180 days; you can decline or withdraw at any time.
            Browser privacy signals prevent collection.
          </p>
          <p>
            <a
              href="https://ahrefs.com/privacy-policy"
              target="_blank"
              rel="noreferrer noopener"
            >
              Ahrefs privacy policy
            </a>
          </p>
          <div>
            <button type="button" onClick={() => choose("denied")}>
              Decline all analytics
            </button>
            <button type="button" onClick={() => choose("granted")}>
              Allow Ahrefs visits
            </button>
          </div>
          <div>
            <p>
              DataFast can measure visits and public installation clicks across
              our projects, plus clicks on this page’s CLI demo link, after your
              separate permission. Private runs, accounts and form contents are
              excluded. Permission lasts up to 30 days. An essential denial
              preference lasts 31 days so withdrawal survives unavailable
              browser storage. By default, cookieless events use a session
              identifier in this browser tab and include a fixed public address,
              event name, device, language, timezone and connection information.
              For the exact public portfolio demo link, Allow DataFast also
              permits fixed referral tags on the landing page visit:
              utm_source=daniel_portfolio, utm_medium=referral,
              utm_campaign=launch_2026_11 and
              utm_content=agenteta_forecast_review_guide. Other queries,
              fragments and referring URLs are excluded. This does not change
              Ahrefs or returning-visit permissions.
            </p>
            <p>
              Public AI crawler requests may also be counted server-side using
              the public address, user agent and connection IP. Private
              addresses and cookies are excluded.
            </p>
            <p>
              <a
                href="https://datafa.st/privacy-policy"
                target="_blank"
                rel="noreferrer noopener"
              >
                DataFast privacy policy
              </a>
            </p>
            <button
              type="button"
              onClick={(event) =>
                chooseDataFast(true, event.nativeEvent.isTrusted)
              }
            >
              Allow DataFast
            </button>
            <button type="button" onClick={() => chooseDataFast(false)}>
              Decline DataFast
            </button>
            {datafastSelection === "granted" && publicDataFastContext() && (
              <ReturningVisitsControls />
            )}
          </div>
        </section>
      )}
    </>
  );
}
