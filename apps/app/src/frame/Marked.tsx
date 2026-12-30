// A choice made from several, or a box to tick, that a press found still missing: its line beneath it in red, or with ""
// no words at all. A box to type in says its own (@maneman/ui/Field).

import { InlineMessage } from "@maneman/ui/InlineMessage";
import type { ReactNode } from "react";

export function Marked({ words, children }: { readonly words: string | null; readonly children: ReactNode }) {
  return (
    // Found by the press that missed it (@maneman/ui/useMissing), which goes to the first thing in it.
    <div data-missing={words === null ? undefined : ""}>
      {children}
      {words !== null && words !== "" && <InlineMessage tone="error">{words}</InlineMessage>}
    </div>
  );
}
