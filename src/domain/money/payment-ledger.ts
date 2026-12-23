// Finance's Payments ledger: every payment over a period in the places reached, newest first, with who paid, for what,
// how, where it stands, what went back and whether Books has it; and the payment links still unpaid. Read from the
// rows Razorpay's webhook and the console's own UPI record already write (docs/decisions/0044-payments-mirror.md):
// nothing here is totalled or kept.

import { addDays, indiaInstant } from "../../lib/india-time.ts";
import type { PlacesReached } from "../../policy/access.ts";
import { reachBinding, withinReach } from "../clients/places.ts";
import { keptCharge, refundedInPartWithNothingKept } from "./kept-charges.ts";
import { invoicedVisit } from "./payment-invoice.ts";
import { REFUNDS_SO_FAR, type RefundsSoFar } from "./refund-asks.ts";

/**
 * Where Books stands with a payment: all done, as an advance on a fit is once recorded
 * (docs/decisions/0432-an-advance-on-the-fit.md) and one ops finished there by hand; or why not yet: waiting for its visit's invoice, recorded with
 * nothing to be set against, no customer in Books to record it under, it or its refund refused by Books, refunded in
 * part with nothing kept and so left for ops to settle by hand, or simply the next hourly sync's to do; or nothing for
 * Books, as it was never taken.
 */
type InBooks = "applied" | "invoice" | "not_applied" | "customer" | "refused" | "by_hand" | "next_sync" | "none";

export interface LedgerPayment {
  readonly id: string;
  readonly reference: string | null;
  /** Null for a payment with no client of ours, and for one whose client was erased. */
  readonly person: { readonly id: string; readonly name: string } | null;
  /** What it paid for: a visit, a late fee, a custom order, or an advance on a fit. */
  readonly kind: string;
  readonly method: string | null;
  readonly status: string;
  /** In paise. */
  readonly amount: number;
  /** In paise. */
  readonly refunded_amount: number;
  readonly refunds: RefundsSoFar;
  readonly created_at: string;
  readonly captured_at: string | null;
  readonly books: InBooks;
  /** What Books said when it refused the payment or its refund, in its own words; null unless `books` is "refused". */
  readonly books_refused: string | null;
}

export interface UnpaidLink {
  readonly id: string;
  readonly reference: string | null;
  readonly person: { readonly id: string; readonly name: string } | null;
  /** In paise. */
  readonly amount: number;
  readonly created_at: string;
  readonly sent_at: string | null;
  readonly refused_at: string | null;
  /** When Razorpay stops taking it; a link past it is closed unpaid. */
  readonly closes_at: string | null;
}

interface PaymentRow extends Omit<LedgerPayment, "person" | "books" | "refunds">, RefundsSoFar {
  readonly person_id: string | null;
  readonly person_name: string | null;
  readonly erased: number;
  readonly recorded: number;
  readonly applied: number;
  readonly unapplied: number;
  /** Ops marked its task done, having finished it in Books by hand. */
  readonly settled: number;
  /** What Books said of the latest refund it refused; null when it refused none. */
  readonly refund_refused: string | null;
  readonly customer: number;
  readonly customer_tried: number;
  readonly refunded_whole: number;
  readonly by_hand: number;
  readonly kept: number;
  /** A payment of an advance's link beside the one that paid it, which no invoice takes. */
  readonly paid_again: number;
  readonly invoiced: number;
}

interface LinkRow extends Omit<UnpaidLink, "person"> {
  readonly person_id: string | null;
  readonly person_name: string | null;
  readonly erased: number;
}

/** True for a payment of a custom order, which names no visit: its order names the payment. */
const paysForCustomOrder = `p.appointment_id IS NULL AND EXISTS (SELECT 1 FROM custom_orders k
    WHERE k.person_id = p.person_id AND k.razorpay_payment_id = p.razorpay_payment_id)`;

const personOf = (row: { person_id: string | null; person_name: string | null; erased: number }) =>
  row.person_id === null || row.person_name === null || row.erased === 1
    ? null
    : { id: row.person_id, name: row.person_name };

/** Why a payment Books has recorded is not set against an invoice yet. */
function unappliedOf(row: PaymentRow): InBooks {
  if (row.by_hand === 1) return "by_hand";
  // An advance is the client's own money in Books until its fit is invoiced, so nothing is waited for before that.
  if (row.kind === "advance" && row.invoiced === 0) return row.paid_again === 1 ? "not_applied" : "applied";
  return row.invoiced === 1 || row.kept === 1 ? "next_sync" : "invoice";
}

function booksOf(row: PaymentRow): InBooks {
  if (row.captured_at === null) return "none";
  // Refunded in full once Books has it, only the refund is left to ask, so a refusal of the payment is over.
  if (row.recorded === 1 && row.refunded_whole === 1) return row.refund_refused === null ? "applied" : "refused";
  if (row.books_refused !== null) return "refused";
  if (row.settled === 1 && (row.by_hand === 1 || row.recorded === 0)) return "applied";
  if (row.unapplied === 1) return row.by_hand === 1 ? "by_hand" : "not_applied";
  if (row.applied === 1) return "applied";
  if (row.recorded === 1) return unappliedOf(row);
  // A client's customer is made by the next sync; one it tried for and could not make waits on ops, and none is ever
  // made for a payment with no client or an erased one.
  if (row.customer === 0) return row.customer_tried === 1 || personOf(row) === null ? "customer" : "next_sync";
  return "next_sync";
}

/** What Books said, of the refund once the payment is refunded in full, and of the payment itself otherwise. */
const saidOf = (row: PaymentRow): string | null =>
  row.recorded === 1 && row.refunded_whole === 1 ? row.refund_refused : row.books_refused;

/** The payments made from the first day to the last, both India's dates and both counted, at most `cap` of them. */
export async function ledgerPayments(
  db: D1Database,
  period: { readonly from: string; readonly to: string },
  reached: PlacesReached,
  cap: number,
): Promise<LedgerPayment[]> {
  const { results } = await db
    .prepare(
      `SELECT p.id, p.reference, p.person_id, pe.name AS person_name, pe.erased_at IS NOT NULL AS erased,
         CASE WHEN ${paysForCustomOrder} THEN 'custom_order' ELSE p.kind END AS kind,
         p.method, p.status, p.amount, p.refunded_amount, p.created_at, p.captured_at, ${REFUNDS_SO_FAR},
         p.books_payment_id IS NOT NULL AS recorded, p.books_applied_at IS NOT NULL AS applied, p.books_refused,
         p.books_unapplied_at IS NOT NULL AS unapplied, p.books_settled_at IS NOT NULL AS settled,
         (SELECT r.books_refused FROM refunds r WHERE r.payment_id = p.id AND r.books_refused IS NOT NULL
          ORDER BY r.created_at DESC, r.rowid DESC LIMIT 1) AS refund_refused,
         COALESCE(p.books_customer_id, pe.books_customer_id) IS NOT NULL AS customer,
         pe.books_checked_at IS NOT NULL AS customer_tried, p.refunded_amount >= p.amount AS refunded_whole,
         ${refundedInPartWithNothingKept} AS by_hand, ${keptCharge} AS kept,
         p.kind = 'advance' AND NOT EXISTS (SELECT 1 FROM advance_links al
           WHERE al.id = p.advance_link_id AND al.razorpay_payment_id = p.razorpay_payment_id) AS paid_again,
         f.books_invoice_id IS NOT NULL AS invoiced
       FROM payments p LEFT JOIN people pe ON pe.id = p.person_id
         LEFT JOIN appointments f ON f.id = ${invoicedVisit}
       WHERE p.created_at >= ?1 AND p.created_at < ?2 AND ${withinReach("payment", "p", "?3")}
       ORDER BY p.created_at DESC, p.rowid DESC LIMIT ?4`,
    )
    .bind(
      indiaInstant(period.from, "00:00").toISOString(),
      indiaInstant(addDays(period.to, 1), "00:00").toISOString(),
      reachBinding(reached),
      cap,
    )
    .all<PaymentRow>();
  return results.map((row) => {
    const books = booksOf(row);
    return {
      id: row.id,
      reference: row.reference,
      person: personOf(row),
      kind: row.kind,
      method: row.method,
      status: row.status,
      amount: row.amount,
      refunded_amount: row.refunded_amount,
      refunds: { given_back: row.given_back, sent: row.sent, failed: row.failed, asked: row.asked },
      created_at: row.created_at,
      captured_at: row.captured_at,
      books,
      books_refused: books === "refused" ? saidOf(row) : null,
    };
  });
}

/** The payment links not yet paid in the places reached, the oldest first, at most `cap` of them. */
export async function unpaidLinks(db: D1Database, reached: PlacesReached, cap: number): Promise<UnpaidLink[]> {
  const { results } = await db
    .prepare(
      `SELECT l.id, l.reference, a.person_id, pe.name AS person_name, pe.erased_at IS NOT NULL AS erased, l.amount,
         l.created_at, l.sent_at, l.refused_at, l.closes_at
       FROM payment_links l JOIN appointments a ON (a.id = l.appointment_id OR a.id = l.add_on_appointment_id)
         LEFT JOIN people pe ON pe.id = a.person_id
       WHERE l.paid_at IS NULL AND l.cancelled_at IS NULL AND ${withinReach("payment_link", "l", "?1")}
       ORDER BY l.created_at, l.rowid LIMIT ?2`,
    )
    .bind(reachBinding(reached), cap)
    .all<LinkRow>();
  return results.map((row) => ({
    id: row.id,
    reference: row.reference,
    person: personOf(row),
    amount: row.amount,
    created_at: row.created_at,
    sent_at: row.sent_at,
    refused_at: row.refused_at,
    closes_at: row.closes_at,
  }));
}
