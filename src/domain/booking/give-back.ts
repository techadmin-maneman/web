// Letting a hold go that cannot be kept, and refunding, once, what was paid for it.

import type { PaymentsProvider } from "../../providers/payments/index.ts";
import { refundedMessage, type AutoRefundReason } from "../money/auto-refunds.ts";
import { beforeAsking, type BeforeAsking } from "../money/refund-asks.ts";
import { RefundNotKept, refundReceipt, type RefundOutcome } from "../money/refunds.ts";
import { askWhereFree } from "../money/system-refunds.ts";
import {
  type ConfirmOptions,
  type HoldRow,
  bookingHoldRow,
  type RefundablePayment,
  refundableFor,
  type BookingBasis,
  type BookingContext,
} from "./booked-hold.ts";
import { PAYMENT_REFUNDED, statusIn } from "../../config/statuses.ts";

/** What giving a hold back did with the money. */
type GivenBack =
  | { readonly kind: "refunded"; readonly paymentId: string; readonly amount: number }
  | { readonly kind: "refunded_before"; readonly paymentId: string }
  | { readonly kind: "nothing_paid" }
  | { readonly kind: "booked" };

/**
 * A refund the hold's let-go could not finish, and the hold still holds its time: Razorpay refused it, so nothing has
 * gone back; or it did not say, twice, whether it refunded, so the refund may have been made. Asking again is safe,
 * under the hold's receipt (src/domain/money/refunds.ts).
 */
export class RefundNotDone extends Error {
  readonly outcome: "refused" | "unanswered";
  readonly paymentId: string;
  readonly amount: number;
  /** The client the payment is owed back to. */
  readonly personId: string;

  constructor(
    outcome: "refused" | "unanswered",
    payment: { readonly id: string; readonly amount: number; readonly personId: string },
    cause: unknown,
  ) {
    super(
      outcome === "refused"
        ? `Razorpay refused the refund of ${payment.id}`
        : `Razorpay did not answer the refund of ${payment.id}`,
      { cause },
    );
    this.outcome = outcome;
    this.paymentId = payment.id;
    this.amount = payment.amount;
    this.personId = payment.personId;
  }
}

/**
 * Lets a hold go, and refunds, once, what is left of any payment taken for it. Says what it did with the money; throws
 * RefundNotDone, and keeps the hold, when Razorpay will not refund it or will not say whether it
 * did. `alongside` is written in the same batch as the hold is let go, such as ops' audit entry; `ifRefunded` is
 * written in that batch only when this call made the refund.
 */
export async function giveBack(
  basis: BookingBasis,
  holdId: string,
  reason: string,
  written: {
    readonly alongside?: readonly D1PreparedStatement[];
    readonly ifRefunded?: readonly D1PreparedStatement[];
  } = {},
): Promise<GivenBack> {
  const { db, payments, now } = basis;
  const { alongside = [], ifRefunded = [] } = written;
  const hold = await bookingHoldRow(db, holdId);
  if (hold === null) throw new Error("no such hold to give back");
  if (hold.state === "booked") return { kind: "booked" };
  const payment = await refundableFor(db, hold.razorpay_order_id);
  const given: GivenBack =
    payment === null
      ? await nothingToRefund(db, hold.razorpay_order_id)
      : await refundOnce({ db, payments, holdId: hold.id, payment, now, reason });
  await db.batch([
    db.prepare("DELETE FROM slot_claims WHERE hold_id = ?1").bind(hold.id),
    db
      .prepare("UPDATE slot_holds SET state = 'released', updated_at = ?1 WHERE id = ?2 AND state = 'held'")
      .bind(now.toISOString(), hold.id),
    ...alongside,
    ...(given.kind === "refunded" ? ifRefunded : []),
  ]);
  return given;
}

/** Each reason as Razorpay's notes on the refund give it. */
export const AUTO_REFUND_NOTES: Readonly<Record<AutoRefundReason, string>> = {
  lapsed: "the hold had lapsed",
  not_movable: "the visit could no longer be moved",
};

/** Marks a hold as refunded by the booking itself, which ops read on the client's Visits tab. */
export const autoRefundMarked = (db: D1Database, holdId: string, reason: AutoRefundReason): D1PreparedStatement =>
  db.prepare("UPDATE slot_holds SET auto_refund_reason = ?2 WHERE id = ?1").bind(holdId, reason);

/**
 * Lets go a hold the booking could not keep: one paid after it lapsed, or a move whose visit has begun. A payment
 * refunded here is marked as refunded by the booking itself, and the client is told, both in the batch that lets the
 * hold go.
 */
export async function giveBackUnkept(
  context: BookingContext,
  hold: HoldRow,
  reason: AutoRefundReason,
): Promise<GivenBack> {
  const { db, now } = context;
  const message = refundedMessage(db, { personId: hold.person_id, holdId: hold.id, now });
  const given = await giveBack(context, hold.id, AUTO_REFUND_NOTES[reason], {
    ifRefunded: [autoRefundMarked(db, hold.id, reason), message.statement],
  });
  if (given.kind === "refunded") await tellOfRefund(message.id, context);
  return given;
}

/** Queues the client's message of a refund. One the queue refuses is in the outbox, and the sweeper sends it. */
async function tellOfRefund(messageId: string, options: ConfirmOptions): Promise<void> {
  try {
    await options.notify?.(messageId);
  } catch (error) {
    options.log.warn("refund_message_not_queued", { message_id: messageId, error });
  }
}

/** What letting go a hold with no captured payment did with the money: nothing, or it was refunded before, by ops. */
async function nothingToRefund(db: D1Database, orderId: string | null): Promise<GivenBack> {
  if (orderId === null) return { kind: "nothing_paid" };
  const refunded = await db
    .prepare(
      `SELECT razorpay_payment_id FROM payments
       WHERE razorpay_order_id = ?1 AND ${statusIn("status", PAYMENT_REFUNDED)} ORDER BY created_at LIMIT 1`,
    )
    .bind(orderId)
    .first<{ razorpay_payment_id: string }>();
  if (refunded === null) return { kind: "nothing_paid" };
  return { kind: "refunded_before", paymentId: refunded.razorpay_payment_id };
}

async function refundOnce({
  db,
  payments,
  holdId,
  payment,
  now,
  reason,
}: {
  db: D1Database;
  payments: PaymentsProvider;
  holdId: string;
  payment: RefundablePayment;
  now: Date;
  reason: string;
}): Promise<GivenBack> {
  // The refund is claimed on the hold before it is asked for, so a repeated message cannot ask twice.
  const claimedFor = await db
    .prepare("UPDATE slot_holds SET refunded_at = ?1 WHERE id = ?2 AND refunded_at IS NULL RETURNING person_id")
    .bind(now.toISOString(), holdId)
    .first<string>("person_id");
  if (claimedFor === null) return { kind: "refunded_before", paymentId: payment.razorpay_payment_id };
  // Let go, so the refund can be asked for again: its receipt keeps Razorpay from making it twice.
  const letGo = () => db.prepare("UPDATE slot_holds SET refunded_at = NULL WHERE id = ?1").bind(holdId).run();
  let outcome: RefundOutcome | null = null;
  try {
    const asked = await askedForHold(db, payments, { holdId, payment, reason }, now);
    outcome = asked.outcome;
    for (const statement of asked.ended) await statement.run();
  } catch (error) {
    // One Razorpay has made keeps its mark: a hold whose money went back is never booked.
    if (!(error instanceof RefundNotKept) && outcome?.kind !== "refunded") await letGo();
    throw error;
  }
  if (outcome.kind === "refunded") {
    return { kind: "refunded", paymentId: payment.razorpay_payment_id, amount: payment.amount };
  }
  await letGo();
  const refund = { id: payment.razorpay_payment_id, amount: payment.amount, personId: claimedFor };
  throw new RefundNotDone(outcome.kind, refund, outcome.error);
}

/** The hold ?9's refund is claimed on it, and still to be made. */
const CLAIMED = "EXISTS (SELECT 1 FROM slot_holds h WHERE h.id = ?9 AND h.refunded_at IS NOT NULL)";

/**
 * The hold's refund asked for under its payment's claim (src/domain/money/refund-asks.ts). Where another refund of the
 * payment is being sent it may be made by that one, so it is told as one with no answer.
 */
async function askedForHold(
  db: D1Database,
  payments: PaymentsProvider,
  hold: { readonly holdId: string; readonly payment: RefundablePayment; readonly reason: string },
  now: Date,
): Promise<{ readonly outcome: RefundOutcome; readonly ended: readonly D1PreparedStatement[] }> {
  const { holdId, payment, reason } = hold;
  const receipt = refundReceipt({ kind: "hold", holdId });
  const before = await beforeAsking(db, payment.id, receipt);
  if (before?.answer === "made") return { outcome: { kind: "refunded", refundId: null }, ended: [] };
  const ask = (standing: BeforeAsking) => ({
    before: standing,
    ...{ paymentId: payment.id, key: receipt, receipt, amount: payment.amount },
    notes: { hold_id: holdId, reason },
    stillOwed: { sql: CLAIMED, id: holdId },
  });
  const asked = before === null ? null : await askWhereFree(db, payments, ask(before), now);
  const held = new Error("another refund of the payment is being sent");
  return asked ?? { outcome: { kind: "unanswered", error: held }, ended: [] };
}
