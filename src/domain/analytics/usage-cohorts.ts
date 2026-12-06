// The PostHog cohorts Growth marks for the console, and which of our clients are in each (docs/posthog/DESIGN.md).
// Each run lists the marked cohorts and reads the keys of each one PostHog has calculated again since we last did. A
// key is matched to the client measured under it; one we hold no one for, or one of an erased or test record or a
// client who turned measurement off, is in PostHog's number and nothing else of it is kept. A client found joins from
// that run; one no longer found leaves. A cohort no longer marked, or gone from PostHog, closes, its members leaving.

import type { CallBudget } from "../../lib/call-budget.ts";
import type { Logger } from "../../log.ts";
import type { UsageCohort, UsagePlatform } from "../../providers/posthog/index.ts";
import { usageMeasuredSql } from "./usage-choice.ts";

/** What a run needs: its time, its budget of outside calls and its log. */
export interface CohortRun {
  readonly now: Date;
  readonly budget: CallBudget;
  readonly log: Logger;
}

/** What a run did: the marked cohorts it kept, who joined and left, and the keys it matched to no one. */
export interface CohortSyncCount {
  readonly cohorts: number;
  readonly joined: number;
  readonly left: number;
  readonly unmatched: number;
}

interface HeldCohort {
  readonly posthog_id: number;
  readonly calculated_at: string | null;
  readonly removed_at: string | null;
}

/** The clients measured under the keys given, as one JSON list. */
const MATCHED = `SELECT k.person_id FROM usage_keys k JOIN people p ON p.id = k.person_id
  WHERE k.usage_key IN (SELECT value FROM json_each(?1))
    AND k.forgotten_at IS NULL AND p.erased_at IS NULL AND p.test_record = 0 AND ${usageMeasuredSql("p.id")} = 1`;

const OPEN = "SELECT person_id FROM usage_cohort_members WHERE cohort_id = ?1 AND left_at IS NULL";

const KEEP = `INSERT INTO usage_cohorts (posthog_id, name, posthog_count, synced_at) VALUES (?1, ?2, ?3, ?4)
  ON CONFLICT (posthog_id) DO UPDATE SET name = excluded.name, posthog_count = excluded.posthog_count,
    synced_at = excluded.synced_at, removed_at = NULL`;

const CALCULATED = "UPDATE usage_cohorts SET calculated_at = ?2 WHERE posthog_id = ?1";

const JOIN = "INSERT INTO usage_cohort_members (cohort_id, person_id, joined_at) VALUES (?1, ?2, ?3)";

const LEAVE =
  "UPDATE usage_cohort_members SET left_at = ?3 WHERE cohort_id = ?1 AND person_id = ?2 AND left_at IS NULL";

const CLOSE = "UPDATE usage_cohorts SET removed_at = ?2, calculated_at = NULL WHERE posthog_id = ?1";

const ALL_LEAVE = "UPDATE usage_cohort_members SET left_at = ?2 WHERE cohort_id = ?1 AND left_at IS NULL";

/** Brings the console's cohorts up to PostHog's; null where PostHog could not be read, which the next run tries again. */
export async function syncCohorts(
  db: D1Database,
  platform: UsagePlatform,
  run: CohortRun,
): Promise<CohortSyncCount | null> {
  if (!run.budget.spend(1)) return null;
  const listed = await platform.consoleCohorts();
  if (listed.kind !== "read") {
    run.log.warn("usage_cohorts_unread", { kind: listed.kind, error: listed.error });
    return null;
  }
  const at = run.now.toISOString();
  const { results: held } = await db
    .prepare("SELECT posthog_id, calculated_at, removed_at FROM usage_cohorts")
    .all<HeldCohort>();
  const heldById = new Map(held.map((row) => [row.posthog_id, row]));
  const count = { cohorts: 0, joined: 0, left: 0, unmatched: 0 };
  // A cohort PostHog no longer has, or one we hold open that is no longer marked.
  const listedIds = new Set(listed.value.map(({ id }) => id));
  const closing = new Set(
    held.filter((row) => row.removed_at === null && !listedIds.has(row.posthog_id)).map((row) => row.posthog_id),
  );

  for (const cohort of listed.value) {
    const before = heldById.get(cohort.id);
    await db.prepare(KEEP).bind(cohort.id, cohort.name, cohort.count, at).run();
    const unchanged = before?.removed_at === null && before.calculated_at === cohort.calculatedAt;
    if (cohort.calculating || unchanged) {
      count.cohorts += 1;
      continue;
    }
    if (!run.budget.spend(1)) break;
    const keys = await platform.cohortKeys(cohort.id);
    if (keys.kind === "gone") {
      closing.add(cohort.id);
      continue;
    }
    count.cohorts += 1;
    if (keys.kind !== "read") {
      run.log.warn("usage_cohort_unread", { cohort: cohort.id, kind: keys.kind, error: keys.error });
      continue;
    }
    const moved = await settleMembers(db, cohort, keys.value, at);
    count.joined += moved.joined;
    count.left += moved.left;
    count.unmatched += moved.unmatched;
  }

  for (const id of closing) {
    const { meta } = await db.prepare(ALL_LEAVE).bind(id, at).run();
    await db.prepare(CLOSE).bind(id, at).run();
    count.left += meta.changes;
  }

  run.log.info("usage_cohorts_synced", count);
  return count;
}

/** Writes who joined and who left one cohort, from the keys PostHog holds in it now. */
async function settleMembers(
  db: D1Database,
  cohort: UsageCohort,
  keys: readonly string[],
  at: string,
): Promise<{ joined: number; left: number; unmatched: number }> {
  const { results: matched } = await db.prepare(MATCHED).bind(JSON.stringify(keys)).all<{ person_id: string }>();
  const found = new Set(matched.map(({ person_id }) => person_id));
  const { results: open } = await db.prepare(OPEN).bind(cohort.id).all<{ person_id: string }>();
  const already = new Set(open.map(({ person_id }) => person_id));
  const joining = [...found].filter((id) => !already.has(id));
  const leaving = [...already].filter((id) => !found.has(id));
  await db.batch([
    ...joining.map((id) => db.prepare(JOIN).bind(cohort.id, id, at)),
    ...leaving.map((id) => db.prepare(LEAVE).bind(cohort.id, id, at)),
    db.prepare(CALCULATED).bind(cohort.id, cohort.calculatedAt),
  ]);
  return { joined: joining.length, left: leaving.length, unmatched: keys.length - found.size };
}
