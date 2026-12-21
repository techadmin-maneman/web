// The milestones PostHog hears of from our own records (docs/posthog/DESIGN.md), recorded in the batch of the write that
// brings each about, as the conversions are (./conversion-upkeep.ts), and sent by the cron. Each is worked
// out again from the client's records as they now stand: the conversions the same batch has just written, their first
// fit booked and done, each refund Razorpay processed and each visit closed as a no-show. An issue raised is recorded
// where it is raised (usageEventRow), and a cohort's message as it leaves (cohortMessageUsageEvent). Each is recorded
// once, by what it is. Nothing is recorded of an erased client, whose milestones erasure deleted; one of a test record,
// a client who asked us to stop sharing or one who turned measurement off is kept as skipped, with why.

import { BOOKED_AT, DONE, FIRST_OF, STANDING, UUID } from "./conversion-upkeep.ts";
import { usageMeasuredSql } from "../analytics/usage-choice.ts";

/** Why PostHog must hear nothing of the client `p` (with their attribution `pa`); NULL where it may. */
const WHY = `CASE WHEN p.test_record = 1 THEN 'test_record'
  WHEN pa.sharing_stopped_at IS NOT NULL THEN 'sharing_stopped' WHEN ${usageMeasuredSql("p.id")} = 0 THEN 'not_measured'
  END`;
const STATE = `CASE WHEN (${WHY}) IS NULL THEN 'pending' ELSE 'skipped' END`;

const INSERT = `INSERT INTO usage_events (id, event, subject_id, person_id, occurred_at, by_link, state, error, next_at,
    created_at)`;

/** After the subject, the person, the time and whether it came by a link: its state and why, due now. */
const REST = `${STATE}, ${WHY}, ?2, ?2`;

/** The conversions PostHog hears of, by the names it knows them by. */
const FROM_CONVERSION = `CASE c.event WHEN 'consult_booked' THEN 'consultation_booked'
  WHEN 'consult_done' THEN 'consultation_done' ELSE c.event END`;

/** Whether the payment a conversion is came through a Razorpay payment link sent for its visit; NULL for no payment. */
const BY_LINK = `CASE WHEN c.event IN ('first_fit_paid', 'service_paid') THEN EXISTS (SELECT 1 FROM payments y
    JOIN payment_links l ON l.appointment_id = y.appointment_id AND l.add_on IS NULL
    WHERE y.id = c.subject_id AND l.razorpay_link_id IS NOT NULL) END`;

/** Once a client: none recorded of the kind yet. */
const NONE_YET = (event: string) =>
  `NOT EXISTS (SELECT 1 FROM usage_events e WHERE e.person_id = a.person_id AND e.event = '${event}')`;

/**
 * The statements that record the milestones of the people `whose` names (SQL reading the JSON list bound as ?1), to
 * follow a write to their visits, payments or refunds in its batch, after its conversions. `at` is the write's own
 * time.
 */
export function usageEventUpkeep(db: D1Database, whose: string, list: string, at: string): D1PreparedStatement[] {
  return [
    db
      .prepare(
        `${INSERT}
         SELECT ${UUID}, ${FROM_CONVERSION}, c.subject_id, c.person_id, c.occurred_at, ${BY_LINK}, ${REST}
         FROM conversions c JOIN people p ON p.id = c.person_id
           LEFT JOIN person_attribution pa ON pa.person_id = c.person_id
         WHERE c.person_id IN (${whose}) AND p.erased_at IS NULL
           AND c.event IN ('consult_booked', 'consult_done', 'first_fit_paid', 'service_paid')
         ON CONFLICT DO NOTHING`,
      )
      .bind(list, at),
    db
      .prepare(
        `${INSERT}
         SELECT ${UUID}, 'fit_booked', a.id, a.person_id, ${BOOKED_AT("a")}, NULL, ${REST}
         FROM appointments a JOIN people p ON p.id = a.person_id
           LEFT JOIN person_attribution pa ON pa.person_id = a.person_id
         WHERE a.person_id IN (${whose}) AND p.erased_at IS NULL
           AND ${FIRST_OF("'first_fit'", STANDING, BOOKED_AT("x"))}
           AND ${NONE_YET("fit_booked")}
         ON CONFLICT DO NOTHING`,
      )
      .bind(list, at),
    db
      .prepare(
        `${INSERT}
         SELECT ${UUID}, 'fit_done', a.id, a.person_id, a.window_start, NULL, ${REST}
         FROM appointments a JOIN people p ON p.id = a.person_id
           LEFT JOIN person_attribution pa ON pa.person_id = a.person_id
         WHERE a.person_id IN (${whose}) AND p.erased_at IS NULL
           AND ${FIRST_OF("'first_fit'", DONE, "x.window_start")}
           AND ${NONE_YET("fit_done")}
         ON CONFLICT DO NOTHING`,
      )
      .bind(list, at),
    db
      .prepare(
        `${INSERT}
         SELECT ${UUID}, 'refunded', r.id, y.person_id, COALESCE(r.processed_at, r.updated_at), NULL, ${REST}
         FROM refunds r JOIN payments y ON y.id = r.payment_id JOIN people p ON p.id = y.person_id
           LEFT JOIN person_attribution pa ON pa.person_id = y.person_id
         WHERE y.person_id IN (${whose}) AND p.erased_at IS NULL AND r.status = 'processed'
         ON CONFLICT DO NOTHING`,
      )
      .bind(list, at),
    db
      .prepare(
        `${INSERT}
         SELECT ${UUID}, 'visit_missed', a.id, a.person_id, MIN(n.closed_at), NULL, ${REST}
         FROM no_show_cases n JOIN appointments a ON a.id = n.appointment_id JOIN people p ON p.id = a.person_id
           LEFT JOIN person_attribution pa ON pa.person_id = a.person_id
         WHERE a.person_id IN (${whose}) AND p.erased_at IS NULL AND n.closed_at IS NOT NULL
           AND a.deleted_at IS NULL
         GROUP BY a.id
         ON CONFLICT DO NOTHING`,
      )
      .bind(list, at),
  ];
}

/** An issue the client raised, in the app or by disputing a no-show's charge, recorded in the batch that raises it. */
export function usageEventRow(
  db: D1Database,
  row: { readonly event: "issue_raised"; readonly subjectId: string; readonly personId: string; readonly at: string },
): D1PreparedStatement {
  return db
    .prepare(
      `${INSERT}
       SELECT ${UUID}, ?3, ?4, p.id, ?2, NULL, ${REST}
       FROM people p LEFT JOIN person_attribution pa ON pa.person_id = p.id
       WHERE p.id = ?1 AND p.erased_at IS NULL
       ON CONFLICT DO NOTHING`,
    )
    .bind(row.personId, row.at, row.event, row.subjectId);
}

/**
 * "Cohort message sent", for a cohort's message as it leaves (src/queues/messaging.ts), dated then, so PostHog can show
 * whether a message moved its cohort. One stopped on its way, its consent withdrawn or its client erased, is never told.
 */
export function cohortMessageUsageEvent(db: D1Database, sendId: string, sentAt: string): D1PreparedStatement {
  return db
    .prepare(
      `${INSERT}
       SELECT ${UUID}, 'cohort_message_sent', s.id, s.person_id, ?2, NULL, ${REST}
       FROM cohort_sends s JOIN people p ON p.id = s.person_id LEFT JOIN person_attribution pa ON pa.person_id = p.id
       WHERE s.id = ?1 AND p.erased_at IS NULL
       ON CONFLICT DO NOTHING`,
    )
    .bind(sendId, sentAt);
}
