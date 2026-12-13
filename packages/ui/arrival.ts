// What happens as a screen, or a sheet's step, opens, so that someone who cannot see it change is told it has
// (WCAG 2.4.3): its heading takes the focus that the tap which changed it has left on nothing. Each app names the
// screen in the browser's title in its own words.

/**
 * Moves focus to `heading` when focus is on nothing: the control that changed the screen has gone with the last one.
 * A screen that has put focus in a field of its own, such as the code's, keeps it there. The page's <main> counts as
 * nothing: Safari gives a button pressed no focus, and leaves it there.
 */
export function focusIfLost(heading: HTMLElement | null, options?: FocusOptions): void {
  const on = document.activeElement;
  const lost = on === null || on === document.body || on.tagName === "MAIN";
  if (!lost || heading === null) return;
  // A heading takes focus only when asked; -1 keeps it out of the tab order.
  heading.tabIndex = -1;
  heading.focus(options);
}
