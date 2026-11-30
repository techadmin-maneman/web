// Who may change the Staff list and the roles on it (docs/decisions/0335-roles.md), by Settings · Team: seeing someone
// asks View over a place they hold a role, giving or taking a role asks MANAGE over its place, the business's own roles
// are made by whoever runs access, and nobody takes the last Admin role held nationally.

import type { CallerAccess, Place } from "./access.ts";
import { runsAccess } from "./decide.ts";
import { rolesAllow } from "./roles.ts";

/** Whether the caller's Settings · Team reaches a place at a level; "anywhere" asks whether it reaches any place. */
export function teamReaches(access: CallerAccess, level: "view" | "manage", where: Place | "anywhere"): boolean {
  const { caller, zoneOf, roles } = access;
  return (
    caller.kind === "person" && caller.active && rolesAllow(roles, { area: "settings_team", level, where, zoneOf })
  );
}

/** Whether an editor may give a role at a place, or take one held there: a person with Team MANAGE over it. */
export const mayGiveRole = (access: CallerAccess, place: Place): boolean => teamReaches(access, "manage", place);

/** Whether an editor may add, change or delete the business's own roles: whoever runs access. */
export const mayShapeRoles = (access: CallerAccess): boolean => runsAccess(access);

/**
 * Whether a viewer sees a member of staff: one holding a role at a place the viewer's Team View reaches, or, holding
 * none yet, wherever the viewer's Team View reaches anything.
 */
export function maySeeMember(access: CallerAccess, places: readonly Place[]): boolean {
  if (places.length === 0) return teamReaches(access, "view", "anywhere");
  return places.some((place) => teamReaches(access, "view", place));
}

/** A role held, as the last-Admin rule reads it. */
interface Holding {
  readonly id: number;
  readonly email: string;
  readonly role: string;
  readonly place: Place;
}

const nationalAdmin = (held: Holding, active: ReadonlySet<string>): boolean =>
  held.role === "admin" && held.place.geography === "national" && active.has(held.email);

/**
 * Whether taking these roles leaves nobody active holding Admin nationally, when somebody does now. Roles given from
 * nothing, as a new list's, may be built up freely.
 */
export function leavesNoNationalAdminRole(
  held: readonly Holding[],
  taking: readonly Holding[],
  active: ReadonlySet<string>,
): boolean {
  const taken = new Set(taking.map((each) => each.id));
  const before = held.some((each) => nationalAdmin(each, active));
  const after = held.some((each) => !taken.has(each.id) && nationalAdmin(each, active));
  return before && !after;
}
