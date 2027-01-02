// What the seeded runs of a month's pay share (./expenses-random-a.test.ts, ./month-pay-random-a.test.ts): numbers that
// are the same for a seed each time, calls to Frappe and to D1 that go wrong, and a database whose calls do.

import { env } from "cloudflare:workers";
import type { Fate, PayrollSite } from "./frappe-payroll-site.ts";

/** Numbers from 0 to 1 that are the same for a seed each time (mulberry32). */
export function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

type DbFate = "answered" | "lost" | "lost after";

/** The test's own database, each call answered, lost before it lands, or lost after, as `fate` says. */
function shakyDb(fate: () => DbFate): D1Database {
  const shaky = async <T>(work: () => Promise<T>): Promise<T> => {
    const what = fate();
    if (what === "lost") throw new Error("D1_ERROR: Network connection lost");
    const answer = await work();
    if (what === "lost after") throw new Error("D1_ERROR: Network connection lost");
    return answer;
  };
  const real = new Map<unknown, D1PreparedStatement>();
  const wrapped = (statement: D1PreparedStatement): D1PreparedStatement => {
    const shown = {
      bind: (...values: unknown[]) => wrapped(statement.bind(...values)),
      first: () => shaky(() => statement.first()),
      all: () => shaky(() => statement.all()),
      run: () => shaky(() => statement.run()),
    } as unknown as D1PreparedStatement;
    real.set(shown, statement);
    return shown;
  };
  return {
    prepare: (sql: string) => wrapped(env.DB.prepare(sql)),
    batch: (statements: D1PreparedStatement[]) =>
      shaky(() => env.DB.batch(statements.map((each) => real.get(each) ?? each))),
  } as unknown as D1Database;
}

/** What goes wrong in a seed: nothing until `start`, then each call may, or the run is cut off and none is answered. */
export function troubles(next: () => number, site: PayrollSite) {
  const chance = (of: number) => next() < of;
  const pick = <T>(all: readonly T[]): T => all[Math.floor(next() * all.length)] as T;
  let left = Number.POSITIVE_INFINITY;
  let isTroubled = false;
  const frappe = (method: string): Fate => {
    left -= 1;
    if (left < 0) return "lost";
    if (!isTroubled || !chance(0.08)) return "answered";
    const fate = pick(["lost", "lost after", "lost after", "late", "refused", "down"] as const);
    return method === "GET" && fate === "late" ? "lost" : fate;
  };
  const d1 = (): DbFate => {
    if (left < 0) return "lost";
    return isTroubled && chance(0.01) ? pick(["lost", "lost after"] as const) : "answered";
  };
  site.fates(frappe);
  return {
    chance,
    pick,
    db: shakyDb(d1),
    start() {
      isTroubled = true;
      left = chance(0.25) ? Math.floor(next() * 40) : Number.POSITIVE_INFINITY;
    },
    stop() {
      isTroubled = false;
      left = Number.POSITIVE_INFINITY;
    },
  };
}

/** Every task Finance was given, done or not. */
export const toldFinance = async (): Promise<string[]> =>
  (
    await env.DB.prepare("SELECT what FROM staff_tasks WHERE department = 'finance'").all<{ what: string }>()
  ).results.map((task) => task.what);
