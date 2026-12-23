// The client's approval of the hair system the technician chose at a one visit, and its payment, before the fit starts
// (docs/decisions/0358-the-fit-is-paid-before-it-starts.md): one row a visit. The technician asks, and asks again with
// another hair system until it is paid; the client approves and pays in their own app, by Checkout on an order made for
// the price as it then stands, or asks for another; a discount code that leaves nothing to pay approves it free. The
// fit's piece step waits until it is paid or free (src/routes/tech/jobs.piece.ts).

import { recordPayment } from "./payments.ts";
import { advanceBackFrom, advanceForVisit, advanceStillFor, lessVisitAdvance } from "./advance-links.ts";
import { fittedParts, fittedPrice } from "./fitted-price.ts";
import { codeAsRead, codeOnVisit, priceAfterCode, type Entered, type Removed } from "./discount-code-uses.ts";
import { enterOnVisit, removeFromVisit } from "./discount-code-visits.ts";
import type { Price } from "./price-book.ts";
import type { PriceParts } from "../../policy/packages.ts";
import type { OwedDeps } from "./refunds-owed.ts";
import { giveBackInFull } from "./visit-given-back.ts";
import { ALERT_WORDS } from "../../config/alert-words.ts";
import { queueMessageOnce } from "../messages/queued-messages.ts";
import { indiaDate } from "../../lib/india-time.ts";
import type { PaymentsProvider } from "../../providers/payments/index.ts";
import type { AlertOnce } from "../platform/alerts.ts";

export const FIT_APPROVAL_STATES = ["asked", "not_this_one", "paid", "free", "withdrawn"] as const;
type FitApprovalState = (typeof FIT_APPROVAL_STATES)[number];

/** The approval as the technician's card shows it: never an amount. */
export interface FitApproval {
  readonly state: FitApprovalState;
  /** The first fit's service the technician chose, by its tier. */
  readonly product: string;
  readonly asks: number;
  readonly asked_at: string;
  readonly answered_at: string | null;
  readonly paid_at: string | null;
  /** Paid, and given back in full since: asked again before the fit starts. */
  readonly refunded: boolean;
}

interface ApprovalRow {
  readonly appointment_id: string;
  readonly tier: string;
  readonly state: FitApprovalState;
  readonly asks: number;
  readonly asked_at: string;
  readonly answered_at: string | null;
  readonly paid_at: string | null;
  readonly razorpay_order_id: string | null;
  readonly order_amount: number | null;
  readonly order_use_id: string | null;
  readonly razorpay_payment_id: string | null;
  /** 1 where its payment was given back in full. */
  readonly given_back: number;
}

/** A paid approval whose payment ops gave back in full: it may be asked again. */
const GIVEN_BACK = `EXISTS (SELECT 1 FROM payments p WHERE p.razorpay_payment_id = fit_approvals.razorpay_payment_id
  AND p.refunded_amount >= p.amount)`;

const COLUMNS = `appointment_id, tier, state, asks, asked_at, answered_at, paid_at, razorpay_order_id, order_amount,
  order_use_id, razorpay_payment_id, (${GIVEN_BACK}) AS given_back`;

/**
 * A visit still open: not cancelled, and no close landed, from the technician's phone or by ops' hand. An ask on a
 * visit closed any other way than done is paid for nothing, so neither the client's pay nor Razorpay's word takes it.
 */
const STILL_OPEN = (visit: string) =>
  `EXISTS (SELECT 1 FROM appointments a WHERE a.id = ${visit} AND a.status <> 'cancelled' AND a.deleted_at IS NULL)
   AND NOT EXISTS (SELECT 1 FROM job_events e WHERE e.appointment_id = ${visit} AND e.kind = 'outcome'
     AND e.superseded = 0)
   AND NOT EXISTS (SELECT 1 FROM visit_outcomes o WHERE o.appointment_id = ${visit} AND o.closed_by IS NOT NULL)`;

/** Checkout's order let go, so the next pay makes one for the price as it then stands. */
const NO_ORDER = `razorpay_order_id = NULL, order_amount = NULL, order_amount_ex_gst = NULL, order_gst_percent = NULL,
  order_use_id = NULL`;

/**
 * For the batch that takes a booked add-on off a one visit: Checkout's order for the price with it is let go where that
 * take-off (`removalId`) took it off, so a payment on that order is "off_its_order" (`fitPaid`).
 */
export const fitOrderLetGo = (
  db: D1Database,
  removed: { readonly visitId: string; readonly removalId: string; readonly at: string },
) =>
  db
    .prepare(
      `UPDATE fit_approvals SET ${NO_ORDER}, updated_at = ?3
       WHERE appointment_id = ?1 AND state = 'asked' AND razorpay_order_id IS NOT NULL
         AND EXISTS (SELECT 1 FROM appointment_add_ons WHERE appointment_id = ?1 AND removal_id = ?2)`,
    )
    .bind(removed.visitId, removed.removalId, removed.at);

const approvalOfRow = (row: ApprovalRow): FitApproval => ({
  state: row.state,
  product: row.tier,
  asks: row.asks,
  asked_at: row.asked_at,
  answered_at: row.answered_at,
  paid_at: row.paid_at,
  refunded: row.state === "paid" && row.given_back === 1,
});

const rowOf = (db: D1Database, appointmentId: string): Promise<ApprovalRow | null> =>
  db.prepare(`SELECT ${COLUMNS} FROM fit_approvals WHERE appointment_id = ?1`).bind(appointmentId).first<ApprovalRow>();

/** The visit's approval as it stands; null while none was asked for. */
export async function fitApprovalOf(db: D1Database, appointmentId: string): Promise<FitApproval | null> {
  const row = await rowOf(db, appointmentId);
  return row === null ? null : approvalOfRow(row);
}

/**
 * Whether the fit of this hair system may start: the one approved, paid for and not given back, or free. Another hair
 * system after paying waits until ops give the payment back in full and the technician asks again (ADR 0358,
 * decision 5).
 */
export async function fitMayStart(db: D1Database, appointmentId: string, product: string): Promise<boolean> {
  const row = await rowOf(db, appointmentId);
  if (row?.tier !== product) return false;
  return row.state === "free" || (row.state === "paid" && row.given_back !== 1);
}

/** The technician's ask: whose, which visit, which hair system, under which of their phone's events, and when. */
export interface FitAsk {
  readonly appointmentId: string;
  readonly technicianId: string;
  readonly eventId: string;
  readonly product: string;
  readonly now: Date;
}

/**
 * Asks the client to approve the hair system chosen, first or again: another hair system, or the same one asked
 * again, which the client is told of afresh, as is one a code left free, since nothing was paid. Nothing changes one
 * paid until ops give the payment back in full, as for a dearer hair system after paying (ADR 0358, decision 5), and
 * an event sent again lands once. Answers the approval as it then stands.
 */
export async function askFitApproval(db: D1Database, ask: FitAsk): Promise<FitApproval | null> {
  await db
    .prepare(
      `INSERT INTO fit_approvals (appointment_id, tier, state, asks, ask_event_id, technician_id, asked_at, updated_at)
       VALUES (?1, ?2, 'asked', 1, ?3, ?4, ?5, ?5)
       ON CONFLICT (appointment_id) DO UPDATE SET tier = excluded.tier, state = 'asked', asks = asks + 1,
         ask_event_id = excluded.ask_event_id, technician_id = excluded.technician_id, asked_at = excluded.asked_at,
         answered_at = NULL, unpaid_alerted_at = NULL, razorpay_payment_id = NULL, paid_at = NULL, ${NO_ORDER},
         updated_at = excluded.updated_at
       WHERE ask_event_id IS NOT excluded.ask_event_id
         AND (state <> 'paid' OR ${GIVEN_BACK})`,
    )
    .bind(ask.appointmentId, ask.product, ask.eventId, ask.technicianId, ask.now.toISOString())
    .run();
  return fitApprovalOf(db, ask.appointmentId);
}

/** The visit as its price needs it: whose, its day, and whether it is still open; null for none of this client's. */
async function visitOf(db: D1Database, appointmentId: string, personId: string | null) {
  const row = await db
    .prepare(
      `SELECT person_id, window_start, (${STILL_OPEN("?1")}) AS open FROM appointments
       WHERE id = ?1 AND deleted_at IS NULL`,
    )
    .bind(appointmentId)
    .first<{ person_id: string; window_start: string; open: number }>();
  if (row === null || (personId !== null && row.person_id !== personId)) return null;
  return { appointmentId, personId: row.person_id, day: indiaDate(new Date(row.window_start)), open: row.open === 1 };
}

/** The approval with its hair system's name, as the console names its service; null for one no longer named. */
export interface NamedFitApproval extends FitApproval {
  readonly product_name: string | null;
}

/** The approval as the client's app shows it: the hair system, its price, and what is left once their code is off. */
export interface ClientFitApproval extends NamedFitApproval {
  /** What the client pays, GST included, their code taken off; null while the hair system has no price that day. */
  readonly price: Price | null;
  readonly list_price: Price | null;
  /** The price in its parts: the hair system, the code off it, and the package's service visit. */
  readonly parts: PriceParts | null;
  /** The add-ons booked with the visit, each at its own price, which `price` holds. */
  readonly add_ons: { readonly code: string; readonly name: string; readonly price: Price }[];
  readonly code: string | null;
  /** In paise, with GST: the paid advance Approve and pay takes off `price`; null for none. */
  readonly advance: number | null;
}

/** The visit's approval with its hair system's name, as the client and ops read it; null while none was asked for. */
export async function namedFitApproval(db: D1Database, appointmentId: string): Promise<NamedFitApproval | null> {
  const row = await rowOf(db, appointmentId);
  if (row === null) return null;
  const named = await db
    .prepare("SELECT name FROM services WHERE kind = 'first_fit' AND tier = ?1")
    .bind(row.tier)
    .first<{ name: string }>();
  return { ...approvalOfRow(row), product_name: named?.name ?? null };
}

/** The client's view of the visit's approval; null while none was asked for. */
export async function clientFitApproval(db: D1Database, appointmentId: string): Promise<ClientFitApproval | null> {
  const approval = await namedFitApproval(db, appointmentId);
  if (approval === null) return null;
  const visit = await visitOf(db, appointmentId, null);
  const listed = visit === null ? null : await fittedPrice(db, { ...visit, tier: approval.product });
  const code = (await codeOnVisit(db, appointmentId))?.code ?? null;
  if (visit === null || listed === null) {
    return { ...approval, price: null, list_price: null, parts: null, add_ons: [], code, advance: null };
  }
  const { price } = await priceAfterCode(db, appointmentId, listed);
  const { parts, addOns } = await fittedParts(db, visit, approval.product, { listed, price });
  const add_ons = addOns.map(({ code: addOn, name, price: its }) => ({ code: addOn, name, price: its }));
  const advance = (await advanceForVisit(db, visit))?.amount ?? null;
  return { ...approval, price, list_price: listed, parts, add_ons, code, advance };
}

/** Whom Checkout's window is for: the client's name and number, and the hair system asked, by its tier. */
export const whoPaysForFit = (db: D1Database, appointmentId: string) =>
  db
    .prepare(
      `SELECT p.name, p.mobile_e164, f.tier FROM appointments a JOIN people p ON p.id = a.person_id
       JOIN fit_approvals f ON f.appointment_id = a.id WHERE a.id = ?1`,
    )
    .bind(appointmentId)
    .first<{ name: string; mobile_e164: string; tier: string }>();

/** What paying for the fit asks of the app: Checkout on this order, or nothing, as it is free or paid already. */
export type FitPay =
  | { readonly kind: "pay"; readonly orderId: string; readonly amount: number }
  | { readonly kind: "free" }
  | { readonly kind: "paid" };

export type FitPayRefusal = "not_found" | "not_asked" | "unpriced" | "code_changing";

/**
 * The client approves the hair system asked and pays: Checkout's order for the price as it stands, the one made before
 * while the price is the same, else a new one; a price a code leaves at nothing approves it free. Only while it is
 * asked: another hair system asked since, or one the client asked to change, takes a new ask first.
 */
export async function payForFit(
  db: D1Database,
  payments: PaymentsProvider,
  given: { readonly appointmentId: string; readonly personId: string; readonly now: Date },
): Promise<FitPay | FitPayRefusal> {
  const visit = await visitOf(db, given.appointmentId, given.personId);
  if (visit === null) return "not_found";
  const row = await rowOf(db, given.appointmentId);
  if (row === null) return "not_asked";
  if (row.state === "paid" || row.state === "free") return { kind: row.state };
  if (row.state !== "asked" || !visit.open) return "not_asked";
  const listed = await fittedPrice(db, { ...visit, tier: row.tier });
  if (listed === null) return "unpriced";
  const after = await lessVisitAdvance(db, given, listed, given.now);
  const advance = after.advance;
  const at = given.now.toISOString();
  const asRead = `appointment_id = ?1 AND state = 'asked' AND asks = ?2 AND ${codeAsRead("?1", "?3")}`;
  if (after.price.amount === 0) {
    const written = await db.batch([
      ...after.fix,
      db
        .prepare(
          `UPDATE fit_approvals SET state = 'free', answered_at = ?4, ${NO_ORDER}, updated_at = ?4
           WHERE ${asRead} AND ${advanceStillFor("?5", "?1")}`,
        )
        .bind(given.appointmentId, row.asks, after.useId, at, advance?.id ?? null),
      ...after.offVisit({
        sql: "EXISTS (SELECT 1 FROM fit_approvals WHERE appointment_id = ?2 AND answered_at = ?4 AND state = 'free')",
        by: at,
      }),
    ]);
    const freed = written.at(advance === null ? -1 : -2);
    return freed?.meta.changes === 1 ? { kind: "free" } : "code_changing";
  }
  const sameOrder = row.order_amount === after.price.amount && row.order_use_id === after.useId;
  if (row.razorpay_order_id !== null && sameOrder) {
    return { kind: "pay", orderId: row.razorpay_order_id, amount: after.price.amount };
  }
  const order = await payments.createOrder({
    amount: after.price.amount,
    receipt: given.appointmentId,
    notes: { fit_approval: given.appointmentId, appointment_id: given.appointmentId, person_id: given.personId },
  });
  const claimed = await db.batch([
    ...after.fix,
    db
      .prepare(
        `UPDATE fit_approvals SET razorpay_order_id = ?4, order_amount = ?5, order_amount_ex_gst = ?6,
           order_gst_percent = ?7, order_use_id = ?3, updated_at = ?8
         WHERE ${asRead} AND razorpay_order_id IS ?9 AND ${advanceStillFor("?10", "?1")}`,
      )
      .bind(
        given.appointmentId,
        row.asks,
        after.useId,
        order.id,
        after.price.amount,
        after.price.amount_ex_gst,
        after.price.gst_percent,
        at,
        row.razorpay_order_id,
        advance?.id ?? null,
      ),
    ...after.offVisit({
      sql: "EXISTS (SELECT 1 FROM fit_approvals WHERE appointment_id = ?2 AND razorpay_order_id = ?4)",
      by: order.id,
    }),
  ]);
  if (claimed.at(advance === null ? -1 : -2)?.meta.changes === 1)
    return { kind: "pay", orderId: order.id, amount: after.price.amount };
  // Another pay of the same ask at the same moment claimed first, or a code went on or came off meanwhile: Checkout
  // pays only the order the row names.
  const now = await rowOf(db, given.appointmentId);
  const theirs = now?.order_amount === after.price.amount && now.order_use_id === after.useId;
  if (now?.state === "asked" && now.razorpay_order_id !== null && theirs) {
    return { kind: "pay", orderId: now.razorpay_order_id, amount: now.order_amount };
  }
  return "code_changing";
}

/** The client asks for another hair system: the technician chooses again and asks afresh. */
export async function notThisOne(
  db: D1Database,
  given: { readonly appointmentId: string; readonly personId: string; readonly now: Date },
): Promise<FitApproval | "not_found" | "not_asked"> {
  if ((await visitOf(db, given.appointmentId, given.personId)) === null) return "not_found";
  const at = given.now.toISOString();
  const written = await db
    .prepare(
      `UPDATE fit_approvals SET state = 'not_this_one', answered_at = ?2, ${NO_ORDER}, updated_at = ?2
       WHERE appointment_id = ?1 AND state = 'asked'`,
    )
    .bind(given.appointmentId, at)
    .run();
  if (written.meta.changes !== 1) return "not_asked";
  return (await fitApprovalOf(db, given.appointmentId)) ?? "not_asked";
}

/**
 * The client enters their discount code on the visit as they approve its hair system, before paying. The next pay
 * makes an order for the price it leaves, as the order made before no longer matches it.
 */
export async function enterCodeForFit(
  db: D1Database,
  given: { readonly appointmentId: string; readonly personId: string; readonly text: string; readonly now: Date },
): Promise<Entered | "not_asked"> {
  const visit = await visitOf(db, given.appointmentId, given.personId);
  if (visit === null) return { kind: "not_found" };
  if (!visit.open) return "not_asked";
  if ((await rowOf(db, given.appointmentId))?.state !== "asked") return "not_asked";
  const by = { kind: "client", id: given.personId } as const;
  return enterOnVisit(db, { visitId: given.appointmentId, text: given.text, by }, given.now);
}

/** The client takes their code off the visit before paying. */
export async function removeCodeForFit(
  db: D1Database,
  given: { readonly appointmentId: string; readonly personId: string; readonly requestId: string; readonly now: Date },
): Promise<Exclude<Removed, "expired"> | "not_asked"> {
  if ((await visitOf(db, given.appointmentId, given.personId)) === null) return "not_found";
  if ((await rowOf(db, given.appointmentId))?.state !== "asked") return "not_asked";
  const by = { kind: "client", id: given.personId } as const;
  return removeFromVisit(db, { visitId: given.appointmentId, by, requestId: given.requestId }, given.now);
}

/** The visit whose approval names this order; null for an order let go, or none of ours. */
export async function fitOfOrder(db: D1Database, orderId: string): Promise<string | null> {
  const row = await db
    .prepare("SELECT appointment_id FROM fit_approvals WHERE razorpay_order_id = ?1")
    .bind(orderId)
    .first<{ appointment_id: string }>();
  return row?.appointment_id ?? null;
}

/** The approval a payment was for, from the notes our order gave it. */
export function fitOfNotes(notes: unknown): string | null {
  if (notes === null || typeof notes !== "object" || Array.isArray(notes)) return null;
  const visit = (notes as Record<string, unknown>).fit_approval;
  return typeof visit === "string" && /^[0-9a-f-]{36}$/.test(visit) ? visit : null;
}

/** A payment captured on a fit's order: which visit, the order and the payment, and when it was made. */
export interface FitPayment {
  readonly appointmentId: string;
  readonly orderId: string;
  readonly razorpayPaymentId: string;
  readonly paidAt: string;
}

/**
 * The approval paid, once, by a payment on the order it names while the visit is open and has the code the order was
 * priced under, however that code came to it, and no other: the payment takes the order's
 * split before GST where the amounts agree, and the client's receipt is queued, once, as a link's is. A payment on an
 * order let go since, or after the visit closed, is "off_its_order": kept as the visit's, for ops to give back.
 */
export async function fitPaid(db: D1Database, paid: FitPayment, now: Date): Promise<"paid" | "off_its_order"> {
  const at = now.toISOString();
  await db.batch([
    db
      .prepare(
        `UPDATE fit_approvals SET state = 'paid', razorpay_payment_id = ?3, paid_at = ?4,
           answered_at = COALESCE(answered_at, ?4), updated_at = ?5
         WHERE appointment_id = ?1 AND razorpay_order_id = ?2 AND state = 'asked' AND ${STILL_OPEN("?1")}
           AND ${codeAsRead("?1", "fit_approvals.order_use_id")}`,
      )
      .bind(paid.appointmentId, paid.orderId, paid.razorpayPaymentId, paid.paidAt, at),
    db
      .prepare(
        `UPDATE payments SET
           amount_ex_gst = COALESCE(amount_ex_gst, (SELECT order_amount_ex_gst FROM fit_approvals WHERE razorpay_order_id = ?2)),
           gst_percent = COALESCE(gst_percent, (SELECT order_gst_percent FROM fit_approvals WHERE razorpay_order_id = ?2))
         WHERE razorpay_payment_id = ?1
           AND amount = (SELECT order_amount FROM fit_approvals WHERE razorpay_order_id = ?2)`,
      )
      .bind(paid.razorpayPaymentId, paid.orderId),
  ]);
  const row = await rowOf(db, paid.appointmentId);
  if (row?.state !== "paid" || row.razorpay_payment_id !== paid.razorpayPaymentId) return "off_its_order";
  // Queued once however often Razorpay says so, and again by its next word should this write fail.
  const visit = await visitOf(db, paid.appointmentId, null);
  if (visit !== null) {
    const subject = { kind: "appointment", id: paid.appointmentId };
    const receipt = { id: crypto.randomUUID(), personId: visit.personId, kind: "link_paid", subject, at } as const;
    await queueMessageOnce(db, receipt, row.asked_at).run();
  }
  return "paid";
}

/**
 * The technician asks whether the client has paid, where Razorpay's word has not come: a payment captured on the
 * approval's order is recorded and the approval paid, as the webhook would. Answers the approval as it then stands.
 */
export async function checkFitPayment(
  db: D1Database,
  payments: PaymentsProvider,
  given: { readonly appointmentId: string; readonly hashSalt: string; readonly now: Date },
): Promise<FitApproval | null> {
  const row = await rowOf(db, given.appointmentId);
  if (row?.state !== "asked" || row.razorpay_order_id === null) return row === null ? null : approvalOfRow(row);
  const visit = await visitOf(db, given.appointmentId, null);
  const captured = (await payments.orderPayments(row.razorpay_order_id)).find(
    (payment) => payment.status === "captured",
  );
  if (visit === null || captured === undefined) return approvalOfRow(row);
  const notes = { fit_approval: given.appointmentId, appointment_id: given.appointmentId, person_id: visit.personId };
  const payment = { ...captured, notes };
  await recordPayment({ db, payment, status: "captured", hashSalt: given.hashSalt, now: given.now });
  const paidAt = new Date(captured.created_at * 1000).toISOString();
  const paid = { appointmentId: given.appointmentId, orderId: row.razorpay_order_id, razorpayPaymentId: captured.id };
  await fitPaid(db, { ...paid, paidAt }, given.now);
  return fitApprovalOf(db, given.appointmentId);
}

/**
 * At the close of a one visit that fitted nothing today: an ask not paid is withdrawn. A payment made is given back in
 * full where the client decided against the fit; where the fit is booked for another day, the Tasks board asks ops to
 * give it back or keep it against that fit (REFUND_OWED_NOT_FITTED). An advance the price was net of is freed for the
 * fit to come, unless the payment is kept for that fit.
 */
export async function settleUnfitted(
  db: D1Database,
  deps: OwedDeps,
  visit: { readonly appointmentId: string; readonly fitLater: boolean },
  now: Date,
): Promise<void> {
  await db
    .prepare(
      `UPDATE fit_approvals SET state = 'withdrawn', ${NO_ORDER}, updated_at = ?2
       WHERE appointment_id = ?1 AND state IN ('asked', 'not_this_one')`,
    )
    .bind(visit.appointmentId, now.toISOString())
    .run();
  const row = await rowOf(db, visit.appointmentId);
  if (row?.state !== "paid" || !visit.fitLater) await advanceBackFrom(db, visit.appointmentId, now.toISOString()).run();
  if (row?.state !== "paid" || row.razorpay_payment_id === null || visit.fitLater) return;
  await giveBackInFull(
    db,
    deps,
    { appointmentId: visit.appointmentId, razorpayPaymentId: row.razorpay_payment_id },
    now,
  );
}

/** How long an ask may wait unpaid before ops are told: a quarter of an hour. */
const UNPAID_ALERT_MINUTES = 15;

/** Ops told, once an ask, of a client who has not paid a quarter of an hour after it. */
export async function alertUnpaidFits(db: D1Database, alertOnce: AlertOnce, now: Date): Promise<number> {
  const since = new Date(now.getTime() - UNPAID_ALERT_MINUTES * 60_000).toISOString();
  const { results } = await db
    .prepare(
      `SELECT appointment_id, tier, asks FROM fit_approvals
       WHERE state = 'asked' AND asked_at <= ?1 AND unpaid_alerted_at IS NULL
         AND ${STILL_OPEN("fit_approvals.appointment_id")}`,
    )
    .bind(since)
    .all<{ appointment_id: string; tier: string; asks: number }>();
  for (const row of results) {
    await alertOnce({
      key: `fit_unpaid:${row.appointment_id}:${String(row.asks)}`,
      message: ALERT_WORDS.fit_unpaid({ visit: row.appointment_id, product: row.tier, minutes: UNPAID_ALERT_MINUTES }),
    });
    await db
      .prepare("UPDATE fit_approvals SET unpaid_alerted_at = ?2 WHERE appointment_id = ?1 AND asks = ?3")
      .bind(row.appointment_id, now.toISOString(), row.asks)
      .run();
  }
  return results.length;
}
