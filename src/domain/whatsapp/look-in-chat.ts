// A look asked for in our form inside WhatsApp (docs/decisions/0379-the-try-on-inside-whatsapp.md), in the same chat: the look
// itself, with Book and Talk to us beneath it, or why there is none.

import type { LookFault } from "../../config/look-form.ts";
import type { PresetId } from "../../config/presets.ts";
import type { Settings } from "../../config/settings.ts";
import type { ChatLanguage } from "../../config/whatsapp-menu.ts";
import { DAY_MS } from "../../lib/durations.ts";
import type { Logger } from "../../log.ts";
import { failedWords, resultWords } from "../../policy/look-words.ts";
import { isMessageHeldBack } from "../../policy/staging-test-records.ts";
import type { ButtonsMessage, MessagingProvider } from "../../providers/messaging/index.ts";
import { keepAutoReply } from "../care/after-hours.ts";
import { buttonWords } from "../care/automatic-messages.ts";
import { wroteSince } from "../care/chat-opened.ts";
import { isOutOfTries } from "../try-on/daily-tries.ts";
import { numbersOfSql } from "../../lib/second-numbers.ts";

/**
 * What the chat is sent with the look. Null for a look asked for on the site, or where they last wrote more than a day
 * ago, when WhatsApp takes a template alone.
 */
export async function lookInChat(
  db: D1Database,
  jobId: string,
  now: Date,
): Promise<Pick<ButtonsMessage, "text" | "buttons"> | null> {
  const asked = await db
    .prepare(
      `SELECT j.preset, j.whatsapp_language AS language
       FROM tryon_jobs j JOIN conversations c ON c.mobile_e164 IN ${numbersOfSql("j.person_id")}
       WHERE j.id = ?1 AND j.whatsapp_language IS NOT NULL AND ${wroteSince("c", "?2")}
       ORDER BY c.last_inbound_at DESC LIMIT 1`,
    )
    .bind(jobId, new Date(now.getTime() - DAY_MS).toISOString())
    .first<{ preset: PresetId; language: ChatLanguage }>();
  if (asked === null) return null;
  const { text, replies } = resultWords(asked.preset, asked.language);
  return { text, buttons: { kind: "replies", replies } };
}

/** Says in the chat why a look asked for there was not made, and keeps it in the chat; nothing for one from the site. */
export async function tellLookFailed(
  context: {
    readonly db: D1Database;
    readonly messaging: MessagingProvider;
    readonly settings: Settings;
    readonly log: Logger;
    readonly now: Date;
  },
  jobId: string,
): Promise<void> {
  const { db, messaging, settings, log, now } = context;
  if (messaging.buttons === undefined || !settings.messaging.enabled) return;
  const failed = await db
    .prepare(
      `SELECT j.whatsapp_language AS language, COALESCE(j.failure_reason, j.failure_code) AS fault, c.mobile_e164,
         p.test_record, c.id AS conversation_id
       FROM tryon_jobs j JOIN people p ON p.id = j.person_id JOIN conversations c ON c.mobile_e164 IN ${numbersOfSql("p.id")}
       WHERE j.id = ?1 AND j.state = 'failed' AND j.whatsapp_language IS NOT NULL AND p.erased_at IS NULL
       ORDER BY c.last_inbound_at DESC LIMIT 1`,
    )
    .bind(jobId)
    .first<{
      language: ChatLanguage;
      fault: LookFault;
      mobile_e164: string;
      test_record: number;
      conversation_id: string;
    }>();
  if (failed === null) return;
  const to = { testRecord: failed.test_record === 1, mobileE164: failed.mobile_e164 };
  if (isMessageHeldBack(settings.messaging, { automatic: false, ...to })) return;
  const outOfTries = await isOutOfTries(db, failed.mobile_e164, { now, settings });
  const { text, replies } = failedWords(failed.fault, failed.language, outOfTries);
  const message = { text, buttons: { kind: "replies", replies } } as const;
  const result = await messaging.buttons(failed.mobile_e164, message);
  if (!result.ok) log.warn("look_failure_untold", { job_id: jobId, detail: result.detail });
  await keepAutoReply(db, {
    conversationId: failed.conversation_id,
    text,
    result,
    at: now,
    menu: "look",
    buttons: buttonWords(message),
  });
}
