// A message sent away with a finger or a pointer (./Messages.tsx): it follows sideways either way, or down, and goes once
// let go past a point or flicked. Short of that it returns to its place.

import { useRef, type PointerEvent, type RefObject } from "react";

/** How far it moves before it is a swipe and not a press on its button. */
const TAP = 6;
/** How far down, and how much of its own width sideways, before letting go sends it away. */
const DOWN = 24;
const ASIDE = 1 / 4;
/** How fast a flick is, in pixels a millisecond. */
const FLICK = 0.5;

interface Swipe {
  readonly pointer: number;
  readonly x: number;
  readonly y: number;
  readonly at: number;
  way: "aside" | "down" | null;
}

const X = "--local-aside";
const Y = "--local-down";

function put(box: HTMLElement, aside: number, down: number): void {
  box.style.setProperty(X, `${String(aside)}px`);
  box.style.setProperty(Y, `${String(down)}px`);
}

function home(box: HTMLElement): void {
  delete box.dataset.swiping;
  box.style.removeProperty(X);
  box.style.removeProperty(Y);
}

/** The way it is going, once it has gone far enough to tell; up is no way out. */
function wayOf(aside: number, down: number): Swipe["way"] {
  if (Math.abs(aside) >= TAP && Math.abs(aside) > Math.abs(down)) return "aside";
  return down >= TAP ? "down" : null;
}

/** What the message listens for. `onAway` is null while it must stay. */
export function useSwipeAway(box: RefObject<HTMLElement | null>, onAway: (() => void) | null) {
  const swipe = useRef<Swipe | null>(null);

  const letGo = (event: PointerEvent<HTMLElement>, may: boolean) => {
    const was = swipe.current;
    const shown = box.current;
    if (was?.pointer !== event.pointerId) return;
    swipe.current = null;
    if (was.way === null || shown === null) return;
    const by = was.way === "aside" ? Math.abs(event.clientX - was.x) : event.clientY - was.y;
    const past = by > (was.way === "aside" ? shown.offsetWidth * ASIDE : DOWN);
    const flicked = by > TAP && by / Math.max(1, event.timeStamp - was.at) > FLICK;
    if (may && onAway !== null && (past || flicked)) onAway();
    else home(shown);
  };

  return {
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (onAway === null || !event.isPrimary || event.button !== 0) return;
      swipe.current = {
        pointer: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        at: event.timeStamp,
        way: null,
      };
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      const now = swipe.current;
      if (now?.pointer !== event.pointerId || box.current === null) return;
      // Let go outside the window, where nothing here heard it.
      if (event.buttons === 0) {
        letGo(event, false);
        return;
      }
      const aside = event.clientX - now.x;
      const down = event.clientY - now.y;
      if (now.way === null) {
        now.way = wayOf(aside, down);
        if (now.way === null) return;
        // From here the pointer is the message's: a press on the button beneath it is not made.
        event.currentTarget.setPointerCapture(event.pointerId);
        box.current.dataset.swiping = "";
      }
      if (now.way === "aside") put(box.current, aside, 0);
      else put(box.current, 0, Math.max(0, down));
    },
    onPointerUp: (event: PointerEvent<HTMLElement>) => {
      letGo(event, true);
    },
    onPointerCancel: (event: PointerEvent<HTMLElement>) => {
      letGo(event, false);
    },
  };
}
