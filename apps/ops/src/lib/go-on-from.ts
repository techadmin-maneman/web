// Where the keyboard goes once the button pressed has gone with what it changed, on the page itself; from a drawer,
// ./heading-after.ts.

import { isFocusFree } from "@maneman/ui/arrival";

/** How many frames the button pressed is given to go: about half a second. */
const FRAMES = 30;

/** Moves the keyboard to `next` once the button pressed has gone, unless it is elsewhere by then. */
export function goOnFrom(next: () => HTMLElement | null): void {
  const pressed = document.activeElement;
  // The change may be drawn some frames after it is asked for, the button standing until then.
  const look = (left: number) => {
    requestAnimationFrame(() => {
      if (isFocusFree()) next()?.focus({ preventScroll: true });
      else if (document.activeElement === pressed && left > 0) look(left - 1);
    });
  };
  look(FRAMES);
}
