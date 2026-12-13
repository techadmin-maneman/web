// Care's "Not a client" beside a chat (docs/decisions/0396-whoever-writes-is-a-lead.md): whoever wrote is no client to
// be. Their lead and their Care person go, and their chat closes; pressed again, all of it comes back. Only while
// writing to us is all they have done (../clients/not-a-client.ts). Audited.

import { hasNumber } from "../../lib/has-number.ts";
import { writeWithChatTouch } from "../attribution/chat-touch.ts";
import {
  aLeadAgain,
  isNotAClient,
  markableSql,
  notAClientSql,
  notAClientStatements,
  onlyWroteSql,
} from "../clients/not-a-client.ts";
import { auditStatementWhen, type AuditActor } from "../platform/audit.ts";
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

/** The entry, for a batch that marks them or takes the mark back after it: written only where that will. */
const audited = (db: D1Database, marking: Marking, personId: string): D1PreparedStatement =>
  auditStatementWhen(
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
    {
      sql: `EXISTS (SELECT 1 FROM people p WHERE p.id = ?10 AND ${marking.marked ? markableSql("p") : notAClientSql("p")})`,
      binds: [personId],
    },
  );

/**
 * The mark, and what goes with it: the lead they were made, their Care person, and the chat, closed if it was not.
 * Nothing of it where they did more, or were marked, since they were read. Whether they are marked now.
 */
async function mark(db: D1Database, marking: Marking, writer: Writer): Promise<boolean> {
  const at = marking.now.toISOString();
  await db.batch([
    audited(db, marking, writer.id),
    db
      .prepare(
        `UPDATE conversations SET state = 'closed', closed_at = ?2, closed_by = ?3, close_reason = 'other', updated_at = ?2
         WHERE id = ?1 AND state <> 'closed'
           AND EXISTS (SELECT 1 FROM people p WHERE p.id = conversations.person_id AND ${markableSql("p")})`,
      )
      .bind(marking.conversationId, at, marking.actor.id),
    ...notAClientStatements(db, { personId: writer.id, by: marking.actor.id, at }),
  ]);
  return isNotAClient(db, writer.id);
}

/**
 * The mark taken back: their lead again, from when they first wrote, a Care person, and the chat as it stood where the
 * mark closed it. The lead is written for someone marked, so where someone else took the mark back since they were read,
 * the whole batch fails and theirs stands.
 */
async function unmark(db: D1Database, marking: Marking, writer: Writer): Promise<void> {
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
  try {
    await writeWithChatTouch(
      db,
      [
        reopened,
        ...whatsappLeadStatements(db, lead, notAClientSql),
        audited(db, marking, writer.id),
        aLeadAgain(db, writer.id),
        carePersonStatement(db, writer.id, marking.now),
      ],
      { leadId: lead.id, personId: writer.id, mobileE164: writer.mobile_e164, wroteAt: lead.wroteAt },
      marking.now,
    );
  } catch (error) {
    if (await isNotAClient(db, writer.id)) throw error;
  }
}

/** Marks the chat's writer not a client, or takes the mark back; "did_more" where writing is not all they have done. */
export async function markNotAClient(db: D1Database, marking: Marking): Promise<"done" | "not_found" | "did_more"> {
  const writer = await writerOf(db, marking.conversationId);
  if (writer === null || !hasNumber(writer.mobile_e164)) return "not_found";
  if (writer.only_wrote !== 1) return "did_more";
  if ((writer.marked === 1) === marking.marked) return "done";
  if (marking.marked) return (await mark(db, marking, writer)) ? "done" : "did_more";
  await unmark(db, marking, writer);
  return "done";
}
