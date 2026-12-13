// A list read for the days chosen on its bar, where there are too many rows to send whole and narrow on the page
// (docs/decisions/0392-rows-deleted-together-totals-and-periods.md).

import { useLoad, type Answered, type Loaded } from "@maneman/ui/useLoad";
import type { Period } from "@maneman/ui/useTableView";
import { useCallback } from "react";

/** The days as the API takes them: an end left open is left out. */
export interface Days {
  readonly from?: string;
  readonly to?: string;
}

/**
 * What `ask` answers for the days chosen, loading from the moment other days are. `ask` keeps its identity from one
 * render to the next, as useLoad's read does.
 */
export function useDaysAsked<T>(
  { from, to }: Period,
  ask: (days: Days) => Promise<Answered<T>>,
): readonly [Loaded<T>, () => void] {
  const [loaded, retry] = useLoad(
    useCallback(async (): Promise<Answered<{ readonly read: T } & Period>> => {
      const answer = await ask({ ...(from === "" ? {} : { from }), ...(to === "" ? {} : { to }) });
      return answer.ok ? { ok: true, body: { read: answer.body, from, to } } : answer;
    }, [ask, from, to]),
  );
  if (loaded.state !== "loaded") return [loaded, retry];
  // The last days' answer stands until the next one comes, and is not theirs.
  const theirs = loaded.value.from === from && loaded.value.to === to;
  return [theirs ? { state: "loaded", value: loaded.value.read } : { state: "loading" }, retry];
}
