// GA4's IDs for this visitor, read from its cookies and sent with the try-on's claim (site/src/lib/analytics.ts; ADR
// 0362), so the look shared, which only the server learns of, is put on the visitor who made it. The tests' build has
// no GA4 stream, so they are given one. Every ID here is made up.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { answerConsent, gaIds } from "../../site/src/lib/analytics.ts";

vi.mock("../../site/src/lib/analytics-ids.ts", async (original) => {
  const actual = await original<typeof import("../../site/src/lib/analytics-ids.ts")>();
  return {
    ...actual,
    ANALYTICS_IDS: { ...actual.ANALYTICS_IDS, local: { ga4: "G-TEST12345", googleAds: null, metaPixel: null } },
  };
});

const CLIENT = "_ga=GA1.1.1234567890.1764750000";

beforeEach(() => {
  // jsdom's storage: a Node with a localStorage of its own (25 on) hides it. CI's Node (.nvmrc) has none.
  const { jsdom } = globalThis as unknown as { jsdom?: { window: Window } };
  if (jsdom !== undefined) vi.stubGlobal("localStorage", jsdom.window.localStorage);
  localStorage.clear();
  Reflect.set(window, "dataLayer", []);
});

describe("GA4's IDs for the claim", () => {
  it("reads the client ID from the _ga cookie", () => {
    expect(gaIds(CLIENT)).toEqual({ clientId: "1234567890.1764750000", sessionId: null });
  });

  it("reads the session ID from the stream's cookie, in its GS1 form and its GS2 form", () => {
    expect(gaIds(`${CLIENT}; _ga_TEST12345=GS1.1.1764750000.1.1.1764750100.0.0.0`)).toEqual({
      clientId: "1234567890.1764750000",
      sessionId: "1764750000",
    });
    expect(gaIds(`${CLIENT}; _ga_TEST12345=GS2.1.s1764750000$o1$g1$t1764750100$j0$l0$h0`)).toEqual({
      clientId: "1234567890.1764750000",
      sessionId: "1764750000",
    });
  });

  it("is nothing once the visitor declines the cookie bar", () => {
    answerConsent("denied");
    expect(gaIds(`${CLIENT}; _ga_TEST12345=GS2.1.s1764750000$o1`)).toBeNull();
  });

  it("is nothing without a _ga cookie", () => {
    expect(gaIds("_ga_TEST12345=GS2.1.s1764750000$o1; other=1")).toBeNull();
    expect(gaIds("")).toBeNull();
  });
});
