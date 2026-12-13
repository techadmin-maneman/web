// The ways an ops route may ask for an area and a level of its caller, as ./console-routes.ts lists them.

import type { Level } from "./access.ts";
import { AREAS, type Area } from "./areas.ts";

export interface RouteNeed {
  /** The area it is asked in, or any of several (./decide.ts). */
  readonly area: Area | readonly Area[];
  readonly level: Level;
  /**
   * The route narrows what it reads or changes to the caller's places, or reads only what is the same in every place,
   * so a role over any place lets them in.
   */
  readonly ownPlaces?: true;
  /** The route keeps to each caller's own areas as well, as Tasks shows each area its own groups (TASK_AREAS). */
  readonly ownAreas?: true;
}

type Asked = Area | readonly Area[];
export const need = (area: Asked, level: Level): RouteNeed => ({ area, level });
export const readFromAnyPlace = (area: Asked): RouteNeed => ({ area, level: "view", ownPlaces: true });
export const inOwnPlaces = (area: Asked, level: Level): RouteNeed => ({ area, level, ownPlaces: true });
export const inOwnAreas = (level: Level): RouteNeed => ({ area: AREAS, level, ownPlaces: true, ownAreas: true });
