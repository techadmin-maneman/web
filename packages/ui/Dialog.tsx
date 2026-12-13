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
import { useModal } from "./useModal.ts";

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
    const stop = (event: KeyboardEvent) => {
      const over = event.target instanceof Element ? event.target.closest("dialog") : null;
      if (event.key === "Escape" && (over === null || over === dialog.current)) event.preventDefault();
    };
    document.addEventListener("keydown", stop);
    return () => {
      document.removeEventListener("keydown", stop);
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
