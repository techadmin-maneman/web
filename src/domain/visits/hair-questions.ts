// The questions a client is asked before a consultation, a consultation and fit or a first fit, where we do not have the
// answers (docs/decisions/0385-the-questions-before-a-visit.md): their hair loss stage, the remedies they have tried, and
// their skin conditions and allergies. They are asked from the booking until the visit's start
// (docs/decisions/0395-the-questions-once-booked.md). What is left to ask, and the answers, are
// src/domain/clients/hair-profiles.ts's. The app alone also asks them, and of the hair patch they wear, before a service
// of their own (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md).

import type { TemplateName } from "../../config/message-templates.ts";
import { statusIn, VISIT_NOT_BEGUN } from "../../config/statuses.ts";
import type { VisitType } from "../../config/visit-types.ts";
import { addDays, indiaDate, indiaInstant } from "../../lib/india-time.ts";
import type { HairQuestions } from "../../policy/hair-profile.ts";
import type { OneVisitState } from "../../policy/one-visit.ts";
import { OWN_PATCH_TIER } from "../../policy/own-patch.ts";
import { reminderHourCame, type ReminderHours } from "../cities/city-rules.ts";
import { hairQuestionsFor, hasHairQuestionsSql } from "../clients/hair-profiles.ts";
import { patchQuestionsFor, type PatchQuestions } from "../clients/patch-questions.ts";
import { awaitingOf } from "../messages/template-rows.ts";
import { visitMessage } from "../messages/visit-messages.ts";

/** In SQL, whether the visit is one the questions are asked before: the visits a profile is taken at. */
export const isAskedBefore = (visit: string): string =>
  `(${visit}.type IN ('consultation', 'first_fit') OR ${visit}.one_visit IS NOT NULL)`;

/** In SQL, whether the visit has still to start. */
const isAheadSql = (visit: string, now: string): string =>
  `(${visit}.window_start > ${now} AND ${visit}.deleted_at IS NULL AND ${statusIn(`${visit}.status`, VISIT_NOT_BEGUN)})`;

/** In SQL, whether the visit has still to start, and is one they are asked before. */
const asksAheadSql = (visit: string, now: string): string => `(${isAheadSql(visit, now)} AND ${isAskedBefore(visit)})`;

const OWN_PATCH_SERVICE = `(a.type = 'service' AND a.tier IS '${OWN_PATCH_TIER}')`;

interface ReadVisit {
  readonly personId: string;
  readonly type: VisitType | null;
  readonly one_visit: OneVisitState | null;
}

/** isAskedBefore, of a visit read. */
const asksBefore = ({ type, one_visit: oneVisit }: ReadVisit): boolean =>
  type === "consultation" || type === "first_fit" || oneVisit !== null;

/** What a chat asks now; null for nothing: no such visit is ahead, or we have the answers. */
export async function hairQuestionsNow(db: D1Database, personId: string, now: Date): Promise<HairQuestions | null> {
  const ahead = await db
    .prepare(
      `SELECT 1 FROM appointments a
       WHERE a.person_id = ?1 AND ${asksAheadSql("a", "?2")}
       LIMIT 1`,
    )
    .bind(personId, now.toISOString())
    .first();
  return ahead === null ? null : hairQuestionsFor(db, personId);
}

/** What the app asks now: the questions, and those of the hair patch they wear, null where none of them is. */
export interface QuestionsNow extends HairQuestions {
  readonly hair_patch: PatchQuestions | null;
}

const NO_HAIR_QUESTIONS: HairQuestions = { stage: false, remedies: false, skin: false };

/** The app's own, a service of their own hair patch among the visits they are asked before. */
export async function questionsNow(db: D1Database, personId: string, now: Date): Promise<QuestionsNow | null> {
  const own = await db
    .prepare(
      `SELECT MAX(${OWN_PATCH_SERVICE}) AS own FROM appointments a
       WHERE a.person_id = ?1 AND ${isAheadSql("a", "?2")} AND (${isAskedBefore("a")} OR ${OWN_PATCH_SERVICE})`,
    )
    .bind(personId, now.toISOString())
    .first<number | null>("own");
  if (own === null) return null;
  const [hair, patch] = await Promise.all([
    hairQuestionsFor(db, personId),
    own === 1 ? patchQuestionsFor(db, personId) : null,
  ]);
  return hair === null && patch === null ? null : { ...(hair ?? NO_HAIR_QUESTIONS), hair_patch: patch };
}

/** Whether anything is left to ask the client before a visit. */
export const hasHairQuestions = async (db: D1Database, personId: string): Promise<boolean> =>
  (await hairQuestionsFor(db, personId)) !== null;

/** How many are asked in a cron pass, as many as are reminded. */
const ASKED_PER_PASS = 20;

/** The reminder that asks them itself, and their own message. */
const REMINDER_THAT_ASKS = "visit_reminder_questions_v1";
const QUESTIONS_ALONE = "hair_questions_v1";

/** Whether a reminder may ask them itself: once WhatsApp has approved its words. */
const reminderMayAsk = (awaiting: ReadonlySet<TemplateName>): boolean => !awaiting.has(REMINDER_THAT_ASKS);

/** Whether a reminder may ask them itself, as the templates stand now. */
export const reminderMayAskNow = async (db: D1Database): Promise<boolean> =>
  reminderMayAsk(await awaitingOf(db, [REMINDER_THAT_ASKS]));

/** Whether the visit's reminder asks them: before a visit they are asked before, where any is left. */
export const askedInReminder = async (
  db: D1Database,
  visit: ReadVisit,
  awaiting?: ReadonlySet<TemplateName>,
): Promise<boolean> =>
  asksBefore(visit) &&
  (awaiting === undefined ? await reminderMayAskNow(db) : reminderMayAsk(awaiting)) &&
  (await hasHairQuestions(db, visit.personId));

/**
 * In SQL, whether the reminder's alert in the client's app asks them, as its message does: until the visit starts, while
 * any is left and a reminder may ask them (`reminderMayAskNow`).
 */
export const askedInAlertSql = (
  alert: { readonly visit: string; readonly person: string; readonly now: string },
  mayAsk: boolean,
): string =>
  `(${mayAsk ? "1" : "0"} AND ${asksAheadSql(alert.visit, alert.now)}
    AND ${hasHairQuestionsSql(alert.person)})`;

/**
 * Queues the questions for each of tomorrow's visits they are asked before, where anything is left to ask: once for the
 * day the visit is on, after its reminder has gone. None is written once the reminder asks them itself, or while its
 * own template awaits WhatsApp's approval. Returns the messages' IDs, for the queue.
 */
export async function queueHairQuestions(
  db: D1Database,
  now: Date,
  hours: ReminderHours,
  held?: ReadonlySet<TemplateName>,
): Promise<string[]> {
  const evening = reminderHourCame("a.service_city", 5, hours, now);
  if (evening === null) return [];
  const awaiting = held ?? (await awaitingOf(db, [REMINDER_THAT_ASKS, QUESTIONS_ALONE]));
  if (reminderMayAsk(awaiting) || awaiting.has(QUESTIONS_ALONE)) return [];
  const today = indiaDate(now);
  const tomorrow = addDays(today, 1);
  const { results } = await db
    .prepare(
      `SELECT a.id, a.person_id FROM appointments a
       WHERE a.window_start >= ?1 AND a.window_start < ?2 AND ${statusIn("a.status", VISIT_NOT_BEGUN)}
         AND a.deleted_at IS NULL AND ${isAskedBefore("a")}
         AND EXISTS (SELECT 1 FROM outbound_messages m WHERE m.subject_id = a.id AND m.kind = 'visit_reminder'
           AND m.created_at >= ?3 AND m.state <> 'queued')
         AND NOT EXISTS (SELECT 1 FROM outbound_messages m WHERE m.subject_id = a.id AND m.kind = 'hair_questions'
           AND m.created_at >= ?3)
         AND ${evening.sql} AND ${hasHairQuestionsSql("a.person_id")}
       ORDER BY a.window_start LIMIT ?4`,
    )
    .bind(
      indiaInstant(tomorrow, "00:00").toISOString(),
      indiaInstant(addDays(tomorrow, 1), "00:00").toISOString(),
      indiaInstant(today, "00:00").toISOString(),
      ASKED_PER_PASS,
      ...evening.values,
    )
    .all<{ id: string; person_id: string }>();
  const messages = results.map((visit) =>
    visitMessage(db, { personId: visit.person_id, appointmentId: visit.id, kind: "hair_questions", now }),
  );
  if (messages.length > 0) await db.batch(messages.map((message) => message.statement));
  return messages.map((message) => message.id);
}
