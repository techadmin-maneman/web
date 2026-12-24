// A custom order paid outside Razorpay (docs/decisions/0427-free-and-hand-recorded-custom-orders.md): by UPI, a bank
// transfer or cash, recorded by ops once the money is in, as a UPI payment at the visit is
// (docs/decisions/0209-paid-at-the-visit-by-upi.md). It is written as a captured payment under a `manual:` reference,
// with the next receipt number and the client's receipt queued; the order is paid, and its purchase order is drafted
// (src/domain/purchasing/custom-order-po.ts).

import { rupees } from "@maneman/web-kit/money";
import { firstNameOf } from "../../lib/names.ts";
import { indiaDate, indiaInstant } from "../../lib/india-time.ts";
import { failedUniqueOn } from "../../lib/d1-errors.ts";
import { MANUAL_MARK, UPI_MARK } from "../../policy/upi.ts";
import { conversionUpkeep } from "../attribution/conversion-upkeep.ts";
import { usageEventUpkeep } from "../attribution/usage-events.ts";
import { queueMessageWhere } from "../messages/queued-messages.ts";
import type { Composed } from "../messages/visit-message-text.ts";
import { auditStatementWhen, opsEntry, type Written } from "../platform/audit.ts";
import { referencePayment } from "./payments.ts";

/** How money paid outside Razorpay came, as payments.method holds it. */
export const PAID_BY_HAND = ["upi", "bank_transfer", "cash"] as const;

export type CustomOrderPaid =
  | { readonly kind: "recorded"; readonly paymentId: string; readonly linkId: string | null }
  | { readonly kind: "missing" | "order_state" | "wrong_amount" | "reference_used" };

const numberOf = (number: number) => `CU-${String(number).padStart(4, "0")}`;

/**
 * Records the client's payment for a custom order awaiting it: its whole price and no other amount, under the
 * reference the bank, the UPI app or the cash receipt gives, on the day it came. The order's Razorpay link, if it has
 * one, is answered for the caller to cancel.
 */
export async function recordCustomOrderPayment(
  db: D1Database,
  paid: {
    readonly orderId: string;
    readonly amount: number;
    readonly method: (typeof PAID_BY_HAND)[number];
    readonly reference: string;
    readonly paidOn: string;
  },
  written: Written,
): Promise<CustomOrderPaid> {
  const order = await db
    .prepare("SELECT person_id, amount, state, razorpay_link_id FROM custom_orders WHERE id = ?1")
    .bind(paid.orderId)
    .first<{ person_id: string; amount: number; state: string; razorpay_link_id: string | null }>();
  if (order === null) return { kind: "missing" };
  if (order.state !== "awaiting_payment") return { kind: "order_state" };
  if (paid.amount !== order.amount) return { kind: "wrong_amount" };
  const razorpayPaymentId = `${MANUAL_MARK}${paid.reference}`;
  const atVisit = `${UPI_MARK}${paid.reference}`;
  const used = db
    .prepare("SELECT 1 FROM payments WHERE razorpay_payment_id IN (?1, ?2)")
    .bind(razorpayPaymentId, atVisit);
  if ((await used.first()) !== null) return { kind: "reference_used" };

  const paymentId = crypto.randomUUID();
  const at = written.now.toISOString();
  // Its day as ops gave it; today's at the moment it was recorded.
  const capturedAt = paid.paidOn === indiaDate(written.now) ? at : indiaInstant(paid.paidOn, "12:00").toISOString();
  const whose = ["SELECT value FROM json_each(?1)", JSON.stringify([order.person_id]), at] as const;
  // The order is taken first: a payment by its link, or under its reference, a moment before leaves this unwritten.
  const recorded = await db
    .batch([
      db
        .prepare(
          `UPDATE custom_orders SET state = 'paid', razorpay_payment_id = ?2, paid_at = ?3, updated_at = ?3
         WHERE id = ?1 AND state = 'awaiting_payment'
           AND NOT EXISTS (SELECT 1 FROM payments WHERE razorpay_payment_id = ?4)`,
        )
        .bind(paid.orderId, razorpayPaymentId, at, atVisit),
      db
        .prepare(
          `INSERT INTO payments (id, person_id, razorpay_payment_id, amount, currency, method, status, captured_at,
           created_at, updated_at)
         SELECT ?1, ?2, ?3, ?4, 'INR', ?5, 'captured', ?6, ?7, ?7
         WHERE EXISTS (SELECT 1 FROM custom_orders WHERE id = ?8 AND razorpay_payment_id = ?3)`,
        )
        .bind(paymentId, order.person_id, razorpayPaymentId, order.amount, paid.method, capturedAt, at, paid.orderId),
      referencePayment(db, paymentId, written.now),
      queueMessageWhere(
        db,
        {
          id: crypto.randomUUID(),
          personId: order.person_id,
          kind: "custom_order_paid",
          subject: { kind: "payment", id: paymentId },
          at,
        },
        "EXISTS (SELECT 1 FROM payments WHERE id = ?6)",
      ),
      auditStatementWhen(
        db,
        opsEntry(
          written,
          "custom_order.payment_record",
          { kind: "client", id: order.person_id },
          { custom_order: paid.orderId, payment_id: paymentId, method: paid.method, paid_on: paid.paidOn },
        ),
        written.now,
        { sql: "EXISTS (SELECT 1 FROM payments WHERE id = ?10)", binds: [paymentId] },
      ),
      ...conversionUpkeep(db, ...whose),
      ...usageEventUpkeep(db, ...whose),
    ])
    .catch((error: unknown) => {
      // The same reference recorded for another order a moment before, past the look above.
      if (failedUniqueOn(error, "payments", "razorpay_payment_id")) return null;
      throw error;
    });
  if (recorded?.[0]?.meta.changes === 1) return { kind: "recorded", paymentId, linkId: order.razorpay_link_id };
  return recorded === null || (await used.first()) !== null ? { kind: "reference_used" } : { kind: "order_state" };
}

/** The client's receipt for a custom order's payment ops recorded: what they paid, for which order, under which reference. */
export async function composeCustomOrderPaid(db: D1Database, paymentId: string, personId: string): Promise<Composed> {
  const paid = await db
    .prepare(
      `SELECT pay.amount, pay.reference, k.number, p.name FROM payments pay
       JOIN custom_orders k ON k.person_id = pay.person_id AND k.razorpay_payment_id = pay.razorpay_payment_id
       JOIN people p ON p.id = pay.person_id
       WHERE pay.id = ?1 AND pay.person_id = ?2 AND pay.status = 'captured'`,
    )
    .bind(paymentId, personId)
    .first<{ amount: number; reference: string | null; number: number; name: string }>();
  if (paid === null) return { skip: "no captured payment" };
  if (paid.reference === null) return { skip: "the payment has no reference yet" };
  return {
    template: "custom_order_paid_v1",
    params: [firstNameOf(paid.name), numberOf(paid.number), "", "", "", rupees(paid.amount), paid.reference],
    hindi: {},
  };
}
