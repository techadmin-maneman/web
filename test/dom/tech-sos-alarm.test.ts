// Two or three SOS held one after another for one need of help (apps/tech/src/lib/sos.ts, apps/tech/src/frame/Safety.tsx):
// whatever order they are answered in, fail in or hang in, once ops have one nothing is said of the others, and after
// "I'm safe" nothing old speaks, to the technician or to ops. Each names the visit and the best place known, whatever
// became of the one before it.

import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Safety, UnsentSos } from "../../apps/tech/src/frame/Safety.tsx";
import { safety } from "../../apps/tech/src/content.ts";
import { type HeldOn, nowOnVisits, putAway, raiseSos, readSos, signedOutSos } from "../../apps/tech/src/lib/sos.ts";
import { keptUnsentSos } from "../../apps/tech/src/store/unsent-sos.ts";
import { contractChecked, notTheApi } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan, wordsInSight } from "./dialogs.ts";
import { FakeSos } from "./fake-sos.ts";

/** One of their own for each test: the app remembers what it knew of the last. */
let RAVI = "";
let technicians = 0;
const ID = "5e000000-0000-4000-8000-000000000001";
const RAISED = "2026-11-12T10:42:00.000Z";
const VISIT = "a1000000-0000-4000-8000-000000000001";
const OTHER = "a1000000-0000-4000-8000-000000000002";
const PLACE = { lat: 28.3988, lng: 77.07, accuracy_m: 12, at: RAISED };
/** What each SOS of one visit carries. */
const CARRIED = { job_id: VISIT, position: PLACE };

/** A phone that gives its place at once. */
const known = {
  getCurrentPosition: (found: PositionCallback) => {
    found({
      coords: { latitude: PLACE.lat, longitude: PLACE.lng, accuracy: PLACE.accuracy_m },
      timestamp: Date.parse(RAISED),
    } as GeolocationPosition);
  },
};

let page: HTMLDivElement;
let root: Root;
let api: FakeSos;
/** The requests on their way, in the order they left. */
let going: PromiseWithResolvers<Response>[];
let sent: RequestInit[];
let paths: string[];
/** What each SOS carried. */
let bodies: unknown[];
/** The signal is gone: a question to the API is not answered. */
let unanswered: boolean;
/** What becomes of "I'm safe", which reaches the API as it is said. */
let safeAnswer: () => Promise<Response>;
const vibrate = vi.fn(() => true);

const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

beforeEach(async () => {
  technicians += 1;
  RAVI = `7e000000-0000-4000-8000-${String(technicians).padStart(12, "0")}`;
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const { jsdom } = globalThis as unknown as { jsdom?: { window: Window } };
  if (jsdom !== undefined) vi.stubGlobal("localStorage", jsdom.window.localStorage);
  localStorage.clear();
  vi.useFakeTimers({ now: new Date(RAISED) });
  openDialogsAsJsdomCan();
  api = new FakeSos(() => ID);
  going = [];
  sent = [];
  paths = [];
  bodies = [];
  unanswered = false;
  safeAnswer = () => Promise.resolve(new Response(null, { status: 204 }));
  Reflect.set(navigator, "geolocation", known);
  vibrate.mockClear();
  Reflect.set(navigator, "vibrate", vibrate);
  vi.stubGlobal(
    "fetch",
    contractChecked("tech", (url: string, init?: RequestInit) => {
      const path = new URL(url, "https://tech.test").pathname;
      if (init?.method !== "POST" && unanswered) return Promise.reject(new TypeError("Failed to fetch"));
      if (init?.method !== "POST")
        return path === "/api/tech/sos" ? Promise.resolve(api.asked(url)) : Promise.resolve(notTheApi());
      paths.push(path);
      if (path.endsWith("/safe")) {
        api.safe(init);
        return safeAnswer();
      }
      if (path !== "/api/tech/sos") return Promise.resolve(notTheApi());
      bodies.push(JSON.parse(init.body as string));
      const request = Promise.withResolvers<Response>();
      init.signal?.addEventListener("abort", () => {
        request.reject(new DOMException("Aborted", "AbortError"));
      });
      going.push(request);
      sent.push(init);
      return request.promise;
    }),
  );
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
  act(() => {
    root.render(
      createElement(
        Fragment,
        null,
        createElement(UnsentSos, { key: "sos", technician: RAVI }),
        createElement(Safety, { key: "visit", jobId: VISIT }),
      ),
    );
  });
  act(() => {
    page.querySelector("button")?.click();
  });
  await pass(600);
});

afterEach(async () => {
  await pass(30_000);
  act(() => {
    root.unmount();
    putAway();
    signedOutSos();
    nowOnVisits([]);
  });
  page.remove();
  Reflect.deleteProperty(navigator, "vibrate");
  Reflect.deleteProperty(navigator, "geolocation");
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const said = () => document.querySelector("dialog[open]")?.textContent ?? "";
const inSight = () => wordsInSight(document.querySelector("dialog[open]"));

/** What a visit's own screen passes, and the sheet that opens by itself. */
const ON_VISIT: HeldOn = { on: "visit", jobId: VISIT };
const BY_ITSELF: HeldOn = { on: "alarm", jobId: null };

async function raise(times: number, heldOn = ON_VISIT): Promise<void> {
  for (let at = 0; at < times; at += 1) {
    act(() => {
      void raiseSos(heldOn);
    });
    await pass(100);
  }
}

/** The SOS held its three seconds in the sheet that is open. */
async function holdInTheSheet(): Promise<void> {
  const button = document.querySelector<HTMLButtonElement>("dialog[open] button[aria-describedby]");
  if (button === null) throw new Error("no SOS");
  button.setPointerCapture = () => undefined;
  act(() => {
    button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1 }));
  });
  await pass(3_000);
  act(() => {
    button.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1 }));
  });
  await pass(100);
}

type End = "answered" | "fails";
const ends: Record<End, (number: number) => void> = {
  answered: (number) => {
    going[number]?.resolve(api.raised(sent[number]));
  },
  fails: (number) => going[number]?.reject(new TypeError("Failed to fetch")),
};

/** Pressed, and no more. */
async function pressSafe(): Promise<void> {
  await pass(600);
  const button = document.querySelector<HTMLButtonElement>("dialog[open] button[data-unhurried]");
  expect(button?.textContent).toBe(safety.safe);
  act(() => {
    button?.click();
  });
  await pass(0);
}

async function saySafe(): Promise<void> {
  await pressSafe();
  expect(said()).toContain(safety.safeSaid);
}

type Step = readonly [number: number, End];

/** Every order in which some of `count` requests are answered or fail, the rest hanging until they are given up. */
function orders(count: number): Step[][] {
  const from = (left: readonly number[]): Step[][] => [
    [],
    ...left.flatMap((number) =>
      (["answered", "fails"] as const).flatMap((end) =>
        from(left.filter((one) => one !== number)).map((rest) => [[number, end] as const, ...rest]),
      ),
    ),
  ];
  return from([...Array(count).keys()]);
}

const named = (steps: Step[]) =>
  [steps.map(([number, end]) => `${String(number + 1)} ${end}`).join(", ") || "all hang", steps] as const;

describe.each([2, 3])("%i raised for one need of help", (count) => {
  it.each(orders(count).map(named))("%s", async (_, steps) => {
    await raise(count);
    expect(going).toHaveLength(count);
    let hasOne = false;
    for (const [number, end] of steps) {
      ends[end](number);
      await pass(100);
      hasOne ||= end === "answered";
      expect(said().includes(safety.sentBody)).toBe(hasOne);
      expect(said().includes(safety.failed)).toBe(!hasOne);
    }
    await pass(20_000);
    expect(said().includes(safety.sentBody)).toBe(hasOne);
    expect(said().includes(safety.failed)).toBe(!hasOne);
    expect(said()).not.toContain(safety.sending);
    expect(keptUnsentSos()).toEqual(
      hasOne ? null : expect.objectContaining({ job_id: VISIT, place: PLACE, technician_id: RAVI, read: false }),
    );
    expect(bodies).toEqual(Array(count).fill(CARRIED));
  });

  it.each(
    orders(count)
      .filter(([first]) => first?.[1] === "answered")
      .map(named),
  )('%s, "I’m safe" said after the first', async (_, [first, ...steps]) => {
    await raise(count);
    // The others had reached the API before they said so.
    if (first !== undefined) ends[first[1]](first[0]);
    const answers = new Map(steps.map(([number]) => [number, api.raised(sent[number])]));
    await saySafe();
    const quiet = () => {
      expect(said()).toContain(safety.safeSaid);
      for (const old of [safety.failed, safety.sentBody, safety.sending]) expect(said()).not.toContain(old);
      expect(keptUnsentSos()).toBeNull();
    };
    quiet();
    vibrate.mockClear();
    for (const [number, end] of steps) {
      if (end === "fails") ends.fails(number);
      else going[number]?.resolve(answers.get(number) ?? notTheApi());
      await pass(100);
      quiet();
    }
    await pass(20_000);
    quiet();
    expect(vibrate).not.toHaveBeenCalled();
    expect(bodies).toEqual(Array(count).fill(CARRIED));
  });
});

it("one still waiting for its place as they say they are safe never leaves: ops would be called again", async () => {
  await raise(1);
  Reflect.set(navigator, "geolocation", { getCurrentPosition: () => undefined });
  await raise(1);
  ends.answered(0);
  await saySafe();
  await pass(20_000);
  expect(paths.filter((path) => path === "/api/tech/sos")).toHaveLength(1);
  expect(api.open?.safe).toBe(true);
  expect(said()).toContain(safety.safeSaid);
});

it("says ops know they are safe, and is so, where one reaches them only after they were told: they named it", async () => {
  await raise(2);
  ends.answered(0);
  await saySafe();
  ends.answered(1);
  await pass(100);
  expect(api.open?.safe).toBe(true);
  expect(said()).toContain(safety.safeSaid);
});

it("held again after they said so is another alarm, and its failure is said", async () => {
  await raise(2);
  ends.answered(0);
  await saySafe();
  await raise(1);
  expect(inSight()).toContain(safety.sending);
  expect(said()).not.toContain(safety.safeSaid);
  ends.fails(1);
  await pass(100);
  expect(said()).not.toContain(safety.failed);
  api.handled();
  ends.fails(2);
  await pass(100);
  expect(inSight()).toContain(safety.failed);
});

it("held again after they said so and slow, its sheet closed, is said to be on its way, and nothing of the one before", async () => {
  await raise(1);
  ends.answered(0);
  await saySafe();
  await raise(1);
  await pass(600);
  act(() => {
    document.querySelector<HTMLElement>(`dialog[open] button[aria-label="${safety.close}"]`)?.click();
  });
  expect(said()).toBe("");
  await pass(5_000);
  expect(inSight()).toContain(safety.sending);
  expect(said()).not.toContain(safety.safeSaid);
});

it("held again after they said so, is on its way still where the signal comes back and only the one before is found", async () => {
  await raise(1);
  ends.answered(0);
  await saySafe();
  await raise(1);
  act(() => {
    window.dispatchEvent(new Event("online"));
  });
  await pass(100);
  expect(inSight()).toContain(safety.sending);
  expect(said()).not.toContain(safety.safeSaid);
});

it("is felt once, however many are answered", async () => {
  await raise(3);
  for (const number of [1, 0, 2]) ends.answered(number);
  await pass(100);
  expect(vibrate).toHaveBeenCalledTimes(1);
});

describe("what one names", () => {
  const noPlace = {
    getCurrentPosition: (_: unknown, failed: () => void) => {
      failed();
    },
  };

  it("held outside a visit, the alarm's own visit", async () => {
    await raise(1);
    await raise(1, BY_ITSELF);
    expect(bodies).toEqual([CARRIED, CARRIED]);
  });

  it("held outside a visit with no alarm, the visit under way, and none where there is none", async () => {
    await raise(1);
    ends.answered(0);
    await saySafe();
    await raise(1, BY_ITSELF);
    ends.answered(1);
    await saySafe();
    nowOnVisits([OTHER]);
    await raise(1, BY_ITSELF);
    expect(bodies.slice(1)).toEqual([
      { ...CARRIED, job_id: null },
      { ...CARRIED, job_id: OTHER },
    ]);
  });

  it.each([
    ["not known to be under way yet", []],
    ["missing from the day the phone keeps, with another under way", [OTHER]],
    ["with one before it never closed", [OTHER, VISIT]],
  ])("the visit whose screen it is held on, %s", async (_, underWay) => {
    nowOnVisits(underWay);
    await holdInTheSheet();
    expect(bodies).toEqual([CARRIED]);
  });

  it("another visit, held on its screen once they have gone on to it", async () => {
    await raise(1);
    ends.fails(0);
    await pass(100);
    await raise(1, { on: "visit", jobId: OTHER });
    expect(bodies).toEqual([CARRIED, { ...CARRIED, job_id: OTHER }]);
  });

  it.each([
    ["another under way", [OTHER]],
    ["that visit never closed and another under way", [OTHER, VISIT]],
    ["none under way", []],
  ])("the failed alarm's, held in the sheet that opens by itself to say so, with %s", async (_, underWay) => {
    act(() => {
      root.render(createElement(Fragment, null, createElement(UnsentSos, { key: "sos", technician: RAVI })));
    });
    await raise(1);
    nowOnVisits(underWay);
    ends.fails(0);
    await pass(600);
    expect(said()).toContain(safety.failed);
    await holdInTheSheet();
    expect(bodies).toEqual([CARRIED, CARRIED]);
  });

  it("the alarm's, held in that sheet after they said they are safe, with its visit under way still", async () => {
    await raise(1);
    ends.answered(0);
    await saySafe();
    nowOnVisits([OTHER, VISIT]);
    await raise(1, BY_ITSELF);
    expect(bodies).toEqual([CARRIED, CARRIED]);
  });

  it("the last place known, where the phone gives none now", async () => {
    await raise(1);
    Reflect.set(navigator, "geolocation", noPlace);
    await raise(1);
    expect(bodies).toEqual([CARRIED, CARRIED]);
  });

  it("no place at all once the last known is older than the API keeps one", async () => {
    await raise(1);
    ends.fails(0);
    await pass(100);
    vi.setSystemTime(Date.parse(RAISED) + 13 * 60 * 60_000);
    Reflect.set(navigator, "geolocation", noPlace);
    await raise(1);
    expect(bodies.at(-1)).toEqual({ ...CARRIED, position: null });
  });
});

describe('"I’m safe" and its answer', () => {
  const lost = () => Promise.reject(new TypeError("Failed to fetch"));

  it("lost once ops have it, says ops know, with the SOS there to hold", async () => {
    await raise(1);
    ends.answered(0);
    safeAnswer = lost;
    await pressSafe();
    expect(said()).toContain(safety.safeSaid);
    expect(said()).not.toContain(safety.safeFailed);
    expect(document.querySelector("dialog[open] button[aria-describedby]")).not.toBeNull();
  });

  it("lost, and the question after it, says so until it can be asked, and then only that ops know: the alarm is over", async () => {
    await raise(1);
    ends.answered(0);
    safeAnswer = lost;
    unanswered = true;
    await pressSafe();
    expect(said()).toContain(safety.safeFailed);
    unanswered = false;
    window.dispatchEvent(new Event("online"));
    await pass(100);
    expect(said()).toContain(safety.safeSaid);
    expect(said()).not.toContain(safety.safeFailed);
    nowOnVisits([OTHER]);
    await raise(1, BY_ITSELF);
    expect(bodies.at(-1)).toEqual({ ...CARRIED, job_id: OTHER });
  });

  it("takes the keyboard to the sheet's title as the button goes, from the button and from nowhere else", async () => {
    await raise(1);
    ends.answered(0);
    await pass(0);
    const inSheet = <T extends HTMLElement>(what: string) => document.querySelector<T>(`dialog[open] ${what}`);
    inSheet("button[data-unhurried]")?.focus();
    await pressSafe();
    await pass(100);
    expect(said()).toContain(safety.safeSaid);
    expect(document.activeElement).toBe(inSheet("h2"));
    await raise(1);
    ends.answered(1);
    await pass(100);
    const cross = inSheet(`button[aria-label="${safety.close}"]`);
    cross?.focus();
    await pressSafe();
    await pass(100);
    expect(said()).toContain(safety.safeSaid);
    expect(document.activeElement).toBe(cross);
  });

  it("not come yet, shows it is on its way, and goes once however often it is pressed", async () => {
    await raise(1);
    ends.answered(0);
    const answer = Promise.withResolvers<Response>();
    safeAnswer = () => answer.promise;
    await pressSafe();
    expect(document.querySelector("dialog[open] button[data-unhurried]")?.getAttribute("aria-busy")).toBe("true");
    await pressSafe();
    expect(paths.filter((path) => path.endsWith("/safe"))).toHaveLength(1);
    answer.resolve(new Response(null, { status: 204 }));
    await pass(0);
    expect(said()).toContain(safety.safeSaid);
  });

  it("come late, says nothing over an SOS raised since", async () => {
    await raise(1);
    ends.answered(0);
    const answer = Promise.withResolvers<Response>();
    safeAnswer = () => answer.promise;
    await pressSafe();
    await act(() => readSos());
    await pass(1_000);
    await raise(1);
    ends.answered(1);
    await pass(100);
    expect(said()).toContain(safety.sentBody);
    answer.resolve(new Response(null, { status: 204 }));
    await pass(100);
    expect(api.open?.safe).toBe(false);
    expect(said()).toContain(safety.sentBody);
    expect(said()).not.toContain(safety.safeSaid);
  });

  it("come after a second SOS it named reached them, says ops know", async () => {
    await raise(2);
    ends.answered(0);
    const answer = Promise.withResolvers<Response>();
    safeAnswer = () => answer.promise;
    await pressSafe();
    await pass(1_000);
    ends.answered(1);
    await pass(100);
    answer.resolve(new Response(null, { status: 204 }));
    await pass(100);
    expect(said()).toContain(safety.safeSaid);
    expect(said()).not.toContain(safety.sentBody);
  });
});
