// A visit paid by UPI at the visit, while online payment is off (docs/decisions/0209-paid-at-the-visit-by-upi.md).
// Ops booked it with nothing taken; the client pays Mane Man's UPI ID at the door, the technician never handling
// money; and ops record the payment here once it reaches the account, under the UPI transaction's reference, which
// sends the client their receipt. Such a payment never passed through Razorpay, so it is refunded by UPI too.

import { rupees } from "@maneman/web-kit/money";
import { firstNameOf } from "../../lib/names.ts";
import { type VisitType, VISIT_TYPE_NAMES } from "../../config/visit-types.ts";
import { PAYMENT_HELD, statusIn, visitOwnPayment } from "../../config/statuses.ts";
import { conversionUpkeep } from "../attribution/conversion-upkeep.ts";
import { usageEventUpkeep } from "../attribution/usage-events.ts";
import { auditStatementWhen, opsEntry, type Written } from "../platform/audit.ts";
import { resolveAlertsWhen } from "../platform/alerts.ts";
import { failedKey, refusedKey } from "./link-row.ts";
import { referencePayment } from "./payments.ts";
import { failedUniqueOn } from "../../lib/d1-errors.ts";
import { MANUAL_MARK, UPI_MARK } from "../../policy/upi.ts";
import { queueMessageWhere } from "../messages/queued-messages.ts";
import type { Composed } from "../messages/visit-message-text.ts";
import { hindiVisit } from "../../policy/hindi-messages.ts";

export type UpiRecorded =
  | { readonly kind: "recorded"; readonly paymentId: string }
  | { readonly kind: "not_due" | "already_paid" | "reference_used" };

/**
 * What a visit paid by UPI still owes: a visit paid at the visit its hold's price, and a one visit fitted its unpaid
 * link's, which a UPI payment settles where Razorpay's link never came or online payment is off. Until a payment for
 * it is held; null for neither.
 */
async function dueAt(
  db: D1Database,
  visitId: string,
): Promise<{ personId: string; amount: number; amountExGst: number; gstPercent: number; paid: boolean } | null> {
  const row = await db
    .prepare(
      `SELECT a.person_id, COALESCE(h.amount, l.amount) AS amount,
         COALESCE(h.amount_ex_gst, l.amount_ex_gst) AS amount_ex_gst, COALESCE(h.gst_percent, l.gst_percent) AS gst_percent,
         EXISTS (SELECT 1 FROM payments p WHERE p.appointment_id = a.id AND ${visitOwnPayment("p")}
                   AND ${statusIn("p.status", PAYMENT_HELD)}) AS paid
       FROM appointments a
         LEFT JOIN slot_holds h ON h.appointment_id = a.id AND h.pay_at_visit = 1 AND h.state = 'booked'
         LEFT JOIN payment_links l ON l.appointment_id = a.id AND l.add_on IS NULL AND l.paid_at IS NULL
           AND l.cancelled_at IS NULL
       WHERE a.id = ?1 AND a.deleted_at IS NULL AND (h.id IS NOT NULL OR l.id IS NOT NULL)`,
    )
    .bind(visitId)
    .first<{ person_id: string; amount: number; amount_ex_gst: number; gst_percent: number; paid: number }>();
  if (row === null) return null;
  return {
    personId: row.person_id,
    amount: row.amount,
    amountExGst: row.amount_ex_gst,
    gstPercent: row.gst_percent,
    paid: row.paid === 1,
  };
}

/** What asks ops to send the client the visit's link, over where this payment was written. */
const endLinkAlerts = (db: D1Database, visitId: string, paymentId: string, now: Date): D1PreparedStatement =>
  resolveAlertsWhen(
    db,
    [failedKey(visitId), refusedKey(visitId)],
    { sql: "EXISTS (SELECT 1 FROM payments WHERE id = ?3)", binds: [paymentId] },
    now,
  );

/**
 * Records the client's UPI payment for a visit paid at the visit: its whole price, under the UPI transaction's
 * reference (`utr`), as captured, with the next receipt reference and the client's receipt queued, in one batch.
 */
export async function recordUpiPayment(
  db: D1Database,
  asked: { readonly visitId: string; readonly utr: string },
  written: Written,
): Promise<UpiRecorded> {
  const due = await dueAt(db, asked.visitId);
  if (due === null) return { kind: "not_due" };
  if (due.paid) return { kind: "already_paid" };
  const razorpayPaymentId = `${UPI_MARK}${asked.utr}`;
  // A custom order's payment recorded by hand under the same reference is the same money too.
  const byHand = `${MANUAL_MARK}${asked.utr}`;
  const isUsed = async () =>
    (await db
      .prepare("SELECT 1 FROM payments WHERE razorpay_payment_id IN (?1, ?2)")
      .bind(razorpayPaymentId, byHand)
      .first()) !== null;
  if (await isUsed()) return { kind: "reference_used" };

  const paymentId = crypto.randomUUID();
  const at = written.now.toISOString();
  // Each write after the payment holds only where it was written: one recorded a moment before, past the looks above,
  // for this visit or by hand under the same reference, leaves this one unwritten.
  const recorded = await db
    .batch([
      db
        .prepare(
          `INSERT INTO payments (id, person_id, appointment_id, razorpay_payment_id, amount, currency, method, status,
           captured_at, created_at, updated_at, kind, amount_ex_gst, gst_percent)
         SELECT ?1, ?2, ?3, ?4, ?5, 'INR', 'upi', 'captured', ?6, ?6, ?6, 'visit', ?7, ?8
         WHERE NOT EXISTS (SELECT 1 FROM payments WHERE razorpay_payment_id = ?9)
           AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.appointment_id = ?3 AND ${visitOwnPayment("p")}
             AND ${statusIn("p.status", PAYMENT_HELD)})`,
        )
        .bind(
          paymentId,
          due.personId,
          asked.visitId,
          razorpayPaymentId,
          due.amount,
          at,
          due.amountExGst,
          due.gstPercent,
          byHand,
        ),
      referencePayment(db, paymentId, written.now),
      // A one visit's link it settles is paid, so nobody is asked for it, or to send one, again (./paid-another-way.ts).
      db
        .prepare(
          `UPDATE payment_links SET paid_at = ?2 WHERE appointment_id = ?1 AND add_on IS NULL AND paid_at IS NULL
             AND EXISTS (SELECT 1 FROM payments WHERE id = ?3)`,
        )
        .bind(asked.visitId, at, paymentId),
      endLinkAlerts(db, asked.visitId, paymentId, written.now),
      queueMessageWhere(
        db,
        {
          id: crypto.randomUUID(),
          personId: due.personId,
          kind: "upi_received",
          subject: { kind: "payment", id: paymentId },
          at,
        },
        "EXISTS (SELECT 1 FROM payments WHERE id = ?6)",
      ),
      auditStatementWhen(
        db,
        opsEntry(written, "payment.upi_record", { kind: "appointment", id: asked.visitId }, { payment_id: paymentId }),
        written.now,
        { sql: "EXISTS (SELECT 1 FROM payments WHERE id = ?10)", binds: [paymentId] },
      ),
      ...conversionUpkeep(db, "SELECT value FROM json_each(?1)", JSON.stringify([due.personId]), at),
      ...usageEventUpkeep(db, "SELECT value FROM json_each(?1)", JSON.stringify([due.personId]), at),
    ])
    .catch((error: unknown) => {
      // The same reference recorded a moment before, past the look above.
      if (failedUniqueOn(error, "payments", "razorpay_payment_id")) return null;
      throw error;
    });
  if (recorded === null) return { kind: "reference_used" };
  if (recorded[0]?.meta.changes !== 1) return { kind: (await isUsed()) ? "reference_used" : "already_paid" };
  return { kind: "recorded", paymentId };
}

/** The client's receipt for a UPI payment ops recorded: what they paid, for which visit, under which reference. */
export async function composeUpiReceived(db: D1Database, paymentId: string, personId: string): Promise<Composed> {
  const paid = await db
    .prepare(
      `SELECT pay.amount, pay.reference, a.type, p.name FROM payments pay
       JOIN appointments a ON a.id = pay.appointment_id JOIN people p ON p.id = pay.person_id
       WHERE pay.id = ?1 AND pay.person_id = ?2 AND pay.status = 'captured'`,
    )
    .bind(paymentId, personId)
    .first<{ amount: number; reference: string | null; type: VisitType; name: string }>();
  if (paid === null) return { skip: "no captured payment" };
  if (paid.reference === null) return { skip: "the payment has no reference yet" };
  return {
    template: "upi_received_v1",
    params: [
      firstNameOf(paid.name),
      VISIT_TYPE_NAMES[paid.type].toLowerCase(),
      "",
      "",
      "",
      rupees(paid.amount),
      paid.reference,
    ],
    hindi: { 2: hindiVisit(paid.type) },
  };
}
