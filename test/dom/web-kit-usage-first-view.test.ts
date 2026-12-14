// A page's first view, told before PostHog arrives (packages/web-kit/usage-first-view.ts): what it holds, when it is not
// told, and PostHog itself, the real library, going on under the same visitor and session with no second first view.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { tellFirstView } from "../../packages/web-kit/usage-first-view.ts";
import { startLibrary, type LibraryStart } from "../../packages/web-kit/usage-library.ts";
import { contractChecked } from "./contract-fetch.ts";

const ORIGIN = location.origin;
const PROJECT = { token: "phc_first_view_test", recordingRate: 1, keepBots: true };
const KEPT = "ph_phc_first_view_test_posthog";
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

/** The one event told, as PostHog would read it. */
function told(): Told {
  expect(sent).toHaveBeenCalledTimes(1);
  const [url, init] = sent.mock.calls[0] ?? [];
  expect(url).toBe(`${ORIGIN}/api/usage/e/`);
  expect(init).toMatchObject({ method: "POST", keepalive: true });
  const body = JSON.parse(init?.body as string) as { api_key: string; batch: Told[] };
  expect(body.api_key).toBe(PROJECT.token);
  expect(body.batch).toHaveLength(1);
  const [event] = body.batch;
  if (event === undefined) throw new Error("no event was told");
  return event;
}

const kept = () => JSON.parse(localStorage.getItem(KEPT) ?? "null") as Record<string, unknown> | null;

/** PostHog itself started on this page, and the events it would have sent by the time its own first view is due. */
async function libraryHere(viewed: string | null) {
  atLibrary.on = true;
  const start: LibraryStart = {
    project: PROJECT,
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
  return fromLibrary.filter(({ event }) => event !== "$set");
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  sent.mockClear();
  fromLibrary.length = 0;
  atLibrary.on = false;
  vi.stubGlobal("fetch", contractChecked("public", sent));
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  history.replaceState(null, "", "/areas/gurgaon?utm_source=meta&utm_medium=cpc&fbclid=IwAR_click&name=Rohan#x");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("tellFirstView", () => {
  it("tells one $pageview with the ad that brought the visitor, under a visitor of no person", () => {
    expect(tellFirstView(PROJECT, ORIGIN)).toBe("/areas/gurgaon");
    const { event, properties, timestamp } = told();
    expect(event).toBe("$pageview");
    expect(Date.parse(timestamp)).not.toBeNaN();
    expect(properties).toMatchObject({
      $pathname: "/areas/gurgaon",
      $host: location.host,
      utm_source: "meta",
      utm_medium: "cpc",
      $lib: "web",
      $referrer: "$direct",
      $process_person_profile: false,
      $is_identified: false,
      told_before_library: true,
    });
  });

  it("says nothing the library would not: no click ID, no other parameter, no fragment", () => {
    tellFirstView(PROJECT, ORIGIN);
    const body = JSON.stringify(told());
    for (const personal of ["IwAR_click", "Rohan", "#x"]) expect(body).not.toContain(personal);
  });

  // Left unread, the request stays open, and Lighthouse measured PostHog's own start as the page's: 124 ms of blocking
  // time on a city's page, from 7 (14 December 2026).
  it("reads the answer to its end", async () => {
    const answer = Response.json({ status: 1 });
    sent.mockResolvedValueOnce(answer);
    tellFirstView(PROJECT, ORIGIN);
    await vi.waitFor(() => {
      expect(answer.bodyUsed).toBe(true);
    });
  });

  it("is told of nothing while the page is not on show, as one a machine opens behind another", () => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    expect(tellFirstView(PROJECT, ORIGIN)).toBeNull();
    expect(sent).not.toHaveBeenCalled();
    expect(kept()).toBeNull();
  });

  it("leaves out a browser run by a program where the project does, and keeps it where it does not", () => {
    vi.stubGlobal("navigator", { userAgent: navigator.userAgent, vendor: "", language: "en", webdriver: true });
    expect(tellFirstView({ ...PROJECT, keepBots: false }, ORIGIN)).toBeNull();
    expect(sent).not.toHaveBeenCalled();
    expect(tellFirstView(PROJECT, ORIGIN)).toBe("/areas/gurgaon");
  });

  it("tells nothing where the browser refuses storage, as PostHog would go on under another visitor", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => null,
      setItem: () => {
        throw new DOMException("refused", "SecurityError");
      },
    });
    expect(tellFirstView(PROJECT, ORIGIN)).toBeNull();
    expect(sent).not.toHaveBeenCalled();
  });

  it("goes on under a visitor PostHog knows, in their session, and in a new one after half an hour or a day", () => {
    const now = Date.now();
    const known = { distinct_id: "a".repeat(32), $device_id: "device", $user_state: "identified", other: "kept" };
    const inSession = (lastActive: number, began = now - 40 * MINUTE) =>
      JSON.stringify({ ...known, $sesid: [lastActive, "session-1", began] });

    localStorage.setItem(KEPT, inSession(now - 5 * MINUTE));
    tellFirstView(PROJECT, ORIGIN);
    expect(told().properties).toMatchObject({
      distinct_id: known.distinct_id,
      $device_id: "device",
      $session_id: "session-1",
      $is_identified: true,
      $process_person_profile: true,
    });
    expect(kept()).toMatchObject(known);

    sent.mockClear();
    localStorage.setItem(KEPT, inSession(now - 31 * MINUTE));
    tellFirstView(PROJECT, ORIGIN);
    expect(told().properties.$session_id).not.toBe("session-1");

    // A tab never left alone for half an hour, begun the day before.
    sent.mockClear();
    localStorage.setItem(KEPT, inSession(now - 5 * MINUTE, now - 24 * 60 * MINUTE));
    tellFirstView(PROJECT, ORIGIN);
    expect(told().properties.$session_id).not.toBe("session-1");
  });

  it("counts a visitor who leaves two pages before PostHog arrives on either as one, in one session", () => {
    tellFirstView(PROJECT, ORIGIN);
    const { distinct_id, $session_id } = told().properties;
    sent.mockClear();
    history.replaceState(null, "", "/book");
    expect(tellFirstView(PROJECT, ORIGIN)).toBe("/book");
    expect(told().properties).toMatchObject({ distinct_id, $session_id });
  });
});

describe("PostHog, once it arrives", () => {
  it("goes on as the same visitor in the same session, and tells no first view of its own", async () => {
    const viewed = tellFirstView(PROJECT, ORIGIN);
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

  it("is told of the view as it would tell it itself", async () => {
    tellFirstView(PROJECT, ORIGIN);
    const ours = told().properties;
    const [theirs] = await libraryHere(null);
    for (const key of [
      "$browser",
      "$device_type",
      "$current_url",
      "$host",
      "$pathname",
      "$referring_domain",
      "title",
    ]) {
      expect(ours[key], key).toEqual(theirs?.properties[key]);
    }
  });
});
