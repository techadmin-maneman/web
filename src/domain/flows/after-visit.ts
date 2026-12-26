// What follows a visit done, as the engine enters and reads it (docs/decisions/0439-the-flow-engine.md): after a demo the
// way to the recommendation and the two nudges to book the fit; after a fit or a replacement the care guide, the
// check-ins and, a first fit alone, the review; after the second service the invite for a friend. What each says is
// chosen as it goes (src/domain/visits/follow-ups.ts, nudges.ts).

import { statusNotIn, VISIT_CALLED_OFF } from "../../config/statuses.ts";
import type { VisitType } from "../../config/visit-types.ts";
import { addDays, indiaDate, indiaInstant } from "../../lib/india-time.ts";
import { CHECK_IN_DAYS_AT_MOST, FOLLOW_UP_WITHIN_HOURS } from "../../policy/follow-ups.ts";
import type { RunNow } from "../../policy/flow-walk.ts";
import { onOrderSql } from "../visits/nudges.ts";
import { wearsTheirOwnSql } from "../clients/own-patch-list.ts";
import { ownPatchWelcomedSql } from "../visits/own-patch-messages.ts";
import type { RunReads } from "./open-runs.ts";
import type { Pass, Source } from "./pass.ts";
import type { Starts } from "./runs.ts";

/** Which visits a flow follows: `a` the visit, `p` its client. */
interface Followed {
  readonly event: RunNow["event"];
  readonly types: readonly VisitType[];
  readonly also?: string;
}

const isDone = ({ types, also = "1 = 1" }: Followed): string =>
  `a.status = 'completed' AND a.type IN (${types.map((type) => `'${type}'`).join(", ")}) AND a.deleted_at IS NULL
   AND p.erased_at IS NULL AND ${also}
   AND COALESCE((SELECT v.outcome FROM visit_outcomes v WHERE v.appointment_id = a.id), 'done') = 'done'`;

/** The visits done that started in a span, each a run from its time. Nothing changes `synced_at` once a visit is closed. */
export const doneIn =
  (followed: Followed): Source["starts"] =>
  (_pass, { from, to }): Starts => ({
    sql: `SELECT a.person_id, 'appointment' AS subject_kind, a.id AS subject_id, '${followed.event}' AS event,
        a.window_start AS counted_from, a.window_start AS moment_at, a.synced_at AS came_at
      FROM appointments a JOIN people p ON p.id = a.person_id
      WHERE a.window_start >= ?5 AND a.window_start < ?6 AND ${isDone(followed)}`,
    values: [from ?? "", to],
  });

/** What every run about a visit done is read with, from the reminder hour of the visit's city. */
export const readDone = (followed: Followed): Omit<RunReads, "facts"> => ({
  joins: "JOIN appointments a ON a.id = r.subject_id",
  stands: `a.window_start = r.counted_from AND ${isDone(followed)}`,
  city: "a.service_city",
  moment: { name: "visit" },
});

/** The start of India's day so many before today's: what was before it is too late for a message that many days on. */
export const daysBefore = ({ now }: Pass, days: number): Date => indiaInstant(addDays(indiaDate(now), -days), "00:00");

/** The earliest start whose message, due a few hours after it, may still go. */
const stillFollowed = ({ now }: Pass): Date => new Date(now.getTime() - FOLLOW_UP_WITHIN_HOURS * 3_600_000);

/** A message of the run's visit, or one of a kind that goes once a client. */
const orOnceAClient = (kind: "review_request" | "referral_nudge"): string =>
  `(m.subject_id = r.subject_id OR (m.person_id = r.person_id AND m.kind = '${kind}'))`;

const A_DEMO: Followed = { event: "demo_done", types: ["consultation"] };
/** A first fit booked for after the demo, `standing` which of them count. */
const fitAfter = (standing = "1 = 1"): string =>
  `EXISTS (SELECT 1 FROM appointments f WHERE f.person_id = a.person_id AND f.type = 'first_fit'
     AND f.deleted_at IS NULL AND ${standing} AND f.window_start > a.window_start)`;

const AFTER = {
  flow: "after",
  starts: doneIn(A_DEMO),
  reads: () => ({
    ...readDone(A_DEMO),
    facts: {
      demo_lost: "(SELECT v.lost_reason FROM visit_outcomes v WHERE v.appointment_id = a.id) IS NOT NULL",
      fit_was_booked: fitAfter(),
      fit_booked: fitAfter(statusNotIn("f.status", VISIT_CALLED_OFF)),
      on_order: onOrderSql("r.person_id"),
      own_patch: wearsTheirOwnSql("p.id"),
      own_patch_welcomed: ownPatchWelcomedSql("r.person_id"),
    },
  }),
  gone: "ever",
  // The last nudge goes a week after, or the day after that where its hours are over, and one put right by then may still have it.
  closesBefore: (pass) => daysBefore(pass, 8),
} as const satisfies Partial<Source>;

/** The way to the technician's recommendation, a few hours after a demo. */
export const AFTER_DEMO: Source = { ...AFTER, waits: ["few_hours"] };
/** The two nudges to book the fit. */
export const FIT_NUDGES: Source = { ...AFTER, waits: ["two_days", "week"] };

const A_FIT: Followed = { event: "fit_done", types: ["first_fit", "replacement"] };
const FIT = {
  flow: "fit",
  starts: doneIn(A_FIT),
  reads: () => ({
    ...readDone(A_FIT),
    sent: orOnceAClient("review_request"),
    facts: {
      replacement: "a.type = 'replacement'",
      // But for the run's own, which is asked again as it is sent.
      review_asked: `EXISTS (SELECT 1 FROM outbound_messages m WHERE m.person_id = r.person_id
        AND m.kind = 'review_request' AND m.flow_run_id IS NOT r.id)`,
    },
  }),
  gone: "ever",
  closesBefore: (pass) => daysBefore(pass, CHECK_IN_DAYS_AT_MOST),
} as const satisfies Partial<Source>;

/** The care guide a few hours after a fit or a replacement, and the check-ins on the days ops set. */
export const AFTER_FIT: Source = { ...FIT, waits: ["few_hours", "first_days", "weeks"] };
/** The review asked for a week after a first fit. */
export const REVIEW: Source = { ...FIT, waits: ["week"] };

/** Whether the visit `a` is its client's second service done. */
export const IS_SECOND_SERVICE = `a.type = 'service' AND a.status = 'completed' AND a.deleted_at IS NULL
  AND (SELECT COUNT(*) FROM appointments s WHERE s.person_id = a.person_id AND s.type = 'service'
    AND s.status = 'completed' AND s.deleted_at IS NULL AND s.window_start < a.window_start) = 1`;

const SECOND_SERVICE: Followed = {
  event: "service_done",
  types: ["service"],
  also: IS_SECOND_SERVICE,
};

/** The invite for a friend, a few hours after the second service. */
export const INVITE: Source = {
  flow: "service",
  waits: ["few_hours"],
  starts: doneIn(SECOND_SERVICE),
  reads: () => ({ ...readDone(SECOND_SERVICE), sent: orOnceAClient("referral_nudge"), facts: {} }),
  gone: "ever",
  closesBefore: stillFollowed,
};
