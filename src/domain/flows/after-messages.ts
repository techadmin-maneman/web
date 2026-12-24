// Steps ops added after a message that goes at once (docs/decisions/0436-flows-as-data.md). The message goes from the
// write it tells of, which chose it: nothing here is asked before it goes. The write that marks it sent begins a run at
// the step after it, and the minute's pass takes the run on as one of a flow ops made (./made-flows.ts).

import { storedJson } from "../../lib/stored-json.ts";
import { failureReason, type Logger } from "../../log.ts";
import { eventBefore, stepAfterMessage } from "../../policy/flow-after-messages.ts";
import { ENGINE, FlowDefinition } from "../../policy/flows.ts";
import { isHeldSql } from "../clients/not-a-client.ts";
import { isOfReplacedSql } from "./made-facts.ts";
import { NO_PLACE, READABLE } from "./runs.ts";
import { TIMED_SOURCES } from "./sources.ts";

/** What a technician does on the day: the only messages that go at once in a flow that has timed ones as well. */
const DAY_EVENTS = "('technician_on_the_way', 'technician_at_gate', 'technician_running_late', 'technician_arrived')";

const timedFlows = (): string => [...new Set(TIMED_SOURCES.map(({ flow }) => `'${flow}'`))].join(", ");

/** Whether the run `r` of a flow a release brought began with a message that went at once. */
export const beganWithMessageSql = (r: string): string =>
  `(${r}.flow_id NOT IN (${timedFlows()}) OR (${r}.flow_id = 'day' AND ${r}.event IN ${DAY_EVENTS}))`;

/** Whether flow `f`, one a release brought, has had a step after a message that goes at once in a version that came into force. */
export const hasStepsAfterMessagesSql = (f: string): string =>
  `(${f}.made_at IS NULL AND ${f}.locked = 0 AND (${f}.id = 'day' OR ${f}.id NOT IN (${timedFlows()}))
    AND EXISTS (SELECT 1 FROM flow_versions v JOIN json_each(v.definition, '$.steps') m
        JOIN json_each(v.definition, '$.steps') n ON n.value ->> '$.id' = m.value ->> '$.next'
      WHERE v.flow_id = ${f}.id AND v.live_at IS NOT NULL AND m.value ->> '$.kind' = 'message'
        AND n.value ->> '$.kind' <> 'end' AND n.value -> '$.until.events' IS NULL
        AND (${f}.id <> 'day' OR m.value ->> '$.id' IN ('on_the_way', 'at_gate', 'running_late', 'arrived'))))`;

interface Found {
  readonly flow_id: string;
  readonly version: number;
  readonly definition: string;
  readonly step: string;
}

/**
 * The writes that begin a run after this message; none where nothing follows it. It is on the version in force as the
 * message was written, so nobody told before the steps were published is in them.
 */
async function beginning(
  db: D1Database,
  { messageId, template }: { readonly messageId: string; readonly template: string },
  now: Date,
): Promise<D1PreparedStatement[]> {
  const { results } = await db
    .prepare(
      `SELECT f.id AS flow_id, v.version, v.definition, s.value ->> '$.id' AS step
       FROM outbound_messages m JOIN flows f ON f.made_at IS NULL AND f.locked = 0 AND f.is_on = 1
       JOIN flow_versions v ON v.flow_id = f.id AND v.version = (SELECT MAX(p.version) FROM flow_versions p
         WHERE p.flow_id = f.id AND p.live_at <= m.created_at AND p.engine <= ${String(ENGINE)})
       JOIN json_each(v.definition, '$.steps') s ON s.value ->> '$.template' = ?2
       WHERE m.id = ?1 AND m.flow_run_id IS NULL AND (f.id = 'day' OR f.id NOT IN (${timedFlows()}))`,
    )
    .bind(messageId, template)
    .all<Found>();
  return results.flatMap(({ flow_id: flow, version, definition: text, step }) => {
    const definition = storedJson(FlowDefinition, text, "flow_versions.definition");
    const next = stepAfterMessage(definition, step);
    const event = eventBefore(definition, step);
    if (next === null || event === null) return [];
    const run = crypto.randomUUID();
    return [
      db
        .prepare(
          `INSERT INTO flow_runs (id, flow_id, version, on_version, person_id, subject_kind, subject_id, event,
             counted_from, moment_at, started_at, step, on_step, step_since)
           SELECT ?3, ?1, ${READABLE}, NULLIF(?2, ${READABLE}), m.person_id, m.subject_kind, m.subject_id, ?4,
             m.created_at, m.created_at, ?5, IIF(?2 = ${READABLE}, ?6, NULL), IIF(?2 = ${READABLE}, NULL, ?6), ?5
           FROM outbound_messages m JOIN people p ON p.id = m.person_id
           WHERE m.id = ?7 AND ${isHeldSql("p")}
           ON CONFLICT (flow_id, subject_id, counted_from) DO NOTHING`,
        )
        .bind(flow, version, run, event, now.toISOString(), next, messageId),
      db
        .prepare(
          `INSERT INTO flow_steps_done (run_id, step, kind, state, result, made_id, at)
           SELECT r.id, ?2, 'message', 'done', 'sent', ?3, r.moment_at FROM flow_runs r WHERE r.id = ?1`,
        )
        .bind(run, step, messageId),
    ];
  });
}

/** Begins a run after a message that has been sent. A fault here is told and goes no further, or the message would go twice. */
export async function beginAfter(
  { db, log }: { readonly db: D1Database; readonly log: Logger },
  sent: { readonly messageId: string; readonly template: string },
  now: Date,
): Promise<void> {
  try {
    const writes = await beginning(db, sent, now);
    if (writes.length > 0) await db.batch(writes);
  } catch (error) {
    log.error("steps_after_message_not_begun", { message_id: sent.messageId, detail: failureReason(error) });
  }
}

/** Ends the runs about a visit that another took the place of: they have nothing more to say. */
export const endReplaced = (db: D1Database, now: Date): Promise<unknown> =>
  db
    .prepare(
      `UPDATE flow_runs SET ended_at = ?1, outcome = 'left', ${NO_PLACE}
       WHERE ended_at IS NULL AND flow_id IN (SELECT f.id FROM flows f WHERE ${hasStepsAfterMessagesSql("f")})
         AND ${beganWithMessageSql("flow_runs")} AND ${isOfReplacedSql("flow_runs")}`,
    )
    .bind(now.toISOString())
    .run();
