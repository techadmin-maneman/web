// PostHog itself, as packages/web-kit/usage-library.ts drives it: the visitor's answer, ours to keep, holds whatever
// PostHog kept in this browser from an earlier page and through a forget, which clears PostHog's own record of it. The
// events PostHog would send are read where they leave it (before_send), and none goes further.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startLibrary, type LibraryStart } from "../../packages/web-kit/usage-library.ts";
import { contractChecked } from "./contract-fetch.ts";

const reached = vi.hoisted(() => [] as string[]);

/** Whatever PostHog asks of our host: nothing, as every event stops at before_send. */
const asked = vi.fn(() => undefined);

vi.mock("../../packages/web-kit/usage-address.ts", () => ({
  cleanUsageEvent: (event: { event: string } | null) => {
    if (event !== null) reached.push(event.event);
    return null;
  },
}));

const start = (optedOut: boolean): LibraryStart => ({
  project: { token: "phc_library_test", recordingRate: 1, keepBots: true },
  maskAllText: true,
  ownOrigin: "https://app.maneman.test",
  record: false,
  optedOut,
  viewed: null,
});

/** Whether an event captured now reaches PostHog's sending. */
function sends(library: ReturnType<typeof startLibrary>): boolean {
  reached.length = 0;
  library.capture("screen_opened");
  return reached.includes("screen_opened");
}

beforeEach(() => {
  // jsdom's storage: a Node with a localStorage of its own (25 on) hides it. CI's Node (.nvmrc) has none.
  const { jsdom } = globalThis as unknown as { jsdom?: { window: Window } };
  if (jsdom !== undefined) vi.stubGlobal("localStorage", jsdom.window.localStorage);
  localStorage.clear();
  vi.stubGlobal("fetch", contractChecked("client", asked));
});

afterEach(() => {
  expect(asked).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

describe("the visitor's answer", () => {
  it("keeps a visitor who declined unmeasured through a forget", () => {
    const library = startLibrary(start(false));
    expect(sends(library)).toBe(true);
    library.stop();
    library.forget();
    expect(sends(library)).toBe(false);
  });

  it("keeps a measured visitor measured through a forget, though the page started them declined", () => {
    const library = startLibrary(start(true));
    expect(sends(library)).toBe(false);
    library.resume();
    library.forget();
    expect(sends(library)).toBe(true);
  });

  it("starts declined when told to, though an earlier page in this browser was measured", () => {
    // Off, then on again: PostHog keeps that last answer in the browser, as it would after a Decline then an Accept.
    const earlier = startLibrary(start(false));
    earlier.stop();
    earlier.resume();
    expect(sends(startLibrary(start(true)))).toBe(false);
  });

  it("starts measured when told to, though an earlier page in this browser declined", () => {
    startLibrary(start(false)).stop();
    expect(sends(startLibrary(start(false)))).toBe(true);
  });
});
