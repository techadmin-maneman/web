// A visit's payment link closed unpaid with its visit (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md): a
// service that couldn't be done after its client had agreed to pay for it. One Razorpay will not close is left to ops,
// told once, and whatever is paid on it meanwhile is given back (./visit-given-back.ts).

import { ALERT_WORDS } from "../../config/alert-words.ts";
import { failureReason } from "../../log.ts";
import { paymentsTab, resolveAlertStatement } from "../platform/alerts.ts";
import { failedKey } from "./link-row.ts";
import type { LinkDeps } from "./payment-links.ts";

/** What closing a link asks: Razorpay, and ops told where it will not. */
export type ClosingDeps = Pick<LinkDeps, "payments" | "alertOnce" | "log">;

interface ClosedLink {
  readonly appointmentId: string;
  readonly personId: string;
  readonly razorpayLinkId: string;
}

/**
 * Razorpay's link closed to payment, and kept as closed there; one it will not close, ops are told of. Answers whether
 * Razorpay closed it.
 */
export async function cancelAtRazorpay(
  db: D1Database,
  deps: ClosingDeps,
  { appointmentId, personId, razorpayLinkId }: ClosedLink,
  now: Date,
): Promise<boolean> {
  try {
    await deps.payments.cancelPaymentLink(razorpayLinkId);
  } catch (error) {
    const reason = failureReason(error);
    deps.log.warn("payment_link_not_cancelled", { appointment_id: appointmentId, reason });
    await deps.alertOnce({
      key: `unserviced_link:${razorpayLinkId}`,
      message: ALERT_WORDS.unserviced_link({ visit: appointmentId, link: { id: razorpayLinkId }, reason }),
      link: paymentsTab(personId),
    });
    return false;
  }
  deps.log.info("payment_link_cancelled", { appointment_id: appointmentId });
  await db
    .prepare("UPDATE payment_links SET razorpay_cancelled_at = ?2 WHERE razorpay_link_id = ?1")
    .bind(razorpayLinkId, now.toISOString())
    .run();
  return true;
}

/**
 * The visit's link closed unpaid, as the visit closes with nothing to pay: one couldn't be serviced. Nothing for a visit
 * with no link, one paid, or one Razorpay has cancelled; one closed here but not there yet is asked of Razorpay again.
 * One with no Razorpay ID is looked for by its reference, as a try whose answer never came may have made it; one still
 * being made is closed as it lands (keepLink).
 */
export async function closeLinkUnpaid(
  db: D1Database,
  deps: ClosingDeps,
  appointmentId: string,
  now: Date,
): Promise<void> {
  const link = await db
    .prepare(
      `UPDATE payment_links SET cancelled_at = COALESCE(cancelled_at, ?2), updated_at = ?2
       WHERE appointment_id = ?1 AND add_on IS NULL AND paid_at IS NULL AND razorpay_cancelled_at IS NULL
       RETURNING razorpay_link_id, refused_at, COALESCE(reference, appointment_id) AS reference,
         (SELECT person_id FROM appointments WHERE id = appointment_id) AS person_id`,
    )
    .bind(appointmentId, now.toISOString())
    .first<{ razorpay_link_id: string | null; refused_at: string | null; reference: string; person_id: string }>();
  // Closed, it is asked for no more, so whatever ops were told of its failures is over.
  if (link !== null) await resolveAlertStatement(db, failedKey(appointmentId), now).run();
  // Refused, Razorpay holds none: it was looked for by its reference then.
  if (link === null || (link.razorpay_link_id === null && link.refused_at !== null)) return;
  const razorpayLinkId = link.razorpay_link_id ?? (await madeUnanswered(deps, appointmentId, link));
  if (razorpayLinkId === null) return;
  const closed = await cancelAtRazorpay(db, deps, { appointmentId, personId: link.person_id, razorpayLinkId }, now);
  // Found by its reference while it is still being made: its row has no Razorpay ID yet, so it is marked by its visit,
  // and the link landing later is not closed again (keepLink).
  if (closed && link.razorpay_link_id === null) {
    await db
      .prepare("UPDATE payment_links SET razorpay_cancelled_at = ?2 WHERE appointment_id = ?1 AND add_on IS NULL")
      .bind(appointmentId, now.toISOString())
      .run();
  }
}

/** The link a try whose answer never came made under the reference, if any; ops are told where Razorpay can't say. */
async function madeUnanswered(
  deps: ClosingDeps,
  appointmentId: string,
  link: { readonly reference: string; readonly person_id: string },
): Promise<string | null> {
  try {
    return (await deps.payments.findPaymentLink(link.reference))?.id ?? null;
  } catch (error) {
    const reason = failureReason(error);
    deps.log.warn("payment_link_not_cancelled", { appointment_id: appointmentId, reason });
    await deps.alertOnce({
      key: `unserviced_link:${link.reference}`,
      message: ALERT_WORDS.unserviced_link({ visit: appointmentId, link: { reference: link.reference }, reason }),
      link: paymentsTab(link.person_id),
    });
    return null;
  }
}
