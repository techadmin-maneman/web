// The keyboard when a pressed button leaves the screen with what its press changed: a device signed out, a price
// withdrawn, a question opened in the button's place. A screen that knows what comes next hands it on itself
// (./arrival.ts); where none has, it goes to the heading of the part the button was in, never to the top of the page.

import { focusIfLost } from "./arrival.ts";

const HEADINGS = "h1, h2, h3, h4";

/** How many frames a screen, or a drawer closing, is given to hand the keyboard on itself. */
const FRAMES = 2;

/** The parts around an element, the nearest first. */
function partsAround(element: Element): Element[] {
  const { parentElement } = element;
  return parentElement === null ? [] : [parentElement, ...partsAround(parentElement)];
}

/** The first heading drawn in the nearest part that is still there; a drawer open over the page keeps it. */
function headingLeft(parts: readonly Element[]): HTMLElement | null {
  const over = [...document.querySelectorAll("dialog[open]")].at(-1);
  const left = parts.filter((part) => part.isConnected && (over === undefined || over.contains(part)));
  for (const part of [...left, over ?? document.querySelector("main") ?? document.body]) {
    const headings = [...part.querySelectorAll<HTMLElement>(HEADINGS)];
    const drawn = headings.find(
      (heading) => heading.getClientRects().length > 0 && heading.closest("[inert]") === null,
    );
    if (drawn !== undefined) return drawn;
  }
  return null;
}

/** Starts it for the page, once, as the app starts. Answers its stop. */
export function keepTheKeyboard(): () => void {
  let last: { readonly on: Element; readonly parts: readonly Element[] } | null = null;
  let frame: number | null = null;
  const stop = new AbortController();

  const had = (event: Event) => {
    const on = event.target instanceof Element ? event.target.closest("a, button, input, select, textarea") : null;
    // On anything else, as the page's own content after "Try again", a screen has put it there.
    last = on === null ? null : { on, parts: partsAround(on) };
  };
  // Safari gives a button pressed no focus, so its click counts as well.
  document.addEventListener("focusin", had, { capture: true, signal: stop.signal });
  document.addEventListener("click", had, { capture: true, signal: stop.signal });
  // A press elsewhere leaves it on purpose.
  const leave = () => {
    last = null;
  };
  document.addEventListener("pointerdown", leave, { capture: true, signal: stop.signal });

  const look = (more: number) => {
    frame = requestAnimationFrame(() => {
      if (more > 0) {
        look(more - 1);
        return;
      }
      frame = null;
      if (last !== null && !last.on.isConnected) focusIfLost(headingLeft(last.parts), { preventScroll: true });
    });
  };
  const drawn = new MutationObserver(() => {
    if (last !== null && !last.on.isConnected && frame === null) look(FRAMES);
  });
  drawn.observe(document.body, { childList: true, subtree: true });

  return () => {
    stop.abort();
    drawn.disconnect();
    if (frame !== null) cancelAnimationFrame(frame);
  };
}
