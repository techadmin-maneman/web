// The people rows of two records of one client, as they become one (docs/decisions/0397-merging-two-clients.md): the
// one let go is marked merged and, last, emptied, its number going on being theirs (../../lib/second-numbers.ts); the
// one kept gains what it had none of, and who asked on either record not to be contacted has asked it for good.

import { goneNumberSql, hasNumberSql } from "../../lib/mobile.ts";
import { askedNotSql } from "../../lib/asked-not.ts";
import { signInWithSecond } from "./people.ts";

/** The two records: the one kept, and the one merged into it. */
export interface Pair {
  readonly kept: string;
  readonly merged: string;
}

/** That the one is merged into the other, and whatever was merged into it with it: a trigger refuses unless both stand. */
export function mergedIntoStatements(db: D1Database, { kept, merged }: Pair): D1PreparedStatement[] {
  return [
    db.prepare("UPDATE people SET merged_into = ?2 WHERE id = ?1").bind(merged, kept),
    db.prepare("UPDATE people SET merged_into = ?2 WHERE merged_into = ?1").bind(merged, kept),
  ];
}

/** The two people rows: what the kept one gains, then the other's, emptied. */
export function mergedPeopleStatements(db: D1Database, { kept, merged }: Pair, at: string): D1PreparedStatement[] {
  const ofPair = (sql: string) => db.prepare(sql).bind(merged, kept);
  return [
    ofPair(
      `UPDATE people SET
         name = iif(people.name = '', was.name, people.name),
         name_unproved = iif(people.name = '', was.name_unproved, people.name_unproved),
         email = COALESCE(people.email, was.email), pincode = COALESCE(people.pincode, was.pincode),
         package = COALESCE(people.package, was.package), said_city = COALESCE(people.said_city, was.said_city),
         birth_year = COALESCE(people.birth_year, was.birth_year),
         service_every_days = COALESCE(people.service_every_days, was.service_every_days),
         contactable = iif(${askedNotSql("?1")} OR ${askedNotSql("?2")}, 0, MAX(people.contactable, was.contactable)),
         not_client_at = iif(was.not_client_at IS NULL, NULL, people.not_client_at),
         not_client_by = iif(was.not_client_at IS NULL, NULL, people.not_client_by),
         created_at = MIN(people.created_at, was.created_at),
         client_since = COALESCE(MIN(people.client_since, was.client_since), people.client_since, was.client_since)
       FROM (SELECT * FROM people WHERE id = ?1) AS was WHERE people.id = ?2`,
    ),
    db
      .prepare(
        `INSERT INTO second_numbers (mobile_e164, person_id, added_at)
         SELECT mobile_e164, ?2, ?3 FROM people WHERE id = ?1 AND ${hasNumberSql("mobile_e164")}`,
      )
      .bind(merged, kept, at),
    // Last, since what reads an erased record passes this one by from here on. Its files are the kept client's now.
    db
      .prepare(
        `UPDATE people SET name = '', name_unproved = 0, email = NULL, pincode = NULL, package = NULL, said_city = NULL,
           birth_year = NULL, service_every_days = NULL, contactable = 0,
           client_since = NULL, not_client_at = NULL, not_client_by = NULL, mobile_e164 = ${goneNumberSql("merged")},
           books_details_changed_at = NULL, erased_at = ?2, files_erased_at = ?2
         WHERE id = ?1`,
      )
      .bind(merged, at),
    // A kept record whose own number was given up signs in with the other's, the last to become a second one of theirs.
    ...signInWithSecond(db, kept),
  ];
}
