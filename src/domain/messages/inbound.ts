// What any messaging provider reports to us, in one shape (docs/decisions/0197-one-inbound-port.md): a receipt for a
// message we sent, which fills in its delivered_at and read_at, an automatic one's for the no-show evidence; WhatsApp's
// refusal of one, which marks it failed with WhatsApp's code for Care to tell the client another way, a Care reply's
// putting its chat back to waiting on us (docs/decisions/0276-a-message-whatsapp-refuses.md); or a message
// someone sent our number, filed in the Care inbox, answered out of hours, and, a STOP among them, withdrawing its
// sender's WhatsApp consents (src/domain/messages/stop-messages.ts). Someone new is made a lead
// (src/domain/care/leads-from-chats.ts) and gets the WhatsApp menu
// (src/domain/whatsapp/menu.ts), and a client who presses Answer here the questions before their visit
// (src/domain/whatsapp/questions-in-chat.ts). Each provider's hook reads its own payloads into
// these (src/routes/hooks/), so receipts, replies and STOP work the same whichever sends.

import { hasNumberSql } from "../../lib/mobile.ts";
import type { Logger } from "../../log.ts";
import type { TaskExitHow } from "../../policy/tasks.ts";
import { refusalError } from "../../policy/message-refusals.ts";
import { isStopReply } from "../../policy/consents.ts";
import { answerAfterHours, AUTO_REPLY } from "../care/after-hours.ts";
import { fileInbound } from "../care/file-inbound.ts";
import { leadFromMessage } from "../care/leads-from-chats.ts";
import { menuTurn, sendMenu, type MenuTurn } from "../whatsapp/menu.ts";
import { answerHerePressed, sendQuestions, type QuestionsContext } from "../whatsapp/questions-in-chat.ts";
import { stopBeforeKnown, stopByReply } from "./stop-messages.ts";
import { putBackWithoutWords } from "./wording-gone.ts";
import { touchFromChat, type AdReferral } from "../attribution/chat-touch.ts";
import { lostWhoWrote } from "../attribution/lost-again.ts";
import { lookSharedStatement } from "../attribution/retarget-signals.ts";

export type Inbound =
  | {
      readonly kind: "receipt";
      /** The provider's ID for the message we sent, as its send answered. */
      readonly providerMessageId: string;
      readonly read: boolean;
    }
  | {
      readonly kind: "refusal";
      /** The provider's ID for the message we sent, as its send answered. */
      readonly providerMessageId: string;
      /** WhatsApp's code for why, as 131049; null where the report gave none. */
      readonly code: string | null;
    }
  | {
      readonly kind: "message";
      /** The sender's number, E.164. */
      readonly mobileE164: string;
      readonly text: string;
      /** The ID of the button they pressed, where they pressed one of ours. */
      readonly button?: string | null;
      /** Their name on WhatsApp, where the report gave one. */
      readonly name?: string | null;
      readonly providerMessageId: string | null;
      /** A click-to-WhatsApp ad's referral, on the first message of a chat begun from one. */
      readonly referral?: AdReferral | null;
      /** Where the provider holds a photograph they sent; left out where they sent none. */
      readonly photoUrl?: string | null;
    };

/** What taking them needs: the database, the time, and the ways to answer. */
export interface InboundContext extends QuestionsContext {
  readonly requestId: string;
  /** Puts a message written to the outbox on the queue that sends it. */
  readonly queue: (messageId: string) => Promise<void>;
  /** What a STOP stops besides our messages, for the batch that writes it (../leads/stopped.ts). */
  readonly alsoStops: (personId: string) => Promise<readonly D1PreparedStatement[]>;
  /** Copies a photograph that came, once the provider is answered; the cron's, where that does not manage it. */
  readonly copyPhoto: (photoId: string) => Promise<void>;
  /**
   * Reads the board of whoever wrote from a number before their message is taken, and gives what writes an exit, how
   * it says, for each task it cleared (docs/decisions/0434-task-exits.md); left out where nothing is recorded.
   */
  readonly clearing?: (mobileE164: string, how: TaskExitHow) => Promise<() => Promise<void>>;
  readonly log?: Logger;
}

const NOTHING = () => Promise.resolve();

/** A request carrying more than this many receipts or messages has the rest ignored. */
const MOST_INBOUND = 50;
/** The most photographs one request copies, at up to 5 MB each. */
const COPIED_AT_ONCE = 2;

/**
 * The chat's touch, where the message carries a site visitor's reference or an ad's referral
 * (docs/decisions/0288-attribution-and-conversions.md). It never stops the message being filed and answered.
 */
async function chatTouch(context: InboundContext, event: Extract<Inbound, { kind: "message" }>): Promise<void> {
  try {
    await touchFromChat(context.db, { ...event, referral: event.referral ?? null, now: context.now });
  } catch (error) {
    context.log?.warn("chat_touch_failed", { reason: error instanceof Error ? error.name : "unknown" });
  }
}

/**
 * Whoever wrote, made a lead where we have no record of them (docs/decisions/0396-whoever-writes-is-a-lead.md), and one
 * lost a lead again. It never stops the message being answered: the cron makes the lead this could not.
 */
async function writerKept(context: InboundContext, event: Extract<Inbound, { kind: "message" }>): Promise<void> {
  const { db, environment, requestId, now } = context;
  try {
    const { mobileE164, name = null } = event;
    await leadFromMessage(db, { mobileE164, name, environment, requestId, now, stopBeforeKnown });
    await lostWhoWrote(db, mobileE164, now.toISOString()).run();
  } catch (error) {
    context.log?.warn("lead_from_message_failed", { reason: error instanceof Error ? error.name : "unknown" });
  }
}

/**
 * What writes an exit for each task their message clears. A board that cannot be read stops nothing of the message:
 * the night's look writes the exits.
 */
async function clearingBy(context: InboundContext, mobileE164: string, how: TaskExitHow): Promise<() => Promise<void>> {
  try {
    return (await context.clearing?.(mobileE164, how)) ?? NOTHING;
  } catch (error) {
    context.log?.warn("task_exits_not_written", { how, error: error instanceof Error ? error.name : "unknown" });
    return NOTHING;
  }
}

/** Answers a message: with the menu, where its turn has an answer; otherwise as Care's, outside their hours. */
async function answer(
  context: InboundContext,
  { mobileE164, name = null }: Extract<Inbound, { kind: "message" }>,
  turn: MenuTurn | null,
): Promise<void> {
  if (turn !== null && turn.answer !== null) {
    return sendMenu(context, { mobileE164, name, answer: turn.answer, language: turn.language });
  }
  await answerAfterHours(context.db, context.messaging, context.messagingSettings, {
    mobileE164,
    at: context.now,
    hours: await context.careHours(),
    language: turn?.language ?? null,
  });
}

/** Takes what a provider reported; how many receipts and refusals were new, messages filed and senders stopped. */
export async function takeInbound(context: InboundContext, events: readonly Inbound[]) {
  let receipts = 0;
  let refused = 0;
  let filed = 0;
  let stopped = 0;
  let copied = 0;
  for (const event of events.slice(0, MOST_INBOUND)) {
    if (event.kind === "receipt") {
      receipts += await recordReceipt(context, event);
      continue;
    }
    if (event.kind === "refusal") {
      refused += await recordRefusal(context, event);
      continue;
    }
    const stop = isStopReply(event.text);
    const answerHere = stop ? null : await answerHerePressed(context, event);
    const turn = stop || answerHere !== null ? null : await menuTurn(context, event);
    const press = answerHere === null ? (turn?.press ?? null) : "questions";
    // A message reported again, or a captured request replayed, files nothing and answers or stops nothing again.
    const { photoUrl = null } = event;
    const photo = photoUrl === null ? null : { id: crypto.randomUUID(), url: photoUrl };
    const recordExits = await clearingBy(context, event.mobileE164, stop ? "other" : "wrote_back");
    if (!(await fileInbound(context.db, { ...event, at: context.now, press, photo }))) continue;
    filed += 1;
    if (!stop) await recordExits();
    // Copied as they come, but for the rest of a long list, which the cron asks for: each is held whole in memory.
    if (photo !== null && copied < COPIED_AT_ONCE) {
      copied += 1;
      await context.copyPhoto(photo.id);
    }
    await chatTouch(context, event);
    if (!stop) await writerKept(context, event);
    if (answerHere !== null) {
      await sendQuestions(context, answerHere);
      continue;
    }
    if (!stop) {
      await answer(context, event, turn);
      continue;
    }
    const { requestId, now, alsoStops } = context;
    const answerId = await stopByReply(context.db, { mobileE164: event.mobileE164, requestId, now }, alsoStops);
    await recordExits();
    if (answerId === null) continue;
    stopped += 1;
    await context.queue(answerId);
  }
  return { receipts, refused, filed, stopped };
}

/**
 * Marks our message failed, with WhatsApp's code: one sent and not yet delivered, so a report repeated, or one coming
 * after a receipt, changes nothing. A Care reply refused puts its chat, waiting on the client or closed, back to
 * waiting on us, unless Care have since written again. One refused as WhatsApp no longer has its new words goes again
 * in the words before them (./wording-gone.ts).
 */
async function recordRefusal(
  { db, now, log, queue }: InboundContext,
  refusal: Extract<Inbound, { kind: "refusal" }>,
): Promise<number> {
  const again = await putBackWithoutWords(db, refusal, { now, log });
  if (again !== null) {
    await queue(again);
    return 1;
  }
  const why = refusalError(refusal.code);
  const [automatic, reply] = await db.batch<{ conversation_id: string; author: string; sent_at: string }>([
    db
      .prepare(
        `UPDATE outbound_messages SET state = 'failed', last_error = ?2
         WHERE provider_message_id = ?1 AND state = 'sent' AND delivered_at IS NULL`,
      )
      .bind(refusal.providerMessageId, why),
    db
      .prepare(
        `UPDATE chat_messages SET delivery = 'failed', failure = ?2
         WHERE provider_message_id = ?1 AND direction = 'out' AND delivery = 'sent' AND delivered_at IS NULL
         RETURNING conversation_id, author, sent_at`,
      )
      .bind(refusal.providerMessageId, why),
  ]);
  const [refused] = reply?.results ?? [];
  if (refused !== undefined && refused.author !== AUTO_REPLY) {
    await db
      .prepare(
        `UPDATE conversations SET state = 'open', closed_at = NULL, closed_by = NULL, updated_at = ?3
         WHERE id = ?1 AND state IN ('waiting', 'closed') AND ${hasNumberSql("mobile_e164")}
           AND NOT EXISTS (SELECT 1 FROM chat_messages m WHERE m.conversation_id = ?1 AND m.direction = 'out'
             AND m.author <> ?4 AND m.sent_at > ?2 AND COALESCE(m.delivery, 'sent') = 'sent')`,
      )
      .bind(refused.conversation_id, refused.sent_at, now.toISOString(), AUTO_REPLY)
      .run();
  }
  return (automatic?.meta.changes ?? 0) + (reply?.meta.changes ?? 0);
}

/**
 * Marks our message delivered, and read if it was. The first report of each wins. A try-on's look so reaching the
 * phone is recorded as shared, once, for our retargeting audiences (docs/decisions/0362-tryon-look-shared.md).
 */
async function recordReceipt(
  { db, now }: InboundContext,
  receipt: Extract<Inbound, { kind: "receipt" }>,
): Promise<number> {
  const [automatic, reply] = await db.batch(
    [
      `UPDATE outbound_messages
       SET delivered_at = COALESCE(delivered_at, ?2),
           read_at = CASE WHEN ?3 = 1 THEN COALESCE(read_at, ?2) ELSE read_at END
       WHERE provider_message_id = ?1 AND (delivered_at IS NULL OR (?3 = 1 AND read_at IS NULL))`,
      `UPDATE chat_messages
       SET delivered_at = COALESCE(delivered_at, ?2),
           read_at = CASE WHEN ?3 = 1 THEN COALESCE(read_at, ?2) ELSE read_at END
       WHERE provider_message_id = ?1 AND direction = 'out' AND delivery = 'sent'
         AND (delivered_at IS NULL OR (?3 = 1 AND read_at IS NULL))`,
    ]
      .map((sql) => db.prepare(sql).bind(receipt.providerMessageId, now.toISOString(), receipt.read ? 1 : 0))
      .concat(lookSharedStatement(db, receipt.providerMessageId, now.toISOString())),
  );
  return (automatic?.meta.changes ?? 0) + (reply?.meta.changes ?? 0);
}
