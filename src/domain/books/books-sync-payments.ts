// Payments and refunds written to Books by the sync (./books-sync.ts): each captured payment recorded once, a
// visit's payment applied to its invoice, and each processed refund of a recorded payment.

import { paidAtVisit, visitOwnPayment } from "../../config/statuses.ts";
import { rupees } from "@maneman/web-kit/money";
import { indiaDate } from "../../lib/india-time.ts";
import { isRefusal } from "../../providers/provider-error.ts";
import { paymentsTab } from "../platform/alerts.ts";
import { leaveUnapplied } from "./books-kept.ts";
import {
  type FailedRecord,
  type Pass,
  claimToRecord,
  tellFailure,
  closeFailures,
  claimToApply,
  markApplied,
} from "./books-pass.ts";
import { type PaymentPaidFor, supplyOf } from "./receipt-supply.ts";
import { PER_PASS } from "./vendor-pass.ts";
import { ALERT_WORDS } from "../../config/alert-words.ts";
import { MANUAL_MARK, paidOutsideRazorpay, referenceOutside } from "../../policy/upi.ts";
import type { NewBooksPayment } from "../../providers/books/index.ts";
import { onlyAddOnsGivenBack, refundedInPartWithNothingKept } from "../money/kept-charges.ts";
import { LEFT_TO_SEND } from "../money/payment-refunds.ts";
import { ASKED_BACK, GIVEN_BACK } from "../money/refund-asks.ts";
import { invoicedVisit } from "../money/payment-invoice.ts";

// ---------------------------------------------------------------------------
// Recording a payment
// ---------------------------------------------------------------------------
interface PaymentToRecord extends PaymentPaidFor {
  id: string;
  person_id: string;
  razorpay_payment_id: string;
  reference: string | null;
  amount: number;
  method: string | null;
  captured_at: string;
  books_customer_id: string;
}

/** Payments of clients with a Books customer, with the visit or the booking each paid for. */
export async function paymentsToRecord(pass: Pass): Promise<PaymentToRecord[]> {
  const { results } = await pass.db
    .prepare(
      `SELECT p.id, p.person_id, p.razorpay_payment_id, p.reference, p.amount, p.method, p.captured_at,
         COALESCE(p.books_customer_id, pe.books_customer_id) AS books_customer_id, p.kind, COALESCE(a.type, h.type) AS visit_type, a.window_start AS visit_start, h.date AS visit_day
       FROM payments p JOIN people pe ON pe.id = p.person_id
         LEFT JOIN appointments a ON a.id = p.appointment_id
         LEFT JOIN slot_holds h ON h.razorpay_order_id = p.razorpay_order_id
       WHERE p.books_payment_id IS NULL AND p.captured_at IS NOT NULL AND pe.books_customer_id IS NOT NULL
         AND p.books_settled_at IS NULL
         AND (p.books_checked_at IS NULL OR p.books_checked_at < ?1)
       ORDER BY p.captured_at LIMIT ?2`,
    )
    .bind(pass.recheck, PER_PASS)
    .all<PaymentToRecord>();
  return results;
}

/** How the client paid, as Books names it: a custom order's paid by hand says how it came (ADR 0427). */
function modeOf(payment: PaymentToRecord): NewBooksPayment["mode"] {
  if (!paidOutsideRazorpay(payment.razorpay_payment_id)) return "Razorpay";
  if (!payment.razorpay_payment_id.startsWith(MANUAL_MARK)) return "UPI";
  if (payment.method === "cash") return "Cash";
  return payment.method === "bank_transfer" ? "Bank Transfer" : "UPI";
}

/** True when Books has it now. */
export async function recordPayment(pass: Pass, payment: PaymentToRecord): Promise<boolean> {
  const { db, deps } = pass;
  if (!(await claimToRecord(pass, payment))) return false;
  const mode = modeOf(payment);
  const takenAs = referenceOutside(payment.razorpay_payment_id);
  const failed = {
    kind: "payment",
    id: payment.id,
    personId: payment.person_id,
    what: `payment ${payment.id} (${mode} ${takenAs})`,
    then: "It is asked again every hour.",
  } as const;
  try {
    const customerId = payment.books_customer_id;
    const reference = payment.reference ?? payment.razorpay_payment_id;
    // An earlier try whose answer never came may have recorded it already.
    const booksPaymentId =
      (await deps.books.findPayment(customerId, reference)) ??
      (await deps.books.recordPayment({
        customerId,
        mode,
        amount: payment.amount,
        date: indiaDate(new Date(payment.captured_at)),
        reference,
        description: `${pass.label}${mode} payment ${takenAs}`,
        supply: `${pass.label}${supplyOf(payment)}`,
        // Razorpay's money is in its own account until it settles to the bank; a UPI payment's is ours already.
        depositAccountId: mode === "Razorpay" ? pass.options.refundAccountId : null,
      }));
    await db
      .prepare("UPDATE payments SET books_payment_id = ?1, books_checked_at = NULL WHERE id = ?2")
      .bind(booksPaymentId, payment.id)
      .run();
  } catch (error) {
    await tellFailure(pass, failed, error);
    return false;
  }
  await closeFailures(pass, failed);
  await deps.resolveAlert(noClientKey(payment.id));
  return true;
}

const noClientKey = (paymentId: string): string => `books_no_client:${paymentId}`;

interface PaymentWithNoClient {
  id: string;
  reference: string | null;
  razorpay_payment_id: string;
  amount: number;
  /** Its refunds that are back, as a JSON list. */
  refunds: string;
  erased: number;
}

/**
 * Finance told once of each payment no customer in Books will ever be made for, to record by hand: one with no client
 * of ours, or one erased before a customer was made.
 */
export async function tellPaymentsWithNoClient(pass: Pass): Promise<void> {
  const { results } = await pass.db
    .prepare(
      `SELECT p.id, p.reference, p.razorpay_payment_id, p.amount, pe.id IS NOT NULL AS erased,
         (SELECT json_group_array(json_object('id', r.id, 'amount', r.amount)) FROM refunds r
           WHERE r.payment_id = p.id AND r.status = 'processed') AS refunds
       FROM payments p LEFT JOIN people pe ON pe.id = p.person_id
       WHERE p.books_payment_id IS NULL AND p.captured_at IS NOT NULL AND p.books_settled_at IS NULL
         AND (pe.id IS NULL OR pe.erased_at IS NOT NULL)
         AND COALESCE(p.books_customer_id, pe.books_customer_id) IS NULL
         AND NOT EXISTS (SELECT 1 FROM alerts a WHERE a.key = 'books_no_client:' || p.id AND a.resolved_at IS NULL)
       ORDER BY p.captured_at LIMIT ?1`,
    )
    .bind(PER_PASS)
    .all<PaymentWithNoClient>();
  for (const payment of results) {
    const refunds = JSON.parse(payment.refunds) as { id: string; amount: number }[];
    await pass.deps.alertOnce({
      key: noClientKey(payment.id),
      message: ALERT_WORDS.books_no_client({
        payment: payment.id,
        reference: payment.reference ?? payment.razorpay_payment_id,
        amount: payment.amount,
        refunded: refunds.reduce((sum, refund) => sum + refund.amount, 0),
        erased: payment.erased === 1,
      }),
      link: "/ledger",
    });
    // Those the words just told count need no task of their own; one that comes back meanwhile does.
    await pass.db
      .prepare("UPDATE refunds SET books_settled_at = ?2 WHERE id IN (SELECT value FROM json_each(?1))")
      .bind(JSON.stringify(refunds.map(({ id }) => id)), pass.at)
      .run();
  }
}

interface RefundWithNoClient {
  id: string;
  razorpay_refund_id: string;
  amount: number;
  payment: string;
}

/**
 * Finance told once of each refund of a payment they recorded in Books by hand, to record by hand too: the sync has no
 * payment there to take it from. Done takes it away for good.
 */
export async function tellRefundsWithNoClient(pass: Pass): Promise<void> {
  const { results } = await pass.db
    .prepare(
      `SELECT r.id, r.razorpay_refund_id, r.amount, COALESCE(p.reference, p.razorpay_payment_id) AS payment
       FROM refunds r JOIN payments p ON p.id = r.payment_id
       WHERE r.status = 'processed' AND r.books_refund_id IS NULL AND r.books_settled_at IS NULL
         AND p.books_payment_id IS NULL AND p.books_settled_at IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM alerts a WHERE a.key = 'books_refund_no_client:' || r.id AND a.resolved_at IS NULL)
       ORDER BY r.created_at LIMIT ?1`,
    )
    .bind(PER_PASS)
    .all<RefundWithNoClient>();
  for (const refund of results) {
    await pass.deps.alertOnce({
      key: `books_refund_no_client:${refund.id}`,
      message: ALERT_WORDS.books_refund_no_client({
        refund: refund.id,
        went: refundedAs(refund.razorpay_refund_id),
        amount: refund.amount,
        payment: refund.payment,
      }),
      link: "/ledger",
    });
  }
}

// ---------------------------------------------------------------------------
// Applying a payment to its invoice
// ---------------------------------------------------------------------------
interface PaymentToApply {
  id: string;
  person_id: string;
  books_payment_id: string;
  /** What is left of it once its refunds are out, in paise. */
  amount: number;
  books_invoice_id: string;
}

/**
 * Some of the payment `p` is still to go back: we owe a refund of it not yet sent, or an add-on taken off gave part of
 * it back and Books does not have every refund of it yet, one still on its way or not recorded there, or one that
 * failed with some of it still to send.
 */
const waitsOnRefund = `${GIVEN_BACK} > ${ASKED_BACK}
    OR EXISTS (SELECT 1 FROM refunds r WHERE r.payment_id = p.id AND r.gave_back = 'add_on')
    AND (EXISTS (SELECT 1 FROM refunds r WHERE r.payment_id = p.id AND r.status <> 'failed' AND r.books_refund_id IS NULL)
      OR ${LEFT_TO_SEND} > 0)`;

/**
 * A visit's payment, and an advance taken off a fit's price, set against its invoice once Books has sent it: an advance
 * stays the client's in Books until then, with no GST, as the invoice charges it all. A late fee is not the visit's
 * price, so it is never set against the visit's invoice: it is kept money (below). A custom order's payment names no
 * visit: it is set against the fit's invoice that carries the order (./books-custom-orders.ts). What is left of a
 * payment that only add-ons taken off gave part of back is set too, once Books has those refunds.
 */
export async function paymentsToApply(pass: Pass): Promise<PaymentToApply[]> {
  const { results } = await pass.db
    .prepare(
      `SELECT p.id, p.person_id, p.books_payment_id, p.amount - p.refunded_amount AS amount, a.books_invoice_id
       FROM payments p JOIN appointments a ON a.id = ${invoicedVisit}
       WHERE p.books_payment_id IS NOT NULL AND p.books_applied_at IS NULL AND a.books_invoice_id IS NOT NULL
         AND p.books_settled_at IS NULL AND (${paidAtVisit("p")} OR p.kind = 'advance')
         AND (p.status = 'captured' OR (${onlyAddOnsGivenBack})) AND NOT (${waitsOnRefund})
         AND (p.books_checked_at IS NULL OR p.books_checked_at < ?1)
       ORDER BY p.captured_at LIMIT ?2`,
    )
    .bind(pass.recheck, PER_PASS)
    .all<PaymentToApply>();
  return results;
}

/** True when it was set against its invoice now. */
export async function applyPayment(pass: Pass, payment: PaymentToApply): Promise<boolean> {
  const { deps } = pass;
  if (!(await claimToApply(pass, payment.id))) return false;
  const failed = {
    kind: "apply",
    id: payment.id,
    personId: payment.person_id,
    what: `payment ${payment.id} against invoice ${payment.books_invoice_id}`,
    then: "Set it against the invoice in Books by hand.",
  } as const;

  let invoice;
  let already = 0;
  try {
    invoice = await deps.books.invoice(payment.books_invoice_id);
    // An earlier try whose answer never came may have set it already, which shows as an invoice part or all paid.
    if (invoice !== null && invoice.balance < invoice.total) {
      already = await deps.books.appliedToInvoice(payment.books_payment_id, invoice.id);
    }
  } catch (error) {
    await tellFailure(pass, failed, error);
    return false;
  }
  // A draft waits the hour its claim holds it for.
  if (invoice?.status === "draft") return false;
  if (already > 0) {
    await finishApplied(pass, payment, failed, already);
    return true;
  }
  if (invoice === null || invoice.status === "void" || invoice.balance === 0) {
    pass.log.warn("books_apply_skipped", { payment_id: payment.id, invoice_status: invoice?.status ?? "missing" });
    const why = `invoice ${payment.books_invoice_id} is ${invoice?.status ?? "missing"}`;
    await leaveUnapplied(pass, payment, failed, why);
    return false;
  }

  const applied = Math.min(payment.amount, invoice.balance);
  try {
    await deps.books.applyToInvoice(payment.books_payment_id, invoice.id, applied);
  } catch (error) {
    await tellFailure(pass, failed, error);
    // A refusal is not asked again, and ops set it by hand; anything else is, in an hour.
    if (isRefusal(error)) await markApplied(pass, payment.id);
    return false;
  }
  await finishApplied(pass, payment, failed, applied);
  return true;
}

/** Books has it set against its invoice: the sync is done with it, nothing is left by hand but what is left over. */
async function finishApplied(
  pass: Pass,
  payment: PaymentToApply,
  failed: FailedRecord,
  applied: number,
): Promise<void> {
  await markApplied(pass, payment.id);
  await closeFailures(pass, failed);
  await pass.deps.resolveAlert(`books_unapplied:${payment.id}`);
  if (applied < payment.amount) await tellLeftOver(pass, payment, applied);
}

/** What the invoice did not owe of the payment stays in Books as the client's credit, and ops are told once. */
async function tellLeftOver(pass: Pass, payment: PaymentToApply, owed: number): Promise<void> {
  const left = payment.amount - owed;
  await pass.deps.alertOnce({
    key: `books_unapplied:${payment.id}`,
    message: ALERT_WORDS.books_unapplied({
      what: `${rupees(left)} of payment ${payment.id}`,
      why: `invoice ${payment.books_invoice_id} owed ${rupees(owed)} of its ${rupees(payment.amount)}`,
      books: payment.books_payment_id,
    }),
    link: paymentsTab(payment.person_id),
  });
}

// ---------------------------------------------------------------------------
// Recording a refund
// ---------------------------------------------------------------------------
interface RefundToRecord {
  id: string;
  person_id: string;
  razorpay_refund_id: string;
  amount: number;
  processed_at: string | null;
  created_at: string;
  books_payment_id: string;
  /**
   * The invoice of the charge the payment kept, where the payment's refunds now reach into what it kept, so Books has
   * nothing left on the payment to refund from; null otherwise, as for the refund of the part not kept.
   */
  kept_invoice_to_free: string | null;
  /** The account Books takes it from: the bank's for one paid back by hand, Razorpay's refund account otherwise. */
  from_account_id: string;
}

/** How a refund went back, for Books' list: Razorpay's ID, or the bank's reference for one paid back by hand. */
const refundedAs = (refundId: string) =>
  refundId.startsWith(MANUAL_MARK) ? `bank ${referenceOutside(refundId)}` : `Razorpay ${refundId}`;

const refundDescription = (refundId: string) =>
  refundId.startsWith(MANUAL_MARK) ? `Bank refund ${referenceOutside(refundId)}` : `Razorpay refund ${refundId}`;

/**
 * Refunds Razorpay has processed, and those paid back by hand, of payments Books has. Those paid back by hand are left
 * out while Books has no bank account to take them from, so they never fill the pass ahead of Razorpay's.
 */
export async function refundsToRecord(
  pass: Pass,
  accounts: { readonly razorpay: string; readonly bank: string | null },
): Promise<RefundToRecord[]> {
  const { results } = await pass.db
    .prepare(
      `SELECT r.id, p.person_id, r.razorpay_refund_id, r.amount, r.processed_at, r.created_at, p.books_payment_id,
         CASE WHEN p.refunded_amount > p.amount - COALESCE(
             (SELECT c.kept_amount FROM visit_changes c WHERE c.payment_id = p.id AND c.kind IN ('cancelled', 'replaced')),
             (SELECT n.kept_amount FROM no_show_cases n
              WHERE n.appointment_id = p.appointment_id AND n.decision = 'charged' AND ${visitOwnPayment("p")}),
             p.amount)
           THEN p.books_kept_invoice_id END AS kept_invoice_to_free,
         CASE WHEN r.razorpay_refund_id LIKE '${MANUAL_MARK}%' THEN ?3 ELSE ?4 END AS from_account_id
       FROM refunds r JOIN payments p ON p.id = r.payment_id
       WHERE r.status = 'processed' AND r.books_refund_id IS NULL AND p.books_payment_id IS NOT NULL
         AND (r.books_checked_at IS NULL OR r.books_checked_at < ?1)
         AND (?3 IS NOT NULL OR r.razorpay_refund_id NOT LIKE '${MANUAL_MARK}%')
       ORDER BY r.created_at LIMIT ?2`,
    )
    .bind(pass.recheck, PER_PASS, accounts.bank, accounts.razorpay)
    .all<RefundToRecord>();
  return results;
}

/** True when Books has it now. */
export async function recordRefund(pass: Pass, refund: RefundToRecord): Promise<boolean> {
  const { db, deps } = pass;
  const claimed = await db
    .prepare(
      `UPDATE refunds SET books_checked_at = ?1
       WHERE id = ?2 AND books_refund_id IS NULL AND (books_checked_at IS NULL OR books_checked_at < ?3)
       RETURNING id`,
    )
    .bind(pass.at, refund.id, pass.recheck)
    .first();
  if (claimed === null) return false;
  const failed = {
    kind: "refund",
    id: refund.id,
    personId: refund.person_id,
    what: `refund ${refund.id} (${refundedAs(refund.razorpay_refund_id)})`,
    // Money set against a kept charge's issued invoice can be refunded from the payment only once it is taken off it.
    then:
      refund.kept_invoice_to_free === null
        ? "It is asked again every hour."
        : `Its payment is set against invoice ${refund.kept_invoice_to_free} for a charge kept, and this refund reaches ` +
          "into it: in Books, take the payment off that invoice, then credit or void the invoice. The refund is then " +
          "recorded from the payment within the hour.",
  } as const;
  try {
    const booksRefundId =
      (await deps.books.findRefund(refund.books_payment_id, refund.razorpay_refund_id)) ??
      (await deps.books.recordRefund(refund.books_payment_id, {
        amount: refund.amount,
        date: indiaDate(new Date(refund.processed_at ?? refund.created_at)),
        reference: refund.razorpay_refund_id,
        description: `${pass.label}${refundDescription(refund.razorpay_refund_id)}`,
        fromAccountId: refund.from_account_id,
      }));
    await db.prepare("UPDATE refunds SET books_refund_id = ?1 WHERE id = ?2").bind(booksRefundId, refund.id).run();
  } catch (error) {
    await tellFailure(pass, failed, error);
    return false;
  }
  await closeFailures(pass, failed);
  await tellSettleByHand(pass, refund);
  return true;
}

/**
 * Its payment, refunded in part with none of it kept as a charge, is one the sync never sets against an invoice: ops
 * settle it in Books, told as each refund of it reaches Books, so one settled before waits on them again.
 */
async function tellSettleByHand(pass: Pass, refund: RefundToRecord): Promise<void> {
  const payment = await pass.db
    .prepare(
      `SELECT p.id, p.person_id, p.books_payment_id, p.amount - p.refunded_amount AS left
       FROM refunds r JOIN payments p ON p.id = r.payment_id
       WHERE r.id = ?1 AND (p.books_applied_at IS NULL OR p.books_unapplied_at IS NOT NULL)
         AND ${refundedInPartWithNothingKept}`,
    )
    .bind(refund.id)
    .first<{ id: string; person_id: string; books_payment_id: string; left: number }>();
  if (payment === null) return;
  await pass.db.prepare("UPDATE payments SET books_settled_at = NULL WHERE id = ?1").bind(payment.id).run();
  await pass.deps.alertOnce({
    key: `books_unapplied:${payment.id}`,
    message: ALERT_WORDS.books_by_hand({ payment: payment.id, left: payment.left, books: payment.books_payment_id }),
    link: paymentsTab(payment.person_id),
  });
}
