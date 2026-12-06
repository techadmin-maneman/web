// The site's use measured by PostHog (site/src/lib/usage.ts): it follows the cookie bar, starting unless the visitor
// declined, and a Decline stops it at once, in this tab and in any other open on the site. It never starts on /stop or
// a payment link's page, and what the tags are told of an event reaches it without the area or the number.

import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import type { SiteUsageEvent } from "../../site/src/lib/usage.ts";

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
const { startSiteUsage } = await import("../../site/src/lib/usage.ts");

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

  it("stops when the visitor declines in another tab", () => {
    startSiteUsage();
    window.dispatchEvent(new StorageEvent("storage", { key: CONSENT_KEY, newValue: "denied" }));
    expect(usage.stopUsage).toHaveBeenCalled();
  });
});

describe("the cookie bar", () => {
  it("stops PostHog at a Decline, and lets it go on at an Accept", () => {
    answerConsent("denied");
    expect(usage.stopUsage).toHaveBeenCalledTimes(1);
    answerConsent("granted");
    expect(usage.resumeUsage).toHaveBeenCalledTimes(1);
  });
});

describe("track", () => {
  it("tells PostHog an event without the area or the hashed number", () => {
    track({ name: "booking_confirmed", page: "book", area: "Sector 56", window: "morning", state: "booked" });
    track({ name: "generate_lead", page: "book", event_id: "e1", phone_hash: "abc123" });
    track({ name: "waitlist_submitted", page: "invite", area: "Bandra" });
    track({ name: "call_click", page_path: "/r/AB12CD" });
    expect(usage.captureUsage.mock.calls).toEqual([
      ["booking_confirmed", { page: "book", window: "morning", state: "booked" }],
      ["generate_lead", { page: "book" }],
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
