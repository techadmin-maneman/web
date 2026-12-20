// A message queued to a person: the row the messaging consumer sends from, about the record it names.

import type { MessageKind } from "../../config/message-kinds.ts";
import { insertRow } from "../../lib/sql.ts";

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
