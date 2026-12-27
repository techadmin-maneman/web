// A panel beside its button (./Popover.tsx, ./BesidePanel.tsx) seen going back to it once it is closed: a copy of it goes
// (./overlay-leave.ts), so nothing waits for it.

import { useLayoutEffect, useRef, type RefObject } from "react";
import { leave } from "./overlay-leave.ts";

export function useSeenLeaving(panel: RefObject<HTMLElement | null>): void {
  const takeBack = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    const shown = panel.current;
    if (shown === null) return undefined;
    // As it is developed, React takes each part off the page and puts it back at once: that one was never leaving.
    takeBack.current?.();
    return () => {
      takeBack.current = leave(shown);
    };
  }, [panel]);
}
