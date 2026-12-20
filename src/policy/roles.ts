// Roles (docs/ops-redesign/02-roles-and-access.md, docs/decisions/0335-roles.md): a named level in each area, given to
// a person at a place. What a person may do is all their roles give together: in each area, at each place, the highest
// level any of them gives there. Built-in roles change only by a release; the rest are the business's own.

import { LEVELS, takesIn, type Level, type Place, type ZoneOfCity } from "./access.ts";
import { AREAS, type Area } from "./areas.ts";

/** A role's level in each area it reaches; an area left out is none. */
export type RoleLevels = Readonly<Partial<Record<Area, Level>>>;

/** A role a person holds: its levels, and where it is given. */
export interface HeldRole {
  readonly levels: RoleLevels;
  readonly place: Place;
}

const CITY_MANAGER: RoleLevels = {
  dispatch: "manage",
  supply_chain: "act",
  clients_care: "manage",
  money: "manage",
  growth: "view",
  reports: "view",
  settings_business: "manage",
  settings_scheduling: "manage",
  settings_visits: "manage",
};

const EVERY_AREA_MANAGED: RoleLevels = Object.fromEntries(AREAS.map((area) => [area, "manage"]));

/** The roles the console comes with, by key: their levels are the design's table, and change only by a release. */
export const BUILT_IN_ROLES = {
  city_manager: { name: "City manager", levels: CITY_MANAGER },
  zone_manager: { name: "Zone manager", levels: CITY_MANAGER },
  dispatcher: {
    name: "Dispatcher",
    levels: { dispatch: "act", supply_chain: "view", clients_care: "view", reports: "view" },
  },
  care_agent: { name: "Care agent", levels: { dispatch: "view", clients_care: "act" } },
  care_manager: {
    name: "Care manager",
    levels: { dispatch: "view", clients_care: "manage", reports: "view", settings_care: "manage" },
  },
  finance: {
    name: "Finance",
    levels: {
      dispatch: "view",
      supply_chain: "view",
      clients_care: "view",
      money: "manage",
      growth: "view",
      reports: "view",
      settings_prices: "manage",
    },
  },
  supply_chain: {
    name: "Supply chain",
    levels: { dispatch: "view", supply_chain: "manage", reports: "view", settings_inventory: "manage" },
  },
  growth: {
    name: "Growth",
    levels: { clients_care: "view", growth: "manage", reports: "view", settings_growth: "manage" },
  },
  viewer: {
    name: "Viewer",
    levels: { dispatch: "view", supply_chain: "view", clients_care: "view", growth: "view", reports: "view" },
  },
  admin: { name: "Admin", levels: EVERY_AREA_MANAGED },
} as const satisfies Record<string, { name: string; levels: RoleLevels }>;

export type BuiltInRole = keyof typeof BUILT_IN_ROLES;

/**
 * The built-in roles whose work is answering clients: with the business's own roles that reach Clients & Care at Act,
 * given nationally, the Care team (docs/decisions/0131-care-people.md). Admin and the managers reach Care too, but a
 * client's first chat is not given to them.
 */
export const CARE_ROLES: readonly BuiltInRole[] = ["care_agent", "care_manager"];

/**
 * The built-in roles whose work is following up leads: with the business's own roles that reach Growth at Act, given
 * nationally, the Growth team (docs/decisions/0413-leads-for-growth.md). Admin reaches Growth too, but no lead is given
 * to them.
 */
export const GROWTH_ROLES: readonly BuiltInRole[] = ["growth"];

/** The built-in roles given only at one kind of place, as the design's table has them; any other at any place. */
export const ROLE_PLACES: Readonly<Partial<Record<BuiltInRole, Place["geography"]>>> = {
  city_manager: "city",
  zone_manager: "zone",
  admin: "national",
};

/** The areas that hold no place of their own: a role reaches them only where it is given nationally. */
const PLACELESS_AREAS: readonly Area[] = ["reports", "settings_system"];

const reaches = (held: Level | undefined, needed: Level): boolean =>
  held !== undefined && LEVELS.indexOf(held) >= LEVELS.indexOf(needed);

/**
 * Whether a role's work is following up leads: it reaches Growth at Act, and Clients & Care to view alone, as the
 * business's own roles may too. One that works in Clients & Care as well sees clients by it.
 */
export const followsLeads = (levels: RoleLevels): boolean =>
  reaches(levels.growth, "act") && !reaches(levels.clients_care, "act");

/**
 * Whether a person's roles let them work in an area, at a level, over a place: any one of them is enough. "anywhere"
 * asks only whether some role reaches the area at that level, for a route that then keeps to the person's own places.
 */
export function rolesAllow(
  roles: readonly HeldRole[],
  { area, level, where, zoneOf }: { area: Area; level: Level; where: Place | "anywhere"; zoneOf: ZoneOfCity },
): boolean {
  const placeless = PLACELESS_AREAS.includes(area);
  return roles.some(
    (role) =>
      reaches(role.levels[area], level) &&
      (!placeless || role.place.geography === "national") &&
      (where === "anywhere" || takesIn(role.place, where, zoneOf)),
  );
}
