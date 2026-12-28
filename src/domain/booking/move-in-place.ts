// A hold that moves a visit: the visit moved in place, or a replacement booked and the visit it replaces cancelled.

import { refundedMessage } from "../money/auto-refunds.ts";
import { heldTimeFree } from "./hold-slot.ts";
import { heldVisitTimes } from "../visits/visit-times.ts";
import { bookedAsDraft, reminderHoursAt } from "./allotment-lock.ts";
import { hasBegun, visitBegun } from "../visits/visit-begun.ts";
import { visitPayment } from "../visits/visit-changes.ts";
import { visitMessage } from "../messages/visit-messages.ts";
import { moveVisit } from "../visits/visit-status.ts";
import { type ConfirmOptions, type HoldRow, type Confirmed, type BookingContext } from "./booked-hold.ts";
import { giveBack, AUTO_REFUND_NOTES, autoRefundMarked, giveBackUnkept } from "./give-back.ts";
import { statusIn, VISIT_NOT_BEGUN } from "../../config/statuses.ts";
import { visitUpkeep } from "../visits/visit-upkeep.ts";
import { failedNotNullOn } from "../../lib/d1-errors.ts";
import { ASSISTANT } from "../leads/call-lead.ts";
import { auditStatement } from "../platform/audit.ts";
import { movableBy } from "./move-order.ts";
import { ALERT_WORDS } from "../../config/alert-words.ts";

interface VisitToMove {
  id: string;
  window_start: string;
  technician_id: string | null;
  technician_draft: number;
}

/** How many times a visit that changes as it is moved is looked at again, before the half-hour pass has the hold. */
const MOVE_TRIES = 3;

/** Moves the visit to the hold's time, or lets the hold go where the visit can no longer take it. */
export async function moveInPlace(context: BookingContext, hold: HoldRow): Promise<Confirmed> {
  for (let tries = 0; tries < MOVE_TRIES; tries += 1) {
    const moved = await tryMoveInPlace(context, hold);
    if (moved !== "changed") return moved;
  }
  throw new Error("the visit kept changing as it was moved");
}

/** The assistant's entry for a move it made on a call, written with the move itself. */
function movedOnCall({ db, now, requestId }: BookingContext, hold: HoldRow, visitId: string): D1PreparedStatement[] {
  if (hold.call_id === null) return [];
  const entry = {
    ...({ surface: "ops", actor: ASSISTANT, action: "visit.move", requestId: requestId ?? null } as const),
    ...{ subject: { kind: "person", id: hold.person_id } as const },
    detail: { hold_id: hold.id, visit: visitId, call: hold.call_id },
  };
  return [auditStatement(db, entry, now)];
}

/**
 * One try: the visit takes the hold's technician, its own or another in its city; its payment carries over, and a late fee
 * is kept. "changed" where the visit is no longer as it was looked at, with nothing written.
 */
async function tryMoveInPlace(context: BookingContext, hold: HoldRow): Promise<Confirmed | "changed"> {
  const { db, now } = context;
  const options: ConfirmOptions = context;
  const saidAt = hold.confirmed_at ?? hold.created_at;
  const visit = await db
    .prepare(
      `SELECT a.id, a.window_start, a.technician_id, a.technician_draft FROM appointments a
       WHERE a.id = ?1 AND ${movableBy("?2")}`,
    )
    .bind(hold.moves_appointment_id, saidAt)
    .first<VisitToMove>();
  if (visit === null) return moveRefused(context, hold);
  if (!(await takesHeldTime(db, hold, visit, now))) return moveOvertaken(context, hold);
  const [{ start, end }, hours] = await Promise.all([heldVisitTimes(db, hold), reminderHoursAt(db, now)]);
  // A draft stays one, the engine's to give to another (./allotment-lock.ts), unless it moves past its day's lock or
  // ops chose who takes it. A fixed visit stays fixed: its technician already has it, and is told it moved.
  const draft =
    visit.technician_draft === 1 && hold.technician_chosen === 0 && bookedAsDraft(start, hold.city, now, hours) ? 1 : 0;

  const at = now.toISOString();
  const lateFee = "(SELECT id FROM payments WHERE razorpay_order_id = ?1)";
  const message = visitMessage(db, {
    personId: hold.person_id,
    appointmentId: visit.id,
    kind: "reschedule_confirmation",
    now,
  });
  const writes = [
    // Ahead of the visit's own change, whose start it reads: it refuses the batch where the visit is not as looked at.
    db
      .prepare(
        `INSERT INTO visit_changes (id, appointment_id, person_id, kind, notice, was_start, now_start, kept_amount,
           payment_id, hold_id, created_at)
         VALUES (?2, (SELECT a.id FROM appointments a WHERE a.id = ?3 AND a.window_start = ?6 AND ${movableBy("?11")}),
           ?4, 'moved', ?5, ?6, ?7, ?8, ${lateFee}, ?9, ?10)`,
      )
      .bind(
        hold.razorpay_order_id,
        crypto.randomUUID(),
        visit.id,
        hold.person_id,
        hold.amount > 0 ? "late" : "free",
        visit.window_start,
        start.toISOString(),
        hold.amount,
        hold.id,
        at,
        saidAt,
      ),
    db
      // The client chose this time, so their notice counts from it, however ops had moved the visit before.
      .prepare(
        `UPDATE appointments SET window_start = ?1, window_end = ?2, synced_at = ?3, start_before_move = NULL,
           technician_id = ?5, technician_draft = ?6
         WHERE id = ?4`,
      )
      .bind(start.toISOString(), end.toISOString(), at, visit.id, hold.technician_id, draft),
    db
      .prepare("UPDATE slot_holds SET state = 'booked', appointment_id = ?1, updated_at = ?2 WHERE id = ?3")
      .bind(visit.id, at, hold.id),
    db.prepare("DELETE FROM slot_claims WHERE hold_id = ?1").bind(hold.id),
    db
      .prepare(
        `UPDATE payments SET appointment_id = ?2, kind = 'late_fee', updated_at = ?3
         WHERE razorpay_order_id = ?1 AND appointment_id IS NULL`,
      )
      .bind(hold.razorpay_order_id, visit.id, at),
    message.statement,
    ...movedOnCall(context, hold, visit.id),
    ...visitUpkeep(db, { visits: [visit.id] }, at),
  ];
  try {
    await db.batch(writes);
  } catch (error) {
    if (failedNotNullOn(error, "visit_changes.appointment_id")) return "changed";
    throw error;
  }
  await options.notify?.(message.id);
  return "booked";
}

/**
 * Whether the visit can still take the hold's time: ops have not moved it since the client chose it, and nothing else
 * has taken that time on the held technician's day. The evening's re-plan giving a draft to another technician moves
 * no time, so it does not count (src/domain/booking/replan-day.ts).
 */
async function takesHeldTime(db: D1Database, hold: HoldRow, visit: VisitToMove, now: Date): Promise<boolean> {
  const movedSince = await db
    .prepare(
      "SELECT 1 FROM dispatch_moves WHERE appointment_id = ?1 AND created_at >= ?2 AND actor != 'allotment' LIMIT 1",
    )
    .bind(visit.id, hold.created_at)
    .first();
  if (movedSince !== null) return false;
  return heldTimeFree(db, hold, now, visit.id);
}

/**
 * Lets a move in place go where the visit can no longer take the held time, and gives back what the client paid for
 * it. The visit stays as it is, and the client is told so.
 */
async function moveOvertaken(context: BookingContext, hold: HoldRow): Promise<Confirmed> {
  const { db, now } = context;
  context.log.warn("move_overtaken", { hold_id: hold.id });
  const told = refundedMessage(db, { personId: hold.person_id, holdId: hold.id, now });
  await giveBack(context, hold.id, AUTO_REFUND_NOTES.not_movable, {
    alongside: [told.statement],
    ifRefunded: [autoRefundMarked(db, hold.id, "not_movable")],
  });
  await context.notify?.(told.id);
  return hold.amount > 0 ? "refunded" : "lapsed";
}

/** A late move whose visit the technician began before it was booked: it is refunded, not booked. */
export async function replacesBegunVisit(db: D1Database, hold: HoldRow): Promise<boolean> {
  if (hold.move_kind !== "replace" || hold.moves_appointment_id === null) return false;
  return hasBegun(db, hold.moves_appointment_id);
}

/**
 * Lets a move's hold go, and gives its payment back, since the visit it moves can no longer be changed, or was moved by one
 * they asked for later. Told only where money went back.
 */
export async function moveRefused(context: BookingContext, hold: HoldRow): Promise<Confirmed> {
  await giveBackUnkept(context, hold, "not_movable");
  return hold.amount > 0 ? "refunded" : "lapsed";
}

/**
 * Cancels the visit a new one replaced, once. Its payment is kept as the charge. A visit the technician has begun since
 * is never cancelled: both visits stand, and ops are told.
 */
export async function retireReplaced(db: D1Database, hold: HoldRow, now: Date, options: ConfirmOptions): Promise<void> {
  const old = await db
    .prepare(
      `SELECT a.id, a.window_start, ${visitBegun("a")} AS begun FROM appointments a
       WHERE a.id = ?1 AND ${statusIn("a.status", VISIT_NOT_BEGUN)} AND a.deleted_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM visit_changes c WHERE c.appointment_id = a.id AND c.kind IN ('replaced', 'cancelled'))`,
    )
    .bind(hold.moves_appointment_id)
    .first<{ id: string; window_start: string; begun: number }>();
  if (old === null) return;
  if (old.begun === 1) {
    await options.alertOnce?.({
      key: `replaced_after_begun:${old.id}`,
      message: ALERT_WORDS.replaced_after_begun({ visit: old.id, booking: hold.id }),
      link: `/clients/${hold.person_id}`,
    });
    return;
  }
  const payment = await visitPayment(db, old.id);
  const at = now.toISOString();
  const nowStart = (await heldVisitTimes(db, hold)).start.toISOString();
  await db.batch([
    moveVisit(db, old.id, "cancel", at),
    db
      .prepare(
        `INSERT INTO visit_changes (id, appointment_id, person_id, kind, notice, was_start, now_start, kept_amount,
           payment_id, hold_id, created_at)
         VALUES (?1, ?2, ?3, 'replaced', 'late', ?4, ?5, ?6, ?7, ?8, ?9) ON CONFLICT DO NOTHING`,
      )
      .bind(
        crypto.randomUUID(),
        old.id,
        hold.person_id,
        old.window_start,
        nowStart,
        payment?.paid ?? 0,
        payment?.id ?? null,
        hold.id,
        at,
      ),
    ...visitUpkeep(db, { visits: [old.id] }, at),
  ]);
}
