import { afterEach, expect, test, vi } from "vitest";
import * as React from "react";
import * as datafast from "./public-datafast";
import Component from "../PublicAhrefsConsent";

const harness = vi.hoisted(() => ({
  hooks: null as null | {
    useState: (initial: unknown) => unknown;
    useEffect: (effect: () => void | (() => void), deps?: unknown[]) => void;
    useSyncExternalStore: (
      subscribe: (callback: () => void) => () => void,
      read: () => unknown,
    ) => unknown;
  },
  auth: undefined as undefined | ((event: string, session: object | null) => void),
}));
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: (initial: unknown) => harness.hooks!.useState(initial),
    useEffect: (effect: () => void | (() => void), deps?: unknown[]) =>
      harness.hooks!.useEffect(effect, deps),
    useSyncExternalStore: (
      subscribe: (callback: () => void) => () => void,
      read: () => unknown,
    ) => harness.hooks!.useSyncExternalStore(subscribe, read),
  };
});
vi.mock("../lib/supabase", () => ({
  subscribeToAuth(callback: NonNullable<typeof harness.auth>) {
    harness.auth = callback;
    callback("INITIAL_SESSION", null);
    return { unsubscribe() {} };
  },
}));
vi.mock("../publicAhrefs", () => ({
  AHREFS_CONSENT_KEY: "fixture-ahrefs",
  AHREFS_GRANT_MESSAGE: "grant",
  ahrefsConsent: () => "denied",
  publicAhrefsLocation: (_href: string, choice: string) =>
    choice === "granted" ? "https://public.invalid/" : null,
}));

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
  const document = Object.assign(new EventTarget(), { referrer: "" });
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

type Element = React.ReactElement<Record<string, unknown>>;
type Effect = {
  deps: unknown[] | undefined;
  cleanup: (() => void) | undefined;
};
// Import the actual controls through Vitest's normal TSX transform and execute
// their React JSX with a small hook emitter. Other providers are stubbed.
// This is trusted-handler simulation; the parent browser check owns real input.
function controls() {
  const instances = new Map<string, { hooks: unknown[]; effects: Effect[] }>();
  let current: { hooks: unknown[]; effects: Effect[] };
  let cursor = 0;
  let dirty = false;
  let pending: (() => void)[] = [];
  let buttons = new Map<string, (event: unknown) => void>();
  const hooks = {
    ...React,
    useState(initial: unknown) {
      const slot = cursor++,
        owner = current;
      if (!(slot in owner.hooks))
        owner.hooks[slot] = typeof initial === "function" ? initial() : initial;
      return [
        owner.hooks[slot],
        (value: unknown) => {
          const next =
            typeof value === "function" ? value(owner.hooks[slot]) : value;
          if (!Object.is(next, owner.hooks[slot])) {
            owner.hooks[slot] = next;
            dirty = true;
          }
        },
      ];
    },
    useRef(initial: unknown) {
      const slot = cursor++;
      return (current.hooks[slot] ??= { current: initial });
    },
    useEffect(effect: () => void | (() => void), deps?: unknown[]) {
      const slot = cursor++,
        owner = current,
        prior = owner.effects[slot];
      if (
        prior &&
        deps &&
        prior.deps &&
        deps.length === prior.deps.length &&
        deps.every((value, index) => Object.is(value, prior.deps![index]))
      )
        return;
      pending.push(() => {
        prior?.cleanup?.();
        owner.effects[slot] = { deps, cleanup: effect() || undefined };
      });
    },
    useSyncExternalStore(
      subscribe: (callback: () => void) => () => void,
      read: () => unknown,
    ) {
      hooks.useEffect(
        () =>
          subscribe(() => {
            dirty = true;
          }),
        [subscribe],
      );
      return read();
    },
  };
  harness.hooks = hooks;
  function walk(node: unknown, path = "0"): void {
    if (Array.isArray(node)) {
      node.forEach((value, index) => walk(value, `${path}.${index}`));
      return;
    }
    if (!node || typeof node !== "object" || !("props" in node)) return;
    const element = node as Element;
    if (typeof element.type === "function") {
      current = instances.get(path) ?? { hooks: [], effects: [] };
      instances.set(path, current);
      cursor = 0;
      walk(
        (element.type as (props: unknown) => unknown)(element.props),
        path + ".component",
      );
    } else {
      if (element.type === "button")
        buttons.set(
          String(element.props.children),
          element.props.onClick as (event: unknown) => void,
        );
      walk(element.props.children, path + ".children");
    }
  }
  function render() {
    for (let round = 0; round < 12; round++) {
      dirty = false;
      pending = [];
      buttons = new Map();
      walk(React.createElement(Component));
      pending.forEach((effect) => effect());
      if (!dirty) return;
    }
    throw Error("Controls did not settle");
  }
  function click(label: string, trusted = true) {
    const handler = buttons.get(label);
    if (!handler)
      throw Error(
        "Missing button: " + label + " among " + [...buttons.keys()].join(", "),
      );
    handler({ nativeEvent: { isTrusted: trusted } });
    render();
  }
  return {
    render,
    click,
    handler: (label: string) => buttons.get(label)!,
    auth: (session: object | null) => {
      harness.auth!("SIGNED_IN", session);
    },
    stop: () =>
      instances.forEach((instance) =>
        instance.effects.forEach((effect) => effect?.cleanup?.()),
      ),
  };
}
let stop: (() => void) | undefined;
const descriptors = new Map<string, PropertyDescriptor | undefined>();
afterEach(() => {
  stop?.();
  vi.restoreAllMocks();
  for (const [key, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});
test("compiled preferences preserve ordinary choices and drive the real guarded 0,1,1,2,0 emitter", () => {
  const win = browserFixture("https://agentestimate.vercel.app/");
  const requests: {
    visitorId: string;
    sessionId: string;
    visitorSessionNumber: number;
    cookieless: boolean;
  }[] = [];
  for (const [key, value] of Object.entries({
    window: win,
    document: win.document,
    navigator: win.navigator,
    localStorage: win.localStorage,
    sessionStorage: win.sessionStorage,
    fetch: async (_url: string, options: RequestInit) => {
      requests.push(JSON.parse(String(options.body)));
      return new Response("{}");
    },
  })) {
    descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value,
    });
  }
  let now = 1800000000000;
  vi.spyOn(Date, "now").mockImplementation(() => now);
  const preserved = JSON.stringify({
    choice: "denied",
    expires: now + 86400000,
    unrelatedScope: true,
  });
  localStorage.setItem("fixture-ahrefs", preserved);
  localStorage.setItem("fixture-google", preserved);
  datafast.setDataFastAnonymousContext(true);
  datafast.chooseDataFastConsent(true);
  const ordinaryKey = "agentestimate-datafast-consent-v1";
  const ordinary = localStorage.getItem(ordinaryKey);
  const ui = controls();
  stop = ui.stop;
  ui.render();
  expect(requests).toHaveLength(1);
  expect(requests[0]!.cookieless).toBe(true);
  expect(requests[0]!.visitorSessionNumber).toBe(0);
  ui.click("Visit analytics preferences");
  ui.click("Remember visits", false);
  expect(localStorage.getItem(datafast.publicReturningVisitsKey)).toBeNull();
  now += 2000;
  ui.click("Remember visits");
  expect(requests).toHaveLength(1);
  expect(localStorage.getItem(ordinaryKey)).toBe(ordinary);
  expect(localStorage.getItem("fixture-ahrefs")).toBe(preserved);
  const original = JSON.parse(
    localStorage.getItem(datafast.publicReturningVisitsKey)!,
  );
  datafast.trackDataFast("agenteta_demo_clicked");
  expect(requests).toHaveLength(1);
  expect(
    JSON.parse(localStorage.getItem(datafast.publicReturningVisitsKey)!)
      .lastActivity,
  ).toBe(0);
  expect(
    JSON.parse(localStorage.getItem(ordinaryKey)!).demoClickAllowed,
  ).toBeUndefined();
  now += 31 * 60000;
  ui.render();
  datafast.trackDataFast("agenteta_plugin_install_clicked");
  expect(requests[1]!.visitorSessionNumber).toBe(1);
  expect(requests[1]!.cookieless).toBe(false);
  expect(requests[1]!.visitorId).toBe(original.visitorId);
  datafast.trackDataFast("agenteta_plugin_install_clicked");
  expect(requests[2]!.visitorSessionNumber).toBe(1);
  expect(requests[2]!.sessionId).toBe(requests[1]!.sessionId);
  now += 30 * 60000;
  datafast.trackDataFast("agenteta_plugin_install_clicked");
  expect(requests[3]!.visitorSessionNumber).toBe(2);
  expect(requests[3]!.sessionId).not.toBe(requests[1]!.sessionId);
  expect(requests[3]!.visitorId).toBe(original.visitorId);
  expect(
    JSON.parse(localStorage.getItem(datafast.publicReturningVisitsKey)!)
      .expiresAt,
  ).toBe(original.expiresAt);
  // Keep the post-Remember panel open through activity and rotation.
  const fresh = ui;
  fresh.click("Forget visits", false);
  expect(datafast.publicReturningVisitsEnabled()).toBe(true);
  fresh.click("Forget visits");
  expect(localStorage.getItem(datafast.publicReturningVisitsKey)).toBeNull();
  datafast.trackDataFast("agenteta_plugin_install_clicked");
  expect(requests.at(-1)!.visitorSessionNumber).toBe(0);
  expect(requests.at(-1)!.cookieless).toBe(true);
  expect(localStorage.getItem(ordinaryKey)).toBe(ordinary);
  expect(localStorage.getItem("fixture-google")).toBe(preserved);
  fresh.click("Remember visits");
  const stale = fresh.handler("Forget visits");
  win.history.replaceState({ key: "other-entry" }, "");
  stale({ nativeEvent: { isTrusted: true } });
  expect(datafast.publicReturningVisitsEnabled()).toBe(true);
  const before = localStorage.getItem(datafast.publicReturningVisitsKey);
  // Private/native/auth contexts cannot access the optional record or send.
  const get = vi.spyOn(win.Storage.prototype, "getItem");
  const set = vi.spyOn(win.Storage.prototype, "setItem");
  const count = requests.length;
  fresh.auth({ user: {} });
  datafast.publicReturningVisitsContext();
  datafast.publicReturningVisitsEnabled();
  datafast.reconcilePublicReturningVisits();
  datafast.savePublicReturningVisits(true, true, "unavailable");
  datafast.trackDataFast("agenteta_plugin_install_clicked");
  expect(
    get.mock.calls.filter(([key]) => key === datafast.publicReturningVisitsKey),
  ).toHaveLength(0);
  expect(
    set.mock.calls.filter(([key]) => key === datafast.publicReturningVisitsKey),
  ).toHaveLength(0);
  expect(requests).toHaveLength(count);
  get.mockRestore();
  set.mockRestore();
  fresh.auth(null);
  expect(localStorage.getItem(datafast.publicReturningVisitsKey)).toBe(before);
  const context = datafast.publicReturningVisitsContext();
  const savedChoice = localStorage.getItem(ordinaryKey)!;
  localStorage.setItem(
    ordinaryKey,
    JSON.stringify({ ...JSON.parse(savedChoice), expiresAt: now + 86400000 }),
  );
  expect(datafast.savePublicReturningVisits(true, true, context)).toBe(false);
  expect(datafast.publicReturningVisitsEnabled()).toBe(false);
  localStorage.setItem(ordinaryKey, savedChoice);
  win.navigator.doNotTrack = "1";
  const paused = requests.length;
  expect(datafast.savePublicReturningVisits(true, true, context)).toBe(false);
  datafast.trackDataFast("agenteta_plugin_install_clicked");
  expect(requests).toHaveLength(paused);
  expect(localStorage.getItem(datafast.publicReturningVisitsKey)).toBe(before);
  win.navigator.doNotTrack = "";
  // Ordinary denial must revoke immediately even when its own persistence fails.
  const write = vi
    .spyOn(win.Storage.prototype, "setItem")
    .mockImplementation(() => {
      throw Error("blocked");
    });
  datafast.chooseDataFastConsent(false);
  expect(localStorage.getItem(datafast.publicReturningVisitsKey)).toBeNull();
  expect(datafast.publicReturningVisitsEnabled()).toBe(false);
  write.mockRestore();
  datafast.chooseDataFastConsent(true);
  expect(
    datafast.savePublicReturningVisits(
      true,
      true,
      datafast.publicReturningVisitsContext(),
    ),
  ).toBe(true);
  fresh.stop();
  const hidden = controls();
  stop = hidden.stop;
  hidden.render();
  const beforeWithdrawal = requests.length;
  localStorage.setItem(
    ordinaryKey,
    JSON.stringify({ allowed: false, expiresAt: now + 86400000 }),
  );
  win.dispatchEvent(new Event("storage"));
  expect(localStorage.getItem(datafast.publicReturningVisitsKey)).toBeNull();
  expect(requests).toHaveLength(beforeWithdrawal);
});


test("trusted updated DataFast control alone enables exact portfolio referral without changing other choices", () => {
  const portfolioPage = "https://agentestimate.vercel.app/?utm_source=daniel_portfolio&utm_medium=referral&utm_campaign=launch_2026_11&utm_content=agenteta_forecast_review_guide";
  const win = browserFixture(portfolioPage + "#demo");
  const requests: { href: string; type: string }[] = [];
  for (const [key, value] of Object.entries({
    window: win, document: win.document, navigator: win.navigator,
    localStorage: win.localStorage, sessionStorage: win.sessionStorage,
    fetch: async (_url: string, options: RequestInit) => {
      requests.push(JSON.parse(String(options.body)));
      return new Response("{}");
    },
  })) {
    descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  let now = 1900000000000;
  vi.spyOn(Date, "now").mockImplementation(() => now);
  const key = "agentestimate-datafast-consent-v1";
  datafast.setDataFastAnonymousContext(true);
  datafast.chooseDataFastConsent(true, true);
  const legacy = localStorage.getItem(key)!;
  localStorage.setItem("fixture-ahrefs", "preserved");
  localStorage.setItem("fixture-google", "preserved");
  const ui = controls();
  stop = ui.stop;
  ui.render();
  expect(requests).toHaveLength(1);
  expect(requests[0]!.href).toBe("https://agentestimate.vercel.app/");
  ui.click("Visit analytics preferences");
  const allow = ui.handler("Allow DataFast");
  allow({ nativeEvent: { isTrusted: false } });
  expect(localStorage.getItem(key)).toBe(legacy);
  ui.click("Allow DataFast", true);
  const granted = JSON.parse(localStorage.getItem(key)!);
  expect(granted.portfolioNotice).toBe(1);
  expect(granted.expiresAt).toBe(JSON.parse(legacy).expiresAt);
  expect(datafast.publicReturningVisitsEnabled()).toBe(false);
  expect(localStorage.getItem("fixture-ahrefs")).toBe("preserved");
  expect(localStorage.getItem("fixture-google")).toBe("preserved");
  now += 2000;
  datafast.mountDataFast(true, () => datafast.datafastChoice() === "granted");
  expect(requests).toHaveLength(2);
  expect(requests[1]!.href).toBe(portfolioPage);
  datafast.trackDataFast("agenteta_demo_clicked");
  expect(requests.at(-1)!.href).toBe("https://agentestimate.vercel.app/");
  const saved = localStorage.getItem(key);
  ui.auth({ user: {} });
  allow({ nativeEvent: { isTrusted: true } });
  expect(localStorage.getItem(key)).toBe(saved);
  const count = requests.length;
  datafast.trackDataFast("agenteta_plugin_install_clicked");
  expect(requests).toHaveLength(count);
});
