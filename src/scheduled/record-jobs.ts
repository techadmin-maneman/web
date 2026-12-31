// The cron's part once a record is gone, each hour: the files an erasure could not delete from R2 at the time
// (docs/decisions/0066-erasure-all-or-nothing.md), the photographs no reply took and those of chats since deleted
// (docs/decisions/0410-photos-in-the-chat.md), each night the referral cards' files no card stands on
// (docs/decisions/0048-referrals.md), the call library's files nobody added or out of use for a year
// (docs/decisions/0454-the-call-library.md), and what reached a merged record after its merge
// (docs/decisions/0397-merging-two-clients.md).

import { deleteOldFiles } from "../domain/calls/library-files.ts";
import { keepOwnItem } from "../domain/calls/library-own.ts";
import { deleteLeftPhotos } from "../domain/care/chat-photos.ts";
import { letLateFilesGo, moveLateRows } from "../domain/merging/late-rows.ts";
import { deleteLeftFiles } from "../domain/privacy/erasure-files.ts";
import { deleteLeftCards } from "../domain/referrals/left-cards.ts";
import type { CronContext, CronJob } from "./cron.ts";

async function erasedFilesJob({ env, deps, log }: CronContext): Promise<void> {
  const finished = await deleteLeftFiles(env, deps.now(), log);
  if (finished > 0) log.info("erased_files_deleted", { people: finished });
}

async function leftChatPhotosJob({ env, deps, log }: CronContext): Promise<void> {
  const deleted = await deleteLeftPhotos({ db: env.DB, bucket: env.CLIENT_PHOTOS }, deps.now());
  if (deleted > 0) log.info("left_chat_photos_deleted", { photos: deleted });
}

const LEFT_CARDS = "left_cards";

async function leftCardsJob({ env, deps, log }: CronContext): Promise<void> {
  const stores = { db: env.DB, bucket: env.REFERRAL_CARDS };
  const deleted = await deleteLeftCards(stores, { job: LEFT_CARDS, now: deps.now() });
  if (deleted > 0) log.info("left_cards_deleted", { files: deleted });
}

async function libraryFilesJob({ env, deps, log }: CronContext): Promise<void> {
  const deleted = await deleteOldFiles({ db: env.DB, bucket: env.LIBRARY }, deps.now());
  if (deleted.untaken + deleted.old > 0) log.info("library_files_deleted", deleted);
}

/** The library's own item, made again as the site, the areas and Settings now read. */
async function libraryItemJob({ env, deps, log, inputs }: CronContext): Promise<void> {
  const { alertOnce, resolveAlert } = deps;
  const made = await keepOwnItem(env.DB, { inputs: await inputs(), now: deps.now(), alertOnce, resolveAlert });
  if (made !== "same") log.info("library_item_made", { made });
}

async function mergedRowsJob({ env, deps, log }: CronContext): Promise<void> {
  const moved = await moveLateRows(env.DB, deps.now(), log);
  if (moved > 0) log.info("merged_rows_moved", { rows: moved });
}

const mergedFilesJob = ({ env, deps, log }: CronContext) => letLateFilesGo(env, deps.now(), log);

export const RECORD_JOBS: readonly CronJob[] = [
  { name: "erased_files", needs: "nothing", every: 60, at: 59, run: erasedFilesJob },
  { name: "left_chat_photos", needs: "nothing", every: 60, at: 53, run: leftChatPhotosJob },
  { name: LEFT_CARDS, needs: "nothing", every: 60, at: 47, slot: { hour: 3 }, run: leftCardsJob },
  { name: "library_files", needs: "nothing", every: 60, at: 43, run: libraryFilesJob },
  { name: "library_item", needs: "nothing", every: 5, at: 4, run: libraryItemJob },
  // The most statements of any job (CRON_STATEMENTS_PER_RUN), so in a minute with the fewest others.
  { name: "merged_rows", needs: "nothing", every: 60, at: 32, run: mergedRowsJob },
  { name: "merged_files", needs: "nothing", every: 60, at: 22, run: mergedFilesJob },
];
