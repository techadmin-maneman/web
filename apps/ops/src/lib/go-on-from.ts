// Where the keyboard goes once the button pressed has gone with what it changed, on the page itself; from a drawer,
// ./heading-after.ts.

/** Moves the keyboard to `next` once the change is drawn, unless it is elsewhere by then. */
export function goOnFrom(next: () => HTMLElement | null): void {
  requestAnimationFrame(() => {
    if (document.activeElement === document.body) next()?.focus({ preventScroll: true });
  });
}
