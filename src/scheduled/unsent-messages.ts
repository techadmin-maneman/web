// The sweeper's pass over messages queued and not sent: their queue message was lost, or they are waiting for the
// WhatsApp bridge (src/queues/messaging.ts). They go back on the queue only while the bridge is open, so an outage
// does not have each one tried and refused every five minutes. A paced message, held back on the queue until its
// turn, is not looked at before then, and goes to the back of the paced line again rather than out at once. One still
// unsent a day after it was queued has missed its moment: it is failed, and ops are told under one alert a day however
// many there are. One a call held goes back on the queue as soon as no call does, while the hours for promotions are open
// (src/domain/flows/late-messages.ts).

import type { Dependencies } from "../dependencies.ts";
import { heldByCallSql } from "../domain/messages/calls-that-hold.ts";
import { joinPacedLine } from "../domain/messages/paced-line.ts";
import type { CallBudget } from "../lib/call-budget.ts";
import { DAY_MS, MINUTE_MS } from "../lib/durations.ts";
import { indiaDate } from "../lib/india-time.ts";
import type { Logger } from "../log.ts";
import { enqueueBatch } from "../domain/platform/enqueue.ts";
import { readOpsInputs } from "../domain/platform/ops-settings.ts";
import { SENDING_LEASE_MS } from "../domain/messages/send-claim.ts";
import { type MessagingMessage } from "../config/pipeline.ts";
import { ALERT_WORDS } from "../config/alert-words.ts";
import { isPromotionTime } from "../policy/promotion-times.ts";

/** Unsent this long after it was due, a message has lost its queue message or is waiting for the bridge. */
const GRACE_MS = 5 * MINUTE_MS;
const GIVE_UP_MS = DAY_MS;
/** Most messages handled a run; the next run takes the rest. */
const BATCH_LIMIT = 100;

interface UnsentMessagesRun {
  readonly db: D1Database;
  readonly queue: Queue;
  readonly deps: Pick<Dependencies, "messaging" | "alertOnce">;
  readonly log: Logger;
  readonly now: Date;
  /** The cron run's outside calls; asking the bridge takes one. */
  readonly budget: CallBudget;
}

interface UnsentMessage {
  readonly id: string;
  /** Null for a message sent at once; a paced one's turn. */
  readonly due_at: string | null;
}

/** Fails the day-old messages, and sends the rest to messaging again if the bridge is open. Answers the IDs sent. */
export async function requeueUnsentMessages(run: UnsentMessagesRun): Promise<string[]> {
  await failDayOldMessages(run);
  const { results } = await run.db
    .prepare(
      `SELECT id, due_at FROM outbound_messages
       WHERE state = 'queued' AND queued_at < ?1 AND (due_at IS NULL OR due_at < ?1)
         AND (sending_at IS NULL OR sending_at < ?2)
       ORDER BY queued_at LIMIT ?3`,
    )
    .bind(before(run, GRACE_MS), before(run, SENDING_LEASE_MS), BATCH_LIMIT)
    .all<UnsentMessage>();
  const letGo = await heldNoLonger(run);
  if (results.length === 0 && letGo.length === 0) return [];
  if (!(await bridgeOpen(run))) return [];

  await queuedNow(run, letGo);
  const unsent = [...letGo, ...results];
  const atOnce = unsent.filter((message) => message.due_at === null).map((message) => ({ body: bodyOf(message) }));
  const wasPaced = unsent.filter((message) => message.due_at !== null);
  const pacedAgain = await toBackOfLine(run, wasPaced);
  await enqueueBatch(run.queue, [...atOnce, ...pacedAgain], { log: run.log, ifLost: "sweeper" });
  return unsent.map((message) => message.id);
}

/** Those that wait for the hours to open next, as a call held them, and that none holds now; none while they are shut. */
async function heldNoLonger({ db, now, log }: UnsentMessagesRun): Promise<UnsentMessage[]> {
  const { results } = await db
    .prepare(
      `SELECT m.id, m.due_at FROM outbound_messages m
       WHERE m.state = 'queued' AND m.queued_at > ?1 AND m.late_from IS NOT NULL AND NOT ${heldByCallSql("m.person_id")}
       ORDER BY m.queued_at LIMIT ?2`,
    )
    .bind(now.toISOString(), BATCH_LIMIT)
    .all<UnsentMessage>();
  if (results.length === 0) return [];
  return isPromotionTime((await readOpsInputs(db, now, log)).promotionTimes, now) ? results : [];
}

/**
 * Queued and due from now: the next run does not take them again before they are overdue, and none stands in the paced line
 * at the opening it waited for, behind which it and every other would queue.
 */
async function queuedNow({ db, now }: UnsentMessagesRun, messages: readonly UnsentMessage[]): Promise<void> {
  if (messages.length === 0) return;
  await db
    .prepare(
      "UPDATE outbound_messages SET queued_at = ?2, due_at = ?2 WHERE id IN (SELECT value FROM json_each(?1)) AND state = 'queued'",
    )
    .bind(JSON.stringify(messages.map(({ id }) => id)), now.toISOString())
    .run();
}

/**
 * Paced messages, each given a new turn at the back of the line. The turns are saved before anything is queued, so
 * the next run leaves each one be until it is overdue again.
 */
async function toBackOfLine(run: UnsentMessagesRun, messages: readonly UnsentMessage[]): Promise<MessageSendRequest[]> {
  if (messages.length === 0) return [];
  const turns = await joinPacedLine(run.db, run.now, messages);
  await run.db.batch(
    turns.map((turn) =>
      run.db.prepare("UPDATE outbound_messages SET due_at = ?2 WHERE id = ?1").bind(turn.id, turn.dueAt),
    ),
  );
  return turns.map((turn) => ({ body: bodyOf(turn), delaySeconds: turn.delaySeconds }));
}

const bodyOf = (message: UnsentMessage): MessagingMessage => ({ message_id: message.id, request_id: "sweeper" });

/** Whether the bridge can send now. Not asked once the run has no outside call left; the next run asks. */
async function bridgeOpen(run: UnsentMessagesRun): Promise<boolean> {
  if (!run.budget.spend(1)) return false;
  const connection = await run.deps.messaging.connection();
  if (connection.open) return true;
  run.log.info("messages_wait_for_bridge", { fault: connection.fault, detail: connection.detail });
  return false;
}

async function failDayOldMessages(run: UnsentMessagesRun): Promise<void> {
  const { results } = await run.db
    .prepare(
      `UPDATE outbound_messages
       SET state = 'failed', last_error = 'not sent within a day' || COALESCE(': ' || last_error, ''), sending_at = NULL
       WHERE id IN (
         SELECT id FROM outbound_messages
         WHERE state = 'queued' AND queued_at < ?1 AND (sending_at IS NULL OR sending_at < ?2)
         ORDER BY queued_at LIMIT ?3)
       RETURNING id, kind`,
    )
    .bind(before(run, GIVE_UP_MS), before(run, SENDING_LEASE_MS), BATCH_LIMIT)
    .all<{ id: string; kind: string }>();
  if (results.length === 0) return;

  run.log.warn("messages_unsent_failed", { count: results.length, example: results[0]?.id, kind: results[0]?.kind });
  await run.deps.alertOnce({
    key: `messages_unsent:${indiaDate(run.now)}`,
    message: ALERT_WORDS.messages_unsent({ count: results.length }),
  });
}

/** The instant `ms` before the run, as ISO. */
const before = (run: UnsentMessagesRun, ms: number): string => new Date(run.now.getTime() - ms).toISOString();
