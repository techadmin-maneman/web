// The site's use measured by PostHog (site/src/lib/usage.ts): it follows the cookie bar, starting unless the visitor
// declined, and a Decline stops it at once, in this tab and in any other open on the site. It never starts on /stop or
// a payment link's page, and what the tags are told of an event reaches it without the area or the number. Once a
// number is proved the visitor is joined to the key the API gave, and a later page asks before it uses that key again.

import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import type { UsageStart } from "../../packages/web-kit/usage.ts";
import type { SiteUsageEvent } from "../../site/src/lib/usage.ts";
import { contractChecked } from "./contract-fetch.ts";

/** Every key of every member of a union. */
type KeysOf<T> = T extends unknown ? keyof T : never;

const usage = vi.hoisted(() => ({
  startUsage: vi.fn(),
  stopUsage: vi.fn(),
  resumeUsage: vi.fn(),
  captureUsage: vi.fn(),
  identifyUsage: vi.fn(),
  forgetUsage: vi.fn(),
  NOT_RECORDED: "ph-no-capture",
}));
vi.mock("@maneman/web-kit/usage", () => usage);

const { answerConsent, CONSENT_KEY, track } = await import("../../site/src/lib/analytics.ts");
const { provedVisitor, startSiteUsage } = await import("../../site/src/lib/usage.ts");

/** A key as the API hands one out. */
const KEY = "0123456789abcdef0123456789abcdef";
/** Where the site keeps it for the pages after. */
const KEY_KEPT = "mm-usage-key";

/** The API's answer to the key check: 204 while the key is in use, not_found once it is not. */
const answered = (measured: boolean) =>
  Promise.resolve(
    measured
      ? new Response(null, { status: 204 })
      : Response.json({ error: { code: "not_found", request_id: "r1" } }, { status: 404 }),
  );

/** The order the facade was called in, by name. */
const called = () =>
  (["forgetUsage", "identifyUsage", "startUsage"] as const)
    .flatMap((name) => usage[name].mock.invocationCallOrder.map((order) => ({ name, order })))
    .sort((a, b) => a.order - b.order)
    .map(({ name }) => name);

function at(path: string) {
  history.replaceState(null, "", path);
}

beforeEach(() => {
  const { jsdom } = globalThis as unknown as { jsdom?: { window: Window } };
  if (jsdom !== undefined) vi.stubGlobal("localStorage", jsdom.window.localStorage);
  localStorage.clear();
  Reflect.set(window, "dataLayer", []);
  for (const mock of Object.values(usage)) if (typeof mock === "function") mock.mockClear();
  at("/");
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("startSiteUsage", () => {
  it("starts PostHog with the site's own masking, unless the visitor declined", () => {
    startSiteUsage();
    expect(usage.startUsage).toHaveBeenCalledWith(expect.objectContaining({ maskAllText: false }));
  });

  it("hides every word and picture on a friend's invite, which names the friend", () => {
    at("/r/AB12CD");
    startSiteUsage();
    expect(usage.startUsage).toHaveBeenCalledWith(expect.objectContaining({ maskAllText: true }));
  });

  it.each(["/stop", "/pay/x1", "/pay-again/x1"])("never starts on %s", (path) => {
    at(path);
    startSiteUsage();
    expect(usage.startUsage).not.toHaveBeenCalled();
  });

  it("never starts once the visitor has declined", () => {
    localStorage.setItem(CONSENT_KEY, "denied");
    startSiteUsage();
    expect(usage.startUsage).not.toHaveBeenCalled();
  });

  it("stops when the visitor declines in another tab, and lets go of whoever this tab's PostHog knew", () => {
    startSiteUsage();
    window.dispatchEvent(new StorageEvent("storage", { key: CONSENT_KEY, newValue: "denied" }));
    expect(usage.stopUsage).toHaveBeenCalled();
    expect(usage.forgetUsage).toHaveBeenCalled();
  });

  // Once one tab let the key go, the other found none to ask about, and went on under it until its page was left.
  it("goes on as nobody in particular once another tab lets the visitor's key go", () => {
    startSiteUsage();
    window.dispatchEvent(new StorageEvent("storage", { key: KEY_KEPT, newValue: KEY }));
    expect(usage.forgetUsage).not.toHaveBeenCalled();
    window.dispatchEvent(new StorageEvent("storage", { key: KEY_KEPT, newValue: null }));
    expect(usage.forgetUsage).toHaveBeenCalled();
    expect(usage.stopUsage).not.toHaveBeenCalled();
  });

  it("reads afresh whether the visitor declined, and whether they are who they were as the page opened", () => {
    startSiteUsage();
    const { declined, firstView } = usage.startUsage.mock.calls[0]?.[0] as UsageStart;
    expect([declined?.(), firstView?.sameVisitor()]).toEqual([false, true]);
    // Their number proved meanwhile, they are the visitor the page opened with.
    localStorage.setItem(KEY_KEPT, KEY);
    expect(firstView?.sameVisitor()).toBe(true);
    localStorage.setItem(CONSENT_KEY, "denied");
    expect(declined?.()).toBe(true);
  });
});

describe("a visitor whose number was proved", () => {
  it("is joined to the key the API gave, which is kept for the pages after", () => {
    provedVisitor(KEY);
    expect(usage.identifyUsage).toHaveBeenCalledWith(KEY);
    expect(localStorage.getItem(KEY_KEPT)).toBe(KEY);
  });

  // PostHog may hold whoever this browser was joined to before: it lets them go, so no later page goes on under them.
  it("is measured no further where the API gave no key, none is kept, and nobody stays joined", () => {
    localStorage.setItem(KEY_KEPT, KEY);
    provedVisitor(null);
    expect(usage.stopUsage).toHaveBeenCalled();
    expect(usage.forgetUsage).toHaveBeenCalled();
    expect(usage.identifyUsage).not.toHaveBeenCalled();
    expect(localStorage.getItem(KEY_KEPT)).toBeNull();
  });

  it("starts afresh where this browser was joined to someone else, and goes on where it was joined to them", () => {
    localStorage.setItem(KEY_KEPT, "fedcba9876543210fedcba9876543210");
    provedVisitor(KEY);
    expect(called()).toEqual(["forgetUsage", "identifyUsage"]);

    usage.forgetUsage.mockClear();
    provedVisitor(KEY);
    expect(usage.forgetUsage).not.toHaveBeenCalled();
  });

  // Turned off in the app while this tab was open: the tab asks again when the visitor comes back to it.
  it("asks again on coming back to the tab, at most once a minute, and lets go of a key no longer measured", async () => {
    localStorage.setItem(KEY_KEPT, KEY);
    const answers = [true, false];
    const asked = vi.fn((_path: string, _init: RequestInit) => answered(answers.shift() ?? false));
    vi.stubGlobal("fetch", contractChecked("public", asked));
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    try {
      startSiteUsage();
      await vi.waitFor(() => {
        expect(usage.startUsage).toHaveBeenCalled();
      });
      const comeBack = (at: number) => {
        now.mockReturnValue(at);
        Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
        document.dispatchEvent(new Event("visibilitychange"));
      };
      comeBack(1_030_000);
      expect(asked).toHaveBeenCalledTimes(1);
      comeBack(1_061_000);
      await vi.waitFor(() => {
        expect(usage.forgetUsage).toHaveBeenCalled();
      });
      expect(asked).toHaveBeenCalledTimes(2);
      expect(localStorage.getItem(KEY_KEPT)).toBeNull();
    } finally {
      now.mockRestore();
    }
  });

  it("is measured under the key on a later page once the API says it still may be", async () => {
    localStorage.setItem(KEY_KEPT, KEY);
    const asked = vi.fn((_path: string, _init: RequestInit) => answered(true));
    vi.stubGlobal("fetch", contractChecked("public", asked));
    startSiteUsage();
    expect(usage.startUsage).not.toHaveBeenCalled();
    await vi.waitFor(() => {
      expect(usage.startUsage).toHaveBeenCalled();
    });
    expect(asked).toHaveBeenCalledWith("/api/usage/key", expect.objectContaining({ method: "POST" }));
    expect(asked.mock.calls[0]?.[1].body).toBe(JSON.stringify({ key: KEY }));
    expect(usage.forgetUsage).not.toHaveBeenCalled();
    expect(localStorage.getItem(KEY_KEPT)).toBe(KEY);
    // Let go on another page meanwhile, they are told of no more from this one.
    const { firstView } = usage.startUsage.mock.calls[0]?.[0] as UsageStart;
    expect(firstView?.sameVisitor()).toBe(true);
    localStorage.removeItem(KEY_KEPT);
    expect(firstView?.sameVisitor()).toBe(false);
  });

  it.each([
    ["it may not be", () => answered(false)],
    [
      "the check is refused",
      () => Promise.resolve(Response.json({ error: { code: "rate_limited", request_id: "r1" } }, { status: 429 })),
    ],
    ["the check never arrives", () => Promise.reject(new TypeError("Failed to fetch"))],
  ])("goes on as nobody in particular where %s, forgetting the key before PostHog loads", async (_why, answer) => {
    localStorage.setItem(KEY_KEPT, KEY);
    vi.stubGlobal("fetch", contractChecked("public", answer));
    startSiteUsage();
    await vi.waitFor(() => {
      expect(usage.startUsage).toHaveBeenCalled();
    });
    expect(called()).toEqual(["forgetUsage", "startUsage"]);
    expect(localStorage.getItem(KEY_KEPT)).toBeNull();
  });

  it("goes on as nobody in particular where the check has no answer in three seconds", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      localStorage.setItem(KEY_KEPT, KEY);
      const never = (_path: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => {
            reject(new DOMException("aborted", "AbortError"));
          });
        });
      vi.stubGlobal("fetch", contractChecked("public", never));
      startSiteUsage();
      await vi.advanceTimersByTimeAsync(2_900);
      expect(usage.startUsage).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(200);
      expect(called()).toEqual(["forgetUsage", "startUsage"]);
    } finally {
      vi.useRealTimers();
    }
  });

  // Nothing is measured under it while they decline, so none is kept.
  it("keeps no key for a visitor who declined, and lets go of whoever this browser was joined to", () => {
    localStorage.setItem(CONSENT_KEY, "denied");
    provedVisitor(KEY);
    expect(usage.identifyUsage).not.toHaveBeenCalled();
    expect(usage.forgetUsage).toHaveBeenCalled();
    expect(localStorage.getItem(KEY_KEPT)).toBeNull();
  });

  it("asks nothing of the API once the visitor has declined", () => {
    localStorage.setItem(KEY_KEPT, KEY);
    localStorage.setItem(CONSENT_KEY, "denied");
    const asked = vi.fn();
    vi.stubGlobal("fetch", contractChecked("public", asked));
    startSiteUsage();
    expect(asked).not.toHaveBeenCalled();
  });
});

describe("the cookie bar", () => {
  it("stops PostHog at a Decline, and lets it go on at an Accept", () => {
    localStorage.setItem(KEY_KEPT, KEY);
    answerConsent("denied");
    expect(usage.stopUsage).toHaveBeenCalledTimes(1);
    // The key a proved number is measured under goes too, the site's copy and PostHog's: nothing is kept for measuring
    // once they decline.
    expect(usage.forgetUsage).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(KEY_KEPT)).toBeNull();
    answerConsent("granted");
    expect(usage.resumeUsage).toHaveBeenCalledTimes(1);
  });
});

describe("track", () => {
  it("tells PostHog an event without the area or the hashed number", () => {
    track({ name: "booking_confirmed", page: "book", area: "Sector 56", window: "morning", state: "booked" });
    track({ name: "generate_lead", page: "book", event_id: "e1", phone_hash: "abc123" });
    // A city page's hero: its page, and nothing of where on it.
    track({ name: "generate_lead", page: "city", form_location: "hero", event_id: "e2", phone_hash: "def456" });
    track({ name: "waitlist_submitted", page: "invite", area: "Bandra" });
    track({ name: "call_click", page_path: "/r/AB12CD" });
    expect(usage.captureUsage.mock.calls).toEqual([
      ["booking_confirmed", { page: "book", window: "morning", state: "booked" }],
      ["generate_lead", { page: "book" }],
      ["generate_lead", { page: "city" }],
      ["waitlist_submitted", { page: "invite" }],
      ["call_click", {}],
    ]);
  });
});

// A field added to an event fails here until it is added to the list, where a reviewer sees it: none may hold a name,
// a number, an area or an address.
describe("SiteUsageEvent", () => {
  it("holds a name and nothing personal", () => {
    expectTypeOf<
      Exclude<KeysOf<SiteUsageEvent>, "name" | "page" | "state" | "window" | "step" | "served" | "failure_code">
    >().toEqualTypeOf<never>();
  });
});
