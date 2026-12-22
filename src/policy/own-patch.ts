// A service of a hair patch we did not supply (docs/decisions/0406-service-your-own-patch.md): the one service a client
// we have not fitted may book, and the line they accept once, in their own app, before the first starts.

import type { VisitType } from "../config/visit-types.ts";

/** The service's tier: never offered to a client we fitted. */
export const OWN_PATCH_TIER = "own_patch";

/** How many days after the welcome someone who has booked nothing is nudged, once, until ops set it. */
export const OWN_PATCH_NUDGE_DAYS = 3;
/** As late as ops may set it. */
export const OWN_PATCH_NUDGE_DAYS_AT_MOST = 30;

/**
 * Each wording of that line, named by its date, the first first: the app says which it showed
 * (apps/app/src/content/home.ts). A later one is asked for again only where we say so.
 */
export const OWN_PATCH_TERMS = ["2026-12-14", "2026-12-20"] as const;

export type OwnPatchWording = (typeof OWN_PATCH_TERMS)[number];

/** Whether a visit is the service of a patch we did not supply. */
export const isOwnPatch = (type: VisitType | null, tier: string | null): boolean =>
  type === "service" && tier === OWN_PATCH_TIER;

/**
 * The services a client may be sold: an own-patch service to one we have not fitted, and the rest of the service visits
 * to one we have. Every other kind passes as it is.
 */
export const servicesFor = <T extends { readonly kind: VisitType; readonly tier: string }>(
  services: readonly T[],
  fitted: boolean,
): T[] => services.filter((each) => each.kind !== "service" || isOwnPatch(each.kind, each.tier) !== fitted);
