// What WhatsApp tells someone who wears another brand's hair patch before our first service of it
// (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md): a welcome as they are first marked, and one nudge the
// days ops set later (`own_patch_nudge_days`) while nothing is booked. Both go with the launch alert's consent, as the
// nudges to book a fit do (./nudges.ts), read again as each is sent.

import { statusIn, VISIT_LIVE } from "../../config/statuses.ts";
import { askedNotSql } from "../../lib/asked-not.ts";
import { addDays, indiaDate, indiaInstant } from "../../lib/india-time.ts";
import { firstNameOf } from "../../lib/names.ts";
import { OWN_PATCH_TIER } from "../../policy/own-patch.ts";
import { reminderHourCame, type ReminderHours } from "../cities/city-rules.ts";
import { servicedSql } from "../clients/fitted.ts";
import { wearsTheirOwnSql } from "../clients/own-patch-list.ts";
import { clientCityOf } from "../clients/places.ts";
import { queueMessage, queueMessageWhere } from "../messages/queued-messages.ts";
import type { Composed } from "../messages/visit-message-text.ts";
import { latestConsentSql } from "../privacy/consents.ts";

export type OwnPatchMessageKind = "own_patch_welcome" | "own_patch_nudge";

const PER_PASS = 20;

/** Whether the visit `visit` names is our first service of its client's own hair patch, booked or done. As SQL. */
export const firstOwnPatchSql = (visit: string): string => `(${visit}.type = 'service'
  AND ${visit}.tier IS '${OWN_PATCH_TIER}' AND NOT EXISTS (SELECT 1 FROM appointments earlier
    WHERE earlier.person_id = ${visit}.person_id AND earlier.id <> ${visit}.id
      AND earlier.window_start < ${visit}.window_start AND ${servicedSql("earlier")}))`;

/** Whether we have serviced the hair patch of the person `person` names, or a visit of theirs is booked. As SQL. */
const servicedOrBookedSql = (person: string, booked: string): string => `EXISTS (SELECT 1 FROM appointments a
  WHERE a.person_id = ${person} AND ((${servicedSql("a")})
    OR (a.deleted_at IS NULL AND ${statusIn("a.status", VISIT_LIVE)} AND ${booked})))`;

/** A service of their own hair patch, which is all the welcome offers: a demo booked beside it stops nothing. */
const A_SERVICE = `a.type = 'service' AND a.tier IS '${OWN_PATCH_TIER}'`;
const ANY_VISIT = "1 = 1";

const sentOnce = (person: string, kind: OwnPatchMessageKind): string =>
  `EXISTS (SELECT 1 FROM outbound_messages m WHERE m.person_id = ${person} AND m.kind = '${kind}')`;

/** Whether the person `person` names was welcomed, and so is nudged about that service rather than a fit. As SQL. */
export const ownPatchWelcomedSql = (person: string): string => sentOnce(person, "own_patch_welcome");

/** Whether the person `person` names may have these messages: they agreed to them, and have not asked us to stop. */
const agreedSql = (person: string): string =>
  `(COALESCE(${latestConsentSql(person, "whatsapp_launches")}, 0) = 1 AND NOT ${askedNotSql(person)})`;

/**
 * What marking the person `person` names now would send: 'goes', 'no_consent', or null where no welcome is due, as one
 * marked before, welcomed, serviced or with the service booked has none. As SQL.
 */
export const welcomeOnMarkSql = (person: string): string => `CASE
  WHEN EXISTS (SELECT 1 FROM current_patches marked WHERE marked.person_id = ${person} AND marked.kind <> 'none')
    OR ${sentOnce(person, "own_patch_welcome")} OR ${servicedOrBookedSql(person, A_SERVICE)} THEN NULL
  WHEN ${agreedSql(person)} THEN 'goes' ELSE 'no_consent' END`;

/**
 * The welcome, for the end of the batch that marks them at `now`, after anything in it that withdraws their consent: it
 * is written only where their first mark is that batch's. It answers its ID when it is.
 */
export function welcomeStatement(
  db: D1Database,
  marked: { readonly personId: string; readonly now: Date },
): D1PreparedStatement {
  const { personId, now } = marked;
  const subject = { kind: "person", id: personId };
  return queueMessageWhere(
    db,
    { id: crypto.randomUUID(), personId, kind: "own_patch_welcome", subject, at: now.toISOString() },
    `${wearsTheirOwnSql("?3")}
       AND NOT EXISTS (SELECT 1 FROM current_patches was
         WHERE was.person_id = ?3 AND was.kind <> 'none' AND was.recorded_at < ?2)
       AND NOT ${sentOnce("?3", "own_patch_welcome")} AND NOT ${servicedOrBookedSql("?3", A_SERVICE)}
       AND ${agreedSql("?3")}`,
  );
}

/** The ID of the welcome a batch ending in its statement wrote; null where none was due. */
export const welcomeWritten = (batch: readonly D1Result[]): string | null =>
  (batch.at(-1)?.results[0] as { id: string } | undefined)?.id ?? null;

/**
 * Writes the nudge to each person whose welcome went `days` ago, once, from the reminder hour in their city, while no
 * visit of theirs is booked and they are not lost. Returns the messages' IDs, for the queue.
 */
export async function queueOwnPatchNudges(
  db: D1Database,
  now: Date,
  days: number,
  hours: ReminderHours,
): Promise<string[]> {
  const came = reminderHourCame(clientCityOf("p"), 4, hours, now);
  if (came === null) return [];
  const day = addDays(indiaDate(now), -days);
  // "+" keeps it to the index on when a message was written: the one on its state reads every message ever sent.
  const { results } = await db
    .prepare(
      `SELECT p.id FROM outbound_messages w JOIN people p ON p.id = w.person_id
       WHERE w.kind = 'own_patch_welcome' AND +w.state = 'sent' AND w.created_at >= ?1 AND w.created_at < ?2
         AND p.erased_at IS NULL AND ${wearsTheirOwnSql("p.id")} AND NOT ${sentOnce("p.id", "own_patch_nudge")}
         AND NOT ${servicedOrBookedSql("p.id", ANY_VISIT)} AND ${agreedSql("p.id")}
         AND NOT EXISTS (SELECT 1 FROM person_attribution pa WHERE pa.person_id = p.id AND pa.lost_reason IS NOT NULL)
         AND ${came.sql}
       ORDER BY w.created_at LIMIT ?3`,
    )
    .bind(
      indiaInstant(day, "00:00").toISOString(),
      indiaInstant(addDays(day, 1), "00:00").toISOString(),
      PER_PASS,
      ...came.values,
    )
    .all<{ id: string }>();
  const at = now.toISOString();
  const messages = results.map(({ id: personId }) => ({ id: crypto.randomUUID(), personId }));
  if (messages.length === 0) return [];
  await db.batch(
    messages.map(({ id, personId }) =>
      queueMessage(db, { id, personId, kind: "own_patch_nudge", subject: { kind: "person", id: personId }, at }),
    ),
  );
  return messages.map(({ id }) => id);
}

/** What a queued one says, and only while it is still true: they wear it, have booked nothing, and agree to hear from us. */
export async function composeOwnPatchMessage(
  db: D1Database,
  message: { readonly kind: OwnPatchMessageKind; readonly personId: string; readonly origin: string },
): Promise<Composed> {
  const booked = message.kind === "own_patch_welcome" ? A_SERVICE : ANY_VISIT;
  const person = await db
    .prepare(
      `SELECT p.name, ${wearsTheirOwnSql("p.id")} AS wears, ${servicedOrBookedSql("p.id", booked)} AS booked,
         ${agreedSql("p.id")} AS agreed
       FROM people p WHERE p.id = ?1 AND p.erased_at IS NULL`,
    )
    .bind(message.personId)
    .first<{ name: string; wears: number; booked: number; agreed: number }>();
  if (person === null) return { skip: "the client is erased" };
  if (person.wears !== 1) return { skip: "they no longer wear another brand's hair patch" };
  if (person.booked === 1) return { skip: "a visit is booked or done" };
  if (person.agreed !== 1) return { skip: "no consent to WhatsApp launches" };
  return {
    template: message.kind === "own_patch_welcome" ? "own_patch_welcome_v1" : "own_patch_nudge_v1",
    params: [firstNameOf(person.name), `${message.origin}/book`],
  };
}
