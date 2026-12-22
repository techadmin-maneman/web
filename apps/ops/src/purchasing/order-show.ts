// Which of Purchasing's orders, or its claims, are shown: named in the address, as "/purchasing?show=late", so a figure
// (./OrderFigures.tsx) is a link like any other, Back undoes it, and the page drawn afresh shows the same again.

import { keepAddress } from "@maneman/ui/page-address";
import { useEffect, useRef, useState } from "react";

const SHOWS = ["to_approve", "to_send", "late", "claims"] as const;

export type Show = (typeof SHOWS)[number];

const PAGE = "/purchasing";

/** The row kind a claim's link names, from its supplier's page: "#claim-<id>". */
const CLAIM_ROW = "#claim-";

export const showPath = (show: Show): string => `${PAGE}?show=${show}`;

const named = (search: string): Show | null =>
  SHOWS.find((each) => each === new URLSearchParams(search).get("show")) ?? null;

interface Asked {
  readonly show: Show | null;
  /** Counts each time a figure is followed, so the same one followed again narrows again. */
  readonly nth: number;
}

/** What the address asks to be shown, and `turnTo`, which shows the claims, or (null) every order, in its place. */
export function useShowAsked(): Asked & { readonly turnTo: (show: "claims" | null) => void } {
  const [asked, setAsked] = useState<Asked>(() => {
    const { search, hash } = window.location;
    return { show: hash.startsWith(CLAIM_ROW) ? "claims" : named(search), nth: 0 };
  });
  const last = useRef(asked.show);
  const ask = (show: Show | null) => {
    last.current = show;
    setAsked((was) => ({ show, nth: was.nth + 1 }));
  };
  useEffect(() => {
    const follow = (again: boolean) => {
      const { pathname, search } = window.location;
      const show = named(search);
      if (pathname === PAGE && (show !== last.current || (again && show !== null))) ask(show);
    };
    const onMove = (event: PopStateEvent) => {
      if (!event.isTrusted) follow(true);
      // Back, or a drawer closing: the page's own address stands once everyone has heard of the move (keepAddress).
      else window.setTimeout(follow, 0, false);
    };
    window.addEventListener("popstate", onMove);
    return () => {
      window.removeEventListener("popstate", onMove);
    };
  }, []);
  const turnTo = (show: "claims" | null) => {
    keepAddress(show === null ? PAGE : showPath(show));
    ask(show);
  };
  return { ...asked, turnTo };
}
