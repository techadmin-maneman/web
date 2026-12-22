// Where the invoice of a client's custom order stands, for the order's own payment in the app: it is a line on its
// fit's invoice in Books (docs/decisions/0428-where-books-stands-and-why.md), so the payment names no visit itself.

import { fittedOn } from "../books/books-custom-orders.ts";

export const INVOICE_COMES = ["after_visit", "never"] as const;

export interface OrderInvoice {
  /** The fit whose sent invoice carries the order; null until one does. */
  readonly invoice: string | null;
  /** With none yet: after the fit, or never once the order is refunded; null where its fit was invoiced without it. */
  readonly invoice_comes: (typeof INVOICE_COMES)[number] | null;
}

interface OrderRow {
  readonly refunded_at: string | null;
  readonly invoice: string | null;
  readonly left_off: number;
}

/** The invoice of the custom order a payment paid for; null for a payment of anything else. */
export async function customOrderInvoice(
  db: D1Database,
  personId: string,
  razorpayPaymentId: string,
): Promise<OrderInvoice | null> {
  const order = await db
    .prepare(
      `SELECT k.refunded_at,
         (SELECT f.id FROM appointments f WHERE f.id = k.invoiced_fit_id AND f.deleted_at IS NULL) AS invoice,
         EXISTS (SELECT 1 FROM appointments a WHERE a.person_id = k.person_id AND a.invoice_issued_at IS NOT NULL
           AND ${fittedOn("k.id", "a.id")}) AS left_off
       FROM custom_orders k WHERE k.person_id = ?1 AND k.razorpay_payment_id = ?2`,
    )
    .bind(personId, razorpayPaymentId)
    .first<OrderRow>();
  if (order === null) return null;
  if (order.invoice !== null) return { invoice: order.invoice, invoice_comes: null };
  if (order.refunded_at !== null) return { invoice: null, invoice_comes: "never" };
  return { invoice: null, invoice_comes: order.left_off === 1 ? null : "after_visit" };
}
