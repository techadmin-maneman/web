// What stands beside its button and is no dialog closes as a person expects (./Popover.tsx, ./BesideButton.tsx).

import { useEffect, useRef, type RefObject } from "react";

/** A press outside it closes it, and so does Escape, which hands the keyboard back to its button. */
export function useDismissed(
  open: boolean,
  trigger: RefObject<HTMLElement | null>,
  setOpen: (open: boolean) => void,
): readonly [RefObject<HTMLDivElement | null>, () => void] {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      if (event.target instanceof Node && root.current?.contains(event.target) !== true) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // The panel alone, not the drawer it may stand in, which the browser would close on the same key.
      event.preventDefault();
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
    };
  }, [open, trigger, setOpen]);
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  return [root, close];
}
