// What a client paid for a visit whose work was not done, given back in full at its close: a fit decided against, or a
// patch of their own too worn to service (docs/decisions/0406-service-your-own-patch.md). Owed once ever, so a close the
// phone sends again gives nothing back twice, and sent by the cron where the close could not (./refunds-owed.ts).

import { PAYMENT_TAKEN, REFUND_NOT_FAILED, statusIn, visitOwnPayment } from "../../config/statuses.ts";
import { addOnsGoneWithVisit } from "./add-on-refunds.ts";
import { restoreRedeemedIf } from "./credits.ts";
import { CANNOT_SERVICE } from "../../policy/in-job-steps.ts";
import { closeLinkUnpaid } from "./payment-link-close.ts";
import { ASKED_BACK, GIVEN_BACK } from "./refund-asks.ts";
import { owed, settleOwedOf, toldOfRefund, type OwedDeps } from "./refunds-owed.ts";

/**
 * Gives back what is left of a payment, and tells the client once it is on its way, one sent back whole already
 * included. One Razorpay refuses, or will not say it made, is left to ops, told once.
 */
export async function giveBackInFull(
  db: D1Database,
  deps: OwedDeps,
  paid: { readonly appointmentId: string; readonly razorpayPaymentId: string },
  now: Date,
): Promise<void> {
  const { appointmentId, razorpayPaymentId } = paid;
  await db
    .prepare(
      owed(`SELECT 'nf-' || p.id AS id, 'not_fitted' AS kind, p.id AS payment_id, ?2 AS appointment_id,
              'for visit ' || ?2 AS what, p.amount - ${GIVEN_BACK} AS amount
            FROM payments p WHERE p.razorpay_payment_id = ?3 AND ${statusIn("p.status", PAYMENT_TAKEN)}`),
    )
    .bind(now.toISOString(), appointmentId, razorpayPaymentId)
    .run();
  await settleOwedOf(db, deps, appointmentId, now);
  const sentWhole = await db
    .prepare(
      `SELECT a.person_id FROM payments p JOIN appointments a ON a.id = ?2
       WHERE p.razorpay_payment_id = ?1 AND ${ASKED_BACK} >= p.amount
         AND EXISTS (SELECT 1 FROM refunds r WHERE r.payment_id = p.id AND ${statusIn("r.status", REFUND_NOT_FAILED)})`,
    )
    .bind(razorpayPaymentId, appointmentId)
    .first<{ person_id: string }>();
  if (sentWhole !== null) await toldOfRefund(db, { appointmentId, personId: sentWhole.person_id }, now).run();
}

/**
 * A service closed as "Can't be serviced": the payment made for it goes back in full, or the credit it was booked on,
 * each once, and a link not yet paid closes; one had free by a code owes nothing. Its add-ons fall away with it, each
 * link's payment given back apart from the visit's own.
 */
export async function refundUnserviced(
  db: D1Database,
  deps: OwedDeps,
  appointmentId: string,
  now: Date,
): Promise<void> {
  await closeLinkUnpaid(db, deps, appointmentId, now);
  await addOnsGoneWithVisit(db, deps, appointmentId, now);
  await restoreRedeemedIf(db, appointmentId, now, { sql: "TRUE", values: [] }).run();
  const paid = await db
    .prepare(
      `SELECT razorpay_payment_id FROM payments
       WHERE appointment_id = ?1 AND ${visitOwnPayment("payments")} AND ${statusIn("status", PAYMENT_TAKEN)}
       ORDER BY status = 'refunded', created_at LIMIT 1`,
    )
    .bind(appointmentId)
    .first<{ razorpay_payment_id: string }>();
  if (paid === null) await settleOwedOf(db, deps, appointmentId, now);
  else await giveBackInFull(db, deps, { appointmentId, razorpayPaymentId: paid.razorpay_payment_id }, now);
}

/**
 * A link made, or its payment landed, as or after its visit closed as one that couldn't be serviced: the link closes
 * unpaid, or the payment goes back too.
 */
export async function refundIfUnserviced(
  db: D1Database,
  deps: OwedDeps,
  appointmentId: string,
  now: Date,
): Promise<void> {
  const unserviced = await db
    .prepare("SELECT 1 FROM visit_outcomes WHERE appointment_id = ?1 AND partial_reason = ?2")
    .bind(appointmentId, CANNOT_SERVICE)
    .first();
  if (unserviced !== null) await refundUnserviced(db, deps, appointmentId, now);
}
