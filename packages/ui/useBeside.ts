// A panel kept beside what opened it, over everything: it stands in the browser's top layer, so a drawer's edge or a
// table's scroll never cuts it. Beneath, or above where only that has the room, inside the window's edges and clear of a
// phone's keyboard; it follows as the page scrolls under it. Its own class places it at --beside-x and --beside-y, no
// taller than --beside-room, and at --beside-width where it is to be as wide as what opened it. The panel is drawn with
// popover="manual" and only while open.

import { useLayoutEffect, type RefObject } from "react";
import { partOf } from "./drawer-part.ts";

/** The room kept between the panel and the window's edge, and the gap between it and what opened it, in pixels. */
const EDGE = 8;
const GAP = 4;

/** How tall a panel may be: as the window is, over what opened it where it must, or as the room on the side it opens. */
type BesideRoom = "window" | "side";

/** As it is laid out, not as it is seen while it still grows. */
const sizeOf = (panel: HTMLElement) => ({ width: panel.offsetWidth, height: panel.offsetHeight });

/** The sides a panel keeps inside: those of the dialog it is opened from, where that has the room, else the window's. */
function sidesOf(at: HTMLElement, wide: number): { readonly left: number; readonly right: number } {
  const right = document.documentElement.clientWidth;
  const dialog = at.closest("dialog")?.getBoundingClientRect();
  if (dialog === undefined || dialog.width < wide + 2 * EDGE) return { left: 0, right };
  return { left: Math.max(0, dialog.left), right: Math.min(right, dialog.right) };
}

/** Where the actions at the foot of the drawer, or of the step in one, it is opened from start; a foot with none in it is not drawn. */
function actionsOf(at: HTMLElement): number {
  const foot = partOf(at)?.querySelector("[data-panel-foot]")?.getBoundingClientRect();
  return foot === undefined || foot.height === 0 ? Infinity : foot.top;
}

/** Whether what it holds is wider than it may be, or taller: its styles then stack it, or give its scroll bar a room. */
function fit(panel: HTMLElement): void {
  const { scrollTop } = panel;
  delete panel.dataset.stacked;
  const scrolls = () => panel.toggleAttribute("data-scrolls", panel.scrollHeight > panel.clientHeight);
  panel.removeAttribute("data-scrolls");
  scrolls();
  if (panel.scrollWidth > panel.clientWidth) {
    panel.dataset.stacked = "";
    panel.removeAttribute("data-scrolls");
    scrolls();
  }
  panel.scrollTop = scrollTop;
}

function place(panel: HTMLElement, at: HTMLElement, align: "start" | "end", room: BesideRoom): void {
  const view = window.visualViewport;
  const top = view?.offsetTop ?? 0;
  const foot = top + (view?.height ?? window.innerHeight);
  const tall = foot - top - 2 * EDGE;
  panel.style.setProperty("--beside-room", `${String(Math.round(tall))}px`);
  // Measured from the window's left edge, with the whole width to grow into, not where it last stood.
  panel.style.setProperty("--beside-x", "0px");
  const box = at.getBoundingClientRect();
  panel.style.setProperty("--beside-width", `${String(Math.round(box.width))}px`);
  if (room === "window") fit(panel);
  let own = sizeOf(panel);
  if (room === "side") {
    const under = foot - EDGE - box.bottom - GAP;
    const over = box.top - GAP - top - EDGE;
    // What opened it may have scrolled past an edge, and leave more on a side than the window has.
    const most = Math.min(tall, own.height <= under ? under : Math.max(under, over));
    panel.style.setProperty("--beside-room", `${String(Math.floor(most))}px`);
    own = sizeOf(panel);
  }
  const beneath = box.bottom + GAP;
  const above = box.top - GAP - own.height;
  // A calendar or a grid of times keeps off its drawer's actions where there is room above for it.
  const covers = room === "window" && above >= top + EDGE && beneath + own.height > actionsOf(at);
  const fits = !covers && beneath + own.height + EDGE <= foot;
  const y =
    fits || above < top + EDGE
      ? Math.min(beneath, foot - EDGE - own.height)
      : Math.min(above, foot - EDGE - own.height);
  const x = align === "start" ? box.left : box.right - own.width;
  const { left, right } = sidesOf(at, own.width);
  const start = Math.max(left + EDGE, Math.min(x, right - EDGE - own.width));
  panel.style.setProperty("--beside-x", `${String(Math.round(start))}px`);
  // The corner it grows from, by the button.
  panel.style.transformOrigin = `${y < box.top ? "bottom" : "top"} ${align === "start" ? "left" : "right"}`;
  panel.style.setProperty("--beside-y", `${String(Math.round(Math.max(top + EDGE, y)))}px`);
}

export function useBeside(
  open: boolean,
  at: RefObject<HTMLElement | null>,
  panel: RefObject<HTMLElement | null>,
  { align = "start", room = "window" }: { readonly align?: "start" | "end"; readonly room?: BesideRoom } = {},
): void {
  useLayoutEffect(() => {
    const shown = panel.current;
    if (!open || shown === null) return undefined;
    shown.dataset.beside = "";
    const again = () => {
      if (at.current !== null) place(shown, at.current, align, room);
    };
    // Scrolled itself it has not moved: placed again it would grow for a moment, and lose how far it was scrolled.
    const scrolled = (event: Event) => {
      if (!(event.target instanceof Node && shown.contains(event.target))) again();
    };
    // A browser too old for the top layer draws it fixed over the page instead.
    if (typeof shown.showPopover === "function" && !shown.matches(":popover-open")) shown.showPopover();
    again();
    const view = window.visualViewport;
    window.addEventListener("scroll", scrolled, { capture: true, passive: true });
    window.addEventListener("resize", again);
    view?.addEventListener("resize", again);
    // One that grows, as a grid of hours shown whole does, is placed again for its new height.
    const grown = typeof ResizeObserver === "function" ? new ResizeObserver(again) : null;
    grown?.observe(shown);
    return () => {
      grown?.disconnect();
      window.removeEventListener("scroll", scrolled, { capture: true });
      window.removeEventListener("resize", again);
      view?.removeEventListener("resize", again);
    };
  }, [open, at, panel, align, room]);
}
