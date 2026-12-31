// Answering in the Care inbox (docs/decisions/0130-replies-from-the-care-inbox.md): a reply in the team's own words,
// sent from our number and kept in the thread whether it went or not; a note only staff see; and a thread closed
// with what it was about. Each is audited by the thread's ID, never its words.

import type { MessagingSettings } from "../../config/settings.ts";
import { isMessageHeldBack } from "../../policy/staging-test-records.ts";
import type { InstagramProvider } from "../../providers/instagram.ts";
import type { MessagingProvider, SendResult } from "../../providers/messaging/index.ts";
import { auditStatement, type AuditActor } from "../platform/audit.ts";
import { hasNumber } from "../../lib/has-number.ts";
import { instagramAccountOf } from "../../lib/instagram-account.ts";
import { fitsInstagram, INSTAGRAM_REPLY_HOURS } from "../../policy/instagram.ts";
import { photoWords } from "../../policy/chat-photos.ts";
import { UNCONFIRMED } from "../../policy/message-refusals.ts";
import type { ProblemCategory } from "../../policy/problems.ts";
import { FROM_APP } from "./chat-opened.ts";
import { givePhotoBack, takePhoto } from "./chat-photos.ts";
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
  /** Their number, or, on Instagram, their account there. */
  readonly to: string;
  readonly on: "whatsapp" | "instagram";
  readonly testRecord: boolean;
  /** When they last wrote there, which the window for an answer runs from; null where they never have. */
  readonly lastWrote: string | null;
}

/** Who sends: WhatsApp's provider, and Instagram's where our account is linked. */
export interface Senders {
  readonly messaging: MessagingProvider;
  readonly instagram: InstagramProvider | null;
}

/** Who the thread is with, whether they are a test record and when they last wrote, or why nothing can be sent. */
async function recipientOf(db: D1Database, conversationId: string): Promise<Recipient | "not_found" | "erased"> {
  const row = await db
    .prepare(
      `SELECT c.mobile_e164, COALESCE(p.test_record, 0) AS test_record,
         -- Their words from the app count for Care's reply clock, never for WhatsApp's window.
         (SELECT MAX(m.sent_at) FROM chat_messages m WHERE m.conversation_id = c.id AND m.direction = 'in'
            AND m.author <> ?2) AS last_wrote
       FROM conversations c LEFT JOIN people p ON p.id = c.person_id WHERE c.id = ?1`,
    )
    .bind(conversationId, FROM_APP)
    .first<{ mobile_e164: string; test_record: number; last_wrote: string | null }>();
  if (row === null) return "not_found";
  const account = instagramAccountOf(row.mobile_e164);
  if (account === null && !hasNumber(row.mobile_e164)) return "erased";
  const about = { testRecord: row.test_record === 1, lastWrote: row.last_wrote };
  return account === null
    ? { to: row.mobile_e164, on: "whatsapp", ...about }
    : { to: account, on: "instagram", ...about };
}

/** Whether a reply may still go: inside the provider's window from their last message, where it has one. */
function insideWindow({ messaging }: Senders, recipient: Recipient, now: Date): boolean {
  const hours = recipient.on === "instagram" ? INSTAGRAM_REPLY_HOURS : messaging.replyWindowHours;
  if (hours === undefined) return true;
  if (recipient.lastWrote === null) return false;
  return now.getTime() - Date.parse(recipient.lastWrote) <= hours * 60 * 60 * 1000;
}

/** Whether what was written may go to them: words on Instagram, and on WhatsApp what its provider sends. */
function canSend({ messaging, instagram }: Senders, { on }: Recipient, photo: ReplyPhoto | undefined): boolean {
  if (on === "instagram") return instagram !== null && photo === undefined;
  return photo === undefined ? messaging.reply !== undefined : messaging.sendPhoto !== undefined;
}

/** Why a reply is kept unsent: messaging is off, or it is to a test record the allowlist holds back. */
function heldBecause(settings: MessagingSettings, number: { readonly to: string; readonly testRecord: boolean }) {
  if (!settings.enabled) return "Not sent: messaging is off.";
  const held = isMessageHeldBack(settings, { automatic: false, testRecord: number.testRecord, mobileE164: number.to });
  return held ? "Not sent: a test record, held back." : null;
}

/** Why a reply is kept failed; for one whose answer never came, that it may have gone. */
function failureOf(result: SendResult): string | null {
  if (result.ok) return null;
  return (result.unconfirmed === true ? `${UNCONFIRMED}: ${result.detail}` : result.detail).slice(0, 200);
}

/** `unkept`: it went, or may have, and could not be written in the thread. */
export type Replied =
  "sent" | "failed" | "unkept" | "not_found" | "erased" | "unavailable" | "window_closed" | "no_photo" | "too_long";

/** A photograph to go with a reply: uploaded to its chat already, and the link WhatsApp reads it by. */
interface ReplyPhoto {
  readonly id: string;
  readonly link: () => Promise<string>;
}

interface Reply extends Change {
  /** The words; a photograph's caption where one goes with them, "" for none. */
  readonly text: string;
  readonly photo?: ReplyPhoto;
  /** Run before anything of it is written; where it throws, nothing is sent. */
  readonly beforeSending: () => Promise<void>;
  /** Told just before the provider is asked: from then on it may have gone. */
  readonly onAsking: () => void;
}

/** Nothing reached the client, so the same press may send it. */
export class NotSent extends Error {}

/** A photograph taken for a reply. */
interface Taken {
  readonly id: string;
  readonly conversationId: string;
  readonly messageId: string;
}

/** NotSent, once the photograph taken for it is free to go with the next. */
async function notSent(db: D1Database, photo: Taken | null, why: string, cause: unknown): Promise<NotSent> {
  const isFree =
    photo === null ||
    (await givePhotoBack(db, photo).then(
      () => true,
      () => false,
    ));
  return new NotSent(isFree ? why : `${why}, and its photograph could not be given back`, { cause });
}

/** Whether the photograph is this reply's to send. A take that fails may have landed all the same: it is given back. */
async function takes(db: D1Database, photo: Taken): Promise<boolean> {
  try {
    return await takePhoto(db, photo);
  } catch (error) {
    throw await notSent(db, photo, "a reply's photograph could not be taken", error);
  }
}

/** Sends the words, or the photograph with the words beneath it; unsent where messaging or the test records hold it. */
async function sendReply(
  { messaging, instagram }: Senders,
  settings: MessagingSettings,
  recipient: Recipient,
  { text, photo }: Reply,
): Promise<SendResult> {
  const { to, on } = recipient;
  // The test records are people's on WhatsApp; staging reads no Instagram account but the test ones.
  const held = on === "instagram" ? null : heldBecause(settings, recipient);
  if (held !== null) return { ok: false, transient: false, detail: held };
  const words = () => (on === "instagram" ? instagram?.reply(to, text) : messaging.reply?.(to, text));
  const sent = photo === undefined ? words() : messaging.sendPhoto?.(to, { url: await photo.link(), caption: text });
  return (await sent) ?? { ok: false, transient: false, detail: "Not sent: the provider sends none." };
}

/**
 * Sends a reply where they wrote to us, from our number or our Instagram account, with a photograph where one was picked,
 * and keeps it in the thread, sent or failed with why. A sent reply leaves the thread waiting on the client. Unavailable
 * where the provider sends no free text, or no photograph; no_photo where the one picked is not this chat's, or went with
 * another reply; too_long past what Instagram takes. One that did not go and cannot be written throws, as any write does.
 */
export async function replyTo(
  db: D1Database,
  senders: Senders,
  settings: MessagingSettings,
  change: Reply,
): Promise<Replied> {
  const recipient = await recipientOf(db, change.conversationId);
  if (recipient === "not_found" || recipient === "erased") return recipient;
  const { photo, conversationId } = change;
  if (!canSend(senders, recipient, photo)) return "unavailable";
  // Past the window, or too long, the reply would only come back refused: nothing is sent or kept.
  if (!insideWindow(senders, recipient, change.now)) return "window_closed";
  if (recipient.on === "instagram" && !fitsInstagram(change.text)) return "too_long";
  const messageId = crypto.randomUUID();
  await change.beforeSending();
  const taken = photo === undefined ? null : { id: photo.id, conversationId, messageId };
  if (taken !== null && !(await takes(db, taken))) return "no_photo";
  change.onAsking();
  const result = await sendReply(senders, settings, recipient, change);
  const at = change.now.toISOString();
  const writes = [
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
        failureOf(result),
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
  ];
  try {
    await db.batch(writes);
  } catch (error) {
    if (result.ok || result.unconfirmed === true) return "unkept";
    throw await notSent(db, taken, "a reply that did not go could not be written", error);
  }
  return result.ok ? "sent" : "failed";
}

/** A note on the thread, for staff alone: never sent. */
export async function addNote(
  db: D1Database,
  change: Change & { readonly text: string },
): Promise<"added" | "not_found"> {
  if ((await recipientOf(db, change.conversationId)) === "not_found") return "not_found";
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

/** Whose chat this is; null for nobody known, or no such chat. */
export async function chatPerson(db: D1Database, conversationId: string): Promise<string | null> {
  return db
    .prepare("SELECT person_id FROM conversations WHERE id = ?1")
    .bind(conversationId)
    .first<string | null>("person_id");
}

/** Closes a thread with what it was about; the client writing again reopens it. */
export async function closeConversation(
  db: D1Database,
  change: Change & { readonly reason: CloseReason },
): Promise<"closed" | "not_found"> {
  if ((await recipientOf(db, change.conversationId)) === "not_found") return "not_found";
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
