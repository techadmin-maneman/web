// Seeded runs over the counts a technician's phone keeps (apps/tech/src/store/counts.ts), the same for a seed each time.

import { expect, vi } from "vitest";
import { wipe } from "../../../apps/tech/src/store/db.ts";
import { deliverCounts } from "../../../apps/tech/src/store/deliver-counts.ts";
import { onChange } from "../../../apps/tech/src/store/outbox.ts";

export const HOUR = 60 * 60 * 1000;

/** Numbers from 0 to 1 that are the same for a seed each time (mulberry32). */
export function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/** Each seed's run from a phone with nothing on it, and what every run reached between them. */
export async function throughSeeds(seeds: number, run: (seed: number) => Promise<void>, all: Record<string, number>) {
  vi.useFakeTimers({ toFake: ["Date"] });
  for (let seed = 1; seed <= seeds; seed += 1) {
    const stop = onChange(() => {
      deliverCounts().catch(() => undefined);
    });
    try {
      await run(seed);
    } catch (error) {
      throw new Error(`seed ${String(seed)}`, { cause: error });
    } finally {
      stop();
      await wipe();
    }
  }
  for (const [what, times] of Object.entries(all)) expect(times, what).toBeGreaterThan(0);
}
