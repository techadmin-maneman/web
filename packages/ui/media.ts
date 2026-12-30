// Whether the window is a phone's (MEDIA.phone, @maneman/brand/breakpoints): what is drawn there alone is not drawn at
// all on a desk, so nothing hidden there shares a name with what is shown. And whether it is short of a laptop
// (MEDIA.belowWide), or of a full desk (MEDIA.belowDesk). And whether the person asked their device for less motion.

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

/** A mouse or a pen, not a finger, is what mostly points at this screen. */
export const hasFinePointer = watching("(pointer: fine)").matches;

/** Read before anything is moved by script: nothing is, where less motion is asked for. */
export const wantsLessMotion = watching("(prefers-reduced-motion: reduce)").matches;

const phone = watching(MEDIA.phone);
const belowWide = watching(MEDIA.belowWide);
const belowDesk = watching(MEDIA.belowDesk);

export const useIsPhone = (): boolean => useSyncExternalStore(phone.subscribe, phone.matches);

export const useIsBelowWide = (): boolean => useSyncExternalStore(belowWide.subscribe, belowWide.matches);

export const useIsBelowDesk = (): boolean => useSyncExternalStore(belowDesk.subscribe, belowDesk.matches);
