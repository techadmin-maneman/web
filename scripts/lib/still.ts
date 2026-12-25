// The style a picture is taken with (./fidelity.ts, e2e/kit/pictures.kit.ts), in a module of its own: the library page's
// pictures are taken in CI's image, which cannot load what fidelity.ts joins two pictures with on another system.

/** No smooth scrolling, transition, animation or caret, so a screenshot shows the settled page. */
export const STILL =
  "html { scroll-behavior: auto !important; } *, *::before, *::after { transition: none !important; animation: none !important; caret-color: transparent !important; }";
