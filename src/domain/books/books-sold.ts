// What a visit was sold for, for its invoice in Books (src/domain/books/books-invoices.ts): the visit's own line, and
// each add-on's, named, at the GST held with its price (docs/decisions/0430-add-ons.md).

import { PAYMENT_HELD, statusIn, visitOwnPayment } from "../../config/statuses.ts";
import { ADD_ON_GST } from "../../config/gst.ts";
import { STANDARD_TIER, type VisitType } from "../../config/visit-types.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { discounted } from "../../policy/discount-codes.ts";
import type { SoldVisit } from "../../policy/prepayment.ts";
import type { BooksAddOnLine, BooksGst, NewBooksInvoice } from "../../providers/books/index.ts";
import { addOnsFor } from "../booking/add-ons.ts";
import { visitPriceOf } from "../booking/client-prices.ts";
import { paidWithBooking } from "../money/add-on-refunds.ts";
import { codeOnVisit, priceAfterCode } from "../money/discount-code-uses.ts";
import type { Price } from "../money/price-book.ts";
import { creditSpentOn } from "../visits/visit-facts.ts";

/** An add-on the client agreed to on the visit, at what it was sold for. Amounts in paise, GST included. */
export interface InvoicedAddOn {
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
  readonly taken_off: number;
}

/**
 * The add-ons the client agreed to on the visit, in the order they were added: those kept, and those booked with it
 * and taken off at it. One booked with the visit is sold at its booked price less the share a discount code in percent
 * takes, as the code took it off the whole; one booked with a consultation and fit at its price on the visit's day for
 * the hair system fitted, as the fit charged it. One added at the visit was priced with its code's share already off.
 * A credit made each nothing as it was written.
 */
export async function addOnsToInvoice(
  db: D1Database,
  visit: {
    readonly id: string;
    readonly tier: string | null;
    readonly window_start: string;
    readonly service_city: string | null;
    readonly one_visit: string | null;
  },
): Promise<InvoicedAddOn[]> {
  const { results } = await db
    .prepare(
      `SELECT x.add_on AS code, o.name, x.amount, x.amount_ex_gst, x.gst_percent, x.added_from,
              x.removed_at IS NOT NULL AS taken_off
       FROM appointment_add_ons x JOIN add_ons o ON o.code = x.add_on
       WHERE x.appointment_id = ?1 AND x.agreed_at IS NOT NULL
         AND (x.removed_at IS NULL OR x.added_from = 'booking')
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
  return results.map((row) => {
    const booked = row.added_from === "booking";
    const price = withFit.get(row.code) ?? row;
    return {
      name: row.name,
      amount: booked ? paidWithBooking(price, code).amount : price.amount,
      gst_percent: price.gst_percent,
      withVisit: booked,
      takenOff: row.taken_off === 1,
    };
  });
}

/**
 * What the add-ons booked with the visit came to, which the visit's own payment holds beside its own price: those
 * taken off too, as the payment still holds what went back of it.
 */
export const soldWithVisit = (addOns: readonly InvoicedAddOn[]): number =>
  addOns.filter((addOn) => addOn.withVisit).reduce((sum, addOn) => sum + addOn.amount, 0);

const kept = (addOns: readonly InvoicedAddOn[]): InvoicedAddOn[] => addOns.filter((addOn) => !addOn.takenOff);

/** What every add-on kept on the visit came to. */
const soldInAll = (addOns: readonly InvoicedAddOn[]): number =>
  kept(addOns).reduce((sum, addOn) => sum + addOn.amount, 0);

/**
 * The add-ons' lines, for the invoice: each kept at what it was sold for, under its own SAC, taxed at its own rate once
 * GST is on; nothing for a visit with none.
 */
export function addOnLines(
  addOns: readonly InvoicedAddOn[],
  gst: { readonly on: boolean; readonly intraState: boolean },
  description: string,
): Pick<NewBooksInvoice, "addOns"> {
  const lines = kept(addOns);
  if (lines.length === 0) return {};
  const lineOf = (addOn: InvoicedAddOn): BooksAddOnLine => {
    const tax: BooksGst | null = gst.on ? { percent: addOn.gst_percent, intraState: gst.intraState } : null;
    return { name: addOn.name, description, rate: addOn.amount, gstCode: ADD_ON_GST.code, tax };
  };
  return { addOns: lines.map(lineOf) };
}

/** The visit and its add-ons as one sale, for the invoice's total: the visit's own figures with every add-on added. */
export const withAddOnsSold = (visit: SoldVisit, addOns: readonly InvoicedAddOn[]): SoldVisit =>
  visit.soldFor === null ? visit : { ...visit, soldFor: visit.soldFor + soldInAll(addOns) };

/** A visit as its figures are worked out: what it was, of which service, and when. */
export interface PricedVisit {
  readonly id: string;
  readonly person_id: string;
  readonly type: VisitType | null;
  /** Its service's tier; null where none is known, which is the standard tier's. */
  readonly tier: string | null;
  readonly window_start: string | null;
  /** Where it was, whose own price comes before the book's. */
  readonly service_city: string | null;
}

/**
 * What the visit's discount code takes off before GST, fixed now where it was not yet; null for a visit with no code,
 * or one whose price the book does not have, which the check then holds.
 */
export async function codeOff(
  db: D1Database,
  visitId: string,
  price: Price | null,
): Promise<{ code: string; off: number } | null> {
  const code = await codeOnVisit(db, visitId);
  if (code === null) return null;
  if (code.amountOff !== null) return { code: code.code, off: code.amountOff };
  if (price === null) return null;
  const after = await priceAfterCode(db, visitId, price);
  await db.batch(after.fix);
  return { code: code.code, off: after.off };
}

/**
 * What the client was sold the visit for: what they paid for it, less the add-ons booked with it (`withAddOns`), or,
 * for a visit no payment names, the price book's price on the day it happened, less the discount code entered on it.
 * An add-on's own link's payment is its own line's. And whether a referral credit paid for it, by the ledger, or the
 * hold that booked it asked for one and the client had none left.
 */
export async function soldVisit(
  db: D1Database,
  visit: PricedVisit,
  off: number,
  withAddOns: number,
): Promise<SoldVisit> {
  const row = await db
    .prepare(
      `SELECT
         (SELECT SUM(p.amount) FROM payments p
           WHERE p.appointment_id = ?1 AND ${visitOwnPayment("p")} AND ${statusIn("p.status", PAYMENT_HELD)}) AS paid,
         ${creditSpentOn("?1")} AS with_credit,
         EXISTS (SELECT 1 FROM slot_holds WHERE appointment_id = ?1 AND use_credit = 1) AS on_credit`,
    )
    .bind(visit.id)
    .first<{ paid: number | null; with_credit: number; on_credit: number }>();
  const paidWithCredit = row?.with_credit === 1;
  const creditMissing = row?.on_credit === 1 && !paidWithCredit;
  // A credit paid for it: it was sold for nothing.
  if (paidWithCredit) return { soldFor: 0, paidWithCredit, creditMissing };
  const paid = row?.paid ?? null;
  if (paid !== null) return { soldFor: paid - withAddOns, paidWithCredit, creditMissing };
  const price = await listPrice(db, visit);
  return { soldFor: price === null ? null : discounted(price, off).amount, paidWithCredit, creditMissing };
}

/** The price book's price for the visit as it is sold, on the day it happened in India; null where there is none. */
export function listPrice(db: D1Database, visit: PricedVisit): Promise<Price | null> {
  if (visit.type === null || visit.window_start === null) return Promise.resolve(null);
  return visitPriceOf(db, {
    type: visit.type,
    tier: visit.tier ?? STANDARD_TIER,
    on: indiaDate(new Date(visit.window_start)),
    city: visit.service_city,
    personId: visit.person_id,
  });
}
