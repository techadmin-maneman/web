// The calls that wait for Growth to say whether a number nobody has proved may be rung
// (docs/decisions/0446-who-may-be-called.md): asked, and ended once there is nothing left to decide.

import { UUID } from "../attribution/conversion-upkeep.ts";
import { stepOf } from "../flows/runs.ts";
import type { Pass } from "../flows/pass.ts";
import { CALL_TIMES, type CallTimes } from "../../policy/calls.ts";
import { askedInVainSql, RUNG_OR_NOT, stepSql, visitStandsSql } from "./calls.ts";
import { mayCallThemSql, mayRingSql } from "./who-may-be-called.ts";

/** When the time for the call of the step `d` is over. */
const OVER = "MIN(d.due_at, COALESCE(d.place_by, d.due_at))";

/** One of the times ops set for the calls, in minutes past midnight in India. */
const setSql = (time: keyof CallTimes): string =>
  `COALESCE((SELECT s.value ->> '$.${time}' FROM ops_settings s WHERE s.name = 'call_hours'), ${String(CALL_TIMES[time])})`;

/** When the calls of a step begin or end each day; for `shut` "own", its own hours alone where those ops set leave none. */
function hoursSql(step: string, shut: "never" | "own", time: keyof CallTimes): string {
  const [from, to] = [`60 * (${step} ->> '$.hours.from')`, `60 * (${step} ->> '$.hours.to')`];
  const [opens, closes] = [`MAX(${from}, ${setSql("opens")})`, `MIN(${to}, ${setSql("closes")})`];
  const [now, own] = time === "opens" ? [opens, from] : [closes, to];
  return shut === "never" ? now : `IIF(${opens} < ${closes}, ${now}, ${own})`;
}

/**
 * When call `c`, of the step `d`, can be placed no more: as its time is over, or as the last hours for calls before that
 * close. Null where its step's hours and those ops set leave no time for one, or as its step's own close then, for
 * `shut` "own": hours set wrong for a minute end nothing that waits. `step` is the definition of `d`.
 */
export const closesSql = (c: string, step = stepSql(c), shut: "never" | "own" = "never"): string =>
  `(SELECT CASE WHEN h.opens >= h.closes THEN NULL WHEN h.at > h.opens AND h.at < h.closes THEN h.over
       ELSE strftime('%Y-%m-%dT%H:%M:%fZ', h.over, '+330 minutes', 'start of day', IIF(h.at <= h.opens, '-1 day', '+0 days'),
         h.closes || ' minutes', '-330 minutes') END
     FROM (SELECT ${OVER} AS over, (unixepoch(${OVER}, '+330 minutes') % 86400) / 60.0 AS at,
       ${hoursSql(step, shut, "opens")} AS opens, ${hoursSql(step, shut, "closes")} AS closes) h)`;

/**
 * That call `c` is for the step its run stands at, its person may be called, and it can still be placed after `now`, an SQL
 * value, `shut` as `closesSql` has it.
 */
export const isComingSql = (c: string, now: string, shut: "never" | "own" = "never"): string =>
  `${c}.state = 'due' AND ${visitStandsSql(c)} AND EXISTS (SELECT 1 FROM flow_steps_done d
     JOIN flow_runs r ON r.id = d.run_id JOIN people p ON p.id = r.person_id
     WHERE d.run_id = ${c}.flow_run_id AND d.step = ${c}.flow_step AND d.made_id = ${c}.id AND d.state = 'waiting'
       AND ${closesSql(c, stepSql(c), shut)} > ${now} AND r.ended_at IS NULL AND ${stepOf("r")} IS ${c}.flow_step AND ${mayCallThemSql("p")})`;

/** That the number of the person of call `c` may be rung. */
export const mayRingTheirsSql = (c: string): string =>
  `EXISTS (SELECT 1 FROM people p WHERE p.id = ${c}.person_id AND ${mayRingSql("p")})`;

/** That call `c` waits for a yes at `now`, an SQL value. */
export const waitsForYesSql = (c: string, now: string, shut: "never" | "own" = "never"): string =>
  `${isComingSql(c, now, shut)} AND NOT ${mayRingTheirsSql(c)}`;

/** The calls due whose time, `ends`, has passed at ?1 on a number nobody may ring, or that were asked about and never placed. */
const passedSql = (ends: string): string =>
  `SELECT c.id FROM calls c JOIN flow_steps_done d ON d.run_id = c.flow_run_id AND d.step = c.flow_step AND d.made_id = c.id
    WHERE c.state = 'due' AND d.state = 'waiting' AND ${ends} <= ?1
      AND (NOT ${mayRingTheirsSql("c")} OR ${askedInVainSql("c")})`;

/**
 * Ends each ask nobody answered while its call could be placed, and gives "not called" to each step whose time passed on a
 * number nobody may ring, asked about or not, or on one asked about that was never rung; one rung before keeps what that
 * came to. Before anything else a minute does with a step past its time, as each other end of one says that we rang.
 */
export async function passAsks({ db, now }: Pass): Promise<void> {
  const closes = closesSql("c", stepSql("c"), "own");
  await db.batch([
    db
      .prepare(
        `UPDATE call_asks SET outcome = 'passed', ended_at = (SELECT ${closes} FROM flow_steps_done d
           JOIN calls c ON d.run_id = c.flow_run_id AND d.step = c.flow_step WHERE c.id = call_asks.call_id)
         WHERE outcome IS NULL AND call_id IN (${passedSql(closes)})`,
      )
      .bind(now.toISOString()),
    db
      .prepare(
        `UPDATE flow_steps_done SET state = 'done', result = ${RUNG_OR_NOT}, at = MIN(due_at, COALESCE(place_by, due_at))
         WHERE state = 'waiting' AND (run_id, step) IN (SELECT o.flow_run_id, o.flow_step FROM calls o WHERE o.id IN (${passedSql(OVER)}))`,
      )
      .bind(now.toISOString()),
  ]);
}

/** Ends each ask with nothing left to decide: they proved the number, or the call is wanted no longer or for another number. */
const endAsks = (db: D1Database, now: Date): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE call_asks SET ended_at = ?1, outcome = IIF(number_left_at IS NULL AND EXISTS (SELECT 1 FROM calls c
           WHERE c.id = call_asks.call_id AND ${isComingSql("c", "?1", "own")}), 'proved', 'let_go')
       WHERE outcome IS NULL AND (number_left_at IS NOT NULL OR NOT EXISTS (SELECT 1 FROM calls c
         WHERE c.id = call_asks.call_id AND ${waitsForYesSql("c", "?1", "own")}))`,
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
