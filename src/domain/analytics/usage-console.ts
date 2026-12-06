// What the console shows of the PostHog cohorts (docs/posthog/DESIGN.md): each open cohort with how many of the clients
// the caller reaches are in it now, and how many joined today; a cohort's members, each to be sent WhatsApp where they
// take news of launches, else called; and a client's cohorts and ten newest named actions, with PostHog's pages for
// their person and each action's recording. A client who turned measurement off shows none of it.

import { POSTHOG_API, POSTHOG_PROJECT_ID } from "../../config/usage.ts";
import { usageActionNameOf } from "../../config/usage-actions.ts";
import type { UsagePlatform, UsageRecent } from "../../providers/posthog/index.ts";
import { stageSql, type ClientStage, type StageDays } from "../clients/client-stage.ts";
import { clientCityOf, withinReach } from "../clients/places.ts";
import { latestConsentSql } from "../privacy/consents.ts";
import { usageMeasured, usageMeasuredSql } from "./usage-choice.ts";

const NAMED = 10;
/** How long a client's newest events are kept, so a page opened again asks PostHog nothing. */
const KEPT_SECONDS = 5 * 60;
const PROJECT_PAGES = `${POSTHOG_API}/project/${String(POSTHOG_PROJECT_ID)}`;

export interface CohortListed {
  readonly id: number;
  readonly name: string;
  readonly members: number;
  readonly joined_today: number;
  readonly posthog_count: number;
  readonly synced_at: string;
}

export interface CohortMember {
  readonly id: string;
  readonly name: string;
  readonly city: string | null;
  readonly stage: ClientStage;
  readonly joined_at: string;
  readonly reach: "whatsapp" | "call";
}

export interface ClientUsage {
  readonly measured: boolean;
  readonly cohorts: readonly { readonly id: number; readonly name: string; readonly joined_at: string }[];
  /** Null where PostHog could not be read. */
  readonly actions:
    readonly { readonly name: string; readonly at: string; readonly recording_url: string | null }[] | null;
  readonly person_url: string | null;
}

/**
 * A member in the cohort now whom the caller reaches (?1: reachBinding): not erased, not a test record, and still
 * measured, as one who turned it off leaves only when PostHog next calculates the cohort.
 */
const IN_NOW = `m.left_at IS NULL AND client.erased_at IS NULL AND client.test_record = 0
  AND ${usageMeasuredSql("client.id")} = 1 AND ${withinReach("client", "client", "?1")}`;

const LISTED = `SELECT c.posthog_id AS id, c.name,
    (SELECT COUNT(*) FROM usage_cohort_members m JOIN people client ON client.id = m.person_id
     WHERE m.cohort_id = c.posthog_id AND ${IN_NOW}) AS members,
    (SELECT COUNT(*) FROM usage_cohort_members m JOIN people client ON client.id = m.person_id
     WHERE m.cohort_id = c.posthog_id AND ${IN_NOW} AND m.joined_at >= ?2) AS joined_today,
    c.posthog_count, c.synced_at
  FROM usage_cohorts c WHERE c.removed_at IS NULL ORDER BY c.name, c.posthog_id`;

const OPEN_COHORT = `SELECT posthog_id AS id, name, posthog_count, synced_at FROM usage_cohorts
  WHERE posthog_id = ?1 AND removed_at IS NULL`;

const MEMBERS = `SELECT client.id, client.name, ${clientCityOf("client")} AS city,
    ${stageSql("client", "?3", "?4")} AS stage, m.joined_at,
    CASE WHEN ${latestConsentSql("client.id", "whatsapp_launches")} = 1 THEN 'whatsapp' ELSE 'call' END AS reach
  FROM usage_cohort_members m JOIN people client ON client.id = m.person_id
  WHERE m.cohort_id = ?2 AND ${IN_NOW}
  ORDER BY m.joined_at DESC, client.name, client.id`;

const CLIENT_COHORTS = `SELECT c.posthog_id AS id, c.name, m.joined_at FROM usage_cohort_members m
  JOIN usage_cohorts c ON c.posthog_id = m.cohort_id
  WHERE m.person_id = ?1 AND m.left_at IS NULL AND c.removed_at IS NULL ORDER BY m.joined_at DESC, c.name`;

/** The open cohorts; `todayFrom` is when today began in India, as an ISO time. */
export async function listCohorts(
  db: D1Database,
  { reach, todayFrom }: { readonly reach: string | null; readonly todayFrom: string },
): Promise<readonly CohortListed[]> {
  return (await db.prepare(LISTED).bind(reach, todayFrom).all<CohortListed>()).results;
}

/** An open cohort and the members the caller reaches, newest first; null for a closed or unknown one. */
export async function cohortMembers(
  db: D1Database,
  cohortId: number,
  { reach, days }: { readonly reach: string | null; readonly days: StageDays },
): Promise<{
  readonly cohort: Omit<CohortListed, "members" | "joined_today">;
  readonly members: CohortMember[];
} | null> {
  const cohort = await db.prepare(OPEN_COHORT).bind(cohortId).first<Omit<CohortListed, "members" | "joined_today">>();
  if (cohort === null) return null;
  const { results } = await db.prepare(MEMBERS).bind(reach, cohortId, days.grace, days.today).all<CohortMember>();
  return { cohort, members: results };
}

/** A client's cohorts and newest named actions, their events kept five minutes where a cache is given. */
export async function clientUsage(
  db: D1Database,
  platform: UsagePlatform | null,
  personId: string,
  { cache }: { readonly cache: Cache | null },
): Promise<ClientUsage> {
  if (!(await usageMeasured(db, personId))) return { measured: false, cohorts: [], actions: [], person_url: null };
  const [{ results: cohorts }, keyed] = await Promise.all([
    db.prepare(CLIENT_COHORTS).bind(personId).all<{ id: number; name: string; joined_at: string }>(),
    db
      .prepare("SELECT usage_key FROM usage_keys WHERE person_id = ?1 AND forgotten_at IS NULL")
      .bind(personId)
      .first<{ usage_key: string }>(),
  ]);
  if (keyed === null || platform === null) return { measured: true, cohorts, actions: [], person_url: null };
  const events = await newestEvents(platform, keyed.usage_key, cache);
  return {
    measured: true,
    cohorts,
    actions: events === null ? null : namedActions(events),
    person_url: `${PROJECT_PAGES}/person/${encodeURIComponent(keyed.usage_key)}`,
  };
}

function namedActions(events: readonly UsageRecent[]): ClientUsage["actions"] {
  return events
    .flatMap((event) => {
      const name = usageActionNameOf(event);
      if (name === null) return [];
      const recording =
        event.sessionId === null ? null : `${PROJECT_PAGES}/replay/${encodeURIComponent(event.sessionId)}`;
      return [{ name, at: event.at, recording_url: recording }];
    })
    .slice(0, NAMED);
}

/** The key's newest events, from the cache where kept; null where PostHog could not be read. */
async function newestEvents(
  platform: UsagePlatform,
  key: string,
  cache: Cache | null,
): Promise<readonly UsageRecent[] | null> {
  const request = new Request(`https://usage.cache.maneman.in/recent/${key}`);
  const kept = await cache?.match(request).catch(() => undefined);
  if (kept !== undefined) return kept.json<UsageRecent[]>();
  const answer = await platform.recentEvents(key);
  if (answer.kind !== "read") return null;
  const keeping = new Response(JSON.stringify(answer.value), {
    headers: { "Cache-Control": `max-age=${String(KEPT_SECONDS)}` },
  });
  await cache?.put(request, keeping).catch(() => undefined);
  return answer.value;
}
