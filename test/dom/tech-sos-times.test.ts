// How soon an SOS goes and how soon the technician is told what became of it (apps/tech/src/lib/sos.ts,
// apps/tech/src/frame/Safety.tsx; docs/decisions/0248-safety.md), timed from the end of the hold by a clock, whatever
// the phone, the signal and the API do meanwhile: within 20 seconds always.

import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Safety, UnsentSos } from "../../apps/tech/src/frame/Safety.tsx";
import { safety } from "../../apps/tech/src/content.ts";
import { putAway, signedOutSos } from "../../apps/tech/src/lib/sos.ts";
import { isFree } from "../../packages/web-kit/mid-act.ts";
import { contractChecked, notTheApi } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

/** One of their own for each test: the app remembers what it knew of the last. */
let RAVI = "";
let technicians = 0;
const VISIT = "a1000000-0000-4000-8000-000000000001";
const OWN = {
  id: "5e000000-0000-4000-8000-000000000001",
  sent_at: "2026-11-12T10:42:00.000Z",
  safe: false,
  handled: false,
  holds: [],
};

type Call = (signal: AbortSignal | null | undefined) => Promise<Response>;
/** No answer ever comes, until the call is given up. */
const hangs: Call = (signal) =>
  new Promise((_, reject) => {
    signal?.addEventListener("abort", () => {
      reject(new DOMException("Aborted", "AbortError"));
    });
  });
const noSignal: Call = () => Promise.reject(new TypeError("Failed to fetch"));
const takes: Call = () => Promise.resolve(Response.json(OWN, { status: 201 }));
const holds: Call = () => Promise.resolve(Response.json({ sos: OWN }));
const none: Call = () => Promise.resolve(Response.json({ sos: null }));
const breaks: Call = () => Promise.resolve(notTheApi());

type Place = (found: PositionCallback, failed: PositionErrorCallback) => void;
const fix = {
  coords: { latitude: 28.3988, longitude: 77.07, accuracy: 12 },
  timestamp: Date.parse(OWN.sent_at),
} as GeolocationPosition;
const PLACE = { lat: 28.3988, lng: 77.07, accuracy_m: 12, at: OWN.sent_at };
const known: Place = (found) => {
  found(fix);
};
const slow: Place = (found) => {
  setTimeout(found, 2_000, fix);
};
const refused: Place = (_, failed) => {
  failed({ code: 1 } as GeolocationPositionError);
};
const unanswered: Place = () => undefined;

let page: HTMLDivElement;
let root: Root;
/** The end of the hold. */
let end: number;
/** When each request left, in seconds from it. */
let left: number[];
let kept: (boolean | undefined)[];
/** What each carried. */
let bodies: unknown[];
let raise: Call;
let ask: Call;
const vibrate = vi.fn(() => true);

const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

const since = () => Math.round((Date.now() - end) / 100) / 10;

beforeEach(() => {
  technicians += 1;
  RAVI = `7e000000-0000-4000-8000-${String(technicians).padStart(12, "0")}`;
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const { jsdom } = globalThis as unknown as { jsdom?: { window: Window } };
  if (jsdom !== undefined) vi.stubGlobal("localStorage", jsdom.window.localStorage);
  localStorage.clear();
  vi.useFakeTimers({ now: new Date(OWN.sent_at) });
  openDialogsAsJsdomCan();
  left = [];
  kept = [];
  bodies = [];
  raise = hangs;
  ask = hangs;
  vibrate.mockClear();
  Reflect.set(navigator, "vibrate", vibrate);
  vi.stubGlobal(
    "fetch",
    contractChecked("tech", (url: string, init?: RequestInit) => {
      if (!/\/api\/tech\/sos(\?hold=[\w-]+)?$/.test(url)) return Promise.resolve(notTheApi());
      if (init?.method !== "POST") return ask(init?.signal);
      left.push(since());
      kept.push(init.keepalive);
      bodies.push(JSON.parse(init.body as string));
      return raise(init.signal);
    }),
  );
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});

afterEach(async () => {
  // Whatever is on its way still ends here, not in the next test.
  await pass(30_000);
  act(() => {
    root.unmount();
    putAway();
    signedOutSos();
  });
  page.remove();
  Reflect.deleteProperty(navigator, "vibrate");
  Reflect.deleteProperty(navigator, "geolocation");
  Reflect.deleteProperty(document, "visibilityState");
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const sheet = () => document.querySelector("dialog[open]");

/** The SOS held its three seconds in the visit's Safety sheet, on a phone that gives its place so. */
async function held(place: Place): Promise<void> {
  Reflect.set(navigator, "geolocation", { getCurrentPosition: place });
  if (sheet() === null) {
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
    // What the sheet asks as it opens is no part of this.
    const then = ask;
    ask = none;
    act(() => {
      page.querySelector("button")?.click();
    });
    await pass(0);
    ask = then;
  }
  const button = document.querySelector<HTMLButtonElement>("dialog button[aria-describedby]");
  if (button === null) throw new Error("no SOS");
  button.setPointerCapture = () => undefined;
  act(() => {
    button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1 }));
  });
  end = Date.now() + 3_000;
  await pass(3_000);
  act(() => {
    button.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1 }));
  });
}

/** Its cross pressed, and what the browser then says of a sheet it closed. */
const close = () => {
  act(() => {
    const open = sheet();
    const cross = open?.querySelector<HTMLButtonElement>(`button[aria-label="${safety.close}"]`);
    cross?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1 }));
    cross?.click();
    open?.dispatchEvent(new Event("close"));
  });
};

const WORDS = { sending: safety.sending, failed: safety.failed, sent: safety.sentBody } as const;

/** The second, from the end of the hold, at which each is first on the screen, over half a minute. */
async function timed(): Promise<Partial<Record<keyof typeof WORDS, number>>> {
  const at: Partial<Record<keyof typeof WORDS, number>> = {};
  while (since() <= 30) {
    const text = sheet()?.textContent ?? "";
    for (const each of ["sending", "failed", "sent"] as const) {
      if (text.includes(WORDS[each])) at[each] ??= since();
    }
    await pass(500);
  }
  return at;
}

describe("held, it goes, and the technician is told", () => {
  it.each<[string, Place, Call, Call, { goes: number; failed?: number; sent?: number }]>([
    ["the place known, the API there", known, takes, holds, { goes: 0, sent: 0 }],
    ["the place slow", slow, takes, holds, { goes: 2, sent: 2 }],
    ["the place refused", refused, takes, holds, { goes: 0, sent: 0 }],
    ["the question of the place never answered", unanswered, takes, holds, { goes: 3, sent: 3 }],
    ["no signal", known, noSignal, noSignal, { goes: 0, failed: 0 }],
    ["no signal, and the question of the place never answered", unanswered, noSignal, noSignal, { goes: 3, failed: 3 }],
    ["a server that breaks and has none", known, breaks, none, { goes: 0, failed: 0 }],
    ["a server that breaks, and then hangs", known, breaks, hangs, { goes: 0, failed: 4 }],
    ["a signal that hangs", known, hangs, hangs, { goes: 0, failed: 16 }],
    ["a signal that hangs, its answer alone lost", known, hangs, holds, { goes: 0, sent: 12 }],
    ["everything hanging", unanswered, hangs, hangs, { goes: 3, failed: 19 }],
  ])("%s", async (_, place, theRaise, theAsk, { goes, ...told }) => {
    raise = theRaise;
    ask = theAsk;
    await held(place);
    const { sending, ...at } = await timed();
    expect(left).toEqual([goes]);
    // The place it read, or the last one known, if any.
    const reads = place === known || place === slow;
    expect(bodies).toEqual([{ job_id: VISIT, position: reads ? PLACE : (expect.toBeOneOf([PLACE, null]) as unknown) }]);
    expect(at).toEqual(told);
    // Until then it says it is on its way, unless there was no waiting.
    expect(sending).toBe(Object.values(told)[0] === 0 ? undefined : 0);
  });
});

it("goes at once, with no place, where the phone is put away or locked as it waits for one", async () => {
  raise = takes;
  await held(unanswered);
  await pass(500);
  expect(left).toEqual([]);
  Reflect.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
  await pass(0);
  expect(left).toEqual([0.5]);
  // And it goes on its way though nothing of the page runs any more.
  expect(kept).toEqual([true]);
});

it("is asked for at once as the app is in front again, not after the wait it was put away with", async () => {
  await held(known);
  await pass(1_000);
  ask = holds;
  document.dispatchEvent(new Event("visibilitychange"));
  await pass(0);
  expect(sheet()?.textContent).toContain(safety.sentBody);
});

it("says after five seconds that it is on its way still, its sheet closed, with both calls, and once", async () => {
  await held(unanswered);
  await pass(500);
  close();
  await pass(4_900);
  expect(sheet()).toBeNull();
  await pass(100);
  expect(sheet()?.textContent).toContain(safety.sending);
  expect(sheet()?.querySelectorAll('a[href^="tel:"]')).toHaveLength(2);
  await pass(500);
  close();
  await pass(12_500);
  expect(sheet()).toBeNull();
  await pass(500);
  expect(sheet()?.textContent).toContain(safety.failed);
});

it("goes again at once, held again while the first is still on its way, and what fails first is said first", async () => {
  await held(known);
  const first = end;
  await pass(4_000);
  await held(known);
  // Seven seconds on: four, and the three of the hold.
  expect((end - first) / 1000).toBe(7);
  expect(left).toEqual([0, 0]);
  expect(bodies).toEqual(Array(2).fill({ job_id: VISIT, position: PLACE }));
  await pass(8_900);
  expect(sheet()?.textContent).not.toContain(safety.failed);
  await pass(100);
  expect(sheet()?.textContent).toContain(safety.failed);
  // The second is on its way still, and says so beside it.
  expect(sheet()?.textContent).toContain(safety.sending);
});

it("buzzes as it fails", async () => {
  raise = noSignal;
  ask = none;
  await held(known);
  // Three seconds held, and the failure.
  expect(vibrate).toHaveBeenCalledTimes(4);
});

it("holds the page from loading again while it is on its way, and until its failure is read", async () => {
  await held(known);
  expect(isFree()).toBe(false);
  await pass(16_000);
  expect(sheet()?.textContent).toContain(safety.failed);
  expect(isFree()).toBe(false);
  await pass(600);
  close();
  expect(sheet()).toBeNull();
  expect(isFree()).toBe(true);
});

it("holds the page once it has gone too, until the sheet that says so is closed", async () => {
  raise = takes;
  await held(known);
  await pass(600);
  expect(sheet()?.textContent).toContain(safety.sentBody);
  expect(isFree()).toBe(false);
  close();
  expect(sheet()).toBeNull();
  expect(isFree()).toBe(true);
});
