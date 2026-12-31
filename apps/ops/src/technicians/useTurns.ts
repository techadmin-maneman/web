// Counts what is done to a technician on a page, so a read that comes late speaks only of the last thing done.

import { useCallback, useRef } from "react";

/** Begins a thing done, and gives back whether it is still the last. */
export type Begin = () => () => boolean;

export function useTurns(): Begin {
  const last = useRef(0);
  return useCallback(() => {
    const mine = (last.current += 1);
    return () => last.current === mine;
  }, []);
}

/** The page read again after an edit is saved: a roster read before the edit no longer has the page. */
export const overEarlier = (begin: Begin, read: () => Promise<void>) => () => {
  begin();
  return read();
};
