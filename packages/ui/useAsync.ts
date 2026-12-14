import { useCallback, useEffect, useRef, useState } from "react";

/** Where an async read stands: still running, failed with what it threw or rejected with, or done with its value. */
export type Settled<T> =
  | { readonly state: "pending" }
  | { readonly state: "failed"; readonly error: unknown }
  | { readonly state: "done"; readonly value: T };

/**
 * An async read a screen draws from: run when the screen opens, again whenever `watch` changes, and on `retry`. A
 * read that rejects settles as failed, so a store or call that throws never leaves a screen waiting. While a read
 * runs again on `watch`, the last one's answer stands; `retry` starts again from pending.
 *
 * `read` must keep its identity from one render to the next (a module's function, or one held in useCallback), or
 * it would run on every render. `shown` is what the screen draws while its first read runs, where it has one. The third
 * returned settles it on what a write makes of what is drawn now, null for no change: a read still out from before is
 * then let go, and the next one replaces it.
 */
export function useAsync<T>(
  read: () => Promise<T>,
  watch: unknown = null,
  shown: Settled<T> = { state: "pending" },
): readonly [Settled<T>, () => void, (change: (now: Settled<T>) => T | null) => void] {
  const [settled, setSettled] = useState<Settled<T>>(shown);
  const [attempt, setAttempt] = useState(0);
  /** Counts each read, and each value settled on since: only the latest is drawn. */
  const latest = useRef(0);
  /** What is drawn, held at once, so two changes before the next render are each made to what the one before left. */
  const drawn = useRef(settled);
  const draw = useCallback((next: Settled<T>) => {
    drawn.current = next;
    setSettled(next);
  }, []);

  useEffect(() => {
    const mine = ++latest.current;
    read().then(
      (value) => {
        if (mine === latest.current) draw({ state: "done", value });
      },
      (error: unknown) => {
        if (mine === latest.current) draw({ state: "failed", error });
      },
    );
    return () => {
      latest.current += 1;
    };
  }, [read, watch, attempt, draw]);

  const retry = useCallback(() => {
    draw({ state: "pending" });
    setAttempt((count) => count + 1);
  }, [draw]);
  const settleOn = useCallback(
    (change: (now: Settled<T>) => T | null) => {
      const value = change(drawn.current);
      if (value === null) return;
      latest.current += 1;
      draw({ state: "done", value });
    },
    [draw],
  );
  return [settled, retry, settleOn] as const;
}

/** The value a read settled on, or `otherwise` while it runs and once it has failed. */
export const valueOr = <T>(settled: Settled<T>, otherwise: T): T =>
  settled.state === "done" ? settled.value : otherwise;
