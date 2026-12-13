// The service a booking is for (src/domain/booking/services.ts): the one named, else the client's package's, a
// replacement among the client's choices (docs/decisions/0348-a-replacement-is-a-new-hair-system.md), each offered
// and priced on the day.

import { hasStandardService, STANDARD_TIER, type VisitType } from "../../config/visit-types.ts";
import { servicesFor } from "../../policy/own-patch.ts";
import { forPackage, replacementChoices, retiredPackagesOn } from "../../policy/services.ts";
import { clientPackage } from "../clients/client-package.ts";
import { isFitted } from "../visits/client-visits.ts";
import { offeredAmong, offeredServices, servicesOnDay, type PricedService } from "./services.ts";

/**
 * The service a booking is for, offered and priced on the day: the one named, or, where a booking names only its
 * kind, the client's package's service visit or replacement, else the kind's standard service while it is offered,
 * else the first the kind offers. So the site's consultation, a lead's Request and an app from before services, which
 * sends no tier, each book what the kind offers. A first fit is booked only as the package named. Null when the kind
 * offers nothing that day, or not the one named.
 */
export async function bookableService(
  db: D1Database,
  wanted: {
    readonly kind: VisitType;
    readonly tier: string | undefined;
    readonly on: string;
    /** The package the client is on, whose service visit or replacement a booking naming no tier is for. */
    readonly onPackage?: string | null;
    /** Where the visit is, whose own price comes first; null for the book's. */
    readonly city?: string | null;
    /**
     * The client, whose own package's replacement stays theirs to choose once that package is no longer sold, and who
     * is sold a service of their own patch until we have fitted them.
     */
    readonly personId?: string;
  },
): Promise<PricedService | null> {
  const { kind, tier, personId } = wanted;
  if (kind === "replacement") return bookableReplacement(db, wanted);
  const [onSale, fitted] = await Promise.all([
    offeredServices(db, wanted.on, [kind], wanted.city ?? null),
    kind !== "service" || personId === undefined ? true : isFitted(db, personId),
  ]);
  const offered = servicesFor(onSale, fitted);
  if (tier !== undefined) return offered.find((service) => service.tier === tier) ?? null;
  if (!hasStandardService(kind)) return null;
  if (kind === "service") return forPackage(offered, wanted.onPackage ?? null)[0] ?? null;
  return offered.find((service) => service.tier === STANDARD_TIER) ?? offered[0] ?? null;
}

/** A replacement as a client may book it: among their choices, the one named, else their package's, else the first. */
async function bookableReplacement(
  db: D1Database,
  wanted: Parameters<typeof bookableService>[1],
): Promise<PricedService | null> {
  const all = await servicesOnDay(db, wanted.on, wanted.city ?? null);
  const offered = offeredAmong(all, wanted.on, ["replacement"]);
  const theirs = wanted.personId === undefined ? (wanted.onPackage ?? null) : await clientPackage(db, wanted.personId);
  const choices = replacementChoices(offered, retiredPackagesOn(all, wanted.on), theirs);
  if (wanted.tier !== undefined) return choices.find((service) => service.tier === wanted.tier) ?? null;
  return forPackage(choices, wanted.onPackage ?? null)[0] ?? null;
}
