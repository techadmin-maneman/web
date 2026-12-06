// The PostHog cohorts Growth marks for the console, and which of our clients are in each (ADR 0366): each run lists
// them and reads again the keys of each one PostHog has calculated since; a client found joins, one no longer found
// leaves, and a cohort unmarked or gone closes.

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

const KEEP = `INSERT INTO usage_cohorts (posthog_id, name, posthog_count) VALUES (?1, ?2, ?3)
  ON CONFLICT (posthog_id) DO UPDATE SET name = excluded.name, posthog_count = excluded.posthog_count,
    removed_at = NULL`;

/** Its members are as PostHog has them, as of this run. */
const SYNCED = "UPDATE usage_cohorts SET synced_at = ?2 WHERE posthog_id = ?1";

const CALCULATED = "UPDATE usage_cohorts SET calculated_at = ?2, synced_at = ?3 WHERE posthog_id = ?1";

/** Joins only one still matched: erased, a test record or turned off since the run read who is, they do not. */
const JOIN = `INSERT INTO usage_cohort_members (cohort_id, person_id, joined_at) SELECT ?1, ?2, ?3
  WHERE EXISTS (SELECT 1 FROM people p WHERE p.id = ?2 AND p.erased_at IS NULL AND p.test_record = 0
    AND ${usageMeasuredSql("p.id")} = 1)`;

const LEAVE =
  "UPDATE usage_cohort_members SET left_at = ?3 WHERE cohort_id = ?1 AND person_id = ?2 AND left_at IS NULL";

const CLOSE = "UPDATE usage_cohorts SET removed_at = ?2, calculated_at = NULL, synced_at = NULL WHERE posthog_id = ?1";

const ALL_LEAVE = "UPDATE usage_cohort_members SET left_at = ?2 WHERE cohort_id = ?1 AND left_at IS NULL";

/**
 * Brings the console's cohorts up to PostHog's; null where PostHog could not be read, or its list moved between two
 * pages, which the next run tries again.
 */
export async function syncCohorts(
  db: D1Database,
  platform: UsagePlatform,
  run: CohortRun,
): Promise<CohortSyncCount | null> {
  const listed = await markedCohorts(platform, run);
  if (listed === null) return null;
  const at = run.now.toISOString();
  const { results: held } = await db
    .prepare("SELECT posthog_id, calculated_at, removed_at FROM usage_cohorts")
    .all<HeldCohort>();
  const heldById = new Map(held.map((row) => [row.posthog_id, row]));
  const count = { cohorts: 0, joined: 0, left: 0, unmatched: 0 };
  // A cohort PostHog no longer has, or one we hold open that is no longer marked.
  const listedIds = new Set(listed.map(({ id }) => id));
  const closing = new Set(
    held.filter((row) => row.removed_at === null && !listedIds.has(row.posthog_id)).map((row) => row.posthog_id),
  );

  for (const cohort of listed) {
    const before = heldById.get(cohort.id);
    await db.prepare(KEEP).bind(cohort.id, cohort.name, cohort.count).run();
    if (cohort.calculating) {
      count.cohorts += 1;
      continue;
    }
    if (before?.removed_at === null && before.calculated_at === cohort.calculatedAt) {
      await db.prepare(SYNCED).bind(cohort.id, at).run();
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

/**
 * Every marked cohort, a call a page; null where a page could not be read, the calls ran out, or the list's count
 * changed between pages, so none closes. PostHog lists its cohorts newest first (`order_by("-created_at")` in its
 * posthog/api/cohort.py, unsearched): one made between pages pushes the rest down a place, so one may be read twice
 * but none missed; one deleted pulls them up, and the count tells.
 */
async function markedCohorts(platform: UsagePlatform, run: CohortRun): Promise<readonly UsageCohort[] | null> {
  const marked: UsageCohort[] = [];
  let count: number | null | undefined;
  for (let from: number | null = 0; from !== null;) {
    if (!run.budget.spend(1)) return null;
    const page = await platform.consoleCohorts(from);
    if (page.kind !== "read") {
      run.log.warn("usage_cohorts_unread", { kind: page.kind, error: page.error });
      return null;
    }
    // A cohort made or deleted between two pages moves the rest across them, so one may never be read.
    if (count !== undefined && page.value.count !== count) {
      run.log.warn("usage_cohorts_moved", { from, count: page.value.count });
      return null;
    }
    count = page.value.count;
    marked.push(...page.value.cohorts);
    from = page.value.next;
  }
  return marked;
}

/**
 * Writes who joined and who left one cohort, from the keys PostHog holds in it now. Read in part, a member not found
 * may be past the part: no one leaves, and the cohort is read again on the next run.
 */
async function settleMembers(
  db: D1Database,
  cohort: UsageCohort,
  read: { readonly keys: readonly string[]; readonly whole: boolean },
  at: string,
): Promise<{ joined: number; left: number; unmatched: number }> {
  const { results: matched } = await db.prepare(MATCHED).bind(JSON.stringify(read.keys)).all<{ person_id: string }>();
  const found = new Set(matched.map(({ person_id }) => person_id));
  const { results: open } = await db.prepare(OPEN).bind(cohort.id).all<{ person_id: string }>();
  const already = new Set(open.map(({ person_id }) => person_id));
  const joining = [...found].filter((id) => !already.has(id));
  const leaving = read.whole ? [...already].filter((id) => !found.has(id)) : [];
  const statements = [
    ...joining.map((id) => db.prepare(JOIN).bind(cohort.id, id, at)),
    ...leaving.map((id) => db.prepare(LEAVE).bind(cohort.id, id, at)),
    ...(read.whole ? [db.prepare(CALCULATED).bind(cohort.id, cohort.calculatedAt, at)] : []),
  ];
  const results = statements.length === 0 ? [] : await db.batch(statements);
  const joined = results.slice(0, joining.length).reduce((sum, { meta }) => sum + meta.changes, 0);
  return { joined, left: leaving.length, unmatched: read.keys.length - found.size };
}
