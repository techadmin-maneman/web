// A client's message filed in their chat (docs/decisions/0129-the-care-inbox.md), from WhatsApp, Instagram or the app: the
// chat opened or reopened, once however often the message is reported. The list of chats is ./inbox.ts.

import type { ChatPress } from "../../config/whatsapp-menu.ts";
import { IN_INSTAGRAM } from "../../policy/instagram.ts";
import { giveCarePerson } from "./care-people.ts";
import { chatLeavesNumber, chatTakes, FROM_APP, pressLeaves } from "./chat-opened.ts";
import { photoComes } from "./chat-photos.ts";
import { ourReply } from "./waiting-chats.ts";

/** A message a client wrote to our number, as the bridge or MSG91 reports it, or their words from the app. */
export interface Inbound {
  readonly mobileE164: string;
  readonly text: string;
  /** WhatsApp's ID for it: a message reported twice is filed once. */
  readonly providerMessageId: string | null;
  readonly at: Date;
  /**
   * When it is filed, where its provider gives it late, as Instagram's are read each minute: a reply of ours that went
   * after it was sent, and before this, answered nothing of it. Left out where it is given as it is sent.
   */
  readonly filedAt?: Date;
  /** Written in the app, not on WhatsApp: Care's reply clock runs from it, WhatsApp's reply window does not. */
  readonly fromApp?: true;
  /** The button they pressed, one of the WhatsApp menu's (docs/decisions/0375-the-whatsapp-menu.md) or Answer here; left out for words. */
  readonly press?: ChatPress | null;
  /** A photograph they sent, by the ID it is kept under and where the provider holds it; left out for none. */
  readonly photo?: { readonly id: string; readonly url: string } | null;
}

/**
 * The chat waits on us from when the message `messageId` was filed, where a reply went from the console after it was sent:
 * nobody had seen it. One given in Instagram's own app had, so it answers what came before it. A reply that went while
 * the read was under way is dated after `filedAt`, the run's start, and answered it no more than the others.
 */
const unseenUntilNow = (
  db: D1Database,
  filed: { readonly mobileE164: string; readonly messageId: string; readonly at: string; readonly filedAt: string },
): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE conversations AS c SET last_inbound_at = MAX(?4, strftime('%Y-%m-%dT%H:%M:%fZ',
         (SELECT MAX(m.sent_at) FROM chat_messages m WHERE ${ourReply("c")} AND m.author <> '${IN_INSTAGRAM}'),
         '+0.001 seconds'))
       WHERE c.mobile_e164 = ?1 AND EXISTS (SELECT 1 FROM chat_messages filed WHERE filed.id = ?2)
         AND EXISTS (SELECT 1 FROM chat_messages m WHERE m.conversation_id = c.id AND m.sent_at >= ?3
           AND ${ourReply("c")} AND m.author <> '${IN_INSTAGRAM}')`,
    )
    .bind(filed.mobileE164, filed.messageId, filed.at, filed.filedAt);

/** Whether a message is in its thread already. */
const isFiled = async (db: D1Database, providerMessageId: string | null): Promise<boolean> =>
  providerMessageId !== null &&
  (await db.prepare("SELECT 1 FROM chat_messages WHERE provider_message_id = ?1").bind(providerMessageId).first()) !==
    null;

/**
 * Files a client's message in their thread, opening the thread or reopening it; once, however often it is reported.
 * A client with no Care person yet is given one (./care-people.ts). False for a message filed before: a report sent
 * again, or replayed, which nothing should act on twice.
 */
export async function fileInbound(db: D1Database, inbound: Inbound): Promise<boolean> {
  if (await isFiled(db, inbound.providerMessageId)) return false;
  const at = inbound.at.toISOString();
  const { mobileE164, press = null, photo = null, filedAt } = inbound;
  const messageId = crypto.randomUUID();
  const [, , message] = await db.batch([
    chatLeavesNumber(db, mobileE164, at),
    chatTakes(db, mobileE164, at, press),
    db
      .prepare(
        `INSERT INTO chat_messages (id, conversation_id, direction, author, text, provider_message_id, sent_at,
           created_at, menu)
         SELECT ?1, id, 'in', ?6, ?3, ?4, ?5, ?5, ?7 FROM conversations WHERE mobile_e164 = ?2
         ON CONFLICT DO NOTHING`,
      )
      .bind(
        messageId,
        mobileE164,
        inbound.text,
        inbound.providerMessageId,
        at,
        inbound.fromApp === true ? FROM_APP : "client",
        press,
      ),
    ...(filedAt === undefined
      ? []
      : [unseenUntilNow(db, { mobileE164, messageId, at, filedAt: filedAt.toISOString() })]),
    ...(press === null ? [] : [pressLeaves(db, { mobileE164, press, messageId, at })]),
    ...(photo === null ? [] : [photoComes(db, { ...photo, messageId, at })]),
  ]);
  const filed = await db
    .prepare("SELECT person_id FROM conversations WHERE mobile_e164 = ?1")
    .bind(mobileE164)
    .first<{ person_id: string | null }>();
  if (filed !== null && filed.person_id !== null) await giveCarePerson(db, filed.person_id, inbound.at);
  return message?.meta.changes === 1;
}
