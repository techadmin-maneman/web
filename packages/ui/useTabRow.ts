// A row of tabs on one line (./Tabs.tsx): what does not fit scrolls sideways inside it, an edge with more past it fades,
// the current tab stands in the middle once chosen, and its line slides there from the one left.

import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { slideFrom, wantsLessMotion } from "./slide.ts";

const CURRENT = '[aria-current="page"], [aria-selected="true"]';

/** Says on the row which of its edges has more past it, for its styles to fade. A pixel's part is a rounding. */
function sayMore(row: HTMLElement): void {
  const past = row.scrollWidth - row.clientWidth - row.scrollLeft;
  row.dataset.more = [row.scrollLeft > 1 && "start", past > 1 && "end"].filter(Boolean).join(" ");
}

function isInView(row: HTMLElement, tab: HTMLElement): boolean {
  const shown = row.getBoundingClientRect();
  const drawn = tab.getBoundingClientRect();
  return drawn.left >= shown.left - 1 && drawn.right <= shown.right + 1;
}

/** Scrolls the row alone, never the page. */
function toMiddle(row: HTMLElement, tab: HTMLElement, eased: boolean): void {
  const shown = row.getBoundingClientRect();
  const drawn = tab.getBoundingClientRect();
  const left = row.scrollLeft + drawn.left - shown.left - (shown.width - drawn.width) / 2;
  if (eased && typeof row.scrollTo === "function" && !wantsLessMotion()) row.scrollTo({ left, behavior: "smooth" });
  else row.scrollLeft = left;
}

/** `row` scrolls; `list`, inside it, is as wide as its tabs. */
export function useTabRow(row: RefObject<HTMLElement | null>, list: RefObject<HTMLElement | null>): void {
  const last = useRef<HTMLElement | null>(null);
  // Each time it is drawn: which is current is said by the tabs themselves.
  useLayoutEffect(() => {
    const shown = row.current;
    const current = shown?.querySelector<HTMLElement>(CURRENT) ?? null;
    const left = last.current;
    if (shown === null || current === left) return;
    last.current = current;
    if (current === null) return;
    toMiddle(shown, current, left !== null);
    slideFrom(left, current);
  });

  // The window, the menu beside the page or a count can change what fits; a row not drawn until now opens on its tab.
  useEffect(() => {
    const shown = row.current;
    if (shown === null || list.current === null) return undefined;
    let wasInView = shown.clientWidth > 0;
    const look = () => {
      sayMore(shown);
      wasInView = shown.clientWidth === 0 || last.current === null || isInView(shown, last.current);
    };
    const fit = () => {
      if (wasInView && last.current !== null && !isInView(shown, last.current)) toMiddle(shown, last.current, false);
      look();
    };
    look();
    shown.addEventListener("scroll", look, { passive: true });
    const sized = typeof ResizeObserver === "function" ? new ResizeObserver(fit) : null;
    sized?.observe(shown);
    sized?.observe(list.current);
    return () => {
      shown.removeEventListener("scroll", look);
      sized?.disconnect();
    };
  }, [row, list]);
}
