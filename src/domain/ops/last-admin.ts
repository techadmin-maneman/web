// The last national Admin, kept in the write itself (docs/decisions/0337-the-switch.md). Two admins taking each
// other's Admin at once could both pass a check read before either wrote, so a change that may take a person's Admin
// is written only while it leaves an active person holding Admin nationally: a test the change itself cannot alter,
// true or false for every statement of its batch alike.

/** That the person at `who` holds the Admin role, given nationally. */
const holdsAdmin = (who: string): string =>
  `EXISTS (SELECT 1 FROM staff_roles held WHERE held.email = ${who} AND held.role = 'admin' AND held.geography = 'national')`;

/**
 * That Admin stays held over `param`'s change: they are not an active national Admin now, which also holds once the
 * change has gone through, or another active person is.
 */
const adminKept = (param: string): string =>
  `(NOT EXISTS (SELECT 1 FROM staff own WHERE own.email = ${param} AND own.active = 1 AND ${holdsAdmin("own.email")})
    OR EXISTS (SELECT 1 FROM staff other WHERE other.active = 1 AND other.email <> ${param} AND ${holdsAdmin("other.email")}))`;

/** The test a batch's statements carry, over `param`: Admin stays held where `guarded`; true where not. */
export const guardOf = (param: string, guarded: boolean): string => (guarded ? adminKept(param) : "1 = 1");

/** Whether a guarded batch went through, from the test it ends with: `SELECT (guard) AS kept`. */
export const wentThrough = (results: readonly D1Result[]): boolean =>
  (results.at(-1)?.results[0] as { kept?: number } | undefined)?.kept === 1;
