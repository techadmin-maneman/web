// A payment refunded by ops, with why: one the client made twice, as when they paid again for a fit that was owed to
// them (docs/decisions/0192-free-remakes.md), or a part of it given back as goodwill. Each goes to Razorpay under a
// receipt that a press again of the same refund shares, so it is made once
// (docs/decisions/0100-a-refund-is-made-once.md): all that is left under the payment's own, `p-<payment>`; a part
// under the key the console's drawer made when it opened, `pp-<key>`, so pressed again after a lost answer it lands
// on the receipt already used, and another part, from a drawer opened again, has its own.

import { rupees } from "@maneman/web-kit/money";
import type { PaymentsProvider } from "../../providers/payments/index.ts";
import { paymentsTab, type AlertOnce } from "../platform/alerts.ts";
import { auditStatement } from "../platform/audit.ts";
import type { Written } from "../platform/audit.ts";
import { askRefund, refundLeftToOps, refundReceipt } from "./refunds.ts";
import { REFUND_NOT_FAILED, statusIn, visitOwnPayment } from "../../config/statuses.ts";
import { paidOutsideRazorpay } from "../../policy/upi.ts";

export type PaymentRefund =
  | { readonly kind: "refunded"; readonly amount: number }
  | { readonly kind: "missing" }
  | { readonly kind: "nothing_left" }
  /** More was asked than is left of the payment. */
  | { readonly kind: "more_than_left" }
  /** A part of an advance was asked: an advance goes back only in full. */
  | { readonly kind: "in_full_only" }
  | { readonly kind: "left_to_ops" }
  | { readonly kind: "by_upi" };

type PaidRow = {
  person_id: string;
  razorpay_payment_id: string;
  amount: number;
  kind: string;
  /**
   * Refunded, asked for and not yet processed, or owed by a cancel or a no-show ruling and not yet asked for: a ruling's
   * refund comes from the visit's own payment, never its late fee.
   */
  refunded: number;
};

/** How much of the payment `p` is refunded or on its way back, in paise (PaidRow's `refunded`), in SQL. */
export const GIVEN_BACK = `(p.refunded_amount
    + COALESCE((SELECT SUM(r.amount) FROM refunds r WHERE r.payment_id = p.id AND r.status = 'created'), 0)
    + COALESCE((SELECT SUM(c.refund_amount) FROM visit_changes c
                 WHERE c.payment_id = p.id AND c.refund_amount > 0
                   AND c.razorpay_refund_id IS NULL AND c.refund_settled_at IS NULL), 0)
    + COALESCE((SELECT SUM(n.amount) FROM no_show_refunds n
                 WHERE n.appointment_id = p.appointment_id AND ${visitOwnPayment("p")} AND n.settled_at IS NULL), 0))`;

/** The client's captured payment, and how much of it is refunded or on its way back. */
export function capturedPayment(db: D1Database, paymentId: string): Promise<PaidRow | null> {
  return db
    .prepare(
      `SELECT p.person_id, p.razorpay_payment_id, p.amount, p.kind, ${GIVEN_BACK} AS refunded
       FROM payments p WHERE p.id = ?1 AND p.captured_at IS NOT NULL AND p.person_id IS NOT NULL`,
    )
    .bind(paymentId)
    .first<PaidRow>();
}

/** What is left of the payment, or a part of it, refunded with ops' reason; what came of asking Razorpay. */
export async function refundPayment(
  db: D1Database,
  deps: { readonly payments: PaymentsProvider; readonly alertOnce: AlertOnce },
  asked: {
    readonly paymentId: string;
    readonly reason: string;
    /** Part of what is left, with the key of the drawer it was asked from; absent, all that is left. */
    readonly part?: { readonly amount: number; readonly key: string };
  },
  written: Written,
): Promise<PaymentRefund> {
  const paid = await capturedPayment(db, asked.paymentId);
  if (paid === null) return { kind: "missing" };
  const left = paid.amount - paid.refunded;
  if (left <= 0) return { kind: "nothing_left" };
  if (paid.kind === "advance" && asked.part !== undefined) return { kind: "in_full_only" };
  if (asked.part !== undefined && asked.part.amount > left) return { kind: "more_than_left" };
  const amount = asked.part?.amount ?? left;
  // Paid by UPI to the bank, not through Razorpay: ops refund it the same way (docs/decisions/0209).
  if (paidOutsideRazorpay(paid.razorpay_payment_id)) return { kind: "by_upi" };
  const outcome = await askRefund(
    deps.payments,
    paid.razorpay_payment_id,
    {
      amount,
      receipt: refundReceipt(
        asked.part === undefined
          ? { kind: "payment", paymentId: asked.paymentId }
          : { kind: "payment_part", key: asked.part.key },
      ),
      notes: { payment_id: asked.paymentId, reason: asked.reason },
    },
    { record: { db, now: written.now } },
  );
  const entry = {
    surface: "ops" as const,
    actor: written.actor,
    subject: { kind: "client" as const, id: paid.person_id },
    requestId: written.requestId,
    detail: { payment: asked.paymentId, amount, reason: asked.reason },
  };
  if (outcome.kind !== "refunded") {
    // Kept as it is asked: should Razorpay have made it, its webhook brings the refund, and no later press says why.
    if (outcome.kind === "unanswered") {
      await auditStatement(db, { ...entry, action: "payment.refund_unanswered" }, written.now).run();
    }
    await deps.alertOnce({
      key: `payment_refund:${asked.paymentId}`,
      message: refundLeftToOps(outcome.kind, `${rupees(amount)} of a payment`, paid.razorpay_payment_id, amount),
      link: paymentsTab(paid.person_id),
    });
    return { kind: "left_to_ops" };
  }
  // Razorpay answered the receipt with the refund it already made: a second press before its webhook landed.
  if (outcome.refundId === null) return { kind: "nothing_left" };
  await auditStatement(db, { ...entry, action: "payment.refund" }, written.now).run();
  return { kind: "refunded", amount };
}

/**
 * The Tasks board's payment to refund, a hold let go whose refund Razorpay would not make: what is owed back in paise
 * and the Razorpay payment, for ops to refund, an erased client's included. It goes once a refund of the payment is
 * made (migration 0096's indexes).
 */
export const REFUND_OWED_LET_GO = `SELECT 'payment_to_refund' AS "group", p.id AS id, pe.id AS person_id, pe.name AS person_name,
         'let_go ' || (p.amount - p.refunded_amount) || ' ' || p.razorpay_payment_id AS detail,
         json_object('why', 'let_go', 'amount', p.amount - p.refunded_amount, 'payment', p.razorpay_payment_id) AS facts,
         h.updated_at AS since,
         NULL AS due_by, '' AS episode
    FROM payments p JOIN slot_holds h ON h.razorpay_order_id = p.razorpay_order_id
    JOIN people pe ON pe.id = h.person_id
   WHERE p.status = 'captured' AND p.appointment_id IS NULL AND h.state = 'released' AND h.refunded_at IS NULL`;

/**
 * How much of the payment `p` was asked for since its refund `r` failed, in paise. Another part asked for before it
 * failed is not counted, so a failed refund's `updated_at` stays when it failed (recordRefund, ./payments.ts).
 */
const SENT_SINCE = `(SELECT COALESCE(SUM(later.amount), 0) FROM refunds later
        WHERE later.payment_id = r.payment_id AND ${statusIn("later.status", REFUND_NOT_FAILED)}
          AND later.created_at > r.updated_at)`;

/**
 * What is still to send of the failed refund `r` of the payment `p`, in paise: less what was asked for since, and never
 * more than is left of the payment. Nothing or less once it was made again, which is a new row.
 */
export const STILL_TO_SEND = `MIN(r.amount - ${SENT_SINCE}, p.amount - ${GIVEN_BACK})`;

/**
 * And a refund Razorpay failed, until any other of its payment is asked for: a smaller one may be all the client agreed
 * to. The alert of its failure stays until someone closes it.
 */
const REFUND_OWED_FAILED = `SELECT 'payment_to_refund' AS "group", p.id AS id, pe.id AS person_id, pe.name AS person_name,
         'refund_failed ' || ${STILL_TO_SEND} || ' ' || p.razorpay_payment_id AS detail,
         json_object('why', 'refund_failed', 'amount', ${STILL_TO_SEND}, 'payment', p.razorpay_payment_id) AS facts,
         r.updated_at AS since,
         NULL AS due_by, '' AS episode
    FROM refunds r JOIN payments p ON p.id = r.payment_id
    JOIN people pe ON pe.id = p.person_id
   WHERE r.status = 'failed' AND ${SENT_SINCE} = 0 AND ${STILL_TO_SEND} > 0`;

/**
 * And a one visit's fit paid for in the app before it started, then booked for another day instead
 * (docs/decisions/0358-the-fit-is-paid-before-it-starts.md): ops give it back, or keep it against that fit, which a
 * first fit they book for the client with no payment of its own takes off the board. Any refund asked takes it off
 * too; one that failed is the row above.
 */
const REFUND_OWED_NOT_FITTED = `SELECT 'payment_to_refund' AS "group", p.id AS id, pe.id AS person_id, pe.name AS person_name,
         'not_fitted ' || (p.amount - p.refunded_amount) || ' ' || p.razorpay_payment_id AS detail,
         json_object('why', 'not_fitted', 'amount', p.amount - p.refunded_amount, 'payment', p.razorpay_payment_id) AS facts,
         f.updated_at AS since,
         NULL AS due_by, '' AS episode
    FROM fit_approvals f JOIN appointments a ON a.id = f.appointment_id
    JOIN payments p ON p.razorpay_payment_id = f.razorpay_payment_id
    JOIN people pe ON pe.id = p.person_id
   WHERE f.state = 'paid' AND a.one_visit = 'declined' AND p.status = 'captured' AND p.amount > p.refunded_amount
     AND NOT EXISTS (SELECT 1 FROM refunds r WHERE r.payment_id = p.id)
     AND NOT EXISTS (
       SELECT 1 FROM appointments later
        WHERE later.person_id = a.person_id AND later.type = 'first_fit' AND later.id <> a.id
          AND later.deleted_at IS NULL AND later.status <> 'cancelled' AND later.first_seen_at > f.paid_at
          AND NOT EXISTS (SELECT 1 FROM payments own WHERE own.appointment_id = later.id)
     )`;

/** Every payment the Tasks board asks ops to refund. */
export const REFUNDS_OWED = [REFUND_OWED_LET_GO, REFUND_OWED_FAILED, REFUND_OWED_NOT_FITTED] as const;
