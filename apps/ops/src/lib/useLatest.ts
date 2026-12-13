// What a page read, or what a write has since made of it, until the page is next read. A write that takes its time, as
// several rows deleted one by one, gives its change as a function of what is shown by then, so it never puts back what
// another changed meanwhile.

import type { Loaded } from "@maneman/ui/useLoad";
import { useLayoutEffect, useRef, useState } from "react";

type Change<T> = (now: T) => T;

const valueOf = <T>(loaded: Loaded<T>): T | null => (loaded.state === "loaded" ? loaded.value : null);

export function useLatest<T extends object>(loaded: Loaded<T>): readonly [T | null, (next: T | Change<T>) => void] {
  const [after, setAfter] = useState<{ readonly read: Loaded<T>; readonly answered: T } | null>(null);
  // The page may be read again between a write's start and its change, which is then made to what was read last.
  const last = useRef(loaded);
  useLayoutEffect(() => {
    last.current = loaded;
  }, [loaded]);
  return [
    after?.read === loaded ? after.answered : valueOf(loaded),
    (next) => {
      const read = last.current;
      setAfter((was) => {
        if (typeof next !== "function") return { read, answered: next };
        const now = was?.read === read ? was.answered : valueOf(read);
        return now === null ? was : { read, answered: next(now) };
      });
    },
  ];
}
