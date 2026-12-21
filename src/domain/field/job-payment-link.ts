// The link a visit is paid by, as its technician's card says it: whether it is paid, never an amount.

import { linkClosed } from "../../policy/one-visit.ts";

/** The payment link a one visit sent: its address, once Razorpay made it, and whether it is paid, or closed unpaid. */
export interface JobPaymentLink {
  readonly url: string | null;
  readonly paid: boolean;
  readonly closed: boolean;
}

export async function paymentLinkOf(db: D1Database, appointmentId: string, now: Date): Promise<JobPaymentLink | null> {
  const link = await db
    .prepare(
      `SELECT short_url, paid_at, sent_at, closes_at, cancelled_at FROM payment_links
       WHERE appointment_id = ?1 AND add_on IS NULL`,
    )
    .bind(appointmentId)
    .first<{
      short_url: string | null;
      paid_at: string | null;
      sent_at: string | null;
      closes_at: string | null;
      cancelled_at: string | null;
    }>();
  if (link === null) return null;
  const paid = link.paid_at !== null;
  return {
    url: link.short_url,
    paid,
    closed:
      !paid && (link.cancelled_at !== null || linkClosed({ sentAt: link.sent_at, closesAt: link.closes_at }, now)),
  };
}
