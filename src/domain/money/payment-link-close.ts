// A visit's payment link closed unpaid with its visit (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md): a
// service that couldn't be done after its client had agreed to pay for it. One Razorpay will not close is left to ops,
// told once, and whatever is paid on it meanwhile is given back (./visit-given-back.ts).

import { ALERT_WORDS } from "../../config/alert-words.ts";
import { failureReason } from "../../log.ts";
import { paymentsTab } from "../platform/alerts.ts";
import type { LinkDeps } from "./payment-links.ts";

/** What closing a link asks: Razorpay, and ops told where it will not. */
export type ClosingDeps = Pick<LinkDeps, "payments" | "alertOnce" | "log">;

interface ClosedLink {
  readonly appointmentId: string;
  readonly personId: string;
  readonly razorpayLinkId: string;
}

/** Razorpay's link closed to payment, and kept as closed there; one it will not close, ops are told of. */
export async function cancelAtRazorpay(
  db: D1Database,
  deps: ClosingDeps,
  { appointmentId, personId, razorpayLinkId }: ClosedLink,
  now: Date,
): Promise<void> {
  try {
    await deps.payments.cancelPaymentLink(razorpayLinkId);
  } catch (error) {
    const reason = failureReason(error);
    deps.log.warn("payment_link_not_cancelled", { appointment_id: appointmentId, reason });
    await deps.alertOnce({
      key: `unserviced_link:${razorpayLinkId}`,
      message: ALERT_WORDS.unserviced_link({ visit: appointmentId, link: razorpayLinkId, reason }),
      link: paymentsTab(personId),
    });
    return;
  }
  deps.log.info("payment_link_cancelled", { appointment_id: appointmentId });
  await db
    .prepare("UPDATE payment_links SET razorpay_cancelled_at = ?2 WHERE razorpay_link_id = ?1")
    .bind(razorpayLinkId, now.toISOString())
    .run();
}

/**
 * The visit's link closed unpaid, as the visit closes with nothing to pay: one couldn't be serviced. Nothing for a visit
 * with no link, or one paid. One still being made is closed as it lands (keepLink).
 */
export async function closeLinkUnpaid(
  db: D1Database,
  deps: ClosingDeps,
  appointmentId: string,
  now: Date,
): Promise<void> {
  const link = await db
    .prepare(
      `UPDATE payment_links SET cancelled_at = ?2, updated_at = ?2
       WHERE appointment_id = ?1 AND add_on IS NULL AND paid_at IS NULL AND cancelled_at IS NULL
       RETURNING razorpay_link_id, (SELECT person_id FROM appointments WHERE id = appointment_id) AS person_id`,
    )
    .bind(appointmentId, now.toISOString())
    .first<{ razorpay_link_id: string | null; person_id: string }>();
  if (!link?.razorpay_link_id) return;
  const closed = { appointmentId, personId: link.person_id, razorpayLinkId: link.razorpay_link_id };
  await cancelAtRazorpay(db, deps, closed, now);
}
