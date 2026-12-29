// Who was told on a call that WhatsApp will confirm, and has nothing booked or moved (docs/decisions/0476-a-visit-moved-on-a-call.md),
// as Customer Care's tasks: read from what each said yes to (./late-yeses.ts) and what they have. A stop does not clear one, as
// they wait at home for what they were told.

import { statusIn, VISIT_LIVE } from "../../config/statuses.ts";
import { askedNotSql } from "../../lib/asked-not.ts";
import { whoCalledSql } from "../../lib/second-numbers.ts";
import { paidNotBooked } from "../booking/hold-stages.ts";
import { mayBeCalledSql } from "../messages/call-stops.ts";
import { reachedSinceSql } from "../messages/calls-that-hold.ts";

/** How long the work may still go on after the answer, and a call to us unsettled, before it is Care's. */
const STILL_AT_WORK = "-5 minutes";
const UNSETTLED = "-1 hour";

const before = (now: string, ago: string): string => `strftime('%Y-%m-%dT%H:%M:%fZ', ${now}, '${ago}')`;

/** Whose the yes `y` is: its call's person, else, of a call to us still not settled an hour on, whoever called. */
const WHOSE = `COALESCE(c.person_id, IIF(h.settled_at IS NULL AND y.asked_at <= ${before("?1", UNSETTLED)}, ${whoCalledSql("h")}, NULL))`;

/**
 * Each yes with its person, the last of each person's as `nth` 1. One that lapsed a week ago is read no more: the night after
 * it did kept that (../ops/task-spans.ts).
 */
const SAID_BY = `SELECT said.*, ROW_NUMBER() OVER (PARTITION BY person_id ORDER BY asked_at DESC, call_id DESC) AS nth
    FROM (SELECT y.*, ${WHOSE} AS person_id FROM late_yeses y LEFT JOIN calls c ON c.id = y.call_id
        LEFT JOIN calls_to_us h ON h.id = y.call_id
       WHERE y.asked_at <= ${before("?1", STILL_AT_WORK)} AND y.asked_at >= ${before("?2", "-7 days")}) said
   WHERE person_id IS NOT NULL`;

/** Whether they have what they said yes to in `y`, whoever did it: a visit at that time, or a hold of the call's on its way there. */
const HAVE_IT = `(EXISTS (SELECT 1 FROM appointments a WHERE a.person_id = y.person_id AND a.window_start = y.starts_at
        AND a.deleted_at IS NULL AND a.status <> 'cancelled')
      OR EXISTS (SELECT 1 FROM slot_holds h WHERE h.call_id = y.call_id AND h.starts_at = y.starts_at AND ${paidNotBooked("h")}))`;

/**
 * Whether anything of theirs was booked, moved or called off since `y` was said: a booking or a move by when it was asked for,
 * which its hold was confirmed at, however late it lands. The evening's re-plan moves no start, so it is none.
 */
const SINCE = `(EXISTS (SELECT 1 FROM slot_holds h WHERE h.person_id = y.person_id AND h.confirmed_at > y.asked_at
        AND (h.state = 'booked' OR h.call_id = y.call_id AND ${paidNotBooked("h")}))
      OR EXISTS (SELECT 1 FROM visit_changes v WHERE v.person_id = y.person_id AND v.kind = 'cancelled' AND v.created_at > y.asked_at)
      OR EXISTS (SELECT 1 FROM appointments a JOIN dispatch_moves d ON d.appointment_id = a.id
        WHERE a.person_id = y.person_id AND d.created_at > y.asked_at AND d.was_start <> d.now_start))`;

/** Whether what `y` was told of is right since: they have it, or something else of theirs was made of it. */
export const PUT_RIGHT = `(${HAVE_IT} OR ${SINCE})`;

const LIVE = `a.deleted_at IS NULL AND ${statusIn("a.status", VISIT_LIVE)}`;
const AHEAD = `FROM appointments a WHERE a.person_id = y.person_id AND ${LIVE} AND a.window_start > ?1`;
/** The visit a move was of: the one read as they asked, else the one they have to come. */
const VISIT = `COALESCE((SELECT a.id FROM appointments a WHERE a.id = y.visit_id AND a.person_id = y.person_id AND ${LIVE}),
    (SELECT IIF(COUNT(*) = 1, MIN(a.id), NULL) ${AHEAD}))`;

const bool = (condition: string): string => `json(IIF(${condition}, 'true', 'false'))`;
const NO_CALLS = bool(`${askedNotSql("y.person_id")} OR NOT ${mayBeCalledSql("y.person_id")}`);

const told = (
  group: string,
  what: "demo" | "move",
  { facts, dueBy, visit }: Record<"facts" | "dueBy" | "visit", string>,
) =>
  `SELECT '${group}' AS "group", y.call_id AS id, y.person_id AS person_id, pe.name AS person_name, NULL AS detail,
         json_object('to', y.starts_at, ${facts}, 'no_calls', ${NO_CALLS}) AS facts,
         y.asked_at AS since, ${dueBy} AS due_by, '' AS episode
    FROM (${SAID_BY}) y JOIN people pe ON pe.id = y.person_id LEFT JOIN appointments v ON v.id = ${visit}
   WHERE y.nth = 1 AND y.what = '${what}' AND pe.erased_at IS NULL AND NOT ${PUT_RIGHT}
     AND NOT ${reachedSinceSql("y.person_id", "y.asked_at")}
     AND NOT EXISTS (SELECT 1 FROM task_closures t WHERE t.task_group = '${group}' AND t.subject_id = y.call_id
       AND t.closed_at >= y.asked_at)`;

/** Told a demo is booked, and it is not. `?1`: now; `?2`: the lapse days ago. */
export const TOLD_BOOKED = told("told_booked", "demo", {
  facts: `'taken', ${bool("y.why = 'taken'")}`,
  dueBy: "NULL",
  visit: "NULL",
});

/** Told a visit is moved, and it is not: due before the visit it was to leave. `?1`: now; `?2`: the lapse days ago. */
export const TOLD_MOVED = told("told_moved", "move", {
  facts: `'visit_id', v.id, 'still', v.window_start,
           'kind', COALESCE(v.type, (SELECT was.type FROM appointments was WHERE was.id = y.visit_id AND was.person_id = y.person_id)),
           'has_visits', ${bool(`v.id IS NOT NULL OR EXISTS (SELECT 1 ${AHEAD})`)}`,
  dueBy: "COALESCE(v.window_start, y.was_start)",
  visit: VISIT,
});
