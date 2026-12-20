// The address a page gives itself as it is narrowed, without a reload. A phone's sheet has an entry of its own in the
// history over the page's (./sheetHistory.ts), so an address given from inside one would go with it as it closes: it is
// given to the page's entry as well, once that is the one shown.

import { atSheetEntry } from "./sheetHistory.ts";

let passing: (() => void) | null = null;

function stopPassing(): void {
  if (passing !== null) window.removeEventListener("popstate", passing);
  passing = null;
}

/** Puts `path` in place of the page's address. */
export function keepAddress(path: string, state: unknown = window.history.state): void {
  stopPassing();
  window.history.replaceState(state, "", path);
  if (!atSheetEntry()) return;
  const { pathname } = window.location;
  passing = () => {
    // Another page opened from the sheet has an address of its own.
    if (window.location.pathname === pathname) window.history.replaceState(window.history.state, "", path);
    if (window.location.pathname !== pathname || !atSheetEntry()) stopPassing();
  };
  window.addEventListener("popstate", passing);
}
