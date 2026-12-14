// A client's message filed in their chat (docs/decisions/0129-the-care-inbox.md), from WhatsApp, Instagram or the app: the
// chat opened or reopened, once however often the message is reported. The list of chats is ./inbox.ts.

import type { ChatPress } from "../../config/whatsapp-menu.ts";
import { giveCarePerson } from "./care-people.ts";
import { chatTakes, FROM_APP, pressLeaves } from "./chat-opened.ts";
import { photoComes } from "./chat-photos.ts";

/** A message a client wrote to our number, as the bridge or MSG91 reports it, or their words from the app. */
export interface Inbound {
  readonly mobileE164: string;
  readonly text: string;
  /** WhatsApp's ID for it: a message reported twice is filed once. */
  readonly providerMessageId: string | null;
  readonly at: Date;
  /** Written in the app, not on WhatsApp: Care's reply clock runs from it, WhatsApp's reply window does not. */
  readonly fromApp?: true;
  /** The button they pressed, one of the WhatsApp menu's (docs/decisions/0375-the-whatsapp-menu.md) or Answer here; left out for words. */
  readonly press?: ChatPress | null;
  /** A photograph they sent, by the ID it is kept under and where the provider holds it; left out for none. */
  readonly photo?: { readonly id: string; readonly url: string } | null;
}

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
  const { mobileE164, press = null, photo = null } = inbound;
  const messageId = crypto.randomUUID();
  const [, message] = await db.batch([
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
