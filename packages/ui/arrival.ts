// What happens as a screen, or a sheet's step, opens, so that someone who cannot see it change is told it has
// (WCAG 2.4.3): its heading takes the focus that the tap which changed it has left on nothing. Each app names the
// screen in the browser's title in its own words.

/** How long a heading the page gave the focus to waits for a slow screen's own way on, in milliseconds. */
const MEANWHILE = 200;

/**
 * The heading the page gave the focus to, where no screen had yet (./keyboard-kept.ts). Only for a moment: after it the
 * person is reading there, and a list read again later must not take them away.
 */
let meanwhile: HTMLElement | null = null;
let passes: ReturnType<typeof setTimeout> | undefined;

/**
 * Whether a screen may hand the focus on: it is on nothing, or where the page put it meanwhile, as a busy phone or desk
 * may draw the screen's own way on later than that.
 */
export function isFocusFree(): boolean {
  const on = document.activeElement;
  return on === null || on === document.body || on === meanwhile;
}

/** On nothing, or on the page's <main>, which is as good: Safari gives a button pressed no focus, and leaves it there. */
export const isFocusLost = (): boolean => isFocusFree() || document.activeElement?.tagName === "MAIN";

/**
 * Moves focus to `heading` when focus is on nothing: the control that changed the screen has gone with the last one.
 * A screen that has put focus in a field of its own, such as the code's, keeps it there.
 */
export function focusIfLost(heading: HTMLElement | null, options?: FocusOptions): void {
  if (!isFocusLost() || heading === null) return;
  meanwhile = null;
  // A heading takes focus only when asked; -1 keeps it out of the tab order.
  heading.tabIndex = -1;
  heading.focus(options);
}

/** As focusIfLost, for the page rather than a screen: a screen that hands the focus on later still may. */
export function focusMeanwhile(heading: HTMLElement | null): void {
  if (heading === null || heading === document.activeElement) return;
  focusIfLost(heading, { preventScroll: true });
  if (heading !== document.activeElement) return;
  meanwhile = heading;
  clearTimeout(passes);
  passes = setTimeout(() => {
    meanwhile = null;
  }, MEANWHILE);
}
