// A lead lost who comes back to us, a lead once more (docs/decisions/0413-leads-for-growth.md). Why one was lost is kept
// beside their attribution (src/domain/leads/lead-stages.ts). That they asked us not to contact them is left as it is: it
// stands until they agree again, which makes them contactable (askedNotSql, ../../lib/asked-not.ts); so is staff's note that
// the number is somebody else's, who may be the one we heard from (numberFoundWrongSql, the same file). One who leaves
// their details or books is lost no more by migration 0284's triggers.

import { statusIn, VISIT_LIVE } from "../../config/statuses.ts";
import { personOfNumberSql } from "../../lib/second-numbers.ts";

/** Whoever wrote to us from a number of theirs. */
export const lostWhoWrote = (db: D1Database, mobileE164: string, at: string): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE person_attribution SET lost_reason = NULL, lost_objection = NULL, lost_at = NULL, lost_try_on = NULL,
         updated_at = ?2
       WHERE person_id = ${personOfNumberSql("?1")} AND lost_reason IS NOT NULL AND lost_at < ?2`,
    )
    .bind(mobileE164, at);

/**
 * Whoever wrote in the chat kept under `key`, once it is somebody's: on Instagram, where there is no number to know them
 * by, as they write and as their account is linked to them.
 */
export const lostWhoWroteInChat = (db: D1Database, key: string, at: string): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE person_attribution SET lost_reason = NULL, lost_objection = NULL, lost_at = NULL, lost_try_on = NULL,
         updated_at = ?2
       WHERE person_id = (SELECT c.person_id FROM conversations c WHERE c.mobile_e164 = ?1)
         AND lost_reason IS NOT NULL
         AND lost_at < (SELECT c.last_inbound_at FROM conversations c WHERE c.mobile_e164 = ?1)`,
    )
    .bind(key, at);

/** That staff have marked `person` lost since `at`: one marked so again keeps the day they first were. */
export const lostSinceSql = (person: string, at: string): string => `EXISTS (SELECT 1 FROM person_attribution gone
  WHERE gone.person_id = ${person} AND gone.lost_reason IS NOT NULL AND (gone.lost_at > ${at} OR EXISTS (SELECT 1
    FROM audit_log l WHERE l.at > ${at} AND l.action = 'client.lost' AND l.subject_id = ${person})))`;

/** Whoever called us, unless they were marked lost again since. */
export const lostWhoCalled = (db: D1Database, personId: string, at: string): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE person_attribution SET lost_reason = NULL, lost_objection = NULL, lost_at = NULL, lost_try_on = NULL,
         updated_at = ?2
       WHERE person_id = ?1 AND lost_reason IS NOT NULL AND lost_at < ?2 AND NOT ${lostSinceSql("?1", "?2")}`,
    )
    .bind(personId, at);

/**
 * Whoever left their details, booked or wrote with no STOP after it on another record of theirs since they were lost on
 * this one, or was being followed up on it, once the two are one (../merging/merge-attribution.ts): one lost has no
 * follow-up of their own.
 */
export const lostWhoCameBackElsewhere = (db: D1Database, personId: string, at: string): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE person_attribution SET lost_reason = NULL, lost_objection = NULL, lost_at = NULL, lost_try_on = NULL,
         updated_at = ?2
       WHERE person_id = ?1 AND lost_reason IS NOT NULL AND (
         EXISTS (SELECT 1 FROM lead_follow_ups f WHERE f.person_id = ?1)
         OR EXISTS (SELECT 1 FROM leads l WHERE l.person_id = ?1 AND l.created_at > person_attribution.lost_at)
         OR EXISTS (SELECT 1 FROM appointments a WHERE a.person_id = ?1 AND a.deleted_at IS NULL
           AND ${statusIn("a.status", VISIT_LIVE)}
           AND COALESCE(a.first_seen_at, a.synced_at) > person_attribution.lost_at)
         OR (EXISTS (SELECT 1 FROM conversations c WHERE c.person_id = ?1
             AND c.last_inbound_at > person_attribution.lost_at)
           AND NOT EXISTS (SELECT 1 FROM consents s WHERE s.person_id = ?1 AND s.source = 'whatsapp_stop'
             AND s.created_at > person_attribution.lost_at)))`,
    )
    .bind(personId, at);

/** Whether staff marked the person lost and they have not come back since. */
export const isLost = async (db: D1Database, personId: string): Promise<boolean> =>
  (await db
    .prepare("SELECT 1 FROM person_attribution WHERE person_id = ?1 AND lost_reason IS NOT NULL")
    .bind(personId)
    .first()) !== null;
