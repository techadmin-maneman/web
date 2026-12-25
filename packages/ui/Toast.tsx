// What a form just did, said by drawing it: as this appears, and each time its key changes, the one message at the foot
// of the window says it (./say.ts). It draws nothing itself, so the words stay up when the drawer or the page that said
// them has gone. Only for a plain confirmation, "Saved" or "Recorded": a message the reader must act on or copy, as a
// payment link or a code just made, stays beside its form (./InlineMessage.tsx).

import { useEffect, useRef } from "react";
import { hush, offerNoMore, say, type Saying } from "./say.ts";

export function Toast({
  tone,
  again,
  children,
}: {
  readonly tone?: Saying["tone"];
  /** Try again, for what failed: as the screen last gave it, and never a reason to say the words twice. */
  readonly again?: (() => void) | undefined;
  readonly children: string;
}) {
  const latest = useRef(again);
  useEffect(() => {
    latest.current = again;
  });
  const offers = again !== undefined;
  useEffect(() => {
    const said = say({ words: children, tone, again: offers ? () => latest.current?.() : undefined });
    if (tone !== "failed") return undefined;
    // Pressed again, what failed is no longer so; on a page left behind it still is, with nobody to try it again.
    const { pathname } = window.location;
    return () => {
      if (window.location.pathname === pathname) hush(said);
      else offerNoMore(said);
    };
  }, [children, tone, offers]);
  return null;
}
