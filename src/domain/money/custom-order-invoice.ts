// A custom order's fit, and where the order's invoice stands for the client who paid: it is a line on that fit's invoice
// in Books (docs/decisions/0428-where-books-stands-and-why.md), so the order's payment names no visit itself.

import { indiaDate } from "../../lib/india-time.ts";

/**
 * True where the custom order `order`'s piece was fitted on the visit `visit`, by the piece's own history, as a later
 * visit takes it off; false for one put back in the kit there by a correction.
 */
export const fittedOn = (order: string, visit: string): string =>
  `EXISTS (SELECT 1 FROM stock_units u INDEXED BY stock_units_reserved
     JOIN stock_unit_events e ON e.unit_id = u.id
     WHERE u.custom_order_id = ${order} AND e.appointment_id = ${visit} AND e.state IN ('fitted', 'missing')
       AND NOT EXISTS (SELECT 1 FROM stock_unit_events back
         WHERE back.unit_id = u.id AND back.appointment_id = ${visit} AND back.state = 'held' AND back.rowid > e.rowid))`;

export const INVOICE_COMES = ["after_visit", "never"] as const;

export interface OrderInvoice {
  /** The fit whose sent invoice carries the order; null until one does. */
  readonly invoice: string | null;
  /** With none yet: after the fit until that is done, or never once the order is refunded; null otherwise. */
  readonly invoice_comes: (typeof INVOICE_COMES)[number] | null;
  /** The day of its fit, once that is done and its invoice is still to be sent; null otherwise. */
  readonly fitted_on: string | null;
}

interface OrderRow {
  readonly refunded_at: string | null;
  readonly invoice: string | null;
  readonly left_off: number;
  readonly fit_start: string | null;
}

/** An order whose invoice nothing is known of: none sent, none promised. */
const NO_INVOICE: OrderInvoice = { invoice: null, invoice_comes: null, fitted_on: null };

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
           AND ${fittedOn("k.id", "a.id")}) AS left_off,
         (SELECT MIN(a.window_start) FROM appointments a WHERE a.person_id = k.person_id AND a.status = 'completed'
           AND a.deleted_at IS NULL AND ${fittedOn("k.id", "a.id")}) AS fit_start
       FROM custom_orders k WHERE k.person_id = ?1 AND k.razorpay_payment_id = ?2`,
    )
    .bind(personId, razorpayPaymentId)
    .first<OrderRow>();
  if (order === null) return null;
  if (order.invoice !== null) return { ...NO_INVOICE, invoice: order.invoice };
  if (order.refunded_at !== null) return { ...NO_INVOICE, invoice_comes: "never" };
  if (order.left_off === 1) return NO_INVOICE;
  if (order.fit_start === null) return { ...NO_INVOICE, invoice_comes: "after_visit" };
  return { ...NO_INVOICE, fitted_on: indiaDate(new Date(order.fit_start)) };
}
