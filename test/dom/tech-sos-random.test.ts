// The technician's SOS in any order (apps/tech/src/lib/sos.ts, apps/tech/src/frame/Safety.tsx): seeded sequences of what
// two technicians on one phone, the signal and ops may do, on the real sheets, with a fake API that keeps one SOS a
// technician as the real one does. After every step no two opposite things are said and no request carried another's visit
// or place, and while one is on its way that is in sight and nothing says ops know they are safe; at the end nothing is
// still sending, and what became of each has been said to whoever raised it: that one went within 20 seconds of reaching
// ops, though they never look, and that one did not, though ops had another then and handled it. Once ops are said to know
// they are safe, that SOS is never said to be open again; nor is it said while ops have one open from a hold before it,
// or one that the phone was told of. One said not to have gone is said until an answer asked for after the last thing
// heard, theirs and not another technician's; and whoever signs in again is shown what they raised here and ops have open,
// opening nothing. Last of all, with every request answered and one read come back, the sheet says what
// ops hold, theirs from another phone too, and the SOS can be held wherever they have none open. An app opened again has a reload waiting, as a new build's or a missing file's does,
// which never comes while one is unsaid. A failure names its seed: put it alone in SEEDS to run it again.

import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { components } from "../../apps/tech/src/api-schema.ts";
import { safety } from "../../apps/tech/src/content.ts";
import { contractChecked, notTheApi } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan, wordsInSight } from "./dialogs.ts";
import { FakeSos } from "./fake-sos.ts";

type OwnSos = components["schemas"]["TechnicianSos"];

const SEEDS = [...Array(300).keys()];
const STEPS = 14;
/** How long one that reached ops may go unsaid. */
const TOLD_MS = 20_000;
const START = Date.parse("2026-11-12T10:42:00.000Z");

interface Person {
  readonly id: string;
  readonly visit: string;
  readonly lat: number;
}
const uuid = (kind: string, number: number) => `${kind}-0000-4000-8000-${String(number).padStart(12, "0")}`;
/** Two of their own for each seed, so nothing the app holds of one before reaches the next. */
const personOf = (seed: number, number: 1 | 2): Person => ({
  id: uuid("7e000000", seed * 10 + number),
  visit: uuid("a1000000", number),
  lat: 28 + number / 10,
});

/** A step, and how long after it the next comes, where that is not left to the seed. */
type Begin = string | readonly [step: string, wait: number];

/** Nothing done for longer than what became of one may go unsaid. */
const LONG: readonly Begin[] = Array.from({ length: 4 }, () => ["nothing", 7_000]);

/**
 * What a seed begins with, before its own steps: an app closed on an unsent SOS, an "I'm safe" whose answer is lost, a
 * sheet closed while an SOS is on its way, the signal back before its answer, and an app closed on an unsent SOS whose
 * sheet is opened, and reads one from earlier in the day, before the question of what became of it is answered. Then a
 * second hold whose answer comes after they have said they are safe; one lost beside an SOS that ops then handle; one lost
 * over a sign-out, the SOS before it handled; and one held after "I'm safe", as an answer from before that is on its way. Last, two that ops handle, and the sheet read
 * after each: the later from their other phone, then from this one, held before the first and long on its way. Then one
 * long on its way as another signs in, whose own does not go and who signs out before the first is answered; and one that
 * is answered while another is signed in, before its technician signs in again.
 */
const BEGINS: readonly (readonly Begin[])[] = [
  [],
  ["bad", "raise", "reopen", "good", "share", "look"],
  ["good", "raise", "bad", "safe", "good", "online"],
  [["good", 0], ["look", 2_000], ["late", 0], ["raise", 0], ["shut", 2_000], ["online", 100], "front", ...LONG],
  [["bad", 0], ["raise", 0], ["good", 0], ["late", 0], ["reopen", 100], ["share", 2_000], "look", ...LONG],
  [["good", 0], ["raise", 7_000], ["late", 0], ["raise", 600], ["safe", 2_000], ...LONG],
  [["good", 0], ["raise", 7_000], ["bad", 0], ["raise", 0], ["handled", 0], ...LONG],
  [["good", 0], ["raise", 2_000], ["bad", 0], ["raise", 100], ["handled", 0], ["out", 7_000], ...LONG],
  [
    ["look", 2_000],
    ["quick", 0],
    ["slow", 0],
    ["raise", 100],
    ["raise", 2_500],
    ["safe", 5_000],
    ["raise", 2_000],
    ...LONG,
  ],
  [
    ["quick", 0],
    ["raise", 7_000],
    ["handled", 0],
    ["theirs", 100],
    ["online", 2_000],
    ["handled", 0],
    ["online", 7_000],
    ...LONG,
  ],
  [
    ["look", 2_000],
    ["quick", 0],
    ["stray", 0],
    ["raise", 4_000],
    ["raise", 4_000],
    ["handled", 7_000],
    ["good", 7_000],
    ["good", 2_000],
    ["online", 2_000],
    ["handled", 0],
    ["online", 7_000],
    ...LONG,
  ],
  [
    ["look", 2_000],
    ["quick", 0],
    ["slow", 0],
    ["raise", 100],
    ["other", 100],
    ["nothing", 0],
    ["dead", 0],
    ["raise", 1_000],
    ["out", 7_000],
    ["good", 0],
    ["other", 7_000],
  ],
  [
    ["look", 2_000],
    ["quick", 0],
    ["slow", 0],
    ["raise", 100],
    ["other", 7_000],
    ["nothing", 7_000],
    ["other", 7_000],
  ],
];

/** The app's modules, read afresh as the app is opened. */
async function opened() {
  vi.resetModules();
  const frame = await import("../../apps/tech/src/frame/Safety.tsx");
  const sos = await import("../../apps/tech/src/lib/sos.ts");
  const { api } = await import("../../apps/tech/src/api.ts");
  const { whenFree } = await import("../../packages/web-kit/mid-act.ts");
  const { unreadSos } = await import("../../apps/tech/src/store/unsent-sos.ts");
  return { ...frame, ...sos, api, whenFree, unreadSos };
}

/** Numbers from 0 to 1 that are the same for a seed each time (mulberry32). */
function numbers(seed: number): () => number {
  let state = seed + 1;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

let page: HTMLDivElement;
let root: Root;
let app: Awaited<ReturnType<typeof opened>>;

beforeEach(async () => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const { jsdom } = globalThis as unknown as { jsdom?: { window: Window } };
  if (jsdom !== undefined) vi.stubGlobal("localStorage", jsdom.window.localStorage);
  vi.useFakeTimers({ now: START });
  openDialogsAsJsdomCan();
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
  app = await opened();
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  page.remove();
  Reflect.deleteProperty(navigator, "geolocation");
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const sheet = () => document.querySelector("dialog[open]");
const said = () => sheet()?.textContent ?? "";
const saysFailed = () => said().includes(safety.failed);

async function run(seed: number): Promise<void> {
  const next = numbers(seed);
  const chance = (of: number) => next() < of;
  const oneOf = <T>(all: readonly T[]): T => all[Math.floor(next() * all.length)] as T;
  localStorage.clear();
  vi.setSystemTime(START);
  /** What the API holds, by technician. */
  const held = new Map<string, FakeSos>();
  const heldOf = (id: string): FakeSos => {
    const api = held.get(id) ?? new FakeSos(() => uuid("5e000000", (raisedEver += 1)));
    held.set(id, api);
    return api;
  };
  let raisedEver = 0;
  const done: string[] = [];
  const wrong: string[] = [];
  /** Which opening of the app this is: the answers to one gone are never heard. */
  let opening = 0;
  const [first, second] = [personOf(seed, 1), personOf(seed, 2)];
  let person = first;
  /** The signal: good, or bad, when much is lost on the way there and back. */
  let good = chance(0.5);
  /** No signal at all, until it is good or bad again. */
  let dead = false;
  /** Whether the next request is answered, and last. */
  let late = false;
  /** Whether the next is long on its way there and back, and answered. */
  let slow = false;
  /** Whether the next reaches ops only after the phone has given it up. */
  let stray = false;
  /** Whether the others go and are answered at once, until nothing is done. */
  let quick = false;
  const begins = BEGINS[seed % BEGINS.length] ?? [];
  const here = () => signedIn;
  let signedIn = true;
  /** The key of every hold, in order. */
  const keys: string[] = [];
  /** Those of whoever holds the phone that did not reach ops, and that nothing said or answered since has settled. */
  let unsaid: string[] = [];
  const settledTo = (key: string | null) => {
    unsaid = unsaid.filter((each) => keys.indexOf(each) > keys.indexOf(key ?? ""));
  };
  /** When the last SOS was sent that the phone was answered ops have open. */
  let toldOpen: string | null = null;
  /** The holds this opening of the app knows of, and those "I'm safe" was last said after. */
  let known: string[] = [];
  /** The same of whoever is away: it knows them still as they come back. */
  const knownOf = new Map<string, string[]>();
  let safeAfter: string[] = [];
  /** When the SOS was sent that ops were last said to know they are safe after. */
  let toldSafe: string | null = null;
  /** What each raised here since the app was opened. */
  const raisedHere = new Map<string, string[]>();
  /** Signed in since they last raised one, and not one sheet closed since. */
  let isBack = false as boolean;
  /** How much was heard of whoever holds the phone, and whether "Not sent" may go by what was, or was done, since the last look. */
  let heard = 0;
  let mayGo = false;
  let saidFailed = false;
  /** Since when one is with ops, or its app open, and its technician not told so. */
  let went: number | null = null;
  // One they said they are safe after, from earlier in the day.
  if (begins.flat().includes("reopen") || chance(0.3))
    heldOf(person.id).has({ sent_at: "2026-11-12T08:00:00.000Z", safe: true });

  Reflect.set(navigator, "geolocation", {
    getCurrentPosition: (found: PositionCallback, failed: () => void) => {
      const { lat: latitude } = person;
      const answers = () => {
        found({ coords: { latitude, longitude: 77, accuracy: 12 }, timestamp: Date.now() } as GeolocationPosition);
      };
      if (chance(0.5)) failed();
      else setTimeout(answers, oneOf([0, 800, 5_000]));
    },
  });

  const reach = (url: string, init: RequestInit | undefined, by: Person): Response => {
    const path = new URL(url, "https://tech.test").pathname;
    const body = (init?.body ?? "") as string;
    const api = heldOf(by.id);
    if (path === "/api/tech/sos" && body !== "") {
      const { job_id, position } = JSON.parse(body) as { job_id: string | null; position: { lat: number } | null };
      if (job_id !== null && job_id !== by.visit) wrong.push("another's visit");
      if (position !== null && position.lat !== by.lat) wrong.push("another's place");
      const key = new Headers(init?.headers).get("X-Client-Event-Id");
      const isNew = api.open?.safe !== false;
      const answer = api.raised(init);
      if (key !== null && unsaid.includes(key)) {
        if (isNew) went = Date.now();
        settledTo(key);
      }
      return answer;
    }
    if (path.endsWith("/safe")) return api.safe(init);
    return path === "/api/tech/sos" ? api.asked(url) : notTheApi();
  };
  /** An answer the phone has: one ops have open settles the hold it was asked with, and those before it. */
  const told = async (url: string, init: RequestInit | undefined, answer: Response, by: Person, asked: number) => {
    const { pathname, searchParams } = new URL(url, "https://tech.test");
    if (pathname.startsWith("/api/tech/sos") && by === person && asked === heard) {
      heard += 1;
      mayGo = true;
    }
    if (pathname !== "/api/tech/sos" || !answer.ok) return;
    const body = (await answer.json()) as OwnSos | { sos: OwnSos | null };
    const sos = "sos" in body ? body.sos : body;
    if (sos === null || sos.safe || sos.handled) return;
    if (by !== person) return;
    if (toldOpen === null || sos.sent_at > toldOpen) toldOpen = sos.sent_at;
    settledTo(searchParams.get("hold") ?? new Headers(init?.headers).get("X-Client-Event-Id"));
  };
  /** What left the phone and has not reached ops: it does, though the app is closed. */
  const left = new Map<() => void, number>();
  const arrives = (at: number, reaches: () => void) => {
    left.set(reaches, at);
    setTimeout(() => {
      left.delete(reaches);
      reaches();
    }, at - Date.now());
  };
  vi.stubGlobal(
    "fetch",
    contractChecked("tech", (url: string, init?: RequestInit) => {
      const by = person;
      const mine = opening;
      const asked = heard;
      const last = late || slow || stray || quick;
      const ways = stray ? ([20_000, 0] as const) : slow ? ([6_000, 5_500] as const) : null;
      const far = ways ?? (quick ? ([0, 0] as const) : null);
      [late, slow, stray] = [false, false, false];
      const reached = signedIn && !dead && (chance(good ? 0.95 : 0.4) || last);
      const lost = chance(good ? 0.05 : 0.7) && !last;
      const [there, back] = far ?? [oneOf([0, 0, 1_500, 6_000]), last ? 7_000 : oneOf([0, 0, 1_500, 6_000])];
      return new Promise<Response>((resolve, reject) => {
        let gaveUp = false;
        init?.signal?.addEventListener("abort", () => {
          gaveUp = true;
          reject(new DOMException("Aborted", "AbortError"));
        });
        arrives(Date.now() + there, () => {
          const answer = reached ? reach(url, init, by) : null;
          setTimeout(() => {
            if (mine !== opening) return;
            if (answer === null || lost) reject(new TypeError("Failed to fetch"));
            else {
              if (!gaveUp) void told(url, init, answer.clone(), by, asked);
              resolve(answer);
            }
          }, back);
        });
      });
    }),
  );

  const draw = () => {
    act(() => {
      root.render(
        createElement(
          Fragment,
          null,
          createElement(app.UnsentSos, { key: signedIn ? person.id : "out", technician: signedIn ? person.id : null }),
          signedIn ? createElement(app.Safety, { key: person.visit, jobId: person.visit }) : null,
        ),
      );
    });
  };
  const press = (selector: string) => {
    act(() => {
      document.querySelector<HTMLElement>(selector)?.click();
    });
  };
  /** Whether the sheet open now is the visit's, from its shield, and not the one that opens by itself. */
  let byShield = false;
  const shut = () => {
    byShield = false;
    const open = sheet();
    press(`dialog[open] button[aria-label="${safety.close}"]`);
    // A browser says so itself; jsdom does not.
    act(() => {
      open?.dispatchEvent(new Event("close"));
    });
  };
  /** Until a press on the sheet counts, and a look at what it says by then. */
  const rest = async () => {
    await pass(600);
    check();
  };
  const steps: Record<string, () => Promise<void> | void> = {
    raise: async () => {
      if (sheet() === null && signedIn) {
        press("button");
        byShield = true;
      }
      await rest();
      const button = sheet()?.querySelector("button[aria-describedby]");
      if (button === null || button === undefined) return;
      const made = vi.spyOn(crypto, "randomUUID");
      act(() => {
        void app.raiseSos(byShield ? { on: "visit", jobId: person.visit } : { on: "alarm", jobId: null });
      });
      const key = made.mock.results[0]?.value as string;
      made.mockRestore();
      const here = raisedHere.get(person.id) ?? [];
      raisedHere.set(person.id, here);
      for (const list of [keys, unsaid, known, here]) list.push(key);
      [mayGo, isBack] = [true, false];
    },
    safe: async () => {
      await rest();
      if (sheet()?.querySelector("button[data-unhurried]") === null || sheet() === null) return;
      press("dialog[open] button[data-unhurried]");
      // They have said so: what is still on its way for it is let go.
      mayGo = true;
      safeAfter = [...known];
      unsaid = [];
      went = null;
    },
    good: () => {
      [good, dead] = [true, false];
    },
    bad: () => {
      [good, dead] = [false, false];
    },
    dead: () => {
      dead = true;
    },
    late: () => {
      late = true;
    },
    slow: () => {
      slow = true;
    },
    stray: () => {
      stray = true;
    },
    quick: () => {
      quick = true;
    },
    online: () => {
      window.dispatchEvent(new Event("online"));
    },
    front: () => {
      document.dispatchEvent(new Event("visibilitychange"));
    },
    share: () => {
      const { visit, lat } = person;
      void app.api.position(visit, { lat, lng: 77, accuracy_m: 12, at: new Date().toISOString() });
    },
    /** Held on their other phone: this one knows once it asks. */
    theirs: () => {
      heldOf(person.id).raised({ headers: { "X-Client-Event-Id": crypto.randomUUID() } });
    },
    handled: async () => {
      // So the next one raised is a later one.
      await pass(1);
      heldOf(person.id).handled();
      went = null;
    },
    look: () => {
      if (sheet() === null) press("button");
    },
    shut: async () => {
      await rest();
      shut();
      [mayGo, isBack] = [true, false];
    },
    out: () => {
      signedIn = false;
      byShield = false;
      act(app.signedOutSos);
      draw();
    },
    nothing: () => {
      quick = false;
    },
    in: () => {
      if (!signedIn) isBack = true;
      signedIn = true;
      if (went !== null) went = Date.now();
      draw();
    },
    other: () => {
      if (signedIn) act(app.signedOutSos);
      signedIn = true;
      knownOf.set(person.id, known);
      person = person === first ? second : first;
      // What the one before them raised is not theirs to be told.
      unsaid = [];
      known = knownOf.get(person.id) ?? [];
      toldOpen = null;
      went = null;
      [mayGo, isBack] = [true, true];
      draw();
    },
    reopen: async () => {
      // An app opened again is at a page of its own, not at the entry its sheet had, which it would step back from.
      window.history.replaceState(null, "");
      act(() => {
        root.unmount();
      });
      opening += 1;
      raisedHere.clear();
      mayGo = true;
      // It has the key of the last alone, in its mark.
      known = known.slice(-1);
      knownOf.clear();
      if (went !== null) went = Date.now();
      // A closed app does nothing more: it asks the API for nothing, and no timer of it is left.
      for (const call of Object.keys(app.api)) Reflect.set(app.api, call, () => new Promise(() => undefined));
      const onTheWay = [...left];
      const now = Date.now();
      vi.clearAllTimers();
      // Clearing them puts the clock back to where the run began.
      vi.setSystemTime(now);
      left.clear();
      for (const [reaches, at] of onTheWay) arrives(at, reaches);
      app = await opened();
      root = createRoot(page);
      draw();
      const { whenFree, unreadSos } = app;
      whenFree(() => {
        if (unreadSos() !== null) wrong.push("loaded again with one unsaid");
      });
    },
  };
  const often = ["raise", "raise", "raise", "safe", "safe", "online", "front", "share", "look", "look", "shut", "shut"];
  const names = [...often, "good", "bad", "handled", "theirs", "stray", "out", "in", "in", "other", "reopen"];

  const check = () => {
    const story = `seed ${String(seed)}: ${done.join(", ")}`;
    const sending = document.querySelector('dialog[open] button[aria-describedby][aria-busy="true"]') !== null;
    const isGone = saidFailed && !saysFailed() && !mayGo;
    expect(isGone, `${story}: not sent, and then not said, by no answer to what stands now`).toBe(false);
    [saidFailed, mayGo] = [saysFailed(), false];
    if (saysFailed()) unsaid = [];
    // Told that it did not go, they know to call; told that it went, they know.
    if (saysFailed() || said().includes(safety.sentBody)) went = null;
    const isLate = went !== null && here() && Date.now() - went > TOLD_MS;
    expect(isLate, `${story}: one that went was never said`).toBe(false);
    expect(sending && said().includes(safety.safeSaid), `${story}: safe, with one on its way`).toBe(false);
    if (sending && !saysFailed()) expect(wordsInSight(sheet()), story).toContain(safety.sending);
    const { open } = heldOf(person.id);
    if (said().includes(safety.safeSaid) && open !== null) {
      if (open.safe) toldSafe = open.sent_at;
      const isBefore =
        !open.safe && (open.sent_at === toldOpen || open.holds.every((hold) => safeAfter.includes(hold)));
      expect(isBefore, `${story}: safe, with one open from before it was said, or that the phone was told of`).toBe(
        false,
      );
    }
    // Over the sign-in it may be another's that is said, whoever signed out last.
    const isAgain = signedIn && said().includes(safety.sentBody) && open?.safe === true && open.sent_at === toldSafe;
    expect(isAgain, `${story}: open again, once ops knew they are safe`).toBe(false);
    const opposite = [safety.safeSaid, safety.safeFailed, safety.failed].filter((words) => said().includes(words));
    expect(opposite.length, `${story}: ${opposite.join(" / ")}`).toBeLessThan(2);
    expect(said().includes(safety.sentBody) && (said().includes(safety.safeSaid) || saysFailed()), story).toBe(false);
    expect(wrong, story).toEqual([]);
  };

  draw();
  for (let step = 0; step < STEPS; step += 1) {
    const begin = begins[step] ?? oneOf(names);
    const [name, wait] = typeof begin === "string" ? [begin, null] : begin;
    done.push(name);
    await steps[name]?.();
    await pass(0);
    check();
    const ms = wait ?? oneOf([0, 100, 600, 2_000, 7_000]);
    done.push(String(ms));
    await pass(ms);
    check();
  }
  for (let left = 0; left < 8; left += 1) {
    await pass(5_000);
    check();
  }
  const story = `seed ${String(seed)}: ${done.join(", ")}`;
  expect(said(), story).not.toContain(safety.sending);
  expect(document.querySelector('dialog[open] [aria-busy="true"]'), story).toBeNull();
  expect(unsaid, `${story}: one that did not go was never said`).toEqual([]);
  if (!here()) await steps.in?.();
  [good, dead, quick, late, slow, stray] = [true, false, true, false, false, false];
  await pass(20_000);
  const standing = heldOf(person.id).open;
  if (isBack && standing?.safe === false && raisedHere.get(person.id)?.some((key) => standing.holds.includes(key)))
    expect(said(), `${story}: signed in again, and not shown what ops have open`).toContain(safety.sentBody);
  if (sheet() === null) press("button");
  else window.dispatchEvent(new Event("online"));
  await rest();
  const api = heldOf(person.id);
  const isOpen = api.open?.safe === false;
  expect(said().includes(safety.sentBody), `${story}: at the end, that ops have one open`).toBe(isOpen);
  expect(sheet()?.querySelector("button[aria-describedby]") === null, `${story}: at the end, no SOS to hold`).toBe(
    isOpen,
  );
  if (said().includes(safety.safeSaid)) expect(api.open?.safe, `${story}: at the end, safe`).toBe(true);
  const reached = new Set(api.all.flatMap(({ holds }) => holds));
  const isLost = !reached.has(known.at(-1) ?? "");
  expect(saysFailed() && !isLost, `${story}: at the end, not sent, and ops had each`).toBe(false);
  act(() => {
    root.render(null);
  });
}

/** Fifty a test, so none is long. */
const FIFTY = 50;
it.each([...Array(Math.ceil(SEEDS.length / FIFTY)).keys()])(
  "holds in any order, part %i",
  async (part) => {
    for (const seed of SEEDS.slice(part * FIFTY, (part + 1) * FIFTY)) await run(seed);
  },
  60_000,
);
