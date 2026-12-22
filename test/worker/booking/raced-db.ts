// The database with something done between a read and the write that follows it, or just after a write: the re-plan's
// (src/domain/booking/replan-day.ts), as a hold, or ops, can change the day between the two, unless a test names another.

import { env } from "cloudflare:workers";
import { wroteSomething } from "../helpers.ts";

/** The database, with `raced` done just before the batch that holds `write`, the re-plan's moves unless another is named. */
export function racedBy(raced: () => Promise<unknown>, write = "INSERT INTO dispatch_moves"): D1Database {
  let writing = false;
  let done = false;
  return new Proxy(env.DB, {
    get(target, key) {
      if (key === "prepare") {
        return (sql: string) => {
          if (sql.includes(write)) writing = true;
          return target.prepare(sql);
        };
      }
      if (key === "batch") {
        return async (statements: D1PreparedStatement[]) => {
          if (writing && !done) {
            done = true;
            await raced();
          }
          return target.batch(statements);
        };
      }
      const value: unknown = Reflect.get(target, key);
      return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });
}

/** The database, with `then` done just after its first batch that writes has committed. */
export function followedBy(then: () => Promise<unknown>): D1Database {
  let done = false;
  return new Proxy(env.DB, {
    get(target, key) {
      if (key === "batch") {
        return async (statements: D1PreparedStatement[]) => {
          const results = await target.batch(statements);
          if (!done && wroteSomething(results)) {
            done = true;
            await then();
          }
          return results;
        };
      }
      const value: unknown = Reflect.get(target, key);
      return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });
}
