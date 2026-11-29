// Who may change roles (docs/decisions/0335-roles.md), as the Staff page's rules have it while grants decide
// (./access.ts): giving or taking a role asks Admin MANAGE over its place, the business's own roles are a national
// Admin's to make, and nobody takes the last Admin role held nationally.

import { can, mayRunAccess, type Caller, type Place, type ZoneOfCity } from "./access.ts";

/** Whether an editor may give a role at a place, or take one held there: a person with Admin MANAGE over it. */
export const mayGiveRole = (editor: Caller, place: Place, zoneOf: ZoneOfCity): boolean =>
  editor.kind === "person" && can({ caller: editor, department: "admin", level: "manage", where: place, zoneOf });

/** Whether an editor may add, change or delete the business's own roles: a national Admin, as access is run. */
export const mayShapeRoles = (editor: Caller): boolean => mayRunAccess(editor);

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
