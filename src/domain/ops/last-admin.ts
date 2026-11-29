// The last national Admin, kept in the write itself (docs/decisions/0337-the-switch.md). Two admins taking each
// other's Admin at once could both pass a check read before either wrote, so a change that takes a person's Admin is
// written only while another active person holds Admin nationally: a test the change itself cannot alter, true or
// false for every statement of its batch alike.

/** Which Admin counts: a national Admin role once roles decide, a national Admin MANAGE grant until then. */
export type AdminBy = "roles" | "grants";

/** That an active person other than the one at `param` holds Admin nationally. */
export function anotherAdmin(param: string, by: AdminBy): string {
  const held =
    by === "roles"
      ? "SELECT 1 FROM staff_roles held WHERE held.email = other.email AND held.role = 'admin' AND held.geography = 'national'"
      : `SELECT 1 FROM staff_grants held WHERE held.email = other.email AND held.department = 'admin'
           AND held.level = 'manage' AND held.geography = 'national'`;
  return `EXISTS (SELECT 1 FROM staff other WHERE other.active = 1 AND other.email <> ${param} AND EXISTS (${held}))`;
}

/** The test a guarded batch's statements carry, over `param`: another holds each Admin taken; true where none is. */
export const guardOf = (param: string, by: readonly AdminBy[]): string =>
  by.length === 0 ? "1 = 1" : by.map((each) => anotherAdmin(param, each)).join(" AND ");

/** Whether a guarded batch went through, from the test it ends with: `SELECT (guard) AS kept`. */
export const wentThrough = (results: readonly D1Result[]): boolean =>
  (results.at(-1)?.results[0] as { kept?: number } | undefined)?.kept === 1;
