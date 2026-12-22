// Which of Purchasing's orders, or its claims, a figure over them opens (./OrderFigures.tsx): named in the address, as
// "/purchasing?show=late", so a figure is a link like any other and Back undoes it.

import { useEffect, useRef, useState } from "react";

const SHOWS = ["to_approve", "to_send", "late", "claims"] as const;

export type Show = (typeof SHOWS)[number];

const PAGE = "/purchasing";

export const showPath = (show: Show): string => `${PAGE}?show=${show}`;

const named = (search: string): Show | null =>
  SHOWS.find((each) => each === new URLSearchParams(search).get("show")) ?? null;

interface Asked {
  readonly show: Show | null;
  /** Counts each time a figure is followed, so the same one followed again narrows again. */
  readonly nth: number;
}

/** What the address asks to be shown. A drawer closing moves the history too, and asks for nothing. */
export function useShowAsked(): Asked {
  const [asked, setAsked] = useState<Asked>(() => ({ show: named(window.location.search), nth: 0 }));
  const last = useRef(window.location.search);
  useEffect(() => {
    const onMove = (event: PopStateEvent) => {
      const { pathname, search } = window.location;
      const again = !event.isTrusted && named(search) !== null;
      if (pathname !== PAGE || (search === last.current && !again)) return;
      last.current = search;
      setAsked((was) => ({ show: named(search), nth: was.nth + 1 }));
    };
    window.addEventListener("popstate", onMove);
    return () => {
      window.removeEventListener("popstate", onMove);
    };
  }, []);
  return asked;
}
