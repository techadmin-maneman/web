// What reached a merged record after its merge (docs/decisions/0397-merging-two-clients.md): a booking, a message or a
// touch whose request had read whose it was a moment before. The hourly pass moves it to the kept client, as the merge
// did with the rest, the invite they came by and their word on being measured too, and works out their visits and how
// they found us again, and it ends a session begun meanwhile. Another deletes the files the merge could not. Run twice,
// neither changes anything more.

import { failureReason, type Logger } from "../../log.ts";
import { refreshAttribution } from "../attribution/attribution.ts";
import type { Pair } from "../clients/merged-people.ts";
import { attributionStatements } from "./merge-attribution.ts";
import { inviteStatements } from "./merge-invites.ts";
import {
  endStatements,
  measuredStatements,
  moveStatements,
  reachedSinceSql,
  upkeepStatements,
} from "./merge-records.ts";
import { letMergedFilesGo, type FilesEnv } from "./merged-files.ts";

/** A request lives minutes; a day also covers a message the queue goes on trying. */
const LATE_MS = 24 * 60 * 60_000;
/**
 * The merges one run deletes files for. Rows are moved for one, which is a batch of a hundred statements
 * (CRON_STATEMENTS_PER_RUN, scripts/lib/usage-budget.ts). More than a run takes are taken in no order, so one that fails,
 * or holds a thing of its own for good, keeps no other waiting.
 */
const FILES_PER_RUN = 7;

const FROM_MERGES_SINCE = `FROM people m JOIN people k ON k.id = m.merged_into
  WHERE m.erased_at >= ?1 AND k.erased_at IS NULL`;
const since = (now: Date): string => new Date(now.getTime() - LATE_MS).toISOString();

/** Moves what came late to a record merged in the last day; the number of rows moved. */
export async function moveLateRows(db: D1Database, now: Date, log: Logger): Promise<number> {
  const pair = await db
    .prepare(
      `SELECT m.id AS merged, k.id AS kept ${FROM_MERGES_SINCE} AND ${reachedSinceSql("m.id")} ORDER BY random() LIMIT 1`,
    )
    .bind(since(now))
    .first<Pair>();
  return pair === null ? 0 : unlessItFails(pair, log, () => moveLateRowsOf(db, pair, now));
}

/** Deletes the files left of the records merged in the last day. */
export async function letLateFilesGo(env: FilesEnv, now: Date, log: Logger): Promise<void> {
  const { results: pairs } = await env.DB.prepare(
    `SELECT m.id AS merged, k.id AS kept ${FROM_MERGES_SINCE} ORDER BY random() LIMIT ?2`,
  )
    .bind(since(now), FILES_PER_RUN)
    .all<Pair>();
  for (const pair of pairs) {
    await unlessItFails(pair, log, async () => {
      await letMergedFilesGo(env, pair, now);
      return 0;
    });
  }
}

/**
 * The same for the one client, whose erasure may come first and must find everything of theirs, what refuses it
 * included. A failure is thrown, so nobody is erased with some of it left behind.
 */
export async function moveLateRowsTo(db: D1Database, kept: string, now: Date): Promise<void> {
  const { results: pairs } = await db
    .prepare(`SELECT m.id AS merged, k.id AS kept ${FROM_MERGES_SINCE} AND k.id = ?2`)
    .bind(since(now), kept)
    .all<Pair>();
  for (const pair of pairs) await moveLateRowsOf(db, pair, now);
}

/** One record's part, so a failure holds up no other's: 0 where it failed, which is said. */
async function unlessItFails(pair: Pair, log: Logger, part: () => Promise<number>): Promise<number> {
  try {
    return await part();
  } catch (error) {
    log.error("late_rows_failed", { merged: pair.merged, reason: failureReason(error) });
    return 0;
  }
}

async function moveLateRowsOf(db: D1Database, pair: Pair, now: Date): Promise<number> {
  const at = now.toISOString();
  const moves = moveStatements(db, pair, at);
  const done = await db.batch([
    ...moves,
    ...inviteStatements(db, pair),
    ...measuredStatements(db, pair, at),
    ...endStatements(db, pair, now),
    ...attributionStatements(db, pair, at),
    ...upkeepStatements(db, pair, at),
  ]);
  await refreshAttribution(db, pair.kept, now);
  return done.slice(0, moves.length).reduce((sum, { results }) => sum + results.length, 0);
}
