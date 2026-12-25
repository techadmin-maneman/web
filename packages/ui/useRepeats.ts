// A key held down steps again and again, as a count's plus does (./Stepper.tsx): after a moment, then at a steady pace.
// It stops as it is let go or left, when the page is, as a call comes in, and once there is no further to go.

import { useEffect, useRef, type MouseEvent, type PointerEvent } from "react";

/** How long it is held before it repeats, and how long between one step and the next. */
const HELD_MS = 400;
const EACH_MS = 120;

/** The handlers of a key that takes one `step` at a press; `ended`, there is none left to take. */
export function useRepeats(step: () => void, ended: boolean) {
  const latest = useRef(step);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** It has repeated, so letting go is not one press more. */
  const repeated = useRef(false);
  const stop = () => {
    clearTimeout(timer.current);
  };
  useEffect(() => {
    latest.current = step;
  });
  useEffect(() => {
    if (ended) stop();
  }, [ended]);
  useEffect(() => {
    window.addEventListener("blur", stop);
    document.addEventListener("visibilitychange", stop);
    return () => {
      stop();
      window.removeEventListener("blur", stop);
      document.removeEventListener("visibilitychange", stop);
    };
  }, []);
  const again = () => {
    repeated.current = true;
    timer.current = setTimeout(again, EACH_MS);
    latest.current();
  };
  return {
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
      stop();
      repeated.current = false;
      if (event.button !== 0 || ended) return;
      // A finger's press is held to the key it began on, which would not hear it slide off.
      if (event.pointerType === "touch") event.currentTarget.releasePointerCapture(event.pointerId);
      timer.current = setTimeout(again, HELD_MS);
    },
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    onBlur: stop,
    // A long press on a phone would open its menu.
    onContextMenu: (event: MouseEvent) => {
      event.preventDefault();
    },
    onClick: (event: MouseEvent) => {
      stop();
      // One from the keyboard has no count of presses, and is never the end of a hold.
      if (event.detail > 0 && repeated.current) return;
      step();
    },
  };
}
