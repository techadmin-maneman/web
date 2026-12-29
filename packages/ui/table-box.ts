// Whether a table fits the box it stands in (./table-scroll.tsx). One that does scrolls with its page, its heads
// held at the page's top; one that is wider scrolls both ways in the box (data-wide), which the keyboard can then reach.

/** The first row in sight beneath the held heads, once rows have gone under them; none while the first row shows. */
function rowInSight(box: HTMLElement): Element | null {
  const heads = box.querySelector("thead th")?.getBoundingClientRect().bottom;
  if (heads === undefined) return null;
  const rows = [...box.querySelectorAll("tbody > tr")];
  const at = rows.findIndex((row) => row.getBoundingClientRect().bottom > heads);
  return at > 0 ? (rows[at] ?? null) : null;
}

/** Asked of the box's outer width, so a scroll bar down its side never makes a table that fits look wider. */
const isOver = (box: HTMLElement) => box.scrollWidth > box.offsetWidth;

/**
 * Says on the box whether its table is wider, and whether that has changed. The row in sight stays there across a
 * change.
 */
function measure(box: HTMLElement): boolean {
  const was = box.hasAttribute("data-wide");
  let wide = isOver(box);
  if (wide !== was) {
    const row = rowInSight(box);
    const { scrollLeft, scrollTop } = box;
    box.toggleAttribute("data-wide", wide);
    // At its full height it can bring a scroll bar beside the box, and no longer fit: then it stays wide.
    wide ||= isOver(box);
    if (wide && was) {
      box.toggleAttribute("data-wide", true);
      Object.assign(box, { scrollLeft, scrollTop });
    } else row?.scrollIntoView({ block: "start" });
  }
  const changed = wide !== was;
  // One that fits again keeps its stop while the keyboard is on it.
  if (wide) box.tabIndex = 0;
  else if (document.activeElement !== box) box.removeAttribute("tabindex");
  return changed;
}

/** Measures the box now and as it or its table changes size; returns what stops it. */
export function watchBox(box: HTMLElement): () => void {
  measure(box);
  if (typeof ResizeObserver !== "function") return () => undefined;
  let frame = 0;
  const watch = new ResizeObserver(() => {
    if (!measure(box)) return;
    // The change is itself a change of size, which the browser reports as an error where it is watched at once.
    watch.disconnect();
    frame = requestAnimationFrame(look);
  });
  function look() {
    for (const each of [box, ...box.children]) watch.observe(each);
  }
  look();
  return () => {
    cancelAnimationFrame(frame);
    watch.disconnect();
  };
}
