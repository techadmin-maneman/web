// The test database, each call to it numbered, so that a test may lose one, before it is made or after, or make another
// change while one waits.

import { env } from "cloudflare:workers";

/** What becomes of a call: made and answered; never made; or made, its answer lost. */
export type CallEnds = "answered" | "unmade" | "unanswered";

/** The database, which asks `onCall` what becomes of each call, from 1, before it is made; a batch is one call. */
export function interruptedDb(onCall: (nth: number) => CallEnds | Promise<CallEnds>): D1Database {
  let calls = 0;
  const real = new WeakMap<object, D1PreparedStatement>();
  const made = async <Answer>(call: () => Promise<Answer>) => {
    calls += 1;
    const ends = await onCall(calls);
    const answer = ends === "unmade" ? null : await call();
    if (ends === "answered") return answer as Answer;
    throw new Error("D1_ERROR: network connection lost");
  };
  const wrapped = (statement: D1PreparedStatement): D1PreparedStatement => {
    const each = {
      bind: (...values: unknown[]) => wrapped(statement.bind(...values)),
      first: (...column: [string]) => made(() => statement.first(...column)),
      run: () => made(() => statement.run()),
      all: () => made(() => statement.all()),
    } as unknown as D1PreparedStatement;
    real.set(each, statement);
    return each;
  };
  return {
    prepare: (sql: string) => wrapped(env.DB.prepare(sql)),
    batch: (writes: D1PreparedStatement[]) => made(() => env.DB.batch(writes.map((write) => real.get(write) ?? write))),
  } as unknown as D1Database;
}

/** Numbers from 0 to 1 that are the same for a seed each time (mulberry32). */
export function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}
