// What came of a press, said at the top of a page or a drawer, brought into sight: the button may be far beneath it.

import { useEffect, useRef, type RefObject } from "react";

/** The line to say it in, scrolled to each time `came` is something new; null while nothing has come of a press. */
export function useInSight(came: object | null): RefObject<HTMLSpanElement | null> {
  const line = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (came !== null) line.current?.scrollIntoView({ block: "center" });
  }, [came]);
  return line;
}
