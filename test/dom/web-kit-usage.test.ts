// The usage module (packages/web-kit/usage.ts): PostHog loads once the page has settled, as its own chunk, and what the
// page asked of it before then is kept, in order, up to a limit. A chunk that never comes (an ad blocker, a dropped
// connection) costs the page nothing: no error, no unhandled rejection. A Decline before the chunk arrives starts it
// already stopped. The options (packages/web-kit/usage-library.ts) mask what each surface must not show.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LibraryStart, UsageLibrary } from "../../packages/web-kit/usage-library.ts";
import { USAGE_PROJECTS } from "../../packages/web-kit/usage-ids.ts";
import { USAGE_SETTLE_MS } from "../../packages/web-kit/usage.ts";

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

/** A fresh usage module, its chunk faked: loaded, or refused as an ad blocker refuses it. */
async function load(refused = false): Promise<Loaded> {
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
    if (refused) throw new Error("blocked");
    return { startLibrary };
  });
  vi.doMock(RECORDER, () => {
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
    const { usage } = await load(true);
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

describe("libraryOptions", () => {
  const actual = () => vi.importActual<typeof import("../../packages/web-kit/usage-library.ts")>(LIBRARY);
  const start = (maskAllText: boolean): LibraryStart => ({
    project: PROJECT,
    maskAllText,
    ownOrigin: "https://maneman.in",
    record: true,
    optedOut: false,
  });

  it("masks every word and blanks every picture in the app", async () => {
    const { libraryOptions } = await actual();
    const options = libraryOptions(start(true));
    expect(options.session_recording).toMatchObject({
      maskAllInputs: true,
      maskTextSelector: "*",
      maskAllElementAttributes: true,
    });
    for (const blocked of ["img", "video", "canvas", "picture", ".ph-no-capture"]) {
      expect(options.session_recording?.blockSelector?.split(", ")).toContain(blocked);
    }
  });

  it("masks what is typed and what the visitor gave on the site, and leaves our own copy", async () => {
    const { libraryOptions } = await actual();
    const options = libraryOptions(start(false));
    expect(options.session_recording).toMatchObject({
      maskAllInputs: true,
      maskTextSelector: ".ph-no-capture",
      maskAllElementAttributes: false,
    });
    expect(options.session_recording?.blockSelector?.split(", ")).toEqual([".ph-no-capture", "canvas"]);
  });

  it.each([true, false])("keeps to this origin, local storage and named people (app: %s)", async (maskAllText) => {
    const { libraryOptions } = await actual();
    const options = libraryOptions(start(maskAllText));
    expect(options).toMatchObject({
      api_host: "https://maneman.in/api/usage",
      persistence: "localStorage",
      person_profiles: "identified_only",
      disable_external_dependency_loading: true,
      enable_recording_console_log: false,
      capture_performance: false,
      capture_exceptions: false,
      disable_surveys: true,
      advanced_disable_feature_flags: true,
      mask_all_text: true,
      mask_all_element_attributes: true,
      disable_session_recording: false,
      opt_out_capturing_by_default: false,
    });
    expect(options.session_recording).toMatchObject({ recordHeaders: false, recordBody: false });
    expect(typeof options.before_send).toBe("function");
  });

  it("cleans an event's addresses before it leaves", async () => {
    const { libraryOptions } = await actual();
    const send = libraryOptions(start(false)).before_send as (event: unknown) => unknown;
    const sent = send({ event: "$pageview", uuid: "u", properties: { $current_url: "https://maneman.in/r/AB12CD" } });
    expect(JSON.stringify(sent)).not.toContain("AB12CD");
  });

  it("keeps PostHog's filter of automated browsers in production alone", () => {
    expect(USAGE_PROJECTS.production.keepBots).toBe(false);
    expect(USAGE_PROJECTS.local).toMatchObject({ token: "phc_not_sent", keepBots: true });
    expect(USAGE_PROJECTS.staging).toMatchObject({ token: "phc_not_sent", keepBots: true });
  });
});
