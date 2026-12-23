// A queued message whose words ops wrote (src/policy/own-messages.ts), looked at again as it is sent: it goes only while
// a flow that is on sends it, and one of ops' own only to someone who agrees to its kind and, where it is about a visit,
// while that holds. Its words are read, and held to its kind, where they are put to it (src/queues/send-content.ts).

import { shortDate } from "@maneman/web-kit/dates";
import { statusIn, VISIT_NOT_BEGUN } from "../../config/statuses.ts";
import type { MessageKind } from "../../config/message-kinds.ts";
import type { TemplateName } from "../../config/message-templates.ts";
import { askedNotSql } from "../../lib/asked-not.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { firstNameOf } from "../../lib/names.ts";
import { visitRefusal } from "../../policy/flow-visit.ts";
import { type FlowEvent, startsAboutVisit } from "../../policy/flow-words.ts";
import { FlowDefinition } from "../../policy/flows.ts";
import { hindiDate } from "../../policy/hindi-dates.ts";
import type { HindiParams } from "../../policy/hindi-messages.ts";
import { consentOfOwn, isOwnMessage, type OwnMessageId, type OwnMessageKind } from "../../policy/own-messages.ts";
import { isTimed } from "../../policy/timed-messages.ts";
import { readOpsInputs } from "../platform/ops-settings.ts";
import { latestConsentSql } from "../privacy/consents.ts";
import { versionOf } from "./runs.ts";
import { messageKindOf } from "./step-kinds.ts";
import { figuresOf } from "./timed.ts";

/** The message ops wrote that a queued one goes in the words of. */
export interface OwnSend {
  readonly id: OwnMessageId;
  readonly kind: OwnMessageKind;
  /** The code's message it was copied from, which says what its details are; null for one of ops' own. */
  readonly copiedFrom: TemplateName | null;
  /** The visit its run is about; null where that is about none. */
  readonly visitId: string | null;
}

interface Skip {
  readonly skip: string;
}

/** What is read of a queued message to find its step. */
interface Queued {
  readonly kind: MessageKind;
  readonly flow_run_id: string | null;
  readonly flow_step: string | null;
  readonly created_at: string;
}

interface StepRow {
  readonly is_on: number;
  readonly outcome: string | null;
  readonly event: FlowEvent;
  readonly definition: string;
  readonly subject_kind: string;
  readonly subject_id: string;
  readonly template: string | null;
  readonly off: number | null;
  readonly kind: OwnMessageKind | null;
  readonly copied_from: string | null;
}

/** The step a queued message is of, in the version its run is on now, with the message ops wrote that the step names. */
const stepOfRun = (db: D1Database, runId: string, step: string | null): Promise<StepRow | null> =>
  db
    .prepare(
      `SELECT f.is_on, r.outcome, r.event, v.definition, r.subject_kind, r.subject_id, s.value ->> '$.template' AS template,
         s.value ->> '$.off' AS off, m.kind, m.copied_from
       FROM flow_runs r JOIN flows f ON f.id = r.flow_id
         JOIN flow_versions v ON v.flow_id = r.flow_id AND v.version = ${versionOf("r")}
         LEFT JOIN json_each(v.definition, '$.steps') s ON s.value ->> '$.id' = ?2
         LEFT JOIN flow_messages m ON m.id = s.value ->> '$.template'
       WHERE r.id = ?1`,
    )
    .bind(runId, step)
    .first<StepRow>();

/**
 * Why a message of ops' own no longer goes for the visit it is about; null while it does. A visit's start as the message
 * was written is the one its first move since took it from.
 */
async function refusedForVisit(
  db: D1Database,
  { event, definition, subject_id: visitId }: StepRow,
  { created_at: writtenAt, flow_step: step }: Queued,
  now: Date,
): Promise<string | null> {
  const visit = await db
    .prepare(
      `SELECT a.window_start AS start, ${statusIn("a.status", VISIT_NOT_BEGUN)} AS is_booked,
         COALESCE((SELECT moved.was_start FROM (
             SELECT was_start, created_at FROM visit_changes WHERE appointment_id = ?1 AND kind = 'moved'
             UNION ALL
             SELECT was_start, created_at FROM dispatch_moves WHERE appointment_id = ?1 AND now_start <> was_start) moved
           WHERE moved.created_at >= ?2 ORDER BY moved.created_at LIMIT 1), a.window_start) AS start_then
       FROM appointments a
       WHERE a.id = ?1 AND a.deleted_at IS NULL AND a.status <> 'cancelled' AND a.window_start IS NOT NULL`,
    )
    .bind(visitId, writtenAt)
    .first<{ start: string; start_then: string; is_booked: number }>();
  if (visit === null) return "its visit is not there";
  const read = FlowDefinition.safeParse(JSON.parse(definition));
  if (!read.success) return "its flow cannot be read";
  return visitRefusal(
    { event, steps: read.data.steps, step: step ?? "", writtenAt: new Date(writtenAt) },
    { start: new Date(visit.start), startThen: new Date(visit.start_then), isBooked: visit.is_booked === 1 },
    { now, valueOf: figuresOf(await readOpsInputs(db, now)) },
  );
}

/**
 * The message ops wrote that a queued one goes in the words of, or why it does not go; null for one of the code's, which
 * goes as it always has.
 */
export async function ownSendOf(db: D1Database, queued: Queued, now: Date): Promise<OwnSend | Skip | null> {
  const isOwnKind = queued.kind === "flow_message";
  const { flow_run_id: runId } = queued;
  if (runId === null) return isOwnKind ? { skip: "no flow sends it" } : null;
  const found = await stepOfRun(db, runId, queued.flow_step);
  const id = found?.template ?? "";
  if (found === null || !isOwnMessage(id)) return isOwnKind ? { skip: "its flow no longer sends it" } : null;
  if (found.is_on !== 1) return { skip: "its flow is off" };
  if (found.off !== null) return { skip: "its step is off" };
  if (found.outcome === "superseded") return { skip: "its flow started again" };
  const { kind, copied_from: from } = found;
  if (kind === null || (from !== null && !isTimed(from))) return { skip: "the message is not there" };
  const own = { kind, copiedFrom: from };
  if (messageKindOf({ template: id, own: { ...own, hasWords: true } }) !== queued.kind) {
    return { skip: "its step now sends another message" };
  }
  if (found.subject_kind !== "appointment" || !startsAboutVisit(found.event)) return { id, ...own, visitId: null };
  // A copy of the code's is held to its visit as the first is.
  const refused = from === null ? await refusedForVisit(db, found, queued, now) : null;
  return refused === null ? { id, ...own, visitId: found.subject_id } : { skip: refused };
}

/** A message of ops' own as it goes to one person. */
interface Composed {
  readonly template: OwnMessageId;
  readonly params: string[];
  readonly hindi: HindiParams;
}

/**
 * What the words of ops' own may say to a person, by the numbers `OWN_DETAILS` gives: their first name, the day of the
 * visit and the booking page. One there is nothing for is left empty, and words that say it do not go. None is composed
 * for someone who does not agree to its kind, whose latest word is read here again.
 */
export async function composeOwnMessage(
  db: D1Database,
  { id, kind, visitId }: Pick<OwnSend, "id" | "kind" | "visitId">,
  { personId, origin }: { readonly personId: string; readonly origin: string },
): Promise<Composed | Skip> {
  const person = await db
    .prepare(
      `SELECT p.name, COALESCE(${latestConsentSql("p.id", consentOfOwn(kind))}, 0) AS agreed, ${askedNotSql("p.id")} AS asked_not,
         (SELECT a.window_start FROM appointments a WHERE a.id = ?2 AND a.person_id = p.id AND a.deleted_at IS NULL
            AND a.status <> 'cancelled') AS visit_at
       FROM people p WHERE p.id = ?1 AND p.erased_at IS NULL`,
    )
    .bind(personId, visitId)
    .first<{ name: string; agreed: number; asked_not: number; visit_at: string | null }>();
  if (person === null) return { skip: "the client is erased" };
  if (person.agreed !== 1) return { skip: "no consent to its kind of message" };
  if (kind === "promotional" && person.asked_not === 1) return { skip: "they asked not to be contacted" };
  const day = person.visit_at === null ? null : indiaDate(new Date(person.visit_at));
  return {
    template: id,
    params: [firstNameOf(person.name), day === null ? "" : shortDate(day), `${origin}/book`],
    hindi: day === null ? {} : { 2: hindiDate(day) },
  };
}
