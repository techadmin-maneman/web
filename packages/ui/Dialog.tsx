// The base under every panel that opens over the page as a native modal <dialog> its caller takes away: the console's
// drawer (./Drawer.tsx), and a screen of its own over another, as the technician app's camera. The page behind it is
// inert and the keyboard stays inside it. The panel takes the keyboard itself as it opens, so its name is read before
// its first control.
//
// Its ways out (./useWaysOut.ts) ask it to close, and the caller decides whether it may: not while a move is being sent,
// or the same job could be sent twice. One the browser closes all the same is opened again while the caller draws it.

import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { focusWas } from "./hold-open.ts";
import { topmost } from "./useModal.ts";
import { useWaysOut } from "./useWaysOut.ts";

/** How many frames a box still held is waited for: its form draws the answer a moment after the write is answered. */
const FRAMES = 10;

/**
 * The focus a box lost as it was held while its dialog sent, given back once it may be used again; the dialog has it
 * where the box has gone, stays out of use, or was held before its write went, as a photograph made small first. Focus
 * taken meanwhile is left where it is.
 */
function giveFocusBack(dialog: HTMLDialogElement | null, was: Element | null, frames = FRAMES): void {
  if (dialog === null) return;
  requestAnimationFrame(() => {
    if (!dialog.isConnected || topmost() !== dialog) return;
    if (document.activeElement === document.body && was instanceof HTMLElement) was.focus({ preventScroll: true });
    if (document.activeElement !== document.body) return;
    if (was?.isConnected === true && frames > 0) giveFocusBack(dialog, was, frames - 1);
    else dialog.focus({ preventScroll: true });
  });
}

const never = () => false;

export function Dialog({
  ref,
  labelledBy,
  className,
  canClose,
  onDismiss,
  onBack,
  inHistory = false,
  outside = never,
  children,
}: {
  readonly ref?: RefObject<HTMLDialogElement | null>;
  readonly labelledBy: string;
  /** The panel's own look: its width, its place, its ground. */
  readonly className: string | undefined;
  readonly canClose: boolean;
  readonly onDismiss: () => void;
  /** Where it is a step in, what a phone's Back does instead. */
  readonly onBack?: (() => void) | undefined;
  /** Whether Back closes it, rather than leaving the page. */
  readonly inHistory?: boolean;
  /** Whether a press outside closes it, asked as it is made. */
  readonly outside?: () => boolean;
  readonly children: ReactNode;
}) {
  const own = useRef<HTMLDialogElement>(null);
  const dialog = ref ?? own;
  const listens = useWaysOut(dialog, {
    held: !canClose,
    way: onDismiss,
    asks: true,
    outside,
    onBack,
    inHistory,
    keepsEscape: false,
  });

  useEffect(() => {
    if (canClose) return undefined;
    const was = focusWas();
    const shown = dialog.current;
    return () => {
      giveFocusBack(shown, was);
    };
  }, [dialog, canClose]);

  return (
    <dialog
      ref={dialog}
      className={className}
      data-ground="card"
      aria-labelledby={labelledBy}
      tabIndex={-1}
      {...listens}
    >
      {children}
    </dialog>
  );
}
