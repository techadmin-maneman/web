// The body of a sheet or a drawer that scrolls and holds nothing the keyboard stops at, as one of words alone, is a stop
// itself, by the panel's own name: the arrows and Page Down move it in every browser. One that fits, or holds a control
// to go on to, is none.

import { useLayoutEffect, type RefObject } from "react";

const STOPS =
  'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex="0"]';

export function useScrollStop(body: RefObject<HTMLElement | null>, titleId: string): void {
  useLayoutEffect(() => {
    const box = body.current;
    if (box === null) return undefined;
    const look = () => {
      if (box.scrollHeight > box.clientHeight && box.querySelector(STOPS) === null) {
        box.tabIndex = 0;
        box.setAttribute("role", "group");
        box.setAttribute("aria-labelledby", titleId);
      } else if (document.activeElement !== box) {
        for (const each of ["tabindex", "role", "aria-labelledby"]) box.removeAttribute(each);
      }
    };
    look();
    const sized = typeof ResizeObserver === "function" ? new ResizeObserver(look) : null;
    sized?.observe(box);
    const drawn = new MutationObserver(look);
    drawn.observe(box, { childList: true, subtree: true });
    return () => {
      sized?.disconnect();
      drawn.disconnect();
    };
  }, [body, titleId]);
}
