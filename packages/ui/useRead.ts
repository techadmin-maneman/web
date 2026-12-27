// A press counts only on what could be read as it began: not one meant for what was there before, whose second tap lands
// on what has come in its place. Every sheet (./Sheet.tsx) and every question (./ConfirmSheet.tsx) keeps to it.

import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { useFirst } from "./useModal.ts";

/** What a press tells of itself, React's own event or the browser's. */
interface Press {
  readonly target: EventTarget | null;
}
interface KeyPress extends Press {
  readonly key: string;
  readonly repeat: boolean;
}
interface Click extends Press {
  readonly detail: number;
  readonly preventDefault: () => void;
  readonly stopPropagation: () => void;
}

/** How long a sheet, or what it has just come to say, takes no press. */
export const UNREAD_MS = 500;

/**
 * Spread on a button in a sheet: it takes a press only once none has been made anywhere on the sheet for
 * half a second, so a finger tapping one spot over and over never presses it.
 */
export const UNHURRIED = { "data-unhurried": "" } as const;

const isUnhurried = ({ target }: Press): boolean =>
  target instanceof Element && target.closest("[data-unhurried]") !== null;

/** What each panel says that can't be read yet: a question may come, or go, while another stands in the same drawer. */
const UNREAD = new WeakMap<Element, Set<() => void>>();

/** Marks a panel as taking no press until all it says can be read: what it gives back takes its own part of that off. */
function markUnread(panel: Element | null): () => void {
  if (panel === null) return () => undefined;
  const all = UNREAD.get(panel) ?? new Set();
  UNREAD.set(panel, all);
  const unmark = () => {
    all.delete(unmark);
    if (all.size === 0) panel.removeAttribute("data-unread");
  };
  all.add(unmark);
  panel.setAttribute("data-unread", "");
  return unmark;
}

/**
 * What stands in `part` has just come back where something else was pressed: it takes no press begun before now, a finger
 * down already included, or within half a second after. Marked meanwhile, so none is drawn pressed.
 */
export function comesBack(part: Element): void {
  const unmark = markUnread(part);
  let isRead = false;
  const stop = () => {
    window.removeEventListener("pointerdown", stopOnceRead, true);
    window.removeEventListener("click", click, true);
  };
  // A press begun from here on is of what stands there.
  const stopOnceRead = () => {
    if (isRead) stop();
  };
  const click = (event: MouseEvent) => {
    // One with no count is a key's or a screen reader's, which begins as it is made.
    const began = isRead && event.detail === 0;
    if (!began && event.target instanceof Node && part.contains(event.target)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
    stopOnceRead();
  };
  window.addEventListener("pointerdown", stopOnceRead, true);
  window.addEventListener("click", click, true);
  window.setTimeout(() => {
    isRead = true;
    unmark();
  }, UNREAD_MS);
}

/** The label pressed, but on its box itself, which is clicked once. */
function labelPressed({ target }: Press): HTMLLabelElement | null {
  const label = target instanceof Element ? target.closest("label") : null;
  return label?.control === target ? null : label;
}

/**
 * Whether a press was made on the sheet within the half second, a finger still down included. The sheet is marked with it,
 * so what will not take a press is not drawn pressed (./sheet.module.css).
 */
function useHurried(dialog: RefObject<HTMLDialogElement | null>) {
  const hurried = useRef(false);
  const calm = useRef<number | undefined>(undefined);
  const mark = useCallback(() => {
    window.clearTimeout(calm.current);
    hurried.current = true;
    dialog.current?.setAttribute("data-hurried", "");
  }, [dialog]);
  const calmSoon = useCallback(() => {
    window.clearTimeout(calm.current);
    calm.current = window.setTimeout(() => {
      hurried.current = false;
      dialog.current?.removeAttribute("data-hurried");
    }, UNREAD_MS);
  }, [dialog]);
  useEffect(() => {
    // The window's, as what the finger was on may have gone from the page.
    const ends = ["pointerup", "pointercancel"] as const;
    const panel = dialog.current;
    for (const end of ends) window.addEventListener(end, calmSoon, true);
    return () => {
      for (const end of ends) window.removeEventListener(end, calmSoon, true);
      window.clearTimeout(calm.current);
      hurried.current = false;
      panel?.removeAttribute("data-hurried");
    };
  }, [dialog, calmSoon]);
  return {
    isHurried: () => hurried.current,
    /** A finger down: until half a second after it is lifted. */
    down: mark,
    /** A key, or a click no finger or key was seen to make. */
    struck: () => {
      mark();
      calmSoon();
    },
  };
}

/**
 * Refuses a press on a sheet that was begun before what it says now could be read: before it was drawn, a finger down
 * already included, or within half a second after. `says` changes with what the sheet says. Meanwhile the sheet is marked,
 * so that what will not take a press is not drawn pressed. One only its cross closes also stays over every other panel.
 */
export function useRead(dialog: RefObject<HTMLDialogElement | null>, crossOnly: boolean, says: string) {
  useFirst(dialog, crossOnly);
  const readable = useRef(false);
  const { isHurried, down, struck } = useHurried(dialog);
  /** Whether a press begun now on what `event` is on counts. */
  const takes = (event: Press) => readable.current && !(isUnhurried(event) && isHurried());
  /** The press on its way, by a finger or a key, and whether what it lands on could be read as it began. */
  const press = useRef<{ readonly byKey: boolean; read: boolean } | null>(null);
  /** The label a press that counted was on: the browser clicks its box as well, which is the same press. */
  const label = useRef<HTMLLabelElement | null>(null);
  useLayoutEffect(() => {
    if (press.current !== null) press.current.read = false;
    const panel = dialog.current;
    const unmark = markUnread(panel);
    const read = window.setTimeout(() => {
      readable.current = true;
      unmark();
    }, UNREAD_MS);
    return () => {
      window.clearTimeout(read);
      readable.current = false;
      unmark();
    };
  }, [dialog, says]);
  return {
    onPointerDownCapture: (event: Press) => {
      const read = takes(event);
      press.current = { byKey: false, read };
      // A press that counts is let finish: marked, its button would lose it.
      if (!(read && isUnhurried(event))) down();
    },
    onKeyDownCapture: (event: KeyPress) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      if (event.repeat) {
        // Held since before what is said now was there, or since it was answered: never a press of its own.
        press.current ??= { byKey: true, read: false };
        return;
      }
      const read = takes(event);
      press.current = { byKey: true, read };
      if (!(read && isUnhurried(event))) struck();
    },
    onClickCapture: (event: Click) => {
      // A click with no count is a key's, or a screen reader's, which begins as it is made. A finger's that began outside
      // the sheet was meant for what was there before it.
      const byKey = event.detail === 0;
      const began = press.current?.byKey === byKey ? press.current.read : byKey && takes(event);
      press.current = null;
      const ofLabel = label.current?.control ?? null;
      label.current = null;
      if (ofLabel !== null && ofLabel === event.target) return;
      if (readable.current && began) {
        label.current = labelPressed(event);
        return;
      }
      if (byKey) struck();
      event.preventDefault();
      event.stopPropagation();
    },
  };
}

/**
 * The same of what is drawn in a dialog that is another part's, as a question in the console's drawer is: heard before
 * the dialog hears it, so a press refused is none of its ways out either.
 */
export function useReadWithin(inside: RefObject<Element | null>, says: string): void {
  const dialog = useRef<HTMLDialogElement | null>(null);
  useLayoutEffect(() => {
    dialog.current = inside.current?.closest("dialog") ?? null;
  });
  const hears = useRead(dialog, false, says);
  const now = useRef(hears);
  useLayoutEffect(() => {
    now.current = hears;
  });
  useLayoutEffect(() => {
    const isInside = ({ target }: Event) => target instanceof Node && dialog.current?.contains(target) === true;
    const down = (event: PointerEvent) => {
      if (isInside(event)) now.current.onPointerDownCapture(event);
    };
    const key = (event: KeyboardEvent) => {
      if (isInside(event)) now.current.onKeyDownCapture(event);
    };
    const click = (event: MouseEvent) => {
      if (!isInside(event)) return;
      now.current.onClickCapture({
        target: event.target,
        detail: event.detail,
        preventDefault: () => {
          event.preventDefault();
        },
        stopPropagation: () => {
          event.stopImmediatePropagation();
        },
      });
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key, true);
    window.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("click", click, true);
    };
  }, []);
}
