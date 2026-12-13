// What reached a merged record after its merge (docs/decisions/0397-merging-two-clients.md): a booking, a message or a
// touch whose request had read whose it was a moment before. The hourly pass moves it to the kept client, as the merge
// did with the rest, and works out their visits and how they found us again. Run twice, it moves nothing more.

import { failureReason, type Logger } from "../../log.ts";
import { refreshAttribution } from "../attribution/attribution.ts";
import type { Pair } from "../clients/merged-people.ts";
import { attributionStatements } from "./merge-attribution.ts";
import { moveStatements, upkeepStatements } from "./merge-records.ts";

/** A request lives minutes; a day also covers a message the queue goes on trying. */
const LATE_MS = 24 * 60 * 60_000;
/** The latest merges one run looks at: far more than Care make in a day, each one batch. */
const MERGES_PER_RUN = 25;

/** Moves what came late to each record merged in the last day; the number of rows moved. */
export async function moveLateRows(db: D1Database, now: Date, log: Logger): Promise<number> {
  const { results: pairs } = await db
    .prepare(
      `SELECT m.id AS merged, k.id AS kept FROM people m JOIN people k ON k.id = m.merged_into
       WHERE m.merged_into IS NOT NULL AND m.erased_at >= ?1 AND k.erased_at IS NULL
       ORDER BY m.erased_at DESC LIMIT ?2`,
    )
    .bind(new Date(now.getTime() - LATE_MS).toISOString(), MERGES_PER_RUN)
    .all<Pair>();
  let moved = 0;
  for (const pair of pairs) {
    try {
      moved += await moveLateRowsOf(db, pair, now);
    } catch (error) {
      log.error("late_rows_failed", { merged: pair.merged, reason: failureReason(error) });
    }
  }
  return moved;
}

async function moveLateRowsOf(db: D1Database, pair: Pair, now: Date): Promise<number> {
  const at = now.toISOString();
  const moves = moveStatements(db, pair);
  const done = await db.batch([...moves, ...attributionStatements(db, pair, at), ...upkeepStatements(db, pair, at)]);
  await refreshAttribution(db, pair.kept, now);
  return done.slice(0, moves.length).reduce((sum, result) => sum + result.meta.changes, 0);
}
