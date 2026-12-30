/** A connection is often not usable the moment it returns, so a call is tried a few times, each so long after the last. */
export const TRIES_MS = [0, 1_000, 3_000, 10_000] as const;

/** Waits `ms` milliseconds. */
export const pause = (ms: number) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
