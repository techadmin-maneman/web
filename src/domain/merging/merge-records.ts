// Two records of one client made one (docs/decisions/0397-merging-two-clients.md). Everything of the record let go
// passes to the one kept, in one batch, so all of it moves or none does: the first statement marks it merged, which a
// trigger refuses unless both records stand. Its row stays, with no name and no number, pointing at the one kept, so an
// old link, an order at Razorpay or an invite already shared still finds the client (../clients/merged-people.ts). What
// stays with it is what only it did: the codes it was sent, its changes of number, its sessions, its key in PostHog.
// Their invites are put together in ./merge-invites.ts, how they found us in ./merge-attribution.ts, and what each
// record has outside, in the CRM and in Books, in ../clients/merged-outside.ts.

import { cityWaitlistStatements } from "../booking/city-waitlist.ts";
import { hasNumberSql } from "../../lib/mobile.ts";
import { revokeOthersStatement } from "../sign-in/sessions.ts";
import { usageMeasuredSql } from "../analytics/usage-choice.ts";
import { neverWrittenIn } from "../care/automatic-messages.ts";
import { visitUpkeep } from "../visits/visit-upkeep.ts";
import { mergedIntoStatements, mergedPeopleStatements, type Pair } from "../clients/merged-people.ts";
import { oneAddressStatements } from "../clients/merged-address.ts";
import { onePieceWornStatement } from "../inventory/pieces.ts";
import { passCreditsOn } from "../money/credits.ts";
import { inviteStatements } from "./merge-invites.ts";

/** Every table whose rows about the client pass to the one kept as they are. */
const MOVED = [
  "addresses",
  "advance_links",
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
  "flow_runs",
  "calls",
  "call_asks",
  "call_reviews",
  "call_stops",
  "grievances",
  "hair_profiles",
  "handoff_notes",
  "lead_contacts",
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
  "task_exits",
  "task_spans",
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
const ONE_EACH = [
  "care_owners",
  "first_fit_requests",
  "lead_follow_ups",
  "lead_owners",
  "own_patch_acceptances",
] as const;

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
  flow_events: "What was told of either is asked of the kept one, whom the merge itself is told of (migration 0317).",
  number_change_requests: "Which number the record had, and when, as the issue log reads an old chat.",
  otp_challenges: "Codes sent to a number, all void.",
  usage_keys: "PostHog is told to forget the record let go by its own key.",
};

/** What moves in a way of its own: credits, the look kept in the app, a patch of their own, what they asked to be made. */
function ownWays(db: D1Database, pair: Pair): D1PreparedStatement[] {
  const ofPair = (sql: string) => db.prepare(sql).bind(pair.merged, pair.kept);
  return [
    passCreditsOn(db, pair),
    // One place by city: the kept client's own, where they have one.
    ofPair(
      `DELETE FROM waitlist_entries WHERE person_id = ?1 AND pincode IS NULL
         AND EXISTS (SELECT 1 FROM waitlist_entries own WHERE own.person_id = ?2 AND own.pincode IS NULL)`,
    ),
    // One look is kept in the app: the kept client's own, where they keep one.
    ofPair(
      `UPDATE tryon_jobs SET kept_at = NULL WHERE person_id = ?1 AND kept_at IS NOT NULL
         AND EXISTS (SELECT 1 FROM tryon_jobs own WHERE own.person_id = ?2 AND own.kept_at IS NOT NULL)`,
    ),
    // What they accepted first stands, whichever record they accepted it on: the kept one's later or open one gives way.
    ofPair(
      `DELETE FROM own_patch_acceptances WHERE person_id = ?2 AND EXISTS (
         SELECT 1 FROM own_patch_acceptances first WHERE first.person_id = ?1 AND first.accepted_at IS NOT NULL
           AND first.accepted_at < COALESCE(own_patch_acceptances.accepted_at, '9999'))`,
    ),
    // They wear one patch: the one recorded last, not to be called about where either record says so.
    ofPair(
      `UPDATE current_patches SET calls_stopped_at = (SELECT MIN(one.calls_stopped_at) FROM current_patches one
         WHERE one.person_id IN (?1, ?2) AND one.replaced_at IS NULL)
       WHERE person_id IN (?1, ?2) AND replaced_at IS NULL`,
    ),
    ofPair(
      `UPDATE current_patches SET replaced_at = (SELECT MAX(last.recorded_at) FROM current_patches last
         WHERE last.person_id IN (?1, ?2) AND last.replaced_at IS NULL)
       WHERE person_id IN (?1, ?2) AND replaced_at IS NULL AND EXISTS (SELECT 1 FROM current_patches later
         WHERE later.person_id IN (?1, ?2) AND later.replaced_at IS NULL
           AND (later.recorded_at, later.id) > (current_patches.recorded_at, current_patches.id))`,
    ),
    ofPair("UPDATE current_patches SET person_id = ?2 WHERE person_id = ?1 RETURNING 1"),
    ofPair(
      `DELETE FROM made_to_order_asks WHERE person_id = ?1 AND settled_at IS NULL AND EXISTS (
         SELECT 1 FROM made_to_order_asks own WHERE own.person_id = ?2 AND own.settled_at IS NULL
            AND own.kind = made_to_order_asks.kind AND own.tier = made_to_order_asks.tier)`,
    ),
    ofPair("UPDATE made_to_order_asks SET person_id = ?2 WHERE person_id = ?1 RETURNING 1"),
  ];
}

/** What ends with the record let go: its sessions, its codes, its changes of number, and PostHog's word on it. */
export function endStatements(db: D1Database, { merged }: Pair, now: Date): D1PreparedStatement[] {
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
export function measuredStatements(db: D1Database, { kept }: Pair, at: string): D1PreparedStatement[] {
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

/**
 * The rows that pass to the kept record: in a way of their own, as they are, or where it has none of the same. Each
 * statement that passes rows on answers with them, as its changes count what a trigger writes beside it too.
 */
export function moveStatements(db: D1Database, pair: Pair, at: string): D1PreparedStatement[] {
  const ofPair = (sql: string) => db.prepare(sql).bind(pair.merged, pair.kept);
  return [
    // First, while whose visits are whose can still be told.
    ...oneAddressStatements(db, pair, at),
    ...ownWays(db, pair),
    ...ONE_EACH.flatMap((table) => [
      ofPair(`DELETE FROM ${table} WHERE person_id = ?1 AND EXISTS (SELECT 1 FROM ${table} WHERE person_id = ?2)`),
      ofPair(`UPDATE ${table} SET person_id = ?2 WHERE person_id = ?1 RETURNING 1`),
    ]),
    ...Object.entries(ONE_OF_EACH).flatMap(([table, same]) => [
      ofPair(
        `DELETE FROM ${table} WHERE person_id = ?1 AND EXISTS (SELECT 1 FROM ${table} own WHERE own.person_id = ?2
           AND ${same.map((column) => `own.${column} = ${table}.${column}`).join(" AND ")})`,
      ),
      ofPair(`UPDATE ${table} SET person_id = ?2 WHERE person_id = ?1 RETURNING 1`),
    ]),
    ...MOVED.map((table) => ofPair(`UPDATE ${table} SET person_id = ?2 WHERE person_id = ?1 RETURNING 1`)),
  ];
}

/** What else the hourly pass would move or end, as the column naming the person, and which rows. */
const ALSO_LATE = [
  ["credit_ledger", "person_id"],
  ["made_to_order_asks", "person_id"],
  ["person_attribution", "person_id"],
  ["current_patches", "person_id"],
  ["last_visits", "person_id"],
  ["usage_cohort_members", "person_id"],
  ["referral_attributions", "referred_person_id"],
  ["channel_attributions", "referred_person_id"],
  ["sessions", "subject_id", "subject_kind = 'client' AND revoked_at IS NULL"],
  ["otp_challenges", "person_id", "voided_at IS NULL"],
  ["number_change_requests", "person_id", "state IN ('verifying', 'awaiting_ops')"],
  ["usage_keys", "person_id", "facts_sent IS NOT NULL"],
] as const;

/** In SQL, whether anything has reached the merged record `record` since: what ./late-rows.ts looks for first. */
export const reachedSinceSql = (record: string): string =>
  `(${[
    ...[...MOVED, ...ONE_EACH, ...Object.keys(ONE_OF_EACH)].map((table) => [table, "person_id"] as const),
    ...ALSO_LATE,
  ]
    .map(
      ([table, person, where]) =>
        `EXISTS (SELECT 1 FROM ${table} WHERE ${person} = ${record}${where === undefined ? "" : ` AND ${where}`})`,
    )
    .join(" OR ")})`;

/** The statements that make the two records one, for the caller's batch. They fail whole where either no longer stands. */
export function mergeStatements(db: D1Database, pair: Pair, now: Date): D1PreparedStatement[] {
  const at = now.toISOString();
  return [
    // First: what is written once lets its client change only to the record theirs was merged into (migration 0279).
    ...mergedIntoStatements(db, pair),
    ...endStatements(db, pair, now),
    ...inviteStatements(db, pair),
    ...moveStatements(db, pair, at),
    chatStatement(db, pair),
    ...measuredStatements(db, pair, at),
    ...mergedPeopleStatements(db, pair, at),
    ...upkeepStatements(db, pair, at),
    // The city they wait for, by the city and the address the kept record has now.
    ...cityWaitlistStatements(db, pair.kept, at),
  ];
}

/** Their visits, pieces and milestones read together, once the rows have moved. */
export const upkeepStatements = (db: D1Database, { kept, merged }: Pair, at: string): D1PreparedStatement[] => [
  onePieceWornStatement(db, kept, at),
  ...visitUpkeep(db, { people: [kept] }, at),
  db.prepare("DELETE FROM last_visits WHERE person_id = ?1").bind(merged),
];
