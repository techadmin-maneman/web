// What a page's address keeps before the tags load (site/src/lib/analytics.ts): the campaign tags, Google's own among
// them, which gtag reads for the visit's campaign; anything else, which could be a name or a number, is removed. GA4
// reported "Campaign data accuracy is affected by missing URL parameters" while gad_* and _gl were removed.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startAnalytics } from "../../site/src/lib/analytics.ts";

beforeEach(() => {
  // jsdom's storage: a Node with a localStorage of its own (25 on) hides it. CI's Node (.nvmrc) has none.
  const { jsdom } = globalThis as unknown as { jsdom?: { window: Window } };
  if (jsdom !== undefined) vi.stubGlobal("localStorage", jsdom.window.localStorage);
  localStorage.clear();
  Reflect.set(window, "dataLayer", []);
});

afterEach(() => {
  history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a landing address", () => {
  it("keeps Google's own campaign parameters for gtag, and loses anything that is not a campaign tag", () => {
    history.replaceState(null, "", "/?gad_source=1&gad_campaignid=24580003401&_gl=x&dclid=d1&name=Test");
    startAnalytics();
    const kept = new URLSearchParams(location.search);
    expect([kept.get("gad_source"), kept.get("gad_campaignid"), kept.get("_gl"), kept.get("dclid")]).toEqual([
      "1",
      "24580003401",
      "x",
      "d1",
    ]);
    expect(kept.has("name")).toBe(false);
  });

  // Instagram's and Facebook's browser writes the ad's tags onto each page opened after the landing (ADR 0399).
  it("loses the tags an ad's browser copied onto a page opened from another of ours", () => {
    vi.spyOn(document, "referrer", "get").mockReturnValue(`${location.origin}/areas/gurgaon`);
    history.replaceState(null, "", "/book?utm_source=meta&utm_medium=paid&utm_campaign=gurgaon-meta-launch");
    startAnalytics();
    expect(location.search).toBe("");
  });
});
