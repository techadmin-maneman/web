// Whether the window is a phone's (MEDIA.phone, @maneman/brand/breakpoints): what the frame draws there alone, the tab
// bar, the city's chips and the search and account buttons, is not drawn at all on a desk, so nothing hidden there
// shares a name with what is shown. And whether it is short of a laptop (MEDIA.belowWide), where the bar has no room
// for the search's box beside where the page sits.

import { MEDIA } from "@maneman/brand/breakpoints";
import { useSyncExternalStore } from "react";

/** A media condition's list, and how to hear it change. */
function watching(condition: string) {
  const list = (): MediaQueryList | null =>
    typeof window === "undefined" || typeof window.matchMedia !== "function" ? null : window.matchMedia(condition);
  return {
    matches: (): boolean => list()?.matches ?? false,
    subscribe: (listener: () => void): (() => void) => {
      const query = list();
      query?.addEventListener("change", listener);
      return () => {
        query?.removeEventListener("change", listener);
      };
    },
  };
}

const phone = watching(MEDIA.phone);
const belowWide = watching(MEDIA.belowWide);

export const useIsPhone = (): boolean => useSyncExternalStore(phone.subscribe, phone.matches);

export const useIsBelowWide = (): boolean => useSyncExternalStore(belowWide.subscribe, belowWide.matches);
