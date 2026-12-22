// The nudges on WhatsApp (docs/decisions/0359-reminder-and-nudges.md): to book the first fit two days and a week after a
// consultation the client is going ahead from, while no fit is booked and no hair system is on order for them; for a
// Google review a week after a first fit, every client once; and to invite a friend after the second service visit.
// Each is queued once, by the hourly job from the reminder hour in India. They ask more of the client than a visit's
// messages do, so they go only with the consent the launch alert asks for, and carry the link that withdraws it. None
// is queued while its template awaits WhatsApp's approval.

import type { MessageKind } from "../../config/message-kinds.ts";
import type { TemplateName } from "../../config/message-templates.ts";
import { GOOGLE_REVIEW_LINK } from "../../config/reviews.ts";
import { statusNotIn, VISIT_CALLED_OFF } from "../../config/statuses.ts";
import { addDays, indiaDate, indiaInstant } from "../../lib/india-time.ts";
import { firstNameOf } from "../../lib/names.ts";
import { FOLLOW_UP_AFTER_HOURS, FOLLOW_UP_WITHIN_HOURS } from "../../policy/follow-ups.ts";
import { reminderHourCame, type ReminderHours } from "../cities/city-rules.ts";
import { queueMessage } from "../messages/queued-messages.ts";
import { awaitingOf } from "../messages/template-rows.ts";
import type { Composed } from "../messages/visit-message-text.ts";
import { consentGiven } from "../privacy/consents.ts";
import { ownPatchWelcomedSql } from "./own-patch-messages.ts";

const NUDGE_KINDS = [
  "fit_nudge",
  "fit_last_nudge",
  "review_request",
  "referral_nudge",
] as const satisfies readonly MessageKind[];
export type NudgeKind = (typeof NUDGE_KINDS)[number];

const TEMPLATE_OF: Readonly<Record<NudgeKind, TemplateName>> = {
  fit_nudge: "fit_nudge_v1",
  fit_last_nudge: "fit_last_nudge_v1",
  review_request: "review_request_v1",
  referral_nudge: "referral_nudge_v1",
};

/** How many days after its visit each nudge goes; the referral's goes a few hours after the visit, as a follow-up. */
export const NUDGE_DAYS = { fit_nudge: 2, fit_last_nudge: 7, review_request: 7 } as const;

const PER_PASS = 20;

const DONE = (types: string) =>
  `a.status = 'completed' AND a.type IN (${types}) AND a.deleted_at IS NULL AND p.erased_at IS NULL
   AND COALESCE((SELECT v.outcome FROM visit_outcomes v WHERE v.appointment_id = a.id), 'done') = 'done'`;

/**
 * A hair system on order for the client (`person` the SQL naming them): a first fit made to order ops have still to
 * settle, or a custom order neither cancelled nor refunded.
 */
const ON_ORDER = (person: string) =>
  `(EXISTS (SELECT 1 FROM made_to_order_asks o WHERE o.person_id = ${person} AND o.kind = 'first_fit'
     AND o.settled_at IS NULL)
   OR EXISTS (SELECT 1 FROM custom_orders o WHERE o.person_id = ${person} AND o.state <> 'cancelled'
     AND o.refunded_at IS NULL))`;

/**
 * A consultation the client is going ahead from, with no fit booked since that still stands, and nothing on order. One
 * welcomed to a service of their own hair patch has the nudge about that instead (./own-patch-messages.ts).
 */
const GOING_AHEAD = `${DONE("'consultation'")}
  AND (SELECT v.lost_reason FROM visit_outcomes v WHERE v.appointment_id = a.id) IS NULL
  AND NOT EXISTS (SELECT 1 FROM appointments f WHERE f.person_id = a.person_id AND f.type = 'first_fit'
                   AND f.deleted_at IS NULL AND ${statusNotIn("f.status", VISIT_CALLED_OFF)}
                   AND f.window_start > a.window_start)
  AND NOT ${ON_ORDER("a.person_id")} AND NOT ${ownPatchWelcomedSql("a.person_id")}`;

const ONCE_A_CLIENT = (kind: NudgeKind) =>
  `NOT EXISTS (SELECT 1 FROM outbound_messages m WHERE m.person_id = a.person_id AND m.kind = '${kind}')`;

/**
 * Each kind's visits due a nudge. `?1` and `?2` bound when the visit started; `?3` is how many a pass takes. A review
 * is asked of every client once, whatever their fit was like, as Google's rules ask; an invite once a client, after
 * the second service visit done.
 */
const DUE: Readonly<Record<NudgeKind, string>> = {
  fit_nudge: GOING_AHEAD,
  fit_last_nudge: GOING_AHEAD,
  review_request: `${DONE("'first_fit'")} AND ${ONCE_A_CLIENT("review_request")}`,
  referral_nudge: `${DONE("'service'")} AND ${ONCE_A_CLIENT("referral_nudge")}
    AND (SELECT COUNT(*) FROM appointments s WHERE s.person_id = a.person_id AND s.type = 'service'
          AND s.status = 'completed' AND s.deleted_at IS NULL AND s.window_start < a.window_start) = 1`,
};

/** When a kind's visits started, for a pass at `now`: on its day in India, or a few hours ago for the invite. */
function startedBetween(kind: NudgeKind, now: Date): { from: string; to: string } {
  if (kind === "referral_nudge") {
    return {
      from: new Date(now.getTime() - FOLLOW_UP_WITHIN_HOURS * 60 * 60_000).toISOString(),
      to: new Date(now.getTime() - FOLLOW_UP_AFTER_HOURS * 60 * 60_000).toISOString(),
    };
  }
  const day = addDays(indiaDate(now), -NUDGE_DAYS[kind]);
  return { from: indiaInstant(day, "00:00").toISOString(), to: indiaInstant(addDays(day, 1), "00:00").toISOString() };
}

/** Whether a kind may be queued: its template approved, and a review's link set. */
function mayQueue(kind: NudgeKind, awaiting: ReadonlySet<TemplateName>, reviewLink: string | null): boolean {
  if (awaiting.has(TEMPLATE_OF[kind])) return false;
  return kind !== "review_request" || reviewLink !== null;
}

/**
 * Writes each nudge due, once, from the reminder hour in India. Returns the messages' IDs, for the queue; the consumer
 * decides at sending whether each goes.
 */
export async function queueNudges(
  db: D1Database,
  now: Date,
  hour: ReminderHours,
  held: { readonly awaiting?: ReadonlySet<TemplateName>; readonly reviewLink: string | null } = {
    reviewLink: GOOGLE_REVIEW_LINK,
  },
): Promise<string[]> {
  const came = reminderHourCame("a.service_city", 4, hour, now);
  if (came === null) return [];
  const awaiting = held.awaiting ?? (await awaitingOf(db, Object.values(TEMPLATE_OF)));
  const kinds = NUDGE_KINDS.filter((kind) => mayQueue(kind, awaiting, held.reviewLink));
  if (kinds.length === 0) return [];
  const at = now.toISOString();
  const messages: { id: string; personId: string; visitId: string; kind: NudgeKind }[] = [];
  for (const kind of kinds) {
    const { from, to } = startedBetween(kind, now);
    const { results } = await db
      .prepare(
        `SELECT a.id, a.person_id FROM appointments a JOIN people p ON p.id = a.person_id
         WHERE ${DUE[kind]}
           AND NOT EXISTS (SELECT 1 FROM outbound_messages m WHERE m.subject_id = a.id AND m.kind = '${kind}')
           AND a.window_start >= ?1 AND a.window_start < ?2 AND ${came.sql}
         ORDER BY a.window_start LIMIT ?3`,
      )
      .bind(from, to, PER_PASS, ...came.values)
      .all<{ id: string; person_id: string }>();
    for (const row of results) {
      // One client, one of a kind: two visits on the day write it once.
      if (messages.some((message) => message.kind === kind && message.personId === row.person_id)) continue;
      messages.push({ id: crypto.randomUUID(), personId: row.person_id, visitId: row.id, kind });
    }
  }
  if (messages.length === 0) return [];
  await db.batch(
    messages.map((message) =>
      queueMessage(db, {
        id: message.id,
        personId: message.personId,
        kind: message.kind,
        subject: { kind: "appointment", id: message.visitId },
        at,
      }),
    ),
  );
  return messages.map((message) => message.id);
}

/** Why a nudge is not sent: the client never gave the launch alert's consent, or has withdrawn it. */
const NO_LAUNCHES_CONSENT = "no consent to WhatsApp launches";

/**
 * What a queued nudge says, and only with the launch alert's consent; a nudge to book the fit is let
 * go once one is booked or a hair system is on order, and a review's once its link is gone.
 */
export async function composeNudge(
  db: D1Database,
  message: { readonly kind: NudgeKind; readonly visitId: string; readonly personId: string },
  reviewLink: string | null = GOOGLE_REVIEW_LINK,
): Promise<Composed> {
  const person = await db
    .prepare("SELECT name FROM people WHERE id = ?1 AND erased_at IS NULL")
    .bind(message.personId)
    .first<{ name: string }>();
  if (person === null) return { skip: "the client is erased" };
  const name = firstNameOf(person.name);
  if (message.kind === "fit_nudge" || message.kind === "fit_last_nudge") {
    const booked = await db
      .prepare(
        `SELECT 1 FROM appointments f WHERE f.person_id = ?1 AND f.type = 'first_fit' AND f.deleted_at IS NULL
           AND ${statusNotIn("f.status", VISIT_CALLED_OFF)}`,
      )
      .bind(message.personId)
      .first();
    if (booked !== null) return { skip: "a fit is booked" };
    const ordered = await db
      .prepare(`SELECT ${ON_ORDER("?1")} AS ordered`)
      .bind(message.personId)
      .first<number>("ordered");
    if (ordered === 1) return { skip: "a hair patch is on order" };
  }
  if (message.kind === "review_request" && reviewLink === null) return { skip: "no review link is set" };
  if (!(await consentGiven(db, message.personId, "whatsapp_launches"))) return { skip: NO_LAUNCHES_CONSENT };
  const params = message.kind === "review_request" && reviewLink !== null ? [name, reviewLink] : [name];
  return { template: TEMPLATE_OF[message.kind], params };
}
