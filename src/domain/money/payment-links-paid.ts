// A payment link paid (./payment-links.ts): the visit it pays for, found by the link or by its reference, the link
// marked paid with its receipt, a link cancelled once the visit was paid another way, and the receipt's text.

import { visitOwnPayment } from "../../config/statuses.ts";
import { rupees } from "@maneman/web-kit/money";
import { firstNameOf } from "../../lib/names.ts";
import { failureReason } from "../../log.ts";
import { linkClosed } from "../../policy/one-visit.ts";
import { OWN_PATCH_TIER } from "../../policy/own-patch.ts";
import type { RazorpayPaymentLink, RazorpayPayment } from "../../providers/payments/razorpay.ts";
import { serviceOf } from "../booking/services.ts";
import { DESTINATIONS, unlessSaidNo, type Composed } from "../messages/visit-message-text.ts";
import { hindiPaidFor, hindiRefundTo } from "../../policy/hindi-messages.ts";
import { paymentsTab } from "../platform/alerts.ts";
import { paidAnotherWay } from "./link-row.ts";
import { tellPaidTwice } from "./paid-another-way.ts";
import { type LinkDeps, hairSystemName } from "./payment-links.ts";
import { recordPayment } from "./payments.ts";
import { ALERT_WORDS } from "../../config/alert-words.ts";

/** The link a payment paid, by Razorpay's ID for it, and its reference: ours, or the visit's ID on one made by hand. */
interface PaidLink {
  readonly razorpayLinkId: string;
  readonly reference: string | null;
}

/** The visit a paid link was for, its client, and its row, where the close made one; null for a link not ours. */
interface PaidVisit {
  readonly linkId: string | null;
  /** The add-on the link paid for; null for the visit's own link, or one made by hand. */
  readonly addOn: string | null;
  readonly appointmentId: string;
  readonly personId: string;
  /** The link the close made, by Razorpay's ID for it, and when Razorpay made it; null where none was made. */
  readonly ownLink: {
    readonly razorpayLinkId: string;
    readonly sentAt: string;
    readonly closesAt: string | null;
  } | null;
  /** Ops recorded the client's UPI payment, so its links are closed apart (./paid-another-way.ts). */
  readonly isPaidAnotherWay: boolean;
}

/**
 * The visit a link was for: the one whose row the link is, by Razorpay's ID for it or by its reference, else the one
 * its reference names, as a link ops made by hand in Razorpay's dashboard does, which pays the visit's own link. Null
 * for a link that names no visit of ours.
 */
async function visitOfLink(db: D1Database, link: PaidLink): Promise<PaidVisit | null> {
  const made = await db
    .prepare(
      `SELECT id, coalesce(appointment_id, add_on_appointment_id) AS appointment_id, add_on FROM payment_links
       WHERE razorpay_link_id = ?1 OR reference = ?2`,
    )
    .bind(link.razorpayLinkId, link.reference)
    .first<{ id: string; appointment_id: string; add_on: string | null }>();
  const appointmentId = made?.appointment_id ?? link.reference;
  if (appointmentId === null) return null;
  const visit = await db
    .prepare(
      `SELECT a.id, a.person_id, l.id AS link_id, l.razorpay_link_id, l.sent_at, l.closes_at,
         ${paidAnotherWay("l")} AS paid_another_way FROM appointments a
       LEFT JOIN payment_links l ON l.appointment_id = a.id AND l.add_on IS NULL
       WHERE a.id = ?1`,
    )
    .bind(appointmentId)
    .first<VisitOfLinkRow>();
  if (visit === null) return null;
  const paidLink = { linkId: made?.id ?? visit.link_id, addOn: made?.add_on ?? null };
  return {
    ...paidLink,
    appointmentId: visit.id,
    personId: visit.person_id,
    ownLink: ownLinkOf(visit),
    isPaidAnotherWay: visit.paid_another_way === 1,
  };
}

/** The client a visit's link was for; null for a link that names no visit of ours. */
export async function personOfLink(db: D1Database, link: RazorpayPaymentLink): Promise<string | null> {
  const ours = await visitOfLink(db, { razorpayLinkId: link.id, reference: link.reference_id ?? null });
  return ours?.personId ?? null;
}

interface VisitOfLinkRow {
  id: string;
  person_id: string;
  link_id: string | null;
  razorpay_link_id: string | null;
  sent_at: string | null;
  closes_at: string | null;
  paid_another_way: number | null;
}

function ownLinkOf(row: VisitOfLinkRow): PaidVisit["ownLink"] {
  if (row.razorpay_link_id === null || row.sent_at === null) return null;
  return { razorpayLinkId: row.razorpay_link_id, sentAt: row.sent_at, closesAt: row.closes_at };
}

/**
 * The visit's own link, cancelled once the visit is paid by another, as one ops made by hand, so that it neither
 * takes a second payment nor reminds the client. One closed by its time is left alone; one Razorpay will not cancel
 * is left to ops, who check whether the client paid it too. Never throws.
 */
export async function cancelLinkPaidElsewhere(
  deps: Pick<LinkDeps, "payments" | "alertOnce" | "log">,
  paid: { readonly visit: PaidVisit; readonly razorpayLinkId: string },
  now: Date,
): Promise<void> {
  const { visit } = paid;
  // An add-on's link pays for the add-on alone: the visit's own link still stands.
  if (visit.addOn !== null || visit.isPaidAnotherWay) return;
  const own = visit.ownLink;
  if (own === null || own.razorpayLinkId === paid.razorpayLinkId) return;
  if (linkClosed(own, now)) return;
  try {
    await deps.payments.cancelPaymentLink(own.razorpayLinkId);
    deps.log.info("payment_link_cancelled", { appointment_id: visit.appointmentId });
  } catch (error) {
    const reason = failureReason(error);
    deps.log.warn("payment_link_not_cancelled", { appointment_id: visit.appointmentId, reason });
    await deps.alertOnce({
      key: `paid_elsewhere_link:${own.razorpayLinkId}`,
      message: ALERT_WORDS.paid_elsewhere_link({
        visit: visit.appointmentId,
        links: [{ id: own.razorpayLinkId }],
        reason,
      }),
      link: paymentsTab(visit.personId),
    });
  }
}

/** Ops told where a link just recorded paid was for a visit the client paid by UPI as well; never of an add-on's own. */
export async function tellIfPaidByUpiToo(
  db: D1Database,
  deps: Pick<LinkDeps, "alertOnce">,
  paid: { readonly visit: PaidVisit; readonly link: RazorpayPaymentLink; readonly payment: RazorpayPayment },
): Promise<void> {
  const { visit, link, payment } = paid;
  if (visit.addOn !== null) return;
  const isByHand = link.reference_id === visit.appointmentId && link.id !== visit.ownLink?.razorpayLinkId;
  await tellPaidTwice(db, deps, {
    appointmentId: visit.appointmentId,
    linkId: link.id,
    orderId: payment.order_id ?? link.order_id ?? null,
    // What the link asked for: its last payment may be a part of it.
    byHand: isByHand ? (link.amount ?? payment.amount) : null,
  });
}

/**
 * The link paid, by the payment Razorpay names, once: a second word of the same payment changes nothing. The payment
 * takes the link's split before GST, as a payment made ahead takes its hold's, where the amounts agree. The client's
 * receipt is queued in the same batch, once, and the sweeper sends it within minutes.
 */
async function markLinkPaid(
  db: D1Database,
  linkId: string,
  payment: { readonly razorpayPaymentId: string; readonly paidAt: string },
  now: Date,
): Promise<void> {
  await db.batch([
    db
      .prepare(
        `UPDATE payment_links SET razorpay_payment_id = ?2, paid_at = ?3, updated_at = ?4
         WHERE id = ?1 AND paid_at IS NULL`,
      )
      .bind(linkId, payment.razorpayPaymentId, payment.paidAt, now.toISOString()),
    db
      .prepare(
        `UPDATE payments SET
           amount_ex_gst = COALESCE(amount_ex_gst, (SELECT amount_ex_gst FROM payment_links WHERE id = ?1)),
           gst_percent = COALESCE(gst_percent, (SELECT gst_percent FROM payment_links WHERE id = ?1))
         WHERE razorpay_payment_id = ?2 AND amount = (SELECT amount FROM payment_links WHERE id = ?1)`,
      )
      .bind(linkId, payment.razorpayPaymentId),
    linkReceipt(db, linkId, now),
  ]);
}

/**
 * A one visit's payment link paid: the payment recorded as the visit's, by the link it paid, whatever notes it
 * carries, and the link marked paid where the close made one; a link ops made by hand has no row of ours. Answers the
 * visit, or null for a link that names no visit of ours.
 */
export async function linkPaid(
  db: D1Database,
  paid: { readonly link: RazorpayPaymentLink; readonly payment: RazorpayPayment },
  hashSalt: string,
  now: Date,
): Promise<PaidVisit | null> {
  const ours = await visitOfLink(db, { razorpayLinkId: paid.link.id, reference: paid.link.reference_id ?? null });
  if (ours === null) return null;
  const notes = { appointment_id: ours.appointmentId, person_id: ours.personId };
  const linkId = ours.linkId;
  await recordPayment({ db, payment: { ...paid.payment, notes }, status: "captured", hashSalt, now, linkId });
  if (linkId === null) return ours;
  const paidAt = new Date(paid.payment.created_at * 1000).toISOString();
  await markLinkPaid(db, linkId, { razorpayPaymentId: paid.payment.id, paidAt }, now);
  return ours;
}

/**
 * The client's receipt for the link's visit, written unless one already is. An add-on's link has none of its own: the
 * receipt's words are for a hair patch, and Razorpay sends its own.
 */
function linkReceipt(db: D1Database, linkId: string, now: Date): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO outbound_messages (id, created_at, person_id, kind, subject_kind, subject_id, state, queued_at)
       SELECT ?2, ?3, a.person_id, 'link_paid', 'appointment', a.id, 'queued', ?3
       FROM payment_links l JOIN appointments a ON a.id = l.appointment_id
       WHERE l.id = ?1 AND l.add_on IS NULL
         AND NOT EXISTS (SELECT 1 FROM outbound_messages m WHERE m.subject_id = a.id AND m.kind = 'link_paid')`,
    )
    .bind(linkId, crypto.randomUUID(), now.toISOString());
}

/**
 * What the client's receipt for a link paid says, or for a fit paid for in the app before it started: what they paid
 * for, their hair system or the service of their own hair patch, and its reference.
 */
export async function composeLinkPaid(db: D1Database, appointmentId: string, personId: string): Promise<Composed> {
  const paid = await db
    .prepare(
      `SELECT pay.amount, pay.reference, l.tier, p.name FROM payment_links l
       JOIN payments pay ON pay.razorpay_payment_id = l.razorpay_payment_id
       JOIN people p ON p.id = pay.person_id
       WHERE l.appointment_id = ?1 AND l.add_on IS NULL AND pay.person_id = ?2 AND pay.status = 'captured'
       UNION ALL
       SELECT pay.amount, pay.reference, f.tier, p.name FROM fit_approvals f
       JOIN payments pay ON pay.razorpay_payment_id = f.razorpay_payment_id
       JOIN people p ON p.id = pay.person_id
       WHERE f.appointment_id = ?1 AND pay.person_id = ?2 AND pay.status = 'captured'
       LIMIT 1`,
    )
    .bind(appointmentId, personId)
    .first<{ amount: number; reference: string | null; tier: string; name: string }>();
  if (paid === null) return { skip: "no captured payment for the link" };
  if (paid.reference === null) return { skip: "the payment has no reference yet" };
  const product = paid.tier === OWN_PATCH_TIER ? null : await serviceOf(db, "first_fit", paid.tier);
  const unnamed = paid.tier === OWN_PATCH_TIER ? "service visit" : "hair patch";
  const hairSystem = product === null ? unnamed : hairSystemName(product.name);
  return {
    template: "link_paid_v1",
    params: [firstNameOf(paid.name), hairSystem, "", "", "", rupees(paid.amount), paid.reference],
    hindi: { 2: hindiPaidFor(hairSystem) },
  };
}

/**
 * What the client is told of a visit paid for and given back at its close, a fit decided against (ADR 0358) or their
 * own patch too worn to service (ADR 0406): what went back, and where it goes. Where Razorpay answered the refund
 * without its ID, as one it made before under the same receipt, no refund of the payment is written down yet: the whole
 * payment went back.
 */
export async function composeFitRefunded(db: D1Database, appointmentId: string, personId: string): Promise<Composed> {
  const refunded = await db
    .prepare(
      `SELECT f.tier, p.name, pay.method,
         CASE WHEN EXISTS (SELECT 1 FROM refunds r WHERE r.payment_id = pay.id)
           THEN (SELECT COALESCE(SUM(r.amount), 0) FROM refunds r WHERE r.payment_id = pay.id AND r.status <> 'failed')
           ELSE pay.amount END AS amount
       FROM payments pay
       LEFT JOIN fit_approvals f
         ON f.appointment_id = pay.appointment_id AND f.razorpay_payment_id = pay.razorpay_payment_id
       JOIN people p ON p.id = pay.person_id
       WHERE pay.appointment_id = ?1 AND pay.person_id = ?2 AND ${visitOwnPayment("pay")} AND pay.razorpay_payment_id IS NOT NULL
       ORDER BY f.appointment_id IS NULL, pay.created_at LIMIT 1`,
    )
    .bind(appointmentId, personId)
    .first<{ tier: string | null; name: string; method: string | null; amount: number }>();
  if (refunded === null || refunded.amount <= 0) return { skip: "nothing refunded for the visit" };
  const what =
    refunded.tier === null ? "service visit" : hairSystemName((await serviceOf(db, "first_fit", refunded.tier))?.name);
  const refundTo = DESTINATIONS[refunded.method ?? ""] ?? "payment method";
  const params = [firstNameOf(refunded.name), what, "", "", "", rupees(refunded.amount), ""];
  return unlessSaidNo(db, personId, {
    template: "fit_refunded_v1",
    params: [...params, refundTo],
    hindi: { 2: hindiPaidFor(what), ...hindiRefundTo(8, refundTo) },
  });
}
