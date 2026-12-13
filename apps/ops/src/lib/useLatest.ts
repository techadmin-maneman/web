// What a page read, or what a write has since made of it, until the page is next read. A write that takes its time, as
// several rows deleted one by one, gives its change as a function of what is shown by then, so it never puts back what
// another changed meanwhile.

import type { Loaded } from "@maneman/ui/useLoad";
import { useState } from "react";

type Change<T> = (now: T) => T;

export function useLatest<T extends object>(loaded: Loaded<T>): readonly [T | null, (next: T | Change<T>) => void] {
  const [after, setAfter] = useState<{ readonly read: Loaded<T>; readonly answered: T } | null>(null);
  const read = loaded.state === "loaded" ? loaded.value : null;
  return [
    after?.read === loaded ? after.answered : read,
    (next) => {
      setAfter((was) => {
        if (typeof next !== "function") return { read: loaded, answered: next };
        const now = was?.read === loaded ? was.answered : read;
        return now === null ? was : { read: loaded, answered: next(now) };
      });
    },
  ];
}
