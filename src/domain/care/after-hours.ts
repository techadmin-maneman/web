// The answer to a message sent outside Customer Care's hours (docs/decisions/0133-the-after-hours-reply.md): once
// each night a chat is written in, our number says when Care are back and when they will reply. It is kept in the chat
// as automatic, and never counts as Care answering: the chat still waits on us, and its reply clock still runs.

import { renderMessage } from "../../config/message-templates.ts";
import type { MessagingSettings } from "../../config/settings.ts";
import { AFTER_HOURS_HINDI, type ChatLanguage, type NamedMessage } from "../../config/whatsapp-menu.ts";
import { indiaTime } from "../../lib/india-time.ts";
import { timeOfDay } from "../../lib/time-range.ts";
import { careIsOn, clockOf, lastClosed, type CareHours } from "../../policy/care-hours.ts";
import { isMessageHeldBack } from "../../policy/staging-test-records.ts";
import { hindiAfterHours } from "../../policy/whatsapp-menu.ts";
import type { MessagingProvider, SendResult } from "../../providers/messaging/index.ts";
import { messageWording } from "../words/message-wording.ts";

/** The author an automatic reply is kept under, which no member of staff can be. */
export const AUTO_REPLY = "auto";

const TEMPLATE = "care_after_hours_v1";

/** "9 am", "9:30 am", "12 noon", as the message says a time. */
const timeWords = (minute: number): string => timeOfDay(clockOf(minute));

/** Whether Care, off at `at`, are back later the same day. */
function opensToday(at: Date, hours: CareHours): boolean {
  const [hour = 0, minute = 0] = indiaTime(at).split(":").map(Number);
  return hour * 60 + minute < hours.opens;
}

/** When Care are back, as the message says it: "9 am tomorrow", or "9 am" before they open on the same day. */
const backWords = (at: Date, hours: CareHours): string =>
  opensToday(at, hours) ? timeWords(hours.opens) : `${timeWords(hours.opens)} tomorrow`;

/** The answer's words, in the language they chose from the WhatsApp menu; English where they chose none. */
async function answerWords(
  db: D1Database,
  { at, hours, language }: { readonly at: Date; readonly hours: CareHours; readonly language?: ChatLanguage | null },
): Promise<string> {
  if (language === "hi") {
    const { back, answered } = hindiAfterHours(hours, opensToday(at, hours));
    return AFTER_HOURS_HINDI.replace("{back}", back).replace("{answered}", answered);
  }
  const wording = await messageWording(db, TEMPLATE, false);
  return renderMessage(TEMPLATE, [backWords(at, hours), timeWords(hours.answered_by)], wording?.text) ?? "";
}

/** Keeps an automatic message of ours in its chat, sent or failed with why; `menu` names it, where it is the menu's. */
export async function keepAutoReply(
  db: D1Database,
  kept: {
    readonly conversationId: string;
    readonly text: string;
    readonly result: SendResult;
    readonly at: Date;
    readonly menu?: NamedMessage;
    /** The words on its buttons. */
    readonly buttons?: readonly string[];
  },
): Promise<void> {
  const { conversationId, text, result } = kept;
  const { buttons = [] } = kept;
  const sentAt = kept.at.toISOString();
  await db.batch([
    db
      .prepare(
        `INSERT INTO chat_messages (id, conversation_id, direction, author, text, provider_message_id, sent_at,
           created_at, delivery, failure, menu, buttons)
         VALUES (?1, ?2, 'out', ?3, ?4, ?5, ?6, ?6, ?7, ?8, ?9, ?10)`,
      )
      .bind(
        crypto.randomUUID(),
        conversationId,
        AUTO_REPLY,
        text,
        result.ok ? result.providerMessageId : null,
        sentAt,
        result.ok ? "sent" : "failed",
        result.ok ? null : result.detail.slice(0, 200),
        kept.menu ?? null,
        buttons.length === 0 ? null : JSON.stringify(buttons),
      ),
    db
      .prepare("UPDATE conversations SET last_message_at = MAX(last_message_at, ?2) WHERE id = ?1")
      .bind(conversationId, sentAt),
  ]);
}

/**
 * Answers a message written at `at` from `mobileE164`, where Care are off and the chat has had no answer since they
 * last closed. Nothing where the provider sends no free text, the chat is not ours, messaging is off, or the reply,
 * being automatic, is one the allowlist holds back like every other automatic message.
 */
export async function answerAfterHours(
  db: D1Database,
  messaging: MessagingProvider,
  settings: MessagingSettings,
  written: {
    readonly mobileE164: string;
    readonly at: Date;
    readonly hours: CareHours;
    readonly language?: ChatLanguage | null;
  },
): Promise<"sent" | "failed" | "none"> {
  const { mobileE164, at, hours } = written;
  if (careIsOn(at, hours) || messaging.reply === undefined || !settings.enabled) return "none";
  const thread = await db
    .prepare(
      `SELECT c.id, (SELECT MAX(m.sent_at) FROM chat_messages m WHERE m.conversation_id = c.id AND m.author = ?2
            AND m.menu IS NULL) AS last_answered, COALESCE(p.test_record, 0) AS test_record
       FROM conversations c LEFT JOIN people p ON p.id = c.person_id WHERE c.mobile_e164 = ?1`,
    )
    .bind(mobileE164, AUTO_REPLY)
    .first<{ id: string; last_answered: string | null; test_record: number }>();
  if (thread === null || (thread.last_answered ?? "") >= lastClosed(at, hours).toISOString()) return "none";
  if (isMessageHeldBack(settings, { automatic: true, testRecord: thread.test_record === 1, mobileE164 })) return "none";
  const text = await answerWords(db, written);
  const result = await messaging.reply(mobileE164, text);
  await keepAutoReply(db, { conversationId: thread.id, text, result, at });
  return result.ok ? "sent" : "failed";
}
