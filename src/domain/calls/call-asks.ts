// The calls that wait for Growth to say whether a number nobody has proved may be rung
// (docs/decisions/0446-who-may-be-called.md): asked, and ended once there is nothing left to decide.

import { UUID } from "../attribution/conversion-upkeep.ts";
import { stepOf } from "../flows/runs.ts";
import type { Pass } from "../flows/pass.ts";
import { visitStandsSql } from "./calls.ts";
import { mayCallThemSql, mayRingSql } from "./who-may-be-called.ts";

/** When the time for the call of the step `d` is over. */
export const OVER = "MIN(d.due_at, COALESCE(d.place_by, d.due_at))";

/** That call `c` is for the step its run stands at, its person may be called, and its time is not over at `now`, an SQL value. */
export const isComingSql = (c: string, now: string): string =>
  `${c}.state = 'due' AND ${visitStandsSql(c)} AND EXISTS (SELECT 1 FROM flow_steps_done d
     JOIN flow_runs r ON r.id = d.run_id JOIN people p ON p.id = r.person_id
     WHERE d.run_id = ${c}.flow_run_id AND d.step = ${c}.flow_step AND d.made_id = ${c}.id AND d.state = 'waiting'
       AND ${OVER} > ${now} AND r.ended_at IS NULL AND ${stepOf("r")} IS ${c}.flow_step AND ${mayCallThemSql("p")})`;

const mayRingTheirsSql = (c: string): string =>
  `EXISTS (SELECT 1 FROM people p WHERE p.id = ${c}.person_id AND ${mayRingSql("p")})`;

/** That call `c` waits for a yes at `now`, an SQL value. */
export const waitsForYesSql = (c: string, now: string): string =>
  `${isComingSql(c, now)} AND NOT ${mayRingTheirsSql(c)}`;

/** That call `c` was asked about and never placed, whatever the answer was: a yes or a proof may come too late to ring on. */
const askedInVainSql = (c: string): string =>
  `(${c}.tries = 0 AND EXISTS (SELECT 1 FROM call_asks a WHERE a.call_id = ${c}.id))`;

/**
 * Gives "not called" to each step whose time passed on a number nobody may ring, asked about or not, or on one asked about
 * that was never rung. Before anything else a minute does with a step past its time, as each other end of one says that
 * we rang.
 */
export async function passAsks({ db, now }: Pass): Promise<void> {
  const passed = `SELECT c.id FROM calls c JOIN flow_steps_done d
      ON d.run_id = c.flow_run_id AND d.step = c.flow_step AND d.made_id = c.id
    WHERE c.state = 'due' AND d.state = 'waiting' AND ${OVER} <= ?1
      AND (NOT ${mayRingTheirsSql("c")} OR ${askedInVainSql("c")})`;
  await db.batch([
    db
      .prepare(
        `UPDATE call_asks SET outcome = 'passed', ended_at = (SELECT ${OVER} FROM flow_steps_done d
           JOIN calls c ON d.run_id = c.flow_run_id AND d.step = c.flow_step WHERE c.id = call_asks.call_id)
         WHERE outcome IS NULL AND call_id IN (${passed})`,
      )
      .bind(now.toISOString()),
    db
      .prepare(
        `UPDATE flow_steps_done SET state = 'done', result = 'not_called', at = MIN(due_at, COALESCE(place_by, due_at))
         WHERE state = 'waiting' AND (run_id, step) IN (SELECT o.flow_run_id, o.flow_step FROM calls o WHERE o.id IN (${passed}))`,
      )
      .bind(now.toISOString()),
  ]);
}

/** Ends each ask with nothing left to decide: they proved the number, or the call is wanted no longer or for another number. */
const endAsks = (db: D1Database, now: Date): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE call_asks SET ended_at = ?1, outcome = IIF(number_left_at IS NULL AND EXISTS (SELECT 1 FROM calls c
           WHERE c.id = call_asks.call_id AND ${isComingSql("c", "?1")}), 'proved', 'let_go')
       WHERE outcome IS NULL AND (number_left_at IS NOT NULL OR NOT EXISTS (SELECT 1 FROM calls c
         WHERE c.id = call_asks.call_id AND ${waitsForYesSql("c", "?1")}))`,
    )
    .bind(now.toISOString());

/** Asks about each call that waits for a yes and has no ask open. */
const makeAsks = (db: D1Database, now: Date): D1PreparedStatement =>
  db
    .prepare(
      `INSERT INTO call_asks (id, call_id, person_id, flow_id, flow_step, asked_at)
       SELECT ${UUID}, c.id, c.person_id, c.flow_id, c.flow_step, ?1 FROM calls c
       WHERE c.state = 'due' AND ${waitsForYesSql("c", "?1")}
         AND NOT EXISTS (SELECT 1 FROM call_asks a WHERE a.call_id = c.id AND a.outcome IS NULL)
       LIMIT 100 ON CONFLICT DO NOTHING`,
    )
    .bind(now.toISOString());

/** Brings the asks up to the calls as they stand; none is made while nobody calls. */
export const settleAsks = ({ db, now }: Pass, isCalling: boolean) =>
  db.batch([endAsks(db, now), ...(isCalling ? [makeAsks(db, now)] : [])]);
