import { afterEach, beforeEach, expect, vi as jest, test } from "vitest";
import { createPublicReturningVisits } from "./public-returning-visits";
// Browser primitives only: no DOM package or network is needed for these guards.
class TestStorage {
  values = new Map<string, string>();
  getItem(key: string) {
    return this.values.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.values.set(key, String(value));
  }
  removeItem(key: string) {
    this.values.delete(key);
  }
  clear() {
    this.values.clear();
  }
}
function browserFixture(href = "https://example.com/") {
  const cookies = new Map<string, string>();
  const document = Object.assign(new EventTarget(), { referrer: "", cookie: "" });
  Object.defineProperty(document, "cookie", {
    get: () => [...cookies].map(([key, value]) => `${key}=${value}`).join("; "),
    set: (raw: string) => {
      const [pair] = raw.split(";");
      const [key, value] = pair!.split("=");
      if (value) cookies.set(key!, value);
      else cookies.delete(key!);
    },
  });
  const location = new URL(href);
  const history = {
    state: null as unknown,
    replaceState(state: unknown, _title: string, path?: string) {
      this.state = state;
      if (path) location.href = new URL(path, location).href;
    },
  };
  const nav = {
    userAgent: "Mozilla/5.0 AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
    webdriver: false,
    language: "en",
    doNotTrack: "",
    globalPrivacyControl: false,
  };
  const window = Object.assign(new EventTarget(), {
    location,
    history,
    document,
    navigator: nav,
    localStorage: new TestStorage(),
    sessionStorage: new TestStorage(),
    Event,
    Storage: TestStorage,
    setInterval,
    clearInterval,
    close() {},
  });
  Object.assign(window, { self: window, top: window, parent: window });
  return window;
}
let win: ReturnType<typeof browserFixture>;
let now: number;
let grant: { signature: string; expires: number } | null;
let eligible: boolean;
let publicPage: boolean;
const key = "fixture.returning.v1";
let visits: ReturnType<typeof createPublicReturningVisits>;
const make = () =>
  createPublicReturningVisits({
    key,
    consentEvent: "fixture-consent",
    grant: () => grant,
    eligible: () => eligible && publicPage && !!grant,
    publicPage: () => publicPage,
  });
beforeEach(() => {
  win = browserFixture();
  Object.assign(globalThis, {
    window: win,
    document: win.document,
    localStorage: win.localStorage,
    Event: win.Event,
  });
  now = 1800000000000;
  jest.spyOn(Date, "now").mockImplementation(() => now);
  grant = { signature: "ordinary-original", expires: now + 180 * 86400000 };
  eligible = publicPage = true;
  visits = make();
});
afterEach(() => {
  jest.restoreAllMocks();
  win.close();
});
const save = () => visits.save(true, true, visits.context());
const record = () => JSON.parse(localStorage.getItem(key)!);
test("ordinary default and synthetic actions never store an identity", () => {
  expect(visits.enabled()).toBe(false);
  expect(visits.activeVisit()).toBeUndefined();
  expect(visits.save(true, false, visits.context())).toBe(false);
  expect(localStorage.getItem(key)).toBeNull();
});
test("trusted choice has fixed cap; only eligible events start sessions 1, 1, 2", () => {
  expect(save()).toBe(true);
  const displayed = visits.context();
  const initial = record();
  expect(initial.lastActivity).toBe(0);
  expect(initial.expiresAt).toBe(now + 30 * 86400000);
  now += 31 * 60000;
  const first = visits.activeVisit()!;
  expect(first.count).toBe(1);
  now += 29 * 60000;
  const same = visits.activeVisit()!;
  expect(same.count).toBe(1);
  expect(same.sessionId).toBe(first.sessionId);
  now += 30 * 60000;
  const next = visits.activeVisit()!;
  expect(next.count).toBe(2);
  expect(next.sessionId).not.toBe(first.sessionId);
  expect(next.visitorId).toBe(first.visitorId);
  expect(next.expiresAt).toBe(initial.expiresAt);
  expect(visits.context()).toBe(displayed);
  expect(visits.save(false, true, displayed)).toBe(true);
  expect(localStorage.getItem(key)).toBeNull();
});
test("short ordinary expiry caps retention and cannot be refreshed by activity", () => {
  grant!.expires = now + 120000;
  expect(save()).toBe(true);
  const end = record().expiresAt;
  visits.activeVisit();
  now += 120000;
  expect(visits.enabled()).toBe(false);
  visits.reconcile();
  expect(localStorage.getItem(key)).toBeNull();
  expect(end).toBe(now);
});
test("same-grant cross-tab session rotation keeps the displayed withdrawal current", () => {
  save();
  const first = visits.activeVisit()!;
  const stale = visits.context();
  const secondTab = make();
  now += 30 * 60000;
  const second = secondTab.activeVisit()!;
  expect(second.count).toBe(2);
  expect(second.visitorId).toBe(first.visitorId);
  expect(visits.activeVisit()!.sessionId).toBe(second.sessionId);
  expect(visits.save(false, true, stale)).toBe(true);
  expect(localStorage.getItem(key)).toBeNull();
});
test("same-URL history changes reject stale actions", () => {
  const stale = visits.context();
  win.history.replaceState({ __TSR_key: "next-entry" }, "");
  expect(visits.save(true, true, stale)).toBe(false);
  expect(localStorage.getItem(key)).toBeNull();
});
test("changed ordinary grant invalidates identity while independent purposes do not", () => {
  save();
  const original = record();
  // The actual sender constructs its signature from permission fields only.
  visits.reconcile();
  expect(record()).toEqual(original);
  grant = { ...grant!, signature: "replacement-ordinary" };
  expect(visits.activeVisit()).toBeUndefined();
  expect(localStorage.getItem(key)).toBeNull();
});
test("separate withdrawal removes identity and leaves ordinary permission intact", () => {
  save();
  expect(visits.save(false, true, visits.context())).toBe(true);
  expect(localStorage.getItem(key)).toBeNull();
  expect(grant?.signature).toBe("ordinary-original");
  expect(visits.activeVisit()).toBeUndefined();
});
test("ordinary withdrawal removes identity on permitted pages", () => {
  save();
  grant = null;
  visits.reconcile();
  expect(localStorage.getItem(key)).toBeNull();
});
test("excluded contexts cannot enable, read, update or clean remembered identity", () => {
  save();
  const before = localStorage.getItem(key);
  publicPage = false;
  const get = jest.spyOn(win.Storage.prototype, "getItem");
  const set = jest.spyOn(win.Storage.prototype, "setItem");
  visits.enabled();
  visits.context();
  visits.reconcile();
  visits.activeVisit();
  expect(visits.save(false, true, "unavailable")).toBe(false);
  expect(get).not.toHaveBeenCalled();
  expect(set).not.toHaveBeenCalled();
  get.mockRestore();
  set.mockRestore();
  expect(localStorage.getItem(key)).toBe(before);
});
test("privacy and bot eligibility veto enable and event activity", () => {
  eligible = false;
  expect(save()).toBe(false);
  eligible = true;
  save();
  const before = localStorage.getItem(key);
  eligible = false;
  now += 31 * 60000;
  expect(visits.activeVisit()).toBeUndefined();
  expect(localStorage.getItem(key)).toBe(before);
});
test("malformed records and failed writes fall back without expanding ordinary grant", () => {
  save();
  localStorage.setItem(key, JSON.stringify({ ...record(), count: 0 }));
  expect(visits.activeVisit()).toBeUndefined();
  expect(localStorage.getItem(key)).toBeNull();
  const set = jest
    .spyOn(win.Storage.prototype, "setItem")
    .mockImplementation(() => {
      throw Error("storage");
    });
  expect(save()).toBe(false);
  expect(visits.activeVisit()).toBeUndefined();
  expect(grant?.signature).toBe("ordinary-original");
  set.mockRestore();
});
test("failed withdrawal uses refusal only and a new explicit choice can clear it", () => {
  save();
  const remove = jest
    .spyOn(win.Storage.prototype, "removeItem")
    .mockImplementation(() => {
      throw Error("storage");
    });
  expect(visits.save(false, true, visits.context())).toBe(false);
  expect(visits.activeVisit()).toBeUndefined();
  expect(make().activeVisit()).toBeUndefined();
  expect((win.document as EventTarget & { cookie: string }).cookie).toContain(
    "public_returning_visits_declined=1",
  );
  remove.mockRestore();
  expect(save()).toBe(true);
  expect(
    (win.document as EventTarget & { cookie: string }).cookie,
  ).not.toContain("public_returning_visits_declined=1");
});
test("replacement identity is not adopted by an old document or erased by stale UI", () => {
  save();
  const stale = visits.context();
  const other = make();
  expect(other.save(true, true, other.context())).toBe(true);
  const replacement = localStorage.getItem(key);
  expect(visits.save(false, true, stale)).toBe(false);
  expect(visits.activeVisit()).toBeUndefined();
  expect(localStorage.getItem(key)).toBe(replacement);
});

test("read failure disables remembered use without changing ordinary permission", () => {
  save();
  const get = jest
    .spyOn(win.Storage.prototype, "getItem")
    .mockImplementation(() => {
      throw Error("storage");
    });
  expect(visits.enabled()).toBe(false);
  expect(visits.activeVisit()).toBeUndefined();
  expect(grant?.signature).toBe("ordinary-original");
  get.mockRestore();
  expect(visits.activeVisit()).toBeUndefined();
});

test("clock reversal, nonfinite deadlines and count overflow fail closed", () => {
  save();
  now -= 1;
  expect(visits.activeVisit()).toBeUndefined();
  expect(localStorage.getItem(key)).toBeNull();
  now += 1;
  grant = { signature: "nonfinite", expires: Infinity };
  expect(save()).toBe(false);
  grant = { signature: "restored", expires: now + 86400000 };
  expect(save()).toBe(true);
  visits.activeVisit();
  localStorage.setItem(key, JSON.stringify({ ...record(), count: 1000000 }));
  now += 30 * 60000;
  expect(visits.activeVisit()).toBeUndefined();
  expect(localStorage.getItem(key)).toBeNull();
});
test("subscription cleanup and cross-tab removal do not resurrect a record", () => {
  save();
  let changes = 0;
  const stop = visits.subscribe(() => changes++);
  localStorage.removeItem(key);
  win.dispatchEvent(new Event("storage"));
  expect(changes).toBe(1);
  expect(visits.activeVisit()).toBeUndefined();
  stop();
  win.dispatchEvent(new Event("storage"));
  expect(changes).toBe(1);
});

test("colliding rotated session IDs revoke instead of counting a false new session", () => {
  jest.spyOn(Math, "random").mockReturnValue(0.5);
  expect(save()).toBe(true);
  visits.activeVisit();
  now += 30 * 60000;
  expect(visits.activeVisit()).toBeUndefined();
  expect(localStorage.getItem(key)).toBeNull();
});
test("observed interleaving preserves a newer record and falls back anonymously", () => {
  save();
  const other = make();
  const original = win.Storage.prototype.setItem;
  let interleave = true;
  jest.spyOn(win.Storage.prototype, "setItem").mockImplementation(function (
    this: TestStorage,
    name: string,
    value: string,
  ) {
    original.call(this, name, value);
    if (name === key && interleave) {
      interleave = false;
      expect(other.save(true, true, other.context())).toBe(true);
    }
  });
  expect(visits.activeVisit()).toBeUndefined();
  expect(other.enabled()).toBe(true);
  expect(localStorage.getItem(key)).not.toBeNull();
});

test("post-Remember context permits Forget after normal activity", () => {
  save();
  const displayed = visits.context();
  now += 1000;
  visits.activeVisit();
  expect(visits.context()).toBe(displayed);
  expect(visits.save(false, true, displayed)).toBe(true);
  expect(localStorage.getItem(key)).toBeNull();
});

test("corruption and removal invalidate the displayed action without deleting changes", () => {
  save();
  const displayed = visits.context();
  const corrupt = JSON.stringify({ ...record(), count: 0 });
  localStorage.setItem(key, corrupt);
  expect(visits.context()).toBe("unavailable");
  expect(visits.save(false, true, displayed)).toBe(false);
  expect(localStorage.getItem(key)).toBe(corrupt);
  localStorage.removeItem(key);
  expect(visits.save(false, true, displayed)).toBe(false);
  expect(localStorage.getItem(key)).toBeNull();
});
