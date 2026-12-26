// The technician's SOS in any order (apps/tech/src/lib/sos.ts, apps/tech/src/frame/Safety.tsx): seeded sequences of what
// two technicians on one phone, the signal and ops may do, on the real sheets, with a fake API that keeps one SOS a
// technician as the real one does. After every step no two opposite things are said and no request carried another's visit
// or place; at the end nothing is still sending, and one that did not go has been said to whoever raised it. A failure
// names its seed: put it alone in SEEDS to run it again.

import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { safety } from "../../apps/tech/src/content.ts";
import { contractChecked, notTheApi } from "./contract-fetch.ts";
import { openDialogsAsJsdomCan } from "./dialogs.ts";

const SEEDS = [...Array(300).keys()];
const STEPS = 14;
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

/** What a seed begins with, before its own steps: an app closed on an unsent SOS, and an "I'm safe" whose answer is lost. */
const BEGINS: readonly (readonly string[])[] = [
  [],
  ["bad", "raise", "reopen", "good", "share", "look"],
  ["good", "raise", "bad", "safe", "good", "online"],
];

interface Sos {
  readonly id: string;
  readonly sent_at: string;
  readonly safe: boolean;
}

/** The app's modules, read afresh as the app is opened. */
async function opened() {
  vi.resetModules();
  const frame = await import("../../apps/tech/src/frame/Safety.tsx");
  const sos = await import("../../apps/tech/src/lib/sos.ts");
  const { api } = await import("../../apps/tech/src/api.ts");
  return { ...frame, ...sos, api };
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
  const held = new Map<string, Sos>();
  const done: string[] = [];
  const wrong: string[] = [];
  /** Which opening of the app this is: the answers to one gone are never heard. */
  let opening = 0;
  const [first, second] = [personOf(seed, 1), personOf(seed, 2)];
  let person = first;
  /** The signal: good, or bad, when much is lost on the way there and back. */
  let good = chance(0.5);
  const begins = BEGINS[seed % BEGINS.length] ?? [];
  const here = () => signedIn;
  let signedIn = true;
  /** One raised while ops had none open, that neither they nor its technician are known to have heard of: whose. */
  let unknown: string | null = null;
  // One they said they are safe after, from earlier in the day.
  if (begins.includes("reopen") || chance(0.3))
    held.set(person.id, { id: uuid("5e000000", 9), sent_at: "2026-11-12T08:00:00.000Z", safe: true });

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

  const reach = (path: string, body: string, by: Person): Response => {
    const now = held.get(by.id);
    if (path === "/api/tech/sos" && body !== "") {
      const { job_id, position } = JSON.parse(body) as { job_id: string | null; position: { lat: number } | null };
      if (job_id !== null && job_id !== by.visit) wrong.push("another's visit");
      if (position !== null && position.lat !== by.lat) wrong.push("another's place");
      const sos =
        now === undefined || now.safe
          ? { id: now?.id ?? uuid("5e000000", 1), sent_at: new Date().toISOString(), safe: false }
          : now;
      held.set(by.id, sos);
      if (unknown === by.id) unknown = null;
      return Response.json(sos, { status: 201 });
    }
    if (path.endsWith("/safe")) {
      if (now !== undefined) held.set(by.id, { ...now, safe: true });
      return new Response(null, { status: 204 });
    }
    return path === "/api/tech/sos" ? Response.json({ sos: now ?? null }) : notTheApi();
  };
  vi.stubGlobal(
    "fetch",
    contractChecked("tech", (url: string, init?: RequestInit) => {
      const path = new URL(url, "https://tech.test").pathname;
      const by = person;
      const mine = opening;
      const reached = signedIn && chance(good ? 0.95 : 0.4);
      const lost = chance(good ? 0.05 : 0.7);
      const [there, back] = [oneOf([0, 0, 1_500, 6_000]), oneOf([0, 0, 1_500, 6_000])];
      return new Promise<Response>((resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("Aborted", "AbortError"));
        });
        setTimeout(() => {
          const answer = reached ? reach(path, init?.method === "POST" ? ((init.body ?? "") as string) : "", by) : null;
          setTimeout(() => {
            if (mine !== opening) return;
            if (answer === null || lost) reject(new TypeError("Failed to fetch"));
            else resolve(answer);
          }, back);
        }, there);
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
  const shut = () => {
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
      if (sheet() === null && signedIn) press("button");
      await rest();
      const button = sheet()?.querySelector("button[aria-describedby]");
      if (button === null || button === undefined) return;
      const byItself = button.closest('[data-look="light"]') !== null;
      if (held.get(person.id)?.safe !== false) unknown = person.id;
      act(() => {
        void app.raiseSos(byItself ? { on: "alarm", jobId: null } : { on: "visit", jobId: person.visit });
      });
    },
    safe: async () => {
      await rest();
      if (sheet()?.querySelector("button[data-unhurried]") === null || sheet() === null) return;
      press("dialog[open] button[data-unhurried]");
      // They have said so: what is still on its way for it is let go.
      unknown = null;
    },
    good: () => {
      good = true;
    },
    bad: () => {
      good = false;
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
    handled: () => {
      held.delete(person.id);
    },
    look: () => {
      if (sheet() === null) press("button");
    },
    shut: async () => {
      await rest();
      shut();
    },
    out: () => {
      signedIn = false;
      act(app.signedOutSos);
      draw();
    },
    in: () => {
      signedIn = true;
      draw();
    },
    other: () => {
      if (signedIn) act(app.signedOutSos);
      signedIn = true;
      person = person === first ? second : first;
      // What the one before them raised is not theirs to be told.
      unknown = null;
      draw();
    },
    reopen: async () => {
      act(() => {
        root.unmount();
      });
      opening += 1;
      app = await opened();
      root = createRoot(page);
      draw();
    },
  };
  const often = ["raise", "raise", "raise", "safe", "safe", "online", "front", "share", "look", "look", "shut", "shut"];
  const names = [...often, "good", "bad", "handled", "out", "in", "in", "other", "reopen"];

  const check = () => {
    const story = `seed ${String(seed)}: ${done.join(", ")}`;
    if (saysFailed()) unknown = null;
    const opposite = [safety.safeSaid, safety.safeFailed, safety.failed].filter((words) => said().includes(words));
    expect(opposite.length, `${story}: ${opposite.join(" / ")}`).toBeLessThan(2);
    expect(said().includes(safety.sentBody) && (said().includes(safety.safeSaid) || saysFailed()), story).toBe(false);
    expect(wrong, story).toEqual([]);
  };

  draw();
  for (let step = 0; step < STEPS; step += 1) {
    const name = begins[step] ?? oneOf(names);
    done.push(name);
    await steps[name]?.();
    await pass(0);
    check();
    const ms = oneOf([0, 100, 600, 2_000, 7_000]);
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
  expect(here() ? unknown : null, `${story}: one that did not go was never said`).toBeNull();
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
