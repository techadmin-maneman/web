// A lead's stages and a lead lost (docs/decisions/0320-lead-stages.md): each stage read from what happened, from the
// person, the Care inbox, the conversions and the visits; and a lead lost, kept beside the person's attribution with why
// (./lost-words.ts), the client's objection, and the day to try them again (docs/decisions/0413-leads-for-growth.md).

import { WRONG_NUMBER } from "../../policy/leads.ts";
import { isLost } from "../attribution/lost-again.ts";
import { AUTO_REPLY } from "../care/after-hours.ts";
import { askedNot, askedNotSql, staffNotedSql } from "../../lib/asked-not.ts";
import { notContactable } from "../clients/people.ts";
import { toldToStop } from "../messages/stop-messages.ts";
import { auditStatement, type AuditActor, type AuditEntry } from "../platform/audit.ts";
import { auditIfChanged } from "../platform/put-back.ts";
import { noFollowUp } from "./lead-contacts.ts";
import { leadLostReasons } from "./lost-words.ts";

/** Why one was lost, in the client's words too, and whether we try again. */
interface Lost {
  readonly reason: string;
  readonly objection: string | null;
  /** India's day they are tried again, when they are a lead once more; null to let them go. */
  readonly tryOn: string | null;
  /** They asked us not to contact them again. */
  readonly noContact: boolean;
}

interface LostChange {
  readonly personId: string;
  /** Null takes the loss back. */
  readonly lost: Lost | null;
  readonly actor: AuditActor;
  readonly requestId: string;
  readonly now: Date;
}

/**
 * What an ask not to be contacted again changes: our WhatsApp messages stop, and they are on no list to call, where
 * askedNotSql is read. It stands though the loss is taken back, until they agree again.
 */
const neverAgain = (db: D1Database, { personId, actor, requestId, now }: LostChange): D1PreparedStatement[] => [
  notContactable(db, personId, now),
  ...toldToStop(db, { personId, source: "told_staff", staff: actor, requestId, now }),
];

/**
 * A lead lost or taken back, with its audit entry, for a batch of the caller's, whose reason is one known: one still lost
 * keeps the day it was first lost however often the rest of it changes, and has no follow-up left. The day to try them
 * again stands where a change names none; and that they asked us not to contact them stands whatever the change says, with
 * no day to try them again, until they agree (askedNotSql). That their number is somebody else's is noted apart, and goes
 * only as that very loss is taken back or given another reason. Nothing is kept of someone erased meanwhile.
 */
export function lostStatements(db: D1Database, change: LostChange): D1PreparedStatement[] {
  const { personId, lost, actor, requestId, now } = change;
  const at = now.toISOString();
  const about = { surface: "ops", actor, requestId, subject: { kind: "person", id: personId } } as const;
  const entry: AuditEntry =
    lost === null
      ? { ...about, action: "client.lost_taken_back" }
      : { ...about, action: "client.lost", detail: { lost_reason: lost.reason, no_contact: lost.noContact } };
  return [
    db
      .prepare(
        `INSERT INTO person_attribution (person_id, lost_reason, lost_objection, lost_at, lost_try_on, lost_no_contact,
           number_wrong_at, updated_at)
         SELECT id, ?2, ?3, iif(?2 IS NULL, NULL, ?6), ?4, ?5, iif(?2 = '${WRONG_NUMBER}', ?6, NULL), ?6 FROM people
         WHERE id = ?1 AND erased_at IS NULL
         ON CONFLICT (person_id) DO UPDATE SET lost_reason = excluded.lost_reason,
           lost_objection = excluded.lost_objection,
           lost_try_on = iif(?2 IS NULL OR ?5 = 1 OR ${askedNotSql("?1")}, NULL,
             COALESCE(?4, person_attribution.lost_try_on)),
           lost_at = iif(?2 IS NULL, NULL, COALESCE(person_attribution.lost_at, ?6)),
           lost_no_contact = iif(?5 = 1 OR ${staffNotedSql("?1")}, 1, 0),
           number_wrong_at = CASE WHEN ?2 = '${WRONG_NUMBER}' THEN ?6
             WHEN person_attribution.lost_reason = '${WRONG_NUMBER}' THEN NULL ELSE person_attribution.number_wrong_at END,
           updated_at = excluded.updated_at`,
      )
      .bind(
        ...[personId, lost?.reason ?? null, lost?.objection ?? null, lost?.tryOn ?? null],
        ...[lost?.noContact === true ? 1 : 0, at],
      ),
    ...(lost === null ? [] : [noFollowUp(db, personId)]),
    ...(lost?.noContact === true ? neverAgain(db, change) : []),
    auditStatement(db, entry, now),
  ];
}

/**
 * Records a lead lost, with why, one of the reasons a lead is lost for (./lost-words.ts), or takes it back: audited,
 * beside their channel or before they have one. Taking back a lead never lost changes nothing. "unknown_reason" for a
 * code ops never listed; "asked_not" for a day to try again one who asked us not to contact them.
 */
export async function setLost(
  db: D1Database,
  change: LostChange,
): Promise<"set" | "unchanged" | "unknown_reason" | "asked_not"> {
  const { lost, personId } = change;
  if (typeof lost?.tryOn === "string" && (await askedNot(db, personId))) return "asked_not";
  if (lost !== null && !(await leadLostReasons(db)).words.has(lost.reason)) return "unknown_reason";
  if (lost === null && !(await isLost(db, personId))) return "unchanged";
  await db.batch(lostStatements(db, change));
  return "set";
}

/**
 * Takes off staff's note that the person's number is somebody else's, as it was read: the one of `notedAt`, and never one
 * their lead is lost for, which goes as that loss is taken back. Audited. False where there is no such note.
 */
export async function takeOffWrongNumber(
  db: D1Database,
  change: Omit<LostChange, "lost"> & { readonly notedAt: string },
): Promise<boolean> {
  const { personId, notedAt, actor, requestId, now } = change;
  const subject = { kind: "person", id: personId } as const;
  const [taken] = await db.batch([
    db
      .prepare(
        `UPDATE person_attribution SET number_wrong_at = NULL, updated_at = ?3
          WHERE person_id = ?1 AND number_wrong_at = ?2 AND lost_reason IS NOT '${WRONG_NUMBER}'`,
      )
      .bind(personId, notedAt, now.toISOString()),
    auditIfChanged(db, { surface: "ops", actor, requestId, subject, action: "client.wrong_number_taken_off" }, now),
  ]);
  return (taken?.meta.changes ?? 0) > 0;
}

/**
 * A lead's stages, each when it was first reached, read from what happened: a lead from when we first held them;
 * Care's first written reply that went (an automatic message, the after-hours one among them, is none, nor a reply
 * WhatsApp refused, nor a message of ours on Instagram before they ever wrote); qualified when their first consultation was booked;
 * the consultation done; fitted at their first fit done, a consultation and fit in one visit's among them.
 */
export interface LeadStages {
  readonly became_lead_at: string | null;
  readonly first_reply_at: string | null;
  readonly qualified_at: string | null;
  readonly attended_at: string | null;
  readonly fitted_at: string | null;
}

export async function leadStages(db: D1Database, personId: string): Promise<LeadStages> {
  const row = await db
    .prepare(
      `SELECT (SELECT created_at FROM people WHERE id = ?1) AS became_lead_at,
         (SELECT MIN(m.sent_at) FROM chat_messages m JOIN conversations c ON c.id = m.conversation_id
           WHERE c.person_id = ?1 AND m.direction = 'out' AND m.author NOT IN ('system', 'client', ?2)
             AND COALESCE(m.delivery, 'sent') = 'sent' AND EXISTS (SELECT 1 FROM chat_messages wrote
               WHERE wrote.conversation_id = c.id AND wrote.sent_at <= m.sent_at AND wrote.direction = 'in')
           ) AS first_reply_at,
         (SELECT MIN(occurred_at) FROM conversions WHERE person_id = ?1 AND event = 'consult_booked') AS qualified_at,
         (SELECT MIN(occurred_at) FROM conversions WHERE person_id = ?1 AND event = 'consult_done') AS attended_at,
         (SELECT MIN(a.window_start) FROM appointments a
           WHERE a.person_id = ?1 AND a.deleted_at IS NULL AND a.status = 'completed' AND a.window_start IS NOT NULL
             AND (a.type = 'first_fit' OR (a.type = 'consultation' AND a.one_visit = 'fitted'))) AS fitted_at`,
    )
    .bind(personId, AUTO_REPLY)
    .first<LeadStages>();
  return row ?? { became_lead_at: null, first_reply_at: null, qualified_at: null, attended_at: null, fitted_at: null };
}
