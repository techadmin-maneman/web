// A panel kept beside what opened it, over everything: it stands in the browser's top layer, so a drawer's edge or a
// table's scroll never cuts it. Beneath, or above where only that has the room, inside the window's edges and clear of a
// phone's keyboard; it follows as the page scrolls under it. Its own class places it at --beside-x and --beside-y, no
// taller than --beside-room. The panel is drawn with popover="manual" and only while open.

import { useLayoutEffect, type RefObject } from "react";

/** The room kept between the panel and the window's edge, and the gap between it and what opened it, in pixels. */
const EDGE = 8;
const GAP = 4;

function place(panel: HTMLElement, at: HTMLElement, align: "start" | "end"): void {
  const view = window.visualViewport;
  const top = view?.offsetTop ?? 0;
  const foot = top + (view?.height ?? window.innerHeight);
  const width = document.documentElement.clientWidth;
  panel.style.setProperty("--beside-room", `${String(Math.round(foot - top - 2 * EDGE))}px`);
  // Measured from the window's left edge, with the whole width to grow into, not where it last stood.
  panel.style.setProperty("--beside-x", "0px");
  const box = at.getBoundingClientRect();
  const own = panel.getBoundingClientRect();
  const beneath = box.bottom + GAP;
  const above = box.top - GAP - own.height;
  const fits = beneath + own.height + EDGE <= foot;
  const y = fits || above < top + EDGE ? Math.min(beneath, foot - EDGE - own.height) : above;
  const x = align === "start" ? box.left : box.right - own.width;
  panel.style.setProperty(
    "--beside-x",
    `${String(Math.round(Math.max(EDGE, Math.min(x, width - EDGE - own.width))))}px`,
  );
  panel.style.setProperty("--beside-y", `${String(Math.round(Math.max(top + EDGE, y)))}px`);
}

export function useBeside(
  open: boolean,
  at: RefObject<HTMLElement | null>,
  panel: RefObject<HTMLElement | null>,
  align: "start" | "end" = "start",
): void {
  useLayoutEffect(() => {
    const shown = panel.current;
    if (!open || shown === null) return undefined;
    const again = () => {
      if (at.current !== null) place(shown, at.current, align);
    };
    // A browser too old for the top layer draws it fixed over the page instead.
    if (typeof shown.showPopover === "function" && !shown.matches(":popover-open")) shown.showPopover();
    again();
    const view = window.visualViewport;
    window.addEventListener("scroll", again, { capture: true, passive: true });
    window.addEventListener("resize", again);
    view?.addEventListener("resize", again);
    // One that grows, as a grid of hours shown whole does, is placed again for its new height.
    const grown = typeof ResizeObserver === "function" ? new ResizeObserver(again) : null;
    grown?.observe(shown);
    return () => {
      grown?.disconnect();
      window.removeEventListener("scroll", again, { capture: true });
      window.removeEventListener("resize", again);
      view?.removeEventListener("resize", again);
    };
  }, [open, at, panel, align]);
}
