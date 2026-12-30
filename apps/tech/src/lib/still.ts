// A page beneath a Safety sheet stands still: no card comes, goes or moves under an SOS (../frame/Safety.tsx). What it is
// drawn from goes on being read, and is drawn as the sheet closes.

import { useRef } from "react";
import { useSos } from "./sos.ts";

/** `now`, or what it was as a Safety sheet opened, until it closes; `unread` where none had been drawn by then. */
export function useStill<T>(now: T, unread: T): T {
  const isCovered = useSos().sheets > 0;
  const drawn = useRef(unread);
  if (!isCovered) drawn.current = now;
  return drawn.current;
}
