// New words going out that WhatsApp no longer has (docs/decisions/0442-new-wording-goes-to-whatsapp.md), told as a
// message is sent or in its report after: they end, so both languages go back to the words before (./wordings.ts), and a
// message refused for them goes once more, in those.

import type { ChatLanguage } from "../../config/whatsapp-menu.ts";
import { DAY_MS } from "../../lib/durations.ts";
import type { Logger } from "../../log.ts";
import { refusalError, templateGoneBy, type TemplateGone } from "../../policy/message-refusals.ts";

interface Gone {
  /** The name WhatsApp knew the words by. */
  readonly name: string;
  /** The language it was asked for; null where a report does not say, so both end. */
  readonly language: ChatLanguage | null;
  readonly reason: TemplateGone;
}

/** Ends words WhatsApp had passed, as its own answer to them would: the words before go out from now. */
export async function endWording(db: D1Database, { name, language, reason }: Gone, log?: Logger): Promise<void> {
  const ended = await db
    .prepare(
      `UPDATE message_wording_texts SET status = 'refused', reason = ?3
       WHERE wording_id IN (SELECT id FROM message_wordings WHERE name = ?1 OR sent_as = ?1) AND (?2 IS NULL OR language = ?2)
         AND status = 'passed'`,
    )
    .bind(name, language, reason)
    .run();
  if (ended.meta.changes > 0) log?.warn("message_words_gone", { template: name, language, reason });
}

/**
 * A message sent and not delivered, whose new words WhatsApp reports gone: those words end, and the message waits to be
 * sent again, its ID given back. Null where it was refused for anything else, or went over a day ago.
 */
export async function putBackWithoutWords(
  db: D1Database,
  refusal: { readonly providerMessageId: string; readonly code: string | null },
  { now, log }: { readonly now: Date; readonly log?: Logger | undefined },
): Promise<string | null> {
  const reason = templateGoneBy(refusal.code);
  if (reason === null) return null;
  const { providerMessageId, code } = refusal;
  const undelivered = "provider_message_id = ?1 AND state = 'sent' AND delivered_at IS NULL";
  const name = await db
    .prepare(
      `SELECT template_version FROM outbound_messages
       WHERE ${undelivered} AND template_version IN (SELECT name FROM message_wordings)`,
    )
    .bind(providerMessageId)
    .first<string>("template_version");
  if (name === null) return null;
  await endWording(db, { name, language: null, reason }, log);
  // Its template's name stays on it: the send tells by that it went once before.
  return db
    .prepare(
      `UPDATE outbound_messages SET state = 'queued', attempts = 0, sending_at = NULL, queued_at = ?2, last_error = ?3,
         provider_message_id = NULL, sent_at = NULL, text = NULL, buttons = NULL
       WHERE ${undelivered} AND sent_at > ?4
       RETURNING id`,
    )
    .bind(providerMessageId, now.toISOString(), refusalError(code), new Date(now.getTime() - DAY_MS).toISOString())
    .first<string>("id");
}
