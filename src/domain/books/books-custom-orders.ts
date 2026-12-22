// A client's custom order on its fit's invoice in Books (docs/decisions/0428-where-books-stands-and-why.md): a line of
// its own at the order's price, taxed as the fit is, and the order's payment set against that invoice beside the
// visit's own (./books-sync-payments.ts). Its fit is the visit its piece was fitted on. The order keeps which fit's
// invoice carries it, written as that invoice is known to be sent with it.

import { GST_CODES } from "../../config/gst.ts";
import { PAYMENT_HELD, statusIn } from "../../config/statuses.ts";
import type { BooksAddOnLine } from "../../providers/books/index.ts";
import { ALERT_WORDS } from "../../config/alert-words.ts";
import { paymentsTab } from "../platform/alerts.ts";
import { claimToApply, closeFailures, markUnapplied, type Pass } from "./books-pass.ts";
import { PER_PASS } from "./vendor-pass.ts";

/** A custom order the client paid for, whose piece was fitted on the visit. */
export interface FittedOrder {
  readonly id: string;
  /** "CU-0042". */
  readonly number: string;
  /** Its hair system, by the name it is sold under; null for one no longer sold. */
  readonly product: string | null;
  /** What the client paid for it, in paise, GST included. */
  readonly amount: number;
  /** The Books customer its payment is recorded under; null until Books has it. */
  readonly books_customer_id: string | null;
}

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

/** The custom orders paid for and fitted on the visit; none for a free one, or one refunded. */
export async function ordersFittedOn(
  db: D1Database,
  visit: { readonly id: string; readonly person_id: string },
): Promise<FittedOrder[]> {
  const { results } = await db
    .prepare(
      `SELECT k.id, printf('CU-%04d', k.number) AS number, k.amount,
         (SELECT s.name FROM services s WHERE s.kind = 'first_fit' AND s.tier = k.product) AS product,
         CASE WHEN p.books_payment_id IS NOT NULL THEN p.books_customer_id END AS books_customer_id
       FROM custom_orders k JOIN payments p ON p.razorpay_payment_id = k.razorpay_payment_id
       WHERE k.person_id = ?1 AND p.person_id = ?1 AND k.amount > 0 AND k.refunded_at IS NULL
         AND ${statusIn("p.status", PAYMENT_HELD)} AND ${fittedOn("k.id", "?2")}
       ORDER BY k.number`,
    )
    .bind(visit.person_id, visit.id)
    .all<FittedOrder>();
  return results;
}

/** What the orders came to. */
export const ordersSold = (orders: readonly FittedOrder[]): number =>
  orders.reduce((sum, order) => sum + order.amount, 0);

/** Each order's line, "Mane Man Active, Custom Order CU-0042": goods, under a fit's HSN code at the fit's own GST. */
export const orderLines = (
  orders: readonly FittedOrder[],
  tax: BooksAddOnLine["tax"],
  description: string,
): BooksAddOnLine[] =>
  orders.map((order) => {
    const ordered = `Custom Order ${order.number}`;
    const name = order.product === null ? ordered : `${order.product}, ${ordered}`;
    return { name, description, rate: order.amount, goods: true, gstCode: GST_CODES.first_fit, tax };
  });

/** Keeps on each order the fit whose sent invoice carries it. */
export const keepInvoicedFit = (
  db: D1Database,
  visitId: string,
  orders: readonly FittedOrder[],
): D1PreparedStatement[] =>
  orders.map((order) =>
    db.prepare("UPDATE custom_orders SET invoiced_fit_id = ?1 WHERE id = ?2").bind(visitId, order.id),
  );

interface LeftOff {
  readonly id: string;
  readonly person_id: string;
  readonly books_payment_id: string;
  readonly number: string;
  readonly books_invoice_id: string;
}

/** Custom orders' payments Books has, whose fit's invoice was sent without the order's line. */
export async function ordersLeftOff(pass: Pass): Promise<LeftOff[]> {
  const { results } = await pass.db
    .prepare(
      `SELECT p.id, p.person_id, p.books_payment_id, printf('CU-%04d', k.number) AS number, a.books_invoice_id
       FROM payments p JOIN custom_orders k ON k.person_id = p.person_id AND k.razorpay_payment_id = p.razorpay_payment_id
         JOIN appointments a ON a.person_id = p.person_id AND a.invoice_issued_at IS NOT NULL
           AND a.books_invoice_id IS NOT NULL AND ${fittedOn("k.id", "a.id")}
       WHERE p.books_payment_id IS NOT NULL AND p.books_applied_at IS NULL AND p.status = 'captured'
         AND p.appointment_id IS NULL AND k.invoiced_fit_id IS NULL
         AND (p.books_checked_at IS NULL OR p.books_checked_at < ?1)
       GROUP BY p.id ORDER BY p.captured_at LIMIT ?2`,
    )
    .bind(pass.recheck, PER_PASS)
    .all<LeftOff>();
  return results;
}

/** Leaves such a payment to ops, once, as the sync never changes a sent invoice: they invoice the order by hand. */
export async function leaveLeftOff(pass: Pass, payment: LeftOff): Promise<void> {
  if (!(await claimToApply(pass, payment.id))) return;
  const what = `payment ${payment.id} against invoice ${payment.books_invoice_id}`;
  const failed = { kind: "apply", id: payment.id, personId: payment.person_id, what, then: "" } as const;
  const { id, number: order, books_invoice_id: invoice, books_payment_id: books } = payment;
  await pass.deps.alertOnce({
    key: `books_unapplied:${id}`,
    message: ALERT_WORDS.books_order_left_off({ payment: id, order, invoice, books }),
    link: paymentsTab(payment.person_id),
  });
  await markUnapplied(pass, id);
  await closeFailures(pass, failed);
}
