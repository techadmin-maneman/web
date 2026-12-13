// Two records of one client made one (docs/decisions/0397-merging-two-clients.md). Everything of the record let go
// passes to the one kept, in one batch, so all of it moves or none does: the first statement marks it merged, which a
// trigger refuses unless both records stand. Its row stays, with no name and no number, pointing at the one kept, so an
// old link, an order at Razorpay or an invite already shared still finds the client. Its number goes on being theirs
// (../../lib/second-numbers.ts). What stays with it is what only it did: the codes it was sent, its changes of number,
// its sessions, its key in PostHog. Their invites are put together in ./merge-invites.ts, how they found us in
// ./merge-attribution.ts, and what each record has outside, in the CRM and in Books, in ./merge-outside.ts.

import { goneNumberSql, hasNumberSql } from "../../lib/mobile.ts";
import { revokeOthersStatement } from "../sign-in/sessions.ts";
import { usageMeasuredSql } from "../analytics/usage-choice.ts";
import { neverWrittenIn } from "../care/automatic-messages.ts";
import { visitUpkeep } from "../visits/visit-upkeep.ts";
import { inviteStatements } from "./merge-invites.ts";

/** The two records: the one kept, and the one merged into it. */
export interface Pair {
  readonly kept: string;
  readonly merged: string;
}

/** Every table whose rows about the client pass to the one kept as they are. */
export const MOVED = [
  "addresses",
  "appointments",
  "city_matters",
  "client_alerts",
  "client_reports",
  "cohort_sends",
  "consents",
  "conversations",
  "conversions",
  "custom_orders",
  "deletion_requests",
  "discount_code_uses",
  "grievances",
  "hair_profiles",
  "handoff_notes",
  "leads",
  "no_show_disputes",
  "outbound_messages",
  "pay_links",
  "payments",
  "pieces",
  "remedies",
  "retarget_signals",
  "second_numbers",
  "slot_holds",
  "staff_notes",
  "staff_tasks",
  "terms_acceptances",
  "touches",
  "tryon_jobs",
  "tryon_sessions",
  "usage_choices",
  "usage_events",
  "visit_changes",
  "visit_ratings",
  "visitors",
] as const;

/** The tables with one row a client, where the kept one's own stands and the other's passes only where there is none. */
const ONE_EACH = ["care_owners", "first_fit_requests"] as const;

/**
 * The tables with one open row a client and thing, where the other's passes unless the kept one has that thing too, as
 * the columns that make it the same: an alert written twice, a day asked for twice, a place on one area's list twice.
 */
const ONE_OF_EACH: Readonly<Record<string, readonly string[]>> = {
  client_app_alerts: ["once_key"],
  consultation_requests: ["requested_date", "requested_window"],
  waitlist_entries: ["pincode"],
};

/** What stays with the record let go, and why. Their clashes and those who read them are in ADR 0397. */
export const STAYS: Readonly<Record<string, string>> = {
  audience_members: "Google and Meta are told to take the record let go off, by the hash they were given.",
  erasure_follow_ups: "Only an erased client has one, and an erased record is merged into none.",
  number_change_requests: "Which number the record had, and when, as the issue log reads an old chat.",
  otp_challenges: "Codes sent to a number, all void.",
  usage_keys: "PostHog is told to forget the record let go by its own key.",
};

/** What moves in a way of its own: credits, the look kept in the app, what they asked to be made. */
function ownWays(db: D1Database, { kept, merged }: Pair): D1PreparedStatement[] {
  const ofPair = (sql: string) => db.prepare(sql).bind(merged, kept);
  return [
    // A grant both hold from one source, an invite between the two, is given once: the other stays behind, with what
    // was spent of it.
    ofPair(
      `UPDATE credit_ledger SET person_id = ?2 WHERE person_id = ?1 AND COALESCE(grant_id, id) NOT IN (
         SELECT mine.id FROM credit_ledger mine JOIN credit_ledger theirs ON theirs.person_id = ?2
            AND theirs.kind = 'grant' AND theirs.source_kind = mine.source_kind AND theirs.source_id = mine.source_id
          WHERE mine.person_id = ?1 AND mine.kind = 'grant')`,
    ),
    // One look is kept in the app: the kept client's own, where they keep one.
    ofPair(
      `UPDATE tryon_jobs SET kept_at = NULL WHERE person_id = ?1 AND kept_at IS NOT NULL
         AND EXISTS (SELECT 1 FROM tryon_jobs own WHERE own.person_id = ?2 AND own.kept_at IS NOT NULL)`,
    ),
    ofPair(
      `DELETE FROM made_to_order_asks WHERE person_id = ?1 AND settled_at IS NULL AND EXISTS (
         SELECT 1 FROM made_to_order_asks own WHERE own.person_id = ?2 AND own.settled_at IS NULL
            AND own.kind = made_to_order_asks.kind AND own.tier = made_to_order_asks.tier)`,
    ),
    ofPair("UPDATE made_to_order_asks SET person_id = ?2 WHERE person_id = ?1"),
  ];
}

/** What ends with the record let go: its sessions, its codes, its changes of number, and PostHog's word on it. */
function endStatements(db: D1Database, { merged }: Pair, now: Date): D1PreparedStatement[] {
  const at = now.toISOString();
  return [
    revokeOthersStatement(db, { kind: "client", id: merged }, null, now),
    db
      .prepare("UPDATE otp_challenges SET voided_at = ?2, code_hash = NULL WHERE person_id = ?1 AND voided_at IS NULL")
      .bind(merged, at),
    db
      .prepare(
        `UPDATE number_change_requests SET state = 'withdrawn', decided_at = ?2
         WHERE person_id = ?1 AND state IN ('verifying', 'awaiting_ops')`,
      )
      .bind(merged, at),
    // PostHog forgets the record let go (the trigger on people.erased_at), so nothing it was told of them is kept.
    db.prepare("UPDATE usage_keys SET facts_sent = NULL WHERE person_id = ?1").bind(merged),
    db.prepare("DELETE FROM usage_cohort_members WHERE person_id = ?1").bind(merged),
  ];
}

/**
 * The chat on the number of the record let go, where they never wrote in it: ours alone, it goes on under the number
 * they sign in with, unless there is a chat there already.
 */
const chatStatement = (db: D1Database, { kept, merged }: Pair): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE conversations AS c SET mobile_e164 = (SELECT mobile_e164 FROM people WHERE id = ?2)
       WHERE c.mobile_e164 = (SELECT mobile_e164 FROM people WHERE id = ?1) AND ${neverWrittenIn("c")}
         AND EXISTS (SELECT 1 FROM people k WHERE k.id = ?2 AND ${hasNumberSql("k.mobile_e164")}
           AND NOT EXISTS (SELECT 1 FROM conversations own WHERE own.mobile_e164 = k.mobile_e164))`,
    )
    .bind(merged, kept);

/** Their last word on being measured, whichever record it was given on, kept to once their choices are together. */
function measuredStatements(db: D1Database, { kept }: Pair, at: string): D1PreparedStatement[] {
  const off = `${usageMeasuredSql("?1")} = 0`;
  return [
    db
      .prepare(
        `UPDATE usage_keys SET forget_from = ?2
         WHERE person_id = ?1 AND forget_from IS NULL AND forgotten_at IS NULL AND ${off}`,
      )
      .bind(kept, at),
    db.prepare(`DELETE FROM usage_cohort_members WHERE person_id = ?1 AND ${off}`).bind(kept),
  ];
}

/** The two people rows: what the kept one gains, then the other's, emptied. */
function peopleStatements(db: D1Database, { kept, merged }: Pair, at: string): D1PreparedStatement[] {
  const ofPair = (sql: string) => db.prepare(sql).bind(merged, kept);
  return [
    ofPair(
      `UPDATE people SET
         name = iif(people.name = '', was.name, people.name),
         name_unproved = iif(people.name = '', was.name_unproved, people.name_unproved),
         email = COALESCE(people.email, was.email), pincode = COALESCE(people.pincode, was.pincode),
         package = COALESCE(people.package, was.package), contactable = MAX(people.contactable, was.contactable),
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
        `UPDATE people SET name = '', name_unproved = 0, email = NULL, pincode = NULL, package = NULL, contactable = 0,
           client_since = NULL, not_client_at = NULL, not_client_by = NULL, mobile_e164 = ${goneNumberSql("merged")},
           books_details_changed_at = NULL, erased_at = ?2, files_erased_at = ?2
         WHERE id = ?1`,
      )
      .bind(merged, at),
    // A kept record whose own number was given up signs in with the other's.
    db
      .prepare(
        `UPDATE people SET mobile_e164 = COALESCE((SELECT mobile_e164 FROM second_numbers WHERE person_id = ?1
            ORDER BY added_at DESC, mobile_e164 LIMIT 1), mobile_e164)
         WHERE id = ?1 AND NOT ${hasNumberSql("mobile_e164")}`,
      )
      .bind(kept),
    db
      .prepare("DELETE FROM second_numbers WHERE mobile_e164 = (SELECT mobile_e164 FROM people WHERE id = ?1)")
      .bind(kept),
  ];
}

/** The rows that pass to the kept record: in a way of their own, as they are, or where it has none of the same. */
export function moveStatements(db: D1Database, pair: Pair): D1PreparedStatement[] {
  const ofPair = (sql: string) => db.prepare(sql).bind(pair.merged, pair.kept);
  return [
    ...ownWays(db, pair),
    ...ONE_EACH.flatMap((table) => [
      ofPair(`DELETE FROM ${table} WHERE person_id = ?1 AND EXISTS (SELECT 1 FROM ${table} WHERE person_id = ?2)`),
      ofPair(`UPDATE ${table} SET person_id = ?2 WHERE person_id = ?1`),
    ]),
    ...Object.entries(ONE_OF_EACH).flatMap(([table, same]) => [
      ofPair(
        `DELETE FROM ${table} WHERE person_id = ?1 AND EXISTS (SELECT 1 FROM ${table} own WHERE own.person_id = ?2
           AND ${same.map((column) => `own.${column} = ${table}.${column}`).join(" AND ")})`,
      ),
      ofPair(`UPDATE ${table} SET person_id = ?2 WHERE person_id = ?1`),
    ]),
    ...MOVED.map((table) => ofPair(`UPDATE ${table} SET person_id = ?2 WHERE person_id = ?1`)),
  ];
}

/** The statements that make the two records one, for the caller's batch. They fail whole where either no longer stands. */
export function mergeStatements(db: D1Database, pair: Pair, now: Date): D1PreparedStatement[] {
  const { kept, merged } = pair;
  const at = now.toISOString();
  const ofPair = (sql: string) => db.prepare(sql).bind(merged, kept);
  return [
    // First: what is written once lets its client change only to the record theirs was merged into (migration 0275).
    ofPair("UPDATE people SET merged_into = ?2 WHERE id = ?1"),
    ofPair("UPDATE people SET merged_into = ?2 WHERE merged_into = ?1"),
    ...endStatements(db, pair, now),
    ...inviteStatements(db, pair),
    ...moveStatements(db, pair),
    chatStatement(db, pair),
    ...measuredStatements(db, pair, at),
    ...peopleStatements(db, pair, at),
    ...upkeepStatements(db, pair, at),
  ];
}

/** Their visits, pieces and milestones read together, once the rows have moved. */
export const upkeepStatements = (db: D1Database, { kept, merged }: Pair, at: string): D1PreparedStatement[] => [
  ...visitUpkeep(db, { people: [kept] }, at),
  db.prepare("DELETE FROM last_visits WHERE person_id = ?1").bind(merged),
];
