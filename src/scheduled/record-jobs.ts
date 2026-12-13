// The cron's part once a record is gone, each hour: the files an erasure could not delete from R2 at the time
// (docs/decisions/0066-erasure-all-or-nothing.md), and what reached a merged record after its merge
// (docs/decisions/0397-merging-two-clients.md).

import { moveLateRows } from "../domain/merging/late-rows.ts";
import { deleteLeftFiles } from "../domain/privacy/erasure-files.ts";
import type { CronContext, CronJob } from "./cron.ts";

async function erasedFilesJob({ env, deps, log }: CronContext): Promise<void> {
  const finished = await deleteLeftFiles(env, deps.now(), log);
  if (finished > 0) log.info("erased_files_deleted", { people: finished });
}

async function mergedRowsJob({ env, deps, log }: CronContext): Promise<void> {
  const moved = await moveLateRows(env.DB, deps.now(), log);
  if (moved > 0) log.info("merged_rows_moved", { rows: moved });
}

export const RECORD_JOBS: readonly CronJob[] = [
  { name: "erased_files", needs: "nothing", every: 60, at: 59, run: erasedFilesJob },
  { name: "merged_rows", needs: "nothing", every: 60, at: 56, run: mergedRowsJob },
];
