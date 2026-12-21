// A client's own days from one service visit to the next (docs/decisions/0428-a-clients-own-service-interval.md), set
// on their page or by the technician at a service visit's close. Whether they may be those days is
// src/policy/packages.ts's to say (`SERVICE_EVERY_DAYS`).

import { SERVICE_EVERY_DAYS, serviceEveryMost } from "../../policy/packages.ts";
import { everyDaysSql } from "../booking/packages.ts";
import { auditStatementWhen, type AuditEntry, type Written } from "../platform/audit.ts";

interface ServiceInterval extends Written, Pick<AuditEntry, "surface"> {
  readonly personId: string;
  /** Null to follow their package again. */
  readonly days: number | null;
  /** When it was first said, sent again now: a change to their days audited since stands. Null for one said now. */
  readonly saidAt?: string | null;
}

/** The days set, for a batch of the caller's; audited with them, and only where they are other than theirs. */
export function serviceIntervalStatements(
  db: D1Database,
  { personId, days, surface, actor, requestId, now, saidAt = null }: ServiceInterval,
): D1PreparedStatement[] {
  // The entry just before the write in this batch is its own, so the write looks past it.
  const changes = (person: number, given: number, said: number): string =>
    `EXISTS (SELECT 1 FROM people p WHERE p.id = ?${String(person)} AND p.erased_at IS NULL
       AND p.service_every_days IS NOT ?${String(given)})
     AND NOT EXISTS (SELECT 1 FROM audit_log since WHERE since.subject_kind = 'person'
       AND since.subject_id = ?${String(person)} AND since.at >= ?${String(said)}
       AND since.action = 'client.service_every' AND since.request_id IS NOT ?${String(said + 1)})`;
  const subject = { kind: "person", id: personId };
  return [
    auditStatementWhen(
      db,
      { surface, actor, action: "client.service_every", subject, requestId, detail: { days } },
      now,
      { sql: changes(10, 11, 12), binds: [personId, days, saidAt, requestId] },
    ),
    db
      .prepare(`UPDATE people SET service_every_days = ?2 WHERE id = ?1 AND ${changes(1, 2, 3)}`)
      .bind(personId, days, saidAt, requestId),
  ];
}

/** Their own days, null to follow their package, their package's days, and the most their own may be. */
export interface ServiceIntervalOf {
  readonly own: number | null;
  readonly package: number;
  readonly most: number;
}

/** `horizon`: how far ahead clients may book (src/policy/next-visit.ts), which their own days never pass. */
export async function serviceIntervalOf(db: D1Database, personId: string, horizon: number): Promise<ServiceIntervalOf> {
  const row = await db
    .prepare(
      `SELECT p.service_every_days AS own, ${everyDaysSql("p.package", "NULL")} AS package FROM people p WHERE p.id = ?1`,
    )
    .bind(personId)
    .first<{ own: number | null; package: number }>();
  return {
    own: row?.own ?? null,
    package: row?.package ?? SERVICE_EVERY_DAYS.start,
    most: serviceEveryMost(horizon),
  };
}
