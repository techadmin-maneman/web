// An SOS that did not reach ops (apps/tech/src/lib/sos.ts, apps/tech/src/frame/Safety.tsx): said over whatever screen the
// technician is on by then, over any panel open on it, and after the app was closed, with when it was tried; never over
// one the API holds, nor to another technician; said no more once the technician puts it away, by its cross and nothing
// else, though its alarm stands. One that went with no sheet open is said as well.

import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Safety, UnsentSos } from "../../apps/tech/src/frame/Safety.tsx";
import { api } from "../../apps/tech/src/api.ts";
import { safety } from "../../apps/tech/src/content.ts";
import { onNewScreen, putAway, raiseSos, saySafe, signedOutSos, useSos } from "../../apps/tech/src/lib/sos.ts";
import { readPosition } from "../../apps/tech/src/lib/where.ts";
import { keepUnsentSos, keptUnsentSos } from "../../apps/tech/src/store/unsent-sos.ts";
import { Sheet } from "../../packages/ui/Sheet.tsx";
import { whenFree } from "../../packages/web-kit/mid-act.ts";
import { topmost } from "../../packages/ui/useModal.ts";
import { contractChecked, notTheApi } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";
import { plain } from "../node/front-ends/plain-text.ts";
import { renderHook } from "./render-hook.ts";

/** 4:12 pm in India. */
const TRIED = "2026-11-12T10:42:00.000Z";
/** One of their own for each test: the app remembers what it knew of the last. */
let RAVI = "";
let technicians = 0;
let SAMEER = "";
/** With no alarm of their own in any test. */
const MANOJ = "7e000000-0000-4000-8000-000000000003";
const VISIT = "a1000000-0000-4000-8000-000000000001";
const PLACE = { lat: 28.3988, lng: 77.07, accuracy_m: 12, at: TRIED };
/** The alarm as the phone keeps it. */
/** What the phone keeps of one, as an older build marked it too: with no key. */
const mark = () => ({
  key: null as string | null,
  at: TRIED,
  job_id: VISIT,
  technician_id: RAVI,
  place: null,
  read: false,
});
const keyed = () => ({ ...mark(), key: expect.any(String) as string });
const OWN = { id: "5e000000-0000-4000-8000-000000000001", sent_at: TRIED, safe: false, handled: false, holds: [] };

let page: HTMLDivElement;
let root: Root;
/** What each call is answered with, by its method: the SOS raised, and the one the API holds. */
let post: () => Promise<Response>;
let held: () => Promise<Response>;
let posts: number;
/** What each SOS carried. */
let bodies: unknown[];

const noAnswer = () => Promise.reject(new TypeError("Failed to fetch"));
const holds = (sos: typeof OWN | null) => () => Promise.resolve(Response.json({ sos }));
const raised = () => Promise.resolve(Response.json(OWN, { status: 201 }));

beforeEach(() => {
  technicians += 1;
  RAVI = `7e000000-0000-4000-8000-${String(technicians).padStart(12, "0")}`;
  SAMEER = `7f000000-0000-4000-8000-${String(technicians).padStart(12, "0")}`;
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  // jsdom's storage: a Node with a localStorage of its own (25 on) hides it. CI's Node (.nvmrc) has none.
  const { jsdom } = globalThis as unknown as { jsdom?: { window: Window } };
  if (jsdom !== undefined) vi.stubGlobal("localStorage", jsdom.window.localStorage);
  localStorage.clear();
  vi.useFakeTimers({ now: new Date(TRIED) });
  openDialogsAsJsdomCan();
  posts = 0;
  bodies = [];
  post = noAnswer;
  held = holds(null);
  vi.stubGlobal(
    "fetch",
    contractChecked("tech", (url: string, init?: RequestInit) => {
      if (!/\/api\/tech\/sos(\?hold=[\w-]+)?$/.test(url)) return Promise.resolve(notTheApi());
      if (init?.method !== "POST") return held();
      posts += 1;
      bodies.push(JSON.parse(init.body as string));
      return post();
    }),
  );
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(() => {
  act(() => {
    root.unmount();
    putAway();
    signedOutSos();
  });
  page.remove();
  Reflect.deleteProperty(navigator, "geolocation");
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** The app's frame, over a visit's screen or one with no shield, for whoever is signed in: null, the sign-in. */
const on = (screen: "visit" | "today", technician: string | null = RAVI) => {
  act(() => {
    root.render(
      createElement(
        Fragment,
        null,
        createElement(UnsentSos, { key: technician ?? "out", technician }),
        screen === "visit" ? createElement(Safety, { key: "visit", jobId: VISIT }) : null,
      ),
    );
  });
};

const wait = async (ms = 20_000) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};
const sheets = () => [...document.querySelectorAll("dialog[open]")].filter((one) => !one.closest("[data-leaving]"));
const said = () => sheets()[0]?.querySelector('[role="alert"]')?.textContent;
const NOT_SENT = `${safety.notSent("4:12 pm")}${safety.failed}`;

const raise = () => {
  act(() => {
    void raiseSos({ on: "visit", jobId: VISIT });
  });
};
const close = (sheet: Element | undefined = sheets()[0]) => {
  act(() => {
    sheet?.querySelector<HTMLButtonElement>(`button[aria-label="${safety.close}"]`)?.click();
    sheet?.dispatchEvent(new Event("close"));
  });
};

/** The SOS held its three seconds in the sheet that is open. */
const hold = async () => {
  const button = sheets()[0]?.querySelector<HTMLButtonElement>("button[aria-describedby]");
  if (button === null || button === undefined) throw new Error("no SOS");
  button.setPointerCapture = () => undefined;
  act(() => {
    button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1 }));
  });
  await wait(3000);
  act(() => {
    button.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1 }));
  });
  await wait(100);
};

describe("said", () => {
  it.each(["visit", "today"] as const)("on the screen the technician is on by then: %s", async (screen) => {
    on("visit");
    raise();
    on(screen);
    expect(sheets()).toHaveLength(0);
    await wait();
    expect(sheets()).toHaveLength(1);
    expect(said()).toBe(NOT_SENT);
  });

  it("once: closed, it is known, and its alarm stands for the next one held", async () => {
    on("today");
    raise();
    await wait();
    close();
    await wait();
    expect(sheets()).toHaveLength(0);
    expect(keptUnsentSos()).toEqual({ ...keyed(), read: true });
    act(() => {
      root.render(null);
    });
    on("today");
    await wait();
    expect(sheets()).toHaveLength(0);
  });

  it("as the app opens again: it is marked before it goes, with whose it is and the visit it was raised on", async () => {
    on("today");
    raise();
    expect(keptUnsentSos()).toEqual(keyed());
    await wait();
  });

  it("hours later with the time it was tried, and its day once that has gone", async () => {
    keepUnsentSos(mark());
    vi.setSystemTime(new Date("2026-11-12T16:30:00.000Z"));
    on("today");
    await wait();
    expect(said()).toBe(NOT_SENT);
    close();

    // Another's app, which knows nothing of the one before.
    RAVI = SAMEER;
    keepUnsentSos(mark());
    vi.setSystemTime(new Date("2026-11-13T04:00:00.000Z"));
    act(() => {
      root.render(null);
    });
    on("today");
    await wait();
    expect(plain(said() ?? "")).toContain("Not sent, Thu 12 Nov, 4:12 pm");
  });

  /** The frame's, and another panel on the screen with a box in it. */
  const withAnother = (another: boolean) => {
    act(() => {
      root.render(
        createElement(
          Fragment,
          null,
          createElement(UnsentSos, { key: RAVI, technician: RAVI }),
          another &&
            createElement(
              Sheet,
              { key: "other", title: "Another", closeLabel: "Close" },
              createElement("input", { defaultValue: "" }),
            ),
        ),
      );
    });
  };
  const box = () => document.querySelector("input");

  it("over another panel at once, which keeps what was typed in it", async () => {
    withAnother(true);
    const typed = box();
    if (typed === null) throw new Error("no box");
    typed.value = "Lace lifting at the left";
    raise();
    await wait();
    expect(topmost()?.textContent).toContain(safety.failed);
    close(topmost());
    expect(sheets().map((one) => one.querySelector("h2")?.textContent)).toEqual(["Another"]);
    expect(box()).toBe(typed);
    expect(typed.value).toBe("Lace lifting at the left");
  });

  it("over a panel that opens by itself once it is said", async () => {
    withAnother(false);
    raise();
    await wait();
    withAnother(true);
    expect(sheets()).toHaveLength(2);
    expect(topmost()?.textContent).toContain(safety.failed);
  });
});

it("never takes a later SOS for the one they said they were safe from", async () => {
  on("today");
  const told = Promise.withResolvers<Response>();
  let raisedYet = 0;
  vi.stubGlobal(
    "fetch",
    contractChecked("tech", (url, init) => {
      if (url.endsWith("/safe")) return told.promise;
      if (init.method !== "POST") return notTheApi();
      raisedYet += 1;
      const id = `5e000000-0000-4000-8000-00000000000${String(raisedYet)}`;
      return Response.json({ ...OWN, id, sent_at: new Date().toISOString() }, { status: 201 });
    }),
  );
  const { current, unmount } = renderHook(() => useSos());
  raise();
  await wait(4000);
  void saySafe();
  act(onNewScreen);
  raise();
  await wait(4000);
  expect(raisedYet).toBe(2);
  told.resolve(new Response(null, { status: 204 }));
  await wait(0);
  expect(current().sos).toMatchObject({ state: "sent", safe: "unsaid" });
  unmount();
});

describe("said to have gone, as the API holds it", () => {
  const SENT = `${safety.sent("4:12 pm")}${safety.sentBody}`;
  const gone = () => sheets().map((one) => one.querySelector('[role="status"]')?.textContent);

  it.each(["visit", "today"] as const)("with no sheet open, over %s", async (screen) => {
    post = raised;
    on(screen);
    raise();
    await wait();
    expect(gone()).toEqual([SENT]);
    expect(keptUnsentSos()).toBeNull();
    close();
    await wait();
    expect(sheets()).toHaveLength(0);
  });

  it("with the page held from before it goes until that is closed", async () => {
    const { promise, resolve } = Promise.withResolvers<Response>();
    post = () => promise;
    on("today");
    raise();
    const loadedAgain = vi.fn();
    whenFree(loadedAgain);
    await wait(1000);
    resolve(await raised());
    await wait(1000);
    expect(gone()).toEqual([SENT]);
    expect(loadedAgain).not.toHaveBeenCalled();
    close();
    await wait(500);
    expect(loadedAgain).toHaveBeenCalledTimes(1);
  });

  const again = {
    "the signal comes back": () => window.dispatchEvent(new Event("online")),
    "the phone is unlocked": () => document.dispatchEvent(new Event("visibilitychange")),
  };
  it.each(
    (["comes", "is lost"] as const).flatMap((how) =>
      (Object.keys(again) as (keyof typeof again)[]).map((when) => [when, how] as const),
    ),
  )("as %s, before its own answer %s, once and with the page held", async (when, how) => {
    const { promise, resolve, reject } = Promise.withResolvers<Response>();
    post = () => promise;
    on("today");
    raise();
    const loadedAgain = vi.fn();
    whenFree(loadedAgain);
    await wait(1000);
    held = holds(OWN);
    again[when]();
    await wait(1000);
    expect(gone()).toEqual([SENT]);
    expect(loadedAgain).not.toHaveBeenCalled();
    close();
    if (how === "comes") resolve(await raised());
    else reject(new TypeError("Failed to fetch"));
    await wait();
    expect(sheets()).toHaveLength(0);
    expect(loadedAgain).toHaveBeenCalledTimes(1);
  });

  it("once the signal comes back, where it was said not to have and that was closed", async () => {
    held = noAnswer;
    on("today");
    raise();
    await wait();
    expect(said()).toBe(NOT_SENT);
    close();
    await wait();
    expect(sheets()).toHaveLength(0);
    held = holds(OWN);
    again["the signal comes back"]();
    await wait(100);
    expect(gone()).toEqual([SENT]);
  });

  it("where its answer was lost", async () => {
    held = holds(OWN);
    on("today");
    raise();
    await wait();
    expect(gone()).toEqual([SENT]);
    expect(keptUnsentSos()).toBeNull();
  });

  it("where the sheet had read so, and the API cannot be asked by the time the answer is lost", async () => {
    const { promise, reject } = Promise.withResolvers<Response>();
    post = () => promise;
    held = holds(OWN);
    on("visit");
    raise();
    await wait(4000);
    act(() => {
      page.querySelector("button")?.click();
    });
    await wait(0);
    expect(sheets()[0]?.textContent).toContain(safety.sentBody);
    held = noAnswer;
    reject(new TypeError("Failed to fetch"));
    await wait();
    expect(sheets()[0]?.textContent).toContain(safety.sentBody);
    expect(said()).toBeUndefined();
  });

  it("as the app opens again", async () => {
    keepUnsentSos(mark());
    held = holds(OWN);
    on("today");
    await wait();
    expect(gone()).toEqual([SENT]);
    expect(keptUnsentSos()).toBeNull();
  });

  it("any more, once the signal comes back and it can be asked", async () => {
    held = noAnswer;
    on("today");
    raise();
    await wait();
    expect(said()).toBe(NOT_SENT);
    held = holds(OWN);
    window.dispatchEvent(new Event("online"));
    await wait(0);
    expect(said()).toBeUndefined();
    expect(sheets()[0]?.textContent).toContain(safety.sent("4:12 pm"));
  });
});

it("holds the page as the app opens, from before ops are asked what became of it until its sheet is closed", async () => {
  keepUnsentSos(mark());
  const { promise, reject } = Promise.withResolvers<Response>();
  held = () => promise;
  on("today");
  const loadedAgain = vi.fn();
  whenFree(loadedAgain);
  await wait(3000);
  expect(sheets()).toHaveLength(0);
  expect(loadedAgain).not.toHaveBeenCalled();
  reject(new TypeError("Failed to fetch"));
  // Past the moment a press on a sheet that has just opened does not count.
  await wait(1000);
  expect(said()).toBe(NOT_SENT);
  expect(loadedAgain).not.toHaveBeenCalled();
  close();
  await wait(500);
  expect(loadedAgain).toHaveBeenCalledTimes(1);
});

it("is said still where the API holds only one they said they are safe after", async () => {
  held = holds(null);
  on("today");
  raise();
  await wait();
  expect(said()).toBe(NOT_SENT);
});

it("is said as the app opens, though the shield asks before its own question is answered", async () => {
  keepUnsentSos(mark());
  const first = Promise.withResolvers<Response>();
  held = () => first.promise;
  on("visit");
  await wait(100);
  // A write in between, as the position of a visit under way: the next question is asked by itself.
  await api.position(VISIT, PLACE);
  held = holds(null);
  act(() => {
    page.querySelector("button")?.click();
  });
  await wait(100);
  first.resolve(Response.json({ sos: null }));
  await wait(100);
  expect(said()).toBe(NOT_SENT);
  expect(sheets()[0]?.textContent).not.toContain(safety.safeSaid);
});

it("goes at the second try, and says so in the same sheet", async () => {
  on("today");
  raise();
  await wait();
  post = raised;
  raise();
  expect(said()).toBeUndefined();
  await wait();
  expect(sheets()).toHaveLength(1);
  expect(sheets()[0]?.textContent).toContain(safety.sent("4:12 pm"));
  expect(keptUnsentSos()).toBeNull();
});

it("goes again though the one before is on its way, and one that reached ops is not undone by one that did not", async () => {
  const { promise, reject } = Promise.withResolvers<Response>();
  post = () => promise;
  on("visit");
  raise();
  await wait(4000);
  post = raised;
  raise();
  await wait(4000);
  expect(posts).toBe(2);
  reject(new TypeError("Failed to fetch"));
  held = noAnswer;
  await wait();
  expect(said()).toBeUndefined();
  expect(sheets()[0]?.textContent).toContain(safety.sentBody);
  expect(keptUnsentSos()).toBeNull();
});

it("keeps its alarm, put away, while another is on its way: one held from the sheet that opens again names its visit", async () => {
  const first = Promise.withResolvers<Response>();
  const second = Promise.withResolvers<Response>();
  on("today");
  for (const { promise } of [first, second]) {
    post = () => promise;
    raise();
    await wait(1000);
  }
  first.reject(new TypeError("Failed to fetch"));
  await wait(1000);
  expect(said()).toBe(NOT_SENT);
  close();
  expect(keptUnsentSos()).toEqual({ ...keyed(), at: "2026-11-12T10:42:01.000Z" });
  second.reject(new TypeError("Failed to fetch"));
  await wait();
  expect(said()).toBe(NOT_SENT);
  await hold();
  expect(bodies).toHaveLength(3);
  for (const body of bodies) expect(body).toMatchObject({ job_id: VISIT });
});

it("closed and read again since, one held from the sheet carries the visit and the place it was raised with", async () => {
  // Another than the tests before: the phone knows nothing of the alarm but its mark.
  keepUnsentSos({ ...mark(), technician_id: SAMEER, place: PLACE });
  on("today", SAMEER);
  await wait(1000);
  expect(said()).toBe(NOT_SENT);
  await hold();
  expect(bodies).toEqual([{ job_id: VISIT, position: PLACE }]);
});

it("keeps no place longer than the API does, nor an alarm that was read", () => {
  keepUnsentSos({ ...mark(), place: PLACE });
  vi.setSystemTime(Date.parse(TRIED) + 13 * 60 * 60_000);
  expect(keptUnsentSos()).toEqual(mark());
  expect(JSON.stringify(localStorage)).not.toContain(String(PLACE.lat));
  keepUnsentSos({ ...mark(), read: true });
  expect(keptUnsentSos()).toBeNull();
});

describe("saying it did not go", () => {
  const ways: readonly (readonly [string, (sheet: Element) => void])[] = [
    [
      "a tap outside",
      (sheet) => {
        const at = { bubbles: true, clientX: 5, clientY: 5 };
        sheet.dispatchEvent(new MouseEvent("pointerdown", at));
        sheet.dispatchEvent(new MouseEvent("click", at));
        if (!(sheet as HTMLDialogElement).open) sheet.dispatchEvent(new Event("close"));
      },
    ],
    [
      "Escape",
      (sheet) => {
        if (!sheet.dispatchEvent(new Event("cancel", { cancelable: true }))) return;
        (sheet as HTMLDialogElement).close();
        sheet.dispatchEvent(new Event("close"));
      },
    ],
    [
      "a phone's Back",
      (sheet) => {
        (sheet as HTMLDialogElement).close();
        sheet.dispatchEvent(new Event("close"));
      },
    ],
  ];

  it.each((["visit", "today"] as const).flatMap((screen) => ways.map((way) => [screen, ...way] as const)))(
    "over %s, stays through %s",
    async (screen, _, leave) => {
      on(screen);
      raise();
      await wait();
      act(() => {
        const [sheet] = sheets();
        if (sheet !== undefined) leave(sheet);
      });
      expect(said()).toBe(NOT_SENT);
      expect(keptUnsentSos()).not.toBeNull();
    },
  );

  it("stays through a press on its cross made as it opens, and goes by the next", async () => {
    keepUnsentSos(mark());
    on("today");
    await wait(400);
    expect(said()).toBe(NOT_SENT);
    close();
    expect(said()).toBe(NOT_SENT);
    await wait(500);
    close();
    expect(sheets()).toHaveLength(0);
    expect(keptUnsentSos()?.read).toBe(true);
  });
});

describe("the session ending", () => {
  const end = () => {
    act(signedOutSos);
  };

  it("after it failed, leaves it said over the sign-in with the calls alone, and again as they sign in", async () => {
    on("today");
    raise();
    await wait();
    end();
    on("today", null);
    await wait();
    expect(said()).toBe(NOT_SENT);
    expect(sheets()[0]?.querySelector("button[aria-describedby]")).toBeNull();
    expect(sheets()[0]?.querySelectorAll('a[href^="tel:"]')).toHaveLength(2);
    on("today", RAVI);
    await wait();
    expect(said()).toBe(NOT_SENT);
  });

  it("with the app closed since, is said over the sign-in with both calls, until its cross", async () => {
    keepUnsentSos(mark());
    held = () => Promise.reject(new Error("asked with nobody signed in"));
    on("today", null);
    expect(said()).toBe(NOT_SENT);
    expect(sheets()[0]?.querySelectorAll('a[href^="tel:"]')).toHaveLength(2);
    await wait(600);
    close();
    expect(sheets()).toHaveLength(0);
    expect(keptUnsentSos()?.read).toBe(true);
  });

  it("leaves nothing of it to another who signs in", async () => {
    on("today");
    raise();
    await wait();
    end();
    on("today", SAMEER);
    await wait();
    expect(sheets()).toHaveLength(0);
    expect(keptUnsentSos()).toBeNull();
  });

  it.each(["before", "after"] as const)(
    "gives another no place of theirs, read %s the other signs in",
    async (when) => {
      const fixes: PositionCallback[] = [];
      Reflect.set(navigator, "geolocation", { getCurrentPosition: (found: PositionCallback) => fixes.push(found) });
      const fix = () => {
        const { lat: latitude, lng: longitude, accuracy_m: accuracy } = PLACE;
        fixes[0]?.({ coords: { latitude, longitude, accuracy }, timestamp: Date.parse(TRIED) } as GeolocationPosition);
      };
      on("today");
      const reading = readPosition();
      if (when === "before") fix();
      end();
      on("today", MANOJ);
      await wait(100);
      if (when === "after") fix();
      expect(await reading).toEqual(PLACE);
      Reflect.set(navigator, "geolocation", {
        getCurrentPosition: (_: unknown, failed: () => void) => {
          failed();
        },
      });
      raise();
      await wait(100);
      expect(bodies).toEqual([{ job_id: VISIT, position: null }]);
      expect(keptUnsentSos()).toMatchObject({ technician_id: MANOJ, place: null });
    },
  );

  /** One raised, and signed out before its answer: `fail` gives it. */
  const signedOutAsItGoes = async () => {
    const { promise, reject } = Promise.withResolvers<Response>();
    post = () => promise;
    on("visit");
    raise();
    await wait(4000);
    end();
    on("today", null);
    return () => {
      reject(new TypeError("Failed to fetch"));
    };
  };

  it("gives another nothing the phone remembers of theirs, and them their own alarm again", async () => {
    const fixes = (found: PositionCallback) => {
      const { lat: latitude, lng: longitude, accuracy_m: accuracy } = PLACE;
      found({ coords: { latitude, longitude, accuracy }, timestamp: Date.parse(TRIED) } as GeolocationPosition);
    };
    const none = (_: unknown, failed: () => void) => {
      failed();
    };
    // A reading, an alarm, its mark, and a request on its way.
    Reflect.set(navigator, "geolocation", { getCurrentPosition: fixes });
    const fail = await signedOutAsItGoes();
    Reflect.set(navigator, "geolocation", { getCurrentPosition: none });
    on("today", MANOJ);
    await wait(100);
    // What is stored is all the app opened again would know.
    expect(JSON.stringify(localStorage)).not.toMatch(new RegExp([RAVI, VISIT, PLACE.lat].join("|")));
    const other = "a1000000-0000-4000-8000-000000000002";
    act(() => {
      void raiseSos({ on: "visit", jobId: other });
    });
    await wait(100);
    fail();
    await wait();
    expect(bodies).toEqual([
      { job_id: VISIT, position: PLACE },
      { job_id: other, position: null },
    ]);
    expect(keptUnsentSos()).toMatchObject({ technician_id: MANOJ, job_id: other, place: null });
    end();
    on("today", RAVI);
    act(() => {
      void raiseSos({ on: "alarm", jobId: null });
    });
    await wait(100);
    expect(bodies.at(-1)).toEqual({ job_id: VISIT, position: PLACE });
  });

  it("while it goes, is said over the sign-in with the calls alone, and again as they sign in", async () => {
    const fail = await signedOutAsItGoes();
    fail();
    await wait();
    expect(said()).toBe(NOT_SENT);
    expect(sheets()[0]?.querySelector("button[aria-describedby]")).toBeNull();
    expect(sheets()[0]?.querySelectorAll('a[href^="tel:"]')).toHaveLength(2);
    on("today", RAVI);
    await wait();
    expect(said()).toBe(NOT_SENT);
  });

  it("while it goes, says over the sign-in that it is on its way still, and then that it went", async () => {
    const { promise, resolve } = Promise.withResolvers<Response>();
    post = () => promise;
    on("visit");
    raise();
    await wait(1000);
    end();
    on("today", null);
    await wait(5000);
    expect(sheets()[0]?.textContent).toContain(safety.sending);
    expect(sheets()[0]?.querySelectorAll('a[href^="tel:"]')).toHaveLength(2);
    resolve(await raised());
    await wait(0);
    expect(sheets()[0]?.textContent).toContain(safety.sent("4:12 pm"));
    // "I'm safe" needs them signed in.
    expect(sheets()[0]?.textContent).not.toContain(safety.safe);
    expect(keptUnsentSos()).toBeNull();
  });

  it("while it goes, is never said to another who has signed in before it fails", async () => {
    const fail = await signedOutAsItGoes();
    on("today", SAMEER);
    await wait(0);
    fail();
    await wait();
    expect(sheets()).toHaveLength(0);
    expect(keptUnsentSos()).toBeNull();
  });

  it("over the sign-in, is taken away as another signs in", async () => {
    const fail = await signedOutAsItGoes();
    fail();
    await wait();
    on("today", SAMEER);
    expect(sheets()).toHaveLength(0);
    await wait();
    expect(sheets()).toHaveLength(0);
    expect(keptUnsentSos()).toBeNull();
  });

  it("signed in again, is shown the SOS ops have open, told of before or not, once the question is answered", async () => {
    post = raised;
    on("visit");
    raise();
    await wait(100);
    close();
    end();
    on("today", null);
    held = noAnswer;
    on("today", RAVI);
    await wait(100);
    expect(sheets()).toHaveLength(0);
    held = holds(OWN);
    await wait(5_000);
    expect(sheets()[0]?.textContent).toContain(safety.sentBody);
    expect(sheets()[0]?.textContent).toContain(safety.safe);
    // Read, and closed: it is not opened over them again.
    await wait(600);
    close();
    await wait();
    expect(sheets()).toHaveLength(0);
  });

  it("answered once another's did not go, leaves that said, and is said as its own technician signs in", async () => {
    const { promise, resolve } = Promise.withResolvers<Response>();
    post = () => promise;
    on("today");
    raise();
    await wait(4_000);
    end();
    on("today", SAMEER);
    post = noAnswer;
    held = noAnswer;
    await wait(100);
    raise();
    await wait(7_000);
    expect(said()).toBe(NOT_SENT);
    end();
    on("today", null);
    resolve(await raised());
    await wait(100);
    expect(said()).toBe(NOT_SENT);
    let mayGo = false;
    whenFree(() => {
      mayGo = true;
    });
    expect(mayGo).toBe(false);
    held = holds(OWN);
    on("today", RAVI);
    await wait(100);
    expect(sheets()[0]?.textContent).toContain(safety.sentBody);
  });

  it("while it goes, is said to the same technician only once it has failed", async () => {
    const fail = await signedOutAsItGoes();
    on("today", RAVI);
    await wait(0);
    expect(sheets()).toHaveLength(0);
    fail();
    await wait();
    expect(said()).toBe(NOT_SENT);
  });
});
