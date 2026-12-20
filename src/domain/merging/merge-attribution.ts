// How a client of two records found us, once the two are one (docs/decisions/0288-attribution-and-conversions.md): the
// earliest touch of either is their first, their channel is settled from the earlier of their first consultations, and
// a client who asked on either record that nothing go to Google or Meta, or that we not contact them, has asked it for
// good, and then is on no list to call: no follow-up, no day to try them again. They are lost only if the record kept was:
// one still open there stays open, and one back on the other since, or being followed up there, is a lead again. The channels themselves are worked out by withAttribution (../attribution/attribution.ts), which the
// merge's batch runs in.

import { audienceLeaveStatement } from "../attribution/audiences.ts";
import { lostWhoCameBackElsewhere } from "../attribution/lost-again.ts";
import { askedNotSql, staffNotedSql } from "../../lib/asked-not.ts";
import type { Pair } from "../clients/merged-people.ts";

/** The answer to "how did you hear of us": the kept record's, else the other's. */
const HEARD = ["heard_from", "heard_from_other", "heard_from_by", "heard_from_at"] as const;
/** Why they were lost: the kept record's, unless the other's, lost too, is that they asked us not to contact them. */
const LOST = ["lost_reason", "lost_objection", "lost_at", "lost_try_on"] as const;
const THEIRS_STANDS = `(person_attribution.lost_reason IS NOT NULL AND person_attribution.lost_no_contact = 0
  AND was.lost_reason IS NOT NULL AND was.lost_no_contact = 1)`;

/**
 * A note of staff's that either had agreed over since let go, before the two people rows are one: the other's own STOP
 * makes them uncontactable again, and would bring it back.
 */
export const endedNotesLetGo = (db: D1Database, { kept, merged }: Pair): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE person_attribution SET lost_no_contact = 0
       WHERE person_id IN (?1, ?2) AND lost_no_contact = 1 AND NOT ${staffNotedSql("person_attribution.person_id")}`,
    )
    .bind(kept, merged);

/** The campaign link ops tagged them to: the kept record's, else the other's, so the two are one person on one link. */
const TAGGED = ["tagged_link_id", "tagged_channel", "tagged_by", "tagged_at"] as const;

/** The statements, to follow the touches' own move in the merge's batch. */
export function attributionStatements(db: D1Database, { kept, merged }: Pair, at: string): D1PreparedStatement[] {
  const answers = [
    ...HEARD.map(
      (column) => `${column} = iif(person_attribution.heard_from IS NULL, was.${column}, person_attribution.${column})`,
    ),
    ...LOST.map((column) => `${column} = iif(${THEIRS_STANDS}, was.${column}, person_attribution.${column})`),
    ...TAGGED.map(
      (column) =>
        `${column} = iif(person_attribution.tagged_link_id IS NULL, was.${column}, person_attribution.${column})`,
    ),
    "lost_no_contact = MAX(person_attribution.lost_no_contact, was.lost_no_contact)",
    "calls_stopped_at = COALESCE(person_attribution.calls_stopped_at, was.calls_stopped_at)",
  ];
  return [
    db
      .prepare(
        `INSERT INTO person_attribution (person_id, updated_at)
         SELECT ?2, ?3 WHERE EXISTS (SELECT 1 FROM person_attribution WHERE person_id = ?1)
         ON CONFLICT DO NOTHING`,
      )
      .bind(merged, kept, at),
    db
      .prepare(
        `UPDATE person_attribution SET first_touch_id = NULL, ${answers.join(", ")},
           settled_at = COALESCE(MIN(person_attribution.settled_at, was.settled_at), person_attribution.settled_at,
             was.settled_at),
           sharing_stopped_at = COALESCE(person_attribution.sharing_stopped_at, was.sharing_stopped_at),
           sharing_stopped_by = COALESCE(person_attribution.sharing_stopped_by, was.sharing_stopped_by)
         FROM (SELECT * FROM person_attribution WHERE person_id = ?1) AS was WHERE person_attribution.person_id = ?2`,
      )
      .bind(merged, kept),
    db.prepare("DELETE FROM person_attribution WHERE person_id = ?1").bind(merged),
    db.prepare(`DELETE FROM lead_follow_ups WHERE person_id = ?1 AND ${askedNotSql("?1")}`).bind(kept),
    db
      .prepare(`UPDATE person_attribution SET lost_try_on = NULL WHERE person_id = ?1 AND ${askedNotSql("?1")}`)
      .bind(kept),
    lostWhoCameBackElsewhere(db, kept, at),
    // Off both lists of our clients: the record let go, whose number the kept one's row may be added with, and the kept
    // one where either asked us to stop.
    audienceLeaveStatement(db, merged, "erased"),
    audienceLeaveStatement(db, kept, "sharing_stopped", {
      where:
        "EXISTS (SELECT 1 FROM person_attribution pa WHERE pa.person_id = ?1 AND pa.sharing_stopped_at IS NOT NULL)",
    }),
  ];
}
