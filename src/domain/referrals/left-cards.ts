// Referral cards' files that no card stands on: one whose row was never written, one whose deletion failed as its card
// came down, one put as its client was erased (docs/decisions/0048-referrals.md). They are photographs of a client, so
// each is deleted within a day or so, by a pass over the bucket a part at a time.

import { cardCodeOf, CARDS_UNDER } from "../../config/referral-cards.ts";
import { HOUR_MS } from "../../lib/durations.ts";
import { keepJobPlace, readJobPlace } from "../platform/cron-runs.ts";
import { deleteCounted } from "../platform/storage-meter.ts";

/** A card is made and stored in a minute at most, so a file this old with no card is not one being made. */
const LEFT_AFTER_MS = HOUR_MS;
/** Files looked at a run: one page of R2's listing. */
const FILES_A_RUN = 1000;

/**
 * Deletes the files among the next part of the bucket that no standing card names, and lets go of their keys. `job` is
 * the cron's, under whose name the last file reached is kept. How many it deleted.
 */
export async function deleteLeftCards(
  { db, bucket }: { readonly db: D1Database; readonly bucket: R2Bucket },
  { job, now, limit = FILES_A_RUN }: { readonly job: string; readonly now: Date; readonly limit?: number },
): Promise<number> {
  const after = await readJobPlace(db, job);
  const listed = await bucket.list({ prefix: CARDS_UNDER, limit, ...(after === null ? {} : { startAfter: after }) });
  const old = listed.objects.filter((file) => now.getTime() - file.uploaded.getTime() > LEFT_AFTER_MS);
  const left = await withoutCard(
    db,
    old.map((file) => file.key),
  );
  if (left.length > 0) {
    await deleteCounted(db, bucket, left);
    await db
      .prepare(
        `UPDATE referral_codes SET card_key = NULL
         WHERE card_state = 'house' AND code IN (SELECT json_extract(value, '$.code') FROM json_each(?1))
           AND card_key IN (SELECT json_extract(value, '$.key') FROM json_each(?1))`,
      )
      .bind(filesAsked(left))
      .run();
  }
  // Kept last, so a run that failed part-way looks at the same files again.
  await keepJobPlace(db, job, listed.truncated ? (listed.objects.at(-1)?.key ?? null) : null);
  return left.length;
}

const filesAsked = (keys: readonly string[]) => JSON.stringify(keys.map((key) => ({ key, code: cardCodeOf(key) })));

/** Those of these files that are no standing card's. */
async function withoutCard(db: D1Database, keys: readonly string[]): Promise<string[]> {
  if (keys.length === 0) return [];
  const { results } = await db
    .prepare(
      `SELECT json_extract(f.value, '$.key') AS key FROM json_each(?1) f
       WHERE NOT EXISTS (SELECT 1 FROM referral_codes r WHERE r.code = json_extract(f.value, '$.code')
         AND r.card_state = 'personal' AND r.card_key = json_extract(f.value, '$.key'))`,
    )
    .bind(filesAsked(keys))
    .all<{ key: string }>();
  return results.map((row) => row.key);
}
