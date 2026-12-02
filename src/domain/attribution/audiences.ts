// The Converted clients lists (docs/decisions/0355-converted-clients-audiences.md): a client whose first fit is paid is
// added, once, to Google's and Meta's lists of our clients, so our ads for a first fitting skip them; one erased, or
// who asked that nothing of theirs go to Google or Meta, is taken off again. Each list keeps its own rows, tries and
// holds, apart from the conversions, so a list that fails never holds up or repeats a conversion; a retry adds
// nothing, one row a client and platform, and each platform counts a member once.

import { ALERT_WORDS } from "../../config/alert-words.ts";
import { googlePhoneHash, metaPhoneHash } from "../../lib/ad-match.ts";
import type { CallBudget } from "../../lib/call-budget.ts";
import { MINUTE_MS } from "../../lib/durations.ts";
import type { Logger } from "../../log.ts";
import type {
  AudienceList,
  AudienceLists,
  AudienceOutcome,
  AudiencePlatform,
} from "../../providers/audiences/index.ts";
import type { AlertOnce, ResolveAlert } from "../platform/alerts.ts";

/** How long each try after a failure waits, in minutes; an add is given up after the last, a removal never. */
const WAITS_MINUTES = [1, 5, 30, 120, 720] as const;

/** How long a platform that refuses our account or list is left before its members are tried again. */
const HELD_MINUTES = 60;

/** How many of each platform's members one run takes at most. */
const PER_RUN = 25;

const PLATFORM_NAMES: Readonly<Record<AudiencePlatform, string>> = { google: "Google Ads", meta: "Meta" };

/**
 * The statements that put the clients `whose` names (SQL reading the JSON list bound as ?1) on both lists once their
 * first fit's payment is recorded, to follow it in the same batch: to be added, or never, for a test record or one who
 * asked that nothing go to Google or Meta. `at` (?2) is the write's own time.
 */
export function audienceJoinStatements(db: D1Database, whose: string, list: string, at: string): D1PreparedStatement[] {
  return (["google", "meta"] as const satisfies readonly AudiencePlatform[]).map((platform) =>
    db
      .prepare(
        `INSERT INTO audience_members (person_id, platform, state, error, created_at)
         SELECT c.person_id, '${platform}',
           CASE WHEN p.test_record = 1 OR pa.sharing_stopped_at IS NOT NULL THEN 'skipped' ELSE 'pending' END,
           CASE WHEN p.test_record = 1 THEN 'test_record' WHEN pa.sharing_stopped_at IS NOT NULL THEN 'sharing_stopped'
           END, ?2
         FROM conversions c JOIN people p ON p.id = c.person_id
           LEFT JOIN person_attribution pa ON pa.person_id = c.person_id
         WHERE c.event = 'first_fit_paid' AND c.person_id IN (${whose})
         ON CONFLICT DO NOTHING`,
      )
      .bind(list, at),
  );
}

/**
 * The statement that takes a client off both lists, as they are erased or ask us to stop: one on a list is to be taken
 * off at once, one still to be added never is. `why` says which.
 */
export function audienceLeaveStatement(
  db: D1Database,
  personId: string,
  why: "erased" | "sharing_stopped",
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE audience_members SET state = CASE state WHEN 'added' THEN 'removing' ELSE 'skipped' END,
         error = CASE state WHEN 'added' THEN NULL ELSE ?2 END, next_at = NULL, tries = 0
       WHERE person_id = ?1 AND state IN ('added', 'pending')`,
    )
    .bind(personId, why);
}

interface Due {
  readonly person_id: string;
  readonly state: "pending" | "removing";
  readonly member_hash: string | null;
  readonly tries: number;
  readonly mobile_e164: string | null;
  readonly test_record: number;
  readonly erased_at: string | null;
  readonly sharing_stopped_at: string | null;
  readonly first_fit_at: string | null;
}

const DUE = `SELECT m.person_id, m.state, m.member_hash, m.tries, p.mobile_e164, p.test_record, p.erased_at,
    pa.sharing_stopped_at,
    (SELECT MIN(c.occurred_at) FROM conversions c WHERE c.person_id = m.person_id AND c.event = 'first_fit_paid')
      AS first_fit_at
  FROM audience_members m JOIN people p ON p.id = m.person_id
    LEFT JOIN person_attribution pa ON pa.person_id = m.person_id
  WHERE m.platform = ?1 AND m.state IN ('pending', 'removing') AND (m.next_at IS NULL OR m.next_at <= ?2)
  ORDER BY m.created_at LIMIT ?3`;

const WRITE = `UPDATE audience_members SET state = ?3, member_hash = ?4, tries = ?5, next_at = ?6, error = ?7,
    added_at = COALESCE(?8, added_at), removed_at = COALESCE(?9, removed_at)
  WHERE person_id = ?1 AND platform = ?2`;

/** What a run needs: its time, its budget of outside calls, its log, ops' alerts, and the day sending began. */
export interface AudienceRun {
  readonly now: Date;
  readonly budget: CallBudget;
  readonly log: Logger;
  readonly alerts: { readonly alertOnce: AlertOnce; readonly resolveAlert: ResolveAlert };
  readonly sendsFrom: string | null;
}

/** Why a client waiting to be added never is, or null where they are to be. */
function notToAdd(due: Due, sendsFrom: string | null): string | null {
  if (due.test_record === 1) return "test_record";
  if (due.erased_at !== null) return "erased";
  if (due.sharing_stopped_at !== null) return "sharing_stopped";
  if (due.mobile_e164 === null) return "no_number";
  // A first fit from before sending began is history its client was never told would be shared.
  if (sendsFrom !== null && (due.first_fit_at === null || due.first_fit_at < sendsFrom)) return "before_release";
  return null;
}

const hashFor = (platform: AudiencePlatform, mobile: string) =>
  platform === "google" ? googlePhoneHash(mobile) : metaPhoneHash(mobile);

/** The row as an outcome leaves it. */
function written(
  db: D1Database,
  row: { readonly platform: AudiencePlatform; readonly due: Due; readonly hash: string | null; readonly now: Date },
  outcome: AudienceOutcome | { readonly kind: "skipped"; readonly why: string },
): D1PreparedStatement {
  const { platform, due, hash, now } = row;
  const at = now.toISOString();
  const adding = due.state === "pending";
  const set = (values: {
    state: string;
    hash: string | null;
    tries: number;
    next: string | null;
    error: string | null;
  }) =>
    db
      .prepare(WRITE)
      .bind(
        due.person_id,
        platform,
        values.state,
        values.hash,
        values.tries,
        values.next,
        values.error,
        values.state === "added" ? at : null,
        values.state === "removed" ? at : null,
      );
  const later = (minutes: number) => new Date(now.getTime() + minutes * MINUTE_MS).toISOString();
  if (outcome.kind === "skipped")
    return set({ state: "skipped", hash: null, tries: 0, next: null, error: outcome.why });
  if (outcome.kind === "done") {
    return adding
      ? set({ state: "added", hash, tries: 0, next: null, error: null })
      : set({ state: "removed", hash: null, tries: 0, next: null, error: null });
  }
  if (outcome.kind === "held") {
    return set({
      state: due.state,
      hash: due.member_hash,
      tries: due.tries,
      next: later(HELD_MINUTES),
      error: outcome.error,
    });
  }
  // A removal the platform refuses for good leaves nothing of ours it would take off.
  if (outcome.kind === "refused") {
    return adding
      ? set({ state: "failed", hash: null, tries: due.tries + 1, next: null, error: outcome.error })
      : set({ state: "removed", hash: null, tries: due.tries + 1, next: null, error: outcome.error });
  }
  const wait = WAITS_MINUTES[due.tries];
  if (adding && wait === undefined) {
    return set({ state: "failed", hash: null, tries: due.tries + 1, next: null, error: outcome.error });
  }
  // A removal is never given up: it is tried again at the longest wait for as long as it takes.
  const minutes = wait ?? WAITS_MINUTES[WAITS_MINUTES.length - 1] ?? 720;
  return set({
    state: due.state,
    hash: due.member_hash,
    tries: due.tries + 1,
    next: later(minutes),
    error: outcome.error,
  });
}

async function sendFor(
  db: D1Database,
  platform: AudiencePlatform,
  list: AudienceList,
  run: AudienceRun,
): Promise<Record<string, number>> {
  const { results } = await db.prepare(DUE).bind(platform, run.now.toISOString(), PER_RUN).all<Due>();
  const counted: Record<string, number> = {};
  for (const due of results) {
    let hash: string | null = due.member_hash;
    let outcome: AudienceOutcome | { kind: "skipped"; why: string };
    const why = due.state === "pending" ? notToAdd(due, run.sendsFrom) : null;
    if (why !== null) outcome = { kind: "skipped", why };
    else if (due.state === "removing" && hash === null) outcome = { kind: "done" };
    else {
      if (!run.budget.spend(platform === "google" ? 2 : 1)) break;
      if (due.state === "pending") {
        hash = await hashFor(platform, due.mobile_e164 ?? "");
        outcome = await list.add(hash);
      } else outcome = await list.remove(hash ?? "");
    }
    await written(db, { platform, due, hash, now: run.now }, outcome).run();
    counted[`${due.state}_${outcome.kind}`] = (counted[`${due.state}_${outcome.kind}`] ?? 0) + 1;
    if (outcome.kind === "held") {
      // Every call would be refused the same way: the rest wait with it, and ops are told once.
      await db
        .prepare(
          `UPDATE audience_members SET next_at = ?2
           WHERE platform = ?1 AND state IN ('pending', 'removing') AND (next_at IS NULL OR next_at <= ?3)`,
        )
        .bind(platform, new Date(run.now.getTime() + HELD_MINUTES * MINUTE_MS).toISOString(), run.now.toISOString())
        .run();
      run.log.warn("audiences_held", { platform, error: outcome.error });
      await run.alerts.alertOnce({
        key: `audiences_held:${platform}`,
        message: ALERT_WORDS.audiences_held({ platform: PLATFORM_NAMES[platform], error: outcome.error }),
      });
      break;
    }
    if (outcome.kind === "refused") run.log.warn("audience_refused", { platform, error: outcome.error });
  }
  if ((counted.pending_done ?? 0) + (counted.removing_done ?? 0) > 0) {
    await run.alerts.resolveAlert(`audiences_held:${platform}`);
  }
  return counted;
}

/** One run's adds and removals, to each list that is on; a list that is off keeps its members waiting. */
export async function sendAudiences(db: D1Database, lists: AudienceLists, run: AudienceRun): Promise<void> {
  for (const platform of ["google", "meta"] as const) {
    const list = lists[platform];
    if (list === null) continue;
    const counted = await sendFor(db, platform, list, run);
    if (Object.keys(counted).length > 0) run.log.info("audiences_sent", { platform, ...counted });
  }
}
