// An advance's link paid, recorded as the client's payment (docs/decisions/0432-an-advance-on-the-fit.md). In a module
// of its own, as ./payments.ts reaches ./advance-links.ts through the booking it confirms.

import type { RazorpayPayment } from "../../providers/payments/razorpay.ts";
import { recordPayment } from "./payments.ts";

/**
 * An advance's link paid: the payment recorded as its client's, of kind 'advance' at the fit's GST, and the link marked
 * paid. Each step is written once, so a second word of the same payment changes nothing.
 */
export async function advancePaid(
  db: D1Database,
  paid: { readonly advanceId: string; readonly payment: RazorpayPayment },
  deps: { readonly hashSalt: string },
  now: Date,
): Promise<void> {
  const advance = await db
    .prepare("SELECT person_id, amount_ex_gst, gst_percent, amount FROM advance_links WHERE id = ?1")
    .bind(paid.advanceId)
    .first<{ person_id: string; amount_ex_gst: number; gst_percent: number; amount: number }>();
  if (advance === null) return;
  const notes = { advance_link_id: paid.advanceId, person_id: advance.person_id };
  await recordPayment({ db, payment: { ...paid.payment, notes }, status: "captured", hashSalt: deps.hashSalt, now });
  // The split before GST is the link's only where Razorpay took the amount it was asked for.
  const exGstOf = paid.payment.amount === advance.amount ? advance.amount_ex_gst : null;
  await db.batch([
    db
      .prepare(
        `UPDATE payments SET kind = 'advance', advance_link_id = ?2, amount_ex_gst = COALESCE(amount_ex_gst, ?3),
           gst_percent = COALESCE(gst_percent, ?4), updated_at = ?5
         WHERE razorpay_payment_id = ?1`,
      )
      .bind(paid.payment.id, paid.advanceId, exGstOf, exGstOf === null ? null : advance.gst_percent, now.toISOString()),
    db
      .prepare(
        `UPDATE advance_links SET razorpay_payment_id = ?2, paid_at = ?3, updated_at = ?3
         WHERE id = ?1 AND paid_at IS NULL`,
      )
      .bind(paid.advanceId, paid.payment.id, now.toISOString()),
  ]);
}
