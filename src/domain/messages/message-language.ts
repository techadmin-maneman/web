// The language a WhatsApp message goes in (docs/decisions/0377-messages-in-hindi.md): Hindi for someone who chose it from
// the menu, up to the end of their consultation, and English for everyone else.

import { HINDI_APPROVED } from "../../config/hindi-templates.ts";
import type { TemplateName } from "../../config/message-templates.ts";
import type { ChatLanguage } from "../../config/whatsapp-menu.ts";
import { hindiParams, type HindiParams } from "../../policy/hindi-messages.ts";
import { numbersOfSql } from "../../lib/second-numbers.ts";

/** Whether they chose Hindi, in the chat they last wrote in, and no visit of theirs is past the consultation: a fit, or what follows one. */
async function readsHindi(db: D1Database, personId: string): Promise<boolean> {
  const chose = await db
    .prepare(
      `SELECT 1 FROM people p
       WHERE p.id = ?1
         AND (SELECT c.language FROM conversations c WHERE c.mobile_e164 IN ${numbersOfSql("p.id")} AND c.language IS NOT NULL
                ORDER BY c.last_inbound_at DESC LIMIT 1) = 'hi'
         AND NOT EXISTS (
           SELECT 1 FROM appointments a WHERE a.person_id = p.id AND a.deleted_at IS NULL AND a.status <> 'cancelled'
             AND (a.one_visit = 'fitted' OR (a.type <> 'consultation' AND a.one_visit IS NULL)))`,
    )
    .bind(personId)
    .first();
  return chose !== null;
}

/** A message in the language its person reads, where WhatsApp has approved it in that language. */
export async function inTheirLanguage<
  Message extends { readonly template: TemplateName; readonly params: string[]; readonly hindi?: HindiParams },
>(db: D1Database, personId: string, message: Message): Promise<Message & { readonly language: ChatLanguage }> {
  const inHindi =
    message.hindi !== undefined && HINDI_APPROVED.has(message.template) && (await readsHindi(db, personId));
  return inHindi ? { ...message, params: hindiParams(message), language: "hi" } : { ...message, language: "en" };
}
