// Messages to a client about their visits (docs/decisions/0047-visit-messages.md): a booking, the day-before
// reminder, a move and a cancel, and since docs/decisions/0074-hand-offs-and-messages.md the technician's arrival and
// ops' ruling on a visit the client was not home for, and since docs/decisions/0096-a-no-shows-charge-and-its-dispute.md
// their ruling on the client's dispute of its charge. Each is a row in outbound_messages about the appointment, written
// with the change it tells of, then queued. The messaging consumer writes the text from the visit as it stands when it sends, and
// sends it only with the client's consent to WhatsApp about visits, but for a receipt or a refund, which goes without
// it (src/policy/consents.ts). The sweeper queues any whose queue message was lost. Writing a message, whether it
// is still worth sending, and the day-before reminders are here; its text is ./visit-message-text.ts.

import { addDays, indiaDate } from "../../lib/india-time.ts";
import type { MessageKind } from "../../config/message-kinds.ts";
import { MINUTE_MS } from "../../lib/durations.ts";
import { queueMessage } from "./queued-messages.ts";
import { readOpsInputs } from "../platform/ops-settings.ts";
import { SOON_MINUTES } from "../../policy/flow-timing.ts";
import type { UntrueNow } from "../../policy/time-words.ts";

export const VISIT_MESSAGE_KINDS = [
  "consultation_confirmation",
  "payment_receipt",
  // A one visit a discount code made free, told once the client is fitted (docs/decisions/0108-discount-codes.md).
  "nothing_to_pay",
  "visit_reminder",
  "reschedule_confirmation",
  "cancel_confirmation",
  // Ops cancelled the visit from the console: the same words as the client's own cancel.
  "visit_cancelled",
  // Ops moved the visit on the dispatch board; the client is told the new window and never charged.
  "visit_moved",
  // The technician checked in at the door: the no-show evidence reads its receipt.
  "arrival_notice",
  // Ops ruled on a visit the client was not home for.
  "no_show_decided",
  // Ops ruled on the client's dispute of its charge.
  "no_show_dispute_ruled",
  // Two hours before a consultation.
  "consultation_soon",
  // The questions the evening before, until the reminder asks them (src/domain/visits/hair-questions.ts).
  "hair_questions",
] as const satisfies readonly MessageKind[];

export type VisitMessageKind = (typeof VISIT_MESSAGE_KINDS)[number];

/** Why an arrival notice was not sent: the no-show evidence reads it back. */
const ARRIVAL_TOO_LATE = "the check-in reached us too late to tell the client";

/** A message about a visit, to go in the same batch as the change it tells of; send its ID to the queue after. */
export function visitMessage(
  db: D1Database,
  input: { personId: string; appointmentId: string; kind: VisitMessageKind; now: Date },
): { id: string; statement: D1PreparedStatement } {
  const id = crypto.randomUUID();
  const at = input.now.toISOString();
  const statement = queueMessage(db, {
    id,
    personId: input.personId,
    kind: input.kind,
    subject: { kind: "appointment", id: input.appointmentId },
    at,
  });
  return { id, statement };
}

/**
 * visitMessage, written only while the visit has no message of its kind, in one statement, so two writers at once
 * write it once. It answers its ID when it is written.
 */
export function visitMessageOnce(
  db: D1Database,
  input: { personId: string; appointmentId: string; kind: VisitMessageKind; now: Date },
): { id: string; statement: D1PreparedStatement } {
  const id = crypto.randomUUID();
  const statement = db
    .prepare(
      `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at)
       SELECT ?1, ?2, ?3, ?4, 'appointment', ?5, 'queued', ?2
       WHERE NOT EXISTS (SELECT 1 FROM outbound_messages WHERE subject_id = ?5 AND kind = ?4)
       RETURNING id`,
    )
    .bind(id, input.now.toISOString(), input.personId, input.kind, input.appointmentId);
  return { id, statement };
}

/** A message that says money went back is kept `waiting` while its refund is owed, and let go as that is settled. */
export const messageState = (refundOwed: boolean): "waiting" | "queued" => (refundOwed ? "waiting" : "queued");

/** The messages that say money went back, or may. */
const REFUND_KINDS = [
  "cancel_confirmation",
  "visit_cancelled",
  "no_show_decided",
  "no_show_dispute_ruled",
] as const satisfies readonly VisitMessageKind[];

/** Lets go the visit's messages of these kinds that were kept until its refund was settled, in the batch that settles it. */
export const refundTold = (
  db: D1Database,
  appointmentId: string,
  kinds: readonly VisitMessageKind[],
  now: Date,
): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE outbound_messages SET state = 'queued', queued_at = ?2
       WHERE subject_id = ?1 AND state = 'waiting' AND kind IN (SELECT value FROM json_each(?3))`,
    )
    .bind(appointmentId, now.toISOString(), JSON.stringify(kinds));

/**
 * Lets go each message kept until a refund was settled whose visit is not among `owing`, the visits still owed one: a
 * debt settled by a Worker of the release before, which runs beside this one while it is let in and knows nothing of
 * messages that wait. `owing` is SQL that selects their ids.
 */
export const letGoSettled = (db: D1Database, owing: string, now: Date): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE outbound_messages SET state = 'queued', queued_at = ?1
       WHERE state = 'waiting' AND kind IN (SELECT value FROM json_each(?2)) AND subject_id NOT IN (${owing})`,
    )
    .bind(now.toISOString(), JSON.stringify(REFUND_KINDS));

/**
 * visitMessage, written only if the visit change `changeId` is: for the batch whose first statement claims it. It waits
 * where the change owes a refund (refundTold).
 */
export function visitMessageOnChange(
  db: D1Database,
  input: {
    personId: string;
    appointmentId: string;
    kind: VisitMessageKind;
    now: Date;
    changeId: string;
    refundOwed: boolean;
  },
): { id: string; statement: D1PreparedStatement } {
  const id = crypto.randomUUID();
  const statement = db
    .prepare(
      `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at)
       SELECT ?1, ?2, ?3, ?4, 'appointment', ?5, ?7, ?2
       WHERE EXISTS (SELECT 1 FROM visit_changes WHERE id = ?6)`,
    )
    .bind(
      ...[id, input.now.toISOString(), input.personId, input.kind, input.appointmentId, input.changeId],
      messageState(input.refundOwed),
    );
  return { id, statement };
}

/**
 * Writes the arrival notice for a check-in that passed, once per visit (the index outbound_messages_one_arrival).
 * A check-in heard of too late to tell the client anything is recorded as not sent, with why, so a no-show's
 * evidence says so rather than "none". Answers the ID to queue; null when there is nothing to send.
 */
export async function arrivalNotice(
  db: D1Database,
  input: { personId: string; appointmentId: string; arrivedAt: Date; now: Date; withinMin: number },
): Promise<string | null> {
  const late = input.now.getTime() - input.arrivedAt.getTime() > input.withinMin * MINUTE_MS;
  const id = crypto.randomUUID();
  const at = input.now.toISOString();
  // Read by the row it returns, not its changes, which D1 counts with any row a trigger writes beside it.
  const written = await db
    .prepare(
      `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at,
         last_error) VALUES (?1, ?2, ?3, 'arrival_notice', 'appointment', ?4, ?5, ?6, ?7)
       ON CONFLICT DO NOTHING RETURNING id`,
    )
    .bind(
      id,
      at,
      input.personId,
      input.appointmentId,
      late ? "skipped" : "queued",
      late ? null : at,
      late ? ARRIVAL_TOO_LATE : null,
    )
    .all();
  return written.results.length === 1 && !late ? id : null;
}

/** The kinds that tell a visit's new window: the client's own move, and one ops made on the dispatch board. */
const MOVE_KINDS: readonly VisitMessageKind[] = ["reschedule_confirmation", "visit_moved"];

/** Why a message is not sent whatever it says, or by the times its words might name. */
export type Staleness = { readonly skip: string } | { readonly untrue: UntrueNow };

/**
 * Why a message about a booked visit is no longer worth sending, as after waiting out a bridge that was down. An
 * arrival notice says the technician is at the door, and a move the visit's new window, which a later move's message
 * tells as well. A reminder and the questions go until the visit begins, unless their words name a day or "soon" that no
 * longer holds.
 */
export async function stalenessOf({
  db,
  kind,
  appointmentId,
  writtenAt,
  visitWas,
  now,
}: {
  db: D1Database;
  kind: VisitMessageKind;
  appointmentId: string;
  writtenAt: Date;
  /** When the visit was, as the flow's run that sends it has it; null for one no run sends. */
  visitWas: string | null;
  now: Date;
}): Promise<Staleness> {
  if (kind === "visit_reminder" || kind === "hair_questions") {
    const dayItIsFor = visitWas === null ? addDays(indiaDate(writtenAt), 1) : indiaDate(new Date(visitWas));
    return reminderStaleness(await startOf(db, appointmentId), dayItIsFor, now);
  }
  if (kind === "consultation_soon") return soonStaleness(await startOf(db, appointmentId), now);
  let why: string | null = null;
  if (kind === "arrival_notice") why = arrivalTooLate(writtenAt, now, (await readOpsInputs(db, now)).arrivalNoticeMin);
  else if (MOVE_KINDS.includes(kind)) why = await laterMoveTold(db, appointmentId, writtenAt);
  return why === null ? { untrue: {} } : { skip: why };
}

/** When a visit starts as it now stands; null for one with no time. */
async function startOf(db: D1Database, appointmentId: string): Promise<Date | null> {
  const start = await db
    .prepare("SELECT window_start FROM appointments WHERE id = ?1")
    .bind(appointmentId)
    .first<string | null>("window_start");
  return start === null ? null : new Date(start);
}

/** Past ops' minutes after the technician arrived (src/policy/check-in.ts), the client is no longer told. */
function arrivalTooLate(writtenAt: Date, now: Date, withinMin: number): string | null {
  const minutesWaited = (now.getTime() - writtenAt.getTime()) / MINUTE_MS;
  if (minutesWaited > withinMin) return "too late to tell the client the technician had arrived";
  return null;
}

/** Why a reminder is not sent once its visit has moved to another day: the new day has a reminder of its own. */
export const REMINDER_DAY_MOVED = "the visit moved off the day this reminder was for";

/** Why a message about a visit to come is not sent, whatever it says, once the visit has begun. */
const BEGUN = "the visit has begun";

function reminderStaleness(start: Date | null, dayItIsFor: string, now: Date): Staleness {
  if (start === null) return { untrue: {} };
  if (indiaDate(start) !== dayItIsFor) return { skip: REMINDER_DAY_MOVED };
  if (start <= now) return { skip: BEGUN };
  const today = indiaDate(now);
  return {
    untrue: {
      ...(dayItIsFor === today ? {} : { today: "the visit is not today" }),
      ...(dayItIsFor === addDays(today, 1) ? {} : { tomorrow: "the visit is not tomorrow" }),
    },
  };
}

function soonStaleness(start: Date | null, now: Date): Staleness {
  if (start === null) return { untrue: {} };
  if (start <= now) return { skip: BEGUN };
  // A move of a quarter hour later leaves "soon" true enough.
  const isSoon = start.getTime() - now.getTime() <= (SOON_MINUTES + 15) * MINUTE_MS;
  const far = "the demo is no longer in two hours";
  const [day, today] = [indiaDate(start), indiaDate(now)];
  return {
    untrue: {
      ...(isSoon ? {} : { soon: far, counted: far }),
      ...(day === today ? {} : { today: "the demo is not today" }),
      ...(day === addDays(today, 1) ? {} : { tomorrow: "the demo is not tomorrow" }),
    },
  };
}

/**
 * Why a move's message is not sent: a later move's message, queued or sent, tells the same window, since each says
 * the visit as it stands when it goes.
 */
async function laterMoveTold(db: D1Database, appointmentId: string, writtenAt: Date): Promise<string | null> {
  const later = await db
    .prepare(
      `SELECT 1 FROM outbound_messages
       WHERE subject_kind = 'appointment' AND subject_id = ?1 AND kind IN ('reschedule_confirmation', 'visit_moved')
         AND state IN ('queued', 'sent') AND created_at > ?2`,
    )
    .bind(appointmentId, writtenAt.toISOString())
    .first();
  return later === null ? null : "a later move's message tells the new window";
}
