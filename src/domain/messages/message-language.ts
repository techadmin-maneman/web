// The language a WhatsApp message goes in (docs/decisions/0377-messages-in-hindi.md): Hindi for someone who chose it from
// the menu, and English for everyone else.

import type { ChatLanguage } from "../../config/whatsapp-menu.ts";
import { hindiParams, type HindiParams } from "../../policy/hindi-messages.ts";
import { numbersOfSql } from "../../lib/second-numbers.ts";

/** Whether they chose Hindi, in the chat they last wrote in. */
export async function readsHindi(db: D1Database, personId: string): Promise<boolean> {
  const chose = await db
    .prepare(
      `SELECT 1 FROM people p
       WHERE p.id = ?1
         AND (SELECT c.language FROM conversations c WHERE c.mobile_e164 IN ${numbersOfSql("p.id")} AND c.language IS NOT NULL
                ORDER BY c.last_inbound_at DESC LIMIT 1) = 'hi'`,
    )
    .bind(personId)
    .first();
  return chose !== null;
}

/** A message in the language its person reads, where WhatsApp has approved its template in that language. */
export async function inTheirLanguage<Message extends { readonly params: string[]; readonly hindi?: HindiParams }>(
  db: D1Database,
  personId: string,
  message: Message,
  hindiApproved: boolean,
): Promise<Message & { readonly language: ChatLanguage }> {
  const inHindi = message.hindi !== undefined && hindiApproved && (await readsHindi(db, personId));
  return inHindi ? { ...message, params: hindiParams(message), language: "hi" } : { ...message, language: "en" };
}
