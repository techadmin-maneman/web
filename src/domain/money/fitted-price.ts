// What a consultation and fit in one visit costs once the client chooses their hair system, as the client approves it,
// its link asks for it, and a visit paid at the visit owes it (docs/decisions/0358-the-fit-is-paid-before-it-starts.md).

import { cityOfVisit } from "../cities/cities.ts";
import { visitPriceOf } from "../booking/client-prices.ts";
import { addOnsOwedWithFit, withAddOns, type AddOn } from "../booking/add-ons.ts";
import { partsOf, type PriceParts } from "../../policy/packages.ts";
import { paidWithBooking, splitUnderCap } from "./add-on-refunds.ts";
import { codeOnVisit } from "./discount-code-uses.ts";
import { priceOf, type Price } from "./price-book.ts";
import type { FittedVisit } from "./payment-links.ts";

/**
 * What a fitted one visit costs on its day: the hair system made to the client and the package's service visit, and
 * any add-ons booked with it (docs/decisions/0431-add-ons.md). A demo changed into a service has its link already, at the price
 * its client agreed to (./changed-demos.ts).
 */
export async function fittedPrice(db: D1Database, visit: FittedVisit): Promise<Price | null> {
  const city = await cityOfVisit(db, visit.appointmentId);
  const [fit, addOns] = await Promise.all([
    visitPriceOf(db, { type: "first_fit", tier: visit.tier, on: visit.day, city, personId: visit.personId }),
    addOnsOwedWithFit(db, visit, city),
  ]);
  return fit === null ? null : withAddOns({ minutes: 0, price: fit }, addOns).price;
}

/**
 * A one visit's hair system priced in its parts, as the client approves it: the hair system, with any code taken off,
 * and its package's service visit in the visit's city (docs/decisions/0361-prices-after-the-consultation.md); and the
 * add-ons booked with it, each on its own line at what it is sold for, its share of a code in percent off as Books has
 * it (./add-on-refunds.ts), which the whole holds. `listed` is the whole before the code, `price` after it. The same
 * parts before the code, `listParts` and each add-on's `listPrice`, add up to `listed`.
 */
export async function fittedParts(
  db: D1Database,
  visit: Pick<FittedVisit, "appointmentId" | "day">,
  tier: string,
  { listed, price }: { readonly listed: Price; readonly price: Price },
): Promise<{
  readonly parts: PriceParts | null;
  readonly listParts: PriceParts | null;
  readonly addOns: (AddOn & { readonly listPrice: Price })[];
}> {
  const city = await cityOfVisit(db, visit.appointmentId);
  const [service, owed, code] = await Promise.all([
    priceOf(db, "service", { on: visit.day, tier, city }),
    addOnsOwedWithFit(db, { ...visit, tier }, city),
    codeOnVisit(db, visit.appointmentId),
  ]);
  const underCap = splitUnderCap(code, lessAddOns(listed, owed), owed);
  const addOns = owed.map((addOn) => ({
    ...addOn,
    listPrice: addOn.price,
    price: underCap?.get(addOn.code) ?? paidWithBooking(addOn.price, code),
  }));
  const fit = lessAddOns(price, addOns);
  return {
    parts: fit.amount < 0 ? null : partsOf(fit, service),
    listParts: partsOf(lessAddOns(listed, owed), service),
    addOns,
  };
}

/** What is left of the whole for the hair system and its service visit, without the add-ons it holds. */
const lessAddOns = (whole: Price, addOns: readonly AddOn[]): Price => ({
  amount: addOns.reduce((left, addOn) => left - addOn.price.amount, whole.amount),
  amount_ex_gst: addOns.reduce((left, addOn) => left - addOn.price.amount_ex_gst, whole.amount_ex_gst),
  gst_percent: whole.gst_percent,
});
