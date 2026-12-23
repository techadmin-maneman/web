// A client's payments, refunds and credits, as the app lists them (docs/decisions/0044-payments-mirror.md), from
// the payments mirror and the credit ledger. Ops read the same list on the client's page. The routes are
// src/routes/client/payments.ts; what an amount means is said there.

import { visitOwnPayment } from "../../config/statuses.ts";
import { exGst } from "../../config/gst.ts";
import type { VISIT_TYPES } from "../../config/visit-types.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { noShowNotes, type NoShowNote } from "../visits/no-show-notes.ts";
import { undiscounted } from "../../policy/discount-codes.ts";
import { paidOutsideRazorpay, referenceOutside } from "../../policy/upi.ts";
import { customOrderGst } from "./custom-order-gst.ts";
import { customOrderInvoice } from "./custom-order-invoice.ts";
import { STILL_TO_SEND } from "./payment-refunds.ts";
import { refundsSoFarOf } from "./refund-asks.ts";

export const CREDIT_EVENTS = ["added", "used", "lost", "returned", "expired", "withdrawn", "corrected"] as const;
type CreditEvent = (typeof CREDIT_EVENTS)[number];

export const REFERRAL_SIDES = ["referrer", "friend"] as const;
type ReferralSide = (typeof REFERRAL_SIDES)[number];

interface VisitColumns {
  appointment_id: string | null;
  window_start: string | null;
  type: (typeof VISIT_TYPES)[number] | null;
}

/** What a payment was for, and the GST rate it was sold at; null for one no hold or link priced. */
interface RateColumns {
  kind: "visit" | "late_fee" | "advance";
  razorpay_payment_id: string;
  gst_percent: number | null;
}

/** The hold the payment was made for, found by its Razorpay order. */
interface HeldColumns {
  held_type: (typeof VISIT_TYPES)[number] | null;
  held_date: string | null;
  held_state: string | null;
}

interface PaymentRow extends VisitColumns, RateColumns, HeldColumns {
  id: string;
  reference: string | null;
  created_at: string;
  amount: number;
  amount_ex_gst: number | null;
  refunded_amount: number;
  status: "authorized" | "captured" | "refunded" | "partially_refunded";
  method: string | null;
  invoice_issued_at: string | null;
  books_payment_id: string | null;
  /** An advance's: the hair system it is towards, by its name now. */
  hair_system: string | null;
  charged_change: "moved" | "replaced" | "cancelled" | null;
  charged_at: string | null;
  charged_visit_start: string | null;
  charged_amount: number | null;
}

interface RefundRow extends VisitColumns, RateColumns, HeldColumns {
  id: string;
  payment_id: string;
  created_at: string;
  amount: number;
  status: "created" | "processed" | "failed";
  /** What a failed one still has to send, in paise. */
  still_to_send: number;
  /** A failed one Finance closed for less than it was. */
  closed_for_less: 0 | 1;
  speed: string | null;
  method: string | null;
}

const VISIT_JOIN = `LEFT JOIN appointments a ON a.id = p.appointment_id AND a.deleted_at IS NULL
  LEFT JOIN slot_holds h ON h.razorpay_order_id = p.razorpay_order_id`;

const HELD_COLUMNS = "h.type AS held_type, h.date AS held_date, h.state AS held_state";

// The change that kept a payment, if any: a late cancel or move keeps the visit's payment, or its late fee.
const PAYMENT_QUERY = `SELECT p.id, p.reference, p.created_at, p.amount, p.amount_ex_gst, p.gst_percent,
    p.refunded_amount, p.razorpay_payment_id, p.status, p.method,
    p.books_payment_id, p.kind, a.id AS appointment_id, a.window_start, a.type, a.invoice_issued_at,
    c.kind AS charged_change, c.created_at AS charged_at, c.was_start AS charged_visit_start,
    c.kept_amount AS charged_amount, ${HELD_COLUMNS},
    (SELECT COALESCE(s.name, al.tier) FROM advance_links al
      LEFT JOIN services s ON s.kind = 'first_fit' AND s.tier = al.tier
      WHERE al.id = p.advance_link_id) AS hair_system
  FROM payments p ${VISIT_JOIN}
  LEFT JOIN visit_changes c ON c.payment_id = p.id AND c.notice = 'late' AND c.kept_amount > 0
  WHERE p.person_id = ?1 AND p.status != 'failed'`;

const REFUND_QUERY = `SELECT r.id, r.payment_id, r.created_at, r.amount, r.status, r.speed, p.method, p.gst_percent,
    IIF(r.status = 'failed', ${STILL_TO_SEND}, 0) AS still_to_send,
    r.status = 'failed' AND r.left_closed IS 'failed' AS closed_for_less,
    p.kind, p.razorpay_payment_id, a.id AS appointment_id, a.window_start, a.type, ${HELD_COLUMNS}
  FROM refunds r JOIN payments p ON p.id = r.payment_id ${VISIT_JOIN}
  WHERE p.person_id = ?1`;

// The code a visit's payment was made with: one entered on the visit, or on the hold that booked it or that
// Checkout's order was made for. A late fee takes none.
const CODE_QUERY = `SELECT p.id AS payment_id, d.code, u.amount_off, p.amount, p.amount_ex_gst, p.gst_percent
  FROM payments p
  JOIN discount_code_uses u ON u.person_id = p.person_id AND u.removed_at IS NULL
  JOIN discount_codes d ON d.id = u.code_id
  LEFT JOIN slot_holds h ON h.id = u.hold_id
  WHERE p.person_id = ?1 AND ${visitOwnPayment("p")} AND p.status != 'failed'
    AND (u.appointment_id = p.appointment_id
      OR (h.state = 'booked' AND h.appointment_id = p.appointment_id)
      OR h.razorpay_order_id = p.razorpay_order_id)`;

/**
 * A payment's discount code, and what it took off in paise: before GST, and off the price the client was shown, GST
 * included, as the pay step showed it; each null where the price was not known.
 */
interface PaymentCode {
  readonly code: string;
  readonly amount_off: number | null;
  readonly took_off: number | null;
}

interface CodeRow {
  payment_id: string;
  code: string;
  amount_off: number | null;
  amount: number;
  amount_ex_gst: number | null;
  gst_percent: number | null;
}

/** What a payment's own row does not hold: its visit's no-show note, its code, and a custom order's GST. */
interface PaymentNotes {
  readonly noShows: ReadonlyMap<string, NoShowNote>;
  readonly codes: ReadonlyMap<string, PaymentCode>;
  readonly orderGst: OrderGst;
}

/** The codes the person's visit payments were made with, by payment; only the one payment's, given its ID. */
async function codesOf(db: D1Database, personId: string, paymentId: string | null = null) {
  const statement =
    paymentId === null
      ? db.prepare(CODE_QUERY).bind(personId)
      : db.prepare(`${CODE_QUERY} AND p.id = ?2`).bind(personId, paymentId);
  const { results } = await statement.all<CodeRow>();
  return new Map<string, PaymentCode>(
    results.map((row) => [row.payment_id, { code: row.code, amount_off: row.amount_off, took_off: tookOff(row) }]),
  );
}

/** What a code took off the price the client was shown, GST included: that price, as the pay step had it, less paid. */
function tookOff(row: CodeRow): number | null {
  if (row.amount_off === null) return null;
  if (row.gst_percent === null) return row.amount_off;
  const paid = {
    amount: row.amount,
    amount_ex_gst: row.amount_ex_gst ?? exGst(row.amount, row.gst_percent),
    gst_percent: row.gst_percent,
  };
  return undiscounted(paid, row.amount_off).amount - row.amount;
}

/** The visit an entry was for, when we know it. */
const visitRefOf = (row: VisitColumns) =>
  row.appointment_id === null || row.window_start === null
    ? null
    : { id: row.appointment_id, date: indiaDate(new Date(row.window_start)), type: row.type };

/** What a payment with no visit yet was for: its hold's booking, and whether that is still being made. */
function bookingOf(row: VisitColumns & HeldColumns) {
  if (visitRefOf(row) !== null) return null;
  if (row.held_type === null || row.held_date === null) return null;
  return { type: row.held_type, date: row.held_date, under_way: row.held_state === "held" };
}

/** The GST rate within a custom order's payment, by its Razorpay ID (./custom-order-gst.ts). */
type OrderGst = ReadonlyMap<string, number>;

const NO_SPLIT = { amount_ex_gst: null, gst_percent: null };

/**
 * The split before GST, at the rate the amount was sold at, or a custom order's at its fit's; both null where neither is
 * known, and for an advance, as none is due on it (docs/decisions/0432-an-advance-on-the-fit.md).
 */
function gstSplitOf(row: RateColumns & { amount: number; amount_ex_gst?: number | null }, orderGst: OrderGst) {
  if (row.kind === "advance") return NO_SPLIT;
  const rate = row.gst_percent ?? orderGst.get(row.razorpay_payment_id) ?? null;
  if (rate === null) return NO_SPLIT;
  return { amount_ex_gst: row.amount_ex_gst ?? exGst(row.amount, rate), gst_percent: rate };
}

type MoneyColumns = VisitColumns &
  RateColumns &
  HeldColumns & { created_at: string; amount: number; amount_ex_gst?: number | null };

function moneyOf(row: MoneyColumns, orderGst: OrderGst) {
  return {
    date: indiaDate(new Date(row.created_at)),
    amount: row.amount,
    ...gstSplitOf(row, orderGst),
    visit: visitRefOf(row),
    booking: bookingOf(row),
    custom_order: orderGst.has(row.razorpay_payment_id),
  };
}

const paymentOf = (row: PaymentRow, notes: PaymentNotes) => ({
  kind: "payment" as const,
  id: row.id,
  ...moneyOf(row, notes.orderGst),
  status: row.status,
  method: row.method,
  reference: row.reference,
  refunded_amount: row.refunded_amount,
  utr: paidOutsideRazorpay(row.razorpay_payment_id) ? referenceOutside(row.razorpay_payment_id) : null,
  purpose: row.kind,
  hair_system: row.hair_system,
  charge:
    row.charged_change === null || row.charged_at === null || row.charged_visit_start === null
      ? null
      : {
          change: row.charged_change === "cancelled" ? ("cancelled" as const) : ("moved" as const),
          at: row.charged_at,
          visit_started_at: row.charged_visit_start,
          amount: row.charged_amount ?? 0,
        },
  no_show: row.kind === "visit" && row.appointment_id !== null ? (notes.noShows.get(row.appointment_id) ?? null) : null,
  discount_code: notes.codes.get(row.id) ?? null,
});

const refundOf = (row: RefundRow, orderGst: OrderGst) => ({
  kind: "refund" as const,
  id: row.id,
  payment_id: row.payment_id,
  ...moneyOf(row, orderGst),
  status: row.status,
  made_again: row.status === "failed" && row.still_to_send <= 0 && row.closed_for_less === 0,
  destination: row.method,
  speed: row.speed,
});

/** The refund as its client reads it: a delayed one for what is still to send of it, none once closed for less. */
function clientRefundOf(row: RefundRow): RefundRow | null {
  if (row.closed_for_less === 1) return null;
  return row.still_to_send > 0 ? { ...row, amount: row.still_to_send } : row;
}

/**
 * A payment's refunds still on their way, or delayed, for what is still to send of them, oldest first: its own state
 * stays Paid until they are back.
 */
async function openRefundsOf(db: D1Database, paymentId: string) {
  const { results } = await db
    .prepare(
      `SELECT r.id, r.created_at, IIF(r.status = 'failed', ${STILL_TO_SEND}, r.amount) AS amount, r.status, r.speed
       FROM refunds r JOIN payments p ON p.id = r.payment_id
       WHERE r.payment_id = ?1 AND (r.status = 'created' OR (r.status = 'failed' AND ${STILL_TO_SEND} > 0))
       ORDER BY r.created_at, r.id`,
    )
    .bind(paymentId)
    .all<{ id: string; created_at: string; amount: number; status: "created" | "failed"; speed: string | null }>();
  return results.map(({ created_at: at, ...refund }) => ({ ...refund, date: indiaDate(new Date(at)) }));
}

/** The no-show notes of the visits these payments paid for. */
const noShowsOf = (db: D1Database, rows: readonly PaymentRow[], now: Date) =>
  noShowNotes(
    db,
    rows.flatMap((row) => (row.appointment_id === null ? [] : [row.appointment_id])),
    now,
  );

/**
 * A person's payments and refunds as one list, newest first. Ops read the same list on the client's page, each refund
 * at the amount asked for, one closed for less among them.
 */
export async function paymentEntries(db: D1Database, personId: string, now: Date, reader: "client" | "ops") {
  const [payments, refunds, codes, orderGst] = await Promise.all([
    db.prepare(PAYMENT_QUERY).bind(personId).all<PaymentRow>(),
    db.prepare(REFUND_QUERY).bind(personId).all<RefundRow>(),
    codesOf(db, personId),
    customOrderGst(db, personId, now),
  ]);
  const notes = { noShows: await noShowsOf(db, payments.results, now), codes, orderGst };
  const read = reader === "ops" ? refunds.results : refunds.results.map(clientRefundOf).filter((row) => row !== null);
  return [
    ...payments.results.map((row) => ({ at: row.created_at, entry: paymentOf(row, notes) })),
    ...read.map((row) => ({ at: row.created_at, entry: refundOf(row, orderGst) })),
  ]
    .sort((a, b) => b.at.localeCompare(a.at))
    .map(({ entry }) => entry);
}

/** The same list for ops, each payment with where its refunds stand, which the refund drawer sends back. */
export async function opsPaymentEntries(db: D1Database, personId: string, now: Date) {
  const [entries, soFar] = await Promise.all([paymentEntries(db, personId, now, "ops"), refundsSoFarOf(db, personId)]);
  return entries.map((entry) => {
    if (entry.kind === "refund") return entry;
    const { id, refunded_amount: sent } = entry;
    return { ...entry, refunds: soFar.get(id) ?? { given_back: sent, sent, failed: 0, asked: 0 } };
  });
}

interface CreditRow extends VisitColumns {
  id: string;
  kind: "grant" | "redeem" | "restore" | "expire" | "clawback" | "adjust";
  visits: number;
  source_kind: "referral" | "appointment" | "ops" | "import";
  referral_side: ReferralSide | null;
  created_at: string;
  cancelled_late: number;
  restored: number;
}

/**
 * The ledger's entries for the person, newest first, with the visit each was for. An entry that changed nothing,
 * a spent grant closed at its expiry, is left out. A cancel inside 24 hours is read from the visit's own change,
 * and a credit given back from the ledger's own restore. A grant from an invite says which side of it the person
 * was: the friend who was fitted through it, or the referrer who sent it.
 */
const CREDIT_QUERY = `SELECT l.id, l.kind, l.visits, l.source_kind, l.created_at,
    CASE WHEN r.id IS NULL THEN NULL WHEN r.referred_person_id = l.person_id THEN 'friend' ELSE 'referrer' END
      AS referral_side,
    a.id AS appointment_id, a.window_start, a.type,
    EXISTS (SELECT 1 FROM visit_changes c
      WHERE c.appointment_id = l.source_id AND c.kind = 'cancelled' AND c.notice = 'late') AS cancelled_late,
    EXISTS (SELECT 1 FROM credit_ledger x WHERE x.kind = 'restore' AND x.source_id = l.source_id) AS restored
  FROM credit_ledger l
  LEFT JOIN appointments a ON l.source_kind = 'appointment' AND a.id = l.source_id AND a.deleted_at IS NULL
  LEFT JOIN referral_attributions r ON l.kind = 'grant' AND l.source_kind = 'referral' AND r.id = l.source_id
  WHERE l.person_id = ?1 AND l.visits <> 0
  ORDER BY l.created_at DESC, l.rowid DESC`;

/**
 * What a ledger entry was, as the client reads it: a credit spent on a visit it did not buy is lost, unless it came
 * back, as a charge of nothing or a disputed charge refunded gives it.
 */
function creditEventOf(row: CreditRow, noShow: NoShowNote | null): CreditEvent {
  if (row.kind === "grant") return "added";
  if (row.kind === "restore") return "returned";
  if (row.kind === "expire") return "expired";
  if (row.kind === "clawback") return "withdrawn";
  if (row.kind === "adjust") return "corrected";
  const lost = row.cancelled_late === 1 || noShow?.decision === "charged";
  return lost && row.restored === 0 ? "lost" : "used";
}

/** Every change to the person's credits, newest first: the app lists them among the payments. */
export async function creditLines(db: D1Database, personId: string, now: Date) {
  const { results } = await db.prepare(CREDIT_QUERY).bind(personId).all<CreditRow>();
  const noShows = await noShowNotes(
    db,
    results.flatMap((row) => (row.appointment_id === null ? [] : [row.appointment_id])),
    now,
  );
  return results.map((row) => {
    const noShow = row.appointment_id === null ? null : (noShows.get(row.appointment_id) ?? null);
    return {
      id: row.id,
      date: indiaDate(new Date(row.created_at)),
      event: creditEventOf(row, noShow),
      visits: row.visits,
      visit: visitRefOf(row),
      source: row.kind === "grant" && row.source_kind !== "appointment" ? row.source_kind : null,
      referral_side: row.referral_side,
      no_show: noShow,
    };
  });
}

/** One of the person's entries, with its documents: a payment, or a refund; null when it is not theirs. */
export async function paymentEntry(db: D1Database, personId: string, id: string, now: Date) {
  const orderGst = await customOrderGst(db, personId, now);
  const payment = await db.prepare(`${PAYMENT_QUERY} AND p.id = ?2`).bind(personId, id).first<PaymentRow>();
  if (payment !== null) {
    const order =
      payment.appointment_id === null ? await customOrderInvoice(db, personId, payment.razorpay_payment_id) : null;
    const own = payment.invoice_issued_at === null ? null : payment.appointment_id;
    const { invoice, invoice_comes, fitted_on } = order ?? { invoice: own, invoice_comes: null, fitted_on: null };
    const receipt = payment.books_payment_id === null ? null : payment.id;
    const notes = {
      noShows: await noShowsOf(db, [payment], now),
      codes: await codesOf(db, personId, payment.id),
      orderGst,
    };
    return {
      ...paymentOf(payment, notes),
      open_refunds: await openRefundsOf(db, payment.id),
      documents: { invoice, invoice_comes, fitted_on, receipt },
    };
  }
  const row = await db.prepare(`${REFUND_QUERY} AND r.id = ?2`).bind(personId, id).first<RefundRow>();
  const refund = row === null ? null : clientRefundOf(row);
  return refund === null ? null : refundOf(refund, orderGst);
}

/** Where a payment of the person's is in Books, once it is recorded there; null when it is not theirs. */
export function receiptOf(db: D1Database, personId: string, paymentId: string) {
  return db
    .prepare("SELECT books_payment_id FROM payments WHERE id = ?1 AND person_id = ?2 AND status != 'failed'")
    .bind(paymentId, personId)
    .first<{ books_payment_id: string | null }>();
}

/**
 * A visit of the person's tax invoice, once issued; null when the visit is not theirs. A raised invoice is still a
 * draft until the pass marks it sent, and a draft is not a document the client may open (ADR 0056).
 */
export async function issuedInvoiceOf(
  db: D1Database,
  personId: string,
  visitId: string,
): Promise<{ readonly invoiceId: string | null } | null> {
  const visit = await db
    .prepare(
      `SELECT books_invoice_id, invoice_issued_at FROM appointments
       WHERE id = ?1 AND person_id = ?2 AND deleted_at IS NULL`,
    )
    .bind(visitId, personId)
    .first<{ books_invoice_id: string | null; invoice_issued_at: string | null }>();
  if (visit === null) return null;
  return { invoiceId: visit.invoice_issued_at === null ? null : visit.books_invoice_id };
}
