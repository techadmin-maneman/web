// The visit the site books on a day, for the forms (./public-consultation.ts) and the windows they offer
// (./open-windows.ts).

import { ONE_VISIT_NAME } from "../../config/visit-types.ts";
import type { SoldTerms } from "../../policy/moving-a-visit.ts";
import { type Plan, ONE_VISIT_TERMS } from "../../policy/one-visit.ts";
import { OWN_PATCH_TIER } from "../../policy/own-patch.ts";
import type { Price } from "../money/price-book.ts";
import type { HeldService } from "./hold-slot.ts";
import { bookableService } from "./bookable-service.ts";
import { type Dye, dyeFor, withDye } from "./dye.ts";
import { type PricedService, offeredProducts, offeredServices } from "./services.ts";
import { cityOfPincode } from "../cities/cities.ts";
import { readOpsInputs } from "../platform/ops-settings.ts";
import { termsInForce } from "../visits/visit-changes.ts";
import { indiaInstant } from "../../lib/india-time.ts";

/** What the site holds a slot for: the service, what is paid for it now, and the terms it is sold under. */
export interface SiteVisit {
  readonly service: HeldService;
  /** The service as its payment link names it; left out where nothing is paid at booking. */
  readonly name?: string;
  readonly price: Price;
  /** Left out for a consultation, which is sold under the committed terms. */
  readonly terms: SoldTerms | undefined;
  /** Dye booked with it: its part of the service's minutes and of the price, which hold the whole. */
  readonly dye?: Dye;
}

/** A fit as a consultation and fit in one visit holds it for as long as ops book a one visit for (`one_visit_minutes`). */
export async function asOneVisit<Fit extends { readonly minutes: number }>(
  db: D1Database,
  fit: Fit,
  date: string,
): Promise<Fit> {
  const { oneVisitMinutes } = await readOpsInputs(db, indiaInstant(date, "00:00"));
  return { ...fit, minutes: oneVisitMinutes };
}

/** Nothing paid now, at the service's own rate of GST. */
const nothingPaid = (price: Price): Price => ({ amount: 0, amount_ex_gst: 0, gst_percent: price.gst_percent });

/**
 * A consultation and fit in one visit on a day, in the city: held as the first hair system the console offers, for the
 * one visit's length, with nothing paid until the client chooses theirs and is fitted
 * (docs/decisions/0105-a-consultation-and-fit-in-one-visit.md). Null when the day offers no hair system.
 */
export async function oneVisitOn(
  db: D1Database,
  on: { readonly date: string; readonly city: string | null },
): Promise<PricedService | null> {
  const [fit] = await offeredProducts(db, on.date, on.city);
  if (fit === undefined) return null;
  const held = await asOneVisit(db, fit, on.date);
  return { ...held, name: ONE_VISIT_NAME, description: null, price: nothingPaid(fit.price) };
}

/**
 * A service of the client's own patch on a day in a city (docs/decisions/0406-service-your-own-patch.md), at its price
 * and under a service visit's terms, grown by dye's minutes and price where `dye` asks for it
 * (docs/decisions/0428-dye.md). Null while ops offer none or charge nothing for it, and where dye is asked for and none
 * is offered. Whether the number's own client may book it is ./known-number.ts's.
 */
async function ownPatchVisit(
  db: D1Database,
  on: { readonly date: string; readonly city: string | null; readonly dye: boolean },
): Promise<SiteVisit | null> {
  const offered = await offeredServices(db, on.date, ["service"], on.city);
  const service = offered.find(({ tier }) => tier === OWN_PATCH_TIER);
  if (service === undefined || service.price.amount === 0) return null;
  const [inputs, dye] = await Promise.all([
    readOpsInputs(db, indiaInstant(on.date, "00:00")),
    on.dye ? dyeFor(db, { kind: "service", tier: service.tier, on: on.date, city: on.city }) : null,
  ]);
  if (on.dye && dye === null) return null;
  const held = dye === null ? { minutes: service.minutes, price: service.price } : withDye(service, dye);
  return {
    service: { type: "service", tier: service.tier, minutes: held.minutes },
    name: service.name,
    price: held.price,
    terms: termsInForce(inputs, "service"),
    ...(dye === null ? {} : { dye }),
  };
}

/**
 * What the site books on a day: the consultation its kind offers, the standard one while it is
 * (docs/decisions/0085-services-ops-can-edit.md), and only while it is free, since a form with no payment cannot
 * book one the price book charges for; a consultation and fit in one visit (`oneVisitOn`); or a service of the
 * client's own patch, at its price, with dye where `dye` asks for it (`ownPatchVisit`). Null when the day offers none:
 * a consultation asked for then waits for ops.
 */
export async function siteVisit(
  db: D1Database,
  {
    plan,
    date,
    pincode = null,
    dye = false,
  }: {
    readonly plan: Plan;
    readonly date: string;
    readonly pincode?: string | null;
    readonly dye?: boolean | undefined;
  },
): Promise<SiteVisit | null> {
  // The day's prices in the pincode's city, where it sets its own.
  const city = await cityOfPincode(db, pincode);
  if (plan === "own_patch") return ownPatchVisit(db, { date, city, dye });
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

/**
 * Dye on offer with what the site books on a day at a pincode, at its price there that day: only with a service of the
 * client's own patch, and null while dye is not offered with it.
 */
export async function siteDye(db: D1Database, plan: Plan, date: string, pincode: string): Promise<Dye | null> {
  if (plan !== "own_patch") return null;
  const city = await cityOfPincode(db, pincode);
  return dyeFor(db, { kind: "service", tier: OWN_PATCH_TIER, on: date, city });
}
