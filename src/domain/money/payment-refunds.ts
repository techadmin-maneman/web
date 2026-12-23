// A payment refunded by ops, with why: one the client made twice, as when they paid again for a fit that was owed to
// them (docs/decisions/0192-free-remakes.md), or a part of it given back as goodwill. Each goes to Razorpay under a
// receipt that a press again of the same refund shares, so it is made once
// (docs/decisions/0100-a-refund-is-made-once.md): all that is left under the payment's own, `p-<payment>`, or
// `p1-<payment>` once one refund of it has failed, `p2-` once two have; a part under the key the console's drawer made
// when it opened, `pp-<key>`, so pressed again after a lost answer it lands on the receipt already used, and another
// part, from a drawer opened again, has its own. Each is claimed first (./refund-asks.ts), so one sent from another
// drawer since this one opened refuses it.

import { rupees } from "@maneman/web-kit/money";
import type { PaymentsProvider } from "../../providers/payments/index.ts";
import { paymentsTab, type AlertOnce } from "../platform/alerts.ts";
import { auditStatement } from "../platform/audit.ts";
import type { Written } from "../platform/audit.ts";
import { askRefund, paymentRefundAlert, refundLeftToOps, refundReceipt } from "./refunds.ts";
import { anotherUnanswered, ASKED_BACK, askedFrom, claimRefund, endRefundAsk } from "./refund-asks.ts";
import { FAILED, GIVEN_BACK, REFUNDS_HELD } from "./refund-asks.ts";
import type { RefundAsk, RefundsSoFar } from "./refund-asks.ts";
import { paidOutsideRazorpay } from "../../policy/upi.ts";

export type PaymentRefund =
  | { readonly kind: "refunded"; readonly amount: number }
  | { readonly kind: "missing" }
  | { readonly kind: "nothing_left" }
  /** Another was asked for and Razorpay has not said whether it made it, or was made though the sum reads the same. */
  | { readonly kind: "may_be_on_its_way" }
  /** Another refund was sent or failed since the drawer opened, or the drawer did not say what it saw. */
  | { readonly kind: "changed" }
  /** The drawer asked for another sum before, which may have been made. */
  | { readonly kind: "asked_another_sum" }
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
  /** How many refunds of it failed. */
  failed: number;
  /** How many refunds of it we hold, whatever became of them. */
  held: number;
};

/** The client's captured payment, and how much of it is refunded or on its way back. */
export function capturedPayment(db: D1Database, paymentId: string): Promise<PaidRow | null> {
  return db
    .prepare(
      `SELECT p.person_id, p.razorpay_payment_id, p.amount, p.kind, ${GIVEN_BACK} AS refunded,
         ${FAILED} AS failed, ${REFUNDS_HELD} AS held
       FROM payments p WHERE p.id = ?1 AND p.captured_at IS NOT NULL AND p.person_id IS NOT NULL`,
    )
    .bind(paymentId)
    .first<PaidRow>();
}

/**
 * Why the drawer's refund is not asked for, as the lists it goes back to show it. All of the payment has gone back, or
 * this drawer's own press did it, its answer lost. The sum and the failures stand as it saw them, so what refused it is
 * its own ask for another sum, or another refund that is or may be on its way. Else they have changed.
 */
async function whyRefused(
  db: D1Database,
  ask: Pick<RefundAsk, "paymentId" | "key" | "seen"> & { readonly amount: number | null },
): Promise<PaymentRefund> {
  const { seen, amount } = ask;
  const [paid, own] = await Promise.all([capturedPayment(db, ask.paymentId), askedFrom(db, ask)]);
  if (paid === null) return { kind: "missing" };
  if (paid.refunded >= paid.amount) return { kind: "nothing_left" };
  if (paid.refunded === seen.given_back && paid.failed === seen.failed) {
    const another = own !== null && amount !== null && amount !== own.amount;
    return { kind: another ? "asked_another_sum" : "may_be_on_its_way" };
  }
  const ownMade = own?.another === 0 && paid.refunded === seen.given_back + own.amount;
  return { kind: ownMade ? "nothing_left" : "changed" };
}

/** What is left of the payment, or a part of it, refunded with ops' reason; what came of asking Razorpay. */
export async function refundPayment(
  db: D1Database,
  deps: { readonly payments: PaymentsProvider; readonly alertOnce: AlertOnce },
  asked: {
    readonly paymentId: string;
    readonly reason: string;
    /** Part of what is left; absent, all that is left. */
    readonly part?: number;
    /** The drawer it was asked from: the key it made, and the refunds it saw, as it opened. */
    readonly drawer?: { readonly key: string; readonly seen: RefundsSoFar };
  },
  written: Written,
): Promise<PaymentRefund> {
  const paid = await capturedPayment(db, asked.paymentId);
  if (paid === null) return { kind: "missing" };
  const left = paid.amount - paid.refunded;
  if (left <= 0) return { kind: "nothing_left" };
  if (paid.kind === "advance" && asked.part !== undefined) return { kind: "in_full_only" };
  // Paid by UPI to the bank, not through Razorpay: ops refund it the same way (docs/decisions/0209).
  if (paidOutsideRazorpay(paid.razorpay_payment_id)) return { kind: "by_upi" };
  const { drawer } = asked;
  if (drawer === undefined) return { kind: "changed" };
  const { paymentId } = asked;
  if (paid.refunded !== drawer.seen.given_back) {
    return whyRefused(db, { paymentId, ...drawer, amount: null });
  }
  if (asked.part !== undefined && asked.part > left) return { kind: "more_than_left" };
  const amount = asked.part ?? left;
  // A part that is all that is left is the whole, so the same sum always has the same receipt.
  const receipt = refundReceipt(
    amount === left
      ? { kind: "payment", paymentId: asked.paymentId, held: paid.held }
      : { kind: "payment_part", key: drawer.key },
  );
  const claimed = await claimRefund(db, { paymentId, ...drawer, amount, receipt, held: paid.held }, written.now);
  if (claimed === null) return whyRefused(db, { paymentId, ...drawer, amount });
  const outcome = await askRefund(
    deps.payments,
    paid.razorpay_payment_id,
    { amount, receipt, notes: { payment_id: asked.paymentId, reason: asked.reason } },
    { askedBefore: claimed.askedBefore, record: { db, now: written.now } },
  );
  const entry = {
    surface: "ops" as const,
    actor: written.actor,
    subject: { kind: "client" as const, id: paid.person_id },
    requestId: written.requestId,
    detail: { payment: asked.paymentId, amount, reason: asked.reason },
  };
  // Kept as it is asked: should Razorpay have made it, its webhook brings the refund, and no later press says why.
  const keepUnanswered = () => auditStatement(db, { ...entry, action: "payment.refund_unanswered" }, written.now).run();
  // Razorpay made it already, by an ask it gave no answer to, and its webhook has not landed. The ask is left open, as
  // one is where Razorpay gave no answer or the asking threw: the payment is held until the webhook is likely in, or
  // another part could go too.
  if (outcome.kind === "refunded" && outcome.refundId === null) {
    await keepUnanswered();
    return { kind: "nothing_left" };
  }
  if (outcome.kind === "unanswered") await keepUnanswered();
  else {
    const answer = outcome.kind === "refunded" ? "made" : "refused";
    await endRefundAsk(db, { key: drawer.key, at: written.now, answer }).run();
  }
  if (outcome.kind !== "refunded") {
    // Read as the answer comes: another ask may have gone unanswered meanwhile, and be why this one was refused.
    const doubted = outcome.kind === "unanswered" || (await anotherUnanswered(db, paymentId, drawer.key));
    const told = doubted ? "unanswered" : "refused";
    await deps.alertOnce({
      key: paymentRefundAlert(told, asked.paymentId, receipt),
      ...refundLeftToOps(told, `${rupees(amount)} of a payment`, paid.razorpay_payment_id, amount),
      link: paymentsTab(paid.person_id),
    });
    return { kind: "left_to_ops" };
  }
  await auditStatement(db, { ...entry, action: "payment.refund" }, written.now).run();
  return { kind: "refunded", amount };
}

/** The hold `h` of the payment `p` was let go, and its refund is still to be made. */
const LET_GO = "p.status = 'captured' AND p.appointment_id IS NULL AND h.state = 'released' AND h.refunded_at IS NULL";

/**
 * The Tasks board's payment to refund, a hold let go whose refund Razorpay would not make: what is owed back in paise
 * and the Razorpay payment, for ops to refund, an erased client's included. It goes once a refund of the payment is
 * made (migration 0096's indexes).
 */
export const REFUND_OWED_LET_GO = `SELECT 'payment_to_refund' AS "group", p.id AS id, pe.id AS person_id, pe.name AS person_name,
         'let_go ' || (p.amount - p.refunded_amount) || ' ' || p.razorpay_payment_id AS detail,
         json_object('why', 'let_go', 'amount', p.amount - p.refunded_amount, 'payment', p.razorpay_payment_id,
           'failed', NULL, 'sent', NULL) AS facts,
         h.updated_at AS since,
         NULL AS due_by, '' AS episode
    FROM payments p JOIN slot_holds h ON h.razorpay_order_id = p.razorpay_order_id
    JOIN people pe ON pe.id = h.person_id
   WHERE ${LET_GO}`;

/**
 * Whether the refund `e` may make good one that failed before it. An add-on's and a dispute's never do: each is owed for
 * itself, so sending it leaves the other still to send (migration 0319).
 */
const makesGood = (e: string) => `${e}.left_closed IS NULL AND COALESCE(${e}.gave_back, 'other') = 'other'`;

/**
 * What the payment `p`'s refunds leave owed, one row for each run of them up to the last: a refund made takes its
 * amount off, and one that fails puts it back, so one that made another again and failed too is owed once. The largest
 * run is what is owed, and starts at the failure it is owed since. What Finance closed for less is out of it
 * (migration 0318).
 */
const OWED_RUNS = `SELECT at, SUM(owed) OVER (ORDER BY at DESC, owed DESC, id ROWS UNBOUNDED PRECEDING) AS run
    FROM (SELECT e.id, e.created_at AS at, -e.amount AS owed FROM refunds e
           WHERE e.payment_id = p.id AND ${makesGood("e")}
          UNION ALL
          SELECT e.id, MAX(e.updated_at, e.created_at), e.amount FROM refunds e
           WHERE e.payment_id = p.id AND e.status = 'failed' AND e.left_closed IS NOT 'failed')`;

const OWED = `(SELECT COALESCE(MAX(run), 0) FROM (${OWED_RUNS}))`;

/** What is still to send of the payment `p`'s failed refunds, in paise: never more than is left of the payment. */
export const LEFT_TO_SEND = `MAX(0, MIN(${OWED}, p.amount - ${GIVEN_BACK}))`;

/**
 * The same as ops are told of it when a refund fails: a cancel or a ruling still to hear that its own refund was made
 * takes nothing off, as that may be the one that failed.
 */
export const LEFT_TO_TELL = `MAX(0, MIN(${OWED}, p.amount - ${ASKED_BACK}))`;

/** What is still to send of the one failed refund `r` of the payment `p`: what is sent makes good the oldest first. */
export const STILL_TO_SEND = `IIF(r.left_closed = 'failed', 0, MAX(0, MIN(r.amount, ${LEFT_TO_SEND}
    - (SELECT COALESCE(SUM(newer.amount), 0) FROM refunds newer
        WHERE newer.payment_id = r.payment_id AND newer.status = 'failed' AND newer.left_closed IS NOT 'failed'
          AND (newer.updated_at, newer.id) > (r.updated_at, r.id)))))`;

/** What was sent of the payment `o` since its refund failed, by `of` its refunds. */
const sentSince = (of: string) => `(SELECT ${of} FROM refunds s
    WHERE s.payment_id = o.id AND s.status <> 'failed' AND ${makesGood("s")} AND s.created_at > o.failed_at)`;

/**
 * And a payment whose refund Razorpay failed, until as much has been sent as failed, or Finance close it for less: what
 * failed and what was sent since, null until some was. One whose hold was let go is the row above, which asks for all
 * of it. After a closing, a later failure is a task of its own, by the closing's ID.
 */
export const REFUND_OWED_FAILED = `SELECT 'payment_to_refund' AS "group", o.id AS id, pe.id AS person_id, pe.name AS person_name,
         'refund_failed ' || o.left_to_send || ' ' || o.razorpay_payment_id AS detail,
         json_object('why', 'refund_failed', 'amount', o.left_to_send, 'payment', o.razorpay_payment_id,
           'failed', json_object('amount', o.owed + COALESCE(${sentSince("SUM(s.amount)")}, 0), 'at', o.failed_at),
           'sent', json(CASE WHEN ${sentSince("COUNT(*)")} > 0 THEN json_object(
             'amount', ${sentSince("SUM(s.amount)")}, 'at', ${sentSince("MAX(s.created_at)")}) END)) AS facts,
         o.failed_at AS since,
         NULL AS due_by,
         COALESCE((SELECT c.id FROM task_closures c
                    WHERE c.task_group = 'payment_to_refund' AND c.subject_id = o.id), '') AS episode
    FROM (SELECT p.id, p.person_id, p.razorpay_payment_id, ${OWED} AS owed, ${LEFT_TO_SEND} AS left_to_send,
            (SELECT at FROM (${OWED_RUNS}) ORDER BY run DESC, at DESC LIMIT 1) AS failed_at
            FROM payments p
           WHERE p.id IN (SELECT payment_id FROM refunds WHERE status = 'failed')
             AND NOT EXISTS (SELECT 1 FROM slot_holds h WHERE h.razorpay_order_id = p.razorpay_order_id AND ${LET_GO})) o
    JOIN people pe ON pe.id = o.person_id
   WHERE o.left_to_send > 0`;

/** Every refund of the payment as it stood when Finance closed what was left, for the closing's own batch. */
export const leftClosedStatement = (db: D1Database, paymentId: string, closing: string): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE refunds SET left_closed = IIF(status = 'failed', 'failed', 'sent')
       WHERE payment_id = ?1 AND EXISTS (SELECT 1 FROM task_closures c WHERE c.id = ?2)`,
    )
    .bind(paymentId, closing);

/**
 * And a one visit's fit paid for in the app before it started, then booked for another day instead
 * (docs/decisions/0358-the-fit-is-paid-before-it-starts.md): ops give it back, or keep it against that fit, which a
 * first fit they book for the client with no payment of its own takes off the board. Any refund asked takes it off
 * too; one that failed is the row above, and one the system still owes goes by itself (./refunds-owed.ts).
 */
const REFUND_OWED_NOT_FITTED = `SELECT 'payment_to_refund' AS "group", p.id AS id, pe.id AS person_id, pe.name AS person_name,
         'not_fitted ' || (p.amount - p.refunded_amount) || ' ' || p.razorpay_payment_id AS detail,
         json_object('why', 'not_fitted', 'amount', p.amount - p.refunded_amount, 'payment', p.razorpay_payment_id,
           'failed', NULL, 'sent', NULL) AS facts,
         f.updated_at AS since,
         NULL AS due_by, '' AS episode
    FROM fit_approvals f JOIN appointments a ON a.id = f.appointment_id
    JOIN payments p ON p.razorpay_payment_id = f.razorpay_payment_id
    JOIN people pe ON pe.id = p.person_id
   WHERE f.state = 'paid' AND a.one_visit = 'declined' AND p.status = 'captured' AND p.amount > p.refunded_amount
     AND NOT EXISTS (SELECT 1 FROM refunds r WHERE r.payment_id = p.id)
     AND NOT EXISTS (SELECT 1 FROM refunds_owed w WHERE w.payment_id = p.id AND w.settled_at IS NULL)
     AND NOT EXISTS (
       SELECT 1 FROM appointments later
        WHERE later.person_id = a.person_id AND later.type = 'first_fit' AND later.id <> a.id
          AND later.deleted_at IS NULL AND later.status <> 'cancelled' AND later.first_seen_at > f.paid_at
          AND NOT EXISTS (SELECT 1 FROM payments own WHERE own.appointment_id = later.id)
     )`;

/** Every payment the Tasks board asks ops to refund. */
export const REFUNDS_OWED = [REFUND_OWED_LET_GO, REFUND_OWED_FAILED, REFUND_OWED_NOT_FITTED] as const;
