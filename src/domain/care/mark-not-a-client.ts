// Care's "Not a client" beside a chat (docs/decisions/0396-whoever-writes-is-a-lead.md): whoever wrote is no client to
// be. Their lead and their Care person go, and their chat closes; pressed again, all of it comes back. Only while
// writing to us is all they have done (../clients/not-a-client.ts). Audited.

import { hasNumber } from "../../lib/mobile.ts";
import { writeWithChatTouch } from "../attribution/chat-touch.ts";
import { aLeadAgain, notAClientSql, notAClientStatements, onlyWroteSql } from "../clients/not-a-client.ts";
import { auditStatement, type AuditActor } from "../platform/audit.ts";
import { carePersonStatement } from "./care-people.ts";
import { whatsappLeadStatements } from "./leads-from-chats.ts";
import { lastReplyAt } from "./waiting-chats.ts";

interface Marking {
  readonly conversationId: string;
  /** False takes the mark back. */
  readonly marked: boolean;
  readonly actor: AuditActor;
  readonly requestId: string;
  readonly now: Date;
}

interface Writer {
  readonly id: string;
  readonly created_at: string;
  readonly mobile_e164: string;
  readonly marked: number;
  readonly only_wrote: number;
}

const writerOf = (db: D1Database, conversationId: string): Promise<Writer | null> =>
  db
    .prepare(
      `SELECT p.id, p.created_at, p.mobile_e164, ${notAClientSql("p")} AS marked, ${onlyWroteSql("p")} AS only_wrote
       FROM conversations c JOIN people p ON p.id = c.person_id WHERE c.id = ?1`,
    )
    .bind(conversationId)
    .first<Writer>();

const audited = (db: D1Database, marking: Marking, personId: string): D1PreparedStatement =>
  auditStatement(
    db,
    {
      surface: "ops",
      actor: marking.actor,
      action: marking.marked ? "chat.not_a_client" : "chat.a_lead_again",
      subject: { kind: "conversation", id: marking.conversationId },
      requestId: marking.requestId,
      detail: { person: personId },
    },
    marking.now,
  );

/** The mark, and what goes with it: the lead they were made, their Care person, and the chat, closed if it was not. */
function mark(db: D1Database, marking: Marking, writer: Writer): Promise<unknown> {
  const at = marking.now.toISOString();
  return db.batch([
    ...notAClientStatements(db, { personId: writer.id, by: marking.actor.id, at }),
    db
      .prepare(
        `UPDATE conversations SET state = 'closed', closed_at = ?2, closed_by = ?3, close_reason = 'other', updated_at = ?2
         WHERE id = ?1 AND state <> 'closed'`,
      )
      .bind(marking.conversationId, at, marking.actor.id),
    audited(db, marking, writer.id),
  ]);
}

/**
 * The mark taken back: their lead again, from when they first wrote, a Care person, and the chat as it stood where the
 * mark closed it.
 */
function unmark(db: D1Database, marking: Marking, writer: Writer): Promise<void> {
  const lead = {
    id: crypto.randomUUID(),
    personId: writer.id,
    wroteAt: new Date(writer.created_at),
    requestId: marking.requestId,
  };
  const reopened = db
    .prepare(
      `UPDATE conversations AS c SET closed_at = NULL, closed_by = NULL, close_reason = NULL, updated_at = ?2,
         state = CASE WHEN ${lastReplyAt("c")} >= c.last_inbound_at THEN 'waiting' ELSE 'open' END
       WHERE c.id = ?1 AND c.state = 'closed' AND c.last_inbound_at IS NOT NULL
         AND c.closed_at = (SELECT not_client_at FROM people WHERE id = c.person_id)`,
    )
    .bind(marking.conversationId, marking.now.toISOString());
  return writeWithChatTouch(
    db,
    [
      reopened,
      aLeadAgain(db, writer.id),
      ...whatsappLeadStatements(db, lead),
      carePersonStatement(db, writer.id, marking.now),
      audited(db, marking, writer.id),
    ],
    { leadId: lead.id, personId: writer.id, mobileE164: writer.mobile_e164, wroteAt: lead.wroteAt },
    marking.now,
  );
}

/** Marks the chat's writer not a client, or takes the mark back; "did_more" where writing is not all they have done. */
export async function markNotAClient(db: D1Database, marking: Marking): Promise<"done" | "not_found" | "did_more"> {
  const writer = await writerOf(db, marking.conversationId);
  if (writer === null || !hasNumber(writer.mobile_e164)) return "not_found";
  if (writer.only_wrote !== 1) return "did_more";
  if ((writer.marked === 1) !== marking.marked) await (marking.marked ? mark : unmark)(db, marking, writer);
  return "done";
}
