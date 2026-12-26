// A part of a screen loaded when it is first drawn, through loadOrReload: a page left open across a release asks for a
// file that release removed, and loads again on the new one instead of failing. preloadScreens fetches every such part
// ahead, while the browser is idle, so a screen opened later draws without waiting for its files
// (docs/decisions/0350-the-consoles-speed.md).

import { loadOrReload } from "@maneman/web-kit/load-or-reload";
import { lazy, type ComponentType, type LazyExoticComponent } from "react";
import { hush, onSaid, saidNow, say } from "./say.ts";
import { states } from "./words.ts";

let words = (): string => states.failed;

/** What an app says in its own words where a part of it did not load. */
export function sayPartsIn(own: () => string): void {
  words = own;
}

/** Says a part did not load until it has, is tried again or is sent away; back once what was said over it has gone. */
function saysStuck(again: () => void): () => void {
  const saying = () => say({ words: words(), tone: "failed", again, lasts: true });
  let mine = saying();
  let isOver = false;
  let isDone = false;
  const stop = onSaid(() => {
    const now = saidNow();
    if (now?.nth === mine.nth) return;
    if (now !== null && !now.stays) isOver = true;
    else if (isOver) {
      isOver = false;
      queueMicrotask(() => {
        if (!isDone && saidNow()?.stays !== false) mine = saying();
      });
    } else stop();
  });
  return () => {
    isDone = true;
    stop();
    hush(mine);
  };
}

/** Each lazy part made so far, by its load, for preloadScreens. */
const made = new Set<() => Promise<unknown>>();

/** `load` imports the module and picks the component: `() => import("./Totals.tsx").then((module) => module.Totals)`. */
export function lazyScreen<Props extends object>(
  load: () => Promise<ComponentType<Props>>,
): LazyExoticComponent<ComponentType<Props>> {
  made.add(load);
  return lazy(async () => ({ default: await loadOrReload(load, saysStuck) }));
}

/** The longest a press waits for its part's code. */
const PRESS_MS = 2000;

/**
 * A part that a press opens and that the page can do without, drawn in that press once its code is here: React keeps a
 * lazy part back for 300 ms after its first wait, however soon the code comes. `here` is the part, or null until it is
 * fetched, by `fetch` or ahead; `missed` that a press waited for it in vain. Neither loads the page again nor fails it,
 * so nothing typed beside it is lost.
 */
export function pressedPart<Props extends object>(load: () => Promise<ComponentType<Props>>) {
  let part: ComponentType<Props> | null = null;
  let missed = false;
  const bring = () =>
    load().then((loaded) => {
      part = loaded;
    });
  made.add(bring);
  return {
    here: () => part,
    missed: () => part === null && missed,
    /** Ends once the part is here, cannot be fetched or has taken too long. */
    fetch: async () => {
      const late = new Promise<void>((resolve) => {
        setTimeout(resolve, PRESS_MS);
      });
      await Promise.race([bring().catch(() => undefined), late]);
      missed = part === null;
    },
  };
}

/** How many parts are fetched at once. */
const AT_ONCE = 4;
/** Rounds of fetching: a part fetched can make parts of its own, as Settings' pages are made by Settings. */
const ROUNDS = 3;

/** How long a browser that cannot say when it is idle, as Safari, waits between groups. */
const GAP_MS = 400;

/** The browser idle, or a pause where it cannot say. */
const idle = (): Promise<void> =>
  new Promise((resolve) => {
    if (typeof requestIdleCallback === "function")
      requestIdleCallback(
        () => {
          resolve();
        },
        { timeout: 2000 },
      );
    else setTimeout(resolve, GAP_MS);
  });

/** Whether the parts are being fetched already, so a second call fetches nothing more. */
let preloading = false;

/**
 * Fetches every lazy part's code, a few at a time while the browser is idle; none where the browser asks to save data.
 * A part that cannot be fetched is left for its own opening, which loads the page again on a release's files.
 */
export async function preloadScreens(): Promise<void> {
  const connection = (navigator as { connection?: { saveData?: boolean } }).connection;
  if (connection?.saveData === true || preloading) return;
  preloading = true;
  const fetched = new Set<() => Promise<unknown>>();
  for (let round = 0; round < ROUNDS; round++) {
    const next = [...made].filter((load) => !fetched.has(load));
    if (next.length === 0) return;
    for (let start = 0; start < next.length; start += AT_ONCE) {
      await idle();
      const group = next.slice(start, start + AT_ONCE);
      for (const load of group) fetched.add(load);
      await Promise.all(group.map((load) => load().catch(() => undefined)));
    }
  }
}
