// How a flow's open runs are read (docs/decisions/0439-the-flow-engine.md): each with its place, its steps done, whether and
// how its person can be reached, and every fact its flow asks, all as they stand now.

import { askedNotSql, stoppedOnCallSql } from "../../lib/asked-not.ts";
import { hasNumberSql } from "../../lib/mobile.ts";
import type { SqlValue } from "../../lib/sql.ts";
import type { Answers } from "../../policy/calls.ts";
import type { Span } from "../../policy/flow-times.ts";
import type { FlowFact, RunNow } from "../../policy/flow-walk.ts";
import { mayBeCalledSql } from "../messages/call-stops.ts";
import { heldByCallSql, visitAheadSql } from "../messages/calls-that-hold.ts";
import { reminderHourCame } from "../cities/city-rules.ts";
import { latestConsentSql } from "../privacy/consents.ts";
import { hearsOfRunSql, saidNoToVisitsSql } from "../privacy/own-visit-messages.ts";
import type { Pass, Source } from "./pass.ts";
import { lastPromotionTime } from "../../policy/promotion-times.ts";
import { isHourTooLate } from "./promotion-hours.ts";
import { promotionsSince, promotionsSql, promotionsWaitingSql } from "./promotions.ts";
import { leftOf, stepOf, versionOf } from "./runs.ts";
import { onceBySql, type StepKind } from "./step-kinds.ts";

/** Binds a value, and answers its placeholder. */
export type Bind = (value: SqlValue) => string;

type MomentName = "visit" | "service_due" | "credits_end" | "trigger";

/** What a flow's runs are read with, as SQL over `r`, the run, and `p`, its person. */
export interface RunReads {
  /** Joined after them. */
  readonly joins?: string;
  /** Whether what started the run still stands: one that does not is left as it is, and may stand again. */
  readonly stands: string;
  /** Whose reminder hour is asked. */
  readonly city: string;
  /** What its messages are about; the run's own subject without one. */
  readonly about?: string;
  /** The moment its waits count from, by name; the run's own without `sql`. */
  readonly moment: {
    readonly name: MomentName;
    readonly sql?: string;
    /** Its name by what started the run, where that says; null for one that has none. */
    readonly of?: (event: string) => MomentName | null;
  };
  /** When what it is about was there. */
  readonly since?: string;
  /** Which messages `m` went about the same: those about the run's subject without one. */
  readonly sent?: string;
  readonly facts: Readonly<Partial<Record<FlowFact, string>>>;
  /** A step done by the write that started the run, where the walk begins. */
  readonly known?: { readonly step: string; readonly result: string; readonly at: string };
  /** What a message already written still stands by, and counts from, where that is not what a new one would. */
  readonly asSent?: Pick<RunReads, "stands" | "moment">;
}

type Row = Readonly<Record<string, string | number | null>>;

/** A run as it is read. */
export interface OpenRun {
  readonly id: string;
  readonly version: number;
  readonly personId: string;
  readonly standsAt: string | null;
  /** The step a fall-off took it from. */
  readonly left: string | null;
  /** What was told of the client and not looked at yet, as this was read. */
  readonly told: readonly string[];
  readonly about: { readonly kind: string; readonly id: string };
  readonly from: string | undefined;
  readonly now: Omit<RunNow, "sentAt" | "gone">;
  readonly lastSent: ReadonlyMap<string, Date>;
  /** When each last left, whenever it was written; read only for a message a call held. */
  readonly lastLeft: ReadonlyMap<string, Date>;
  /** How many promotional messages of any flow they were sent in the last day. */
  readonly promotions: number;
  /** Those of them that wait to go since the day before. */
  readonly promotionsWaiting: number;
  readonly reach: Parameters<StepKind["ask"]>[1];
}

const text = (row: Row, column: string): string => String(row[column] ?? "");
const dateOf = (value: string | number | null | undefined): Date | null =>
  typeof value === "string" ? new Date(value) : null;

interface DoneStep {
  readonly step: string;
  readonly state: "waiting" | "done";
  readonly result: string | null;
  readonly at: string;
}

function runOf(row: Row, reads: RunReads): OpenRun {
  const steps = JSON.parse(text(row, "steps")) as DoneStep[];
  const done = new Map(
    steps.flatMap(({ step, result, at }) => (result === null ? [] : [[step, { result, at: new Date(at) }] as const])),
  );
  const knownAt = dateOf(row.known_at);
  const { known, moment } = reads;
  if (known !== undefined && typeof row.known_result === "string" && knownAt !== null)
    done.set(known.step, { result: row.known_result, at: knownAt });
  const at = dateOf(row.moment);
  const name = moment.of === undefined ? moment.name : moment.of(text(row, "event"));
  const asked = Object.keys(reads.facts) as FlowFact[];
  const consents = [
    ...(row.launches_agreed === 1 ? (["agreed_to_launches"] as const) : []),
    ...(row.hears_of_visits === 1 ? (["agreed_to_visits"] as const) : []),
  ];
  // A flow that reads a consent its own way is held to that.
  const facts = [
    ...asked.filter((fact) => row[`is_${fact}`] === 1),
    ...consents.filter((consent) => !asked.includes(consent)),
  ];
  const datesOf = (column: string) =>
    new Map(
      Object.entries(JSON.parse(text(row, column) || "{}") as Record<string, string>).map(([kind, last]) => [
        kind,
        new Date(last),
      ]),
    );
  return {
    id: text(row, "id"),
    version: Number(row.version),
    personId: text(row, "person_id"),
    standsAt: row.step === null ? null : text(row, "step"),
    left: row.step_left === null ? null : text(row, "step_left"),
    told: JSON.parse(text(row, "told")) as string[],
    about: { kind: text(row, "subject_kind"), id: text(row, "about") },
    from: known?.step,
    now: {
      event: text(row, "event") as RunNow["event"],
      moments: { trigger: dateOf(row.moment_at) ?? undefined, ...(at === null || name === null ? {} : { [name]: at }) },
      since: dateOf(row.since),
      wroteAt: dateOf(row.wrote_at),
      enteredAt: dateOf(row.started_at),
      facts: new Set(facts),
      done,
      waiting: new Set(steps.filter(({ state }) => state === "waiting").map(({ step }) => step)),
      answers: new Map(Object.entries(JSON.parse(text(row, "answers")) as Record<string, Answers>)),
    },
    lastSent: datesOf("sent"),
    lastLeft: datesOf("last_left"),
    promotions: Number(row.promotions),
    promotionsWaiting: Number(row.promotions_waiting),
    reach: {
      erased: row.erased === 1,
      hasNumber: row.has_number === 1,
      askedNot: row.asked_not === 1,
      mayBeCalled: row.may_be_called === 1,
      heldByCall: row.held_by_call === 1,
      visitAhead: row.visit_ahead === 1,
      hearsOfVisits: row.hears_of_visits === 1,
      saidNoToVisits: row.said_no_to_visits === 1,
      stoppedOnCall: row.stopped_on_call === 1,
      agreedToLaunches: row.launches_agreed === 1,
      hourCame: row.hour_came === 1,
      hourTooLate: row.hour_too_late === 1,
    },
  };
}

/** The waits a run stands at with nothing left before them, and what its moment must be before for one to have come. */
export interface Later {
  readonly waits: readonly string[];
  readonly before: string;
}

/** A wait of a version, and what the instant it counts from must be before for its time to have come. */
export interface NotYet {
  readonly version: number;
  readonly step: string;
  readonly from: "trigger" | MomentName | { readonly step: string };
  readonly before: string;
}

/**
 * Which of a flow's open runs are read: those whose moment is in a span, every one but those at a later wait, or at one
 * whose time has not come, one by its ID, some people's, those that stand at some steps, or those a result may move on:
 * all but a run whose own step still waits, or that no result has moved and that stands at one of the waits given. One
 * whose message is being sent is read ended or not, as the pass that wrote it may have ended it, and with only what was
 * sent before that message, but for `lastLeft` where a call held it.
 */
export type Which =
  | Span
  | { readonly run: string }
  | { readonly people: readonly string[] }
  | { readonly standing: readonly string[] }
  | { readonly later: Later }
  | { readonly notYet: readonly NotYet[] }
  | { readonly afterResults: readonly string[] }
  | { readonly sending: string; readonly writtenAt: string; readonly wasHeld: boolean }
  | "every";

/** The run's own moment, the one its flow is read with, or an earlier step, as the SQL below tells them apart. */
function countedFrom(from: NotYet["from"]): string {
  if (typeof from === "object") return `step ${from.step}`;
  return from === "trigger" ? from : "moment";
}

/** When a step of the run `r` was done, or a wait of it that counts from none first come to; null for neither. */
const doneAt = (step: string): string =>
  `(SELECT d.at FROM flow_steps_done d WHERE d.run_id = r.id AND d.step = ${step})`;

function whichSql(which: Which, moment: string, bind: Bind): string {
  if (which === "every") return "1 = 1";
  if ("later" in which) {
    const { waits, before } = which.later;
    const standsLater = `${stepOf("r")} IN (SELECT value FROM json_each(${bind(JSON.stringify(waits))}))`;
    return `(${stepOf("r")} IS NULL OR NOT ${standsLater} OR ${moment} < ${bind(before)})`;
  }
  if ("afterResults" in which) {
    const hasStep = (rule: string) => `EXISTS (SELECT 1 FROM flow_steps_done w WHERE w.run_id = r.id AND ${rule})`;
    const waits = bind(JSON.stringify(which.afterResults));
    return `NOT ${hasStep(`w.step = ${stepOf("r")} AND w.state = 'waiting'`)} AND (${stepOf("r")} IS NULL
      OR ${stepOf("r")} NOT IN (SELECT value FROM json_each(${waits})) OR ${hasStep("w.kind <> 'message' AND w.state = 'done'")})`;
  }
  if ("notYet" in which) {
    const waits = bind(JSON.stringify(which.notYet.map(({ from, ...wait }) => ({ ...wait, from: countedFrom(from) }))));
    return `NOT EXISTS (SELECT 1 FROM json_each(${waits}) w
      WHERE w.value ->> '$.version' = ${versionOf("r")} AND w.value ->> '$.step' = ${stepOf("r")}
        AND CASE w.value ->> '$.from' WHEN 'trigger' THEN r.moment_at WHEN 'moment' THEN ${moment}
          ELSE COALESCE(${doneAt("substr(w.value ->> '$.from', 6)")}, ${doneAt("w.value ->> '$.step'")})
          END >= w.value ->> '$.before')`;
  }
  if ("run" in which) return `r.id = ${bind(which.run)}`;
  if ("sending" in which) return `r.id = ${bind(which.sending)}`;
  if ("people" in which) return `r.person_id IN (SELECT value FROM json_each(${bind(JSON.stringify(which.people))}))`;
  if ("standing" in which)
    return `${stepOf("r")} IN (SELECT value FROM json_each(${bind(JSON.stringify(which.standing))}))`;
  const { from, to } = which;
  return `${from === null ? "" : `r.moment_at >= ${bind(from)} AND `}r.moment_at < ${bind(to)}`;
}

/** Whether what started a run still stands, as any of the sources reads it. `run` names its columns in the SQL around it. */
export function standsSql(
  pass: Pass,
  sources: readonly Source[],
  run: { readonly id: string; readonly flow: string },
  bind: Bind,
): string {
  // Once for each flow and way it is read: flows ops made are all read one way.
  const ways = sources.filter(
    ({ flow, reads }, at) => sources.findIndex((other) => other.flow === flow && other.reads === reads) === at,
  );
  const each = ways.map((source) => {
    const { joins = "", stands } = source.reads(pass, bind);
    return `(${run.flow} = ${bind(source.flow)} AND EXISTS (SELECT 1 FROM flow_runs r JOIN people p ON p.id = r.person_id ${joins}
      WHERE r.id = ${run.id} AND ${stands}))`;
  });
  return each.length === 0 ? "0" : `(${each.join(" OR ")})`;
}

/** When the person of the run `r` last wrote to us, in any chat of theirs. */
export const wroteAtSql = (r: string): string =>
  `(SELECT MAX(w.last_inbound_at) FROM conversations w INDEXED BY conversations_by_person WHERE w.person_id = ${r}.person_id)`;

/** The open runs that still stand, the earliest first and then by client, each with its facts as they are now. */
export async function openRuns(pass: Pass, source: Source, which: Which): Promise<OpenRun[]> {
  const values: SqlValue[] = [];
  const bind: Bind = (value) => `?${String(values.push(value))}`;
  const each = source.reads(pass, bind);
  const isSending = which !== "every" && "sending" in which;
  const reads = isSending ? { ...each, ...each.asSent } : each;
  const came = reminderHourCame(reads.city, values.length + 1, pass.hours, pass.now);
  values.push(...(came?.values ?? []));
  const isAnyTooLate = isHourTooLate(pass);
  const inTime = isAnyTooLate
    ? reminderHourCame(reads.city, values.length + 1, pass.hours, lastPromotionTime(pass.promotionTimes, pass.now))
    : null;
  values.push(...(inTime?.values ?? []));
  const tooLate = isAnyTooLate ? `NOT ${inTime?.sql ?? "0"}` : "0";
  const { known, sent = "m.subject_id = r.subject_id" } = reads;
  const sentBefore = isSending ? ` AND m.created_at < ${bind(which.writtenAt)}` : "";
  const lastBy = (at: string, rule: string) =>
    `(SELECT json_group_object(each.once, each.at) FROM (SELECT ${onceBySql("m")} AS once, MAX(${at}) AS at
           FROM outbound_messages m WHERE (${sent})${rule} AND (m.kind <> 'flow_message' OR EXISTS (
             SELECT 1 FROM flow_runs o WHERE o.id = m.flow_run_id AND o.flow_id = r.flow_id)) GROUP BY once) each)`;
  const lastLeft = isSending && which.wasHeld ? `, ${lastBy("m.sent_at", " AND m.state = 'sent'")} AS last_left` : "";
  const facts = Object.entries(reads.facts).map(([fact, sql]) => `, ${sql} AS is_${fact}`);
  const { results } = await pass.db
    .prepare(
      `SELECT r.id, ${versionOf("r")} AS version, r.event, r.person_id, ${stepOf("r")} AS step, ${leftOf("r")} AS step_left, r.subject_kind, r.moment_at, r.started_at,
         ${reads.about ?? "r.subject_id"} AS about, ${reads.moment.sql ?? "r.moment_at"} AS moment,
         ${reads.since ?? "NULL"} AS since, ${known?.result ?? "NULL"} AS known_result, ${known?.at ?? "NULL"} AS known_at,
         (SELECT json_group_array(json_object('step', d.step, 'state', d.state, 'result', d.result, 'at', d.at))
           FROM flow_steps_done d WHERE d.run_id = r.id) AS steps,
         (SELECT json_group_object(c.flow_step, json(c.answers)) FROM calls c
           WHERE c.flow_run_id = r.id AND c.answers IS NOT NULL) AS answers,
         (SELECT json_group_array(e.id) FROM flow_events e WHERE e.person_id = r.person_id) AS told,
         ${lastBy("m.created_at", sentBefore)} AS sent${lastLeft},
         ${wroteAtSql("r")} AS wrote_at, ${promotionsSql("r.person_id", bind(promotionsSince(pass.now)))} AS promotions,
         ${promotionsWaitingSql("r.person_id", bind(promotionsSince(pass.now)))} AS promotions_waiting,
         p.erased_at IS NOT NULL AS erased, ${hasNumberSql("p.mobile_e164")} AS has_number,
         ${askedNotSql("p.id")} AS asked_not, ${mayBeCalledSql("p.id")} AS may_be_called,
         ${heldByCallSql("p.id")} AS held_by_call, ${stoppedOnCallSql("p.id")} AS stopped_on_call,
         ${visitAheadSql("r", bind(pass.now.toISOString()))} AS visit_ahead,
         ${hearsOfRunSql("r", "p.id")} AS hears_of_visits, ${saidNoToVisitsSql("p.id")} AS said_no_to_visits,
         ${latestConsentSql("p.id", "whatsapp_launches")} AS launches_agreed, ${came?.sql ?? "0"} AS hour_came,
         ${tooLate} AS hour_too_late
         ${facts.join("")}
       FROM flow_runs r JOIN people p ON p.id = r.person_id ${reads.joins ?? ""}
       WHERE r.flow_id = ${bind(source.flow)} ${isSending ? "" : "AND r.ended_at IS NULL "}AND ${whichSql(which, reads.moment.sql ?? "r.moment_at", bind)} AND ${reads.stands}
       ORDER BY r.counted_from, r.person_id, r.id`,
    )
    .bind(...values)
    .all<Row>();
  return results.map((row) => runOf(row, reads));
}
