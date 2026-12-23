// Where the keyboard goes on a flow's page once what had it is gone: a step removed, or a button whose work is done.

import { focusIfLost } from "@maneman/ui/arrival";

/** Moves it to the page's heading, once what was pressed has left the page. */
export function focusHead(): void {
  requestAnimationFrame(() => {
    focusIfLost(document.querySelector("h1"), { preventScroll: true });
  });
}
