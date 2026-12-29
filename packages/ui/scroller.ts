// What scrolls the page around an element: the page's own column, a canvas, or, by null, the window.

const SCROLLS = /auto|scroll/;

/**
 * The nearest box about it that scrolls and has more than it shows: `down`, up and down; `either`, sideways too. A box
 * that only could, or the document's own, whose place in the window is not where it is seen, is passed over.
 */
export function scrollerOf(at: HTMLElement, way: "down" | "either"): HTMLElement | null {
  for (let box = at.parentElement; box !== null && box !== document.scrollingElement; box = box.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(box);
    if (SCROLLS.test(overflowY) && box.scrollHeight > box.clientHeight) return box;
    if (way === "either" && SCROLLS.test(overflowX) && box.scrollWidth > box.clientWidth) return box;
  }
  return null;
}
