// An add-on the technician takes off their visit under way (docs/decisions/0428-add-ons.md): it stops standing, and
// its money goes back by itself. A link not yet paid closes, at Razorpay too; one paid is refunded in full; one booked
// and paid with the visit gives back its own part of that payment. Each refund carries a receipt of its own, so a tap
// sent again gives nothing back twice (docs/decisions/0100-a-refund-is-made-once.md); one Razorpay refuses, or will
// not say it made, is left to ops, told once.

import { rupees } from "@maneman/web-kit/money";
import { PAYMENT_TAKEN, statusIn } from "../../config/statuses.ts";
import { sha256Hex } from "../../lib/hash.ts";
import { VISIT_UNDER_WAY } from "../booking/add-ons-on-the-day.ts";
import type { Asked } from "../booking/demo-to-service.ts";
import { paymentsTab } from "../platform/alerts.ts";
import { cancelAtRazorpay, type ClosingDeps } from "./payment-link-close.ts";
import { GIVEN_BACK } from "./payment-refunds.ts";
import { askRefund, refundLeftToOps, refundReceipt } from "./refunds.ts";

interface StandingRow {
  person_id: string;
  name: string;
  added_from: "booking" | "visit";
  amount: number;
  removed_at: string | null;
  link_id: string | null;
  razorpay_payment_id: string | null;
}

/** The add-on on this technician's visit under way, standing or taken off, with its own link; null for none. */
function addOnOnVisit(db: D1Database, asked: Asked & { readonly code: string }): Promise<StandingRow | null> {
  return db
    .prepare(
      `SELECT a.person_id, o.name, d.added_from, d.amount, d.removed_at, l.id AS link_id,
              CASE WHEN l.paid_at IS NOT NULL THEN l.razorpay_payment_id END AS razorpay_payment_id
       FROM appointment_add_ons d
       JOIN appointments a ON a.id = d.appointment_id
       JOIN add_ons o ON o.code = d.add_on
       LEFT JOIN payment_links l ON l.appointment_id = d.appointment_id AND l.add_on = d.add_on
       WHERE d.appointment_id = ?1 AND d.add_on = ?2 AND a.technician_id = ?3 AND ${VISIT_UNDER_WAY}`,
    )
    .bind(asked.jobId, asked.code, asked.technicianId)
    .first<StandingRow>();
}

/** A payment the client made, what is left of it in paise, and our ID for it; null for none taken. */
interface Taken {
  readonly id: string;
  readonly razorpayPaymentId: string;
  readonly left: number;
}

const TAKEN_COLUMNS = `p.id, p.razorpay_payment_id AS razorpayPaymentId, p.amount - ${GIVEN_BACK} AS left`;

/** The payment that paid the add-on's own link. */
function paidByLink(db: D1Database, razorpayPaymentId: string): Promise<Taken | null> {
  return db
    .prepare(
      `SELECT ${TAKEN_COLUMNS} FROM payments p
       WHERE p.razorpay_payment_id = ?1 AND ${statusIn("p.status", PAYMENT_TAKEN)}`,
    )
    .bind(razorpayPaymentId)
    .first<Taken>();
}

/** The visit's own payment, which a booked add-on was paid with: never an add-on's link, nor a late fee. */
function paidWithVisit(db: D1Database, appointmentId: string): Promise<Taken | null> {
  return db
    .prepare(
      `SELECT ${TAKEN_COLUMNS} FROM payments p
       WHERE p.appointment_id = ?1 AND p.kind = 'visit' AND ${statusIn("p.status", PAYMENT_TAKEN)}
         AND p.razorpay_payment_id NOT IN (
           SELECT l.razorpay_payment_id FROM payment_links l
           WHERE l.appointment_id = ?1 AND l.add_on IS NOT NULL AND l.razorpay_payment_id IS NOT NULL)
       ORDER BY p.created_at LIMIT 1`,
    )
    .bind(appointmentId)
    .first<Taken>();
}

/** What to give back of a payment, and what to tell ops of it where Razorpay will not. */
interface GivenBack {
  readonly payment: Taken;
  readonly amount: number;
  readonly receipt: string;
  readonly appointmentId: string;
  readonly personId: string;
  readonly what: string;
}

async function giveBack(db: D1Database, deps: ClosingDeps, back: GivenBack, now: Date): Promise<void> {
  const amount = Math.min(back.amount, back.payment.left);
  if (amount <= 0) return;
  const refund = { amount, receipt: back.receipt, notes: { appointment_id: back.appointmentId } };
  const outcome = await askRefund(deps.payments, back.payment.razorpayPaymentId, refund, { record: { db, now } });
  if (outcome.kind === "refunded") {
    deps.log.info("add_on_refunded", { appointment_id: back.appointmentId, amount });
    return;
  }
  await deps.alertOnce({
    key: `add_on_refund:${back.receipt}`,
    message: refundLeftToOps(
      outcome.kind,
      `${rupees(amount)} for ${back.what}`,
      back.payment.razorpayPaymentId,
      amount,
    ),
    link: paymentsTab(back.personId),
  });
}

/** All that is left of the payment that paid an add-on's own link, under that payment's own receipt. */
async function giveBackLink(
  db: D1Database,
  deps: ClosingDeps,
  link: Omit<GivenBack, "payment" | "amount" | "receipt"> & { readonly razorpayPaymentId: string },
  now: Date,
): Promise<void> {
  const payment = await paidByLink(db, link.razorpayPaymentId);
  if (payment === null) return;
  const receipt = refundReceipt({ kind: "payment", paymentId: payment.id });
  await giveBack(db, deps, { ...link, payment, amount: payment.left, receipt }, now);
}

/**
 * An add-on's link paid after the add-on was taken off, as one Razorpay would not close, or paid as it closed: what was
 * paid goes back in full. Nothing for any other link.
 */
export async function refundIfTakenOff(
  db: D1Database,
  deps: ClosingDeps,
  linkId: string | null,
  now: Date,
): Promise<void> {
  if (linkId === null) return;
  const paid = await db
    .prepare(
      `SELECT l.appointment_id, l.razorpay_payment_id, a.person_id, o.name FROM payment_links l
       JOIN appointment_add_ons d ON d.appointment_id = l.appointment_id AND d.add_on = l.add_on
       JOIN appointments a ON a.id = l.appointment_id
       JOIN add_ons o ON o.code = l.add_on
       WHERE l.id = ?1 AND l.paid_at IS NOT NULL AND l.razorpay_payment_id IS NOT NULL AND d.removed_at IS NOT NULL`,
    )
    .bind(linkId)
    .first<{ appointment_id: string; razorpay_payment_id: string; person_id: string; name: string }>();
  if (paid === null) return;
  const { appointment_id: appointmentId, person_id: personId } = paid;
  const what = `${paid.name.toLowerCase()} at visit ${appointmentId}`;
  await giveBackLink(db, deps, { razorpayPaymentId: paid.razorpay_payment_id, appointmentId, personId, what }, now);
}

/**
 * The add-on taken off the visit, once: asked again, as a tap after the phone stopped waiting for the first, it is
 * answered as taken off. Its link closes where unpaid; what was paid for it goes back in full. Its minutes stay on the
 * visit. False where it is not on this technician's visit under way.
 */
export async function takeOffAddOn(
  db: D1Database,
  deps: ClosingDeps,
  asked: Asked & { readonly code: string },
): Promise<boolean> {
  const row = await addOnOnVisit(db, asked);
  if (row === null) return false;
  if (row.removed_at !== null) return true;
  const { jobId: appointmentId, code, now } = asked;
  const at = now.toISOString();
  const [taken, closed] = await db.batch<{ razorpay_link_id: string | null }>([
    db
      .prepare(
        `UPDATE appointment_add_ons SET removed_at = ?3
         WHERE appointment_id = ?1 AND add_on = ?2 AND removed_at IS NULL RETURNING add_on`,
      )
      .bind(appointmentId, code, at),
    db
      .prepare(
        `UPDATE payment_links SET cancelled_at = ?3, updated_at = ?3
         WHERE appointment_id = ?1 AND add_on = ?2 AND paid_at IS NULL AND cancelled_at IS NULL
           AND EXISTS (SELECT 1 FROM appointment_add_ons
                       WHERE appointment_id = ?1 AND add_on = ?2 AND removed_at = ?3)
         RETURNING razorpay_link_id`,
      )
      .bind(appointmentId, code, at),
  ]);
  // Another tap took it off between the read and the write: that one gives back what is owed.
  if (taken?.results.length === 0) return true;
  const what = `${row.name.toLowerCase()} at visit ${appointmentId}`;
  const personId = row.person_id;
  // One still being made is closed as it lands (keepLink, ./payment-links.ts).
  const razorpayLinkId = closed?.results[0]?.razorpay_link_id ?? null;
  if (razorpayLinkId !== null) await cancelAtRazorpay(db, deps, { appointmentId, personId, razorpayLinkId }, now);
  if (row.razorpay_payment_id !== null) {
    await giveBackLink(db, deps, { razorpayPaymentId: row.razorpay_payment_id, appointmentId, personId, what }, now);
    return true;
  }
  if (row.added_from !== "booking" || row.amount === 0) return true;
  const payment = await paidWithVisit(db, appointmentId);
  if (payment === null) return true;
  const key = (await sha256Hex(`${appointmentId}:${code}`)).slice(0, 36);
  const receipt = refundReceipt({ kind: "add_on", key });
  await giveBack(db, deps, { payment, amount: row.amount, receipt, appointmentId, personId, what }, now);
  return true;
}
