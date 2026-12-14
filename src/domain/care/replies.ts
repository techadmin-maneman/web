// Answering in the Care inbox (docs/decisions/0130-replies-from-the-care-inbox.md): a reply in the team's own words,
// sent from our number and kept in the thread whether it went or not; a note only staff see; and a thread closed
// with what it was about. Each is audited by the thread's ID, never its words.

import type { MessagingSettings } from "../../config/settings.ts";
import { isMessageHeldBack } from "../../policy/staging-test-records.ts";
import type { MessagingProvider, SendResult } from "../../providers/messaging/index.ts";
import { auditStatement, type AuditActor } from "../platform/audit.ts";
import { hasNumber } from "../../lib/has-number.ts";
import { photoWords } from "../../policy/chat-photos.ts";
import type { ProblemCategory } from "../../policy/problems.ts";
import { FROM_APP } from "./chat-opened.ts";
import { takePhoto } from "./chat-photos.ts";
import { openReportsOf } from "./issue-log.ts";
import { personOfNumberSql } from "../../lib/second-numbers.ts";

/** What a chat was about, as Care close it. */
export const CLOSE_REASONS = [
  "booking",
  "move_or_cancel",
  "fit_problem",
  "aftercare",
  "billing",
  "sign_in",
  "try_on",
  "data_request",
  "other",
] as const;
export type CloseReason = (typeof CLOSE_REASONS)[number];

/** The closure reason Care's close opens on, for a chat whose latest report still open is of each category. */
export const CLOSE_REASON_OF: Readonly<Record<ProblemCategory, CloseReason>> = {
  fit_guarantee: "fit_problem",
  edges_lifting: "fit_problem",
  itching: "aftercare",
  colour: "aftercare",
  shedding: "aftercare",
  fit_comfort: "fit_problem",
  visit: "booking",
  payment: "billing",
  other: "other",
};

interface Change {
  readonly conversationId: string;
  readonly actor: AuditActor;
  readonly requestId: string;
  readonly now: Date;
}

interface Recipient {
  readonly to: string;
  readonly testRecord: boolean;
  /** When the client last wrote on WhatsApp, which its window runs from; null where they never have. */
  readonly lastOnWhatsApp: string | null;
}

/** The thread's number, whether its client is a test record and when they last wrote, or why nothing can be sent. */
async function numberOf(db: D1Database, conversationId: string): Promise<Recipient | "not_found" | "erased"> {
  const row = await db
    .prepare(
      `SELECT c.mobile_e164, COALESCE(p.test_record, 0) AS test_record,
         -- Their words from the app count for Care's reply clock, never for WhatsApp's window.
         (SELECT MAX(m.sent_at) FROM chat_messages m WHERE m.conversation_id = c.id AND m.direction = 'in'
            AND m.author <> ?2) AS last_on_whatsapp
       FROM conversations c LEFT JOIN people p ON p.id = c.person_id WHERE c.id = ?1`,
    )
    .bind(conversationId, FROM_APP)
    .first<{ mobile_e164: string; test_record: number; last_on_whatsapp: string | null }>();
  if (row === null) return "not_found";
  if (!hasNumber(row.mobile_e164)) return "erased";
  return { to: row.mobile_e164, testRecord: row.test_record === 1, lastOnWhatsApp: row.last_on_whatsapp };
}

/** Whether a reply may still go: inside the provider's window from the client's last message, where it has one. */
function insideWindow(messaging: MessagingProvider, number: Recipient, now: Date): boolean {
  const hours = messaging.replyWindowHours;
  if (hours === undefined) return true;
  if (number.lastOnWhatsApp === null) return false;
  return now.getTime() - Date.parse(number.lastOnWhatsApp) <= hours * 60 * 60 * 1000;
}

/** Why a reply is kept unsent: messaging is off, or it is to a test record the allowlist holds back. */
function heldBecause(settings: MessagingSettings, number: { readonly to: string; readonly testRecord: boolean }) {
  if (!settings.enabled) return "Not sent: messaging is off.";
  const held = isMessageHeldBack(settings, { automatic: false, testRecord: number.testRecord, mobileE164: number.to });
  return held ? "Not sent: a test record, held back." : null;
}

export type Replied = "sent" | "failed" | "not_found" | "erased" | "unavailable" | "window_closed" | "no_photo";

/** A photograph to go with a reply: uploaded to its chat already, and the link WhatsApp reads it by. */
interface ReplyPhoto {
  readonly id: string;
  readonly link: () => Promise<string>;
}

interface Reply extends Change {
  /** The words; a photograph's caption where one goes with them, "" for none. */
  readonly text: string;
  readonly photo?: ReplyPhoto;
}

/** Sends the words, or the photograph with the words beneath it; unsent where messaging or the test records hold it. */
async function sendReply(
  messaging: MessagingProvider,
  settings: MessagingSettings,
  number: Recipient,
  { text, photo }: Reply,
): Promise<SendResult> {
  const held = heldBecause(settings, number);
  if (held !== null) return { ok: false, transient: false, detail: held };
  const sent =
    photo === undefined
      ? messaging.reply?.(number.to, text)
      : messaging.sendPhoto?.(number.to, { url: await photo.link(), caption: text });
  return (await sent) ?? { ok: false, transient: false, detail: "Not sent: the provider sends none." };
}

/**
 * Sends a reply from our number, with a photograph where one was picked, and keeps it in the thread, sent or failed with
 * why. A sent reply leaves the thread waiting on the client. Unavailable where the provider sends no free text, or no
 * photograph; no_photo where the one picked is not this chat's, or went with another reply.
 */
export async function replyTo(
  db: D1Database,
  messaging: MessagingProvider,
  settings: MessagingSettings,
  change: Reply,
): Promise<Replied> {
  const number = await numberOf(db, change.conversationId);
  if (number === "not_found" || number === "erased") return number;
  const { photo, conversationId } = change;
  const goes = photo === undefined ? messaging.reply !== undefined : messaging.sendPhoto !== undefined;
  if (!goes) return "unavailable";
  // Past WhatsApp's window the reply would only come back refused: nothing is sent or kept.
  if (!insideWindow(messaging, number, change.now)) return "window_closed";
  const messageId = crypto.randomUUID();
  if (photo !== undefined && !(await takePhoto(db, { id: photo.id, conversationId, messageId }))) return "no_photo";
  const result = await sendReply(messaging, settings, number, change);
  const at = change.now.toISOString();
  await db.batch([
    db
      .prepare(
        `INSERT INTO chat_messages (id, conversation_id, direction, author, text, provider_message_id, sent_at,
           created_at, delivery, failure)
         VALUES (?1, ?2, 'out', ?3, ?4, ?5, ?6, ?6, ?7, ?8)`,
      )
      .bind(
        messageId,
        conversationId,
        change.actor.id,
        photo === undefined ? change.text : photoWords(change.text),
        result.ok ? result.providerMessageId : null,
        at,
        result.ok ? "sent" : "failed",
        result.ok ? null : result.detail.slice(0, 200),
      ),
    db
      .prepare(
        `UPDATE conversations SET last_message_at = ?2, updated_at = ?2,
           state = CASE WHEN ?3 = 1 AND state = 'open' THEN 'waiting' ELSE state END
         WHERE id = ?1`,
      )
      .bind(conversationId, at, result.ok ? 1 : 0),
    auditStatement(
      db,
      {
        surface: "ops",
        actor: change.actor,
        action: "chat.reply",
        subject: { kind: "conversation", id: conversationId },
        requestId: change.requestId,
        detail: { sent: result.ok, ...(photo === undefined ? {} : { photo: true }) },
      },
      change.now,
    ),
  ]);
  return result.ok ? "sent" : "failed";
}

/** A note on the thread, for staff alone: never sent. */
export async function addNote(
  db: D1Database,
  change: Change & { readonly text: string },
): Promise<"added" | "not_found"> {
  if ((await numberOf(db, change.conversationId)) === "not_found") return "not_found";
  const at = change.now.toISOString();
  await db.batch([
    db
      .prepare(
        `INSERT INTO chat_messages (id, conversation_id, direction, author, text, sent_at, created_at)
         SELECT ?1, id, 'note', ?3, ?4, ?5, ?5 FROM conversations WHERE id = ?2`,
      )
      .bind(crypto.randomUUID(), change.conversationId, change.actor.id, change.text, at),
    auditStatement(
      db,
      {
        surface: "ops",
        actor: change.actor,
        action: "chat.note",
        subject: { kind: "conversation", id: change.conversationId },
        requestId: change.requestId,
      },
      change.now,
    ),
  ]);
  return "added";
}

/** Closes a thread with what it was about; the client writing again reopens it. */
export async function closeConversation(
  db: D1Database,
  change: Change & { readonly reason: CloseReason },
): Promise<"closed" | "not_found"> {
  if ((await numberOf(db, change.conversationId)) === "not_found") return "not_found";
  const at = change.now.toISOString();
  // Closing the chat settles what the issue log of the client on its number reads open, in this chat or one on a number
  // they held before, and leaves what it reads settled as it was (docs/decisions/0259-the-issue-log.md).
  const holder = await db
    .prepare(`SELECT ${personOfNumberSql("c.mobile_e164")} AS id FROM conversations c WHERE c.id = ?1`)
    .bind(change.conversationId)
    .first<string>("id");
  const open = holder === null ? [] : (await openReportsOf(db, holder)).map((report) => report.id);
  await db.batch([
    db
      .prepare(
        `UPDATE conversations SET state = 'closed', closed_at = ?2, closed_by = ?3, close_reason = ?4, updated_at = ?2
         WHERE id = ?1`,
      )
      .bind(change.conversationId, at, change.actor.id, change.reason),
    db
      .prepare("UPDATE client_reports SET closed_at = ?2 WHERE id IN (SELECT value FROM json_each(?1))")
      .bind(JSON.stringify(open), at),
    auditStatement(
      db,
      {
        surface: "ops",
        actor: change.actor,
        action: "chat.close",
        subject: { kind: "conversation", id: change.conversationId },
        requestId: change.requestId,
        detail: { reason: change.reason },
      },
      change.now,
    ),
  ]);
  return "closed";
}
