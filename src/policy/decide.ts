// What decides a call: the roles the caller holds, by area. A need names its area (./console-routes.ts). Service tokens
// keep their own list, reading what anyone may read, nationally.

import {
  citiesIn,
  EVERYWHERE,
  NATIONAL,
  NOWHERE,
  type CallerAccess,
  type Department,
  type PlacesReached,
} from "./access.ts";
import { AREAS, type Area } from "./areas.ts";
import { routeNeed, ROUTES, SIGNED_IN, type RouteNeed } from "./console-routes.ts";
import { followsLeads, rolesAllow, type HeldRole } from "./roles.ts";
import { forALead, inOwnPlaces } from "./route-need.ts";

/** The areas a need is asked in; a need that names none is met by no role. */
function areasOf(need: RouteNeed): readonly Area[] {
  return typeof need.area === "string" ? [need.area] : need.area;
}

/** Whether the roles reach a need, over any place where it keeps to the caller's own, nationally where not. */
function rolesMeet(access: CallerAccess, roles: readonly HeldRole[], need: RouteNeed): boolean {
  const { caller, zoneOf } = access;
  if (caller.kind === "service") return caller.allowed && need.level === "view";
  if (!caller.active) return false;
  const where = need.ownPlaces === true ? "anywhere" : NATIONAL;
  return areasOf(need).some((area) => rolesAllow(roles, { area, level: need.level, where, zoneOf }));
}

/** Whether the caller's roles reach a need. */
export function meetsNeed(access: CallerAccess, need: RouteNeed): boolean {
  return rolesMeet(access, access.roles, need);
}

/**
 * Where the caller may do a need's work: everywhere where they reach it nationally, else the cities of the places
 * their roles are given. Everywhere while the Staff list is not enforced, since nothing is narrowed then.
 */
export function reached(access: CallerAccess, need: RouteNeed): PlacesReached {
  const { caller, zoneOf, roles } = access;
  if (!access.enforced || rolesMeet(access, roles, { ...need, ownPlaces: undefined })) return EVERYWHERE;
  if (caller.kind === "service" || !caller.active) return NOWHERE;
  const reaching = roles.filter((role) =>
    areasOf(need).some((area) => rolesAllow([role], { area, level: need.level, where: "anywhere", zoneOf })),
  );
  return { kind: "cities", cities: new Set(reaching.flatMap((role) => citiesIn(role.place, zoneOf))) };
}

/**
 * Where a lead's page tells the caller which client the lead may be: by a role that views Clients & Care for more than
 * following up leads (docs/decisions/0419-a-number-not-checked.md).
 */
export function seesClients(access: CallerAccess): PlacesReached {
  const roles = access.roles.filter((role) => !followsLeads(role.levels));
  return reached({ ...access, roles }, inOwnPlaces("clients_care", "view"));
}

/** Every place the caller reaches anything at View: the cities the console offers them to narrow to. */
export function seen(access: CallerAccess): PlacesReached {
  return reached(access, { level: "view", area: AREAS });
}

/** A department's work as areas, for a record that still names a department, as a task made on the board does. */
export const DEPARTMENT_AREAS: Readonly<Record<Department, readonly Area[]>> = {
  operations: ["dispatch", "supply_chain"],
  customer_care: ["clients_care"],
  finance: ["money"],
  growth: ["growth"],
  admin: AREAS.filter((area) => area.startsWith("settings_")),
};

/** The routes the caller's calls go ahead on, as "GET /api/tasks": every one while the list is not enforced. */
export function routesOpen(access: CallerAccess): string[] {
  return ROUTES.filter((route) => {
    const need = routeNeed(route);
    return !access.enforced || need === SIGNED_IN || (need !== undefined && meetsNeed(access, need));
  });
}

/**
 * The routes the caller's calls go ahead on for a client still a lead, beside those of routesOpen: what Growth do for
 * one they follow up (docs/decisions/0413-leads-for-growth.md).
 */
export function routesOpenForLeads(access: CallerAccess): string[] {
  return ROUTES.filter((route) => {
    const need = routeNeed(route);
    if (need === undefined || need === SIGNED_IN || need.leadsToo !== true) return false;
    return access.enforced && !meetsNeed(access, need) && meetsNeed(access, forALead(need));
  });
}

/**
 * Whether the caller runs access, whether or not the list is enforced: a person holding Settings · Team MANAGE given
 * nationally, which among the built-in roles only Admin holds.
 */
export function runsAccess(access: CallerAccess): boolean {
  const { caller, zoneOf, roles } = access;
  return (
    caller.kind === "person" &&
    caller.active &&
    rolesAllow(roles, { area: "settings_team", level: "manage", where: NATIONAL, zoneOf })
  );
}
