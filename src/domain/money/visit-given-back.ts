// What a client paid for a visit whose work was not done, given back in full at its close: a fit decided against, or a
// patch of their own too worn to service (docs/decisions/0406-service-your-own-patch.md). Asked for under the visit's
// own receipt, so a close the phone sends again gives nothing back twice (docs/decisions/0100-a-refund-is-made-once.md).

import { PAYMENT_TAKEN, REFUND_NOT_FAILED, statusIn, visitOwnPayment } from "../../config/statuses.ts";
import { rupees } from "@maneman/web-kit/money";
import type { PaymentsProvider } from "../../providers/payments/index.ts";
import { queueMessageOnce } from "../messages/queued-messages.ts";
import type { AlertOnce } from "../platform/alerts.ts";
import { addOnsGoneWithVisit } from "./add-on-refunds.ts";
import { restoreRedeemedIf } from "./credits.ts";
import { CANNOT_SERVICE } from "../../policy/in-job-steps.ts";
import { closeLinkUnpaid } from "./payment-link-close.ts";
import type { LinkDeps } from "./payment-links.ts";
import { GIVEN_BACK } from "./refund-asks.ts";
import { askRefund, refundLeftToOps, refundReceipt } from "./refunds.ts";

/** How to give a payment back, and to tell ops where Razorpay will not. */
export interface GivingBack {
  readonly payments: PaymentsProvider;
  readonly alertOnce: AlertOnce;
}

/**
 * Gives back what is left of a payment, and tells the client once it is on its way, a close sent again because the
 * last one stopped in between included. One Razorpay refuses, or will not say it made, is left to ops, told once.
 */
export async function giveBackInFull(
  db: D1Database,
  deps: GivingBack,
  paid: { readonly appointmentId: string; readonly razorpayPaymentId: string },
  now: Date,
): Promise<void> {
  const { appointmentId, razorpayPaymentId } = paid;
  const key = `fit_refund:${appointmentId}`;
  const payment = await db
    .prepare(
      `SELECT p.amount - ${GIVEN_BACK} AS left,
         EXISTS (SELECT 1 FROM refunds r WHERE r.payment_id = p.id AND ${statusIn("r.status", REFUND_NOT_FAILED)}) AS asked,
         EXISTS (SELECT 1 FROM alerts WHERE key = ?2 AND resolved_at IS NULL AND unanswered = 1) AS may_be_made
       FROM payments p WHERE p.razorpay_payment_id = ?1 AND ${statusIn("p.status", PAYMENT_TAKEN)}`,
    )
    .bind(razorpayPaymentId, key)
    .first<{ left: number; asked: number; may_be_made: number }>();
  if (payment === null) return;
  if (payment.left <= 0) {
    if (payment.asked === 1) await toldOfRefund(db, appointmentId, now);
    return;
  }
  const refund = {
    amount: payment.left,
    notes: { appointment_id: appointmentId },
    receipt: refundReceipt({ kind: "not_fitted", appointmentId }),
  };
  const outcome = await askRefund(deps.payments, razorpayPaymentId, refund, {
    askedBefore: payment.may_be_made === 1,
    record: { db, now },
  });
  if (outcome.kind === "refunded") {
    await toldOfRefund(db, appointmentId, now);
    return;
  }
  const what = `${rupees(payment.left)} for visit ${appointmentId}`;
  await deps.alertOnce({
    key,
    ...refundLeftToOps(outcome.kind, what, razorpayPaymentId, payment.left),
  });
}

/**
 * A service closed as "Can't be serviced": the payment made for it goes back in full, or the credit it was booked on,
 * each once, and a link not yet paid closes; one had free by a code owes nothing. Its add-ons fall away with it, each
 * link's payment given back apart from the visit's own.
 */
export async function refundUnserviced(
  db: D1Database,
  deps: GivingBack & Pick<LinkDeps, "log">,
  appointmentId: string,
  now: Date,
): Promise<void> {
  await closeLinkUnpaid(db, deps, appointmentId, now);
  await addOnsGoneWithVisit(db, deps, appointmentId, now);
  await restoreRedeemedIf(db, appointmentId, now, { sql: "TRUE", values: [] }).run();
  const paid = await db
    .prepare(
      `SELECT razorpay_payment_id FROM payments
       WHERE appointment_id = ?1 AND ${visitOwnPayment("payments")} AND ${statusIn("status", PAYMENT_TAKEN)}
       ORDER BY status = 'refunded', created_at LIMIT 1`,
    )
    .bind(appointmentId)
    .first<{ razorpay_payment_id: string }>();
  if (paid === null) return;
  await giveBackInFull(db, deps, { appointmentId, razorpayPaymentId: paid.razorpay_payment_id }, now);
}

/**
 * A link made, or its payment landed, as or after its visit closed as one that couldn't be serviced: the link closes
 * unpaid, or the payment goes back too.
 */
export async function refundIfUnserviced(
  db: D1Database,
  deps: GivingBack & Pick<LinkDeps, "log">,
  appointmentId: string,
  now: Date,
): Promise<void> {
  const unserviced = await db
    .prepare("SELECT 1 FROM visit_outcomes WHERE appointment_id = ?1 AND partial_reason = ?2")
    .bind(appointmentId, CANNOT_SERVICE)
    .first();
  if (unserviced !== null) await refundUnserviced(db, deps, appointmentId, now);
}

/** The client's word that the visit's payment is on its way back, queued once. */
async function toldOfRefund(db: D1Database, appointmentId: string, now: Date): Promise<void> {
  const visit = await db
    .prepare("SELECT person_id FROM appointments WHERE id = ?1")
    .bind(appointmentId)
    .first<{ person_id: string }>();
  if (visit === null) return;
  const subject = { kind: "appointment", id: appointmentId };
  const at = now.toISOString();
  const told = { id: crypto.randomUUID(), personId: visit.person_id, kind: "fit_refunded", subject, at } as const;
  await queueMessageOnce(db, told).run();
}
