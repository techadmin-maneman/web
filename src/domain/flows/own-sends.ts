// A queued message whose words ops wrote (src/policy/own-messages.ts), looked at again as it is sent: it goes only while
// its flow sends it and ops have not stopped whoever was in it since, and one of ops' own only to someone who agrees to
// its kind, while its step would still go (./still-goes.ts). Its words are read, and held to its kind, where they are put
// to it (src/queues/send-content.ts).

import { shortDate } from "@maneman/web-kit/dates";
import type { MessageKind } from "../../config/message-kinds.ts";
import type { TemplateName } from "../../config/message-templates.ts";
import { askedNotSql, saidNoToVisitsSql } from "../../lib/asked-not.ts";
import { statusNotIn, VISIT_CALLED_OFF } from "../../config/statuses.ts";
import { addDays, indiaDate } from "../../lib/india-time.ts";
import { firstNameOf } from "../../lib/names.ts";
import { type FlowEvent, startsAboutVisit } from "../../policy/flow-words.ts";
import { fallsOf, followsOf, type FlowDefinition, type FlowStep } from "../../policy/flows.ts";
import { hindiDate } from "../../policy/hindi-dates.ts";
import type { HindiParams } from "../../policy/hindi-messages.ts";
import { consentOfOwn, isOwnMessage, type OwnMessageId, type OwnMessageKind } from "../../policy/own-messages.ts";
import type { UntrueNow } from "../../policy/time-words.ts";
import { isTimed } from "../../policy/timed-messages.ts";
import { visitAheadSql } from "../messages/calls-that-hold.ts";
import { latestConsentSql } from "../privacy/consents.ts";
import { hearsOfTheirOwnSql } from "../privacy/own-visit-messages.ts";
import { isOfReplacedSql, isOfStandingSql } from "./made-facts.ts";
import { versionOf } from "./runs.ts";
import { definitionOf } from "./sharing.ts";
import { isPromotional, messageKindOf } from "./step-kinds.ts";
import { stillGoes } from "./still-goes.ts";

/** The message ops wrote that a queued one goes in the words of. */
export interface OwnSend {
  readonly id: OwnMessageId;
  readonly kind: OwnMessageKind;
  /** The code's message it was copied from, which says what its details are; null for one of ops' own. */
  readonly copiedFrom: TemplateName | null;
  /** The visit its run is about; null where that is about none. */
  readonly visitId: string | null;
  /** Whether that one stands and is still to come. */
  readonly visitAhead: boolean;
  /** The times its words may not name, where it waited for the hours and goes the day after it fell due. */
  readonly untrue: UntrueNow;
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
  readonly late_from: string | null;
}

interface StepRow {
  /** Whether ops stopped whoever was in its flow once it was written, or its own run as it was, though the flow is on again. */
  readonly stopped: number;
  readonly flow_id: string;
  readonly event: FlowEvent;
  readonly subject_kind: string;
  readonly subject_id: string;
  readonly template: string | null;
  readonly off: number | null;
  readonly kind: OwnMessageKind | null;
  readonly copied_from: string | null;
  /** Whether ops made the flow. */
  readonly is_made: number;
  /** Its version, where the visit that started it was called off since; null elsewhere. */
  readonly called_off: string | null;
  /** Whether another visit took that one's place, so that nobody is told it was called off. */
  readonly replaced: number;
  readonly visit_ahead: number;
}

/** Whether a step is one a version comes to as a visit is called off: by a fall-off, or after a check of it. */
function isForCalledOff(flow: FlowDefinition, step: string): boolean {
  const steps = new Map(flow.steps.map((each) => [each.id, each]));
  const reached = new Set<string>();
  const left = [
    ...fallsOf(flow).flatMap((fall) => (fall.happens === "visit_called_off" && "next" in fall ? [fall.next] : [])),
    ...flow.steps.flatMap((each) =>
      each.kind === "branch" ? waysWhenCalledOff(each).flatMap(({ next, isForIt }) => (isForIt ? [next] : [])) : [],
    ),
  ];
  for (let id = left.pop(); id !== undefined; id = left.pop()) {
    const at = steps.get(id);
    if (at === undefined || reached.has(id)) continue;
    reached.add(id);
    left.push(...(at.kind === "branch" ? waysWhenCalledOff(at).map(({ next }) => next) : followsOf(at)));
  }
  return reached.has(step);
}

/**
 * The ways out of a check that may be taken where the visit was called off: none that asks that it stands, nor any after
 * one that asks this alone. `isForIt` where it is taken because of that: it asks this, or comes after one that asks the
 * other.
 */
function waysWhenCalledOff({ paths, otherwise }: Extract<FlowStep, { kind: "branch" }>) {
  const asks = (when: (typeof paths)[number]["when"], part: "fact" | "not") =>
    when.some((each) => part in each && (each as Readonly<Record<string, unknown>>)[part] === "visit_cancelled");
  const ways: { readonly next: string; readonly isForIt: boolean }[] = [];
  let isPastStanding = false;
  for (const { when, next } of [...paths, { when: [], next: otherwise }]) {
    if (asks(when, "not")) {
      isPastStanding = true;
      continue;
    }
    const isAsked = asks(when, "fact");
    ways.push({ next, isForIt: isAsked || isPastStanding });
    if (isAsked && when.length === 1) break;
  }
  return ways;
}

const CALLED_OFF = "its visit was called off";
/** Whether the visit a message's run is about was called off since, and its step is not for that. */
function isCalledOff({ called_off: version, replaced }: StepRow, step: string): boolean {
  const flow = version === null ? null : definitionOf(version);
  return version !== null && (replaced === 1 || flow === null || !isForCalledOff(flow, step));
}

/** The step a queued message is of, in the version its run is on now, with the message ops wrote that the step names. */
const stepOfRun = (
  db: D1Database,
  runId: string,
  { flow_step, created_at }: Queued,
  now: Date,
): Promise<StepRow | null> =>
  db
    .prepare(
      `SELECT EXISTS (SELECT 1 FROM audit_log a WHERE a.subject_kind = 'flow' AND a.subject_id = r.flow_id
           AND a.action = 'flow.off' AND a.detail ->> '$.stopped' = 1 AND (a.at >= ?3 OR a.at = r.ended_at)) AS stopped,
         r.flow_id, r.event, r.subject_kind, r.subject_id, s.value ->> '$.template' AS template,
         s.value ->> '$.off' AS off, m.kind, m.copied_from,
         (SELECT f.made_at IS NOT NULL FROM flows f WHERE f.id = r.flow_id) AS is_made,
         ${isOfReplacedSql("r")} AS replaced, ${visitAheadSql("r", "?4")} AS visit_ahead,
         CASE WHEN ${isOfStandingSql("r")} AND r.subject_kind = 'appointment' AND EXISTS (
           SELECT 1 FROM appointments a WHERE a.id = r.subject_id AND a.status = 'cancelled') THEN v.definition END AS called_off
       FROM flow_runs r JOIN flow_versions v ON v.flow_id = r.flow_id AND v.version = ${versionOf("r")}
         LEFT JOIN json_each(v.definition, '$.steps') s ON s.value ->> '$.id' = ?2
         LEFT JOIN flow_messages m ON m.id = s.value ->> '$.template'
       WHERE r.id = ?1`,
    )
    .bind(runId, flow_step, created_at, now.toISOString())
    .first<StepRow>();

/**
 * The message ops wrote that a queued one goes in the words of, or why it does not go; null for one of the code's, which
 * goes as it always has.
 */
export async function ownSendOf(db: D1Database, queued: Queued, now: Date): Promise<OwnSend | Skip | null> {
  const isOwnKind = queued.kind === "flow_message";
  const { flow_run_id: runId } = queued;
  if (runId === null) return isOwnKind ? { skip: "no flow sends it" } : null;
  const found = await stepOfRun(db, runId, queued, now);
  const id = found?.template ?? "";
  const isOff = found !== null && isCalledOff(found, queued.flow_step ?? "");
  // The code's own in a flow a release brought is held by what the message says, where it is composed.
  if (isOff && found.is_made === 1 && !isOwnMessage(id)) return { skip: CALLED_OFF };
  if (found === null || !isOwnMessage(id)) return isOwnKind ? { skip: "its flow no longer sends it" } : null;
  if (found.stopped === 1) return { skip: "they were stopped with its flow" };
  if (found.off !== null) return { skip: "its step is off" };
  const { kind, copied_from: from } = found;
  if (kind === null || (from !== null && !isTimed(from))) return { skip: "the message is not there" };
  const own = { kind, copiedFrom: from };
  if (messageKindOf({ template: id, own: { ...own, hasWords: true } }) !== queued.kind) {
    return { skip: "its step now sends another message" };
  }
  let untrue: UntrueNow = {};
  // A copy of one of the code's that tells of a visit is held to its day as the first is, where it is composed.
  if (from === null || isPromotional({ template: id, own: { ...own, hasWords: true } })) {
    const by = { flow: found.flow_id, runId, step: queued.flow_step ?? "" };
    const wasHeld = queued.late_from !== null;
    const stands = await stillGoes(db, { ...by, writtenAt: queued.created_at, wasHeld }, now);
    if ("skip" in stands) return stands;
    untrue = stands.untrue;
  }
  if (isOff) return { skip: CALLED_OFF };
  const isAboutVisit = found.subject_kind === "appointment" && startsAboutVisit(found.event);
  return { id, ...own, visitId: isAboutVisit ? found.subject_id : null, visitAhead: found.visit_ahead === 1, untrue };
}

/** A message of ops' own as it goes to one person. */
interface Composed {
  readonly template: OwnMessageId;
  readonly params: string[];
  readonly hindi: HindiParams;
  readonly untrue: UntrueNow;
}

/**
 * Why its words would be untrue now, by the day of a visit that stands: those of a message before one name its day, and
 * after it "today" is the visit's own, and "tomorrow" may be of anything. One written before the visit began means the
 * visit by both. "Soon" and a count of hours are nobody's day, and may be of something else.
 */
function untrueOfVisit(start: Date, { written, now }: { readonly written: string; readonly now: Date }): UntrueNow {
  const [day, today] = [indiaDate(start), indiaDate(now)];
  if (start <= now) {
    const begun = new Date(written) < start ? { tomorrow: "the visit has begun", today: "the visit has begun" } : {};
    return day === today ? begun : { ...begun, today: "the visit was on an earlier day" };
  }
  return {
    ...(day === today ? {} : { today: "the visit is not today" }),
    ...(day === addDays(today, 1) ? {} : { tomorrow: "the visit is not tomorrow" }),
  };
}

/**
 * What the words of ops' own may say to a person, by the numbers `OWN_DETAILS` gives: their first name, the day of the
 * visit, though it was cancelled, and the booking page. One there is nothing for is left empty, and words that say it do
 * not go. None is composed for someone who does not hear of its kind, which is read here again.
 */
export async function composeOwnMessage(
  db: D1Database,
  { id, kind, visitId }: Pick<OwnSend, "id" | "kind" | "visitId">,
  {
    personId,
    origin,
    ...at
  }: { readonly personId: string; readonly origin: string; readonly written: string; readonly now: Date },
): Promise<Composed | Skip> {
  const ofVisits = visitId === null ? hearsOfTheirOwnSql("p.id") : `NOT ${saidNoToVisitsSql("p.id")}`;
  const agreed = kind === "visit" ? ofVisits : `COALESCE(${latestConsentSql("p.id", consentOfOwn(kind))}, 0)`;
  const person = await db
    .prepare(
      `SELECT p.name, ${agreed} AS agreed, ${askedNotSql("p.id")} AS asked_not,
         a.window_start AS visit_at, COALESCE(${statusNotIn("a.status", VISIT_CALLED_OFF)}, 0) AS stands
       FROM people p LEFT JOIN appointments a ON a.id = ?2 AND a.person_id = p.id AND a.deleted_at IS NULL
       WHERE p.id = ?1 AND p.erased_at IS NULL`,
    )
    .bind(personId, visitId)
    .first<{ name: string; agreed: number; asked_not: number; visit_at: string | null; stands: number }>();
  if (person === null) return { skip: "the client is erased" };
  if (person.agreed !== 1) return { skip: "no consent to its kind of message" };
  if (kind === "promotional" && person.asked_not === 1) return { skip: "they asked not to be contacted" };
  const start = person.visit_at === null ? null : new Date(person.visit_at);
  const day = start === null ? null : indiaDate(start);
  return {
    untrue: start === null || person.stands === 0 ? {} : untrueOfVisit(start, at),
    template: id,
    params: [firstNameOf(person.name), day === null ? "" : shortDate(day), `${origin}/book`],
    hindi: day === null ? {} : { 2: hindiDate(day) },
  };
}
