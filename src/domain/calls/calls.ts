// The writes of a flow's calls (docs/decisions/0441-calls-in-the-flows.md). Every one may be made again, or by two jobs
// at once, and does nothing the second time: each asks the state it changes from, and the try it is about.

import { askedNotSql } from "../../lib/asked-not.ts";
import { hasNumberSql } from "../../lib/mobile.ts";
import type { Rows } from "../../lib/rows.ts";
import { ENGINE } from "../../policy/flows.ts";
import type { CallNews, EndedCall } from "../../providers/calling/index.ts";
import { stepOf, versionOf } from "../flows/runs.ts";
import { mayBeCalledSql } from "../messages/call-stops.ts";

/** How many a minute asks the provider about, and how many it places. */
const PER_MINUTE = 10;
/** How soon a call not over is asked after again, and for how long before it is asked only each hour. */
const ASK_AGAIN_MS = 2 * 60_000;
const ASKED_OFTEN_MS = 60 * 60_000;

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

/** That call `c` may still be placed at all: its run waits for it where it stands, and its person may be called. */
const mayStillGoSql = (c: string): string =>
  `EXISTS (SELECT 1 FROM flow_steps_done d JOIN flow_runs r ON r.id = d.run_id
     JOIN flow_versions v ON v.flow_id = r.flow_id AND v.version = ${versionOf("r")} JOIN people p ON p.id = r.person_id
     WHERE d.run_id = ${c}.flow_run_id AND d.step = ${c}.flow_step AND d.made_id = ${c}.id AND d.state = 'waiting'
       AND r.ended_at IS NULL AND (v.definition -> '$.falls' IS NULL OR ${stepOf("r")} IS d.step)
       AND p.erased_at IS NULL AND ${hasNumberSql("p.mobile_e164")} AND NOT ${askedNotSql("p.id")} AND ${mayBeCalledSql("p.id")})`;

/** That it may be placed in this hour of India's: its flow is on, and nothing told of its person is yet to be looked at. */
const mayGoNowSql = (c: string, hour: string): string =>
  `EXISTS (SELECT 1 FROM flows f WHERE f.id = ${c}.flow_id AND f.is_on = 1)
   AND NOT EXISTS (SELECT 1 FROM flow_events e WHERE e.person_id = ${c}.person_id AND e.looked_at IS NULL)
   AND ${hour} >= ${stepSql(c)} ->> '$.hours.from' AND ${hour} < ${stepSql(c)} ->> '$.hours.to'`;

/** The flows with a version that may call, and whether a call is open: all a minute reads while neither is there. */
export async function callsToLookAt(db: D1Database): Promise<{ flows: string[]; open: boolean }> {
  const found = await db
    .prepare(
      `SELECT (SELECT json_group_array(DISTINCT v.flow_id) FROM flow_versions v WHERE v.live_at IS NOT NULL AND v.engine = ?1) AS flows,
         EXISTS (SELECT 1 FROM calls WHERE state IN ('due', 'placing', 'placed')) AS open`,
    )
    .bind(ENGINE)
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

/** Ends each call due that may no longer go: dropped where it was never placed, else as its last try left it. */
export const dropCalls = (db: D1Database, now: Date) =>
  db
    .prepare(
      `UPDATE calls SET state = IIF(tries > 0 AND result IS NOT NULL, 'ended', 'dropped'), ended_at = COALESCE(ended_at, ?1)
       WHERE state = 'due' AND NOT ${mayStillGoSql("calls")}`,
    )
    .bind(now.toISOString())
    .run();

/** Gives each step that waits what its call came to. One never placed has failed: the list has no other word. */
export const giveResults = (db: D1Database) =>
  db
    .prepare(
      `UPDATE flow_steps_done SET state = 'done', (result, at) =
         (SELECT IIF(c.state = 'ended', c.result, 'failed'), c.ended_at FROM calls c WHERE c.id = flow_steps_done.made_id)
       WHERE state = 'waiting' AND (run_id, step) IN (SELECT w.run_id, w.step FROM flow_steps_done w
         CROSS JOIN calls c ON c.id = w.made_id WHERE w.state = 'waiting' AND c.state IN ('ended', 'dropped'))`,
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
  readonly may_go: number;
}

/** The calls this provider has whose time to be asked after has come. */
export async function callsToRead(db: D1Database, provider: string, now: Date): Promise<PlacedCallRow[]> {
  const { results } = await db
    .prepare(
      `SELECT c.id, c.tries, c.tries_most, c.person_id, c.provider_call_id, c.placed_at,
         COALESCE(${stepSql("c")} -> '$.asks', '[]') AS asks,
         ${stepSql("c")} ->> '$.hours_apart' AS hours_apart, ${mayStillGoSql("c")} AS may_go
       FROM calls c WHERE c.state = 'placed' AND c.provider = ?1 AND c.ask_at <= ?2 ORDER BY c.ask_at LIMIT ?3`,
    )
    .bind(provider, now.toISOString(), PER_MINUTE)
    .all<PlacedCallRow>();
  return results;
}

export const askAgain = (db: D1Database, call: Try & { readonly placed_at: string }, now: Date) => {
  const isNew = now.getTime() - new Date(call.placed_at).getTime() < ASKED_OFTEN_MS;
  const at = new Date(now.getTime() + (isNew ? ASK_AGAIN_MS : ASKED_OFTEN_MS)).toISOString();
  return db
    .prepare("UPDATE calls SET ask_at = ?3 WHERE id = ?1 AND tries = ?2 AND state = 'placed'")
    .bind(call.id, call.tries, at)
    .run();
};

/** What a try came to, kept: due again in so many hours, or, with none, the end of the call. */
export function endTry(
  db: D1Database,
  call: Try & { readonly from: "placing" | "placed" },
  ended: Pick<EndedCall, "result" | "seconds" | "transcript" | "note" | "answers"> & { readonly again: number | null },
  now: Date,
): D1PreparedStatement {
  const { result, seconds, transcript, note, answers, again } = ended;
  return db
    .prepare(
      `UPDATE calls SET state = ?4, due_at = ?5, result = ?6, seconds = ?7, transcript = ?8, note = ?9, answers = ?10,
         ended_at = ?11, ask_at = NULL WHERE id = ?1 AND tries = ?2 AND state = ?3`,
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
    );
}

/** The calls that may be placed now, the longest due first. */
export async function callsToPlace(db: D1Database, hour: number, now: Date): Promise<Try[]> {
  const { results } = await db
    .prepare(
      `SELECT c.id, c.tries FROM calls c WHERE c.state = 'due' AND c.due_at <= ?1 AND ${mayGoNowSql("c", "?2")}
         AND ${mayStillGoSql("c")} ORDER BY c.due_at LIMIT ?3`,
    )
    .bind(now.toISOString(), hour, PER_MINUTE)
    .all<Try>();
  return results;
}

/** A call claimed for its next try, with the number its person has now. */
export interface Claimed extends Try {
  readonly tries_most: number;
  readonly person_id: string;
  readonly mobile_e164: string;
  /** Its step, as JSON. */
  readonly step: string;
}

/**
 * Claims a call before its provider is asked, every rule asked again as it is; null where it may not go or another job has
 * it. One claimed is never claimed again unless the provider said it was not placed.
 */
export async function claimCall(
  db: D1Database,
  call: Try,
  by: { readonly provider: string; readonly hour: number; readonly now: Date },
): Promise<Claimed | null> {
  const [claim, read] = await db.batch<Claimed>([
    db
      .prepare(
        `UPDATE calls SET state = 'placing', tries = tries + 1, placed_at = ?3, provider = ?4, provider_call_id = NULL,
           result = NULL, seconds = NULL, transcript = NULL, note = NULL, answers = NULL, ended_at = NULL
         WHERE id = ?1 AND tries = ?2 AND state = 'due' AND ${mayGoNowSql("calls", "?5")} AND ${mayStillGoSql("calls")}`,
      )
      .bind(call.id, call.tries, by.now.toISOString(), by.provider, by.hour),
    db
      .prepare(
        `SELECT c.id, c.tries, c.tries_most, c.person_id, p.mobile_e164, ${stepSql("c")} AS step
         FROM calls c JOIN people p ON p.id = c.person_id WHERE c.id = ?1`,
      )
      .bind(call.id),
  ]);
  return claim?.meta.changes === 1 ? (read?.results[0] ?? null) : null;
}

/** That the provider has it. Its news of the call may have said so first. */
export const callPlaced = (db: D1Database, call: Try, providerCallId: string, now: Date) =>
  db
    .prepare(
      `UPDATE calls SET state = 'placed', provider_call_id = ?3, ask_at = ?4 WHERE id = ?1 AND tries = ?2 AND state = 'placing'`,
    )
    .bind(call.id, call.tries, providerCallId, new Date(now.getTime() + ASK_AGAIN_MS).toISOString())
    .run();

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
