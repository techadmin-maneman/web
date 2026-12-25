// A panel at the foot of a phone, dragged down by its handle or its head (./PanelHead.tsx): it follows the finger, and
// the page behind it clears as it goes. Let go past a third of its height, or flicked, it closes from where it is;
// otherwise it springs back.

import { useRef, type PointerEvent, type RefObject } from "react";

/** How much of its own height a panel is dragged before letting go closes it. */
const PAST = 1 / 3;

/** How fast a flick is, in pixels a millisecond. */
const FLICK = 0.5;

/** How far a finger moves before it is a drag and not a tap on the cross. */
const TAP = 6;

interface Drag {
  readonly pointer: number;
  readonly from: number;
  /** Where the finger was lately, and when: its speed as it lets go. */
  readonly was: { readonly at: number; readonly y: number }[];
  moving: boolean;
}

/** The last tenth of a second of a drag: a finger that has stopped before letting go is not a flick. */
const LATELY_MS = 100;

const SPRING = "--local-move";
const DRAGGED = "--local-dragged";

function follow(panel: HTMLElement, by: number): void {
  panel.dataset.dragging = "";
  panel.style.transform = `translateY(${String(by)}px)`;
  panel.style.setProperty(DRAGGED, String(Math.min(1, by / panel.offsetHeight)));
}

function springBack(panel: HTMLElement): void {
  delete panel.dataset.dragging;
  panel.style.setProperty(SPRING, "var(--duration-quick)");
  panel.style.removeProperty("transform");
  panel.style.removeProperty(DRAGGED);
}

function speedOf(drag: Drag, at: number, y: number): number {
  const first = drag.was.find((each) => at - each.at <= LATELY_MS);
  return first === undefined || at <= first.at ? 0 : (y - first.y) / (at - first.at);
}

export type DragHandlers = ReturnType<typeof useDragShut>;

/** What the handle and the head listen for. `shut` is what the panel's other ways out do; null where it may not be dragged. */
export function useDragShut(panel: RefObject<HTMLElement | null>, shut: (() => void) | null) {
  const drag = useRef<Drag | null>(null);

  const letGo = (event: PointerEvent<HTMLElement>, may: boolean) => {
    const was = drag.current;
    const shown = panel.current;
    if (was?.pointer !== event.pointerId) return;
    drag.current = null;
    if (!was.moving || shown === null) return;
    const by = event.clientY - was.from;
    const far = by > shown.offsetHeight * PAST || (by > TAP && speedOf(was, event.timeStamp, event.clientY) > FLICK);
    if (!may || !far || shut === null) {
      springBack(shown);
      return;
    }
    shut();
    // Asked first, or kept open: it is still there, so it goes back to its place.
    requestAnimationFrame(() => {
      springBack(shown);
    });
  };

  return {
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (shut === null || !event.isPrimary || event.button !== 0) return;
      // One let go where nothing here heard it, off the head or outside the window, left the panel down.
      if (panel.current?.dataset.dragging !== undefined) springBack(panel.current);
      drag.current = {
        pointer: event.pointerId,
        from: event.clientY,
        was: [{ at: event.timeStamp, y: event.clientY }],
        moving: false,
      };
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      const now = drag.current;
      if (now?.pointer !== event.pointerId || panel.current === null) return;
      // A mouse let go off the head comes back over it with no button down: it drags nothing.
      if (event.buttons === 0) {
        letGo(event, false);
        return;
      }
      const by = event.clientY - now.from;
      if (!now.moving && by < TAP) return;
      if (!now.moving) {
        now.moving = true;
        // From here the finger is the panel's, wherever it goes; a press on the cross beneath it is not made.
        event.currentTarget.setPointerCapture(event.pointerId);
      }
      now.was.push({ at: event.timeStamp, y: event.clientY });
      follow(panel.current, Math.max(0, by));
    },
    onPointerUp: (event: PointerEvent<HTMLElement>) => {
      letGo(event, true);
    },
    onPointerCancel: (event: PointerEvent<HTMLElement>) => {
      letGo(event, false);
    },
  };
}
