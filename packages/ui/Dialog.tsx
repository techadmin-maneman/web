// A panel that opens over the page as a native modal <dialog>, as the ops
// console's drawer and move picker do: the page behind it is inert and the
// keyboard stays inside it. The panel takes the keyboard itself as it
// opens, so its name is read before its first control.
//
// Escape asks it to close, and the caller decides whether it may: not while a
// move is being sent, or the same job could be sent twice. Held open so, its
// Escape is stopped before the browser sees it: a second one would close it
// whatever the caller said and, opened again, it would have lost its place.
// A phone's Back is the browser's own way to close it, so it stays so, and
// one that closes it finds it opened again while the caller still draws it.

import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { focusWas } from "./hold-open.ts";
import { useModal } from "./useModal.ts";

/** The dialog on top: each is drawn in the page after the one it was opened over. */
const topmost = () => [...document.querySelectorAll("dialog[open]")].at(-1);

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

export function Dialog({
  labelledBy,
  className,
  canClose,
  onDismiss,
  children,
}: {
  readonly labelledBy: string;
  /** The panel's own look: its width, its place, its ground. */
  readonly className: string | undefined;
  readonly canClose: boolean;
  readonly onDismiss: () => void;
  readonly children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const leaving = useModal(dialog);

  useLayoutEffect(() => {
    dialog.current?.focus();
  }, []);

  useEffect(() => {
    if (canClose) return undefined;
    const was = focusWas();
    const shown = dialog.current;
    const stop = (event: KeyboardEvent) => {
      if (event.key === "Escape" && topmost() === shown) event.preventDefault();
    };
    document.addEventListener("keydown", stop);
    return () => {
      document.removeEventListener("keydown", stop);
      giveFocusBack(shown, was);
    };
  }, [canClose]);

  return (
    <dialog
      ref={dialog}
      className={className}
      aria-labelledby={labelledBy}
      tabIndex={-1}
      onCancel={(event) => {
        // React passes on the cancel of a dialog opened from this one, and of a file box in it: neither is its own.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        if (canClose) onDismiss();
      }}
      onClose={(event) => {
        const closed = event.currentTarget;
        if (!leaving.current && closed.isConnected && !closed.open) closed.showModal();
      }}
    >
      {children}
    </dialog>
  );
}
