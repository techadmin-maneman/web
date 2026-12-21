// An add-on's money going back (docs/decisions/0428-add-ons.md): what its own link took, or its part of the visit's
// payment, each under a receipt of its own, so a call made again gives nothing back twice
// (docs/decisions/0100-a-refund-is-made-once.md); one Razorpay refuses, or will not say it made, is left to ops, told
// once. Taken off by the technician (./add-on-taken-off.ts), or gone with a visit that couldn't be serviced.

import { rupees } from "@maneman/web-kit/money";
import { PAYMENT_TAKEN, statusIn } from "../../config/statuses.ts";
import { addOnsFallAway } from "../booking/add-ons.ts";
import { paymentsTab } from "../platform/alerts.ts";
import { cancelAtRazorpay, type ClosingDeps } from "./payment-link-close.ts";
import { GIVEN_BACK } from "./payment-refunds.ts";
import { askRefund, refundLeftToOps, refundReceipt } from "./refunds.ts";

/** A payment the client made, what is left of it in paise, and our ID for it; null for none taken. */
export interface Taken {
  readonly id: string;
  readonly razorpayPaymentId: string;
  readonly left: number;
}

export const TAKEN_COLUMNS = `p.id, p.razorpay_payment_id AS razorpayPaymentId, p.amount - ${GIVEN_BACK} AS left`;

/** The payment that paid the add-on's own link. */
function paidByLink(db: D1Database, razorpayPaymentId: string): Promise<Taken | null> {
  return db
    .prepare(
      `SELECT ${TAKEN_COLUMNS} FROM payments p
       WHERE p.razorpay_payment_id = ?1 AND ${statusIn("p.status", PAYMENT_TAKEN)}`,
    )
    .bind(razorpayPaymentId)
    .first<Taken>();
}

/** What to give back of a payment, and what to tell ops of it where Razorpay will not. */
interface GivenBack {
  readonly payment: Taken;
  readonly amount: number;
  readonly receipt: string;
  readonly appointmentId: string;
  readonly personId: string;
  readonly what: string;
}

export async function giveBack(db: D1Database, deps: ClosingDeps, back: GivenBack, now: Date): Promise<void> {
  const amount = Math.min(back.amount, back.payment.left);
  if (amount <= 0) return;
  const refund = { amount, receipt: back.receipt, notes: { appointment_id: back.appointmentId } };
  const outcome = await askRefund(deps.payments, back.payment.razorpayPaymentId, refund, { record: { db, now } });
  if (outcome.kind === "refunded") {
    deps.log.info("add_on_refunded", { appointment_id: back.appointmentId, amount });
    return;
  }
  await deps.alertOnce({
    key: `add_on_refund:${back.receipt}`,
    message: refundLeftToOps(
      outcome.kind,
      `${rupees(amount)} for ${back.what}`,
      back.payment.razorpayPaymentId,
      amount,
    ),
    link: paymentsTab(back.personId),
  });
}

/** All that is left of the payment that paid an add-on's own link, under that payment's own receipt. */
export async function giveBackLink(
  db: D1Database,
  deps: ClosingDeps,
  link: Omit<GivenBack, "payment" | "amount" | "receipt"> & { readonly razorpayPaymentId: string },
  now: Date,
): Promise<void> {
  const payment = await paidByLink(db, link.razorpayPaymentId);
  if (payment === null) return;
  const receipt = refundReceipt({ kind: "payment", paymentId: payment.id });
  await giveBack(db, deps, { ...link, payment, amount: payment.left, receipt }, now);
}

/**
 * Every add-on on a visit closed as one that couldn't be serviced falls away with it: links not yet paid close, at
 * Razorpay too, and each one paid goes back in full under its own payment's receipt. What was booked with the visit
 * goes back with the visit's own payment (./visit-given-back.ts).
 */
export async function addOnsGoneWithVisit(
  db: D1Database,
  deps: ClosingDeps,
  appointmentId: string,
  now: Date,
): Promise<void> {
  const at = now.toISOString();
  const [, closed] = await db.batch<{ razorpay_link_id: string | null; person_id: string }>([
    addOnsFallAway(db, appointmentId, at),
    db
      .prepare(
        `UPDATE payment_links SET cancelled_at = ?2, updated_at = ?2
         WHERE appointment_id = ?1 AND add_on IS NOT NULL AND paid_at IS NULL AND cancelled_at IS NULL
         RETURNING razorpay_link_id, (SELECT person_id FROM appointments WHERE id = appointment_id) AS person_id`,
      )
      .bind(appointmentId, at),
  ]);
  for (const link of closed?.results ?? []) {
    if (link.razorpay_link_id === null) continue;
    const closing = { appointmentId, personId: link.person_id, razorpayLinkId: link.razorpay_link_id };
    await cancelAtRazorpay(db, deps, closing, now);
  }
  const paid = await db
    .prepare(
      `SELECT l.razorpay_payment_id, a.person_id, o.name FROM payment_links l
       JOIN appointments a ON a.id = l.appointment_id
       JOIN add_ons o ON o.code = l.add_on
       WHERE l.appointment_id = ?1 AND l.paid_at IS NOT NULL AND l.razorpay_payment_id IS NOT NULL
       ORDER BY l.created_at`,
    )
    .bind(appointmentId)
    .all<{ razorpay_payment_id: string; person_id: string; name: string }>();
  for (const link of paid.results) {
    const what = `${link.name.toLowerCase()} at visit ${appointmentId}`;
    const back = { razorpayPaymentId: link.razorpay_payment_id, appointmentId, personId: link.person_id, what };
    await giveBackLink(db, deps, back, now);
  }
}
