// The rows chosen in a list, to act on together, as every list chooses them: a box ticks one, a box ticked with Shift
// held ticks or clears the run from the last one ticked, and the head's box takes every row shown, or none. A row no
// longer shown, closed or narrowed away, is let go, unless the list keeps the choice itself.

import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";

export interface RowSelection {
  /** The rows chosen, of those shown. */
  readonly selected: ReadonlySet<string>;
  /** Every row shown is chosen. */
  readonly all: boolean;
  /** One row ticked or cleared; `run`, with Shift held, every row from the last one ticked to it. */
  readonly toggle: (key: string, run: boolean) => void;
  readonly toggleAll: () => void;
  readonly clear: () => void;
  /** Only these rows chosen, as after acting on a choice, the rest let go. */
  readonly only: (keys: readonly string[]) => void;
  /** These rows let go, as those an action is done with, the rest kept. */
  readonly drop: (keys: readonly string[]) => void;
}

/** The rows from `from` to `to` in the order shown, both ends included; only `to` where `from` is not shown. */
function runOf(keys: readonly string[], from: string | null, to: string): readonly string[] {
  const start = from === null ? -1 : keys.indexOf(from);
  const end = keys.indexOf(to);
  if (start === -1 || end === -1) return [to];
  return keys.slice(Math.min(start, end), Math.max(start, end) + 1);
}

/** The rows chosen, held by the list itself: a useState's pair. */
export type KeptChoice = readonly [ReadonlySet<string>, Dispatch<SetStateAction<ReadonlySet<string>>>];

/**
 * `keys`: each row shown, in the order shown. `first`: those chosen as the list opens. `kept`: the choice where the
 * list holds it, so what a search hides stays chosen; the head's box then takes or clears the rows shown alone.
 */
export function useRowSelection(
  keys: readonly string[],
  first: readonly string[] = [],
  kept?: KeptChoice,
): RowSelection {
  const own = useState<ReadonlySet<string>>(() => new Set(first));
  const [chosen, setChosen] = kept ?? own;
  const keeps = kept !== undefined;
  const last = useRef<string | null>(null);
  const selected = useMemo(() => new Set(keys.filter((key) => chosen.has(key))), [keys, chosen]);
  // A row narrowed away or closed is let go, so it is not chosen when it is shown again. Taken off the choice as it
  // stands, not as it was drawn: a box ticked or a choice cleared meanwhile holds.
  useEffect(() => {
    if (keeps) return;
    const shown = new Set(keys);
    setChosen((was) => {
      const still = [...was].filter((key) => shown.has(key));
      return still.length === was.size ? was : new Set(still);
    });
  }, [keys, chosen, keeps, setChosen]);
  const toggle = useCallback(
    (key: string, run: boolean) => {
      const rows = run ? runOf(keys, last.current, key) : [key];
      last.current = key;
      setChosen((was) => {
        const next = new Set(was);
        const on = !was.has(key);
        for (const row of rows) {
          if (on) next.add(row);
          else next.delete(row);
        }
        return next;
      });
    },
    [keys, setChosen],
  );
  const all = keys.length > 0 && selected.size === keys.length;
  const toggleAll = useCallback(() => {
    setChosen((was) => {
      const next = new Set(was);
      for (const key of keys) {
        if (all) next.delete(key);
        else next.add(key);
      }
      return next;
    });
  }, [all, keys, setChosen]);
  const clear = useCallback(() => {
    last.current = null;
    setChosen(new Set());
  }, [setChosen]);
  const only = useCallback(
    (keep: readonly string[]) => {
      last.current = null;
      setChosen(new Set(keep));
    },
    [setChosen],
  );
  const drop = useCallback(
    (gone: readonly string[]) => {
      setChosen((was) => new Set([...was].filter((key) => !gone.includes(key))));
    },
    [setChosen],
  );
  return { selected, all, toggle, toggleAll, clear, only, drop };
}
