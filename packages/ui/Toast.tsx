// What a form just did, said by drawing it: as this appears, and each time its key changes, the one message at the foot
// of the window says it (./say.ts). It draws nothing itself, so the words stay up when the drawer or the page that said
// them has gone. Only for a plain confirmation, "Saved" or "Recorded": a message the reader must act on or copy, as a
// payment link or a code just made, stays beside its form (./InlineMessage.tsx).

import { useEffect } from "react";
import { say, type Saying } from "./say.ts";

export function Toast({ tone, children }: { readonly tone?: Saying["tone"]; readonly children: string }) {
  useEffect(() => {
    say({ words: children, tone });
  }, [children, tone]);
  return null;
}
