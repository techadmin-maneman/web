// A call ahead of a visit that is moved (docs/decisions/0441-calls-in-the-flows.md): in a flow ops made the run goes on
// about the same visit, so whoever waits for the call goes back to the wait before it, which counts from the visit's new
// time, and the call is begun again as that comes. In a flow a release brought, a visit moved enters another run.

import { aheadOf } from "../../policy/flow-place-by.ts";
import { holdsPlace } from "../../policy/flow-place.ts";
import type { OpenRun } from "../flows/open-runs.ts";
import type { FlowToRun, Pass } from "../flows/pass.ts";
import { placeSet, stepOf } from "../flows/runs.ts";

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
