// Packages (docs/decisions/0211-packages.md). A package is what a client chooses and stays on: its hair systems,
// each with a price of its own, its service visit, and its replacement. Its first fit is the hair system made to the
// client with a service visit; every visit after is its service visit; and when the hair system falls due, its
// replacement is a new one with a service visit, priced as a first fit (0348). Each part's time and how often it
// falls due are ops' to set, and the hair systems' and service visit's prices.

import type { VisitType } from "../config/visit-types.ts";
import { exGst } from "../config/gst.ts";
import { isOwnPatch } from "./own-patch.ts";

/** A price as the book holds it, and with GST, the rate between (src/domain/money/price-lookup.ts). */
interface Price {
  readonly amount_ex_gst: number;
  readonly amount: number;
  readonly gst_percent: number;
}

/** The kinds of visit a package is made of, in the order the console shows them. */
export const PACKAGE_KINDS = ["first_fit", "service", "replacement"] as const satisfies readonly VisitType[];
export type PackageKind = (typeof PACKAGE_KINDS)[number];

export const isPackageKind = (kind: VisitType): kind is PackageKind =>
  (PACKAGE_KINDS as readonly VisitType[]).includes(kind);

/**
 * Whether a service is changed with its package: every one of a package's kinds, but the service of a patch we did not
 * supply, which no package holds (docs/decisions/0406-service-your-own-patch.md).
 */
export const isPackageService = (kind: VisitType, tier: string): boolean =>
  isPackageKind(kind) && !isOwnPatch(kind, tier);

/**
 * How often a package's service visit falls due, in days after the visit before: never further than clients may book
 * ahead (`horizon`, src/policy/next-visit.ts), or the app would offer a day it cannot book.
 */
export const SERVICE_EVERY_DAYS = { min: 7, max: 90, start: 30 } as const;

/** The most days a client's own may be: a package's limit, so never past how far ahead clients may book. */
export const serviceEveryMost = (horizon: number): number => Math.min(SERVICE_EVERY_DAYS.max, horizon);

/** Whether a client's own days between service visits may be these (docs/decisions/0428-a-clients-own-service-interval.md). */
export const isServiceEveryDays = (days: number, most: number = SERVICE_EVERY_DAYS.max): boolean =>
  Number.isInteger(days) && days >= SERVICE_EVERY_DAYS.min && days <= most;

/** How long a package's hair system is worn before its replacement falls due, in months after the fit. */
export const REPLACE_AFTER_MONTHS = { min: 1, max: 36, start: 6 } as const;

/**
 * The name each of a package's services carries, as Books' items and the visit lists read it: the first fit is the
 * package itself, "Mane Man Essential"; the others add their kind, "Mane Man Essential service visit".
 */
export function serviceNameOf(packageName: string, kind: PackageKind): string {
  if (kind === "service") return `${packageName} service visit`;
  if (kind === "replacement") return `${packageName} replacement`;
  return packageName;
}

/**
 * A visit's price from its parts: what the client pays for each, added up, at the GST of the first, which is what the
 * visit is chiefly for (the hair system). Null where a part has no price: nothing is sold at no price.
 */
export function priceOfParts(parts: readonly (Price | null)[]): Price | null {
  const [principal] = parts;
  if (principal === undefined || principal === null || parts.some((part) => part === null)) return null;
  const amount = parts.reduce((sum, part) => sum + (part?.amount ?? 0), 0);
  return { amount_ex_gst: exGst(amount, principal.gst_percent), amount, gst_percent: principal.gst_percent };
}

/**
 * A visit's price on a day from its package's parts: a first fit's and a replacement's, its cheapest hair system
 * priced and its service visit, the price it is offered from (a replacement is a new hair system, ADR 0348); any other
 * visit's, its own.
 */
export function priceByParts(
  kind: VisitType,
  parts: {
    readonly own: Price | null;
    readonly serviceVisit: Price | null;
    readonly hairSystems: readonly (Price | null)[];
  },
): Price | null {
  if (kind !== "first_fit" && kind !== "replacement") return parts.own;
  const priced = parts.hairSystems.filter((price): price is Price => price !== null);
  return priceOfParts([lowestPrice(priced), parts.serviceVisit]);
}

/** The price of the cheapest of these, before GST; null for none. */
export const lowestPrice = (prices: readonly Price[]): Price | null =>
  prices.reduce<Price | null>(
    (low, price) => (low === null || price.amount_ex_gst < low.amount_ex_gst ? price : low),
    null,
  );

/** A first fit's or a replacement's price in its two parts, GST included: the hair system and the service visit. */
export interface PriceParts {
  readonly hair_system: Price;
  readonly service_visit: Price;
}

/**
 * A first fit's or a replacement's price as the client reads it, in its parts: the price less the package's service
 * visit is the hair system's, a code's discount on it. Null where either is unknown, or the visit costs more than
 * the whole.
 */
export function partsOf(price: Price | null, serviceVisit: Price | null): PriceParts | null {
  if (price === null || serviceVisit === null || serviceVisit.amount > price.amount) return null;
  const amount = price.amount - serviceVisit.amount;
  return {
    hair_system: { amount_ex_gst: exGst(amount, price.gst_percent), amount, gst_percent: price.gst_percent },
    // One line on the invoice, so the visit within it carries the whole's GST, not the rate it is sold at by itself.
    service_visit: {
      amount_ex_gst: exGst(serviceVisit.amount, price.gst_percent),
      amount: serviceVisit.amount,
      gst_percent: price.gst_percent,
    },
  };
}
