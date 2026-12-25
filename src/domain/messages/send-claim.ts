// Which delivery of a queued message is sending it (src/queues/messaging.ts): one at a time, held for as long as a send
// may take; and one that waits for its time.

import { MINUTE_MS } from "../../lib/durations.ts";

/** A send claimed longer ago than this is taken to have died, and may be claimed again. */
export const SENDING_LEASE_MS = 2 * MINUTE_MS;

/** Claims this send, so another delivery of the same message leaves it alone; null when one already has it. */
export function claimSend(db: D1Database, messageId: string, now: Date): Promise<{ attempts: number } | null> {
  return db
    .prepare(
      `UPDATE outbound_messages SET attempts = attempts + 1, sending_at = ?2
       WHERE id = ?1 AND state = 'queued' AND (sending_at IS NULL OR sending_at < ?3)
       RETURNING attempts`,
    )
    .bind(messageId, now.toISOString(), new Date(now.getTime() - SENDING_LEASE_MS).toISOString())
    .first<{ attempts: number }>();
}

/** Lets the claim go, with why this try failed, for a later try to take. */
export async function keepQueued(db: D1Database, messageId: string, detail: string): Promise<void> {
  await db
    .prepare("UPDATE outbound_messages SET last_error = ?2, sending_at = NULL WHERE id = ?1")
    .bind(messageId, detail)
    .run();
}

/** Leaves it queued until `due`, from when the sweeper sends it and its day to be sent in begins. */
export async function queueUntil(db: D1Database, messageId: string, due: Date): Promise<void> {
  await db
    .prepare("UPDATE outbound_messages SET due_at = ?2, queued_at = ?2 WHERE id = ?1 AND state = 'queued'")
    .bind(messageId, due.toISOString())
    .run();
}

/** The same, for one a call holds, which is kept as held from the first time. */
export async function holdUntil(
  db: D1Database,
  messageId: string,
  { due, now }: { readonly due: Date; readonly now: Date },
): Promise<void> {
  await db
    .prepare(
      `UPDATE outbound_messages SET due_at = ?2, queued_at = ?2, held_since = COALESCE(held_since, ?3)
       WHERE id = ?1 AND state = 'queued'`,
    )
    .bind(messageId, due.toISOString(), now.toISOString())
    .run();
}
