// The ways out of a panel over the page, one set for a sheet, a drawer and a dialog: Escape, a phone's Back, a tap
// outside, and a drag down (./useDragShut.ts), all ending the same way. While it is held none of them works, so what is
// on its way in it is seen to be done.

import {
  useEffect,
  useLayoutEffect,
  useRef,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
  type SyntheticEvent,
} from "react";
import { enterSheet } from "./sheetHistory.ts";
import { hasBeside } from "./useBeside.ts";
import { topmost, useModal } from "./useModal.ts";

export interface WaysOut {
  readonly held: boolean;
  /** What a way out does: closes the panel, or answers the question it asks. */
  readonly way: () => void;
  /** Escape is an answer the caller gives, not a close the browser makes. */
  readonly asks: boolean;
  /** Whether a press outside, as it is made, is a way out. */
  readonly outside: () => boolean;
  /** The panel is a step in: a phone's Back goes a step back, and the panel stays. */
  readonly onBack?: (() => void) | undefined;
  /** It has its own entry in the history, so Back closes it and not the page (./sheetHistory.ts). */
  readonly inHistory: boolean;
  /** It is drawn inside something with an Escape of its own, a row being changed or a drawer, which must not hear this one. */
  readonly keepsEscape: boolean;
  /** It has closed, not as it leaves the page. Left out by a panel its caller takes away, which one closed by the browser itself reopens. */
  readonly onClosed?: (() => void) | undefined;
}

/** A press on the page around the panel. It has the dialog as its target, as one on the panel's own ground has, so its place tells them apart. */
function isOutside(event: MouseEvent<HTMLDialogElement>): boolean {
  if (event.target !== event.currentTarget) return false;
  const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
  return event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom;
}

function useBack(ways: RefObject<WaysOut>, inHistory: boolean): void {
  useLayoutEffect(() => {
    if (!inHistory) return undefined;
    return enterSheet(
      () => {
        ways.current.way();
      },
      () => {
        const { held, onBack } = ways.current;
        if (held) return true;
        onBack?.();
        return onBack !== undefined;
      },
    );
  }, [ways, inHistory]);
}

/**
 * Keeps the dialog's Escape from what it is drawn in. Heard as the page has it: a row being changed listens on its own
 * element, which hears a key before React passes it on.
 */
function useKeptEscape(dialog: RefObject<HTMLDialogElement | null>, ways: RefObject<WaysOut>): void {
  useLayoutEffect(() => {
    const element = dialog.current;
    const keep = (event: KeyboardEvent) => {
      if (!ways.current.keepsEscape || event.key !== "Escape" || topmost() !== element) return;
      event.stopPropagation();
      if (ways.current.held) event.preventDefault();
    };
    element?.addEventListener("keydown", keep);
    return () => {
      element?.removeEventListener("keydown", keep);
    };
  }, [dialog, ways]);
}

/**
 * What had the focus may be taken off the panel, as a button is once what it asks for is done. The panel takes the focus
 * then, or it would fall to the page behind. Focus given meanwhile, as to a step's title, is left where it is.
 */
function useKeptFocus(dialog: RefObject<HTMLDialogElement | null>): void {
  useLayoutEffect(() => {
    const element = dialog.current;
    if (element === null) return undefined;
    let last: Element | null = null;
    const note = () => {
      last = document.activeElement;
    };
    const taken = new MutationObserver(() => {
      if (last?.isConnected !== false || document.activeElement !== document.body || topmost() !== element) return;
      last = null;
      element.focus({ preventScroll: true });
    });
    element.addEventListener("focusin", note);
    taken.observe(element, { childList: true, subtree: true });
    return () => {
      element.removeEventListener("focusin", note);
      taken.disconnect();
    };
  }, [dialog]);
}

/**
 * Opens the dialog for as long as it is drawn (./useModal.ts), and gives what it listens for. While it is held its
 * Escape is kept from the browser, which would close it on a second one whatever was said; a dialog opened over it
 * keeps its own.
 */
export function useWaysOut(dialog: RefObject<HTMLDialogElement | null>, given: WaysOut) {
  const ways = useRef(given);
  useLayoutEffect(() => {
    ways.current = given;
  });
  const leaving = useModal(dialog);
  // The panel takes the keyboard itself as it opens, so its name is read before its first control.
  useLayoutEffect(() => {
    dialog.current?.focus();
  }, [dialog]);
  useBack(ways, given.inHistory);
  useKeptEscape(dialog, ways);
  useKeptFocus(dialog);

  const { held } = given;
  useEffect(() => {
    if (!held) return undefined;
    const stop = (event: KeyboardEvent) => {
      if (event.key === "Escape" && topmost() === dialog.current) event.preventDefault();
    };
    document.addEventListener("keydown", stop);
    return () => {
      document.removeEventListener("keydown", stop);
    };
  }, [dialog, held]);

  const pressedOutside = useRef(false);
  const besideAtPress = useRef(false);
  // Before anything else hears the press: the menu it closes may have gone by the time the dialog does.
  useEffect(() => {
    const pressed = () => {
      besideAtPress.current = hasBeside(dialog.current);
    };
    window.addEventListener("pointerdown", pressed, { capture: true });
    return () => {
      window.removeEventListener("pointerdown", pressed, { capture: true });
    };
  }, [dialog]);
  return {
    onCancel: (event: SyntheticEvent<HTMLDialogElement>) => {
      // React passes on the cancel of a dialog opened from this one, and of a file box in it: neither is its own.
      if (event.target !== event.currentTarget || !(given.asks || held)) return;
      event.preventDefault();
      if (!held) given.way();
    },
    onClose: (event: SyntheticEvent<HTMLDialogElement>) => {
      const closed = event.currentTarget;
      // One that arrives once the panel is open again is stale: the caller stepped out of the way and back.
      if (leaving.current || closed.open || !closed.isConnected) return;
      // Closed by the browser itself all the same, as a phone's Back can.
      if (held || given.onClosed === undefined) closed.showModal();
      else given.onClosed();
    },
    onPointerDown: (event: PointerEvent<HTMLDialogElement>) => {
      pressedOutside.current = !besideAtPress.current && isOutside(event);
    },
    onClick: (event: MouseEvent<HTMLDialogElement>) => {
      const both = pressedOutside.current && isOutside(event);
      pressedOutside.current = false;
      if (both && !held && given.outside()) given.way();
    },
  };
}
