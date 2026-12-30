// A row of tabs on one line (./Tabs.tsx): what does not fit scrolls sideways inside it, an edge with more past it fades,
// the current tab stands in the middle once chosen, as does one the keyboard reaches, and its line slides there from the
// one left.

import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { wantsLessMotion } from "./media.ts";
import { slideFrom } from "./slide.ts";

const CURRENT = '[aria-current="page"], [aria-selected="true"]';

/** The least a tab is wide, in px (`.tab`, ./tabs.module.css): a row narrower than that is not drawn, or not yet. */
const LEAST = 24;

/** Says on the row which of its edges has more past it, for its styles to fade. A pixel's part is a rounding. */
function sayMore(row: HTMLElement): void {
  const past = row.scrollWidth - row.clientWidth - row.scrollLeft;
  row.dataset.more = [row.scrollLeft > 1 && "start", past > 1 && "end"].filter(Boolean).join(" ");
}

/** Whole, or as much of one wider than the row as the row can show. */
function isInView(row: HTMLElement, tab: HTMLElement): boolean {
  const shown = row.getBoundingClientRect();
  const drawn = tab.getBoundingClientRect();
  const [past, short] = [drawn.left - shown.left, shown.right - drawn.right];
  return (past >= -1 && short >= -1) || (past <= 1 && short <= 1);
}

/** As far as the row can scroll towards there, as wide as it is now. */
const withinEnds = (row: HTMLElement, to: number): number =>
  Math.max(0, Math.min(to, row.scrollWidth - row.clientWidth));

/** Scrolls the row alone, never the page; `own` holds where to before it does. */
function toMiddle(row: HTMLElement, tab: HTMLElement, eased: boolean, own?: RefObject<number>): void {
  const shown = row.getBoundingClientRect();
  const drawn = tab.getBoundingClientRect();
  const left = row.scrollLeft + drawn.left - shown.left - (shown.width - drawn.width) / 2;
  if (own !== undefined) own.current = withinEnds(row, left);
  if (eased && typeof row.scrollTo === "function" && !wantsLessMotion()) row.scrollTo({ left, behavior: "smooth" });
  else row.scrollLeft = left;
}

/** Whether the row stands where it scrolled itself `to`, or as near as its width now lets it. */
const isThere = (row: HTMLElement, to: number): boolean => Math.abs(row.scrollLeft - withinEnds(row, to)) <= 1;

/** `row` scrolls; `list`, inside it, is as wide as its tabs. */
export function useTabRow(row: RefObject<HTMLElement | null>, list: RefObject<HTMLElement | null>): void {
  const last = useRef<HTMLElement | null>(null);
  /** Where the row last scrolled itself to show its tab: nowhere yet is no number, which nothing is near. */
  const own = useRef(NaN);
  // Each time it is drawn: which is current is said by the tabs themselves.
  useLayoutEffect(() => {
    const shown = row.current;
    const current = shown?.querySelector<HTMLElement>(CURRENT) ?? null;
    const left = last.current;
    if (shown === null || current === left) return;
    last.current = current;
    if (current === null) return;
    toMiddle(shown, current, left !== null, own);
    slideFrom(left, current);
  });

  // The window, the menu beside the page or a count can change what fits; a row not drawn until now opens on its tab.
  useEffect(() => {
    const shown = row.current;
    if (shown === null || list.current === null) return undefined;
    const isDrawn = () => shown.clientWidth >= LEAST;
    let wasInView = isDrawn();
    const look = () => {
      sayMore(shown);
      wasInView = !isDrawn() || last.current === null || isInView(shown, last.current);
    };
    const fit = () => {
      if (isDrawn() && wasInView && last.current !== null && !isInView(shown, last.current))
        toMiddle(shown, last.current, false, own);
      look();
    };
    // Told of a scroll of its own once its width has changed since, the row has its tab to show again: nobody left it.
    const scrolled = () => {
      if (isThere(shown, own.current)) {
        wasInView = true;
        fit();
      } else look();
    };
    // A browser leaves a tab partly in sight where it is. A press moves nothing, or it would land on the tab beside it.
    const reached = ({ target }: FocusEvent) => {
      if (target instanceof HTMLElement && target.matches(":focus-visible")) toMiddle(shown, target, true);
    };
    look();
    shown.addEventListener("focusin", reached);
    shown.addEventListener("scroll", scrolled, { passive: true });
    const sized = typeof ResizeObserver === "function" ? new ResizeObserver(fit) : null;
    sized?.observe(shown);
    sized?.observe(list.current);
    return () => {
      shown.removeEventListener("focusin", reached);
      shown.removeEventListener("scroll", scrolled);
      sized?.disconnect();
    };
  }, [row, list]);
}
