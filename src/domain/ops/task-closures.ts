// A task ops closed without doing its thing (docs/decisions/0092-task-owners.md;
// src/policy/tasks.ts): a visit left partly done, whose follow-up the client may
// never want; an at-risk client, with what came of the call; a City matter. The
// closing is kept, with ops' reason and who closed it, by the task's group and its
// row's id; the board then leaves the task out (src/domain/ops/tasks.ts), and a
// later visit left partly done, or a client at risk after a later visit, is a task of its own.

import { auditStatementIfWritten, type AuditEntry, type Written } from "../platform/audit.ts";
import type { TaskKey } from "./task-owners.ts";
import { leftClosedStatement, REFUND_OWED_FAILED } from "../money/payment-refunds.ts";

interface Closing {
  readonly by: string;
  readonly at: string;
  /** Null once the client is erased: ops' words about them go with the rest (src/domain/privacy/erasure.ts). */
  readonly reason: string | null;
}

/**
 * Ops' reason as it is kept: none for an erasure finished in the CRM, whose person is erased already, so nothing
 * would ever blank what was written about them.
 */
const reasonKept = (group: TaskKey["group"], reason: string): string | null =>
  group === "erasure_follow_up" ? null : reason;

/**
 * Closes the task, with its audit entry in the same batch. Two members of staff
 * closing it at once close it once: the second writes nothing, and logs nothing.
 */
export async function closeTask(
  db: D1Database,
  task: TaskKey,
  options: { reason: string; by: string; now: Date; audit: AuditEntry },
): Promise<void> {
  const id = crypto.randomUUID();
  await db.batch([
    db
      .prepare(
        `INSERT INTO task_closures (id, task_group, subject_id, reason, closed_by, closed_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT (task_group, subject_id) DO NOTHING`,
      )
      .bind(id, task.group, task.id, reasonKept(task.group, options.reason), options.by, options.now.toISOString()),
    auditStatementIfWritten(db, options.audit, options.now, { table: "task_closures", id }),
    // A shortfall checked leaves the open list its task is read from (migration 0198).
    ...(task.group === "consumables_short"
      ? [
          db
            .prepare(
              "UPDATE consumable_shortfalls SET settled_at = ?2 WHERE appointment_id = ?1 AND settled_at IS NULL",
            )
            .bind(task.id, options.now.toISOString()),
        ]
      : []),
    // An erasure finished in the CRM leaves the table its task is read from, which holds only those still open.
    ...(task.group === "erasure_follow_up"
      ? [db.prepare("DELETE FROM erasure_follow_ups WHERE person_id = ?1").bind(task.id)]
      : []),
    // A technician's ask closed leaves the open list its task is read from (migration 0208).
    ...(task.group === "reschedule_request"
      ? [
          db
            .prepare("UPDATE reschedule_requests SET settled_at = ?2 WHERE id = ?1 AND settled_at IS NULL")
            .bind(task.id, options.now.toISOString()),
        ]
      : []),
    // A client's ask for a hair system made to order, closed once ordered (migration 0215).
    ...(task.group === "made_to_order_ask"
      ? [
          db
            .prepare("UPDATE made_to_order_asks SET settled_at = ?2 WHERE id = ?1 AND settled_at IS NULL")
            .bind(task.id, options.now.toISOString()),
        ]
      : []),
  ]);
}

/**
 * Closes what a failed refund still had to send, for less: only where some was sent since it failed and `left`, in
 * paise, is still what is left, so a refund or a closing a moment before is never closed over. False, with nothing
 * written, where it is not. In place of the payment's closing before, as a later refund may fail too.
 */
export async function closeRefundLeft(
  db: D1Database,
  paymentId: string,
  options: { left: number; reason: string; by: string; now: Date; audit: AuditEntry },
): Promise<boolean> {
  const id = crypto.randomUUID();
  const [written] = await db.batch([
    db
      .prepare(
        `INSERT INTO task_closures (id, task_group, subject_id, reason, closed_by, closed_at)
         SELECT ?1, owed."group", owed.id, IIF(pe.erased_at IS NULL, ?2, NULL), ?3, ?4
           FROM (${REFUND_OWED_FAILED}) owed JOIN people pe ON pe.id = owed.person_id
          WHERE owed.id = ?5 AND json_extract(owed.facts, '$.amount') = ?6
            AND json_extract(owed.facts, '$.sent') IS NOT NULL
         ON CONFLICT (task_group, subject_id) DO UPDATE SET id = excluded.id, reason = excluded.reason,
           closed_by = excluded.closed_by, closed_at = excluded.closed_at`,
      )
      .bind(id, options.reason, options.by, options.now.toISOString(), paymentId, options.left),
    leftClosedStatement(db, paymentId, id),
    auditStatementIfWritten(db, options.audit, options.now, { table: "task_closures", id }),
  ]);
  return (written?.meta.changes ?? 0) > 0;
}

/**
 * A task closed by a call logged with its client, and its audit entry, for the call's batch. In place of a closing from
 * before the task: a client's recall call is theirs by name, so a later recall opens it again. One closed since the
 * board was read keeps that closing. No reason is kept, as what was said is the call's own note.
 */
export function closedByCallStatements(
  db: D1Database,
  task: TaskKey & { readonly since: string },
  written: Written,
): D1PreparedStatement[] {
  const id = crypto.randomUUID();
  const { actor, requestId, now } = written;
  const entry = {
    ...{
      surface: "ops" as const,
      actor,
      action: "task.close" as const,
      subject: { kind: "task" as const, id: task.id },
    },
    ...{ requestId, detail: { group: task.group } },
  };
  return [
    db
      .prepare(
        `INSERT INTO task_closures (id, task_group, subject_id, reason, closed_by, closed_at)
         VALUES (?1, ?2, ?3, NULL, ?4, ?5) ON CONFLICT (task_group, subject_id) DO UPDATE SET id = excluded.id,
           reason = NULL, closed_by = excluded.closed_by, closed_at = excluded.closed_at
         WHERE task_closures.closed_at < ?6`,
      )
      .bind(id, task.group, task.id, actor.id, now.toISOString(), task.since),
    auditStatementIfWritten(db, entry, now, { table: "task_closures", id }),
  ];
}

/** How ops closed the visits of these left partly done without a follow-up, by visit. */
export async function partialVisitsClosed(
  db: D1Database,
  appointmentIds: readonly string[],
): Promise<Map<string, Closing>> {
  if (appointmentIds.length === 0) return new Map();
  const placeholders = appointmentIds.map((_, index) => `?${String(index + 1)}`).join(", ");
  const { results } = await db
    .prepare(
      `SELECT subject_id, closed_by, closed_at, reason FROM task_closures
       WHERE task_group = 'partial_visit' AND subject_id IN (${placeholders})`,
    )
    .bind(...appointmentIds)
    .all<{ subject_id: string; closed_by: string; closed_at: string; reason: string | null }>();
  return new Map(
    results.map((row) => [row.subject_id, { by: row.closed_by, at: row.closed_at, reason: row.reason }] as const),
  );
}
