// Which delivery of a queued message is sending it (src/queues/messaging.ts): one at a time, held for as long as a send
// may take; and one that waits for its time.

import { askedNotSql } from "../../lib/asked-not.ts";
import { MINUTE_MS } from "../../lib/durations.ts";
import type { MessageConsent } from "../../policy/consents.ts";
import { launchConsentAtSql } from "../booking/city-waitlist.ts";
import { latestConsentSql } from "../privacy/consents.ts";
import { heldByCallSql } from "./calls-that-hold.ts";

/** A send claimed longer ago than this is taken to have died, and may be claimed again. */
export const SENDING_LEASE_MS = 2 * MINUTE_MS;

/** What one that waits for calls is asked as it is claimed: the consent it goes under, and whether a stop ends it. */
interface AskedAtClaim {
  /** Null for one that needs none. */
  readonly consent: MessageConsent | null;
  readonly endsAtStop: boolean;
}

/** Whether the person whose ID `person` is agrees to it now. */
function agreesSql(consent: MessageConsent | null, person: string): string {
  if (consent === null) return "1";
  if (consent === "launches_if_asked") return `${launchConsentAtSql(person)} IS NOT NULL`;
  const purposes = consent === "contact_and_launches" ? (["contact", "whatsapp_launches"] as const) : [consent];
  return purposes.map((purpose) => `COALESCE(${latestConsentSql(person, purpose)}, 0) = 1`).join(" AND ");
}

/** Why the message `m` may not go, the first that is so: '' where it may, and 'held' where a call holds it. */
const refusalSql = ({ consent, endsAtStop }: AskedAtClaim, m: string): string =>
  `(CASE WHEN EXISTS (SELECT 1 FROM people gone WHERE gone.id = ${m}.person_id AND gone.erased_at IS NOT NULL) THEN 'person erased'
     WHEN NOT (${agreesSql(consent, `${m}.person_id`)}) THEN 'no consent to its kind of message'
     ${endsAtStop ? `WHEN ${askedNotSql(`${m}.person_id`)} THEN 'they asked not to be contacted'` : ""}
     WHEN ${heldByCallSql(`${m}.person_id`)} THEN 'held' ELSE '' END)`;

type Claimed = { readonly attempts: number } | { readonly refused: string } | null;

/**
 * Claims this send, so another delivery of the same message leaves it alone; null when one already has it. One that waits
 * for calls is asked again in the same write what may have changed since it was read, and says why where it may not go.
 */
export async function claimSend(
  db: D1Database,
  messageId: string,
  now: Date,
  asked: AskedAtClaim | null,
): Promise<Claimed> {
  const free = [messageId, new Date(now.getTime() - SENDING_LEASE_MS).toISOString()];
  const claim = await db
    .prepare(
      `UPDATE outbound_messages AS m SET attempts = attempts + 1, sending_at = ?3
       WHERE m.id = ?1 AND m.state = 'queued' AND (m.sending_at IS NULL OR m.sending_at < ?2)
         AND ${asked === null ? "''" : refusalSql(asked, "m")} = ''
       RETURNING attempts`,
    )
    .bind(...free, now.toISOString())
    .first<{ attempts: number }>();
  if (claim !== null || asked === null) return claim;
  const refused = await db
    .prepare(
      `SELECT ${refusalSql(asked, "m")} AS why FROM outbound_messages m
       WHERE m.id = ?1 AND m.state = 'queued' AND (m.sending_at IS NULL OR m.sending_at < ?2)`,
    )
    .bind(...free)
    .first<string>("why");
  // Another has it, or what refused it is over: the sweeper takes it from there.
  return refused === null || refused === "" ? null : { refused };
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

/** The same, for one a call holds, until the hours for promotions next open: the first of them is kept. */
export async function holdUntil(db: D1Database, messageId: string, opens: Date): Promise<void> {
  await db
    .prepare(
      `UPDATE outbound_messages SET due_at = ?2, queued_at = ?2, late_from = COALESCE(late_from, ?2)
       WHERE id = ?1 AND state = 'queued'`,
    )
    .bind(messageId, opens.toISOString())
    .run();
}

/**
 * The time a message's step is judged by as it is sent: now, but for one a call held and let go by the first opening after
 * it did, which is not late for that.
 */
export const askedAsOf = (
  message: { readonly created_at: string; readonly queued_at: string | null; readonly late_from: string | null },
  now: Date,
): Date => {
  const { created_at: writtenAt, queued_at: queuedAt, late_from: lateFrom } = message;
  return lateFrom !== null && queuedAt !== null && queuedAt <= lateFrom ? new Date(writtenAt) : now;
};
