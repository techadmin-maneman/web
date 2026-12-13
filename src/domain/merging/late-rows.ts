// What reached a merged record after its merge (docs/decisions/0397-merging-two-clients.md): a booking, a message or a
// touch whose request had read whose it was a moment before. The hourly pass moves it to the kept client, as the merge
// did with the rest, the invite they came by and their word on being measured too, and works out their visits and how they found us again; it ends a session begun meanwhile, and
// deletes the files the merge could not. Run twice, it changes nothing more.

import { failureReason, type Logger } from "../../log.ts";
import { refreshAttribution } from "../attribution/attribution.ts";
import type { Pair } from "../clients/merged-people.ts";
import { attributionStatements } from "./merge-attribution.ts";
import { inviteStatements } from "./merge-invites.ts";
import { endStatements, measuredStatements, moveStatements, upkeepStatements } from "./merge-records.ts";
import { letMergedFilesGo, type FilesEnv } from "./merged-files.ts";

/** A request lives minutes; a day also covers a message the queue goes on trying. */
const LATE_MS = 24 * 60 * 60_000;
/** The latest merges one run looks at: far more than Care make in a day, each one batch. */
const MERGES_PER_RUN = 25;

const MERGED_SINCE = `SELECT m.id AS merged, k.id AS kept FROM people m JOIN people k ON k.id = m.merged_into
  WHERE m.erased_at >= ?1 AND k.erased_at IS NULL`;
const since = (now: Date): string => new Date(now.getTime() - LATE_MS).toISOString();

/** Moves what came late to each record merged in the last day; the number of rows moved. */
export async function moveLateRows(env: FilesEnv, now: Date, log: Logger): Promise<number> {
  const { results: pairs } = await env.DB.prepare(`${MERGED_SINCE} ORDER BY m.erased_at DESC LIMIT ?2`)
    .bind(since(now), MERGES_PER_RUN)
    .all<Pair>();
  let moved = 0;
  for (const pair of pairs) {
    moved += await unlessItFails(pair, log, () => moveLateRowsOf(env.DB, pair, now));
    await unlessItFails(pair, log, async () => {
      await letMergedFilesGo(env, pair, now);
      return 0;
    });
  }
  return moved;
}

/**
 * The same for the one client, whose erasure may come first and must find everything of theirs, what refuses it
 * included. A failure is thrown, so nobody is erased with some of it left behind.
 */
export async function moveLateRowsTo(db: D1Database, kept: string, now: Date): Promise<void> {
  const { results: pairs } = await db.prepare(`${MERGED_SINCE} AND k.id = ?2`).bind(since(now), kept).all<Pair>();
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
  return done.slice(0, moves.length).reduce((sum, result) => sum + result.meta.changes, 0);
}
