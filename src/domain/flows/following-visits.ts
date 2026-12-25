// A call ahead of a visit that is moved (docs/decisions/0441-calls-in-the-flows.md): in a flow ops made the run goes on
// about the same visit, so whoever waits for the call goes back to the wait before it, which counts from the visit's new
// time, and the call is begun again as that comes. So does whoever had none, as their visit was then on a day that left it
// no time. In a flow a release brought, a visit moved enters another run.

import { statusIn, VISIT_NOT_BEGUN } from "../../config/statuses.ts";
import { UNREACHED_RESULTS } from "../../policy/calls.ts";
import { aheadOf } from "../../policy/flow-place-by.ts";
import { holdsPlace } from "../../policy/flow-place.ts";
import type { OpenRun } from "./open-runs.ts";
import type { FlowToRun, Pass } from "./pass.ts";
import { isOfStandingSql } from "./made-facts.ts";
import { NO_PLACE, placeSet, stepOf, versionOf } from "./runs.ts";
import { loadFlows } from "./timed.ts";

/** The run and the step of each one given. */
const GIVEN = "SELECT g.value ->> '$.run', g.value ->> '$.step' FROM json_each(?1) g";

/**
 * Takes back each of these runs whose visit is at another time than its call is ahead of. One whose new time leaves the
 * call no moment is left as it is, since it may be moved again; so is one whose call is under way.
 */
export async function followVisits(
  { db, now, valueOf }: Pass,
  flow: FlowToRun,
  runs: readonly OpenRun[],
): Promise<void> {
  const back = runs.flatMap((run) => {
    const version = flow.versions.get(run.version);
    if (version === undefined || !holdsPlace(version)) return [];
    const call = version.steps.find(({ id }) => id === run.standsAt);
    if (call?.kind !== "call" || !run.now.waiting.has(call.id)) return [];
    const ahead = aheadOf(version, call, run.now, valueOf);
    if (!ahead?.visit || ahead.by <= now) return [];
    return [{ run: run.id, step: call.id, wait: ahead.wait, left: run.left, visit: ahead.visit.toISOString() }];
  });
  if (back.length === 0) return;
  const given = JSON.stringify(back);
  await db.batch([
    db
      .prepare(
        `DELETE FROM flow_steps_done WHERE (run_id, step) IN (${GIVEN}) AND state = 'waiting'
           AND ahead_of NOT IN (SELECT b.value ->> '$.visit' FROM json_each(?1) b WHERE b.value ->> '$.run' = run_id)
           AND NOT EXISTS (SELECT 1 FROM calls c WHERE c.id = flow_steps_done.made_id AND c.state <> 'due')`,
      )
      .bind(given),
    // Its run may have another call at that step then. What it came to, if it rang, stays with its person.
    db
      .prepare(
        `UPDATE calls SET flow_run_id = NULL, state = IIF(tries > 0 AND result IS NOT NULL, 'ended', 'dropped'),
           ended_at = COALESCE(ended_at, ?2)
         WHERE (flow_run_id, flow_step) IN (${GIVEN}) AND state = 'due'
           AND NOT EXISTS (SELECT 1 FROM flow_steps_done d WHERE d.run_id = calls.flow_run_id AND d.step = calls.flow_step)`,
      )
      .bind(given, now.toISOString()),
    db
      .prepare(
        `UPDATE flow_runs SET ${placeSet("b.value ->> '$.wait'", "b.value ->> '$.left'")}, step_since = ?2 FROM json_each(?1) b
         WHERE flow_runs.id = b.value ->> '$.run' AND flow_runs.ended_at IS NULL
           AND ${stepOf("flow_runs")} IS b.value ->> '$.step'
           AND NOT EXISTS (SELECT 1 FROM flow_steps_done d WHERE d.run_id = flow_runs.id AND d.step = b.value ->> '$.step')`,
      )
      .bind(given, now.toISOString()),
  ]);
}

/**
 * The open runs `r` of flows ops made about a visit that another, in the hold `h`, took the place of from ?1 to ?2, found by
 * when that was.
 */
const OF_REPLACED = `visit_changes c JOIN slot_holds h ON h.id = c.hold_id AND h.appointment_id IS NOT NULL
    CROSS JOIN flow_runs r ON r.person_id = c.person_id AND r.subject_id = c.appointment_id AND r.ended_at IS NULL
    JOIN flows f ON f.id = r.flow_id AND f.made_at IS NOT NULL
  WHERE c.kind = 'replaced' AND c.created_at >= ?1 AND c.created_at <= ?2 AND r.subject_kind = 'appointment' AND ${isOfStandingSql("r")}`;
/** Whether such a run goes on about the new visit, as one does whose visit is moved: it has no run of its own by then. */
const GOES_ON = `(r.event IN ('visit_booked', 'visit_moved') AND NOT EXISTS (
    SELECT 1 FROM flow_runs its WHERE its.flow_id = r.flow_id AND its.subject_id = h.appointment_id))`;

/**
 * Settles those runs once whoever starts a flow anew by the move is in it (./made-flows.ts): one whose flow has a run of
 * the new visit ends, and any other goes on about that visit, whose new time its person's flows are told of.
 */
export const settleReplaced = (
  db: D1Database,
  { from, until }: { readonly from: Date; readonly until: Date },
  now: Date,
): Promise<unknown> => {
  const when = [from.toISOString(), until.toISOString(), now.toISOString()];
  return db.batch([
    db
      .prepare(
        `INSERT INTO flow_events (id, person_id, event, at)
         SELECT lower(hex(randomblob(16))), r.person_id, 'visit', ?3 FROM ${OF_REPLACED} AND ${GOES_ON}`,
      )
      .bind(...when),
    db
      .prepare(
        `UPDATE flow_runs SET ended_at = ?3, outcome = 'left', ${NO_PLACE}
         WHERE id IN (SELECT r.id FROM ${OF_REPLACED} AND NOT ${GOES_ON})`,
      )
      .bind(...when),
    db
      .prepare(
        `UPDATE flow_runs SET subject_id = (SELECT its.appointment_id FROM visit_changes was JOIN slot_holds its ON its.id = was.hold_id
           WHERE was.appointment_id = flow_runs.subject_id AND was.kind = 'replaced')
         WHERE id IN (SELECT r.id FROM ${OF_REPLACED} AND ${GOES_ON})`,
      )
      .bind(...when.slice(0, 2)),
  ]);
};

interface Uncalled {
  readonly run: string;
  readonly flow: string;
  readonly version: number;
  readonly since: string;
  readonly step: string;
  readonly visit: string;
  readonly stood: string | null;
  readonly ended: string | null;
}

/** That call `c` is not to ring again: somebody took it or may have, as nobody knows yet, or it had all its tries. */
const isRungOutSql = (c: string): string =>
  `(${c}.tries > 0 AND (${c}.result IS NULL OR ${c}.state IN ('placing', 'placed')
     OR NOT (${c}.tries < ${c}.tries_most AND ${statusIn(`${c}.result`, UNREACHED_RESULTS)}
       AND (${c}.result <> 'failed' OR COALESCE(${c}.seconds, 0) = 0))))`;

/** The time of the visit `a`, as a step's `ahead_of` keeps it. */
const VISIT_TIME = "strftime('%Y-%m-%dT%H:%M:%fZ', a.window_start)";

/**
 * The calls these people never had, or that rang nobody with a try still to come, as a visit since moved left them no time,
 * in runs that are open or came to their end: not one they were taken out of, or one whose flow is off. A call something
 * else stopped, such as a reply, ended before its last moment.
 */
async function uncalled(db: D1Database, people: readonly string[]): Promise<Uncalled[]> {
  const { results } = await db
    .prepare(
      `SELECT r.id AS run, r.flow_id AS flow, ${versionOf("r")} AS version, r.moment_at AS since, d.step,
         ${VISIT_TIME} AS visit, ${stepOf("r")} AS stood, r.ended_at AS ended
       FROM json_each(?1) told CROSS JOIN flow_runs r ON r.person_id = told.value
         JOIN flows f ON f.id = r.flow_id JOIN people p ON p.id = r.person_id AND p.erased_at IS NULL
         JOIN flow_steps_done d ON d.run_id = r.id AND d.kind = 'call' AND d.state = 'done'
         JOIN appointments a ON a.id = r.subject_id AND a.deleted_at IS NULL AND ${statusIn("a.status", VISIT_NOT_BEGUN)}
       WHERE (r.ended_at IS NULL OR (f.is_on = 1 AND r.outcome NOT IN ('left', 'superseded')))
         AND d.ahead_of <> ${VISIT_TIME} AND d.at >= d.place_by
         AND NOT EXISTS (SELECT 1 FROM calls c WHERE c.id = d.made_id AND ${isRungOutSql("c")})`,
    )
    .bind(JSON.stringify(people))
    .all<Uncalled>();
  return results;
}

/** Whether a visit moved is a start of the flow each time, so that whoever it is about is in it again for the new date. */
const startsAgain = ({ version, versions }: FlowToRun): boolean =>
  versions.get(version)?.starts?.some(({ event, often }) => event === "visit_moved" && !often.startsWith("once")) ===
  true;

/** The run and the step of each one given whose run stands as it was read, its flow still on where that had ended. */
const AS_READ = `SELECT g.value ->> '$.run', g.value ->> '$.step' FROM json_each(?1) g
  JOIN flow_runs r ON r.id = g.value ->> '$.run' JOIN flows f ON f.id = r.flow_id
  WHERE r.ended_at IS g.value ->> '$.ended' AND ${stepOf("r")} IS g.value ->> '$.stood' AND (r.ended_at IS NULL OR f.is_on = 1)`;

/** Takes back to the wait before it whoever had no call of a visit that is now at a time with a moment for one. */
export async function bringBack(
  db: D1Database,
  people: readonly string[],
  now: Date,
  makePass: () => Promise<Pass>,
): Promise<void> {
  const missed = await uncalled(db, people);
  if (missed.length === 0) return;
  const { valueOf } = await makePass();
  const flows = await loadFlows(db, [...new Set(missed.map((each) => each.flow))]);
  const back = missed.flatMap(({ since: from, visit, ...each }) => {
    const flow = flows.find(({ id }) => id === each.flow)?.flow ?? null;
    const version = flow?.versions.get(each.version);
    if (flow === null || version === undefined || !holdsPlace(version) || startsAgain(flow)) return [];
    const call = version.steps.find(({ id }) => id === each.step);
    if (call?.kind !== "call") return [];
    const since = new Date(from);
    const ahead = aheadOf(version, call, { moments: { trigger: since, visit: new Date(visit) }, since }, valueOf);
    return !ahead?.visit || ahead.by <= now ? [] : [{ ...each, wait: ahead.wait, by: ahead.by.getTime() }];
  });
  if (back.length === 0) return;
  // Of a run's calls, the one that comes first is what it goes back to.
  const first = back.filter((each) => !back.some(({ run, by }) => run === each.run && by < each.by));
  const given = JSON.stringify(back);
  await db.batch([
    db
      .prepare(
        `DELETE FROM flow_steps_done WHERE (run_id, step) IN (${AS_READ}) AND state = 'done'
           AND NOT EXISTS (SELECT 1 FROM calls c WHERE c.id = flow_steps_done.made_id AND ${isRungOutSql("c")})`,
      )
      .bind(given),
    db
      .prepare(
        `UPDATE calls SET flow_run_id = NULL WHERE (flow_run_id, flow_step) IN (${AS_READ})
           AND state IN ('dropped', 'ended') AND NOT ${isRungOutSql("calls")}`,
      )
      .bind(given),
    db
      .prepare(
        `UPDATE flow_runs SET ended_at = NULL, outcome = NULL, ${placeSet("b.value ->> '$.wait'", "NULL")}, step_since = ?2
         FROM json_each(?1) b WHERE flow_runs.id = b.value ->> '$.run'
           AND (flow_runs.id, b.value ->> '$.step') IN (${AS_READ})`,
      )
      .bind(JSON.stringify(first), now.toISOString()),
  ]);
}
