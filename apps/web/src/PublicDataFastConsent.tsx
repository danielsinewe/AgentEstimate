import { useEffect, useState } from "react";
import { subscribeToAuth } from "./lib/supabase";
import { mountDataFast } from "./lib/public-datafast";
import { publicDataFastPage } from "./lib/datafast-config";

const consentKey = "agentestimate-datafast-consent-v1";
const lifetime = 30 * 24 * 60 * 60 * 1000;

function permission() {
  try {
    const saved = JSON.parse(localStorage.getItem(consentKey) || "null");
    return saved?.allowed === true && saved.expiresAt > Date.now();
  } catch { return false; }
}

export function PublicDataFastConsent() {
  const location = window.location;
  const [anonymous, setAnonymous] = useState(false);
  const [callbackAtEntry] = useState(() => /(?:access_token|refresh_token|error_description)=/u.test(window.location.hash));
  useEffect(() => {
    const subscription = subscribeToAuth((_event, session) => setAnonymous(session === null));
    if (!subscription) setAnonymous(true);
    return () => subscription?.unsubscribe();
  }, []);
  const [choice, setChoice] = useState<boolean | undefined>();
  const [open, setOpen] = useState(false);
  const [eligible, setEligible] = useState(false);

  useEffect(() => {
    const page = publicDataFastPage(new URL(window.location.href));
    setEligible(Boolean(page) && anonymous && !callbackAtEntry);
    try {
      const saved = JSON.parse(localStorage.getItem(consentKey) || "null");
      setChoice(saved?.expiresAt > Date.now() ? saved.allowed === true : undefined);
    } catch { setChoice(undefined); }
  }, [location.pathname, location.search, anonymous, callbackAtEntry]);

  useEffect(() => mountDataFast(eligible && choice === true, permission), [eligible, choice, location.pathname, location.search]);

  function save(allowed: boolean) {
    try { localStorage.setItem(consentKey, JSON.stringify({ allowed, expiresAt: Date.now() + lifetime })); } catch {}
    setChoice(allowed);
    setOpen(false);
  }

  if (!eligible) return null;
  if (choice !== undefined && !open) return <button type="button" className="public-ahrefs-preferences" onClick={() => setOpen(true)}>Analytics settings</button>;
  return (
    <aside aria-label="Analytics preferences" className="public-ahrefs-panel">
      <p>Allow DataFast to measure visits and product actions? Analytics are shared with our other projects. Form contents are excluded.</p>
      <div className="mt-3 flex gap-3">
        <button type="button" className="rounded border px-3 py-2" onClick={() => save(true)}>Allow analytics</button>
        <button type="button" className="rounded border px-3 py-2" onClick={() => save(false)}>Decline</button>
      </div>
    </aside>
  );
}
