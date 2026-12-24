// The mobile on a member of staff's record, which a message or a call is tried on before clients get it
// (docs/decisions/0442-new-wording-goes-to-whatsapp.md). A client's is refused as it is saved, and again as a test
// goes, since whoever holds it may have become a client since.

import { personOfNumberSql } from "../../lib/second-numbers.ts";
import { auditStatementWhen, opsEntry, type Written } from "../platform/audit.ts";

/** Keeps the mobile, or takes it off where null, audited without it; false where it is a client's, and nothing is kept. */
export async function saveStaffMobile(
  db: D1Database,
  given: Written & { readonly email: string; readonly mobileE164: string | null },
): Promise<boolean> {
  const { email, mobileE164, now } = given;
  const entry = opsEntry(given, "staff.mobile", { kind: "staff", id: email }, { kept: mobileE164 !== null });
  const [saved] = await db.batch([
    db
      .prepare(`UPDATE staff SET mobile_e164 = ?2 WHERE email = ?1 AND ${personOfNumberSql("?2")} IS NULL`)
      .bind(email, mobileE164),
    auditStatementWhen(db, entry, now, {
      sql: `${personOfNumberSql("?10")} IS NULL AND EXISTS (SELECT 1 FROM staff WHERE email = ?11)`,
      binds: [mobileE164, email],
    }),
  ]);
  return saved?.meta.changes === 1;
}

const HAS_MOBILE = "active = 1 AND mobile_e164 IS NOT NULL";

/** Who a test may go to, by their e-mail: everyone let in who has a mobile. */
export async function testers(db: D1Database): Promise<string[]> {
  const { results } = await db
    .prepare(`SELECT email FROM staff WHERE ${HAS_MOBILE} ORDER BY email`)
    .all<{ email: string }>();
  return results.map((row) => row.email);
}

/** The mobile a test to this member of staff goes to; "nobody" where they have none, "client" where it is one's by now. */
export async function testMobileOf(
  db: D1Database,
  email: string,
): Promise<{ readonly mobileE164: string } | "nobody" | "client"> {
  const row = await db
    .prepare(
      `SELECT mobile_e164, ${personOfNumberSql("staff.mobile_e164")} AS client FROM staff
       WHERE email = ?1 AND ${HAS_MOBILE}`,
    )
    .bind(email)
    .first<{ mobile_e164: string; client: string | null }>();
  if (row === null) return "nobody";
  return row.client === null ? { mobileE164: row.mobile_e164 } : "client";
}
