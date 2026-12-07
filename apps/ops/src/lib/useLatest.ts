// What a page read, or what a write's answer has since put in its place, until the page is next read.

import type { Loaded } from "@maneman/ui/useLoad";
import { useState } from "react";

export function useLatest<T>(loaded: Loaded<T>): readonly [T | null, (answered: T) => void] {
  const [after, setAfter] = useState<{ readonly read: Loaded<T>; readonly answered: T } | null>(null);
  const read = loaded.state === "loaded" ? loaded.value : null;
  return [
    after?.read === loaded ? after.answered : read,
    (answered) => {
      setAfter({ read: loaded, answered });
    },
  ];
}
