// How a client of two records found us, once the two are one (docs/decisions/0288-attribution-and-conversions.md): the
// earliest touch of either is their first, their channel is settled from the earlier of their first consultations, and
// a client who asked on either record that nothing go to Google or Meta has asked it for good. The channels themselves
// are worked out by withAttribution (../attribution/attribution.ts), which the merge's batch runs in.

import { audienceLeaveStatement } from "../attribution/audiences.ts";
import type { Pair } from "../clients/merged-people.ts";

/** What the kept record has, else the other's: the answer to "how did you hear of us", and why they were lost. */
const TOGETHER = [
  ["heard_from", "heard_from_other", "heard_from_by", "heard_from_at"],
  ["lost_reason", "lost_objection", "lost_at", "lost_try_on", "lost_no_contact"],
] as const;

/** The statements, to follow the touches' own move in the merge's batch. */
export function attributionStatements(db: D1Database, { kept, merged }: Pair, at: string): D1PreparedStatement[] {
  const answers = TOGETHER.flatMap((columns) =>
    columns.map(
      (column) =>
        `${column} = iif(person_attribution.${columns[0]} IS NULL, was.${column}, person_attribution.${column})`,
    ),
  );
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
    // Off both lists of our clients: the record let go, whose number the kept one's row may be added with, and the kept
    // one where either asked us to stop.
    audienceLeaveStatement(db, merged, "erased"),
    audienceLeaveStatement(db, kept, "sharing_stopped", {
      where:
        "EXISTS (SELECT 1 FROM person_attribution pa WHERE pa.person_id = ?1 AND pa.sharing_stopped_at IS NOT NULL)",
    }),
  ];
}
