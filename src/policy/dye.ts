// Dye, added to a service visit, a first fit or a replacement (docs/decisions/0428-dye.md): how long it takes and
// whether it may be offered at all.

import type { VisitType } from "../config/visit-types.ts";

/** What dye's minutes may be, the usual ones (dye_minutes) and a service's own (services.dye_minutes) alike. */
export const DYE_MINUTES_BOUNDS = { min: 5, max: 240 } as const;

/** The visits dye may be added to: never a demo on its own. */
export const DYE_VISITS = ["first_fit", "service", "replacement"] as const satisfies readonly VisitType[];
export type DyeVisit = (typeof DYE_VISITS)[number];

export const takesDye = (type: VisitType): type is DyeVisit => DYE_VISITS.some((visit) => visit === type);
