// A page's first view, told before PostHog arrives (packages/web-kit/usage-first-view.ts): what it holds, when it is not
// told, and PostHog itself, the real library, going on under the same visitor and session with no second first view.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { tellFirstView } from "../../packages/web-kit/usage-first-view.ts";
import { startLibrary, type LibraryStart } from "../../packages/web-kit/usage-library.ts";
import { contractChecked } from "./contract-fetch.ts";

const ORIGIN = location.origin;
/** Each test's own project: a library started by an earlier one goes on writing under its own. */
let nth = 0;
let project = { token: "", recordingRate: 1, keepBots: true };
const keptKey = () => `ph_${project.token}_posthog`;
const MINUTE = 60_000;

interface Told {
  readonly event: string;
  readonly uuid: string;
  readonly timestamp: string;
  readonly properties: Record<string, unknown>;
}

// jsdom's storage, put back before the library is imported, as it looks once whether there is any: a Node with a
// localStorage of its own (25 on) hides it. CI's Node (.nvmrc) has none.
vi.hoisted(() => {
  const { jsdom } = globalThis as unknown as { jsdom?: { window: Window } };
  for (const storage of ["localStorage", "sessionStorage"] as const) {
    if (jsdom !== undefined)
      Object.defineProperty(globalThis, storage, { value: jsdom.window[storage], writable: true });
  }
});

/** The events the library would send, cleaned, read where they leave it; none goes further. */
const fromLibrary = vi.hoisted(() => [] as { event: string; properties: Record<string, unknown> }[]);
const atLibrary = vi.hoisted(() => ({ on: false }));

vi.mock("../../packages/web-kit/usage-address.ts", async (original) => {
  const actual = await original<typeof import("../../packages/web-kit/usage-address.ts")>();
  return {
    ...actual,
    cleanUsageEvent: (event: never, origin: string) => {
      if (!atLibrary.on) return actual.cleanUsageEvent(event, origin);
      fromLibrary.push(actual.cleanUsageEvent(event, origin));
      return null;
    },
  };
});

const sent = vi.fn((_url: string, _init: RequestInit) => Promise.resolve(Response.json({ status: 1 })));

/** The one event of a try, as PostHog would read it, and when it says it was sent. */
function tried(nth: number): { readonly event: Told; readonly sentAt: string } {
  const [url, init] = sent.mock.calls[nth] ?? [];
  expect(url).toBe(`${ORIGIN}/api/usage/e/`);
  expect(init).toMatchObject({ method: "POST", keepalive: true });
  const body = JSON.parse(init?.body as string) as { api_key: string; batch: Told[]; sent_at: string };
  expect(body.api_key).toBe(project.token);
  expect(body.batch).toHaveLength(1);
  const [event] = body.batch;
  if (event === undefined) throw new Error("no event was told");
  return { event, sentAt: body.sent_at };
}

/** The one event told, at the first try. */
function told(): Told {
  expect(sent).toHaveBeenCalledTimes(1);
  return tried(0).event;
}

const still = vi.fn(() => true);
const tellHere = () => tellFirstView(project, ORIGIN, still);
/** The next page of the same tab, opened from one of ours. */
function goOn(path: string): void {
  history.replaceState(null, "", path);
  vi.spyOn(document, "referrer", "get").mockReturnValue(`${ORIGIN}/areas/gurgaon`);
  sent.mockClear();
}

const kept = () => JSON.parse(localStorage.getItem(keptKey()) ?? "null") as Record<string, unknown> | null;

/** PostHog itself started on this page, and the events it would have sent by the time its own first view is due. */
async function libraryHere(viewed: string | null) {
  atLibrary.on = true;
  const start: LibraryStart = {
    project,
    maskAllText: false,
    ownOrigin: ORIGIN,
    record: false,
    optedOut: false,
    viewed,
  };
  const library = startLibrary(start);
  await new Promise((due) => setTimeout(due, 30));
  library.capture("whatsapp_click");
  // On localhost, as here, the library first marks its visitor as one of PostHog's test users.
  return fromLibrary.filter(({ event, properties }) => event !== "$set" && properties.token === project.token);
}

beforeEach(() => {
  nth += 1;
  project = { ...project, token: `phc_first_view_test_${String(nth)}` };
  localStorage.clear();
  sessionStorage.clear();
  sent.mockReset();
  fromLibrary.length = 0;
  atLibrary.on = false;
  vi.stubGlobal("fetch", contractChecked("public", sent));
  still.mockReset().mockReturnValue(true);
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  vi.spyOn(document, "referrer", "get").mockReturnValue("https://l.facebook.com/l.php?u=ours");
  history.replaceState(null, "", "/areas/gurgaon?utm_source=meta&utm_medium=cpc&fbclid=IwAR_click&name=Rohan#x");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("tellFirstView", () => {
  it("tells one $pageview with the ad that brought the visitor, under a visitor of no person", () => {
    expect(tellHere()).toBe("/areas/gurgaon");
    const { event, properties, timestamp } = told();
    expect(event).toBe("$pageview");
    expect(Date.parse(timestamp)).not.toBeNaN();
    expect(properties).toMatchObject({
      $pathname: "/areas/gurgaon",
      $host: location.host,
      utm_source: "meta",
      utm_medium: "cpc",
      $lib: "web",
      $referrer: "https://l.facebook.com",
      $referring_domain: "l.facebook.com",
      $process_person_profile: false,
      $is_identified: false,
      told_before_library: true,
    });
    // The shared code's own version reads as a library years out of date.
    expect(properties).not.toHaveProperty("$lib_version");
  });

  it("says nothing personal: no click ID, no other parameter, no fragment, and nothing searched for", () => {
    vi.spyOn(document, "referrer", "get").mockReturnValue("https://www.bing.com/search?q=alopecia");
    tellHere();
    const body = JSON.stringify(told());
    for (const personal of ["IwAR_click", "Rohan", "#x", "alopecia"]) expect(body).not.toContain(personal);
    const engine = { $search_engine: "bing", $session_entry_search_engine: "bing" };
    expect(told().properties).toMatchObject(engine);
    // Over the tab's next pages too.
    goOn("/book");
    tellHere();
    expect(told().properties).toMatchObject(engine);
  });

  // Left unread, the request stays open, and Lighthouse measured PostHog's own start as the page's: 124 ms of blocking
  // time on a city's page, from 7 (14 December 2026).
  it("reads the answer to its end", async () => {
    const answer = Response.json({ status: 1 });
    sent.mockResolvedValueOnce(answer);
    tellHere();
    await vi.waitFor(() => {
      expect(answer.bodyUsed).toBe(true);
    });
  });

  describe("that did not arrive", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });
    const REFUSALS = {
      400: { code: "invalid_request", fields: ["body"] },
      429: { code: "rate_limited" },
      503: { code: "unavailable" },
    };
    const refused = (status: keyof typeof REFUSALS) =>
      Response.json({ error: { ...REFUSALS[status], request_id: "r" } }, { status });

    // PostHog leaves out its own once ours is told, so one lost was a page nobody counted.
    it("is sent again, the same event with its new time of sending, until it does", async () => {
      sent.mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValueOnce(refused(503));
      tellHere();
      await vi.advanceTimersByTimeAsync(2_999);
      expect(sent).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      await vi.advanceTimersByTimeAsync(6_000);
      expect(sent).toHaveBeenCalledTimes(3);
      await vi.advanceTimersByTimeAsync(600_000);
      expect(sent).toHaveBeenCalledTimes(3);
      expect(tried(2).event).toEqual(tried(0).event);
      expect(Date.parse(tried(2).sentAt) - Date.parse(tried(0).sentAt)).toBe(9_000);
    });

    it("is sent again after one too many from its address, and never after a refusal of the event itself", async () => {
      sent.mockResolvedValueOnce(refused(429)).mockResolvedValueOnce(refused(400));
      tellHere();
      await vi.advanceTimersByTimeAsync(600_000);
      expect(sent).toHaveBeenCalledTimes(2);
    });

    it("is sent at once as the page goes, where it waits for its next try, and not where they declined", async () => {
      sent.mockResolvedValue(refused(503));
      tellHere();
      await vi.advanceTimersByTimeAsync(1_000);
      window.dispatchEvent(new Event("pagehide"));
      await vi.advanceTimersByTimeAsync(0);
      expect(sent).toHaveBeenCalledTimes(2);
      still.mockReturnValue(false);
      window.dispatchEvent(new Event("pagehide"));
      await vi.advanceTimersByTimeAsync(600_000);
      expect(sent).toHaveBeenCalledTimes(2);
    });

    it("is sent again after a try that hangs", async () => {
      sent.mockImplementationOnce(
        (_url, { signal }) =>
          new Promise((_answer, lost) => {
            signal?.addEventListener("abort", () => {
              lost(new DOMException("gave up", "AbortError"));
            });
          }),
      );
      tellHere();
      await vi.advanceTimersByTimeAsync(17_000);
      expect(sent).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(sent).toHaveBeenCalledTimes(2);
    });

    it("is let go after six tries, or once the visitor may not be told of", async () => {
      sent.mockImplementation(() => Promise.resolve(refused(503)));
      tellHere();
      await vi.advanceTimersByTimeAsync(600_000);
      expect(sent).toHaveBeenCalledTimes(6);
      sent.mockClear();
      tellHere();
      still.mockReturnValue(false);
      await vi.advanceTimersByTimeAsync(600_000);
      expect(sent).toHaveBeenCalledTimes(1);
    });
  });

  it("is told of nothing while the page is not on show, as one a machine opens behind another", () => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    expect(tellHere()).toBeNull();
    expect(sent).not.toHaveBeenCalled();
    expect(kept()).toBeNull();
  });

  it("leaves out a browser run by a program where the project does, and keeps it where it does not", () => {
    vi.stubGlobal("navigator", { userAgent: navigator.userAgent, vendor: "", language: "en", webdriver: true });
    expect(tellFirstView({ ...project, keepBots: false }, ORIGIN, still)).toBeNull();
    expect(sent).not.toHaveBeenCalled();
    expect(tellHere()).toBe("/areas/gurgaon");
  });

  it("tells nothing where the browser refuses storage, as PostHog would go on under another visitor", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => null,
      setItem: () => {
        throw new DOMException("refused", "SecurityError");
      },
    });
    expect(tellHere()).toBeNull();
    expect(sent).not.toHaveBeenCalled();
  });

  it("goes on under a visitor PostHog knows, in their session, and in a new one after half an hour or a day", () => {
    const now = Date.now();
    const known = { distinct_id: "a".repeat(32), $device_id: "device", $user_state: "identified", other: "kept" };
    const inSession = (lastActive: number, began = now - 40 * MINUTE) =>
      JSON.stringify({ ...known, $sesid: [lastActive, "session-1", began] });

    localStorage.setItem(keptKey(), inSession(now - 5 * MINUTE));
    tellHere();
    expect(told().properties).toMatchObject({
      distinct_id: known.distinct_id,
      $device_id: "device",
      $session_id: "session-1",
      $is_identified: true,
      $process_person_profile: true,
    });
    expect(kept()).toMatchObject(known);

    sent.mockClear();
    localStorage.setItem(keptKey(), inSession(now - 31 * MINUTE));
    tellHere();
    expect(told().properties.$session_id).not.toBe("session-1");

    // A tab never left alone for half an hour, begun the day before.
    sent.mockClear();
    localStorage.setItem(keptKey(), inSession(now - 5 * MINUTE, now - 24 * 60 * MINUTE));
    tellHere();
    expect(told().properties.$session_id).not.toBe("session-1");
  });

  it("counts a visitor who leaves two pages before PostHog arrives on either as one, in one session", () => {
    tellHere();
    const { distinct_id, $session_id } = told().properties;
    goOn("/book");
    expect(tellHere()).toBe("/book");
    expect(told().properties).toMatchObject({ distinct_id, $session_id });
  });

  it("says how the new session began, and not the one before", () => {
    tellHere();
    const [, session, began] = kept()?.$sesid as [number, string, number];
    goOn("/book");
    localStorage.setItem(keptKey(), JSON.stringify({ ...kept(), $sesid: [began - 31 * MINUTE, session, began] }));
    tellHere();
    expect(told().properties).toMatchObject({ $session_entry_pathname: "/book" });
  });

  // The second page's view had no ad, and our own page for what sent them.
  it("keeps the ad and the site that brought the visitor over their next pages, until another ad does", () => {
    const brought = { utm_source: "meta", utm_medium: "cpc", fbclid: "<masked>", $referring_domain: "l.facebook.com" };
    const entered = { $session_entry_pathname: "/areas/gurgaon", $session_entry_utm_source: "meta" };
    tellHere();
    expect(told().properties).toMatchObject({ ...brought, ...entered });
    goOn("/book");
    tellHere();
    expect(told().properties).toMatchObject({ ...brought, ...entered, $pathname: "/book" });
    goOn("/book?utm_source=google");
    tellHere();
    expect(told().properties).toMatchObject({ utm_source: "google", $session_entry_utm_source: "meta" });
    expect(told().properties).not.toHaveProperty("utm_medium");
  });
});

describe("PostHog, once it arrives", () => {
  it("goes on as the same visitor in the same session, and tells no first view of its own", async () => {
    const viewed = tellHere();
    const { distinct_id, $session_id, $device_id } = told().properties;
    expect(distinct_id).toEqual(expect.any(String));

    const events = await libraryHere(viewed);
    expect(events.map(({ event }) => event)).toEqual(["whatsapp_click"]);
    expect(events[0]?.properties).toMatchObject({ distinct_id, $session_id, $device_id });
  });

  it("tells its own first view where none was told", async () => {
    const events = await libraryHere(null);
    expect(events.map(({ event }) => event)).toEqual(["$pageview", "whatsapp_click"]);
  });

  // PostHog first arrived on the second page, and said the session had begun there, brought by nothing.
  it("goes on from how the session began, though it was not here for it", async () => {
    tellHere();
    goOn("/book");
    const [view] = await libraryHere(null);
    expect(view?.properties).toMatchObject({
      $pathname: "/book",
      utm_source: "meta",
      $session_entry_pathname: "/areas/gurgaon",
      $session_entry_utm_source: "meta",
      $referring_domain: "l.facebook.com",
    });
  });

  /**
   * What only the library can say, of itself, its recorder and its window; what differs from one event to the next; and
   * whether it makes a person, which it does of whoever is on localhost, as here.
   */
  const ITS_OWN =
    /^\$(sdk_|lib|config|initialization_time|configured_|recording_|session_recording|autocapture_|window_id|pageview_id|browser_type|insert_id|time$|process_person_profile)/;

  it.each([
    ["a visitor's first page", "https://l.facebook.com/l.php?u=ours"],
    ["their next", "https://l.facebook.com/l.php?u=ours"],
    ["the next of one who searched", "https://www.google.com/search?q=alopecia"],
  ])("is told of %s as it would tell it itself", async (page, from) => {
    vi.spyOn(document, "referrer", "get").mockReturnValue(from);
    if (page !== "a visitor's first page") {
      tellHere();
      goOn("/book");
    }
    tellHere();
    const { told_before_library: marked, ...ours } = told().properties;
    expect(marked).toBe(true);
    const [theirs] = await libraryHere(null);
    const said = (properties: Record<string, unknown> = {}) =>
      Object.fromEntries(Object.entries(properties).filter(([key, value]) => value !== null && !ITS_OWN.test(key)));
    expect(said(ours)).toEqual(said(theirs?.properties));
  });
});
