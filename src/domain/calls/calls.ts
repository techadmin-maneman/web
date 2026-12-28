// The writes of a flow's calls (docs/decisions/0441-calls-in-the-flows.md). Every one may be made again, or by two jobs
// at once, and does nothing the second time: each asks the state it changes from, and the try it is about.

import { statusIn, VISIT_NOT_BEGUN } from "../../config/statuses.ts";
import { DAY_MS, MINUTE_MS } from "../../lib/durations.ts";
import { addDays, indiaDate, indiaInstant } from "../../lib/india-time.ts";
import type { Rows } from "../../lib/rows.ts";
import { numbersOfSql } from "../../lib/second-numbers.ts";
import type { SqlValue } from "../../lib/sql.ts";
import { isUnanswered, type CallTimes } from "../../policy/calls.ts";
import { ENGINE, ENGINE_OF_CALLS } from "../../policy/flows.ts";
import type { PersonLimits } from "../../policy/person-limits.ts";
import { NAME_SAID } from "../../policy/said-names.ts";
import { judgedAtFirst, type FirstScored } from "../../policy/call-reviews.ts";
import type { CallNews, EndedCall } from "../../providers/calling/index.ts";
import { standsSql, wroteAtSql, type Bind } from "../flows/open-runs.ts";
import type { Pass, Source } from "../flows/pass.ts";
import { stepOf, versionOf } from "../flows/runs.ts";
import { holdsNextSql } from "../messages/calls-that-hold.ts";
import { talkedSql } from "./call-tasks.ts";
import { mayCallThemSql, mayRingSql } from "./who-may-be-called.ts";

/** How many a minute asks the provider about, and how many it places. */
const PER_MINUTE = 10;
/** How soon a call not over is asked after again, and for how long before it is asked only each hour. */
const ASK_AGAIN_MS = 2 * 60_000;
const ASKED_OFTEN_MS = 60 * 60_000;
/** How long after it was placed a call is asked about at all: from then only its provider's news has it read. */
export const ASKED_FOR_MS = 3 * DAY_MS;
/** The day in India a call was placed on. */
const PLACED_ON = "date(placed_at, '+330 minutes')";
/** How long a call that is not known to be over keeps the same person's next one waiting, whoever has reached them. */
const HOLDS_NEXT_MS = 60 * 60_000;

/** The minute's pass, and the sources of every flow, by which a call's run is known to stand. */
export interface Served {
  readonly pass: Pass;
  readonly sources: readonly Source[];
  readonly limits: CallLimits;
}

/** What ops set for the calls: when any is placed, and how many talks with one person, and tries nobody took, a day may have. */
export type CallLimits = CallTimes & Pick<PersonLimits, "talks" | "unanswered">;

/** The values of a statement, the first of them given, and what binds the next. */
export function binding(...first: SqlValue[]): { readonly values: SqlValue[]; readonly bind: Bind } {
  const values = [...first];
  return { values, bind: (value) => `?${String(values.push(value))}` };
}

/** One try of a call. */
export interface Try {
  readonly id: string;
  readonly tries: number;
}

/** What the provider knows a try by. */
export const referenceOf = ({ id, tries }: Try): string => `${id}.${String(tries)}`;

/** The definition of the step call `c` is of. */
export const stepSql = (c: string): string =>
  `(SELECT s.value FROM flow_versions v, json_each(v.definition, '$.steps') s
    WHERE v.flow_id = ${c}.flow_id AND v.version = ${c}.flow_version AND s.value ->> '$.id' = ${c}.flow_step)`;

/**
 * What call `c` was to find out, a list in JSON: its kind's answers in the version it went on, or its step's own where it
 * went on none; and, last, the first name they gave (src/policy/said-names.ts), there whether or not they gave one.
 */
export const askedSql = (c: string): string =>
  `json_insert(COALESCE((SELECT k.shape -> '$.finds' FROM call_kind_versions k
      WHERE k.kind_id = ${c}.kind_id AND k.version = ${c}.kind_version), ${stepSql(c)} -> '$.asks', '[]'),
    '$[#]', json_object('key', '${NAME_SAID}', 'name', 'First name', 'type', 'words'))`;

/**
 * That call `c` is still wanted, now or later: its step waits for it, its time is not over, its person may be called, and
 * its run is there or may be opened again, as one is whose visit moved and is moved back.
 */
const isWantedSql = (c: string, now: Date, bind: Bind): string =>
  `EXISTS (SELECT 1 FROM flow_steps_done d JOIN flow_runs r ON r.id = d.run_id
     JOIN flow_versions v ON v.flow_id = r.flow_id AND v.version = ${versionOf("r")} JOIN people p ON p.id = r.person_id
     WHERE d.run_id = ${c}.flow_run_id AND d.step = ${c}.flow_step AND d.made_id = ${c}.id AND d.state = 'waiting'
       AND (d.place_by IS NULL OR d.place_by > ${bind(now.toISOString())})
       AND (r.outcome IS 'superseded' OR (r.ended_at IS NULL AND COALESCE(${stepOf("r")}, d.step) = d.step))
       AND ${mayCallThemSql("p")})`;

/** That the visit call `c` is ahead of, where it is of one, is booked for the time it was. */
export const visitStandsSql = (c: string): string =>
  `NOT EXISTS (SELECT 1 FROM flow_steps_done d JOIN flow_runs r ON r.id = d.run_id
     WHERE d.run_id = ${c}.flow_run_id AND d.step = ${c}.flow_step AND d.ahead_of IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM appointments a WHERE a.id = r.subject_id AND a.deleted_at IS NULL AND ${statusIn("a.status", VISIT_NOT_BEGUN)}
         AND strftime('%Y-%m-%dT%H:%M:%fZ', a.window_start) = d.ahead_of))`;

/** That what started the run of call `c` still stands, and the visit the call is ahead of is booked for the time it was. */
const runStandsSql = (c: string, { pass, sources }: Served, bind: Bind): string =>
  `${standsSql(pass, sources, { id: `${c}.flow_run_id`, flow: `${c}.flow_id` }, bind)} AND ${visitStandsSql(c)}`;

/**
 * That call `c`, under way, goes on: its person may be called, what started its run still stands, and nothing moved the
 * run but words of theirs. Those came since it was placed, or up to ten minutes before and were told of late. It is over
 * where ops stopped everyone in the flow since, whatever else had ended their run.
 */
const goesOnSql = (c: string, served: Served, bind: Bind): string =>
  `EXISTS (SELECT 1 FROM flow_runs r JOIN people p ON p.id = r.person_id WHERE r.id = ${c}.flow_run_id AND ${mayCallThemSql("p")}
     AND ((r.ended_at IS NULL AND ${stepOf("r")} IS ${c}.flow_step)
       OR ${wroteAtSql("r")} >= strftime('%Y-%m-%dT%H:%M:%fZ', ${c}.placed_at, '-10 minutes'))
     AND NOT EXISTS (SELECT 1 FROM audit_log a WHERE a.subject_kind = 'flow' AND a.subject_id = r.flow_id
       AND a.action = 'flow.off' AND a.detail ->> '$.stopped' = 1 AND (a.at >= ${c}.placed_at OR a.at = r.ended_at)))
   AND ${runStandsSql(c, served, bind)}`;

/** That it may be placed as things stand: what started its run still does, the run is at its step, and the number may be rung. */
const mayStillGoSql = (c: string, served: Served, bind: Bind): string =>
  `${isWantedSql(c, served.pass.now, bind)} AND ${runStandsSql(c, served, bind)}
   AND EXISTS (SELECT 1 FROM flow_runs r WHERE r.id = ${c}.flow_run_id AND r.ended_at IS NULL AND ${stepOf("r")} IS ${c}.flow_step)
   AND EXISTS (SELECT 1 FROM people p WHERE p.id = ${c}.person_id AND ${mayRingSql("p")})`;

/** That the person of call `c` had as many tries nobody took as a day may have, on a day of India's from `since` on. */
export const missedTheirFillSql = (c: string, since: string, { limits }: Served, bind: Bind): string =>
  `EXISTS (SELECT 1 FROM calls o WHERE o.person_id = ${c}.person_id AND o.missed_on >= ${bind(since)}
     GROUP BY o.missed_on HAVING SUM(o.missed) >= ${bind(limits.unanswered)})`;

/**
 * That it may be placed at this time of India's day: nothing told of its person is yet to be looked at, no
 * other call of theirs is under way, none was made or answered with nobody able to tell what they said, the day has room for
 * another talk with them and another try nobody takes, one with no word of it yet among those, and both its step's hours and those ops set have come and are not
 * over. Nor are they calling us as it would ring; a call they made to us is none of the day's talks
 * (docs/decisions/0470-calls-to-us.md).
 */
function mayGoNowSql(c: string, served: Served, bind: Bind): string {
  const {
    pass: { now },
    limits,
  } = served;
  const midnight = indiaInstant(indiaDate(now), "00:00");
  const minute = bind(Math.floor((now.getTime() - midnight.getTime()) / MINUTE_MS));
  const lately = bind(new Date(now.getTime() - HOLDS_NEXT_MS).toISOString());
  return `NOT EXISTS (SELECT 1 FROM flow_events e WHERE e.person_id = ${c}.person_id AND e.looked_at IS NULL)
   AND NOT EXISTS (SELECT 1 FROM calls o WHERE o.person_id = ${c}.person_id AND o.id <> ${c}.id
     AND o.state IN ('placing', 'placed') AND o.placed_at > ${lately})
   AND NOT EXISTS (SELECT 1 FROM calls_to_us h WHERE h.mobile_e164 IN ${numbersOfSql(`${c}.person_id`)} AND h.heard_at > ${lately})
   AND NOT EXISTS (SELECT 1 FROM calls o WHERE o.person_id = ${c}.person_id AND o.id <> ${c}.id AND ${holdsNextSql("o")})
   AND (SELECT COUNT(*) FROM calls o WHERE o.person_id = ${c}.person_id AND o.made_to_us = 0 AND ${talkedSql("o")}
     AND o.placed_at >= ${bind(midnight.toISOString())}) < ${bind(limits.talks)}
   AND (SELECT COALESCE(SUM(IIF(o.missed_on = ${bind(indiaDate(now))}, o.missed, 0)
       + (o.state IN ('placing', 'placed') AND o.placed_at >= ${bind(midnight.toISOString())})), 0)
     FROM calls o WHERE o.person_id = ${c}.person_id) < ${bind(limits.unanswered)}
   AND ${minute} >= MAX(60 * (${stepSql(c)} ->> '$.hours.from'), ${bind(limits.opens)})
   AND ${minute} < MIN(60 * (${stepSql(c)} ->> '$.hours.to'), ${bind(limits.closes)})`;
}

/** The flows with a version that may call, and whether a call is open: all a minute reads while neither is there. */
export async function callsToLookAt(db: D1Database): Promise<{ flows: string[]; open: boolean }> {
  const found = await db
    .prepare(
      `SELECT (SELECT json_group_array(DISTINCT v.flow_id) FROM flow_versions v INDEXED BY flow_versions_calling
           WHERE v.live_at IS NOT NULL AND instr(v.definition, '"kind":"call"') > 0 AND v.engine BETWEEN ?1 AND ?2) AS flows,
         EXISTS (SELECT 1 FROM calls WHERE state IN ('due', 'placing', 'placed')) AS open`,
    )
    .bind(ENGINE_OF_CALLS, ENGINE)
    .first<{ flows: string; open: number }>();
  return { flows: JSON.parse(found?.flows ?? "[]") as string[], open: found?.open === 1 };
}

/** A row for each step that waits for a call and has none; the next minute takes the rest. */
export const makeCalls = (db: D1Database, now: Date) =>
  db
    .prepare(
      `INSERT INTO calls (id, person_id, flow_run_id, flow_id, flow_step, flow_version, state, tries_most, due_at, created_at)
       SELECT w.made_id, r.person_id, r.id, r.flow_id, w.step, v.version, 'due', s.value ->> '$.tries', ?1, ?1
       FROM flow_steps_done w CROSS JOIN flow_runs r ON r.id = w.run_id
         JOIN flow_versions v ON v.flow_id = r.flow_id AND v.version = ${versionOf("r")}
         JOIN json_each(v.definition, '$.steps') s ON s.value ->> '$.id' = w.step
       WHERE w.state = 'waiting' AND w.kind = 'call' AND w.made_id IS NOT NULL AND r.ended_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM calls c WHERE c.id = w.made_id)
       LIMIT 100 ON CONFLICT DO NOTHING`,
    )
    .bind(now.toISOString())
    .run();

/**
 * Gives no answer to each step whose wait for a call is over while its person had as many tries nobody took as a day may
 * have, that day or the one before: they would have had another otherwise.
 */
export function endUnanswered(served: Served) {
  const { db, now } = served.pass;
  const { values, bind } = binding(now.toISOString());
  const over = "MIN(w.due_at, COALESCE(w.place_by, w.due_at))";
  return db
    .prepare(
      `UPDATE flow_steps_done SET state = 'done', result = 'no_answer', at = MIN(due_at, COALESCE(place_by, due_at))
       WHERE state = 'waiting' AND (run_id, step) IN (SELECT w.run_id, w.step FROM calls c
         CROSS JOIN flow_steps_done w ON w.run_id = c.flow_run_id AND w.step = c.flow_step AND w.made_id = c.id
         WHERE c.state = 'due' AND w.state = 'waiting' AND ${over} <= ?1
           AND ${missedTheirFillSql("c", addDays(indiaDate(now), -1), served, bind)})`,
    )
    .bind(...values)
    .run();
}

/** Ends each call due that is wanted no longer: dropped where it was never placed, else as its last try left it. */
export function dropCalls({ db, now }: Pass) {
  const { values, bind } = binding(now.toISOString());
  return db
    .prepare(
      `UPDATE calls SET state = IIF(tries > 0 AND result IS NOT NULL, 'ended', 'dropped'), ended_at = COALESCE(ended_at, ?1)
       WHERE state = 'due' AND NOT (${isWantedSql("calls", now, bind)})`,
    )
    .bind(...values)
    .run();
}

const isAskedSql = (c: string): string => `EXISTS (SELECT 1 FROM call_asks a WHERE a.call_id = ${c}.id)`;

/** That call `c` was asked about and rang nobody, whatever the answer was: a yes or a proof may come too late to ring on. */
export const askedInVainSql = (c: string): string => `(${c}.result IS NULL AND ${isAskedSql(c)})`;

/** What a call came to, by the step's `made_id`: what its last try did, or not called where it had none. */
export const RUNG_OR_NOT = "COALESCE((SELECT c.result FROM calls c WHERE c.id = made_id), 'not_called')";

/**
 * Gives each step that waits what its call came to: not called where it was never placed, whatever ended it, such as a
 * stop, or a fall-off that took them off the step. `of` is whether to give them to every step, or to those of calls
 * Growth were asked about alone.
 */
export const giveResults = (db: D1Database, of: "all" | "asked") =>
  db
    .prepare(
      `UPDATE flow_steps_done SET state = 'done', (result, at) =
         (SELECT IIF(c.state = 'ended', c.result, 'not_called'), c.ended_at FROM calls c WHERE c.id = flow_steps_done.made_id)
       WHERE state = 'waiting' AND (run_id, step) IN (SELECT w.run_id, w.step FROM flow_steps_done w
         CROSS JOIN calls c ON c.id = w.made_id WHERE w.state = 'waiting' AND c.state IN ('ended', 'dropped')
           AND ${of === "asked" ? isAskedSql("c") : "1"})`,
    )
    .run();

export interface PlacedCallRow extends Try {
  readonly tries_most: number;
  readonly person_id: string;
  readonly provider_call_id: string;
  readonly placed_at: string;
  /** The questions its step asks, as JSON. */
  readonly asks: string;
  /** The hours from a try that reached nobody to the next. */
  readonly hours_apart: number;
  /** The kind of call it went as, and the version of it; null where it named none. */
  readonly kind_id: string | null;
  readonly kind_version: number | null;
  /** Whether it may go on as things stand, and whether another try of it is wanted. */
  readonly goes_on: number;
  readonly is_wanted: number;
}

/** The calls this provider has whose time to be asked after has come. */
export async function callsToRead(served: Served, provider: string): Promise<PlacedCallRow[]> {
  const { db, now } = served.pass;
  const { values, bind } = binding(provider, now.toISOString(), PER_MINUTE);
  const { results } = await db
    .prepare(
      `SELECT c.id, c.tries, c.tries_most, c.person_id, c.provider_call_id, c.placed_at, c.kind_id, c.kind_version,
         COALESCE(${stepSql("c")} -> '$.asks', '[]') AS asks,
         ${stepSql("c")} ->> '$.hours_apart' AS hours_apart, (${goesOnSql("c", served, bind)}) AS goes_on,
         (${isWantedSql("c", now, bind)}) AS is_wanted
       FROM calls c WHERE c.state = 'placed' AND c.provider = ?1 AND c.ask_at <= ?2 ORDER BY c.ask_at LIMIT ?3`,
    )
    .bind(...values)
    .all<PlacedCallRow>();
  return results;
}

interface LostCallRow extends Try {
  readonly agent_id: string;
  readonly mobile_e164: string;
  readonly placed_at: string;
}

/** The calls this provider was asked to place and never answered of, whose time to be looked for has come. */
export async function callsToFind({ pass: { db, now } }: Served, provider: string): Promise<LostCallRow[]> {
  const { results } = await db
    .prepare(
      `SELECT c.id, c.tries, c.placed_at, p.mobile_e164, a.agent_id
       FROM calls c JOIN people p ON p.id = c.person_id
         JOIN call_agents a ON a.kind_id = c.kind_id AND a.provider = c.provider AND a.agent_id IS NOT NULL
       WHERE c.state = 'placing' AND c.provider = ?1 AND c.ask_at <= ?2 ORDER BY c.ask_at LIMIT ?3`,
    )
    .bind(provider, now.toISOString(), PER_MINUTE)
    .all<LostCallRow>();
  return results;
}

export const askAgain = (db: D1Database, call: Try & { readonly placed_at: string }, now: Date) => {
  const age = now.getTime() - new Date(call.placed_at).getTime();
  const next = new Date(now.getTime() + (age < ASKED_OFTEN_MS ? ASK_AGAIN_MS : ASKED_OFTEN_MS)).toISOString();
  const at = age < ASKED_FOR_MS ? next : null;
  return db
    .prepare("UPDATE calls SET ask_at = ?3 WHERE id = ?1 AND tries = ?2 AND state IN ('placing', 'placed')")
    .bind(call.id, call.tries, at)
    .run();
};

/**
 * What a try came to, kept: due again in so many hours, or, with none, the end of the call. One placed that nobody took
 * counts among those of the day it was placed. One asked about that was not placed rang nobody, so it keeps what the try
 * before came to, with what was said on that and when it ended, and is dropped at its end where there was none. One its
 * provider would not take was never placed, so it is not the call's first.
 */
export function endTry(
  db: D1Database,
  call: Try & { readonly from: "placing" | "placed" },
  ended: Pick<EndedCall, "result" | "seconds" | "transcript" | "note" | "answers" | "costCents"> & {
    readonly again: number | null;
    /** How it was scored; null where it was not. */
    readonly scored: FirstScored | null;
  },
  now: Date,
): D1PreparedStatement {
  const { result, seconds, transcript, note, answers, again, scored, costCents = null } = ended;
  const rangNobody = `(?3 = 'placing' AND ${isAskedSql("calls")})`;
  return db
    .prepare(
      `UPDATE calls SET state = IIF(?4 = 'ended' AND result IS NULL AND ${rangNobody}, 'dropped', ?4), due_at = ?5,
         result = IIF(${rangNobody}, result, ?6), seconds = IIF(${rangNobody}, seconds, ?7),
         transcript = IIF(${rangNobody}, transcript, ?8), note = IIF(${rangNobody}, note, ?9),
         answers = IIF(${rangNobody}, answers, ?10),
         placed_at = IIF(${rangNobody} AND result IS NOT NULL, ended_at, placed_at),
         first_placed_at = IIF(?3 = 'placing', first_placed_at, COALESCE(first_placed_at, placed_at)),
         ended_at = IIF(${rangNobody} AND result IS NOT NULL AND ?4 = 'due', ended_at, ?11), ask_at = NULL,
         missed = CASE WHEN ?12 = 0 THEN missed WHEN missed_on IS ${PLACED_ON} THEN missed + 1 ELSE 1 END,
         missed_on = IIF(?12 = 0, missed_on, ${PLACED_ON}),
         scored = ?13, score = ?14, score_now = ?14, broken_now = ?15, judged = ?17,
         cost_cents = IIF(?16 IS NULL, cost_cents, COALESCE(cost_cents, 0) + ?16)
       WHERE id = ?1 AND tries = ?2 AND state = ?3`,
    )
    .bind(
      call.id,
      call.tries,
      call.from,
      again === null ? "ended" : "due",
      new Date(now.getTime() + (again ?? 0) * 3_600_000).toISOString(),
      result,
      seconds,
      transcript.length === 0 ? null : JSON.stringify(transcript),
      note,
      Object.keys(answers).length === 0 ? null : JSON.stringify(answers),
      now.toISOString(),
      call.from === "placed" && isUnanswered(ended) ? 1 : 0,
      scored === null ? null : JSON.stringify(scored.kept),
      scored?.score ?? null,
      scored?.kept.broken.length ?? 0,
      costCents,
      scored === null ? null : JSON.stringify(judgedAtFirst(scored.kept)),
    );
}

/** Tells the flows of someone in one, as the database does of a change (migrations/0317_flow_places.sql). */
export const toldOf = (db: D1Database, personId: string, now: Date): D1PreparedStatement =>
  db
    .prepare(
      `INSERT INTO flow_events (id, person_id, event, at) SELECT lower(hex(randomblob(16))), ?1, 'visit', ?2
       WHERE EXISTS (SELECT 1 FROM flow_runs r WHERE r.person_id = ?1 AND r.ended_at IS NULL)`,
    )
    .bind(personId, now.toISOString());

/** That call `c`, due, may be placed now. */
const mayBePlacedSql = (c: string, served: Served, bind: Bind): string =>
  `${mayGoNowSql(c, served, bind)} AND ${mayStillGoSql(c, served, bind)}`;
/** The kind of call the step of call `c` names. */
const kindSql = (c: string): string => `${stepSql(c)} ->> '$.call_kind'`;

/** Those of `kinds` with a call that may be placed now, the longest due first. */
export async function kindsDue(served: Served, kinds: readonly string[]): Promise<readonly string[]> {
  const { values, bind } = binding(served.pass.now.toISOString(), JSON.stringify(kinds));
  const { results } = await served.pass.db
    .prepare(
      `SELECT ${kindSql("c")} AS kind FROM calls c
       WHERE c.state = 'due' AND c.due_at <= ?1 AND ${mayBePlacedSql("c", served, bind)}
         AND kind IN (SELECT value FROM json_each(?2))
       GROUP BY kind ORDER BY MIN(c.due_at)`,
    )
    .bind(...values)
    .all<{ readonly kind: string }>();
  return results.map(({ kind }) => kind);
}

/**
 * The calls that may be placed now, the longest due first. `kinds` are those whose agent is ready, null where none is
 * needed: a call of any other waits for its own, for as long as its step does.
 */
export async function callsToPlace(served: Served, kinds: readonly string[] | null): Promise<Try[]> {
  const { values, bind } = binding(served.pass.now.toISOString(), PER_MINUTE);
  const ofReady =
    kinds === null ? "TRUE" : `${kindSql("c")} IN (SELECT value FROM json_each(${bind(JSON.stringify(kinds))}))`;
  const { results } = await served.pass.db
    .prepare(
      `SELECT c.id, c.tries FROM calls c WHERE c.state = 'due' AND c.due_at <= ?1
         AND ${mayBePlacedSql("c", served, bind)} AND ${ofReady} ORDER BY c.due_at LIMIT ?2`,
    )
    .bind(...values)
    .all<Try>();
  return results;
}

/** A call claimed for its next try, with the number its person has now. */
export interface Claimed extends Try {
  readonly tries_most: number;
  readonly person_id: string;
  readonly mobile_e164: string;
  readonly name: string;
  /** Its step, as JSON. */
  readonly step: string;
  /** The kind it names, and the version of it that kind's agent carries; null where it names none. */
  readonly kind_id: string | null;
  readonly kind_version: number | null;
}

/**
 * Claims a call before its provider is asked, every rule asked again as it is; null where it may not go or another job has
 * it. One claimed is never claimed again unless the provider said it was not placed. What the try before came to stays
 * until this one has come to something. Its kind and version are kept from now: its answer may never come, and what it
 * is read for is that version's. One whose answer never comes is looked for from `ask_at` on.
 */
export async function claimCall(served: Served, call: Try, provider: string): Promise<Claimed | null> {
  const { db, now } = served.pass;
  const askAt = new Date(now.getTime() + ASK_AGAIN_MS).toISOString();
  const { values, bind } = binding(call.id, call.tries, now.toISOString(), provider, askAt);
  const [claim, read] = await db.batch<Claimed>([
    db
      .prepare(
        `UPDATE calls SET state = 'placing', tries = tries + 1, placed_at = ?3, provider = ?4, provider_call_id = NULL,
           ask_at = ?5, number_left_at = NULL, (kind_id, kind_version) = (SELECT a.kind_id, a.kind_version FROM call_agents a
             WHERE a.provider = ?4 AND a.kind_id = ${stepSql("calls")} ->> '$.call_kind')
         WHERE id = ?1 AND tries = ?2 AND state = 'due' AND ${mayGoNowSql("calls", served, bind)}
           AND ${mayStillGoSql("calls", served, bind)}`,
      )
      .bind(...values),
    db
      .prepare(
        `SELECT c.id, c.tries, c.tries_most, c.person_id, p.mobile_e164, p.name, ${stepSql("c")} AS step,
           c.kind_id, c.kind_version
         FROM calls c JOIN people p ON p.id = c.person_id WHERE c.id = ?1`,
      )
      .bind(call.id),
  ]);
  return claim?.meta.changes === 1 ? (read?.results[0] ?? null) : null;
}

/**
 * Whether a call claimed is still of the person and number it was claimed for, who may still be called, its visit booked
 * for the same time, and its kind's agent the one of the version it was claimed on.
 */
export const isStillTheirs = async (db: D1Database, call: Claimed): Promise<boolean> =>
  (await db
    .prepare(
      `SELECT 1 FROM calls c JOIN people p ON p.id = c.person_id
       WHERE c.id = ?1 AND c.tries = ?2 AND c.state = 'placing' AND c.person_id = ?3 AND p.mobile_e164 = ?4
         AND p.name = ?5 AND ${mayCallThemSql("p")} AND ${mayRingSql("p")} AND ${visitStandsSql("c")}
         AND c.kind_version IS (SELECT a.kind_version FROM call_agents a WHERE a.provider = c.provider AND a.kind_id = c.kind_id)`,
    )
    .bind(call.id, call.tries, call.person_id, call.mobile_e164, call.name)
    .first()) !== null;

/**
 * Gives back a call that was claimed and could ring nobody, as its kind has no agent or our key was refused: due still,
 * its try unspent. One tried before was placed last when that try ended, as near as is kept.
 */
export const giveBack = (db: D1Database, call: Try): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE calls SET state = 'due', tries = tries - 1, ask_at = NULL, placed_at = IIF(result IS NULL, NULL, ended_at)
       WHERE id = ?1 AND tries = ?2 AND state = 'placing'`,
    )
    .bind(call.id, call.tries);

/**
 * Ends a call that was claimed and can ring nobody, before its provider was asked: dropped, its try unspent, or as the try
 * before left it where there was one.
 */
export const endUnrung = (db: D1Database, call: Try, now: Date): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE calls SET state = IIF(result IS NULL, 'dropped', 'ended'), tries = tries - 1, ask_at = NULL,
         placed_at = IIF(result IS NULL, NULL, ended_at), ended_at = COALESCE(ended_at, ?3)
       WHERE id = ?1 AND tries = ?2 AND state = 'placing'`,
    )
    .bind(call.id, call.tries, now.toISOString());

/** That the provider has it: its news may have said so first. False where they were erased meanwhile, and the call with them. */
export async function callPlaced(
  db: D1Database,
  call: Try & { readonly kind: string | null },
  placed: { readonly id: string; readonly kindVersion: number | null },
  now: Date,
): Promise<boolean> {
  await db
    .prepare(
      `UPDATE calls SET state = 'placed', provider_call_id = ?3, ask_at = ?4, kind_id = ?5, kind_version = ?6
       WHERE id = ?1 AND tries = ?2 AND state = 'placing'`,
    )
    .bind(
      call.id,
      call.tries,
      placed.id,
      new Date(now.getTime() + ASK_AGAIN_MS).toISOString(),
      placed.kindVersion === null ? null : call.kind,
      placed.kindVersion,
    )
    .run();
  return (await db.prepare("SELECT 1 FROM calls WHERE id = ?1").bind(call.id).first()) !== null;
}

const REFERENCE = /^(.+)\.(\d{1,2})$/;

/**
 * The provider told of a call: it is read back in the next minute, and nothing else it said is believed. One whose
 * placing was never answered is found by our reference. Whether it is a call of ours that is open.
 */
export async function newsOfCall(
  db: D1Database,
  provider: Rows["calls"]["provider"],
  news: CallNews,
  now: Date,
): Promise<boolean> {
  const at = now.toISOString();
  const [, id = "", tries = "0"] = REFERENCE.exec(news.reference ?? "") ?? [];
  const results = await db.batch([
    db
      .prepare("UPDATE calls SET ask_at = ?3 WHERE provider = ?1 AND provider_call_id = ?2 AND state = 'placed'")
      .bind(provider, news.id, at),
    db
      .prepare(
        `UPDATE OR IGNORE calls SET state = 'placed', provider_call_id = ?2, ask_at = ?3
         WHERE provider = ?1 AND id = ?4 AND tries = ?5 AND state = 'placing'`,
      )
      .bind(provider, news.id, at, id, Number(tries)),
  ]);
  return results.some(({ meta }) => meta.changes > 0);
}
