// What decides a call: the caller's grants, by department, until access switches to roles; then the roles they hold,
// by area (docs/decisions/0337-the-switch.md). A need names both (./console-routes.ts): its department for grants, its
// area for roles. Service tokens keep their own list under either, reading what anyone may read, nationally.

import {
  citiesIn,
  EVERYWHERE,
  mayRunAccess,
  NATIONAL,
  NOWHERE,
  placesReached,
  placesSeen,
  type Caller,
  type CallerAccess,
  type Department,
  type Grant,
  type PlacesReached,
} from "./access.ts";
import { AREAS, type Area } from "./areas.ts";
import {
  callerMeetsNeed,
  OWN_DEPARTMENTS,
  routeNeed,
  ROUTES,
  routesOpenTo,
  SIGNED_IN,
  type RouteNeed,
} from "./console-routes.ts";
import { rolesAllow, type HeldRole } from "./roles.ts";

/** The areas a need is asked in under roles; a need that names none is met by no role. */
function areasOf(need: RouteNeed): readonly Area[] {
  if (need.area === undefined) return [];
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

/** Whether the caller reaches a need: by their grants, or, once roles decide, by their roles. */
export function meetsNeed(access: CallerAccess, need: RouteNeed): boolean {
  return access.roles === undefined
    ? callerMeetsNeed(access.caller, need, access.zoneOf)
    : rolesMeet(access, access.roles, need);
}

/**
 * Where the caller may do a need's work: everywhere where they reach it nationally, else the cities of the places
 * their grants or roles name. Everywhere while the Staff list is not enforced, since nothing is narrowed then.
 */
export function reached(access: CallerAccess, need: RouteNeed): PlacesReached {
  if (access.roles === undefined) {
    if (need.department === OWN_DEPARTMENTS) throw new Error("only a need of one department reaches places");
    return placesReached(access, need.department, need.level);
  }
  const { caller, zoneOf, roles } = access;
  if (!access.enforced || rolesMeet(access, roles, { ...need, ownPlaces: undefined })) return EVERYWHERE;
  if (caller.kind === "service" || !caller.active) return NOWHERE;
  const reaching = roles.filter((role) =>
    areasOf(need).some((area) => rolesAllow([role], { area, level: need.level, where: "anywhere", zoneOf })),
  );
  return { kind: "cities", cities: new Set(reaching.flatMap((role) => citiesIn(role.place, zoneOf))) };
}

/** Every place the caller reaches anything at View: the cities the console offers them to narrow to. */
export function seen(access: CallerAccess): PlacesReached {
  if (access.roles === undefined) return placesSeen(access);
  return reached(access, { department: "admin", level: "view", area: AREAS });
}

/** A department's work as areas, for a record that still names a department, as a task made on the board does. */
export const DEPARTMENT_AREAS: Readonly<Record<Department, readonly Area[]>> = {
  operations: ["dispatch", "supply_chain"],
  customer_care: ["clients_care"],
  finance: ["money"],
  growth: ["growth"],
  admin: AREAS.filter((area) => area.startsWith("settings_")),
};

/**
 * The caller as the Staff list's own rules read them (./access.ts, ./role-edits.ts): by their grants, or, under roles,
 * with Settings · Team at each place a role gives it standing for Admin there. Who may see, change and run the list
 * then reads the same under either.
 */
export function teamCaller(access: CallerAccess): Caller {
  const { caller, roles } = access;
  if (roles === undefined || caller.kind === "service") return caller;
  const grants = roles.flatMap((role): Grant[] => {
    const level = role.levels.settings_team;
    return level === undefined ? [] : [{ department: "admin", level, place: role.place }];
  });
  return { ...caller, grants };
}

/** The routes the caller's calls go ahead on, as "GET /api/tasks": every one while the list is not enforced. */
export function routesOpen(access: CallerAccess): string[] {
  if (access.roles === undefined) return routesOpenTo(access.caller, access.enforced, access.zoneOf);
  return ROUTES.filter((route) => {
    const need = routeNeed(route);
    return !access.enforced || need === SIGNED_IN || (need !== undefined && meetsNeed(access, need));
  });
}

/**
 * Whether the caller runs access, whether or not the list is enforced: a person with Admin MANAGE nationally under
 * grants, or, under roles, with Settings · Team MANAGE given nationally.
 */
export function runsAccess(access: CallerAccess): boolean {
  if (access.roles === undefined) return mayRunAccess(access.caller);
  const { caller, zoneOf, roles } = access;
  return (
    caller.kind === "person" &&
    caller.active &&
    rolesAllow(roles, { area: "settings_team", level: "manage", where: NATIONAL, zoneOf })
  );
}
