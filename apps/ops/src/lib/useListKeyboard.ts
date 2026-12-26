// The keyboard in a list whose items have buttons of their own (./Moves.tsx): each waits while a press of one is sent,
// which takes the keyboard from it, and an item taken off takes its buttons with it.

import { isFocusFree } from "@maneman/ui/arrival";
import { useEffect, useRef, type MouseEvent } from "react";

const usable = (within: Element | undefined) => [
  ...(within?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []),
];

/**
 * Given back once a press is answered: to the button pressed, or another of its item's where it can do no more, as Up
 * can't for the first. With its item taken off, to the last of those of the one now in its place, or of the last; with
 * none left, to the first button there is. An item's buttons stand in one `data-moves`.
 */
export function useListKeyboard<Holder extends HTMLElement>(isHeld: boolean) {
  const holder = useRef<Holder>(null);
  const pressed = useRef<{ readonly button: HTMLButtonElement; readonly at: number } | null>(null);
  const rows = () => [...(holder.current?.querySelectorAll("[data-moves]") ?? [])];
  useEffect(() => {
    if (isHeld || pressed.current === null || holder.current === null) return;
    const [{ button, at }, on] = [pressed.current, document.activeElement];
    pressed.current = null;
    // Anything else pressed meanwhile keeps it.
    if (!isFocusFree() && on !== button && on?.contains(holder.current) !== true) return;
    const now = rows();
    const own = now.findIndex((row) => row.contains(button));
    const isThere = own !== -1;
    const buttons = usable(now[isThere ? own : Math.min(at, now.length - 1)]);
    const next = isThere ? (buttons.find((each) => each === button) ?? buttons[0]) : buttons.at(-1);
    // One that has not moved stands where the press was, and why it was refused may have been brought into view.
    (next ?? usable(holder.current)[0])?.focus({ preventScroll: !isThere || own === at });
  }, [isHeld]);
  return {
    ref: holder,
    onClickCapture: ({ target }: MouseEvent) => {
      const button = target instanceof Element ? target.closest("button") : null;
      const at = rows().findIndex((row) => row.contains(button));
      if (button !== null && at !== -1) pressed.current = { button, at };
    },
  };
}
