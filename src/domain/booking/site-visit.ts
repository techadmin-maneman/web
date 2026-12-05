// The visit the site books on a day, for the forms (./public-consultation.ts) and the windows they offer
// (./open-windows.ts).

import { VISIT_BLOCKS } from "../../config/scheduling.ts";
import { ONE_VISIT_NAME } from "../../config/visit-types.ts";
import type { SoldTerms } from "../../policy/moving-a-visit.ts";
import { type Plan, ONE_VISIT_TERMS } from "../../policy/one-visit.ts";
import type { Price } from "../money/price-book.ts";
import type { HeldService } from "./hold-slot.ts";
import { bookableService } from "./bookable-service.ts";
import { type PricedService, offeredProducts } from "./services.ts";
import { cityOfPincode } from "../cities/cities.ts";

/** What the site holds a slot for: the service, what is paid for it now, and the terms it is sold under. */
export interface SiteVisit {
  readonly service: HeldService;
  readonly price: Price;
  /** Left out for a consultation, which is sold under the committed terms. */
  readonly terms: SoldTerms | undefined;
}

/**
 * A fit as a consultation and fit in one visit holds it: for the consultation's length and the fit's, one after the
 * other; the consultation's kind's own length where the day offers none.
 */
export async function asOneVisit<Fit extends { readonly minutes: number }>(
  db: D1Database,
  fit: Fit,
  on: { readonly date: string; readonly city: string | null },
): Promise<Fit> {
  const consultation = await bookableService(db, { kind: "consultation", tier: undefined, on: on.date, city: on.city });
  return { ...fit, minutes: (consultation?.minutes ?? VISIT_BLOCKS.consultation.minutes) + fit.minutes };
}

/** Nothing paid now, at the service's own rate of GST. */
const nothingPaid = (price: Price): Price => ({ amount: 0, amount_ex_gst: 0, gst_percent: price.gst_percent });

/**
 * A consultation and fit in one visit on a day, in the city: held as the first hair system the console offers, for the
 * consultation's length and its own, with nothing paid until the client chooses theirs and is fitted
 * (docs/decisions/0105-a-consultation-and-fit-in-one-visit.md). Null when the day offers no hair system.
 */
export async function oneVisitOn(
  db: D1Database,
  on: { readonly date: string; readonly city: string | null },
): Promise<PricedService | null> {
  const [fit] = await offeredProducts(db, on.date, on.city);
  if (fit === undefined) return null;
  const held = await asOneVisit(db, fit, on);
  return { ...held, name: ONE_VISIT_NAME, description: null, price: nothingPaid(fit.price) };
}

/**
 * What the site books on a day: the consultation its kind offers, the standard one while it is
 * (docs/decisions/0085-services-ops-can-edit.md), and only while it is free, since a form with no payment cannot
 * book one the price book charges for; or a consultation and fit in one visit (`oneVisitOn`). Null when the day
 * offers neither, and what the person asked for waits for ops.
 */
export async function siteVisit(
  db: D1Database,
  plan: Plan,
  date: string,
  pincode: string | null = null,
): Promise<SiteVisit | null> {
  // The day's prices in the pincode's city, where it sets its own.
  const city = await cityOfPincode(db, pincode);
  if (plan === "one_visit") {
    const fit = await oneVisitOn(db, { date, city });
    if (fit === null) return null;
    return {
      service: { type: "first_fit", tier: fit.tier, minutes: fit.minutes },
      price: fit.price,
      terms: ONE_VISIT_TERMS,
    };
  }
  const consultation = await bookableService(db, { kind: "consultation", tier: undefined, on: date, city });
  if (consultation?.price.amount !== 0) return null;
  return {
    service: { type: "consultation", tier: consultation.tier, minutes: consultation.minutes },
    price: consultation.price,
    terms: undefined,
  };
}
