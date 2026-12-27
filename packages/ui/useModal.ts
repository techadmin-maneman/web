import { useLayoutEffect, useRef, type RefObject } from "react";
import { isFocusFree } from "./arrival.ts";
import { leave } from "./overlay-leave.ts";
import { changedUnderfoot } from "./second-tap.ts";

/** The dialogs open now, in the order they were opened, which is not always the page's: a drawer is drawn at its end. */
const opened: Element[] = [];

/** The dialog on top, never one in a copy seen leaving. One opened by other code than ours is taken to be over ours. */
export function topmost(): Element | undefined {
  const open = [...document.querySelectorAll("dialog[open]")].filter((each) => each.closest("[data-leaving]") === null);
  return open.findLast((each) => !opened.includes(each)) ?? opened.findLast((each) => open.includes(each));
}

/** The dialogs whose words must be read before anything else on the screen. */
const first = new Set<Element>();

/** Keeps an open dialog over every other until what it gives back is called. */
function keepFirst(shown: HTMLDialogElement): () => void {
  const over = () => {
    const top = topmost();
    if (!shown.open || top === undefined || top === shown || first.has(top)) return;
    shown.close();
    shown.showModal();
    shown.focus();
    opened.splice(opened.indexOf(shown), 1);
    opened.push(shown);
    tell();
  };
  over();
  first.add(shown);
  const stop = onTopmost(over);
  return () => {
    first.delete(shown);
    stop();
  };
}

/** Whether a dialog kept first is open over this one, which then goes unseen. */
const goesUnseen = (shown: Element): boolean =>
  [...first].some((each) => each !== shown && (each as HTMLDialogElement).open);

/** What had the keyboard as each dialog opened. */
const openers = new WeakMap<Element, Element | null>();

const inClosed = (at: Element | null): Element | null => at?.closest("dialog:not([open])") ?? null;

/**
 * The browser hands the keyboard back as a dialog closes, but not of two that go together: the lower's opener cannot take
 * it while the upper is open, and the upper's stood in the lower. It goes to the opener of the lowest that went.
 */
function handBack(closed: Element): void {
  if (!isFocusFree() && inClosed(document.activeElement) === null) return;
  let to = openers.get(closed);
  for (let beneath = inClosed(to ?? null); beneath !== null; beneath = inClosed(to ?? null)) to = openers.get(beneath);
  if (to instanceof HTMLElement && to.isConnected) to.focus();
}

const listeners = new Set<() => void>();

const tell = () => {
  for (const listener of listeners) listener();
};

/** Tells `listener` whenever a dialog opens or closes, so what stands on the one on top can move with it. */
export function onTopmost(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Shows a dialog leaving, once each time it closes, at the first that is heard of it: the browser about to close it,
 * the browser having closed it, or its owner taking it off the page. One opened again where it stood was never leaving.
 */
function watchLeaving(shown: HTMLDialogElement) {
  let takeBack: (() => void) | null = null;
  const goes = () => {
    if (!goesUnseen(shown)) takeBack ??= leave(shown);
  };
  const stays = () => {
    takeBack?.();
    takeBack = null;
  };
  const about = (event: Event) => {
    if (event.target !== shown) return;
    if ((event as ToggleEvent).newState === "closed") goes();
    else stays();
  };
  const closed = (event: Event) => {
    if (event.target !== shown) return;
    if (shown.open) stays();
    else {
      goes();
      changedUnderfoot();
    }
    tell();
  };
  shown.addEventListener("beforetoggle", about);
  shown.addEventListener("close", closed);
  const stop = () => {
    shown.removeEventListener("beforetoggle", about);
    shown.removeEventListener("close", closed);
  };
  return { goes, stays, stop };
}

/**
 * Keeps a <dialog> open as a modal for as long as it is drawn: the page behind
 * it is inert and the keyboard stays inside. As it leaves the page it is closed
 * first, so the browser hands the keyboard back to whatever opened it, and a
 * copy of it is seen going (./overlay-leave.ts).
 *
 * That last close is the page's, not the person's, so it must not count as
 * one: the answer is true from then on, and a close handler checks it.
 */
export function useModal(dialog: RefObject<HTMLDialogElement | null>): RefObject<boolean> {
  const leaving = useRef(false);
  const takeBack = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    const shown = dialog.current;
    if (shown === null) return undefined;
    leaving.current = false;
    // As it is developed, React takes each part off the page and puts it back at once: that one was never leaving.
    takeBack.current?.();
    const watched = watchLeaving(shown);
    openers.set(shown, document.activeElement);
    shown.showModal();
    opened.push(shown);
    changedUnderfoot();
    tell();
    return () => {
      leaving.current = true;
      watched.goes();
      watched.stop();
      if (shown.open) changedUnderfoot();
      shown.close();
      handBack(shown);
      opened.splice(opened.indexOf(shown), 1);
      takeBack.current = watched.stays;
      tell();
    };
  }, [dialog]);
  return leaving;
}

/**
 * Keeps a dialog drawn over every other for as long as `now`: over one open already, and over one that opens meanwhile,
 * by itself or from a panel beneath. Of two kept so, the later stays on top. Call it after useModal has opened it.
 */
export function useFirst(dialog: RefObject<HTMLDialogElement | null>, now: boolean): void {
  useLayoutEffect(() => (now && dialog.current !== null ? keepFirst(dialog.current) : undefined), [dialog, now]);
}
