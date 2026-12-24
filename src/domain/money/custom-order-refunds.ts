// A custom order refunded in full (docs/decisions/0176-custom-order-refunds.md): before its purchase order went out,
// once its supplier is late past the grace ops set, or once its piece failed its check. A client who changes their mind
// after the order has gone has nothing back. The refund is made once, under the order's own receipt
// (docs/decisions/0100-a-refund-is-made-once.md); a draft order not yet sent is cancelled with it. An order paid by hand
// is paid back from the bank by ops, who record it here (docs/decisions/0427-free-and-hand-recorded-custom-orders.md).
// Either way the client is told.

import { tellOfOrder } from "../purchasing/order-told.ts";
import { rupees } from "@maneman/web-kit/money";
import { addDays, indiaDate, indiaInstant } from "../../lib/india-time.ts";
import { firstNameOf } from "../../lib/names.ts";
import { MANUAL_MARK, paidOutsideRazorpay } from "../../policy/upi.ts";
import type { PaymentsProvider } from "../../providers/payments/index.ts";
import { queueMessageOnce, queueMessageWhere } from "../messages/queued-messages.ts";
import { DESTINATIONS, type Composed } from "../messages/visit-message-text.ts";
import { hindiRefundTo } from "../../policy/hindi-messages.ts";
import { auditStatement, auditStatementWhen } from "../platform/audit.ts";
import { paymentsTab, type AlertOnce } from "../platform/alerts.ts";
import type { Written } from "../platform/audit.ts";
import { beforeAsking } from "./refund-asks.ts";
import { refundLeftToOps, refundReceipt, type RefundOutcome } from "./refunds.ts";
import { askWhereFree } from "./system-refunds.ts";

export const REFUND_REASONS = ["not_ordered", "late", "failed_check"] as const;
export type RefundReason = (typeof REFUND_REASONS)[number];

export type CustomRefund =
  | { readonly kind: "refunded" }
  | { readonly kind: "missing" }
  | { readonly kind: "not_due" }
  /** Another refund of its payment is or may be on its way. */
  | { readonly kind: "held" }
  | { readonly kind: "left_to_ops" }
  | { readonly kind: "reference_used" };

type PaidRow = {
  number: number;
  person_id: string;
  /** Its payment, as we hold it. */
  payment_id: string | null;
  amount: number;
  promised_on: string | null;
  razorpay_payment_id: string | null;
  refunded_at: string | null;
  refund_asked_at: string | null;
  po_id: string | null;
  po_state: string | null;
  failed_check: number;
};

/**
 * India's last day a custom order promised for `promisedOn` is still on time: past it, the order is late and its client
 * may have their money back in full.
 */
export const lateAfter = (promisedOn: string, graceDays: number): string => addDays(promisedOn, graceDays);

/** Whether the reason given holds for the order as it stands. */
function isDue(order: PaidRow, reason: RefundReason, today: string, graceDays: number): boolean {
  const sent = order.po_state === "sent" || order.po_state === "part_received";
  if (reason === "not_ordered")
    return order.po_state === null || order.po_state === "drafted" || order.po_state === "approved";
  if (reason === "late") return sent && order.promised_on !== null && today > lateAfter(order.promised_on, graceDays);
  return order.failed_check === 1;
}

/** The paid order, with what says whether a refund is due; null for none, or one not paid. */
function paidOrder(db: D1Database, orderId: string): Promise<PaidRow | null> {
  return db
    .prepare(
      `SELECT k.number, k.person_id, p.id AS payment_id, k.amount, k.promised_on, k.razorpay_payment_id, k.refunded_at,
         k.refund_asked_at, k.po_id,
         o.state AS po_state,
         EXISTS (SELECT 1 FROM po_lines l JOIN receipt_lines r ON r.po_line_id = l.id
                   JOIN supplier_claims c ON c.receipt_line_id = r.id
                 WHERE l.po_id = k.po_id AND l.custom_order_id = k.id AND c.reason = 'qc_failed') AS failed_check
       FROM custom_orders k LEFT JOIN purchase_orders o ON o.id = k.po_id
         LEFT JOIN payments p ON p.razorpay_payment_id = k.razorpay_payment_id
       WHERE k.id = ?1 AND k.state = 'paid'`,
    )
    .bind(orderId)
    .first<PaidRow>();
}

const numberOf = (number: number) => `CU-${String(number).padStart(4, "0")}`;

/** The order's draft purchase order, not yet sent, cancelled with its refund. */
const cancelDraftPo = (db: D1Database, order: PaidRow, written: Written) =>
  db
    .prepare(
      `UPDATE purchase_orders SET state = 'cancelled', cancelled_by = ?2, cancelled_at = ?3, cancel_reason = ?4,
         updated_at = ?3
       WHERE id = ?1 AND state IN ('drafted', 'approved')`,
    )
    .bind(
      order.po_id,
      written.actor.id,
      written.now.toISOString(),
      `${numberOf(order.number)} refunded before it was sent`,
    );

/** The order ?9 is still to be refunded. */
const NOT_REFUNDED = "EXISTS (SELECT 1 FROM custom_orders k WHERE k.id = ?9 AND k.refunded_at IS NULL)";

/**
 * The order's refund asked for under its payment's claim (./refund-asks.ts); null where another refund of the payment is
 * or may be on its way. One made by an earlier press, as Razorpay has told us since, is not asked for again.
 */
async function askedOfRazorpay(
  db: D1Database,
  payments: PaymentsProvider,
  order: PaidRow & { readonly id: string },
  now: Date,
): Promise<{ readonly outcome: RefundOutcome; readonly ended: readonly D1PreparedStatement[] } | null> {
  const { payment_id: paymentId, amount } = order;
  const receipt = refundReceipt({ kind: "custom_order", orderId: order.id });
  const before = paymentId === null ? null : await beforeAsking(db, paymentId, receipt);
  if (paymentId === null || before === null) throw new Error("a paid custom order whose payment we do not hold");
  if (before.answer === "made") return { outcome: { kind: "refunded", refundId: null }, ended: [] };
  const ask = {
    ...{ paymentId, key: receipt, amount, receipt, notes: { custom_order_id: order.id } },
    before,
    stillOwed: { sql: NOT_REFUNDED, id: order.id },
    // Asked for before asks were kept, with its answer lost.
    askedBefore: order.refund_asked_at !== null && before.receipt === null,
  };
  const asked = await askWhereFree(db, payments, ask, now);
  if (asked === null) return null;
  await db
    .prepare("UPDATE custom_orders SET refund_asked_at = COALESCE(refund_asked_at, ?2) WHERE id = ?1")
    .bind(order.id, now.toISOString())
    .run();
  return asked;
}

/** The order refunded in full for the reason given, where it holds; what came of asking Razorpay. */
export async function refundCustomOrder(
  db: D1Database,
  deps: { readonly payments: PaymentsProvider; readonly alertOnce: AlertOnce },
  asked: { readonly orderId: string; readonly reason: RefundReason; readonly graceDays: number },
  written: Written,
): Promise<CustomRefund> {
  const order = await paidOrder(db, asked.orderId);
  if (order === null) return { kind: "missing" };
  // A free order has nothing to give back, and one paid by hand goes back by hand.
  const paymentId = order.razorpay_payment_id;
  if (paymentId === null || paidOutsideRazorpay(paymentId)) return { kind: "not_due" };
  if (order.refunded_at !== null || !isDue(order, asked.reason, indiaDate(written.now), asked.graceDays)) {
    return { kind: "not_due" };
  }
  const answered = await askedOfRazorpay(db, deps.payments, { ...order, id: asked.orderId }, written.now);
  if (answered === null) return { kind: "held" };
  const { outcome, ended } = answered;
  const number = numberOf(order.number);
  const entry = {
    surface: "ops" as const,
    actor: written.actor,
    subject: { kind: "client" as const, id: order.person_id },
    requestId: written.requestId,
    detail: { custom_order: asked.orderId, reason: asked.reason, amount: order.amount },
  };
  if (outcome.kind !== "refunded") {
    // Kept as it is asked, as a payment's is (./payment-refunds.ts): the refund's own time is this ask's, not a later one's.
    if (outcome.kind === "unanswered") {
      await auditStatement(db, { ...entry, action: "payment.refund_unanswered" }, written.now).run();
    }
    await deps.alertOnce({
      key: `custom_order_refund:${asked.orderId}`,
      ...refundLeftToOps(outcome.kind, `custom order ${number}`, paymentId, order.amount),
      link: paymentsTab(order.person_id),
    });
    for (const statement of ended) await statement.run();
    return { kind: "left_to_ops" };
  }
  const at = written.now.toISOString();
  await db.batch([
    ...ended,
    db
      .prepare(
        `UPDATE custom_orders SET refund_reason = ?2, razorpay_refund_id = ?3, refunded_at = ?4, updated_at = ?4
         WHERE id = ?1 AND refunded_at IS NULL`,
      )
      .bind(asked.orderId, asked.reason, outcome.refundId, at),
    tellOfOrder(db, asked.orderId, at),
    cancelDraftPo(db, order, written),
    // Once an order, so a second press racing this one sends no second message.
    queueMessageOnce(db, {
      id: crypto.randomUUID(),
      personId: order.person_id,
      kind: "custom_order_refunded",
      subject: { kind: "custom_order", id: asked.orderId },
      at,
    }),
    auditStatement(db, { ...entry, action: "custom_order.refund" }, written.now),
  ]);
  return { kind: "refunded" };
}

/** A refund by hand as ops record it: the bank's reference, and the day the money left. */
interface HandRefund {
  readonly orderId: string;
  readonly reason: RefundReason;
  readonly graceDays: number;
  readonly reference: string;
  readonly refundedOn: string;
}

/**
 * The refund's writes. Each after the first holds only where the order took this refund, so a second press, or one
 * racing it, writes nothing more.
 */
function handRefundWrites(db: D1Database, order: PaidRow & { paymentId: string }, asked: HandRefund, written: Written) {
  const refundId = `${MANUAL_MARK}${asked.reference}`;
  const at = written.now.toISOString();
  // Its day as ops gave it; today's at the moment it was recorded.
  const processedAt =
    asked.refundedOn === indiaDate(written.now) ? at : indiaInstant(asked.refundedOn, "12:00").toISOString();
  const message = {
    id: crypto.randomUUID(),
    personId: order.person_id,
    kind: "custom_order_refunded",
    subject: { kind: "custom_order", id: asked.orderId },
    at,
  } as const;
  const detail = {
    custom_order: asked.orderId,
    reason: asked.reason,
    amount: order.amount,
    refunded_on: asked.refundedOn,
  };
  return [
    db
      .prepare(
        `UPDATE custom_orders SET refund_reason = ?2, razorpay_refund_id = ?3, refunded_at = ?4,
           refund_asked_at = COALESCE(refund_asked_at, ?4), updated_at = ?4
         WHERE id = ?1 AND refunded_at IS NULL`,
      )
      .bind(asked.orderId, asked.reason, refundId, at),
    tellOfOrder(db, asked.orderId, at),
    db
      .prepare(
        `INSERT INTO refunds (id, payment_id, razorpay_refund_id, amount, status, created_at, processed_at, updated_at,
           gave_back)
         SELECT ?1, p.id, ?2, p.amount, 'processed', ?3, ?3, ?4, 'other' FROM payments p
         WHERE p.razorpay_payment_id = ?5
           AND EXISTS (SELECT 1 FROM custom_orders WHERE id = ?6 AND razorpay_refund_id = ?2)`,
      )
      .bind(crypto.randomUUID(), refundId, processedAt, at, order.paymentId, asked.orderId),
    db
      .prepare(
        `UPDATE payments SET status = 'refunded', refunded_amount = amount, updated_at = ?2
         WHERE razorpay_payment_id = ?1 AND EXISTS (SELECT 1 FROM refunds WHERE razorpay_refund_id = ?3)`,
      )
      .bind(order.paymentId, at, refundId),
    cancelDraftPo(db, order, written),
    queueMessageWhere(db, message, "EXISTS (SELECT 1 FROM custom_orders WHERE id = ?6 AND refunded_at = ?2)"),
    auditStatementWhen(
      db,
      {
        surface: "ops",
        actor: written.actor,
        action: "custom_order.refund_record",
        subject: { kind: "client", id: order.person_id },
        requestId: written.requestId,
        detail,
      },
      written.now,
      { sql: "EXISTS (SELECT 1 FROM refunds WHERE razorpay_refund_id = ?10)", binds: [refundId] },
    ),
  ];
}

/**
 * The refund of an order paid by hand, recorded once ops have paid it back from the bank: the whole price, for a reason
 * that holds, under the bank's reference, on the day it left. The payment shows refunded, a draft purchase order is
 * cancelled, and the client is told.
 */
export async function refundCustomOrderByHand(
  db: D1Database,
  asked: HandRefund,
  written: Written,
): Promise<CustomRefund> {
  const order = await paidOrder(db, asked.orderId);
  if (order === null) return { kind: "missing" };
  const paymentId = order.razorpay_payment_id;
  if (paymentId?.startsWith(MANUAL_MARK) !== true) return { kind: "not_due" };
  if (order.refunded_at !== null || !isDue(order, asked.reason, indiaDate(written.now), asked.graceDays)) {
    return { kind: "not_due" };
  }
  const used = await db
    .prepare("SELECT 1 FROM refunds WHERE razorpay_refund_id = ?1")
    .bind(`${MANUAL_MARK}${asked.reference}`)
    .first();
  if (used !== null) return { kind: "reference_used" };
  const [taken] = await db.batch(handRefundWrites(db, { ...order, paymentId }, asked, written));
  return taken?.meta.changes === 1 ? { kind: "refunded" } : { kind: "not_due" };
}

/** The client told their custom order is refunded: how much, for which order, and where it went back to. */
export async function composeCustomOrderRefunded(db: D1Database, orderId: string, personId: string): Promise<Composed> {
  const refunded = await db
    .prepare(
      `SELECT k.number, k.amount, k.razorpay_refund_id, pay.method, p.name FROM custom_orders k
       JOIN people p ON p.id = k.person_id LEFT JOIN payments pay ON pay.razorpay_payment_id = k.razorpay_payment_id
       WHERE k.id = ?1 AND k.person_id = ?2 AND k.refunded_at IS NOT NULL`,
    )
    .bind(orderId, personId)
    .first<{
      number: number;
      amount: number;
      razorpay_refund_id: string | null;
      method: string | null;
      name: string;
    }>();
  if (refunded === null || refunded.amount <= 0) return { skip: "nothing refunded for the order" };
  const byHand = refunded.razorpay_refund_id?.startsWith(MANUAL_MARK) === true;
  const refundTo = byHand ? "bank account" : (DESTINATIONS[refunded.method ?? ""] ?? "payment method");
  const params = [firstNameOf(refunded.name), numberOf(refunded.number), "", "", "", rupees(refunded.amount), ""];
  return { template: "custom_order_refunded_v1", params: [...params, refundTo], hindi: hindiRefundTo(8, refundTo) };
}
