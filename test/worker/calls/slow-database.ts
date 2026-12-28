// A database whose reads are slow, or fail, for the tests of what the calling provider is answered meanwhile.

import { env } from "cloudflare:workers";

/** The database, each read that has `named` in it held until it is let go, or failing. */
export function heldAt(named: string, isFailing = false) {
  const { promise: gate, resolve: letGo } = Promise.withResolvers<undefined>();
  const wrap = (statement: D1PreparedStatement): D1PreparedStatement =>
    new Proxy(statement, {
      get: (own, key) => {
        if (key === "bind") return (...values: unknown[]) => wrap(own.bind(...values));
        if (key !== "first" && key !== "all") return Reflect.get(own, key) as unknown;
        return async (...given: [string]) => {
          if (isFailing) throw new Error("lost");
          await gate;
          return own[key](...given);
        };
      },
    });
  const db = {
    prepare: (sql: string) => (sql.includes(named) ? wrap(env.DB.prepare(sql)) : env.DB.prepare(sql)),
    batch: env.DB.batch.bind(env.DB),
  } as D1Database;
  return { db, letGo };
}
