// A database whose reads are slow, or fail, for the tests of what the calling provider is answered meanwhile.

import { env } from "cloudflare:workers";
import { vi } from "vitest";
import { ANSWERED_WITHIN_MS } from "../../../src/http/calling-provider.ts";

/** The database, each read that has `named` in it held until it is let go, or failing. */
export function heldAt(named: string, isFailing = false) {
  const { promise: gate, resolve: letGo } = Promise.withResolvers<undefined>();
  const { promise: reached, resolve: isReached } = Promise.withResolvers<undefined>();
  const wrap = (statement: D1PreparedStatement): D1PreparedStatement =>
    new Proxy(statement, {
      get: (own, key) => {
        if (key === "bind") return (...values: unknown[]) => wrap(own.bind(...values));
        if (key !== "first" && key !== "all") return Reflect.get(own, key) as unknown;
        return async (...given: [string]) => {
          if (isFailing) throw new Error("lost");
          isReached(undefined);
          await gate;
          return own[key](...given);
        };
      },
    });
  const db = {
    prepare: (sql: string) => (sql.includes(named) ? wrap(env.DB.prepare(sql)) : env.DB.prepare(sql)),
    batch: env.DB.batch.bind(env.DB),
  } as D1Database;
  return { db, letGo, reached };
}

/** What `ask` comes to where a read of it is held for `ms`, all the time a tool has if none is given. No real time is waited. */
export async function heldFor<Value>(
  { reached, letGo }: Pick<ReturnType<typeof heldAt>, "reached" | "letGo">,
  ask: () => Promise<Value>,
  ms: number = ANSWERED_WITHIN_MS.tool,
): Promise<Value> {
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  try {
    const asked = ask();
    await reached;
    // One more, for what is timed to follow at once.
    await vi.advanceTimersByTimeAsync(ms + 1);
    letGo(undefined);
    return await asked;
  } finally {
    vi.useRealTimers();
  }
}
