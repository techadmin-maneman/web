// An add-on's money going back (docs/decisions/0431-add-ons.md): what its own link took, or its part of the visit's
// payment, each under a receipt of its own, so a call made again gives nothing back twice
// (docs/decisions/0100-a-refund-is-made-once.md); one Razorpay refuses, or will not say it made, is left to ops, told
// once. Taken off by the technician (./add-on-taken-off.ts), or gone with a visit that couldn't be serviced.

import { rupees } from "@maneman/web-kit/money";
import { paidForVisit, PAYMENT_HELD, PAYMENT_TAKEN, statusIn, visitOwnPayment } from "../../config/statuses.ts";
import { STANDARD_TIER, type VisitType } from "../../config/visit-types.ts";
import { amountOff, discounted } from "../../policy/discount-codes.ts";
import { addOnsFallAway, addOnsFor } from "../booking/add-ons.ts";
import { visitPriceOf } from "../booking/client-prices.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { paymentsTab } from "../platform/alerts.ts";
import { codeOnVisit, type VisitCode } from "./discount-code-uses.ts";
import { cancelAtRazorpay, type ClosingDeps } from "./payment-link-close.ts";
import type { Price } from "./price-book.ts";
import { FAILED, GIVEN_BACK, mayBeMade } from "./refund-asks.ts";
import { askRefund, refundLeftToOps, refundReceipt } from "./refunds.ts";

/** A payment the client made, what is left of it in paise, and our ID for it; null for none taken. */
export interface Taken {
  readonly id: string;
  readonly razorpayPaymentId: string;
  readonly left: number;
}

/**
 * What an add-on booked with its visit was paid for, GST included: its price less the share a discount code in percent
 * took, as the code took it off the whole; one of a fixed amount came off the whole once, so takes nothing of it.
 * `price` is as booked, or on a consultation and fit as owed with the fit.
 */
export function paidWithBooking(price: Price, code: VisitCode | null): Price {
  return code?.terms.kind === "percent" && price.amount > 0
    ? discounted(price, amountOff(code.terms, price.amount_ex_gst))
    : price;
}

/** An add-on the client agreed to on the visit, at what it was paid for. Amounts in paise, GST included. */
export interface PaidAddOn {
  readonly code: string;
  readonly name: string;
  readonly amount: number;
  readonly gst_percent: number;
  /** Booked with the visit, so paid with it; one added at the visit is paid by a link of its own. */
  readonly withVisit: boolean;
  /** Booked with the visit and taken off at it, its part of the visit's payment given back: on no line. */
  readonly takenOff: boolean;
}

interface AddOnRow {
  readonly code: string;
  readonly name: string;
  readonly amount: number;
  readonly amount_ex_gst: number;
  readonly gst_percent: number;
  readonly added_from: "booking" | "visit";
  readonly removed_at: string | null;
}

/** The visit as its add-ons' figures read it. */
interface VisitWithAddOns {
  readonly id: string;
  readonly person_id: string;
  readonly type: VisitType;
  readonly tier: string | null;
  readonly window_start: string;
  readonly service_city: string | null;
  readonly one_visit: string | null;
}

/**
 * What each add-on is sold for under a capped code in percent, by code: what the visit costs with it less what it would
 * cost without it, as the cap may be reached before it. Built up from the visit `alone` in the order given. Null for
 * any other code.
 */
export function splitUnderCap(
  code: VisitCode | null,
  alone: Price,
  addOns: readonly { readonly code: string; readonly price: Price }[],
): ReadonlyMap<string, Price> | null {
  if (!isCapped(code)) return null;
  const costOf = (whole: Price) => discounted(whole, amountOff(code.terms, whole.amount_ex_gst));
  const parts = new Map<string, Price>();
  let whole = alone;
  for (const { code: addOn, price } of addOns) {
    const grown = {
      amount: whole.amount + price.amount,
      amount_ex_gst: whole.amount_ex_gst + price.amount_ex_gst,
      gst_percent: alone.gst_percent,
    };
    const [before, after] = [costOf(whole), costOf(grown)];
    parts.set(addOn, {
      amount: after.amount - before.amount,
      amount_ex_gst: after.amount_ex_gst - before.amount_ex_gst,
      gst_percent: price.gst_percent,
    });
    whole = grown;
  }
  return parts;
}

const isCapped = (code: VisitCode | null): code is VisitCode =>
  code?.terms.kind === "percent" && code.terms.cap !== null;

/**
 * What each add-on booked with the visit was paid for under a capped code in percent (`splitUnderCap`): those kept, in
 * the order they were added, then those taken off, the last first, `takingOff` (one about to be) before them, so that
 * each gives back what the whole falls by and the figure of one already given back never changes. Null for any other
 * code, or a visit the price book has no price for.
 */
async function paidUnderCap(
  db: D1Database,
  visit: VisitWithAddOns,
  booked: readonly { readonly row: AddOnRow; readonly price: Price }[],
  { code, takingOff }: { readonly code: VisitCode | null; readonly takingOff: string | null },
): Promise<ReadonlyMap<string, Price> | null> {
  if (!isCapped(code)) return null;
  if (visit.one_visit !== null && visit.tier === null) return null;
  const on = indiaDate(new Date(visit.window_start));
  const { type, tier, service_city: city, person_id: personId } = visit;
  const alone = await visitPriceOf(db, { type, tier: tier ?? STANDARD_TIER, on, city, personId });
  if (alone === null) return null;

  const kept = booked.filter(({ row }) => row.removed_at === null && row.code !== takingOff);
  const going = booked.filter(({ row }) => row.removed_at === null && row.code === takingOff);
  const gone = booked
    .filter(({ row }) => row.removed_at !== null)
    .toSorted((a, b) => (b.row.removed_at ?? "").localeCompare(a.row.removed_at ?? ""));

  const inOrder = [...kept, ...going, ...gone].map(({ row, price }) => ({ code: row.code, price }));
  return splitUnderCap(code, alone, inOrder);
}

/**
 * The add-ons the client agreed to on the visit, in the order they were added: those kept, and those booked with it
 * and taken off at it after the visit was paid, which the payment still holds. One taken off before, on a visit paid at
 * the visit, was never asked for (./add-on-taken-off.ts). One booked with the visit is sold at its booked price less
 * the share a discount code in percent takes, as the code took it off the whole (a capped one's, `paidUnderCap`); one
 * booked with a consultation and fit at its price on the visit's day for the hair system fitted, as the fit charged it.
 * One added at the visit was priced with its code's share already off. A credit made each nothing as it was written.
 * `takingOff` is the add-on about to be taken off, for what it gives back.
 */
export async function addOnsPaid(
  db: D1Database,
  visit: VisitWithAddOns,
  takingOff: string | null = null,
): Promise<PaidAddOn[]> {
  const { results } = await db
    .prepare(
      `SELECT x.add_on AS code, o.name, x.amount, x.amount_ex_gst, x.gst_percent, x.added_from,
              x.removed_at
       FROM appointment_add_ons x JOIN add_ons o ON o.code = x.add_on
       WHERE x.appointment_id = ?1 AND x.agreed_at IS NOT NULL
         AND (x.removed_at IS NULL OR (x.added_from = 'booking'
           AND EXISTS (SELECT 1 FROM payments p WHERE p.appointment_id = x.appointment_id AND ${visitOwnPayment("p")}
                         AND ${statusIn("p.status", PAYMENT_HELD)} AND p.created_at <= x.removed_at)))
       ORDER BY x.added_at, o.created_at, o.code`,
    )
    .bind(visit.id)
    .all<AddOnRow>();
  if (results.length === 0) return [];
  const withFit =
    visit.one_visit === null || visit.tier === null
      ? new Map<string, Price>()
      : new Map(
          (
            await addOnsFor(
              db,
              { kind: "first_fit", tier: visit.tier },
              { on: indiaDate(new Date(visit.window_start)), city: visit.service_city },
            )
          ).map((addOn) => [addOn.code, addOn.price]),
        );
  const code = await codeOnVisit(db, visit.id);
  const priced = results.map((row) => ({ row, price: withFit.get(row.code) ?? row }));
  const booked = priced.filter(({ row }) => row.added_from === "booking");
  const underCap = await paidUnderCap(db, visit, booked, { code, takingOff });
  const paid = priced.map(({ row, price }) => {
    const withVisit = row.added_from === "booking";
    return {
      code: row.code,
      name: row.name,
      amount: withVisit ? (underCap?.get(row.code) ?? paidWithBooking(price, code)).amount : price.amount,
      gst_percent: price.gst_percent,
      withVisit,
      takenOff: row.removed_at !== null,
    };
  });
  return code?.terms.kind === "amount" ? withinPayment(paid, await visitPaid(db, visit.id)) : paid;
}

/** What the visit was paid, GST included, an advance taken off it counted; null where it has no payment of its own. */
async function visitPaid(db: D1Database, visitId: string): Promise<number | null> {
  return db
    .prepare(`SELECT ${paidForVisit("?1")} AS paid`)
    .bind(visitId)
    .first<number | null>("paid");
}

/**
 * A code of a fixed amount comes off the visit first: where it was worth more than the visit, the rest came off the
 * add-ons booked with it, so what the payment falls short of them is taken off them, the last booked first, and the
 * visit is never sold for less than nothing.
 */
function withinPayment(addOns: readonly PaidAddOn[], paid: number | null): PaidAddOn[] {
  if (paid === null) return [...addOns];
  let short = addOns.filter((addOn) => addOn.withVisit).reduce((sum, addOn) => sum + addOn.amount, 0) - paid;
  return addOns
    .toReversed()
    .map((addOn) => {
      if (!addOn.withVisit || short <= 0) return addOn;
      const off = Math.min(short, addOn.amount);
      short -= off;
      return { ...addOn, amount: addOn.amount - off };
    })
    .toReversed();
}

export const TAKEN_COLUMNS = `p.id, p.razorpay_payment_id AS razorpayPaymentId, p.amount - ${GIVEN_BACK} AS left`;

/**
 * The payment that paid the add-on's own link, and how many of its refunds had failed. Null once one has failed since
 * the add-on came off its visit: Finance send that one.
 */
function paidByLink(
  db: D1Database,
  link: { readonly razorpayPaymentId: string; readonly appointmentId: string },
): Promise<(Taken & { readonly failed: number }) | null> {
  return db
    .prepare(
      `SELECT ${TAKEN_COLUMNS}, ${FAILED} AS failed FROM payments p
       WHERE p.razorpay_payment_id = ?1 AND ${statusIn("p.status", PAYMENT_TAKEN)}
         AND NOT EXISTS (SELECT 1 FROM payment_links l
           JOIN appointment_add_ons d ON d.appointment_id = l.add_on_appointment_id AND d.add_on = l.add_on
           JOIN refunds r ON r.payment_id = p.id AND r.status = 'failed' AND r.updated_at >= d.removed_at
           WHERE l.add_on_appointment_id = ?2 AND l.razorpay_payment_id = p.razorpay_payment_id)`,
    )
    .bind(link.razorpayPaymentId, link.appointmentId)
    .first();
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

export async function giveBack(db: D1Database, deps: ClosingDeps, back: GivenBack, now: Date): Promise<void> {
  const amount = Math.min(back.amount, back.payment.left);
  if (amount <= 0) return;
  const refund = { amount, receipt: back.receipt, notes: { appointment_id: back.appointmentId } };
  const outcome = await askRefund(deps.payments, back.payment.razorpayPaymentId, refund, {
    askedBefore: await mayBeMade(db, back.payment.id, back.receipt),
    record: { db, now },
  });
  if (outcome.kind === "refunded") {
    deps.log.info("add_on_refunded", { appointment_id: back.appointmentId, amount });
    return;
  }
  await deps.alertOnce({
    key: `add_on_refund:${back.receipt}`,
    ...refundLeftToOps(outcome.kind, `${rupees(amount)} for ${back.what}`, back.payment.razorpayPaymentId, amount),
    link: paymentsTab(back.personId),
  });
}

/**
 * All that is left of the payment that paid an add-on's own link, under the receipt ops' own refund of all that is left
 * would have, so either is made once.
 */
export async function giveBackLink(
  db: D1Database,
  deps: ClosingDeps,
  link: Omit<GivenBack, "payment" | "amount" | "receipt"> & { readonly razorpayPaymentId: string },
  now: Date,
): Promise<void> {
  const payment = await paidByLink(db, link);
  if (payment === null) return;
  const receipt = refundReceipt({ kind: "payment", paymentId: payment.id, failed: payment.failed });
  await giveBack(db, deps, { ...link, payment, amount: payment.left, receipt }, now);
}

/**
 * Every add-on on a visit closed as one that couldn't be serviced falls away with it: links not yet paid close, at
 * Razorpay too, and each one paid goes back in full under its own payment's receipt. What was booked with the visit
 * goes back with the visit's own payment (./visit-given-back.ts).
 */
export async function addOnsGoneWithVisit(
  db: D1Database,
  deps: ClosingDeps,
  appointmentId: string,
  now: Date,
): Promise<void> {
  const at = now.toISOString();
  const [, closed] = await db.batch<{ razorpay_link_id: string | null; person_id: string }>([
    addOnsFallAway(db, appointmentId, at),
    db
      .prepare(
        `UPDATE payment_links SET cancelled_at = ?2, updated_at = ?2
         WHERE add_on_appointment_id = ?1 AND paid_at IS NULL AND cancelled_at IS NULL
         RETURNING razorpay_link_id,
           (SELECT person_id FROM appointments WHERE id = add_on_appointment_id) AS person_id`,
      )
      .bind(appointmentId, at),
  ]);
  for (const link of closed?.results ?? []) {
    if (link.razorpay_link_id === null) continue;
    const closing = { appointmentId, personId: link.person_id, razorpayLinkId: link.razorpay_link_id };
    await cancelAtRazorpay(db, deps, closing, now);
  }
  const paid = await db
    .prepare(
      `SELECT l.razorpay_payment_id, a.person_id, o.name FROM payment_links l
       JOIN appointments a ON a.id = l.add_on_appointment_id
       JOIN add_ons o ON o.code = l.add_on
       WHERE l.add_on_appointment_id = ?1 AND l.paid_at IS NOT NULL AND l.razorpay_payment_id IS NOT NULL
       ORDER BY l.created_at`,
    )
    .bind(appointmentId)
    .all<{ razorpay_payment_id: string; person_id: string; name: string }>();
  for (const link of paid.results) {
    const what = `${link.name.toLowerCase()} at visit ${appointmentId}`;
    const back = { razorpayPaymentId: link.razorpay_payment_id, appointmentId, personId: link.person_id, what };
    await giveBackLink(db, deps, back, now);
  }
}
