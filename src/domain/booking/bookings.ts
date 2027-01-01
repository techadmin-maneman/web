// A held window, booked (docs/decisions/0068-a-paid-hold-is-kept.md). Razorpay's webhook, or the request for a free
// visit, books it in one batch; a paid hold keeps its time until it is booked, by the half-hour pass if its request
// failed (src/domain/booking/unbooked-holds.ts), or is given back (src/domain/booking/give-back.ts).

import { bookedAsDraft, reminderHoursAt } from "./allotment-lock.ts";
import { onPackageBooked } from "../clients/client-package.ts";
import { bookedPatchStatements } from "../clients/current-patch.ts";
import { currentAddress } from "../clients/profile.ts";
import { isOwnPatch } from "../../policy/own-patch.ts";
import { carePersonStatement } from "../care/care-people.ts";
import type { PaymentsProvider } from "../../providers/payments/index.ts";
import { paymentsTab } from "../platform/alerts.ts";
import { advanceToFit } from "../money/advance-fits.ts";
import { dropOrder, nothingPaidOn } from "../money/discount-code-holds.ts";
import { creditRedeemedFor, redeemCreditForBooking, SPENDABLE_CREDITS } from "../money/credits.ts";
import { takesCredit } from "../../policy/referral-reward.ts";
import { graceEndOf } from "./hold-stages.ts";
import { retakeSlot } from "./hold-slot.ts";
import { heldVisitTimes } from "../visits/visit-times.ts";
import type { VisitType } from "../../config/visit-types.ts";
import { liveVisitOf, secondDemoSql } from "./availability.ts";
import { todayStartsOf } from "../visits/visit-begun.ts";
import { visitMessageOnce, type VisitMessageKind } from "../messages/visit-messages.ts";
import { MINUTE_MS } from "../../lib/durations.ts";
import {
  type ConfirmOptions,
  type HoldRow,
  bookingHoldRow,
  paidInMoney,
  type CapturedPayment,
  capturedFor,
  type Confirmed,
  type BookingBasis,
  type BookingContext,
} from "./booked-hold.ts";
import { moveInPlace, replacesBegunVisit, moveRefused, retireReplaced } from "./move-in-place.ts";
import { giveBack, giveBackUnkept } from "./give-back.ts";
import { tellOfStockGap } from "../inventory/stock-gap.ts";
import { isAFitting } from "../../config/visit-types.ts";
import { visitUpkeep } from "../visits/visit-upkeep.ts";
import { ALERT_WORDS } from "../../config/alert-words.ts";
import { bookedAddOns } from "./add-ons.ts";
import { holdAdvanceKept } from "../money/advance-links.ts";

/** `amount`: what the order was made for, in paise. */
type Started = { readonly kind: "free" } | { readonly kind: "pay"; readonly orderId: string; readonly amount: number };

/**
 * A hold's price may change while its order is made, by a discount code entered or taken off, or as another booking
 * takes the credit that was to pay for it; then it is made again.
 */
const BOOKING_TRIES = 2;

/**
 * Starts paying for the client's live hold: its Razorpay order, made once, or, for a free visit, the hold
 * confirmed. Null when the hold is not live, when it is paid for by the link ops sent, when a consultation or first
 * fit like it has been booked since, when the advance its price is net of no longer counts for it, or when the client's
 * address is no longer in the pincode it is held at.
 */
export async function startBooking(basis: BookingBasis, holdId: string, personId: string): Promise<Started | null> {
  const { db, payments, now } = basis;
  for (let tries = 0; tries < BOOKING_TRIES; tries += 1) {
    const started = await tryStartBooking({ db, payments, holdId, personId, now });
    if (started !== "price_changed") return started;
  }
  return null;
}

/**
 * Whether the hold is for a pincode the client has left, and is to be let go. An order on it goes too, unless a payment
 * on it was made or may still go through: that one books the visit it was made for.
 */
async function isLeftBehind(
  { db, payments, now }: BookingBasis,
  hold: HoldRow,
  address: { readonly pincode: string } | null,
): Promise<boolean> {
  if (hold.confirmed_at !== null || hold.pincode === null || hold.pincode === address?.pincode) return false;
  if (hold.razorpay_order_id === null) return true;
  if (!(await nothingPaidOn(payments, hold.razorpay_order_id))) return false;
  await db.batch(dropOrder(db, hold, now));
  return true;
}

/** The order the hold names, for the price it has: a code that changes the price takes the order off with it. */
const orderOf = ({ razorpay_order_id: orderId, amount }: HoldRow): Started | "price_changed" =>
  orderId === null ? "price_changed" : { kind: "pay", orderId, amount };

/**
 * One try. The hold's price is read, and the order made for it, or the hold confirmed free; each is written only while
 * the hold still costs what was read, so an order is never kept for a price a discount code changed meanwhile
 * (docs/decisions/0108-discount-codes.md), and the try answers "price_changed" for the next. A credit hold whose
 * credit another booking has taken is paid for in money from then on, so the next try makes its order; a money hold a
 * free visit given since can pay for is paid by it, so the next try confirms it.
 */
async function tryStartBooking({
  db,
  payments,
  holdId,
  personId,
  now,
}: {
  db: D1Database;
  payments: PaymentsProvider;
  holdId: string;
  personId: string;
  now: Date;
}): Promise<Started | null | "price_changed"> {
  const [hold, address] = await Promise.all([bookingHoldRow(db, holdId), currentAddress(db, personId)]);
  if (hold?.person_id !== personId || hold.state !== "held" || hold.expires_at <= now.toISOString()) return null;
  if (hold.pay_by_link === 1 || (await isLeftBehind({ db, payments, now }, hold, address))) return null;
  const isNewVisit = hold.moves_appointment_id === null;
  if (isNewVisit && (await liveVisitOf(db, personId, { type: hold.type, tier: hold.tier, now }, hold.id)) !== null)
    return null;
  if (!paidInMoney(hold)) {
    if (await confirmFree(db, hold, now)) return { kind: "free" };
    if (hold.use_credit === 1) await stopUsingCredit(db, hold.id, now);
    return "price_changed";
  }
  if (hold.razorpay_order_id !== null) return orderOf(hold);
  if (await useCreditGivenSince(db, hold, now)) return "price_changed";
  const order = await payments.createOrder({
    amount: hold.amount,
    receipt: hold.id,
    notes: { hold_id: hold.id, person_id: hold.person_id },
  });
  // Two bookings of one hold at the same moment both found no order, and both made one. The write
  // settles which of them is the hold's, and the one that lost answers with the winner's, so a hold
  // is only ever paid for on the order it names (ADR 0057). It is the hold's only while the hold still
  // costs what the order was made for, and has not been let go meanwhile.
  const claimed = await db
    .prepare(
      `UPDATE slot_holds SET razorpay_order_id = ?1, updated_at = ?2
       WHERE id = ?3 AND state = 'held' AND razorpay_order_id IS NULL AND amount = ?4
         AND ${holdAdvanceKept("slot_holds")}
       RETURNING razorpay_order_id`,
    )
    .bind(order.id, now.toISOString(), hold.id, hold.amount)
    .first();
  if (claimed !== null) return { kind: "pay", orderId: order.id, amount: hold.amount };
  const read = await bookingHoldRow(db, holdId);
  return read === null ? "price_changed" : orderOf(read);
}

/**
 * Confirms a hold that costs nothing, or that a credit pays for while the client still has one to spend apart from it.
 * A credit hold confirmed already stays so, however often its booking is replayed, and booked meanwhile too. False when
 * the hold no longer qualifies: it was let go, a discount code changed its price, another booking took the client's last
 * credit, or it is a demo and they have one to come by now. `alongside` is written in the same batch, confirmed or not.
 */
async function confirmFree(
  db: D1Database,
  hold: HoldRow,
  now: Date,
  alongside: readonly D1PreparedStatement[] = [],
): Promise<boolean> {
  const confirm = db
    .prepare(
      `UPDATE slot_holds SET confirmed_at = COALESCE(confirmed_at, ?2), queued_at = ?2, updated_at = ?2
       WHERE id = ?3 AND state <> 'released' AND (amount = 0 OR pay_at_visit = 1
         OR (use_credit = 1 AND (confirmed_at IS NOT NULL OR ${SPENDABLE_CREDITS} > 0)))
         AND ${holdAdvanceKept("slot_holds")}
         AND (confirmed_at IS NOT NULL OR NOT ${secondDemoSql("slot_holds", "?4")})
       RETURNING id`,
    )
    .bind(hold.person_id, now.toISOString(), hold.id, todayStartsOf(now));
  const [confirmed] = await db.batch([confirm, ...alongside]);
  return (confirmed?.results.length ?? 0) > 0;
}

/**
 * Confirms a hold ops book that nothing is paid for at booking: free, paid by a credit the client still has to
 * spend, or paid by UPI at the visit. False when it no longer qualifies, as when another booking took the client's
 * last credit meanwhile. `alongside`, such as the name typed for the client, goes in its batch, confirmed or not.
 */
export async function confirmUnpaid(
  db: D1Database,
  holdId: string,
  now: Date,
  alongside: readonly D1PreparedStatement[] = [],
): Promise<boolean> {
  const hold = await bookingHoldRow(db, holdId);
  if (hold?.state !== "held") return false;
  return confirmFree(db, hold, now, alongside);
}

/** Why such a hold did not qualify, as its audit entry and the answer say it: only a demo or a one visit is one at a time. */
export const notConfirmed = ({ kind, oneVisit }: { readonly kind: VisitType; readonly oneVisit: boolean }) =>
  kind === "consultation" || oneVisit
    ? ({ reason: "already_booked", code: "already_booked" } as const)
    : ({ reason: "credit_spent", code: "terms_changed" } as const);

/**
 * A free visit given since the hold was made pays for it, as one would have then: the hold takes it while it has no
 * order and no discount code, and the client still has one to spend apart from their other holds. True when it did.
 */
async function useCreditGivenSince(db: D1Database, hold: HoldRow, now: Date): Promise<boolean> {
  if (!takesCredit(hold.type, hold.move_kind)) return false;
  const taken = await db
    .prepare(
      `UPDATE slot_holds SET use_credit = 1, updated_at = ?2
       WHERE id = ?3 AND use_credit = 0 AND razorpay_order_id IS NULL AND confirmed_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM discount_code_uses WHERE hold_id = ?3 AND removed_at IS NULL)
         AND ${SPENDABLE_CREDITS} > 0
       RETURNING id`,
    )
    .bind(hold.person_id, now.toISOString(), hold.id)
    .first();
  return taken !== null;
}

/** The client's credit went on another booking, so this hold is paid for in money instead. */
async function stopUsingCredit(db: D1Database, holdId: string, now: Date): Promise<void> {
  await db
    .prepare(
      `UPDATE slot_holds SET use_credit = 0, updated_at = ?2
       WHERE id = ?1 AND use_credit = 1 AND confirmed_at IS NULL`,
    )
    .bind(holdId, now.toISOString())
    .run();
}

/**
 * A capture of the order a hold names: the hold is confirmed from Razorpay's own time for the payment, and is due to
 * be booked. Run with the payment's record, by the webhook.
 */
export function confirmPaidHold(db: D1Database, orderId: string, paidAt: string, now: Date): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE slot_holds SET confirmed_at = COALESCE(confirmed_at, ?2), queued_at = COALESCE(queued_at, ?3)
       WHERE razorpay_order_id = ?1`,
    )
    .bind(orderId, paidAt, now.toISOString());
}

/** Whether Razorpay made the payment after the hold ran out and the grace it was made with. */
function paidTooLate(hold: HoldRow, payment: CapturedPayment): boolean {
  return Date.parse(payment.paid_at) > graceEndOf(hold).getTime();
}

/**
 * A new visit's hold let go once its grace ended, whose payment was made in time but heard of only since: it takes its
 * time back where that is still free, so it is booked rather than refunded. Never a move, a hold refunded already, or a
 * visit whose start has passed.
 */
async function retakenInTime(
  db: D1Database,
  hold: HoldRow,
  payment: CapturedPayment | null,
  now: Date,
): Promise<boolean> {
  if (payment === null || paidTooLate(hold, payment)) return false;
  if (hold.confirmed_at === null || hold.refunded_at !== null || hold.moves_appointment_id !== null) return false;
  if ((await heldVisitTimes(db, hold)).start <= now) return false;
  if ((await liveVisitOf(db, hold.person_id, { type: hold.type, tier: hold.tier, now }, hold.id)) !== null)
    return false;
  return retakeSlot(db, hold, now);
}

/**
 * Books a hold once it is paid for (or free). A payment made too late is refunded instead. Answers "being_booked"
 * while another try holds the hold's lease. A hold whose client has been erased is never booked: it is let go, and any
 * payment for it refunded.
 *
 * A refund asked of Razorpay is read again once the try holds the lease, since its `refunded_at` is set before the
 * call and kept once it goes through, even if the write that lets the hold go then fails.
 */
export async function confirmBooking(context: BookingContext, holdId: string): Promise<Confirmed> {
  const { db, now } = context;
  const options: ConfirmOptions = context;
  const hold = await bookingHoldRow(db, holdId);
  if (hold === null) throw new Error("no such hold to book");
  if (hold.state === "booked") {
    await afterBooked(db, hold, now, options);
    return "already_booked";
  }
  const payment = await capturedFor(db, hold.razorpay_order_id);
  if (hold.person_erased_at !== null) {
    await giveBack(context, hold.id, "the client was erased");
    return payment === null ? "lapsed" : "refunded";
  }
  if (paidInMoney(hold) && payment === null) {
    if (hold.confirmed_at === null) return "not_paid";
    // Only a capture confirms a paid hold, so this one's payment has since been refunded, by ops.
    await giveBack(context, hold.id, "its payment was refunded");
    return "refunded";
  }
  const stillLetGo = hold.state === "released" && !(await retakenInTime(db, hold, payment, now));
  if (stillLetGo || (payment !== null && paidTooLate(hold, payment))) {
    await giveBackUnkept(context, hold, "lapsed");
    return payment === null ? "lapsed" : "refunded";
  }

  if (!(await takeLease(db, hold.id, now))) return "being_booked";
  try {
    const leased = (await bookingHoldRow(db, holdId)) ?? hold;
    if (leased.refunded_at !== null) {
      await giveBack(context, hold.id, "its payment was refunded");
      return "refunded";
    }
    if (leased.move_kind === "move") return await moveInPlace(context, leased);
    if (await replacesBegunVisit(db, leased)) return await moveRefused(context, leased);
    return await bookNewVisit(db, leased, now, options);
  } catch (error) {
    await releaseLease(db, hold.id);
    throw error;
  }
}

/** Longer than any try takes, a refund asked of Razorpay included. */
export const BOOKING_LEASE_MS = 5 * MINUTE_MS;

/** Takes the hold for this try while it books it; false while another try has it. */
async function takeLease(db: D1Database, holdId: string, now: Date): Promise<boolean> {
  const taken = await db
    .prepare(
      `UPDATE slot_holds SET booking_until = ?2
       WHERE id = ?1 AND state = 'held' AND (booking_until IS NULL OR booking_until <= ?3) RETURNING id`,
    )
    .bind(holdId, new Date(now.getTime() + BOOKING_LEASE_MS).toISOString(), now.toISOString())
    .first();
  return taken !== null;
}

async function releaseLease(db: D1Database, holdId: string): Promise<void> {
  await db.prepare("UPDATE slot_holds SET booking_until = NULL WHERE id = ?1").bind(holdId).run();
}

/**
 * Books a new visit: its row is written in the booking's own batch. A hold whose technician was switched off since is
 * booked unassigned, for ops to give to someone on the board, and they are told.
 */
async function bookNewVisit(db: D1Database, hold: HoldRow, now: Date, options: ConfirmOptions): Promise<Confirmed> {
  const visitId = crypto.randomUUID();
  const row = await newVisit(db, hold, visitId, now);
  await writeNewBooking({ db, hold, visit: { id: visitId, row }, now, options });
  return "booked";
}

/**
 * The row of a new visit, written only while its hold still waits to be booked, so a booking written twice makes one
 * visit. It is booked into the window the client picked, and a consultation keeps the window of the client's latest
 * request as the one they asked for.
 */
async function newVisit(db: D1Database, hold: HoldRow, visitId: string, now: Date): Promise<D1PreparedStatement> {
  const [{ start, end }, hours] = await Promise.all([heldVisitTimes(db, hold), reminderHoursAt(db, now)]);
  const at = now.toISOString();
  // Its technician is a draft until the evening before (./allotment-lock.ts), unless ops chose them or it replaces a
  // visit already fixed, which a client's move keeps fixed (./move-in-place.ts).
  const fixed = hold.technician_chosen === 1 || hold.moving_draft === 0;
  const draft = !fixed && bookedAsDraft(start, hold.city, now, hours) ? 1 : 0;
  return db
    .prepare(
      `INSERT INTO appointments (id, fsm_id, person_id, type, tier, window_start, window_end, technician_id, status,
         service_city, service_pincode, synced_at, first_seen_at, one_visit, asked_checked_at, asked_window,
         technician_draft)
       SELECT ?1, ?1, ?2, ?3, ?4, ?5, ?6, (SELECT id FROM technicians WHERE id = ?7 AND active = 1), 'scheduled', ?8,
         ?9, ?10, ?10, ?11, ?10,
         (SELECT r.requested_window FROM consultation_requests r
           WHERE r.person_id = ?2 AND ?3 = 'consultation' ORDER BY r.created_at DESC LIMIT 1),
         ?13
       WHERE EXISTS (SELECT 1 FROM slot_holds WHERE id = ?12 AND state = 'held')`,
    )
    .bind(
      visitId,
      hold.person_id,
      hold.type,
      hold.tier,
      start.toISOString(),
      end.toISOString(),
      hold.technician_id,
      hold.city,
      hold.pincode,
      at,
      hold.one_visit === 1 ? "booked" : null,
      hold.id,
      draft,
    );
}

/**
 * Writes a new booking in one batch with its visit's row: the hold booked as the visit, its claims let go, its payment
 * and referral linked to the visit, and the credit that pays for it redeemed. Then what follows a booking. Each
 * statement after the row names the visit only once the row is written.
 */
async function writeNewBooking({
  db,
  hold,
  visit,
  now,
  options,
}: {
  db: D1Database;
  hold: HoldRow;
  visit: { readonly id: string; readonly row: D1PreparedStatement };
  now: Date;
  options: ConfirmOptions;
}): Promise<void> {
  const at = now.toISOString();
  const visitId = "(SELECT id FROM appointments WHERE id = ?1)";
  await db.batch([
    visit.row,
    db
      .prepare(
        `UPDATE slot_holds SET state = 'booked', appointment_id = ${visitId}, updated_at = ?2
         WHERE id = ?3 AND state = 'held'`,
      )
      .bind(visit.id, at, hold.id),
    bookedAddOns(db, { holdId: hold.id, at }),
    db.prepare("DELETE FROM slot_claims WHERE hold_id = ?1").bind(hold.id),
    db
      .prepare(
        `UPDATE payments SET appointment_id = ${visitId}, updated_at = ?2
         WHERE razorpay_order_id = ?3 AND appointment_id IS NULL`,
      )
      .bind(visit.id, at, hold.razorpay_order_id),
    advanceToFit(db, { holdId: hold.id, visitId: visit.id, at }),
    // The consultation an invited friend booked, so ops' referral record names it: a one visit is theirs too.
    db
      .prepare(
        `UPDATE referral_attributions SET consultation_appointment_id = ${visitId}, updated_at = ?2
         WHERE referred_person_id = ?3 AND consultation_appointment_id IS NULL AND (?4 = 'consultation' OR ?5 = 1)`,
      )
      .bind(visit.id, at, hold.person_id, hold.type, hold.one_visit),
    ...creditRedeem(db, hold, now),
    // A first fit or a replacement puts the client on its package; a one visit's waits for the product chosen.
    ...(hold.one_visit === 1
      ? []
      : [onPackageBooked(db, { personId: hold.person_id, type: hold.type, tier: hold.tier })]),
    ...(isOwnPatch(hold.type, hold.tier)
      ? bookedPatchStatements(db, { personId: hold.person_id, visitId: visit.id, at })
      : []),
    ...visitUpkeep(db, { visits: [visit.id] }, at),
  ]);
  const booked = await bookingHoldRow(db, hold.id);
  if (booked === null) return;
  await alertIfNoCreditPaid(db, booked, options);
  await alertIfUnassigned(booked, visit.id, options);
  await afterBooked(db, booked, now, options);
}

/** A visit this booking wrote with no technician, the one it was held with switched off since: ops give it out. */
async function alertIfUnassigned(booked: HoldRow, visitId: string, options: ConfirmOptions): Promise<void> {
  if (booked.appointment_id !== visitId || booked.technician_active === 1) return;
  await options.alertOnce?.({
    key: `booked_unassigned:${visitId}`,
    message: ALERT_WORDS.booked_unassigned({ day: booked.date, visit: visitId }),
    link: "/dispatch",
  });
}

/**
 * For the batch that books a hold: the redeem of the credit that pays for it, if one does, from the credits the client
 * held when the booking was confirmed.
 */
function creditRedeem(db: D1Database, hold: HoldRow, now: Date): D1PreparedStatement[] {
  if (hold.use_credit !== 1) return [];
  const madeAt = hold.confirmed_at ?? now.toISOString();
  return [redeemCreditForBooking(db, { holdId: hold.id, personId: hold.person_id, madeAt }, now)];
}

/**
 * A credit visit booked with no credit redeemed for it, because the client had none left by then: the visit stands,
 * and ops decide what to charge.
 */
async function alertIfNoCreditPaid(db: D1Database, booked: HoldRow, options: ConfirmOptions): Promise<void> {
  if (booked.use_credit !== 1 || booked.appointment_id === null) return;
  if (await creditRedeemedFor(db, booked.appointment_id)) return;
  options.log.warn("credit_visit_without_credit", { hold_id: booked.id });
  await options.alertOnce?.({
    key: `credit_visit_without_credit:${booked.id}`,
    message: ALERT_WORDS.credit_visit_without_credit({ booking: booked.id }),
    link: paymentsTab(booked.person_id),
  });
}

/**
 * The message a new booking sends: a move's, the site's booking of a consultation or of one visit, which nothing paid
 * for, or the payment's receipt.
 */
function confirmationOf(hold: HoldRow): VisitMessageKind {
  if (hold.move_kind === "replace") return "reschedule_confirmation";
  if (hold.type === "consultation" || hold.one_visit === 1) return "consultation_confirmation";
  return "payment_receipt";
}

/**
 * What follows a new booking, each step once however often this runs: the client told, and the visit it replaces
 * cancelled. A retry after either failed runs both again, and one that has already happened changes nothing. A move
 * in place does all of this in its own batch.
 */
async function afterBooked(db: D1Database, hold: HoldRow, now: Date, options: ConfirmOptions): Promise<void> {
  const visitId = hold.appointment_id;
  if (visitId === null || hold.move_kind === "move") return;
  // Their Care person, at their first booking where no chat has given them one (docs/decisions/0131-care-people.md),
  // in one batch with the confirmation, which is written once however many tries book the hold at once.
  const message = visitMessageOnce(db, {
    personId: hold.person_id,
    appointmentId: visitId,
    kind: confirmationOf(hold),
    now,
  });
  const [, written] = await db.batch([carePersonStatement(db, hold.person_id, now), message.statement]);
  if ((written?.results.length ?? 0) > 0) await options.notify?.(message.id);
  if (hold.move_kind === "replace") await retireReplaced(db, hold, now, options);
  if (isAFitting(hold.type) && options.alertOnce !== undefined) {
    const fit = { ...hold, appointmentId: visitId, personId: hold.person_id, technicianId: hold.technician_id };
    await tellOfStockGap(db, fit, { alertOnce: options.alertOnce, now });
  }
}
