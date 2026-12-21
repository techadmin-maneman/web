// An advance on the fit (docs/decisions/0432-an-advance-on-the-fit.md): a share of the recommended hair system's fit
// price, asked of Razorpay by a link texted to the client, one at a time; once Razorpay says it is paid, the payment
// recorded as the client's, of kind 'advance', which the fit's price is then net of.

import { rupees } from "@maneman/web-kit/money";
import { exGst } from "../../config/gst.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { failureReason } from "../../log.ts";
import type { PaymentsProvider } from "../../providers/payments/index.ts";
import { isRefusal } from "../../providers/provider-error.ts";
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
import { priceAfterCode } from "./discount-code-uses.ts";
import { ASKS, askRefund, refundLeftToOps, refundReceipt } from "./refunds.ts";
import type { CallBudget } from "../../lib/call-budget.ts";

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

/**
 * In SQL, the payment `p` of the advance link `a` that still counts: the one its link was paid by, captured, and
 * nothing of it given back or on its way.
 */
const KEPT_ADVANCE = `p.kind = 'advance' AND p.razorpay_payment_id = a.razorpay_payment_id AND p.status = 'captured'
  AND ${GIVEN_BACK} = 0`;

/**
 * In SQL over the advance link `a`, a hold not yet booked that a payment may land on is priced net of it: at Checkout,
 * paid, or sent by link. Booking that hold takes it. An unpaid one the client's next hold lets go does not.
 */
const onAHold = (besides = "") => `EXISTS (SELECT 1 FROM slot_holds h
  WHERE h.person_id = a.person_id AND h.advance_link_id = a.id AND h.state = 'held' ${besides}
    AND (h.razorpay_order_id IS NOT NULL OR h.confirmed_at IS NOT NULL OR h.pay_by_link = 1))`;
const ON_A_HOLD = onAHold();

/**
 * In SQL over the row `hold` of slot_holds, whether the advance its price is net of still counts for it: kept, on no
 * fit but the one the hold replaces, and on no other hold being paid. A hold net of none passes. Its order, link or
 * confirmation is written only while it does, so a fit never books short by an advance refunded meanwhile.
 */
export const holdAdvanceKept = (hold: string) =>
  `(${hold}.advance_link_id IS NULL OR EXISTS (SELECT 1 FROM advance_links a WHERE a.id = ${hold}.advance_link_id
     AND (a.fit_id IS NULL OR a.fit_id = ${hold}.moves_appointment_id) AND NOT ${onAHold(`AND h.id <> ${hold}.id`)}
     AND EXISTS (SELECT 1 FROM payments p WHERE p.advance_link_id = a.id AND ${KEPT_ADVANCE})))`;

/** In SQL over the advance link `a`, a kept advance not yet taken off a fit's price. */
const UNUSED_ADVANCE = `a.fit_id IS NULL AND NOT ${ON_A_HOLD} AND EXISTS (SELECT 1 FROM payments p WHERE p.advance_link_id = a.id AND ${KEPT_ADVANCE})`;

/**
 * In SQL over ?1 the person and ?2 the time, whether one of their advances is open, or paid and kept until the fit it
 * was taken off is done.
 */
const HELD = `EXISTS (SELECT 1 FROM advance_links a WHERE a.person_id = ?1 AND (
    (a.paid_at IS NULL AND a.refused_at IS NULL AND a.closes_at > ?2)
    OR (EXISTS (SELECT 1 FROM payments p WHERE p.advance_link_id = a.id AND ${KEPT_ADVANCE})
      AND NOT EXISTS (SELECT 1 FROM appointments f WHERE f.id = a.fit_id AND f.status = 'completed'))))`;

/** The share of `amount` an advance asks for, in whole rupees. */
const advanceOf = (amount: number, percent: number): number => Math.round((amount * percent) / 10_000) * 100;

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

/** The kept advance a one visit's fit is net of: the one taken off it already, else the client's newest unused one. */
export async function advanceForVisit(
  db: D1Database,
  visit: { readonly personId: string; readonly appointmentId: string },
): Promise<AdvanceOff | null> {
  return db
    .prepare(
      `SELECT a.id, a.amount, a.amount_ex_gst FROM advance_links a
       WHERE a.person_id = ?1 AND (a.fit_id IS NULL OR a.fit_id = ?2)
         AND EXISTS (SELECT 1 FROM payments p WHERE p.advance_link_id = a.id AND ${KEPT_ADVANCE})
       ORDER BY a.fit_id IS NULL, a.created_at DESC LIMIT 1`,
    )
    .bind(visit.personId, visit.appointmentId)
    .first<AdvanceOff>();
}

/**
 * In SQL over `advance` (null for none) and `visit`, whether a price net of that advance may be written for the visit:
 * the advance is still kept, and on no other fit or hold.
 */
export const advanceStillFor = (advance: string, visit: string) =>
  `(${advance} IS NULL OR EXISTS (SELECT 1 FROM advance_links a WHERE a.id = ${advance}
     AND (a.fit_id IS NULL OR a.fit_id = ${visit}) AND NOT ${ON_A_HOLD}
     AND EXISTS (SELECT 1 FROM payments p WHERE p.advance_link_id = a.id AND ${KEPT_ADVANCE})))`;

/**
 * Whether the advance the payment paid is on a hold being paid net of it: its refund waits until that hold is booked
 * (the advance is then the fit's, given back by its cancel) or lets go, or the fit would book short by it.
 */
export async function advanceBeingPaidOff(db: D1Database, paymentId: string): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 FROM advance_links a JOIN payments p ON p.advance_link_id = a.id WHERE p.id = ?1 AND ${ON_A_HOLD}`,
    )
    .bind(paymentId)
    .first();
  return row !== null;
}

/** A one visit's price after its code and less the kept advance it is net of. */
export interface VisitNet {
  readonly price: Price;
  readonly advance: AdvanceOff | null;
  /** What fixes the code's part, to run with whatever charges the price. */
  readonly fix: D1PreparedStatement[];
  /** The code's use read, for `codeAsRead`; null for none. */
  readonly useId: string | null;
  /** For the same batch, after the write of the price: the advance taken off the visit (advanceOffVisit). */
  readonly offVisit: (written?: NetWritten) => D1PreparedStatement[];
}

/** A one visit's price on `now`'s close, after its code and less the kept advance it is net of. */
export async function lessVisitAdvance(
  db: D1Database,
  visit: { readonly personId: string; readonly appointmentId: string },
  listed: Price,
  now: Date,
): Promise<VisitNet> {
  const coded = await priceAfterCode(db, visit.appointmentId, listed);
  const advance = await advanceForVisit(db, visit);
  const at = { appointmentId: visit.appointmentId, at: now.toISOString() };
  const offVisit = (written?: NetWritten) => advanceOffVisit(db, advance, at, written);
  return { price: lessAdvance(coded.price, advance), advance, fix: coded.fix, useId: coded.useId, offVisit };
}

/** SQL over ?2 a visit and ?4 its `by`, finding the write a price net of an advance was made by. */
interface NetWritten {
  readonly sql: string;
  readonly by: string;
}

/**
 * For the batch that writes a one visit's price net of `advance`, after that write: the advance taken off the visit;
 * with `written`, only where it finds the write made.
 */
function advanceOffVisit(
  db: D1Database,
  advance: AdvanceOff | null,
  visit: { readonly appointmentId: string; readonly at: string },
  written?: NetWritten,
): D1PreparedStatement[] {
  if (advance === null) return [];
  const set = "UPDATE advance_links SET fit_id = ?2, updated_at = ?3 WHERE id = ?1 AND (fit_id IS NULL OR fit_id = ?2)";
  const bound = [advance.id, visit.appointmentId, visit.at];
  return [
    written === undefined
      ? db.prepare(set).bind(...bound)
      : db.prepare(`${set} AND ${written.sql}`).bind(...bound, written.by),
  ];
}

/** At the close of a one visit that fitted nothing: an advance its price was net of is free for the fit to come. */
export const advanceBackFrom = (db: D1Database, appointmentId: string, at: string) =>
  db.prepare("UPDATE advance_links SET fit_id = NULL, updated_at = ?2 WHERE fit_id = ?1").bind(appointmentId, at);

/** A hold's price less the client's kept advance where the hold is a new first fit's, and the advance it names. */
export async function heldNetOf(db: D1Database, personId: string, price: Price, firstFit: boolean) {
  const advance = firstFit ? await unusedAdvanceOf(db, personId) : null;
  return { price: lessAdvance(price, advance), advanceLinkId: advance?.id ?? null };
}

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
  const quote = await advanceQuoteOf(db, asked.personId, now);
  if (quote.kind === "open") return await unansweredAskedAgain(db, deps, asked.personId, now);
  if (quote.kind !== "quote") return quote;
  const { tier, price, percent, amount, hours } = quote;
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

/** What an advance sent to the client now would ask for, or why none can be sent. */
export type AdvanceQuote =
  | {
      readonly kind: "quote";
      readonly tier: string;
      /** The hair system's name as sold now; null for a tier no longer sold. */
      readonly name: string | null;
      readonly price: Price;
      readonly percent: number;
      readonly amount: number;
      readonly hours: number;
    }
  | { readonly kind: "no_system" }
  | { readonly kind: "open" }
  | { readonly kind: "unpriced" };

/** The share in Settings of the recommended hair system's fit price today, while none of the client's is held. */
export async function advanceQuoteOf(db: D1Database, personId: string, now: Date): Promise<AdvanceQuote> {
  const tier = await recommendedProduct(db, personId);
  if (tier === null) return { kind: "no_system" };
  const held = await db.prepare(`SELECT ${HELD} AS held`).bind(personId, now.toISOString()).first<number>("held");
  if (held === 1) return { kind: "open" };
  const city = await cityOfPerson(db, personId);
  const price = await visitPriceOf(db, { type: "first_fit", tier, on: indiaDate(now), city, personId });
  if (price === null) return { kind: "unpriced" };
  const { advance_percent: percent, advance_hours: hours } = (await readOpsInputs(db, now)).paymentLinks;
  const name = await db
    .prepare("SELECT name FROM services WHERE kind = 'first_fit' AND tier = ?1")
    .bind(tier)
    .first<string>("name");
  return { kind: "quote", tier, name, price, percent, amount: advanceOf(price.amount, percent), hours };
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

/** What asking Razorpay for an advance's link needs. */
type Asked = Pick<Advance, "id" | "personId" | "tier" | "amount" | "closesAt">;

/**
 * The client's open advance whose ask Razorpay never answered, asked again under the same reference, so that a link it
 * made then is found rather than made twice; "open" when the open one has its link.
 */
async function unansweredAskedAgain(db: D1Database, deps: LinkDeps, personId: string, now: Date): Promise<AdvanceSent> {
  const row = await db
    .prepare(
      `SELECT id, tier, amount, closes_at FROM advance_links
       WHERE person_id = ?1 AND razorpay_link_id IS NULL AND refused_at IS NULL AND paid_at IS NULL AND closes_at > ?2
       ORDER BY created_at DESC LIMIT 1`,
    )
    .bind(personId, now.toISOString())
    .first<{ id: string; tier: string; amount: number; closes_at: string }>();
  if (row === null) return { kind: "open" };
  const { id, tier, amount } = row;
  const asked = { id, personId, tier, amount, closesAt: new Date(row.closes_at) };
  return (await askRazorpay(db, deps, asked, now)) ? { kind: "sent", amount } : { kind: "unavailable" };
}

/**
 * The advance's link asked of Razorpay and texted to the client; whether it was. Razorpay refuses a second link under
 * a reference it holds, which a try whose answer never came leaves behind: that link is found and kept. One refused for
 * any other reason is marked so; one with no answer is left open, for the next send to ask again.
 */
async function askRazorpay(db: D1Database, deps: LinkDeps, advance: Asked, now: Date): Promise<boolean> {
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
    const made = await madeOrFound(deps, {
      amount,
      reference: id,
      description: "Mane Man · advance on the fit",
      customer: { name: client.name, contact: client.mobile_e164 },
      notes: { advance_link_id: id, person_id: personId },
      closesAt,
      notify: onAllowlist(deps.messagingSettings, client.mobile_e164),
    });
    if (made === null) {
      await db.prepare("UPDATE advance_links SET refused_at = ?2, updated_at = ?2 WHERE id = ?1").bind(id, at).run();
      return false;
    }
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
    return false;
  }
}

type LinkAsked = Parameters<PaymentsProvider["createPaymentLink"]>[0];

/** The link Razorpay made, or the one it already holds under the reference; null when it refused for another reason. */
async function madeOrFound(deps: LinkDeps, link: LinkAsked): Promise<{ id: string; shortUrl: string } | null> {
  try {
    return await deps.payments.createPaymentLink(link);
  } catch (error) {
    if (!isRefusal(error)) throw error;
    deps.log.warn("advance_link_refused", { advance_link_id: link.reference, reason: failureReason(error) });
    return await deps.payments.findPaymentLink(link.reference);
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

/**
 * Cancelled fits whose kept advance the request that cancelled them did not give back, ten minutes on, asked again as
 * that request would have, while the run's budget has the calls. One ops were told of is theirs and is not asked
 * again. Returns how many fits were asked for.
 */
export async function refundLeftAdvances(
  db: D1Database,
  deps: { readonly payments: PaymentsProvider; readonly alertOnce: AlertOnce; readonly budget: CallBudget },
  now: Date,
): Promise<number> {
  const { results } = await db
    .prepare(
      `SELECT DISTINCT a.fit_id FROM advance_links a
         JOIN payments p ON p.advance_link_id = a.id
         JOIN appointments f ON f.id = a.fit_id
       WHERE f.status = 'cancelled' AND ${KEPT_ADVANCE}
         AND EXISTS (SELECT 1 FROM visit_changes c
           WHERE c.appointment_id = f.id AND c.kind = 'cancelled' AND c.created_at <= ?1)
         AND NOT EXISTS (SELECT 1 FROM alerts WHERE key = 'payment_refund:' || p.id)
       LIMIT ?2`,
    )
    .bind(new Date(now.getTime() - 10 * 60_000).toISOString(), 10)
    .all<{ fit_id: string }>();
  let asked = 0;
  for (const { fit_id: fitId } of results) {
    if (!deps.budget.spend(ASKS)) break;
    await refundAdvancesOfFit(db, deps, fitId, now);
    asked += 1;
  }
  return asked;
}
