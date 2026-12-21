// An advance on the fit (docs/decisions/0429-an-advance-on-the-fit.md): a share of the recommended hair system's fit
// price, asked of Razorpay by a link texted to the client, one at a time; once Razorpay says it is paid, the payment
// recorded as the client's, of kind 'advance', which the fit's price is then net of.

import { rupees } from "@maneman/web-kit/money";
import { exGst } from "../../config/gst.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { failureReason } from "../../log.ts";
import type { PaymentsProvider } from "../../providers/payments/index.ts";
import { paymentsTab, type AlertOnce } from "../platform/alerts.ts";
import { onAllowlist } from "../../config/settings.ts";
import type { RazorpayPayment, RazorpayPaymentLink } from "../../providers/payments/razorpay.ts";
import { visitPriceOf } from "../booking/client-prices.ts";
import { cityOfPerson } from "../cities/cities.ts";
import { recommendedProduct } from "../clients/hair-profiles.ts";
import { readOpsInputs } from "../platform/ops-settings.ts";
import type { LinkDeps } from "./payment-links.ts";
import type { Price } from "./price-lookup.ts";
import { queuePayLink } from "./pay-links.ts";
import { GIVEN_BACK } from "./payment-refunds.ts";
import { recordPayment } from "./payments.ts";
import { askRefund, refundLeftToOps, refundReceipt } from "./refunds.ts";

/** What sending an advance came to: sent for its amount, or why not. */
export type AdvanceSent =
  | { readonly kind: "sent"; readonly amount: number }
  /** No such client, or one erased. */
  | { readonly kind: "not_found" }
  /** The client has no hair system recommended, so there is no fit price to take a share of. */
  | { readonly kind: "no_system" }
  /** Another of the client's advance links is open, or paid and not refunded. */
  | { readonly kind: "open" }
  /** The recommended hair system has no price on the day. */
  | { readonly kind: "unpriced" }
  /** Razorpay could not make the link. */
  | { readonly kind: "unavailable" };

/** Who sends the advance: the visit a technician sent it from at its close, or none from the console. */
export interface AdvanceAsked {
  readonly personId: string;
  readonly appointmentId: string | null;
  readonly sentBy: string;
}

/** In SQL, the payment `p` an advance that still counts: captured, and nothing of it given back or on its way. */
export const KEPT_ADVANCE = `p.kind = 'advance' AND p.status = 'captured' AND ${GIVEN_BACK} = 0`;

/** In SQL over the advance link `a`, a kept advance not yet taken off a fit's price. */
const UNUSED_ADVANCE = `a.fit_id IS NULL AND EXISTS (SELECT 1 FROM payments p WHERE p.advance_link_id = a.id AND ${KEPT_ADVANCE})`;

/**
 * In SQL over ?1 the person and ?2 the time, whether one of their advances is open, or paid and kept until the fit it
 * was taken off is done.
 */
const HELD = `EXISTS (SELECT 1 FROM advance_links a WHERE a.person_id = ?1 AND (
    (a.paid_at IS NULL AND a.refused_at IS NULL AND a.closes_at > ?2)
    OR (EXISTS (SELECT 1 FROM payments p WHERE p.advance_link_id = a.id AND ${KEPT_ADVANCE})
      AND NOT EXISTS (SELECT 1 FROM appointments f WHERE f.id = a.fit_id AND f.status = 'completed'))))`;

/** The share of `amount` an advance asks for, in whole rupees. */
export const advanceOf = (amount: number, percent: number): number => Math.round((amount * percent) / 10_000) * 100;

/** A kept advance a first fit's price is net of. */
export interface AdvanceOff {
  readonly id: string;
  readonly amount: number;
  readonly amount_ex_gst: number;
}

/** The client's kept advance not yet taken off a fit, the newest; null for none. */
export async function unusedAdvanceOf(db: D1Database, personId: string): Promise<AdvanceOff | null> {
  return db
    .prepare(
      `SELECT a.id, a.amount, a.amount_ex_gst FROM advance_links a
       WHERE a.person_id = ?1 AND ${UNUSED_ADVANCE} ORDER BY a.created_at DESC LIMIT 1`,
    )
    .bind(personId)
    .first<AdvanceOff>();
}

/** The price less the advance, never below nothing. */
export function lessAdvance(price: Price, advance: AdvanceOff | null): Price {
  if (advance === null) return price;
  return {
    ...price,
    amount: Math.max(0, price.amount - advance.amount),
    amount_ex_gst: Math.max(0, price.amount_ex_gst - advance.amount_ex_gst),
  };
}

/** A hold's price less the advance, and the advance it names. */
export const heldNetOf = (price: Price, advance: AdvanceOff | null) => ({
  price: lessAdvance(price, advance),
  advanceLinkId: advance?.id ?? null,
});

/**
 * An advance link for the client's recommended hair system, priced on the day in their city, asked of Razorpay and
 * texted to them. The amount is the share in Settings of that price; nothing the caller says changes it.
 */
export async function sendAdvanceLink(
  db: D1Database,
  deps: LinkDeps,
  asked: AdvanceAsked,
  now: Date,
): Promise<AdvanceSent> {
  const client = await db
    .prepare("SELECT 1 AS found FROM people WHERE id = ?1 AND erased_at IS NULL")
    .bind(asked.personId)
    .first<number>("found");
  if (client === null) return { kind: "not_found" };
  const tier = await recommendedProduct(db, asked.personId);
  if (tier === null) return { kind: "no_system" };
  const held = await db.prepare(`SELECT ${HELD} AS held`).bind(asked.personId, now.toISOString()).first<number>("held");
  if (held === 1) return { kind: "open" };
  const city = await cityOfPerson(db, asked.personId);
  const price = await visitPriceOf(db, { type: "first_fit", tier, on: indiaDate(now), city, personId: asked.personId });
  if (price === null) return { kind: "unpriced" };
  const { advance_percent: percent, advance_hours: hours } = (await readOpsInputs(db, now)).paymentLinks;
  const amount = advanceOf(price.amount, percent);
  const advance: Advance = {
    id: crypto.randomUUID(),
    ...asked,
    tier,
    price,
    percent,
    amount,
    closesAt: new Date(now.getTime() + hours * 3_600_000),
  };
  if (!(await written(db, advance, now))) return { kind: "open" };
  return (await askRazorpay(db, deps, advance, now)) ? { kind: "sent", amount } : { kind: "unavailable" };
}

interface Advance extends AdvanceAsked {
  readonly id: string;
  readonly tier: string;
  readonly price: Price;
  readonly percent: number;
  readonly amount: number;
  readonly closesAt: Date;
}

/** The advance written, only while none of the client's is held, so two sends at once make one link. */
async function written(db: D1Database, advance: Advance, now: Date): Promise<boolean> {
  const { price, amount } = advance;
  const result = await db
    .prepare(
      `INSERT INTO advance_links (id, person_id, appointment_id, tier, price, share_percent, amount, amount_ex_gst,
         gst_percent, closes_at, sent_by, created_at, updated_at)
       SELECT ?3, ?1, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?2, ?2 WHERE NOT ${HELD}`,
    )
    .bind(
      advance.personId,
      now.toISOString(),
      advance.id,
      advance.appointmentId,
      advance.tier,
      price.amount,
      advance.percent,
      amount,
      exGst(amount, price.gst_percent),
      price.gst_percent,
      advance.closesAt.toISOString(),
      advance.sentBy,
    )
    .run();
  return result.meta.changes > 0;
}

/** The advance's link asked of Razorpay and texted to the client; whether it was. One refused is marked so. */
async function askRazorpay(db: D1Database, deps: LinkDeps, advance: Advance, now: Date): Promise<boolean> {
  const { id, personId, amount, closesAt } = advance;
  const at = now.toISOString();
  const client = await db
    .prepare(
      `SELECT p.name, p.mobile_e164, (SELECT s.name FROM services s WHERE s.kind = 'first_fit' AND s.tier = ?2) AS fit
       FROM people p WHERE p.id = ?1`,
    )
    .bind(personId, advance.tier)
    .first<{ name: string; mobile_e164: string; fit: string | null }>();
  if (client === null) return false;
  try {
    const made = await deps.payments.createPaymentLink({
      amount,
      reference: id,
      description: "Mane Man · advance on the fit",
      customer: { name: client.name, contact: client.mobile_e164 },
      notes: { advance_link_id: id, person_id: personId },
      closesAt,
      notify: onAllowlist(deps.messagingSettings, client.mobile_e164),
    });
    await db
      .prepare(
        "UPDATE advance_links SET razorpay_link_id = ?2, short_url = ?3, sent_at = ?4, updated_at = ?4 WHERE id = ?1",
      )
      .bind(id, made.id, made.shortUrl, at)
      .run();
    const sent = { personId, subject: { kind: "advance", id } as const, url: made.shortUrl, amount };
    await queuePayLink(
      db,
      { ...sent, what: client.fit === null ? "fit" : `${client.fit} fit`, openUntil: closesAt },
      now,
      deps,
    );
    return true;
  } catch (error) {
    deps.log.warn("advance_link_failed", { advance_link_id: id, reason: failureReason(error) });
    await db.prepare("UPDATE advance_links SET refused_at = ?2, updated_at = ?2 WHERE id = ?1").bind(id, at).run();
    return false;
  }
}

/** The advance a paid link was for, by Razorpay's ID for it or by its reference; null for one not ours. */
export async function advanceOfLink(db: D1Database, link: RazorpayPaymentLink): Promise<string | null> {
  const row = await db
    .prepare("SELECT id FROM advance_links WHERE razorpay_link_id = ?1 OR id = ?2")
    .bind(link.id, link.reference_id ?? null)
    .first<{ id: string }>();
  return row?.id ?? null;
}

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

/**
 * A cancelled fit's advance refunded in full, whatever the notice: each kept advance whose amount was taken off its
 * price. It goes under the payment's own receipt, as ops' refund of all that is left does, so either is made once; one
 * Razorpay does not make is left to ops, who are alerted.
 */
export async function refundAdvancesOfFit(
  db: D1Database,
  deps: { readonly payments: PaymentsProvider; readonly alertOnce: AlertOnce },
  fitId: string,
  now: Date,
): Promise<void> {
  const { results } = await db
    .prepare(
      `SELECT p.id, p.person_id, p.razorpay_payment_id, p.amount FROM advance_links a
       JOIN payments p ON p.advance_link_id = a.id
       WHERE a.fit_id = ?1 AND ${KEPT_ADVANCE}`,
    )
    .bind(fitId)
    .all<{ id: string; person_id: string; razorpay_payment_id: string; amount: number }>();
  for (const paid of results) {
    const outcome = await askRefund(
      deps.payments,
      paid.razorpay_payment_id,
      {
        amount: paid.amount,
        receipt: refundReceipt({ kind: "payment", paymentId: paid.id }),
        notes: { payment_id: paid.id, reason: "fit cancelled" },
      },
      { record: { db, now } },
    );
    if (outcome.kind === "refunded") continue;
    await deps.alertOnce({
      key: `payment_refund:${paid.id}`,
      message: refundLeftToOps(
        outcome.kind,
        `${rupees(paid.amount)} of an advance`,
        paid.razorpay_payment_id,
        paid.amount,
      ),
      link: paymentsTab(paid.person_id),
    });
  }
}
