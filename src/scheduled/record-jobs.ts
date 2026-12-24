// The cron's part once a record is gone, each hour: the files an erasure could not delete from R2 at the time
// (docs/decisions/0066-erasure-all-or-nothing.md), the photographs no reply took and those of chats since deleted
// (docs/decisions/0410-photos-in-the-chat.md), and what reached a merged record after its merge
// (docs/decisions/0397-merging-two-clients.md).

import { deleteLeftPhotos } from "../domain/care/chat-photos.ts";
import { letLateFilesGo, moveLateRows } from "../domain/merging/late-rows.ts";
import { deleteLeftFiles } from "../domain/privacy/erasure-files.ts";
import type { CronContext, CronJob } from "./cron.ts";

async function erasedFilesJob({ env, deps, log }: CronContext): Promise<void> {
  const finished = await deleteLeftFiles(env, deps.now(), log);
  if (finished > 0) log.info("erased_files_deleted", { people: finished });
}

async function leftChatPhotosJob({ env, deps, log }: CronContext): Promise<void> {
  const deleted = await deleteLeftPhotos({ db: env.DB, bucket: env.CLIENT_PHOTOS }, deps.now());
  if (deleted > 0) log.info("left_chat_photos_deleted", { photos: deleted });
}

async function mergedRowsJob({ env, deps, log }: CronContext): Promise<void> {
  const moved = await moveLateRows(env.DB, deps.now(), log);
  if (moved > 0) log.info("merged_rows_moved", { rows: moved });
}

const mergedFilesJob = ({ env, deps, log }: CronContext) => letLateFilesGo(env, deps.now(), log);

export const RECORD_JOBS: readonly CronJob[] = [
  { name: "erased_files", needs: "nothing", every: 60, at: 59, run: erasedFilesJob },
  { name: "left_chat_photos", needs: "nothing", every: 60, at: 53, run: leftChatPhotosJob },
  // The most statements of any job (CRON_STATEMENTS_PER_RUN), so in a minute with the fewest others.
  { name: "merged_rows", needs: "nothing", every: 60, at: 32, run: mergedRowsJob },
  { name: "merged_files", needs: "nothing", every: 60, at: 22, run: mergedFilesJob },
];
