// How many rows of a list match, for a screen reader (./TableTools.tsx).

import { useEffect, useState } from "react";
import { VisuallyHidden } from "./VisuallyHidden.tsx";

/** How long a count stands before it is read out, in milliseconds: a word typed is one change, not one a letter. */
const SETTLES_AFTER = 500;

/** How many match, read out once the narrowing has settled. */
export function CountSaid({ words }: { readonly words: string }) {
  const [said, setSaid] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => {
      setSaid(words);
    }, SETTLES_AFTER);
    return () => {
      clearTimeout(timer);
    };
  }, [words]);
  return <VisuallyHidden role="status">{said}</VisuallyHidden>;
}
