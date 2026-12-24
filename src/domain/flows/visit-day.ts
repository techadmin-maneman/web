// The visit day's two reminders, the evening before and two hours before a demo, as the engine enters and reads them
// (docs/decisions/0439-the-flow-engine.md). What a reminder says is chosen as it goes, from the visit as it then stands
// (src/domain/messages/visit-message-text.ts).

import { statusIn, VISIT_NOT_BEGUN } from "../../config/statuses.ts";
import { hasHairQuestionsSql } from "../clients/hair-profiles.ts";
import { firstOwnPatchSql } from "../visits/own-patch-messages.ts";
import type { RunReads } from "./open-runs.ts";
import type { Source } from "./pass.ts";
import { isOfAWord, type Starts } from "./runs.ts";

const STILL_BOOKED = statusIn("a.status", VISIT_NOT_BEGUN);
/** A demo, alone or with the fit after it. */
export const A_DEMO = "(a.type = 'consultation' OR a.one_visit = 'booked')";

/** When a visit was booked, or last moved to another time. */
const BOOKED_OR_MOVED = `MAX(COALESCE(a.first_seen_at, a.synced_at),
  COALESCE((SELECT MAX(c.created_at) FROM visit_changes c WHERE c.appointment_id = a.id AND c.kind = 'moved'), ''),
  COALESCE((SELECT MAX(m.created_at) FROM dispatch_moves m WHERE m.appointment_id = a.id AND m.now_start <> m.was_start), ''))`;

/** A booked visit as it starts a run, from its time. */
const START = `a.person_id, 'appointment' AS subject_kind, a.id AS subject_id,
  CASE WHEN EXISTS (SELECT 1 FROM flow_runs e WHERE e.flow_id = 'day' AND e.subject_id = a.id
      AND NOT ${isOfAWord("e")})
    THEN 'visit_moved' ELSE 'visit_booked' END AS event,
  a.window_start AS counted_from, a.window_start AS moment_at, ${BOOKED_OR_MOVED} AS came_at`;
const IS_BOOKED = `${STILL_BOOKED} AND a.deleted_at IS NULL AND p.erased_at IS NULL`;

/**
 * The booked visits that start in a span, each a run from its time: one moved has another. While the flow is off, one it
 * holds has that as soon as it is moved, wherever to: by the evening before the new time its run may have closed, and
 * then the flow would hold it no more (`enterRuns`, ./runs.ts).
 */
const bookedIn = (span: { readonly from: string; readonly to: string }, also = "1 = 1"): Starts => ({
  sql: `SELECT ${START} FROM appointments a JOIN people p ON p.id = a.person_id
    WHERE a.window_start >= ?5 AND a.window_start < ?6 AND ${IS_BOOKED} AND ${also}
    UNION SELECT ${START} FROM flows f CROSS JOIN flow_runs held ON held.flow_id = f.id AND held.ended_at IS NULL
      JOIN appointments a ON a.id = held.subject_id JOIN people p ON p.id = a.person_id
    WHERE f.id = 'day' AND f.is_on = 0 AND a.window_start <> held.counted_from AND a.window_start >= ?5 AND ${IS_BOOKED}`,
  values: [span.from, span.to],
});

const READS: RunReads = {
  joins: "JOIN appointments a ON a.id = r.subject_id",
  // One called off is read too, so that its run is left.
  stands: `a.window_start = r.counted_from AND a.deleted_at IS NULL AND p.erased_at IS NULL
    AND (${STILL_BOOKED} OR a.status = 'cancelled')`,
  city: "a.service_city",
  moment: { name: "visit" },
  since: "COALESCE(a.first_seen_at, a.synced_at)",
  // What another flow said of the visit is asked as a reminder is about to go (./once-an-evening.ts).
  sent: `m.subject_id = r.subject_id
    AND (m.flow_run_id IS NULL OR (SELECT o.flow_id FROM flow_runs o WHERE o.id = m.flow_run_id) = r.flow_id)`,
  // A reminder already written goes for a visit moved within its day, by its time as it now stands.
  asSent: {
    stands: `${STILL_BOOKED} AND a.deleted_at IS NULL AND p.erased_at IS NULL AND r.event IN ('visit_booked', 'visit_moved')
      AND date(a.window_start, '+330 minutes') = date(r.counted_from, '+330 minutes')`,
    moment: { name: "visit", sql: "a.window_start" },
  },
  facts: {
    demo: A_DEMO,
    own_patch_service: firstOwnPatchSql("a"),
    questions_left: hasHairQuestionsSql("r.person_id"),
    visit_cancelled: "a.status = 'cancelled'",
  },
};

const DAY = {
  flow: "day",
  // A visit moved is reminded again, by the reminder's own `unless`.
  gone: "never",
  closesBefore: ({ now }) => now,
} as const satisfies Partial<Source>;

/** The evening before a visit, from the reminder hour of its city. */
export const EVENING_BEFORE: Source = {
  ...DAY,
  waits: ["evening_before"],
  starts: ({ now }, { from, to }) => bookedIn({ from: from ?? now.toISOString(), to }),
  reads: () => READS,
};

/** Two hours before a demo. */
export const TWO_HOURS_BEFORE: Source = {
  ...DAY,
  waits: ["two_hours_before"],
  starts: ({ now }, { from, to }) => bookedIn({ from: from ?? now.toISOString(), to }, A_DEMO),
  reads: () => READS,
};
