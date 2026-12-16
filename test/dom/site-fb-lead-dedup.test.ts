import { beforeEach, describe, expect, it, vi } from "vitest";
import { track } from "../../site/src/lib/analytics.ts";
import { captureAttribution, readAttribution } from "../../site/src/lib/visit.ts";

beforeEach(() => {
  const { jsdom } = globalThis as unknown as { jsdom?: { window: Window } };
  if (jsdom !== undefined) vi.stubGlobal("localStorage", jsdom.window.localStorage);
  localStorage.clear();
  Reflect.set(window, "dataLayer", []);
});

describe("Meta Lead deduplication and fbclid persistence", () => {
  it("fires fbq('track', 'Lead', {}, { eventID }) with the exact event_id sent to the server", () => {
    const fbq = vi.fn();
    Reflect.set(window, "fbq", fbq);
    const eventId = "5b2f7a1e-0c3d-4e8b-9a6f-2d1c0b9e8a7f";
    track({ name: "generate_lead", page: "book", event_id: eventId, phone_hash: null });
    expect(fbq).toHaveBeenCalledWith("track", "Lead", {}, { eventID: eventId });
  });

  it("keeps fbclid in attribution across visits even when no UTM parameters are present", () => {
    // First visit without fbclid sets mm_first_touch and mm_last_touch
    vi.stubGlobal("location", new URL("https://maneman.in/"));
    captureAttribution({ settleMs: 60_000 });
    expect(readAttribution()?.fbclid).toBeUndefined();

    // Second visit from a Meta ad click with ?fbclid= only (no utm_*)
    vi.stubGlobal("location", new URL("https://maneman.in/book?fbclid=IwAR_test_click_123"));
    captureAttribution({ settleMs: 60_000 });
    expect(readAttribution()?.fbclid).toBe("IwAR_test_click_123");
  });
});
