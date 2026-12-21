// What a consultation and fit in one visit costs once the client chooses their hair system, as the client approves it,
// its link asks for it, and a visit paid at the visit owes it (docs/decisions/0358-the-fit-is-paid-before-it-starts.md).

import { cityOfVisit } from "../cities/cities.ts";
import { visitPriceOf } from "../booking/client-prices.ts";
import { dyeOwedWithFit, withDye } from "../booking/dye.ts";
import { partsOf, type PriceParts } from "../../policy/packages.ts";
import { priceOf, type Price } from "./price-book.ts";
import type { FittedVisit } from "./payment-links.ts";

/**
 * What a fitted one visit costs on its day: the hair system made to the client and the package's service visit, and
 * any dye booked with it (docs/decisions/0428-dye.md). A demo changed into a service has its link already, at the price
 * its client agreed to (./changed-demos.ts).
 */
export async function fittedPrice(db: D1Database, visit: FittedVisit): Promise<Price | null> {
  const city = await cityOfVisit(db, visit.appointmentId);
  const [fit, dye] = await Promise.all([
    visitPriceOf(db, { type: "first_fit", tier: visit.tier, on: visit.day, city, personId: visit.personId }),
    dyeOwedWithFit(db, visit, city),
  ]);
  return fit === null || dye === null ? fit : withDye({ minutes: 0, price: fit }, dye).price;
}

/**
 * A one visit's hair system priced in its parts, as the client approves it: the hair system, with any code taken off,
 * and its package's service visit in the visit's city (docs/decisions/0361-prices-after-the-consultation.md); and the
 * dye booked with it, on its own line at its own price, which the whole holds.
 */
export async function fittedParts(
  db: D1Database,
  visit: Pick<FittedVisit, "appointmentId" | "day">,
  tier: string,
  price: Price,
): Promise<{ readonly parts: PriceParts | null; readonly dye: Price | null }> {
  const city = await cityOfVisit(db, visit.appointmentId);
  const [service, dye] = await Promise.all([
    priceOf(db, "service", { on: visit.day, tier, city }),
    dyeOwedWithFit(db, { ...visit, tier }, city),
  ]);
  if (dye === null) return { parts: partsOf(price, service), dye: null };
  const fit = {
    amount: price.amount - dye.price.amount,
    amount_ex_gst: price.amount_ex_gst - dye.price.amount_ex_gst,
    gst_percent: price.gst_percent,
  };
  return { parts: fit.amount < 0 ? null : partsOf(fit, service), dye: dye.price };
}
