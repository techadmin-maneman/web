// Add-ons, such as dye, added to a service visit, a first fit or a replacement (docs/decisions/0430-add-ons.md): how
// long one may take, what it may be called and the visits it may go with.

import type { VisitType } from "../config/visit-types.ts";

/** What an add-on's minutes may be, its usual ones (add_ons.minutes) and a service's own (add_on_minutes) alike. */
export const ADD_ON_MINUTES_BOUNDS = { min: 5, max: 240 } as const;

/** How long an add-on's name may be. */
export const ADD_ON_NAME_MAX = 60;

/** The visits an add-on may go with: never a demo on its own. */
export const ADD_ON_VISITS = ["first_fit", "service", "replacement"] as const satisfies readonly VisitType[];
export type AddOnVisit = (typeof ADD_ON_VISITS)[number];

export const takesAddOns = (type: VisitType): type is AddOnVisit => ADD_ON_VISITS.some((visit) => visit === type);

/** The price book's item for an add-on's usual price, or a service kind's own where it differs. */
export const addOnItem = (code: string, kind?: AddOnVisit): AddOnItem =>
  kind === undefined ? `add_on:${code}` : `add_on:${code}:${kind}`;
export type AddOnItem = `add_on:${string}`;

/** An add-on's price book item as it is sent: its code, and the kind of visit where it is a service's own price. */
export const ADD_ON_ITEM = /^add_on:[a-z][a-z0-9_]*(:(first_fit|service|replacement))?$/;
