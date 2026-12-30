// The ways an ops route may ask for an area and a level of its caller, as ./console-routes.ts lists them.

import type { Level } from "./access.ts";
import { AREAS, SETTING_AREAS, type Area } from "./areas.ts";

export interface RouteNeed {
  /** The area it is asked in, or any of several (./decide.ts). */
  readonly area: Area | readonly Area[];
  readonly level: Level;
  /** An area of these that is asked another level than the rest. */
  readonly levelIn?: Readonly<Partial<Record<Area, Level>>>;
  /**
   * The route narrows what it reads or changes to the caller's places, or reads only what is the same in every place,
   * so a role over any place lets them in.
   */
  readonly ownPlaces?: true;
  /** The route keeps to each caller's own areas as well, as Tasks shows each area its own groups (TASK_AREAS). */
  readonly ownAreas?: true;
  /**
   * Whoever reaches Growth at the level meets it too, while the client the call is about is still a lead
   * (docs/decisions/0413-leads-for-growth.md), which src/http/staff-access.ts finds out.
   */
  readonly leadsToo?: true;
}

/** The areas Settings' rules are in: a route of rules asks any of them, and each rule its own (SETTING_AREAS). */
export const RULES: readonly Area[] = [...new Set(Object.values(SETTING_AREAS))];

type Asked = Area | readonly Area[];
export const need = (area: Asked, level: Level): RouteNeed => ({ area, level });
export const readFromAnyPlace = (area: Asked): RouteNeed => ({ area, level: "view", ownPlaces: true });
export const inOwnPlaces = (area: Asked, level: Level): RouteNeed => ({ area, level, ownPlaces: true });
/** In the caller's own places, and Growth's for a lead. */
export const orGrowthsLead = (area: Area, level: Level): RouteNeed => ({ ...inOwnPlaces(area, level), leadsToo: true });
/** What a call about a lead asks: its own areas, or Growth. */
export const forALead = (need: RouteNeed): RouteNeed => ({ ...need, area: [need.area, "growth" as const].flat() });
export const inOwnAreas = (level: Level): RouteNeed => ({ area: AREAS, level, ownPlaces: true, ownAreas: true });

/** Waiving a no-show's charge gives money back, so it asks more than charging it does, in the case's city. */
export const WAIVING_A_NO_SHOW: RouteNeed = inOwnPlaces("money", "manage");
/** Refunding a disputed charge, where upholding it keeps the money, in the dispute's city. */
export const REFUNDING_A_DISPUTE: RouteNeed = inOwnPlaces("money", "manage");
/** Closing what a failed refund left to send gives up a client's money, so it asks what sending it does. */
export const CLOSING_A_REFUND_FOR_LESS: RouteNeed = inOwnPlaces("money", "manage");
/** Where a client lives and how to get in, for an answer of another area's: as opening them asks, or Growth of a lead. */
export const OPENING_A_CLIENT: RouteNeed = orGrowthsLead("clients_care", "view");
/** A technician with no city is seen only nationally, so leaving them without one asks Dispatch MANAGE nationally. */
export const GIVING_NO_CITY: RouteNeed = need("dispatch", "manage");
