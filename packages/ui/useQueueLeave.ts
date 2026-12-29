// How an item leaves a decision queue (./DecisionQueue.tsx): it slides out to the right as those beneath close up, and
// the keyboard goes to the next one, or to the title where none is left. An item a list read again leaves out goes at
// once, and hands the keyboard on the same way.

import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { isFocusLost } from "./arrival.ts";
import { wantsLessMotion } from "./slide.ts";

interface Item {
  readonly id: string;
}

/** An item on its way out, as it was when decided, and its place among those drawn. */
interface Leaving<T> {
  readonly item: T;
  readonly at: number;
}

/** The one after `id` still waiting, else the one before it. */
function nextTo(id: string, before: readonly string[], waiting: readonly string[]): string | undefined {
  const at = before.indexOf(id);
  const waits = (each: string) => waiting.includes(each);
  return before.slice(at + 1).find(waits) ?? before.slice(0, at).findLast(waits);
}

function withoutOne<T extends Item>(leaving: readonly Leaving<T>[], id: string): readonly Leaving<T>[] {
  const gone = leaving.find(({ item }) => item.id === id);
  if (gone === undefined) return leaving;
  return leaving
    .filter((each) => each !== gone)
    .map((each) => (each.at > gone.at ? { ...each, at: each.at - 1 } : each));
}

/** Those waiting, with each one leaving still in its place. */
function drawnOf<T extends Item>(waiting: readonly T[], leaving: readonly Leaving<T>[]): readonly T[] {
  const drawn = [...waiting];
  for (const { item, at } of leaving.toSorted((one, other) => one.at - other.at)) drawn.splice(at, 0, item);
  return drawn;
}

function slideOut(row: HTMLElement | null, gone: () => void): void {
  if (typeof row?.animate !== "function" || wantsLessMotion()) {
    gone();
    return;
  }
  const height = `${String(row.offsetHeight)}px`;
  const sliding = row.animate(
    [
      { transform: "none", opacity: 1, height, boxSizing: "border-box" },
      {
        transform: "translateX(100%)",
        opacity: 0,
        height: "0px",
        paddingBlock: "0px",
        borderWidth: "0px",
        boxSizing: "border-box",
      },
    ],
    // Held at its end until React has taken the row away.
    { duration: 160, easing: "ease-out", fill: "forwards" },
  );
  sliding.onfinish = gone;
}

/** Where the page around it is seen: what scrolls it, which can stand beneath a bar, or the window. */
function seenIn(at: HTMLElement): { readonly top: number; readonly bottom: number } {
  for (let box = at.parentElement; box !== null; box = box.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(box).overflowY)) return box.getBoundingClientRect();
  }
  return { top: 0, bottom: window.innerHeight };
}

/** Its top in view: an item can be taller than the screen, and the one it follows was scrolled through. */
function showTop(at: HTMLElement): void {
  const { top } = at.getBoundingClientRect();
  const seen = seenIn(at);
  // A pixel's part is a rounding.
  if (top >= seen.top - 1 && top < seen.bottom) return;
  at.scrollIntoView({ block: "start", behavior: wantsLessMotion() ? "auto" : "smooth" });
}

export function useQueueLeave<T extends Item>(
  items: readonly T[],
  rowOf: (id: string) => HTMLElement | null,
  title: RefObject<HTMLElement | null>,
) {
  const [decided, setDecided] = useState<readonly string[]>([]);
  const [leaving, setLeaving] = useState<readonly Leaving<T>[]>([]);
  const waiting = items.filter((item) => !decided.includes(item.id));
  const drawn = drawnOf(waiting, leaving);

  const shown = useRef({ waiting: [] as readonly string[], drawn: [] as readonly T[], decided: 0 });
  /** The item the keyboard is in, kept while its going leaves the keyboard on nothing. */
  const keyboard = useRef<string | null>(null);
  /** What the queue gave the keyboard to, until it is brought into view. */
  const given = useRef<HTMLElement | null>(null);

  const decide = useCallback((id: string) => {
    const at = shown.current.drawn.findIndex((each) => each.id === id);
    const item = shown.current.drawn[at];
    setDecided((already) => (already.includes(id) ? already : [...already, id]));
    if (item !== undefined) setLeaving((others) => [...others.filter((each) => each.item.id !== id), { item, at }]);
  }, []);

  useLayoutEffect(() => {
    const before = shown.current;
    const now = waiting.map(({ id }) => id);
    shown.current = { waiting: now, drawn, decided: decided.length };
    const gone = before.waiting.filter((id) => !now.includes(id));
    const isDecided = decided.length > before.decided;
    const from = isDecided ? decided.at(-1) : gone.find((id) => id === keyboard.current);
    if (from !== undefined && gone.includes(from)) {
      const row = rowOf(from);
      if (isFocusLost() || row?.contains(document.activeElement) === true) {
        const next = nextTo(from, before.waiting, now);
        given.current = next === undefined ? title.current : rowOf(next);
        given.current?.focus({ preventScroll: true });
      }
    }
    for (const id of decided.slice(before.decided)) {
      slideOut(rowOf(id), () => {
        setLeaving((others) => withoutOne(others, id));
      });
    }
    // Once the gap has closed: until then the next one is on its way up.
    if (leaving.length > 0 || given.current === null) return;
    if (given.current === document.activeElement) showTop(given.current);
    given.current = null;
  });

  return {
    waiting,
    drawn,
    decide,
    isLeaving: (id: string) => leaving.some(({ item }) => item.id === id),
    keyboardIn: (id: string) => ({
      onFocus: () => {
        keyboard.current = id;
      },
      // Not as the window loses it, which gives it back.
      onBlur: () => {
        if (document.hasFocus()) keyboard.current = null;
      },
    }),
  };
}
