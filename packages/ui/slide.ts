// What marks the one chosen of a few in a row, seen going from the one left to the one chosen: the raised tile of
// ./Segmented.tsx, the line under a tab (./useTabRow.ts). The mark is the chosen one's own `::before`, over its whole box.

/** Where the box of `left` stands from the edges of `chosen`: the mark's own box as it sets out. */
function insetTo(left: HTMLElement, chosen: HTMLElement): string {
  const across = left.offsetLeft - chosen.offsetLeft;
  const down = left.offsetTop - chosen.offsetTop;
  const right = chosen.offsetWidth - left.offsetWidth - across;
  const foot = chosen.offsetHeight - left.offsetHeight - down;
  return [down, right, foot, across].map((px) => `${String(px)}px`).join(" ");
}

export const wantsLessMotion = (): boolean => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Slides the mark to `chosen`, taking its size as it goes; at once where less motion is asked for. */
export function slideFrom(left: HTMLElement | null, chosen: HTMLElement | null): void {
  if (left === chosen || !left?.isConnected || typeof chosen?.animate !== "function" || wantsLessMotion()) return;
  chosen.animate([{ inset: insetTo(left, chosen) }, { inset: "0px" }], {
    duration: 160,
    easing: "ease-out",
    pseudoElement: "::before",
  });
}
