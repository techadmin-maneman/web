// A visit whose technician added an add-on on the day that may run into their next visit (docs/decisions/0431-add-ons.md):
// the add-on is still added, and ops hear of it on Tasks, the task naming the next visit, its client and its time, so
// they can tell that client. It goes once the visit under way closes, the add-on is taken off, the next visit begins, or
// a call with that client is logged as dealing with it.

import { statusIn, VISIT_LIVE, VISIT_NOT_BEGUN } from "../../config/statuses.ts";
import { addDays, indiaDate, indiaInstant } from "../../lib/india-time.ts";
import { VISIT_UNDER_WAY } from "../booking/add-ons-on-the-day.ts";

/**
 * The technician's next visit not begun after the visit `a`, today: from its start to before ?2, the start of tomorrow.
 */
const NEXT_VISIT = `SELECT x.id FROM appointments x
       WHERE x.technician_id = a.technician_id AND x.id <> a.id AND x.deleted_at IS NULL
         AND ${statusIn("x.status", VISIT_LIVE)} AND ${statusIn("x.status", VISIT_NOT_BEGUN)}
         AND x.window_start >= a.window_start AND x.window_start < ?2
       ORDER BY x.window_start LIMIT 1`;

/**
 * The Tasks board's next visits an add-on may make late: one task for each, by the next visit, waiting from the first
 * add-on added late. `minutes` is how far the visit under way now runs past the next one's start, before any drive.
 * `?1` is the start of today, `?2` the start of tomorrow.
 */
export const LATE_FOR_NEXT_VISIT = `SELECT 'late_for_next_visit' AS "group", n.id AS id, n.person_id AS person_id,
         pe.name AS person_name, n.window_start AS detail,
         json_object('kind', n.type, 'starts_at', n.window_start, 'technician', COALESCE(t.name, ''),
           'minutes', MAX(0, CAST(ROUND((julianday(MAX(a.window_end)) - julianday(n.window_start)) * 1440) AS INTEGER)))
           AS facts,
         MIN(d.added_at) AS since, NULL AS due_by, '' AS episode
    FROM appointment_add_ons d INDEXED BY appointment_add_ons_late
    JOIN appointments a ON a.id = d.appointment_id
    JOIN appointments n ON n.id = (${NEXT_VISIT})
    LEFT JOIN people pe ON pe.id = n.person_id AND pe.erased_at IS NULL
    LEFT JOIN technicians t ON t.id = a.technician_id
   WHERE d.late = 1 AND d.removed_at IS NULL AND d.added_from = 'visit' AND a.window_start >= ?1
     AND ${VISIT_UNDER_WAY}
     AND NOT EXISTS (SELECT 1 FROM task_closures k
       WHERE k.task_group = 'late_for_next_visit' AND k.subject_id = n.id AND k.closed_at >= d.added_at)
   GROUP BY n.id`;

/**
 * The client whose next visit an add-on added late at the visit under way may make late: whose task it is, and whose
 * board the action that clears it reads (docs/decisions/0434-task-exits.md). Null where it makes no visit late.
 */
export async function clientMadeLate(db: D1Database, visitId: string, now: Date): Promise<string | null> {
  const today = indiaDate(now);
  return db
    .prepare(
      `SELECT n.person_id FROM appointments a
         JOIN appointments n ON n.id = (${NEXT_VISIT})
        WHERE a.id = ?1 AND a.window_start >= ?3 AND ${VISIT_UNDER_WAY}
          AND EXISTS (SELECT 1 FROM appointment_add_ons d INDEXED BY appointment_add_ons_late
                       WHERE d.appointment_id = a.id AND d.late = 1 AND d.removed_at IS NULL AND d.added_from = 'visit')`,
    )
    .bind(visitId, indiaInstant(addDays(today, 1), "00:00").toISOString(), indiaInstant(today, "00:00").toISOString())
    .first<string>("person_id");
}
