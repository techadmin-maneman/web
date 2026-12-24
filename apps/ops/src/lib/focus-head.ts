// Where the keyboard goes on a record's page once what had it is gone: a row removed, or a button whose work is done.

import { focusIfLost } from "@maneman/ui/arrival";

/** Whether the page's heading has the keyboard, which it takes where nothing else does. */
function headHasIt(): boolean {
  const head = document.querySelector("h1");
  focusIfLost(head, { preventScroll: true });
  return head !== null && document.activeElement === head;
}

/**
 * Moves it to the page's heading, once what was pressed has left the page: however long the page takes to be drawn
 * again, and not where the person has gone on by then.
 */
export function focusHead(): void {
  requestAnimationFrame(() => {
    if (headHasIt()) return;
    const goneOn = new AbortController();
    const drawn = new MutationObserver(() => {
      if (headHasIt()) goneOn.abort();
    });
    goneOn.signal.addEventListener("abort", () => {
      drawn.disconnect();
    });
    drawn.observe(document.body, { childList: true, subtree: true });
    for (const press of ["keydown", "pointerdown"])
      document.addEventListener(
        press,
        () => {
          goneOn.abort();
        },
        { capture: true, signal: goneOn.signal },
      );
  });
}
