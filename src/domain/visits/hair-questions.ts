// The questions a client is asked before a consultation, a consultation and fit or a first fit, where we do not have the
// answers (docs/decisions/0384-the-questions-before-a-visit.md): their hair loss stage, the remedies they have tried, and
// their skin conditions and allergies. They are asked from the reminder hour the evening before until the visit's start.
// What is left to ask, and the answers, are src/domain/clients/hair-profiles.ts's.

import { statusIn, VISIT_NOT_BEGUN } from "../../config/statuses.ts";
import { addDays, indiaDate, indiaInstant } from "../../lib/india-time.ts";
import type { HairQuestions } from "../../policy/hair-profile.ts";
import { reminderHourCame, type ReminderHours } from "../cities/city-rules.ts";
import { hairQuestionsFor } from "../clients/hair-profiles.ts";

/** In SQL, whether the visit is one the questions are asked before: the visits a profile is taken at. */
export const isAskedBefore = (visit: string): string =>
  `(${visit}.type IN ('consultation', 'first_fit') OR ${visit}.one_visit IS NOT NULL)`;

/** What the app asks the client now; null for nothing: no such visit is near, or we have the answers. */
export async function hairQuestionsNow(
  db: D1Database,
  personId: string,
  now: Date,
  hours: ReminderHours,
): Promise<HairQuestions | null> {
  const tomorrow = addDays(indiaDate(now), 1);
  const evening = reminderHourCame("a.service_city", 5, hours, now);
  const near = await db
    .prepare(
      `SELECT 1 FROM appointments a
       WHERE a.person_id = ?1 AND a.window_start > ?2 AND a.deleted_at IS NULL
         AND ${statusIn("a.status", VISIT_NOT_BEGUN)} AND ${isAskedBefore("a")}
         AND (a.window_start < ?3 ${evening === null ? "" : `OR (a.window_start < ?4 AND ${evening.sql})`})
       LIMIT 1`,
    )
    .bind(
      personId,
      now.toISOString(),
      indiaInstant(tomorrow, "00:00").toISOString(),
      ...(evening === null ? [] : [indiaInstant(addDays(tomorrow, 1), "00:00").toISOString(), ...evening.values]),
    )
    .first();
  return near === null ? null : hairQuestionsFor(db, personId);
}
