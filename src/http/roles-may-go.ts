// Whether a member of staff may lose every role they hold, as taking them off the Staff list or switching them off does
// (docs/decisions/0335-roles.md): the editor's Admin MANAGE reaches each role's place, and an active person still holds
// Admin nationally after.

import type { Context } from "hono";
import { readRolesBook, type StaffRole } from "../domain/ops/roles.ts";
import type { StaffBook } from "../domain/ops/staff.ts";
import type { CallerAccess } from "../policy/access.ts";
import { leavesNoNationalAdminRole, mayGiveRole } from "../policy/role-edits.ts";
import { teamCaller } from "../policy/decide.ts";
import type { AppEnv } from "./context.ts";
import { goesAhead } from "./staff-access.ts";

/** "go" with the roles they hold, or why not: beyond the editor's reach, or the last Admin held nationally. */
export async function rolesMayGo(
  c: Context<AppEnv>,
  access: CallerAccess,
  staff: StaffBook,
  email: string,
): Promise<
  | { readonly verdict: "go"; readonly roles: readonly StaffRole[] }
  | { readonly verdict: "not_permitted" | "last_admin" }
> {
  const held = (await readRolesBook(c.env.DB)).held;
  const theirs = held.filter((each) => each.email === email);
  const reached = theirs.every((each) => mayGiveRole(teamCaller(access), each.place, staff.zoneOf));
  if (!goesAhead(c, access, reached, "admin:manage:places")) return { verdict: "not_permitted" };
  const active = new Set(staff.people.filter((person) => person.active).map((person) => person.email));
  if (leavesNoNationalAdminRole(held, theirs, active)) return { verdict: "last_admin" };
  return { verdict: "go", roles: theirs };
}
