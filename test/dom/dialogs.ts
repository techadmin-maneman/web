// jsdom draws a <dialog> but cannot open one as a modal: the console's drawers open as one, so a page's tests open
// them as jsdom can, by the attribute alone. Nor does it lay anything out to scroll, so bringing a question asked in a
// drawer into view does nothing, unless a test watches it with its own.
//
// A press a test makes by click() is a person's who has read what the dialog says: the half second it takes no press for
// (packages/ui/useRead.ts) is over by then. A test of that half second keeps time itself (vi.useFakeTimers).

import { act } from "react";
import { afterSheets } from "../../packages/ui/sheetHistory.ts";
import { UNREAD_MS } from "../../packages/ui/standing.ts";
import { hiddenLook } from "../../packages/ui/VisuallyHidden.tsx";

/** Whether the test turns the timers itself; one that fixes the date alone does not. */
const isTimeKept = (): boolean => Reflect.has(globalThis.setTimeout, "clock");

function readBeforeAPress(): void {
  if (isTimeKept()) return;
  const { setTimeout: later, clearTimeout: forget } = globalThis;
  const reads = new Map<unknown, () => void>();
  const timed = (run: (...given: unknown[]) => void, ms?: number, ...given: unknown[]) => {
    const timer = later(run, ms, ...given);
    if (ms === UNREAD_MS) reads.set(timer, run);
    return timer;
  };
  Reflect.set(globalThis, "setTimeout", Object.assign(timed, later));
  Reflect.set(globalThis, "clearTimeout", (timer: ReturnType<typeof later>) => {
    reads.delete(timer);
    forget(timer);
  });
  window.addEventListener(
    "click",
    ({ target, detail }) => {
      if (isTimeKept() || detail !== 0 || !(target instanceof Element) || target.closest("[data-unread]") === null)
        return;
      for (const [timer, run] of reads) {
        clearTimeout(timer as number);
        run();
      }
    },
    true,
  );
}

export function openDialogsAsJsdomCan(): void {
  Reflect.set(HTMLDialogElement.prototype, "showModal", function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  });
  Reflect.set(HTMLDialogElement.prototype, "close", function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  });
  if (!Reflect.has(Element.prototype, "scrollIntoView")) {
    Reflect.set(Element.prototype, "scrollIntoView", () => undefined);
  }
  readBeforeAPress();
}

/**
 * Once the entry of a question or drawer that has gone is out of the history: a test that leaves one open waits for it,
 * or the next, whose first press ends the panels' own wait for it, would hear the step back as its own Back.
 */
export const historySettled = () =>
  act(async () => {
    await Promise.resolve();
    await new Promise<void>((done) => {
      afterSheets(done);
    });
  });

/** The words a person sees in a part, without those drawn for a screen reader alone. */
export function wordsInSight(part: Element | null | undefined): string {
  const drawn = part?.cloneNode(true) as Element | undefined;
  for (const hidden of drawn?.querySelectorAll(`.${hiddenLook}`) ?? []) hidden.remove();
  return drawn?.textContent ?? "";
}

/** A press on the page beside the dialog opened last, begun and ended there: all but its corner is, laid out by jsdom. */
export function pressBeside(): void {
  const dialog = [...document.querySelectorAll("dialog[open]")].at(-1);
  act(() => {
    for (const type of ["pointerdown", "click"])
      dialog?.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: 5, clientY: 5 }));
  });
}
