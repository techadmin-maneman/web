// A page read again in place, the frame and the address kept: App draws the page anew, and the frame says why above it.

import { createContext, useContext } from "react";

/** Reads the open page again, with a line for the frame to say above it, or none. */
const NOWHERE = (_note: string | null) => undefined;

export const PageRefresh = createContext<(note: string | null) => void>(NOWHERE);

export const useRefreshPage = () => useContext(PageRefresh);

/** What reads the open page again, or undefined where nothing here can. */
export function useLookAgain(): (() => void) | undefined {
  const refresh = useRefreshPage();
  if (refresh === NOWHERE) return undefined;
  return () => {
    refresh(null);
  };
}
