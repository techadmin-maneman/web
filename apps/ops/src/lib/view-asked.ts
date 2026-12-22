// Which of a page's lists is shown, named in its address as "?show=events": a link can open it, and the page drawn
// afresh, as after a refusal because something changed, shows the same one again.

import { keepAddress } from "@maneman/ui/page-address";
import { useState } from "react";

const SHOW = "show";

/** The view the address names of `views`, or `first`; and what turns to another, in the address too. */
export function useViewAsked<View extends string>(views: readonly View[], first: View) {
  const [view, setView] = useState<View>(() => {
    const asked = new URLSearchParams(window.location.search).get(SHOW);
    return views.find((each) => each === asked) ?? first;
  });
  const turnTo = (next: View) => {
    const { pathname } = window.location;
    keepAddress(next === first ? pathname : `${pathname}?${SHOW}=${next}`);
    setView(next);
  };
  return [view, turnTo] as const;
}
