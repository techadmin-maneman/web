// The writes of a flow's runs (docs/decisions/0439-the-flow-engine.md): a run entered from the records, its steps
// settled, and a run ended. Every write may be made again, or by two passes at once, and does nothing the second time:
// a run is kept once by what it counts from, and a step once in its run, with its message written beside it alone.

import type { MessageKind } from "../../config/message-kinds.ts";
import type { SqlValue } from "../../lib/sql.ts";
import { NOT_CALLED } from "../../policy/calls.ts";
import { NOTHING_CAME } from "../../policy/flow-walk.ts";
import { ENGINE, ENGINE_BEFORE, type FlowDefinition, type FlowStep } from "../../policy/flows.ts";
import { PERSON_LIMITS } from "../../policy/person-limits.ts";
import { queueFlowMessages } from "../messages/queued-messages.ts";
import { promotionsSince, promotionsSql } from "./promotions.ts";
import { NO_PLACE, placeSet, stepOf, versionOf } from "./run-places.ts";
import { tellsOfVisitSql } from "./step-kinds.ts";

export { leftOf, NO_PLACE, placeSet, stepOf, versionOf } from "./run-places.ts";

/** How many runs a pass enters; the next pass takes the rest. */
export const ENTERED_PER_PASS = 500;

/** What a flow is entered from, as SQL: a SELECT giving each start its columns, its own values bound from ?5 on. */
export interface Starts {
  /** person_id, subject_kind, subject_id, event, counted_from, moment_at and came_at, when what starts it was recorded. */
  readonly sql: string;
  readonly values: readonly SqlValue[];
  /** Which events end the runs about the same subject that began before; without it each does, whenever they began. */
  readonly ends?: (event: string) => boolean;
}

type EnteredFlow = { readonly id: string; readonly version: number };

/** What a technician does on the day: the only messages that go at once in a flow that has timed ones as well. */
const TECHNICIANS_WORD =
  "('technician_on_the_way', 'technician_at_gate', 'technician_running_late', 'technician_arrived')";

/** Whether the run `r` is no visit's own in the visit day, but one a technician's word began (./after-messages.ts). */
export const isOfAWord = (r: string): string => `(${r}.flow_id = 'day' AND ${r}.event IN ${TECHNICIANS_WORD})`;

/** The newest version of flow ?1 the release before can run, or the one entered, ?2, where it can run none. */
export const READABLE = `(SELECT COALESCE(MAX(v.version), ?2) FROM flow_versions v
  WHERE v.flow_id = ?1 AND v.live_at IS NOT NULL AND v.version <= ?2 AND v.engine <= ${String(ENGINE_BEFORE)})`;

/**
 * A flow whose people by a start are left to it, as `flows.had_by` keeps it: those it took, or who came, from `from`, when
 * this one went off, until `to`, when it went on or was published. Being in it is what tells them from those it did not
 * take, whatever starts it had when.
 */
export interface HadBy {
  readonly flow: string;
  readonly event: string;
  readonly from: string;
  readonly to: string;
  /** Whether both are flows ops made, which count a start alike; else a run about the same subject is of the same start. */
  readonly alike: boolean;
}

/** What comes with a day that is worked out, so moves with ops' figures: when the other flow took them is what stands. */
export const WORKED_OUT = ["service_due", "credits_ending"] as const;
const BY_DAY = `(${WORKED_OUT.map((event) => `'${event}'`).join(", ")})`;

/** The steps a step leads to, as the rows of `json_tree` over it. */
const LEADS_ON = "next.key IN ('next', 'if_past', 'if_none', 'otherwise') AND next.type = 'text'";

/** Whether the step `w` is a wait of days before the visit: one of hours leaves a visit moved to the flow that is on. */
const DAYS_BEFORE = "(w.value ->> '$.until.before' = 'visit' AND w.value -> '$.until.by.days' IS NOT NULL)";

/**
 * Whether the run `o`, on the version `fv`, is before such a wait still, wherever the visit is moved, and that leads at
 * once to a message that tells of the visit: `eve` is whether the last wait on the way was one.
 */
const waitsForVisit = (o: string): string =>
  `(${o}.ended_at IS NULL AND EXISTS (WITH RECURSIVE ahead (id, eve) AS (
      SELECT COALESCE(${stepOf(o)}, fv.definition ->> '$.steps[0].id'), 0
      UNION SELECT next.atom, IIF(w.value ->> '$.kind' = 'wait', ${DAYS_BEFORE}, ahead.eve)
        FROM ahead JOIN json_each(fv.definition, '$.steps') w ON w.value ->> '$.id' = ahead.id
        JOIN json_tree(w.value) next ON ${LEADS_ON})
    SELECT 1 FROM ahead JOIN json_each(fv.definition, '$.steps') told ON told.value ->> '$.id' = ahead.id
    WHERE ahead.eve AND ${tellsOfVisitSql("told")}))`;

/** Whether it has told of the visit since `since`, by what such a wait leads to at once, but for one that never went. */
const toldOfVisit = (o: string, since: string): string =>
  `EXISTS (WITH RECURSIVE led (id) AS (
      SELECT w.value ->> '$.next' FROM json_each(fv.definition, '$.steps') w WHERE ${DAYS_BEFORE}
      UNION SELECT next.atom FROM led JOIN json_each(fv.definition, '$.steps') went
          ON went.value ->> '$.id' = led.id AND went.value ->> '$.kind' <> 'wait'
        JOIN json_tree(went.value) next ON ${LEADS_ON})
    SELECT 1 FROM led JOIN flow_steps_done d ON d.run_id = ${o}.id AND d.step = led.id
      JOIN json_each(fv.definition, '$.steps') told ON told.value ->> '$.id' = led.id AND ${tellsOfVisitSql("told")}
    WHERE d.at >= ${since} AND d.result NOT IN ('not_sent', 'failed') AND NOT EXISTS (
      SELECT 1 FROM outbound_messages m WHERE m.id = d.made_id AND m.state IN ('skipped', 'failed')))`;

/**
 * Whether the start `s` is a visit moved that the run `o` of a flow ops made goes on with: one whose reminder of the visit
 * was still to come as it was moved follows it wherever that is (./following-visits.ts), though it took an earlier move
 * alone. One past it, or that has none, tells nothing of the new time, so leaves the move to others, and so does one whose
 * version starts by no move, or one its client was taken out of. A visit moved is one booked to a flow a release brought that has
 * had no run of it (./visit-day.ts).
 */
const followsMove = (o: string, s: string): string =>
  `(${s}.event IN ('visit_booked', 'visit_moved') AND ${o}.subject_id = ${s}.subject_id
    AND (${o}.ended_at IS NULL OR ${o}.ended_at >= ${s}.came_at) AND ${o}.outcome IS NOT 'left'
    AND EXISTS (SELECT 1 FROM flows ff JOIN flow_versions fv ON fv.flow_id = ff.id
      JOIN json_each(fv.definition, '$.starts') ON json_each.value ->> '$.event' = 'visit_moved'
      WHERE ff.id = ${o}.flow_id AND ff.made_at IS NOT NULL AND fv.version = ${versionOf(o)}
        AND (${waitsForVisit(o)} OR ${toldOfVisit(o, `${s}.came_at`)})))`;

/** Whether the time `at` is in the stretch `flows.had_by` keeps. */
const whileHad = (at: string): string =>
  `(${at} >= json_each.value ->> '$.from' AND ${at} <= json_each.value ->> '$.to')`;

/**
 * Whether the start `s` is in another flow that took it while flow ?1 was off, or that had it as it came about then,
 * though it was told of late (./sharing.ts). A flow a release brought and one ops made may each know the same start by a
 * subject of its own: a person's mark as wearing a patch of theirs is one, and their free visits by the day they end. A
 * visit one ops made took by a move of then stays there wherever it is moved later, while it is still in it.
 */
export const tookBesideSql = (s: string): string =>
  `EXISTS (SELECT 1 FROM flows me JOIN json_each(me.had_by) JOIN flow_runs o
     ON o.flow_id = json_each.value ->> '$.flow' AND o.person_id = ${s}.person_id
     WHERE me.id = ?1 AND (json_each.value ->> '$.event' = ${s}.event OR (json_each.value ->> '$.alike' = 0
         AND json_each.value ->> '$.event' = 'visit_moved' AND ${s}.event = 'visit_booked'))
       AND (${whileHad("o.started_at")}
         OR (${s}.event NOT IN ${BY_DAY} AND (${whileHad(`${s}.came_at`)} OR ${whileHad("o.moment_at")})))
       AND (o.started_at >= ${s}.came_at OR ${s}.event IN ${BY_DAY} OR ${followsMove("o", s)})
       AND (o.event = ${s}.event OR ${s}.event IN ('visit_booked', 'visit_moved'))
       AND (o.counted_from = ${s}.counted_from OR ${followsMove("o", s)}
         OR (${s}.subject_kind = 'lead' AND o.subject_id = ${s}.subject_id AND o.counted_from > ${s}.counted_from) OR (json_each.value ->> '$.alike' = 0
         AND (o.subject_id = ${s}.subject_id OR ${s}.event = 'own_patch_marked'
           OR (${s}.event = 'credits_ending' AND (o.moment_at = ${s}.counted_from OR o.counted_from = ${s}.moment_at))))))`;

/**
 * Whether a flow ops made has the start `s`, which a flow a release brought would take: there is a run of it there, or that
 * flow is on with such a start and may not have looked since. ?3 is now.
 */
const TAKEN_BY_MADE = `(EXISTS (SELECT 1 FROM flow_runs o JOIN flows f ON f.id = o.flow_id AND f.made_at IS NOT NULL
      WHERE o.person_id = s.person_id AND ((o.subject_id = s.subject_id AND o.moment_at = s.came_at) OR ${followsMove("o", "s")}))
    OR (s.came_at > strftime('%Y-%m-%dT%H:%M:%fZ', ?3, '-2 minutes') AND EXISTS (SELECT 1 FROM flows f
      JOIN flow_versions v ON v.flow_id = f.id AND v.live_at IS NOT NULL
      JOIN json_each(v.definition, '$.starts') ON json_each.value ->> '$.event' = s.event
      WHERE f.made_at IS NOT NULL AND f.is_on = 1 AND v.version = (SELECT MAX(l.version) FROM flow_versions l
        WHERE l.flow_id = f.id AND l.live_at IS NOT NULL AND l.engine <= ${String(ENGINE)}))))`;

/** Whether the start `s` may be entered into flow ?1 now (`enterRuns`); ?3 is now. */
export const MAY_ENTER = `NOT EXISTS (SELECT 1 FROM flow_runs r WHERE r.flow_id = ?1 AND r.subject_id = s.subject_id
    AND r.counted_from = s.counted_from AND r.outcome IS NOT 'superseded')
  AND (EXISTS (SELECT 1 FROM flows f WHERE f.id = ?1
      AND (f.is_on = 1 OR (s.came_at < f.takes_until AND s.event NOT IN ${BY_DAY})))
    OR (EXISTS (SELECT 1 FROM flow_runs still JOIN flows f ON f.id = still.flow_id AND f.made_at IS NULL
      WHERE still.flow_id = ?1 AND still.subject_id = s.subject_id AND still.ended_at IS NULL
        AND NOT ${isOfAWord("still")}) AND NOT ${TAKEN_BY_MADE}))
  AND (s.came_at >= (SELECT f.begins_at FROM flows f WHERE f.id = ?1)
    OR EXISTS (SELECT 1 FROM flow_runs had WHERE had.flow_id = ?1 AND had.subject_id = s.subject_id
      AND NOT ${isOfAWord("had")}))
  AND NOT ${tookBesideSql("s")}`;

/**
 * The write that enters the runs, answering what each is about and counts from (`enterRuns`). Where the release before
 * cannot read their version, `version` is the newest it can, so a rollback leaves no run it passes over.
 */
export const entering = (db: D1Database, flow: EnteredFlow, starts: Starts, now: Date): D1PreparedStatement =>
  db
    .prepare(
      `INSERT INTO flow_runs (id, flow_id, version, on_version, person_id, subject_kind, subject_id, event,
         counted_from, moment_at, started_at)
       SELECT lower(hex(randomblob(16))), ?1, ${READABLE}, NULLIF(?2, ${READABLE}), s.person_id,
         s.subject_kind, s.subject_id, s.event, s.counted_from, s.moment_at, ?3
       FROM (${starts.sql}) s
       WHERE ${MAY_ENTER}
       LIMIT ?4
       ON CONFLICT (flow_id, subject_id, counted_from) DO UPDATE SET ended_at = NULL, outcome = NULL
         WHERE flow_runs.outcome = 'superseded'
       RETURNING subject_id, counted_from, event, moment_at`,
    )
    .bind(flow.id, flow.version, now.toISOString(), ENTERED_PER_PASS, ...starts.values);

/**
 * Enters a run for each start that has none, where it came about once the engine had the flow or the flow has had a run
 * about the same subject; into a flow that is off, only one that came about before it was, and none by a day that is worked
 * out, as ops' figures may bring that to before it (whoever had come was entered as it went off), or, in one a release brought,
 * whose run is still open, as a visit moved starts another, unless a flow in its place takes that start: in one ops made
 * they finish what they are in. What another flow took while it was off stays there. One about that subject that counts
 * from another time is superseded, but for one of the visit's day that a technician's word began, which counts from that
 * word; one superseded before is opened again where its start stands once more, with the steps it had done.
 */
export async function enterRuns(db: D1Database, flow: EnteredFlow, starts: Starts, now: Date): Promise<number> {
  const at = now.toISOString();
  type Entered = Readonly<Record<"subject_id" | "counted_from" | "event" | "moment_at", string>>;
  const { results } = await entering(db, flow, starts, now).all<Entered>();
  const ending = results.filter(({ event }) => starts.ends?.(event) ?? true);
  if (ending.length > 0) {
    await db
      .prepare(
        `UPDATE flow_runs SET ended_at = ?3, outcome = 'superseded', ${NO_PLACE}
         WHERE ended_at IS NULL AND id IN (SELECT r.id FROM json_each(?2) entered JOIN flow_runs r
           ON r.flow_id = ?1 AND r.subject_id = entered.value ->> '$.subject_id'
           WHERE r.counted_from <> entered.value ->> '$.counted_from'
             AND NOT ${isOfAWord("r")}
             AND (?4 = 0 OR r.moment_at <= entered.value ->> '$.moment_at'))`,
      )
      .bind(flow.id, JSON.stringify(ending), at, starts.ends === undefined ? 0 : 1)
      .run();
  }
  return results.length;
}

/** Where a run that holds a place stood as it was read, and what was told of its client and not looked at by then. */
interface Stood {
  readonly step: string | null;
  readonly told: readonly string[];
}

/** A write to a run: one with `stood` lands only while that still holds, or the next look would undo it. */
interface OfRun {
  readonly runId: string;
  readonly stood?: Stood;
}

/** A write to where a run is: one with `once` lands only where those steps were done, by this pass or another. */
interface Onward extends OfRun {
  readonly once?: readonly string[];
}

/** Whether every step the row `s` of what is written goes by is done in run `r`. */
const onceDone = (r: string, s: string): string =>
  `NOT EXISTS (SELECT 1 FROM json_each(${s}.value, '$.once') o
     WHERE NOT EXISTS (SELECT 1 FROM flow_steps_done d WHERE d.run_id = ${r}.id AND d.step = o.value))`;

/** Whether run `r` still stands as the row `s` of what is written has it. */
const stillStands = (r: string, s: string): string =>
  `(${s}.value -> '$.stood' IS NULL OR (${stepOf(r)} IS ${s}.value ->> '$.stood.step' AND NOT EXISTS (
     SELECT 1 FROM flow_events e WHERE e.person_id = ${r}.person_id
       AND e.id NOT IN (SELECT seen.value FROM json_each(${s}.value, '$.stood.told') seen))))`;

/** A step of a run a pass has settled. */
interface Settled extends OfRun {
  readonly step: string;
  readonly kind: FlowStep["kind"];
  readonly result: string;
  /** The message it sends; null where that went outside the run. */
  readonly message: {
    readonly id: string;
    readonly kind: MessageKind;
    readonly subject: { readonly kind: string; readonly id: string };
    /** Whether it is held to the day's limit of promotional ones. */
    readonly promotes?: boolean;
  } | null;
}

/** A step begun that waits for what comes of it, until `dueAt` at the longest. */
interface Begun extends OfRun {
  readonly step: string;
  readonly kind: string;
  readonly madeId: string | null;
  readonly dueAt: string;
  /** The last moment it may reach them; null for none. */
  readonly placeBy?: string | null;
  /** The time of the visit it is ahead of, as that stands; null for none. */
  readonly aheadOf?: string | null;
}

type EndOutcome = Extract<FlowDefinition["steps"][number], { kind: "end" }>["outcome"] | "left";

export interface PassWrites {
  /** How many promotional messages a person gets in a day: one over it is not written, nor its step. */
  readonly promotionsADay?: number;
  readonly settled: readonly Settled[];
  readonly begun?: readonly Begun[];
  /** Where a run stands, for each whose place changed. */
  readonly standing?: readonly (Onward & { readonly step: string; readonly left?: string | null })[];
  readonly ended?: readonly (Onward & { readonly outcome: EndOutcome })[];
}

interface PassWritten {
  /** The IDs of the messages it wrote, for the queue. */
  readonly messages: string[];
  /** The `madeId` of each step it wrote the row of: one that another pass wrote first is not here. */
  readonly made: ReadonlySet<string>;
}

/** Writes what a pass came to, in one batch. */
export async function writePass(db: D1Database, pass: PassWrites, now: Date): Promise<PassWritten> {
  const { settled, promotionsADay = PERSON_LIMITS.promotions, begun = [], standing = [], ended = [] } = pass;
  const at = now.toISOString();
  const steps = [
    ...settled.map(({ message, ...each }) => {
      const promotes = message?.promotes === true && each.result === "sent";
      return { ...each, state: "done", madeId: message?.id ?? null, dueAt: null, promotes };
    }),
    ...begun.map((each) => ({ ...each, state: "waiting", result: null })),
  ];
  const messages = settled.flatMap(({ runId, step, message }) =>
    message === null ? [] : [{ runId, step, ...message }],
  );
  const written = queueFlowMessages(db, messages, at);
  const batch = [
    db
      .prepare(
        `INSERT INTO flow_steps_done (run_id, step, kind, state, result, made_id, at, due_at, place_by, ahead_of)
         SELECT r.id, s.value ->> '$.step', s.value ->> '$.kind', s.value ->> '$.state', s.value ->> '$.result',
           s.value ->> '$.madeId', ?2, s.value ->> '$.dueAt', s.value ->> '$.placeBy', s.value ->> '$.aheadOf'
         FROM json_each(?1) s JOIN flow_runs r ON r.id = s.value ->> '$.runId'
         WHERE r.ended_at IS NULL AND ${stillStands("r", "s")}
           AND (s.value ->> '$.promotes' IS NOT 1 OR ${promotionsSql("r.person_id", "?3")} < ?4)
         ON CONFLICT (run_id, step) DO NOTHING RETURNING made_id AS id`,
      )
      .bind(JSON.stringify(steps), at, promotionsSince(now), promotionsADay),
    written,
    db
      .prepare(
        `UPDATE flow_runs SET ${placeSet("s.value ->> '$.step'", "s.value ->> '$.left'")},
           step_since = CASE WHEN s.value -> '$.stood' IS NULL THEN NULL
             WHEN ${stepOf("flow_runs")} IS s.value ->> '$.step' THEN flow_runs.step_since ELSE ?2 END
         FROM json_each(?1) s
         WHERE flow_runs.id = s.value ->> '$.runId' AND flow_runs.ended_at IS NULL AND ${stillStands("flow_runs", "s")}
           AND ${onceDone("flow_runs", "s")}`,
      )
      .bind(JSON.stringify(standing), at),
    db
      .prepare(
        `UPDATE flow_runs SET ended_at = ?2, outcome = s.value ->> '$.outcome', ${NO_PLACE}
         FROM json_each(?1) s
         WHERE flow_runs.id = s.value ->> '$.runId' AND flow_runs.ended_at IS NULL AND ${stillStands("flow_runs", "s")}
           AND ${onceDone("flow_runs", "s")}`,
      )
      .bind(JSON.stringify(ended), at),
  ];
  const [made, sent] = await db.batch<{ id: string | null }>(batch);
  const idsOf = (result: typeof made) => (result?.results ?? []).flatMap(({ id }) => (id === null ? [] : [id]));
  return { messages: idsOf(sent), made: new Set(idsOf(made)) };
}

/** How many runs a pass closes; the next pass takes the rest. */
const CLOSED_PER_PASS = 500;

/**
 * Closes a flow's runs whose moment is before `before`: nothing of theirs could go now, whatever ops set. One begun by a
 * technician's word stays: its moment is that word, past from the first, and its steps come after (./after-messages.ts).
 */
export const closeRuns = (db: D1Database, flowId: string, before: string, now: Date) =>
  db
    .prepare(
      `UPDATE flow_runs SET ended_at = ?3, ${NO_PLACE}, outcome = CASE WHEN EXISTS (SELECT 1 FROM flow_steps_done d
         WHERE d.run_id = flow_runs.id AND d.result = 'sent') THEN 'done' ELSE 'nothing_sent' END
       WHERE id IN (SELECT r.id FROM flow_runs r WHERE r.flow_id = ?1 AND r.ended_at IS NULL AND r.moment_at < ?2
         AND r.event NOT IN ${TECHNICIANS_WORD} ORDER BY r.moment_at LIMIT ?4)`,
    )
    .bind(flowId, before, now.toISOString(), CLOSED_PER_PASS)
    .run();

/**
 * Records what a step that waits came to, and whether it was still waiting: a result late, given twice, or for a step
 * never begun changes nothing.
 */
export async function recordResult(
  db: D1Database,
  of: { readonly runId: string; readonly step: string },
  result: string,
  now: Date,
): Promise<boolean> {
  const taken = await db
    .prepare(
      `UPDATE flow_steps_done SET state = 'done', result = ?3, at = ?4
       WHERE run_id = ?1 AND step = ?2 AND state = 'waiting' RETURNING step`,
    )
    .bind(of.runId, of.step, result, now.toISOString())
    .first();
  return taken !== null;
}

/** How many steps past their longest a pass lets go on; the next pass takes the rest. */
const LET_GO_PER_PASS = 100;

/** That step `w` is a call that was never placed: there is none, or it has come to nothing and is not under way. */
const neverRungSql = (w: string): string =>
  `(${w}.kind = 'call' AND NOT EXISTS (SELECT 1 FROM calls c WHERE c.id = ${w}.made_id
     AND (c.result IS NOT NULL OR c.state IN ('placing', 'placed'))))`;

/**
 * Lets each run go on whose step has waited its longest, as of the moment that ended, so a pass that comes late makes
 * what follows no less late. It answers the runs.
 */
export async function letGoPastLongest(db: D1Database, now: Date): Promise<string[]> {
  const { results } = await db
    .prepare(
      `UPDATE flow_steps_done
       SET state = 'done', result = IIF(${neverRungSql("flow_steps_done")}, '${NOT_CALLED}', ?2), at = due_at
       WHERE state = 'waiting' AND (run_id, step) IN (SELECT w.run_id, w.step FROM flow_steps_done w
         WHERE w.state = 'waiting' AND w.due_at <= ?1 ORDER BY w.due_at LIMIT ?3)
       RETURNING run_id`,
    )
    .bind(now.toISOString(), NOTHING_CAME, LET_GO_PER_PASS)
    .all<{ run_id: string }>();
  return results.map((row) => row.run_id);
}
