// Where Back leads, in random orders of what a person may do (packages/ui/router.tsx, packages/ui/sheetHistory.ts):
// links, the arrow, leaving a page that is done with, a page that has moved, a sheet opened and closed, and the phone's
// own Back. Whatever the order, the arrow goes to the page the person came from and never out of the app, two quick
// presses take one step, a sheet's entry is never a page, and an entry says how many pages are beneath it.

import { expect, it, vi } from "vitest";
import { back, go, leaveFor, redirect } from "../../packages/ui/router.tsx";
import { atSheetEntry, enterSheet, entryState } from "../../packages/ui/sheetHistory.ts";

const SEEDS = 40;
const STEPS = 25;
const PAGES = ["/", "/visits", "/visits/1", "/payments", "/profile"];
const PARENT = "/parent";

/** Numbers from 0 to 1 that are the same for a seed each time (mulberry32). */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

function person(start: string) {
  window.history.pushState(null, "", start);
  let pages = [start];
  let at = 0;
  let mostSteps = Infinity;
  const asked = vi.spyOn(window.history, "back");
  let sheet: { readonly leave: () => void } | null = null;
  const shown = () => pages[at];
  const inPlace = (path: string) => {
    pages = pages.map((page, index) => (index === at ? path : page));
  };
  /** A sheet goes with the page it is over, as React takes both off. */
  const sheetGone = () => {
    sheet?.leave();
    sheet = null;
  };
  const arrow = () => {
    if (at === 0) inPlace(PARENT);
    else at -= 1;
  };
  const acts: Readonly<Record<string, (path: string) => void>> = {
    link: (path) => {
      go(path);
      sheetGone();
      if (path === shown()) return;
      pages = [...pages.slice(0, at + 1), path];
      at += 1;
    },
    arrow: () => {
      sheetGone();
      back(PARENT);
      arrow();
    },
    "arrow twice": () => {
      // Counted as they are asked for: jsdom makes one step of two asked for at once, and a browser takes both.
      mostSteps = asked.mock.calls.length + (sheet === null ? 0 : 1) + (at === 0 ? 0 : 1);
      sheetGone();
      back(PARENT);
      back(PARENT);
      arrow();
    },
    "done with": (path) => {
      sheetGone();
      leaveFor(path);
      if (pages[at - 1] === path) at -= 1;
      else inPlace(path);
    },
    moved: (path) => {
      sheetGone();
      redirect(path);
      inPlace(path);
    },
    "sheet opens": () => {
      sheet ??= {
        leave: enterSheet(() => {
          sheetGone();
        }),
      };
    },
    "sheet closes": sheetGone,
    "phone's Back": () => {
      if (sheet === null && at === 0) return;
      if (sheet === null) at -= 1;
      window.history.back();
    },
  };
  /** Waits for the browser, whose steps back land a turn later. */
  const isThere = async (said: string) => {
    await vi.waitFor(
      () => {
        const { depth = 0 } = entryState();
        expect([window.location.pathname, depth, atSheetEntry()], said).toEqual([shown(), at, sheet !== null]);
        expect(asked.mock.calls.length, said).toBeLessThanOrEqual(mostSteps);
      },
      { interval: 1, timeout: 700 },
    );
    mostSteps = Infinity;
  };
  return { acts, isThere, sheetGone };
}

it("leads to the page the person came from, whatever was done before", async () => {
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const next = numbers(seed);
    const pick = <T>(of: readonly T[]): T => of[Math.floor(next() * of.length)] as T;
    const { acts, isThere, sheetGone } = person(pick(PAGES));
    const done: string[] = [];
    for (let step = 0; step < STEPS; step += 1) {
      const [name, act] = pick(Object.entries(acts));
      const path = pick(PAGES);
      done.push(`${name} ${path}`);
      act(path);
      await isThere(`seed ${String(seed)}: ${done.join(", ")}`);
    }
    sheetGone();
    await isThere(`seed ${String(seed)}, at its end`);
  }
});
