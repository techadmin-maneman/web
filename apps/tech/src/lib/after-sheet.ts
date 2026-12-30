// A sheet over the app gives the focus back to what opened it. Where the page changed beneath it, that is gone, and the
// new page's heading takes the focus as the sheet goes.

import { focusIfLost } from "@maneman/ui/arrival";
import { useEffect } from "react";

export function useFocusAfter(): void {
  useEffect(
    () => () => {
      // Once the sheet has left the page and given the focus back where it could.
      setTimeout(() => {
        focusIfLost(document.querySelector("h1"), { preventScroll: true });
      });
    },
    [],
  );
}
