// The usage module (packages/web-kit/usage.ts): PostHog loads once the page has settled, as its own chunk, and what the
// page asked of it before then is kept, in order, up to a limit. A chunk that never comes (an ad blocker, a dropped
// connection) costs the page nothing: no error, no unhandled rejection. A Decline before the chunk arrives starts it
// already stopped. The page's first view is told before then, so a visitor who leaves sooner is counted; what it holds
// is ./web-kit-usage-first-view.test.ts's, and the options PostHog starts with ./web-kit-usage-options.test.ts's.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LibraryStart, UsageLibrary } from "../../packages/web-kit/usage-library.ts";
import { FIRST_VIEW_SETTLE_MS, USAGE_SETTLE_MS } from "../../packages/web-kit/usage.ts";

const LIBRARY = "../../packages/web-kit/usage-library.ts";
const RECORDER = "../../packages/web-kit/usage-recorder.ts";
const PROJECT = { token: "phc_not_sent", recordingRate: 1, keepBots: true };

interface Loaded {
  usage: typeof import("../../packages/web-kit/usage.ts");
  library: Record<keyof UsageLibrary, ReturnType<typeof vi.fn>>;
  /** What the library was asked, in order: each event's name, and "identify". */
  asked: string[];
  startLibrary: ReturnType<typeof vi.fn>;
  recorder: ReturnType<typeof vi.fn>;
}

/** Which chunks never arrive, as an ad blocker or a lost connection leaves them. */
type Refused = "library" | "recorder" | null;

/** A fresh usage module, its chunks faked: loaded, or refused. */
async function load(refused: Refused = null): Promise<Loaded> {
  vi.resetModules();
  const asked: string[] = [];
  const library = {
    capture: vi.fn((name: string) => asked.push(name)),
    identify: vi.fn(() => asked.push("identify")),
    stop: vi.fn(),
    resume: vi.fn(),
    forget: vi.fn(),
  };
  const startLibrary = vi.fn((_start: LibraryStart): UsageLibrary => library);
  const recorder = vi.fn();
  vi.doMock(LIBRARY, () => {
    if (refused === "library") throw new Error("blocked");
    return { startLibrary };
  });
  vi.doMock(RECORDER, () => {
    if (refused === "recorder") throw new Error("blocked");
    recorder();
    return {};
  });
  const usage = await import("../../packages/web-kit/usage.ts");
  return { usage, library, asked, startLibrary, recorder };
}

/** As long as PostHog waits after the page's load, on the faked clock. */
const settle = () => vi.advanceTimersByTimeAsync(USAGE_SETTLE_MS);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const { jsdom } = globalThis as unknown as { jsdom?: { window: Window } };
  if (jsdom !== undefined) {
    vi.stubGlobal("localStorage", jsdom.window.localStorage);
    vi.stubGlobal("sessionStorage", jsdom.window.sessionStorage);
  }
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.doUnmock(LIBRARY);
  vi.doUnmock(RECORDER);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("startUsage", () => {
  // Its parse, its start and the recorder's first copy of the page take a slow phone a few hundred milliseconds, which
  // Lighthouse counted as blocking time while they ran as soon as the page went idle (docs/posthog/PLAN.md, Task 5).
  it("waits five seconds after the page's load, so none of its work is part of the first view", async () => {
    const { usage, startLibrary } = await load();
    usage.startUsage({ project: PROJECT, maskAllText: false });
    await vi.advanceTimersByTimeAsync(4_900);
    expect(startLibrary).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    await vi.waitFor(() => {
      expect(startLibrary).toHaveBeenCalledTimes(1);
    });
  });

  it("replays what was asked before the chunk arrived, in order", async () => {
    const { usage, library, asked, startLibrary } = await load();
    usage.captureUsage("first", { step: "form" });
    usage.identifyUsage("a".repeat(32));
    usage.startUsage({ project: PROJECT, maskAllText: false });
    usage.captureUsage("second");
    await settle();
    await vi.waitFor(() => {
      expect(startLibrary).toHaveBeenCalledTimes(1);
    });
    expect(asked).toEqual(["first", "identify", "second"]);
    expect(library.capture.mock.calls).toEqual([
      ["first", { step: "form" }],
      ["second", undefined],
    ]);
    expect(library.identify).toHaveBeenCalledWith("a".repeat(32));
  });

  it("keeps no more than 50 calls while the chunk is on its way", async () => {
    const { usage, library, startLibrary } = await load();
    for (let n = 1; n <= 51; n += 1) usage.captureUsage(`event_${String(n)}`);
    usage.startUsage({ project: PROJECT, maskAllText: false });
    await settle();
    await vi.waitFor(() => {
      expect(startLibrary).toHaveBeenCalled();
    });
    expect(library.capture).toHaveBeenCalledTimes(50);
    expect(library.capture).not.toHaveBeenCalledWith("event_51", undefined);
  });

  it("goes quietly when the chunk never comes", async () => {
    const unhandled = vi.fn();
    window.addEventListener("unhandledrejection", unhandled);
    const { usage } = await load("library");
    expect(() => {
      usage.startUsage({ project: PROJECT, maskAllText: false });
    }).not.toThrow();
    for (let n = 1; n <= 80; n += 1) usage.captureUsage(`event_${String(n)}`);
    await settle();
    // The refused chunk's rejection, given real time to surface.
    vi.useRealTimers();
    await new Promise((surfaced) => setTimeout(surfaced, 50));
    expect(unhandled).not.toHaveBeenCalled();
    window.removeEventListener("unhandledrejection", unhandled);
  });

  it("starts stopped when the visitor declined before the chunk arrived, and sends nothing asked before", async () => {
    const { usage, library, startLibrary } = await load();
    usage.captureUsage("before_the_decline");
    usage.stopUsage();
    usage.captureUsage("after_the_decline");
    usage.startUsage({ project: PROJECT, maskAllText: false });
    await settle();
    await vi.waitFor(() => {
      expect(startLibrary).toHaveBeenCalled();
    });
    expect(startLibrary.mock.calls[0]?.[0]).toMatchObject({ optedOut: true });
    expect(library.capture).not.toHaveBeenCalled();
  });

  it("starts once however often it is asked", async () => {
    const { usage, startLibrary } = await load();
    usage.startUsage({ project: PROJECT, maskAllText: false });
    usage.startUsage({ project: PROJECT, maskAllText: false });
    await settle();
    await vi.waitFor(() => {
      expect(startLibrary).toHaveBeenCalled();
    });
    await vi.advanceTimersByTimeAsync(20);
    expect(startLibrary).toHaveBeenCalledTimes(1);
  });

  it("loads the recorder only for a session picked to be recorded, and keeps that choice for the tab", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0.9);
    const first = await load();
    first.usage.startUsage({ project: { ...PROJECT, recordingRate: 0.5 }, maskAllText: false });
    await settle();
    await vi.waitFor(() => {
      expect(first.startLibrary).toHaveBeenCalled();
    });
    expect(first.recorder).not.toHaveBeenCalled();
    expect(first.startLibrary.mock.calls[0]?.[0]).toMatchObject({ record: false });

    vi.spyOn(Math, "random").mockReturnValue(0.1);
    const second = await load();
    second.usage.startUsage({ project: { ...PROJECT, recordingRate: 0.5 }, maskAllText: false });
    await settle();
    await vi.waitFor(() => {
      expect(second.startLibrary).toHaveBeenCalled();
    });
    expect(second.startLibrary.mock.calls[0]?.[0]).toMatchObject({ record: false });
  });

  it("loads the recorder before the library when the session is recorded", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0.1);
    const { usage, recorder, startLibrary } = await load();
    usage.startUsage({ project: { ...PROJECT, recordingRate: 0.5 }, maskAllText: false });
    await settle();
    await vi.waitFor(() => {
      expect(startLibrary).toHaveBeenCalled();
    });
    expect(recorder).toHaveBeenCalledTimes(1);
    expect(startLibrary.mock.calls[0]?.[0]).toMatchObject({ record: true });
  });

  it("measures a visitor whose recorder never comes, unrecorded", async () => {
    const { usage, library, startLibrary } = await load("recorder");
    usage.startUsage({ project: PROJECT, maskAllText: false });
    usage.captureUsage("whatsapp_click");
    await settle();
    await vi.waitFor(() => {
      expect(startLibrary).toHaveBeenCalled();
    });
    expect(startLibrary.mock.calls[0]?.[0]).toMatchObject({ record: false });
    expect(library.capture).toHaveBeenCalledWith("whatsapp_click", undefined);
  });

  it("starts unrecorded where the recorder is still on its way after ten seconds", async () => {
    const { usage, startLibrary } = await load();
    vi.doMock(RECORDER, () => new Promise(() => undefined));
    usage.startUsage({ project: PROJECT, maskAllText: false });
    await settle();
    await vi.advanceTimersByTimeAsync(9_000);
    expect(startLibrary).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);
    await vi.waitFor(() => {
      expect(startLibrary).toHaveBeenCalled();
    });
    expect(startLibrary.mock.calls[0]?.[0]).toMatchObject({ record: false });
  });

  it("forgets this browser's PostHog person before the chunk arrives", async () => {
    localStorage.setItem("ph_phc_not_sent_posthog", '{"distinct_id":"someone"}');
    localStorage.setItem("mm-ad-consent", "granted");
    const { usage } = await load();
    usage.forgetUsage();
    expect(localStorage.getItem("ph_phc_not_sent_posthog")).toBeNull();
    expect(localStorage.getItem("mm-ad-consent")).toBe("granted");
  });

  it("tells a running library to stop, resume and forget", async () => {
    const { usage, library, startLibrary } = await load();
    usage.startUsage({ project: PROJECT, maskAllText: false });
    await settle();
    await vi.waitFor(() => {
      expect(startLibrary).toHaveBeenCalled();
    });
    usage.stopUsage();
    usage.captureUsage("while_stopped");
    usage.resumeUsage();
    usage.forgetUsage();
    expect(library.stop).toHaveBeenCalledTimes(1);
    expect(library.resume).toHaveBeenCalledTimes(1);
    expect(library.forget).toHaveBeenCalledTimes(1);
    expect(library.capture).not.toHaveBeenCalledWith("while_stopped", undefined);
  });
});

describe("the page's first view", () => {
  const told = vi.fn((_project: typeof PROJECT, _origin: string, _stillTold: () => boolean) => "/areas/gurgaon");
  const chunk = () => Promise.resolve({ tellFirstView: told });
  const declined = vi.fn(() => false);
  const sameVisitor = vi.fn(() => true);
  const viewing = { project: PROJECT, maskAllText: false, declined, firstView: { chunk, sameVisitor } };
  /** Whether the view would be sent again now, had it not arrived. */
  const stillTold = () => told.mock.calls[0]?.[2]();
  const firstSettle = () => vi.advanceTimersByTimeAsync(FIRST_VIEW_SETTLE_MS);

  beforeEach(() => {
    told.mockClear();
    declined.mockReset().mockReturnValue(false);
    sameVisitor.mockReset().mockReturnValue(true);
  });

  // Most whom an ad brings had left before PostHog started, and were never counted.
  it("is told a second after the load, so a visitor gone before PostHog arrives is counted", async () => {
    const { usage, startLibrary } = await load();
    usage.startUsage(viewing);
    expect(told).not.toHaveBeenCalled();
    await firstSettle();
    expect(told).toHaveBeenCalledExactlyOnceWith(PROJECT, location.origin, expect.any(Function));
    expect(startLibrary).not.toHaveBeenCalled();
  });

  it("is told though the page's load never ends, held up by a slow tag", async () => {
    const loading = vi.spyOn(document, "readyState", "get").mockReturnValue("interactive");
    const { usage } = await load();
    usage.startUsage(viewing);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(told).not.toHaveBeenCalled();
    await firstSettle();
    expect(told).toHaveBeenCalledTimes(1);
    loading.mockRestore();
  });

  it("is told once though the page loads after all", async () => {
    const loading = vi.spyOn(document, "readyState", "get").mockReturnValue("interactive");
    const { usage } = await load();
    usage.startUsage(viewing);
    await vi.advanceTimersByTimeAsync(3_000);
    await firstSettle();
    window.dispatchEvent(new Event("load"));
    await firstSettle();
    expect(told).toHaveBeenCalledTimes(1);
    loading.mockRestore();
  });

  it("is PostHog's to tell where that arrives before the chunk does", async () => {
    const { usage, startLibrary } = await load();
    const late = Promise.withResolvers<undefined>();
    usage.startUsage({ ...viewing, firstView: { chunk: () => late.promise.then(chunk), sameVisitor } });
    await settle();
    await vi.waitFor(() => {
      expect(startLibrary).toHaveBeenCalled();
    });
    late.resolve(undefined);
    await firstSettle();
    expect(told).not.toHaveBeenCalled();
  });

  it("is left out of PostHog's own once it arrives", async () => {
    const { usage, startLibrary } = await load();
    usage.startUsage(viewing);
    await settle();
    await vi.waitFor(() => {
      expect(startLibrary).toHaveBeenCalled();
    });
    expect(startLibrary.mock.calls[0]?.[0]).toMatchObject({ viewed: "/areas/gurgaon" });
  });

  it("is PostHog's to tell where the app asks for none, and where this browser's person was forgotten since", async () => {
    const app = await load();
    app.usage.startUsage({ project: PROJECT, maskAllText: true });
    await settle();
    await vi.waitFor(() => {
      expect(app.startLibrary).toHaveBeenCalled();
    });
    expect(app.startLibrary.mock.calls[0]?.[0]).toMatchObject({ viewed: null });

    const site = await load();
    site.usage.startUsage(viewing);
    await firstSettle();
    site.usage.forgetUsage();
    await settle();
    await vi.waitFor(() => {
      expect(site.startLibrary).toHaveBeenCalled();
    });
    expect(site.startLibrary.mock.calls[0]?.[0]).toMatchObject({ viewed: null });
  });

  it("is never told of a visitor who declined first", async () => {
    const { usage } = await load();
    usage.startUsage(viewing);
    usage.stopUsage();
    await firstSettle();
    expect(told).not.toHaveBeenCalled();
  });

  // Declined on the next page, and back on this one, which the browser kept as it was left.
  it("is never told of one who declined on a page this one has not heard from, by us or by PostHog", async () => {
    const { usage, startLibrary } = await load();
    usage.startUsage(viewing);
    declined.mockReturnValue(true);
    await firstSettle();
    expect(told).not.toHaveBeenCalled();
    await settle();
    await vi.waitFor(() => {
      expect(startLibrary).toHaveBeenCalled();
    });
    expect(startLibrary.mock.calls[0]?.[0]).toMatchObject({ optedOut: true });
  });

  it("is sent again, where it did not arrive, only while the same visitor may be told of", async () => {
    const declining = await load();
    declining.usage.startUsage(viewing);
    await firstSettle();
    expect(stillTold()).toBe(true);
    declined.mockReturnValue(true);
    expect(stillTold()).toBe(false);
    declined.mockReturnValue(false);
    // Measurement turned off in the app, and the key let go on another page.
    sameVisitor.mockReturnValue(false);
    expect(stillTold()).toBe(false);
    sameVisitor.mockReturnValue(true);
    declining.usage.stopUsage();
    expect(stillTold()).toBe(false);

    // Whoever this browser was joined to is let go, PostHog here or not: it is not told of them again.
    for (const arrived of [false, true]) {
      told.mockClear();
      const { usage, startLibrary } = await load();
      usage.startUsage(viewing);
      await firstSettle();
      if (arrived) {
        await settle();
        await vi.waitFor(() => {
          expect(startLibrary).toHaveBeenCalled();
        });
      }
      usage.forgetUsage();
      expect(stillTold(), String(arrived)).toBe(false);
    }
  });

  it("costs the page nothing where its chunk never comes", async () => {
    const { usage, startLibrary } = await load();
    usage.startUsage({ ...viewing, firstView: { chunk: () => Promise.reject(new Error("blocked")), sameVisitor } });
    await settle();
    await vi.waitFor(() => {
      expect(startLibrary).toHaveBeenCalled();
    });
    expect(startLibrary.mock.calls[0]?.[0]).toMatchObject({ viewed: null });
  });
});
