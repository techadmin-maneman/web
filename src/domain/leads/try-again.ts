// The leads lost until today (docs/decisions/0413-leads-for-growth.md): each is open again on the day staff named, to be
// contacted from Care's opening, with why it was lost beside its follow-up.

import { indiaDate, indiaInstant } from "../../lib/india-time.ts";
import { clockOf, type CareHours } from "../../policy/care-hours.ts";
import { tryAgainStatements } from "./lead-contacts.ts";

/** How many one run opens. */
const OPENED_PER_RUN = 50;

export async function tryLostAgain(db: D1Database, { now, hours }: { now: Date; hours: CareHours }): Promise<number> {
  const today = indiaDate(now);
  const { results } = await db
    .prepare(
      `SELECT person_id, lost_try_on FROM person_attribution INDEXED BY person_attribution_to_try
       WHERE lost_try_on IS NOT NULL AND lost_try_on <= ?1 ORDER BY lost_try_on LIMIT ?2`,
    )
    .bind(today, OPENED_PER_RUN)
    .all<{ person_id: string; lost_try_on: string }>();
  if (results.length === 0) return 0;
  const written = await db.batch(
    results.flatMap(({ person_id: personId, lost_try_on: day }) =>
      tryAgainStatements(db, { personId, at: indiaInstant(day, clockOf(hours.opens)).toISOString(), today }, now),
    ),
  );
  // Each lead's second statement opens it, and answers with it: what a trigger writes beside it is no lead.
  return written.reduce((opened, { results: leads }, index) => (index % 2 === 1 ? opened + leads.length : opened), 0);
}
