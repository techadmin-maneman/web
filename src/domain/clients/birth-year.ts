// The year a person was born (docs/decisions/0421-one-profile-one-timeline.md), set on their page or by the technician at
// their demo. Whether it may be one is src/policy/birth-year.ts's to say.

import { auditStatementWhen, type AuditEntry, type Written } from "../platform/audit.ts";

interface BirthYear extends Written, Pick<AuditEntry, "surface"> {
  readonly personId: string;
  /** Null to take it off. */
  readonly year: number | null;
}

/** The year set, for a batch of the caller's; audited without it, and only where it is another than theirs. */
export function birthYearStatements(
  db: D1Database,
  { personId, year, surface, actor, requestId, now }: BirthYear,
): D1PreparedStatement[] {
  const changes = (person: number, given: number): string =>
    `EXISTS (SELECT 1 FROM people p WHERE p.id = ?${String(person)} AND p.erased_at IS NULL
       AND p.birth_year IS NOT ?${String(given)})`;
  const subject = { kind: "person", id: personId };
  return [
    auditStatementWhen(db, { surface, actor, action: "client.birth_year", subject, requestId }, now, {
      sql: changes(10, 11),
      binds: [personId, year],
    }),
    db.prepare(`UPDATE people SET birth_year = ?2 WHERE id = ?1 AND ${changes(1, 2)}`).bind(personId, year),
  ];
}

export async function birthYearOf(db: D1Database, personId: string): Promise<number | null> {
  const row = await db
    .prepare("SELECT birth_year FROM people WHERE id = ?1")
    .bind(personId)
    .first<{ birth_year: number | null }>();
  return row?.birth_year ?? null;
}
