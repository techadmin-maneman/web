// A lead lost who writes to us, a lead once more (docs/decisions/0413-leads-for-growth.md). Why one was lost is kept beside
// their attribution (src/domain/leads/lead-stages.ts).

import { personOfNumberSql } from "../../lib/second-numbers.ts";

/**
 * Whoever was lost and writes to us from a number of theirs is lost no more; one who leaves their details or books is so
 * by migration 0284's triggers.
 */
export const lostWhoWrote = (db: D1Database, mobileE164: string, at: string): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE person_attribution SET lost_reason = NULL, lost_objection = NULL, lost_at = NULL, lost_try_on = NULL,
         lost_no_contact = 0, updated_at = ?2
       WHERE person_id = ${personOfNumberSql("?1")} AND lost_reason IS NOT NULL AND lost_at < ?2`,
    )
    .bind(mobileE164, at);
