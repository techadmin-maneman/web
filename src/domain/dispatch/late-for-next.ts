// A visit whose technician added an add-on on the day that may run into their next visit (docs/decisions/0430-add-ons.md):
// the add-on is still added, and ops hear of it on Tasks, the task naming the next visit, its client and its time, so
// they can tell that client. It goes once the visit under way closes, the add-on is taken off, or the next visit begins.

import { statusIn, VISIT_LIVE, VISIT_NOT_BEGUN } from "../../config/statuses.ts";
import { VISIT_UNDER_WAY } from "../booking/add-ons-on-the-day.ts";

/**
 * The Tasks board's next visits an add-on may make late: one task for each, by the next visit, waiting from the first
 * add-on added late. `minutes` is how far the visit under way now runs past the next one's start, before any drive.
 * `?1` is the start of today, `?2` the start of tomorrow.
 */
export const LATE_FOR_NEXT_VISIT = `SELECT 'late_for_next_visit' AS "group", n.id AS id, pe.id AS person_id,
         pe.name AS person_name, n.window_start AS detail,
         json_object('kind', n.type, 'starts_at', n.window_start, 'technician', COALESCE(t.name, ''),
           'minutes', MAX(0, CAST(ROUND((julianday(MAX(a.window_end)) - julianday(n.window_start)) * 1440) AS INTEGER)))
           AS facts,
         MIN(d.added_at) AS since, NULL AS due_by, '' AS episode
    FROM appointment_add_ons d INDEXED BY appointment_add_ons_late
    JOIN appointments a ON a.id = d.appointment_id
    JOIN appointments n ON n.id = (
      SELECT x.id FROM appointments x
       WHERE x.technician_id = a.technician_id AND x.id <> a.id AND x.deleted_at IS NULL
         AND ${statusIn("x.status", VISIT_LIVE)} AND ${statusIn("x.status", VISIT_NOT_BEGUN)}
         AND x.window_start >= a.window_start AND x.window_start < ?2
       ORDER BY x.window_start LIMIT 1)
    LEFT JOIN people pe ON pe.id = n.person_id AND pe.erased_at IS NULL
    LEFT JOIN technicians t ON t.id = a.technician_id
   WHERE d.late = 1 AND d.removed_at IS NULL AND d.added_from = 'visit' AND a.window_start >= ?1
     AND ${VISIT_UNDER_WAY}
   GROUP BY n.id`;
