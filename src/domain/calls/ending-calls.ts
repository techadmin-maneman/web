// The end of a call that can ring nobody any more (docs/decisions/0449-ops-make-flows.md, point 10): what follows it goes then,
// not at the end of its longest, which may be in the night.

import { addDays, indiaDate } from "../../lib/india-time.ts";
import { NOT_CALLED } from "../../policy/calls.ts";
import { NOTHING_CAME } from "../../policy/flow-walk.ts";
import { versionOf } from "../flows/runs.ts";
import { closesSql, mayRingTheirsSql } from "./call-asks.ts";
import { askedInVainSql, binding, missedTheirFillSql, type Served } from "./calls.ts";

/**
 * Ends each step that waits for a call no try of which can be placed any more: the last hours for one are over, its next
 * try would come after them, or it has none at all. It comes to what it would have at the end of its longest, as of the
 * last moment a try could be placed, which is its last one for `place_by` too. Hours ops set that leave it no time are
 * not its end, as they may be put right: its step's own are. One of somebody with news not looked at yet is left, as is
 * one under way.
 */
export function endPastTries(served: Served) {
  const { db, now } = served.pass;
  const { values, bind } = binding(now.toISOString());
  const result = `CASE WHEN c.id IS NULL THEN '${NOT_CALLED}'
      WHEN NOT ${mayRingTheirsSql("c")} OR ${askedInVainSql("c")} THEN COALESCE(c.result, '${NOT_CALLED}')
      WHEN ${missedTheirFillSql("c", addDays(indiaDate(now), -1), served, bind)} THEN 'no_answer'
      WHEN c.result IS NULL THEN '${NOT_CALLED}' WHEN d.place_by < d.due_at THEN c.result ELSE '${NOTHING_CAME}' END`;
  return db
    .prepare(
      `UPDATE flow_steps_done SET state = 'done', result = o.result, at = o.at, place_by = MIN(flow_steps_done.place_by, o.at)
       FROM (SELECT t.run_id, t.step, t.result, MAX(t.began, IIF(t.next_at < t.closes, t.closes, t.tried)) AS at
         FROM (SELECT d.run_id, d.step, d.at AS began, COALESCE(c.ended_at, d.at) AS tried, COALESCE(c.due_at, d.at) AS next_at,
             ${closesSql("c", "s.value", "own")} AS closes, ${result} AS result
           FROM flow_steps_done d JOIN flow_runs r ON r.id = d.run_id
             JOIN flow_versions v ON v.flow_id = r.flow_id AND v.version = ${versionOf("r")}
             JOIN json_each(v.definition, '$.steps') s ON s.value ->> '$.id' = d.step
             LEFT JOIN calls c ON c.id = d.made_id
           WHERE d.state = 'waiting' AND d.kind = 'call' AND COALESCE(c.state, 'due') = 'due'
             AND NOT EXISTS (SELECT 1 FROM flow_events e WHERE e.person_id = r.person_id AND e.looked_at IS NULL)) t
         WHERE t.closes <= ?1 OR t.next_at >= t.closes) o
       WHERE flow_steps_done.run_id = o.run_id AND flow_steps_done.step = o.step AND flow_steps_done.state = 'waiting'`,
    )
    .bind(...values)
    .run();
}
