// A page beneath a Safety sheet stands still: no card comes, goes or moves under an SOS (../frame/Safety.tsx). What it is
// drawn from goes on being read, and is drawn as the sheet closes. A page may stand still beneath a sheet of its own too,
// which would go with what it was opened from.

import { useLayoutEffect, useRef } from "react";
import { useSos } from "./sos.ts";

/**
 * `now`, or what it was as a Safety sheet, or one of the page's own (`hasSheet`), opened, until both are closed; `unread`
 * where none had been drawn by then.
 */
export function useStill<T>(now: T, unread: T, hasSheet = false): T {
  const isCovered = useSos().sheets > 0 || hasSheet;
  const drawn = useRef(unread);
  if (!isCovered) drawn.current = now;
  return drawn.current;
}

/** What a page is told as one of its own sheets opens and closes. */
export type OnSheet = (isOpen: boolean) => void;

/** Tells the page while a sheet it holds still for is open. */
export function useHolds(isOpen: boolean, onSheet: OnSheet): void {
  useLayoutEffect(() => {
    if (!isOpen) return;
    onSheet(true);
    return () => {
      onSheet(false);
    };
  }, [isOpen, onSheet]);
}
