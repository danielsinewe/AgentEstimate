import {
  generateSessionId,
  generateVisitorId,
  isValidSessionId,
  isValidVisitorId,
} from "datafast";
const lifetime = 30 * 86400000;
const inactivity = 30 * 60000;
type RememberedVisit = {
  version: 1;
  grant: string;
  visitorId: string;
  sessionId: string;
  count: number;
  grantedAt: number;
  expiresAt: number;
  lastActivity: number;
};
// One origin, one optional purpose; no account or URL is stored.
export function createPublicReturningVisits(options: {
  key: string;
  grant: () => { signature: string; expires: number } | null;
  eligible: () => boolean;
  publicPage: () => boolean;
  consentEvent: string;
}) {
  const event = `${options.key}:changed`;
  const refusal = "__Host-public_returning_visits_declined";
  let veto = false;
  let observed: string | undefined;
  const identity = (value: RememberedVisit) =>
    JSON.stringify([
      value.grant,
      value.visitorId,
      value.grantedAt,
      value.expiresAt,
    ]);
  const declined = () =>
    document.cookie.split(";").some((part) => part.trim() === `${refusal}=1`);
  const cookie = (enabled: boolean) => {
    document.cookie = `${refusal}=${enabled ? "1" : ""}; Secure; SameSite=Lax; Path=/; Max-Age=${enabled ? lifetime / 1000 : 0}`;
  };
  function revoke(expected?: string | null) {
    veto = true;
    const known = observed !== undefined;
    observed = undefined;
    try {
      if (expected === undefined) expected = localStorage.getItem(options.key);
      if (localStorage.getItem(options.key) !== expected) return false;
      localStorage.removeItem(options.key);
      const remaining = localStorage.getItem(options.key);
      if (remaining === null) return true;
      if (remaining !== expected) return false;
    } catch {
      try {
        if (
          expected !== undefined &&
          localStorage.getItem(options.key) !== expected
        )
          return false;
      } catch {
        /* Known-record fallback. */
      }
    }
    if (expected != null || known) {
      try {
        cookie(true);
      } catch {
        /* Local veto remains. */
      }
    }
    return false;
  }
  // Validate the full record, but bind displayed actions only to its fixed grant identity.
  function parse(raw: string): RememberedVisit | undefined {
    const value = JSON.parse(raw);
    const grant = options.grant();
    const now = Date.now();
    if (
      !grant ||
      !Number.isSafeInteger(grant.expires) ||
      grant.expires <= now ||
      value?.version !== 1 ||
      value.grant !== grant.signature ||
      !isValidVisitorId(value.visitorId) ||
      !isValidSessionId(value.sessionId) ||
      !Number.isSafeInteger(value.count) ||
      value.count < 1 ||
      value.count > 1_000_000 ||
      !Number.isSafeInteger(value.grantedAt) ||
      value.grantedAt <= 0 ||
      value.grantedAt > now ||
      !Number.isSafeInteger(value.lastActivity) ||
      (value.lastActivity !== 0 &&
        (value.lastActivity < value.grantedAt || value.lastActivity > now)) ||
      !Number.isSafeInteger(value.expiresAt) ||
      value.expiresAt <= now ||
      value.expiresAt !== Math.min(grant.expires, value.grantedAt + lifetime)
    ) return;
    return value as RememberedVisit;
  }
  function read(reconcile = false): RememberedVisit | undefined {
    if (!options.publicPage() || veto) return;
    let raw: string | null = null;
    try {
      if (declined()) return;
      raw = localStorage.getItem(options.key);
      if (!raw) {
        if (reconcile && observed) {
          veto = true;
          observed = undefined;
        }
        return;
      }
      const value = parse(raw);
      if (!value) {
        if (reconcile) revoke(raw);
        return;
      }
      if (observed !== undefined && observed !== identity(value)) {
        if (reconcile) {
          veto = true;
          observed = undefined;
        }
        return;
      }
      if (reconcile) observed = identity(value);
      return value as RememberedVisit;
    } catch {
      if (reconcile && (raw !== null || observed)) revoke(raw);
      return;
    }
  }
  const enabled = () => !!read();
  const reconcile = () => {
    read(true);
  };
  function context() {
    if (!options.publicPage()) return "unavailable";
    try {
      const raw = localStorage.getItem(options.key);
      const value = raw === null ? undefined : parse(raw);
      if (raw !== null && !value) return "unavailable";
      return JSON.stringify([
        window.location.href,
        window.history?.state?.__TSR_key ?? window.history?.state?.key ?? null,
        options.grant()?.signature ?? null,
        value ? identity(value) : null,
      ]);
    } catch {
      return "unavailable";
    }
  }
  const notify = () => window.dispatchEvent(new Event(event));
  function save(
    enabled: boolean,
    explicitAction: boolean,
    expectedContext: string,
  ) {
    if (
      !explicitAction ||
      !options.publicPage() ||
      expectedContext === "unavailable" ||
      expectedContext !== context()
    )
      return false;
    if (enabled && !options.eligible()) return false;
    let attempted: string | undefined;
    let saved = false;
    try {
      const expected = localStorage.getItem(options.key);
      if (context() !== expectedContext) return false;
      const removed = revoke(expected);
      if (!enabled) saved = removed;
      else {
        const grant = options.grant();
        if (
          !removed ||
          !grant ||
          !Number.isSafeInteger(grant.expires) ||
          grant.expires <= Date.now() ||
          !options.eligible() ||
          localStorage.getItem(options.key) !== null
        )
          return false;
        const now = Date.now();
        const value: RememberedVisit = {
          version: 1,
          grant: grant.signature,
          visitorId: generateVisitorId(),
          sessionId: generateSessionId(),
          count: 1,
          grantedAt: now,
          lastActivity: 0,
          expiresAt: Math.min(grant.expires, now + lifetime),
        };
        attempted = JSON.stringify(value);
        localStorage.setItem(options.key, attempted);
        if (
          localStorage.getItem(options.key) === attempted &&
          options.grant()?.signature === grant.signature &&
          options.eligible()
        ) {
          cookie(false);
          if (!declined()) {
            veto = false;
            observed = identity(value);
            saved = !!read(true);
          }
        }
      }
    } catch {
      /* Ordinary lower-data analytics stays available. */
    }
    if (!saved && attempted !== undefined) revoke(attempted);
    notify();
    return saved;
  }
  function subscribe(onChange: () => void) {
    const refresh = () => {
      reconcile();
      onChange();
    };
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener("storage", refresh);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener(options.consentEvent, refresh);
    window.addEventListener(event, onChange);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("storage", refresh);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener(options.consentEvent, refresh);
      window.removeEventListener(event, onChange);
    };
  }
  function activeVisit() {
    if (!options.eligible()) return;
    const value = read(true);
    if (!value) return;
    const rotate =
      value.lastActivity !== 0 && Date.now() - value.lastActivity >= inactivity;
    if (rotate && value.count === 1_000_000) {
      revoke(JSON.stringify(value));
      return;
    }
    const next = {
      ...value,
      lastActivity: Date.now(),
      ...(rotate
        ? { sessionId: generateSessionId(), count: value.count + 1 }
        : {}),
    };
    if (rotate && next.sessionId === value.sessionId) {
      revoke(JSON.stringify(value));
      return;
    }
    const attempted = JSON.stringify(next);
    try {
      if (localStorage.getItem(options.key) !== JSON.stringify(value)) {
        veto = true;
        observed = undefined;
        return;
      }
      localStorage.setItem(options.key, attempted);
      if (localStorage.getItem(options.key) === attempted && read(true)) {
        notify();
        return next;
      }
    } catch {
      /* Original ephemeral event remains available. */
    }
    try {
      const current = localStorage.getItem(options.key);
      if (current === attempted || current === JSON.stringify(value))
        revoke(current);
      else {
        veto = true;
        observed = undefined;
      }
    } catch {
      revoke(attempted);
    }
    return undefined;
  }
  return { enabled, context, reconcile, save, subscribe, activeVisit };
}
