// Payments, following Razorpay's signed webhook events
// (docs/decisions/0044-payments-mirror.md). Razorpay is the record of what
// was paid and refunded. Events arrive at least once and in any order, so a
// payment's state only ever moves forward, and each refund is kept once.
//
// No card data is kept. A UPI handle is kept only as a keyed hash, which the
// fraud rules compare; it is never shown.

import { audienceRefundStatement } from "../attribution/audiences.ts";
import { conversionUpkeep } from "../attribution/conversion-upkeep.ts";
import { usageEventUpkeep } from "../attribution/usage-events.ts";
import { saltedHash } from "../../lib/hash.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { paymentReference } from "../../lib/references.ts";
import { toE164 } from "../../lib/mobile.ts";
import type { RazorpayPayment, RazorpayRefund } from "../../providers/payments/razorpay.ts";
import { confirmPaidHold } from "../booking/bookings.ts";
import { PAYMENT_TAKEN, statusIn } from "../../config/statuses.ts";
import { LEFT_TO_TELL } from "./payment-refunds.ts";
import { askHeardOf } from "./refund-asks.ts";
import { gaveBack } from "./refunds.ts";
import { personOfNumber, standingRecord } from "../../lib/second-numbers.ts";

type PaymentStatus = "authorized" | "captured" | "failed" | "refunded" | "partially_refunded";

/** How far along each state is. A later event with an earlier state changes nothing. */
const RANK: Readonly<Record<PaymentStatus, number>> = {
  failed: 0,
  authorized: 1,
  captured: 2,
  partially_refunded: 3,
  refunded: 4,
};

/** RANK of a stored state, in SQL; null for a state RANK does not know, which nothing then overwrites. */
const rankOf = (column: string): string =>
  `CASE ${column} ${Object.entries(RANK)
    .map(([status, rank]) => `WHEN '${status}' THEN ${String(rank)}`)
    .join(" ")} END`;

/** A payment event's state: from the event's name where it says, else from the payment. */
export function paymentStatusOf(event: string, payment: RazorpayPayment): PaymentStatus | null {
  if (event === "payment.captured" || event === "order.paid") return "captured";
  if (event === "payment.authorized") return "authorized";
  if (event === "payment.failed") return "failed";
  return payment.status === "captured" || payment.status === "authorized" || payment.status === "failed"
    ? payment.status
    : null;
}

/**
 * Writes a payment event: the payment, if new, and its state, if the event moves it forward. `linkId` names our payment
 * link it paid, where the event said which.
 */
export async function recordPayment({
  db,
  payment,
  status,
  hashSalt,
  now,
  linkId = null,
}: {
  db: D1Database;
  payment: RazorpayPayment;
  status: PaymentStatus;
  hashSalt: string;
  now: Date;
  linkId?: string | null;
}): Promise<void> {
  const personId = await writePayment({ db, payment, status, hashSalt, now });
  if (status !== "captured") return;
  await giveReference(db, payment.id, { holdId: holdIdOf(payment), linkId }, now);
  // The hold it paid for keeps its time from here until it is booked or refunded (src/domain/booking/bookings.ts).
  const madeAt = new Date(payment.created_at * 1000).toISOString();
  if (typeof payment.order_id === "string") await confirmPaidHold(db, payment.order_id, madeAt, now).run();
  // What the payment was for, to tell Google and Meta (docs/decisions/0288-attribution-and-conversions.md) and PostHog;
  // a hold's waits for its visit's booking, which records it then.
  if (personId !== null) {
    const whose = ["SELECT value FROM json_each(?1)", JSON.stringify([personId]), now.toISOString()] as const;
    await db.batch([...conversionUpkeep(db, ...whose), ...usageEventUpkeep(db, ...whose)]);
  }
}

/**
 * A payment first heard of in its refund's event, as when ops refund one whose own events never reached us. It is
 * kept as it stood before the refund, with our reference if it was captured, but its hold is not confirmed, so no
 * visit is booked for money that has gone back. Our person for it, if we know them.
 */
export async function recordRefundedPayment(
  db: D1Database,
  payment: RazorpayPayment,
  hashSalt: string,
  now: Date,
): Promise<string | null> {
  const status = payment.captured === false ? "authorized" : "captured";
  const personId = await writePayment({ db, payment, status, hashSalt, now });
  if (status === "captured") await giveReference(db, payment.id, { holdId: holdIdOf(payment), linkId: null }, now);
  return personId;
}

/** The notes we put on a payment we asked for; none on one made elsewhere. */
function notesOf(payment: RazorpayPayment): Record<string, unknown> {
  return payment.notes !== null && payment.notes !== undefined && !Array.isArray(payment.notes) ? payment.notes : {};
}

/** The hold the payment was asked for, from its notes. */
function holdIdOf(payment: RazorpayPayment): string | null {
  const holdId = notesOf(payment).hold_id;
  return typeof holdId === "string" ? holdId : null;
}

/** The payment, if new, and its state, if `status` moves it forward. Our person for it, if we know them. */
async function writePayment({
  db,
  payment,
  status,
  hashSalt,
  now,
}: {
  db: D1Database;
  payment: RazorpayPayment;
  status: PaymentStatus;
  hashSalt: string;
  now: Date;
}): Promise<string | null> {
  const at = now.toISOString();
  const notes = notesOf(payment);
  const personId = await personOf(db, notes.person_id, payment.contact ?? null);
  const appointmentId = await appointmentOf(db, notes.appointment_id);
  const vpa = payment.vpa ?? null;
  const vpaHash = vpa === null ? null : await saltedHash(hashSalt, vpa.trim().toLowerCase());
  /** Razorpay's own time for the payment, which says whether it came in time for its hold. */
  const madeAt = new Date(payment.created_at * 1000).toISOString();

  // The split before GST is the hold's, whose price is what Razorpay was asked to charge: only when the amounts
  // agree, since a payment for any other figure was not priced by the hold.
  const heldPrice = "FROM slot_holds WHERE razorpay_order_id = ?4 AND amount = ?6";
  // An advance's link gives its payment the link's notes: kept as an advance from the first event heard, so the Books
  // sync never takes it for a visit's before the link's own event lands. A client writes the notes of a Checkout
  // payment, so the note counts only for the link's own amount, never on one of our orders, and on a link not paid by
  // another payment.
  const advanceLink = `(SELECT id FROM advance_links WHERE id = ?16 AND person_id = ?2 AND amount = ?6
    AND (razorpay_payment_id IS NULL OR razorpay_payment_id = ?5)
    AND NOT EXISTS (SELECT 1 FROM slot_holds WHERE razorpay_order_id = ?4)
    AND NOT EXISTS (SELECT 1 FROM fit_approvals WHERE razorpay_order_id = ?4))`;
  const upsert = db
    .prepare(
      `INSERT INTO payments (id, person_id, appointment_id, razorpay_order_id, razorpay_payment_id, amount, currency,
         method, vpa_hash, card_network, status, captured_at, created_at, updated_at, amount_ex_gst, gst_percent,
         advance_link_id, kind)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14,
         (SELECT amount_ex_gst ${heldPrice}), (SELECT gst_percent ${heldPrice}),
         ${advanceLink}, CASE WHEN ${advanceLink} IS NULL THEN 'visit' ELSE 'advance' END)
       ON CONFLICT (razorpay_payment_id) DO UPDATE SET
         person_id = COALESCE(payments.person_id, excluded.person_id),
         appointment_id = COALESCE(payments.appointment_id, excluded.appointment_id),
         razorpay_order_id = COALESCE(payments.razorpay_order_id, excluded.razorpay_order_id),
         method = COALESCE(excluded.method, payments.method),
         vpa_hash = COALESCE(excluded.vpa_hash, payments.vpa_hash),
         card_network = COALESCE(excluded.card_network, payments.card_network),
         status = CASE WHEN ?15 > (${rankOf("payments.status")}) THEN excluded.status ELSE payments.status END,
         captured_at = COALESCE(payments.captured_at, excluded.captured_at),
         amount_ex_gst = COALESCE(payments.amount_ex_gst, excluded.amount_ex_gst),
         gst_percent = COALESCE(payments.gst_percent, excluded.gst_percent),
         advance_link_id = COALESCE(payments.advance_link_id, excluded.advance_link_id),
         kind = CASE WHEN excluded.kind = 'advance' THEN 'advance' ELSE payments.kind END,
         updated_at = excluded.updated_at`,
    )
    .bind(
      crypto.randomUUID(),
      personId,
      appointmentId,
      payment.order_id ?? null,
      payment.id,
      payment.amount,
      payment.currency,
      payment.method ?? null,
      vpaHash,
      payment.card?.network ?? null,
      status,
      status === "captured" ? at : null,
      madeAt,
      at,
      RANK[status],
      typeof notes.advance_link_id === "string" ? notes.advance_link_id : null,
    );
  // A captured advance marks its link paid in the same write, so a link whose own paid event never comes is not
  // offered to the client again.
  const linkPaid = db
    .prepare(
      `UPDATE advance_links SET razorpay_payment_id = ?1, paid_at = ?2, updated_at = ?2
       WHERE id = (SELECT advance_link_id FROM payments
         WHERE razorpay_payment_id = ?1 AND kind = 'advance' AND status = 'captured')
         AND paid_at IS NULL`,
    )
    .bind(payment.id, at);
  await db.batch([upsert, linkPaid]);
  return personId;
}

/**
 * The next number of the year ?2, kept for our own count. Payments and payment links, a one visit's and a held
 * visit's, number from one series, so a link can carry the reference its payment will have; the reference the client
 * reads, ?3, is random.
 */
const NEXT_NUMBER = `(SELECT COALESCE(MAX(number), 0) + 1 FROM (
  SELECT reference_number AS number FROM payments WHERE reference_year = ?2
  UNION ALL SELECT reference_number FROM payment_links WHERE reference_year = ?2
  UNION ALL SELECT reference_number FROM slot_holds WHERE reference_year = ?2))`;

/** The year of India's date, and a fresh reference. */
function referenceOf(now: Date): [number, string] {
  return [Number(indiaDate(now).slice(0, 4)), paymentReference()];
}

/** No payment has the reference of the link `l`. */
const UNTAKEN = (l: string) => `NOT EXISTS (SELECT 1 FROM payments taken WHERE taken.reference = ${l}.reference)`;

/** No link of the payment's visit but `l`, its own or an add-on's, asks the payment's amount with its reference free. */
const NO_TWIN = (l: string) =>
  `NOT EXISTS (SELECT 1 FROM payment_links o WHERE o.appointment_id = payments.appointment_id AND o.id <> ${l}.id
     AND o.amount = payments.amount AND ${UNTAKEN("o")})
   AND NOT EXISTS (SELECT 1 FROM payment_links o WHERE o.add_on_appointment_id = payments.appointment_id
     AND o.id <> ${l}.id AND o.amount = payments.amount AND ${UNTAKEN("o")})`;

/**
 * A captured payment's reference: the one its link was made under, which the client read on Razorpay's page, else the
 * next of its India year. Each is one statement, so two captures at once cannot take the same number. The link is the
 * one the event named, else the visit's where the amounts agree and no other of its links has that amount, or that of
 * the hold named in the payment's notes where the amounts agree.
 */
async function giveReference(
  db: D1Database,
  razorpayPaymentId: string,
  paid: { readonly holdId: string | null; readonly linkId: string | null },
  now: Date,
): Promise<void> {
  const { holdId, linkId } = paid;
  await db.batch([
    db
      .prepare(
        `UPDATE payments SET (reference_year, reference_number, reference) = (
           SELECT l.reference_year, l.reference_number, l.reference FROM payment_links l
           WHERE l.id = ?2 AND l.amount = payments.amount AND ${UNTAKEN("l")})
         WHERE razorpay_payment_id = ?1 AND reference IS NULL AND ?2 IS NOT NULL`,
      )
      .bind(razorpayPaymentId, linkId),
    db
      .prepare(
        `UPDATE payments SET (reference_year, reference_number, reference) = (
           SELECT l.reference_year, l.reference_number, l.reference FROM payment_links l
           WHERE (l.appointment_id = payments.appointment_id OR l.add_on_appointment_id = payments.appointment_id)
             AND l.amount = payments.amount AND ${UNTAKEN("l")} AND ${NO_TWIN("l")})
         WHERE razorpay_payment_id = ?1 AND reference IS NULL`,
      )
      .bind(razorpayPaymentId),
    db
      .prepare(
        `UPDATE payments SET (reference_year, reference_number, reference) = (
           SELECT h.reference_year, h.reference_number, h.reference FROM slot_holds h
           WHERE h.id = ?2 AND h.reference IS NOT NULL AND h.amount = payments.amount
             AND NOT EXISTS (SELECT 1 FROM payments taken WHERE taken.reference = h.reference))
         WHERE razorpay_payment_id = ?1 AND reference IS NULL`,
      )
      .bind(razorpayPaymentId, holdId),
    db
      .prepare(
        `UPDATE payments SET reference_year = ?2, reference_number = ${NEXT_NUMBER}, reference = ?3
         WHERE razorpay_payment_id = ?1 AND reference IS NULL`,
      )
      .bind(razorpayPaymentId, ...referenceOf(now)),
  ]);
}

/** Gives a payment recorded by hand, as a UPI payment ops confirm is, the next reference of its India year. */
export function referencePayment(db: D1Database, paymentId: string, now: Date): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE payments SET reference_year = ?2, reference_number = ${NEXT_NUMBER}, reference = ?3
       WHERE id = ?1 AND reference IS NULL`,
    )
    .bind(paymentId, ...referenceOf(now));
}

/** Gives a one visit's payment link just written its reference, which its payment then takes. */
export function referenceLink(db: D1Database, linkId: string, now: Date): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE payment_links SET reference_year = ?2, reference_number = ${NEXT_NUMBER}, reference = ?3
       WHERE id = ?1 AND reference IS NULL`,
    )
    .bind(linkId, ...referenceOf(now));
}

/** Gives the hold of a visit ops booked its reference, for the link they send the client. */
export function referenceHold(db: D1Database, holdId: string, now: Date): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE slot_holds SET reference_year = ?2, reference_number = ${NEXT_NUMBER}, reference = ?3
       WHERE id = ?1 AND reference IS NULL`,
    )
    .bind(holdId, ...referenceOf(now));
}

/**
 * Our refund's state from Razorpay's: processed and failed as they are, anything earlier still created. Created ranks
 * below both, so an event that arrives late never takes a refund back to created, and a processed one stays processed.
 */
function refundStateOf(status: string): "processed" | "failed" | "created" {
  if (status === "processed" || status === "failed") return status;
  return "created";
}

/**
 * When a refund failed: the time its event carries, or when we heard of it where the event has none. A time no later
 * than the refund's own is when it was made, not when it failed, as in the samples Razorpay publishes.
 */
function failedAt(refund: RazorpayRefund, eventAt: number | undefined, now: Date): string {
  const said = eventAt !== undefined && eventAt > refund.created_at ? eventAt * 1000 : now.getTime();
  return new Date(Math.min(said, now.getTime())).toISOString();
}

/**
 * Writes a refund event, then the payment's refunded total and state from its processed refunds. A failed refund keeps
 * when it failed, whatever else is heard of it. False, with nothing written, for a refund of a payment we have not
 * heard of. `eventAt` is the event's own time, in Unix seconds.
 */
export async function recordRefund(
  db: D1Database,
  refund: RazorpayRefund,
  now: Date,
  eventAt?: number,
): Promise<boolean> {
  const at = now.toISOString();
  const payment = await db
    .prepare("SELECT id, amount FROM payments WHERE razorpay_payment_id = ?1")
    .bind(refund.payment_id)
    .first<{ id: string; amount: number }>();
  if (payment === null) return false;

  const status = refundStateOf(refund.status);
  await db.batch([
    db
      .prepare(
        `INSERT INTO refunds (id, payment_id, razorpay_refund_id, amount, status, speed, created_at, processed_at,
           updated_at, gave_back)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
         ON CONFLICT (razorpay_refund_id) DO UPDATE SET
           status = CASE WHEN refunds.status = 'processed' OR excluded.status = 'created' THEN refunds.status
                         ELSE excluded.status END,
           speed = COALESCE(excluded.speed, refunds.speed),
           processed_at = COALESCE(refunds.processed_at, excluded.processed_at),
           updated_at = CASE WHEN refunds.status = 'failed' AND excluded.status <> 'processed' THEN refunds.updated_at
                             ELSE excluded.updated_at END`,
      )
      .bind(
        crypto.randomUUID(),
        payment.id,
        refund.id,
        refund.amount,
        status,
        refund.speed_processed ?? refund.speed_requested ?? null,
        new Date(refund.created_at * 1000).toISOString(),
        status === "processed" ? at : null,
        status === "failed" ? failedAt(refund, eventAt, now) : at,
        gaveBack(refund.receipt),
      ),
    db
      .prepare(
        `UPDATE payments SET
           refunded_amount = (SELECT COALESCE(SUM(amount), 0) FROM refunds WHERE payment_id = ?1 AND status = 'processed'),
           status = CASE
             WHEN (SELECT COALESCE(SUM(amount), 0) FROM refunds WHERE payment_id = ?1 AND status = 'processed') >= ?2
               THEN 'refunded'
             WHEN (SELECT COALESCE(SUM(amount), 0) FROM refunds WHERE payment_id = ?1 AND status = 'processed') > 0
               THEN 'partially_refunded'
             ELSE status END,
           updated_at = ?3
         WHERE id = ?1`,
      )
      .bind(payment.id, payment.amount, at),
    ...(refund.receipt ? [askHeardOf(db, refund.payment_id, refund.receipt, at)] : []),
    // A first fit's payment refunded in full: its client leaves the Converted clients lists.
    audienceRefundStatement(db, payment.id),
    // Once processed, PostHog hears of it.
    ...usageEventUpkeep(
      db,
      "SELECT person_id FROM payments WHERE id IN (SELECT value FROM json_each(?1))",
      JSON.stringify([payment.id]),
      at,
    ),
  ]);
  return true;
}

/** A refund as we keep it, after its latest event: what ops are told of one that failed. */
interface KeptRefund {
  readonly status: "created" | "processed" | "failed";
  readonly amount: number;
  /** What its payment's failed refunds still have to send (LEFT_TO_TELL, ./payment-refunds.ts). */
  readonly stillToSend: number;
  readonly paymentId: string;
  readonly personId: string | null;
}

export async function keptRefund(db: D1Database, razorpayRefundId: string): Promise<KeptRefund | null> {
  return db
    .prepare(
      `SELECT r.status, r.amount, ${LEFT_TO_TELL} AS stillToSend, p.razorpay_payment_id AS paymentId,
         p.person_id AS personId
       FROM refunds r JOIN payments p ON p.id = r.payment_id WHERE r.razorpay_refund_id = ?1`,
    )
    .bind(razorpayRefundId)
    .first<KeptRefund>();
}

/**
 * Another payment captured on the same order: a client who paid twice, a late authorisation after a retry at
 * Checkout. Null when this is the order's only one.
 */
export async function otherCaptureOf(db: D1Database, payment: RazorpayPayment): Promise<string | null> {
  if (typeof payment.order_id !== "string") return null;
  return db
    .prepare(
      `SELECT razorpay_payment_id FROM payments
       WHERE razorpay_order_id = ?1 AND razorpay_payment_id <> ?2
         AND ${statusIn("status", PAYMENT_TAKEN)}
       ORDER BY created_at LIMIT 1`,
    )
    .bind(payment.order_id, payment.id)
    .first<string>("razorpay_payment_id");
}

/** Our person: named in our order's notes, or whom that record has since been merged into; else found by the mobile number paid with. Never made up. */
async function personOf(db: D1Database, notedId: unknown, contact: string | null): Promise<string | null> {
  if (typeof notedId === "string") {
    const noted = await standingRecord(db, notedId);
    if (noted !== null) return noted;
  }
  const mobile = contact === null ? null : toE164(contact);
  return mobile === null ? null : personOfNumber(db, mobile);
}

async function appointmentOf(db: D1Database, notedId: unknown): Promise<string | null> {
  if (typeof notedId !== "string") return null;
  const found = await db.prepare("SELECT id FROM appointments WHERE id = ?1").bind(notedId).first<{ id: string }>();
  return found?.id ?? null;
}
