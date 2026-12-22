// The writes of a flow's runs (docs/decisions/0439-the-flow-engine.md): a run entered from the records, its steps
// settled, and a run ended. Every write may be made again, or by two passes at once, and does nothing the second time:
// a run is kept once by what it counts from, and a step once in its run, with its message written beside it alone.

import type { MessageKind } from "../../config/message-kinds.ts";
import type { SqlValue } from "../../lib/sql.ts";
import { NOTHING_CAME } from "../../policy/flow-walk.ts";
import type { FlowDefinition, FlowStep } from "../../policy/flows.ts";
import { queueFlowMessages } from "../messages/queued-messages.ts";

/** How many runs a pass enters; the next pass takes the rest. */
const ENTERED_PER_PASS = 500;

/** What a flow is entered from, as SQL: a SELECT giving each start its columns, its own values bound from ?5 on. */
export interface Starts {
  /** person_id, subject_kind, subject_id, event, counted_from, moment_at and came_at, when what starts it was recorded. */
  readonly sql: string;
  readonly values: readonly SqlValue[];
}

type EnteredFlow = { readonly id: string; readonly version: number };

/** The write that enters the runs, answering what each is about and counts from (`enterRuns`). */
export const entering = (db: D1Database, flow: EnteredFlow, starts: Starts, now: Date): D1PreparedStatement =>
  db
    .prepare(
      `INSERT INTO flow_runs (id, flow_id, version, person_id, subject_kind, subject_id, event, counted_from, moment_at, started_at)
       SELECT lower(hex(randomblob(16))), ?1, ?2, s.person_id, s.subject_kind, s.subject_id, s.event, s.counted_from,
         s.moment_at, ?3
       FROM (${starts.sql}) s
       WHERE NOT EXISTS (SELECT 1 FROM flow_runs r WHERE r.flow_id = ?1 AND r.subject_id = s.subject_id
         AND r.counted_from = s.counted_from AND r.outcome IS NOT 'superseded')
         AND (s.came_at >= (SELECT f.begins_at FROM flows f WHERE f.id = ?1)
           OR EXISTS (SELECT 1 FROM flow_runs had WHERE had.flow_id = ?1 AND had.subject_id = s.subject_id))
       LIMIT ?4
       ON CONFLICT (flow_id, subject_id, counted_from) DO UPDATE SET ended_at = NULL, outcome = NULL
         WHERE flow_runs.outcome = 'superseded'
       RETURNING subject_id, counted_from`,
    )
    .bind(flow.id, flow.version, now.toISOString(), ENTERED_PER_PASS, ...starts.values);

/**
 * Enters a run for each start that has none, where it came about once the engine had the flow or the flow has had a run
 * about the same subject. One about that subject that counts from another time is superseded; one superseded before is
 * opened again where its start stands once more, with the steps it had done.
 */
export async function enterRuns(db: D1Database, flow: EnteredFlow, starts: Starts, now: Date): Promise<number> {
  const at = now.toISOString();
  const { results } = await entering(db, flow, starts, now).all<{ subject_id: string; counted_from: string }>();
  if (results.length > 0) {
    await db
      .prepare(
        `UPDATE flow_runs SET ended_at = ?3, outcome = 'superseded'
         WHERE ended_at IS NULL AND id IN (SELECT r.id FROM json_each(?2) entered JOIN flow_runs r
           ON r.flow_id = ?1 AND r.subject_id = entered.value ->> '$.subject_id'
           WHERE r.counted_from <> entered.value ->> '$.counted_from')`,
      )
      .bind(flow.id, JSON.stringify(results), at)
      .run();
  }
  return results.length;
}

/** A step of a run a pass has settled. */
interface Settled {
  readonly runId: string;
  readonly step: string;
  readonly kind: FlowStep["kind"];
  readonly result: string;
  /** The message it sends; null where that went outside the run. */
  readonly message: {
    readonly id: string;
    readonly kind: MessageKind;
    readonly subject: { readonly kind: string; readonly id: string };
  } | null;
}

/** A step begun that waits for what comes of it, until `dueAt` at the longest. */
interface Begun {
  readonly runId: string;
  readonly step: string;
  readonly kind: string;
  readonly madeId: string | null;
  readonly dueAt: string;
}

type EndOutcome = Extract<FlowDefinition["steps"][number], { kind: "end" }>["outcome"] | "left";

export interface PassWrites {
  readonly settled: readonly Settled[];
  readonly begun?: readonly Begun[];
  /** Where a run stands, for each whose place changed. */
  readonly standing?: readonly { readonly runId: string; readonly step: string }[];
  readonly ended?: readonly { readonly runId: string; readonly outcome: EndOutcome }[];
}

interface PassWritten {
  /** The IDs of the messages it wrote, for the queue. */
  readonly messages: string[];
  /** The `madeId` of each step it wrote the row of: one that another pass wrote first is not here. */
  readonly made: ReadonlySet<string>;
}

/** Writes what a pass came to, in one batch. */
export async function writePass(db: D1Database, pass: PassWrites, now: Date): Promise<PassWritten> {
  const { settled, begun = [], standing = [], ended = [] } = pass;
  const at = now.toISOString();
  const steps = [
    ...settled.map(({ runId, step, kind, result, message }) => {
      return { runId, step, kind, state: "done", result, madeId: message?.id ?? null, dueAt: null };
    }),
    ...begun.map((each) => ({ ...each, state: "waiting", result: null })),
  ];
  const messages = settled.flatMap(({ runId, step, message }) =>
    message === null ? [] : [{ runId, step, ...message }],
  );
  const written = queueFlowMessages(db, messages, at);
  const batch = [
    db
      .prepare(
        `INSERT INTO flow_steps_done (run_id, step, kind, state, result, made_id, at, due_at)
         SELECT r.id, s.value ->> '$.step', s.value ->> '$.kind', s.value ->> '$.state', s.value ->> '$.result',
           s.value ->> '$.madeId', ?2, s.value ->> '$.dueAt'
         FROM json_each(?1) s JOIN flow_runs r ON r.id = s.value ->> '$.runId' WHERE r.ended_at IS NULL
         ON CONFLICT (run_id, step) DO NOTHING RETURNING made_id AS id`,
      )
      .bind(JSON.stringify(steps), at),
    written,
    db
      .prepare(
        `UPDATE flow_runs SET step = s.value ->> '$.step' FROM json_each(?1) s
         WHERE flow_runs.id = s.value ->> '$.runId' AND flow_runs.ended_at IS NULL`,
      )
      .bind(JSON.stringify(standing)),
    db
      .prepare(
        `UPDATE flow_runs SET ended_at = ?2, outcome = e.value ->> '$.outcome', step = NULL FROM json_each(?1) e
         WHERE flow_runs.id = e.value ->> '$.runId' AND flow_runs.ended_at IS NULL`,
      )
      .bind(JSON.stringify(ended), at),
  ];
  const [made, sent] = await db.batch<{ id: string | null }>(batch);
  const idsOf = (result: typeof made) => (result?.results ?? []).flatMap(({ id }) => (id === null ? [] : [id]));
  return { messages: idsOf(sent), made: new Set(idsOf(made)) };
}

/** How many runs a pass closes; the next pass takes the rest. */
const CLOSED_PER_PASS = 500;

/** Closes a flow's runs whose moment is before `before`: nothing of theirs could go now, whatever ops set. */
export const closeRuns = (db: D1Database, flowId: string, before: string, now: Date) =>
  db
    .prepare(
      `UPDATE flow_runs SET ended_at = ?3, step = NULL, outcome = CASE WHEN EXISTS (SELECT 1 FROM flow_steps_done d
         WHERE d.run_id = flow_runs.id AND d.result = 'sent') THEN 'done' ELSE 'nothing_sent' END
       WHERE id IN (SELECT r.id FROM flow_runs r WHERE r.flow_id = ?1 AND r.ended_at IS NULL AND r.moment_at < ?2
         ORDER BY r.moment_at LIMIT ?4)`,
    )
    .bind(flowId, before, now.toISOString(), CLOSED_PER_PASS)
    .run();

/**
 * Records what a step that waits came to, and whether it was still waiting: a result late, given twice, or for a step
 * never begun changes nothing.
 */
export async function recordResult(
  db: D1Database,
  of: { readonly runId: string; readonly step: string },
  result: string,
  now: Date,
): Promise<boolean> {
  const taken = await db
    .prepare(
      `UPDATE flow_steps_done SET state = 'done', result = ?3, at = ?4
       WHERE run_id = ?1 AND step = ?2 AND state = 'waiting' RETURNING step`,
    )
    .bind(of.runId, of.step, result, now.toISOString())
    .first();
  return taken !== null;
}

/** How many steps past their longest a pass lets go on; the next pass takes the rest. */
const LET_GO_PER_PASS = 100;

/**
 * Lets each run go on whose step has waited its longest, as of the moment that ended, so a pass that comes late makes
 * what follows no less late. It answers the runs.
 */
export async function letGoPastLongest(db: D1Database, now: Date): Promise<string[]> {
  const { results } = await db
    .prepare(
      `UPDATE flow_steps_done SET state = 'done', result = ?2, at = due_at
       WHERE state = 'waiting' AND (run_id, step) IN (SELECT w.run_id, w.step FROM flow_steps_done w
         WHERE w.state = 'waiting' AND w.due_at <= ?1 ORDER BY w.due_at LIMIT ?3)
       RETURNING run_id`,
    )
    .bind(now.toISOString(), NOTHING_CAME, LET_GO_PER_PASS)
    .all<{ run_id: string }>();
  return results.map((row) => row.run_id);
}
