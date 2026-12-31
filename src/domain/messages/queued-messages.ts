// A message queued to a person: the row the messaging consumer sends from, about the record it names.

import type { MessageKind } from "../../config/message-kinds.ts";
import { insertRow } from "../../lib/sql.ts";
import { UUID } from "../attribution/conversion-upkeep.ts";

interface QueuedMessage {
  readonly id: string;
  readonly personId: string;
  readonly kind: MessageKind;
  /** What the message is about: its table's name for it, and its ID. */
  readonly subject: { readonly kind: string; readonly id: string };
  readonly at: string;
}

export function queueMessage(db: D1Database, message: QueuedMessage): D1PreparedStatement {
  return insertRow(db, "outbound_messages", {
    id: message.id,
    created_at: message.at,
    person_id: message.personId,
    kind: message.kind,
    subject_kind: message.subject.kind,
    subject_id: message.subject.id,
    state: "queued",
    queued_at: message.at,
  });
}

/**
 * queueMessage, written only while its record has no message of its kind, written since `since` where given, in one
 * statement, so two writers at once, or one asked again after a write that failed, write it once.
 */
export function queueMessageOnce(
  db: D1Database,
  message: QueuedMessage,
  since: string | null = null,
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, 'queued', ?2
       WHERE NOT EXISTS (
         SELECT 1 FROM outbound_messages WHERE subject_id = ?6 AND kind = ?4 AND (?7 IS NULL OR created_at >= ?7)
       )`,
    )
    .bind(message.id, message.at, message.personId, message.kind, message.subject.kind, message.subject.id, since);
}

/** queueMessage, written only where `condition` holds, SQL in which ?2 is when and ?3 the person; it answers its ID then. */
export const queueMessageWhere = (db: D1Database, message: QueuedMessage, condition: string): D1PreparedStatement =>
  db
    .prepare(
      `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, 'queued', ?2 WHERE ${condition} RETURNING id`,
    )
    .bind(message.id, message.at, message.personId, message.kind, message.subject.kind, message.subject.id);

/**
 * The notice of a recall to each client who wears a piece of its lot (recall_pieces), one each however many they wear,
 * none to one erased: written in the batch that recalls the lot, so it is never recalled with nobody told. It answers
 * their IDs.
 */
export const queueRecallNotices = (db: D1Database, recallId: string, at: string): D1PreparedStatement =>
  db
    .prepare(
      `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at)
       SELECT ${UUID}, ?2, worn.person_id, 'recall_notice', 'recall', ?1, 'queued', ?2
       FROM (SELECT DISTINCT p.person_id FROM recall_pieces rp JOIN pieces p ON p.id = rp.piece_id
               JOIN people pe ON pe.id = p.person_id
             WHERE rp.recall_id = ?1 AND pe.erased_at IS NULL) worn
       RETURNING id`,
    )
    .bind(recallId, at);

/** A cohort send's message: the send it is about, and its turn in the paced line (./paced-line.ts). */
export interface CohortMessage {
  readonly id: string;
  readonly sendId: string;
  readonly dueAt: string;
}

/**
 * The messages of the cohort sends its batch has just written (src/domain/analytics/cohort-sends.ts): each written only
 * while its send's row is there, so a send its batch left unwritten has no message, and once.
 */
export function queueCohortMessages(
  db: D1Database,
  messages: readonly CohortMessage[],
  at: string,
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at, due_at)
       SELECT json_each.value ->> '$.id', ?2, subject.person_id, 'cohort_message', 'cohort_send', subject.id, 'queued', ?2,
         json_each.value ->> '$.dueAt'
       FROM json_each(?1) JOIN cohort_sends subject ON subject.id = json_each.value ->> '$.sendId'
       WHERE NOT EXISTS (SELECT 1 FROM outbound_messages o
         WHERE o.subject_id = subject.id AND o.kind = 'cohort_message')`,
    )
    .bind(JSON.stringify(messages), at);
}

/** A message a flow's run sends: the step it is of, and what it is about. */
export interface FlowMessage extends Pick<QueuedMessage, "id" | "kind" | "subject"> {
  readonly runId: string;
  readonly step: string;
}

/**
 * The messages of the steps their batch has just settled (src/domain/flows/runs.ts), to whomever each run is now about:
 * each written only where the step's row names it, so one another pass settled first has none here. It answers their IDs.
 */
export const queueFlowMessages = (db: D1Database, messages: readonly FlowMessage[], at: string): D1PreparedStatement =>
  db
    .prepare(
      `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at,
         flow_run_id, flow_step)
       SELECT d.made_id, ?2, r.person_id, m.value ->> '$.kind', m.value ->> '$.subject.kind', m.value ->> '$.subject.id',
         'queued', ?2, d.run_id, d.step
       FROM json_each(?1) m JOIN flow_steps_done d ON d.run_id = m.value ->> '$.runId' AND d.step = m.value ->> '$.step'
         JOIN flow_runs r ON r.id = d.run_id
       WHERE d.made_id = m.value ->> '$.id'
       ON CONFLICT DO NOTHING RETURNING id`,
    )
    .bind(JSON.stringify(messages), at);

/** Each message of a person's runs made to name none, so that the runs may be deleted after it. */
export const letGoOfRuns = (db: D1Database, personId: string): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE outbound_messages SET flow_run_id = NULL, flow_step = NULL
       WHERE flow_run_id IN (SELECT id FROM flow_runs WHERE person_id = ?1)`,
    )
    .bind(personId);

/**
 * Messages sent before `before`, the oldest first, at most `limit` of them, deleted, unless a no-show or a move holds
 * one as its evidence, or a closed "Message not delivered" task names it, so erasing the client still finds Care's
 * words on it (src/policy/retention.ts).
 */
export function expiredMessagesStatement(db: D1Database, before: string, limit: number): D1PreparedStatement {
  return db
    .prepare(
      `DELETE FROM outbound_messages WHERE id IN (
         SELECT m.id FROM outbound_messages m INDEXED BY outbound_messages_by_created WHERE m.created_at < ?1
           AND NOT EXISTS (SELECT 1 FROM no_show_cases n WHERE n.message_id = m.id)
           AND NOT EXISTS (SELECT 1 FROM dispatch_moves d WHERE d.message_id = m.id)
           AND NOT EXISTS (SELECT 1 FROM task_closures c
                            WHERE c.task_group = 'message_undelivered' AND c.subject_id = m.id)
         ORDER BY m.created_at LIMIT ?2)`,
    )
    .bind(before, limit);
}

/** The messages of the runs `runs` selects, bound to `values`, left with no run, so that the runs can be deleted. */
export function leaveRunsStatement(db: D1Database, runs: string, values: readonly unknown[]): D1PreparedStatement {
  return db
    .prepare(`UPDATE outbound_messages SET flow_run_id = NULL, flow_step = NULL WHERE flow_run_id IN (${runs})`)
    .bind(...values);
}
