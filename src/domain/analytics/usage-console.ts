// What the console shows of the PostHog cohorts (ADR 0366): each open cohort with the clients the caller reaches in it
// now and those who joined today; a cohort's members and how each is reached; and a client's cohorts and ten newest
// named actions, with links to PostHog. Nothing shows of a client who turned measurement off, or of a test record.

import { usageActionNameOf } from "../../config/usage-actions.ts";
import { sha256Hex } from "../../lib/hash.ts";
import { goneNumberSql } from "../../lib/mobile.ts";
import type { UsagePlatform, UsageRecent } from "../../providers/posthog/index.ts";
import { stageSql, type ClientStage, type StageDays } from "../clients/client-stage.ts";
import { clientCityOf, withinReach } from "../clients/places.ts";
import { latestConsentSql } from "../privacy/consents.ts";
import { usageMeasured, usageMeasuredSql } from "./usage-choice.ts";

const NAMED = 10;
/** How long a client's newest named actions are kept, so a page opened again asks PostHog nothing. */
const KEPT_SECONDS = 5 * 60;

export interface CohortListed {
  readonly id: number;
  readonly name: string;
  readonly members: number;
  readonly joined_today: number;
  readonly posthog_count: number;
  readonly synced_at: string | null;
}

export interface CohortMember {
  readonly id: string;
  readonly name: string;
  readonly city: string | null;
  readonly stage: ClientStage;
  readonly joined_at: string;
  readonly reach: "whatsapp" | "call" | "none";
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
 * A member in the cohort now whom the caller reaches (?1: reachBinding): not erased; not a test record, who would
 * otherwise stay until PostHog next calculates the cohort; and still measured, should a restore put back rows that
 * turning it off deleted.
 */
const IN_NOW = `m.left_at IS NULL AND client.erased_at IS NULL AND client.test_record = 0
  AND ${usageMeasuredSql("client.id")} = 1 AND ${withinReach("client", "client", "?1")}`;

/**
 * How a member is reached, as PR 3 sends: WhatsApp where their latest word on news of launches is yes; else a call,
 * where they let us contact them and never turned our WhatsApp off (a STOP reply that withdrew a consent, a stop link
 * or the app's switch); and no one reaches a number given up to its new holder. A STOP reply from a client who had
 * given no WhatsApp consent writes nothing, so one otherwise reached by a call still reads "call" here until PR 3
 * reads the reply itself (docs/posthog/PLAN.md, 3.4).
 */
const REACH = `CASE WHEN client.mobile_e164 = ${goneNumberSql("released", "client.id")} THEN 'none'
    WHEN ${latestConsentSql("client.id", "whatsapp_launches")} = 1 THEN 'whatsapp'
    WHEN client.contactable = 1 AND ${latestConsentSql("client.id", "whatsapp_launches")} IS NULL
      AND ${latestConsentSql("client.id", "whatsapp_visits")} IS NOT 0 THEN 'call'
    ELSE 'none' END`;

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
    ${REACH} AS reach
  FROM usage_cohort_members m JOIN people client ON client.id = m.person_id
  WHERE m.cohort_id = ?2 AND ${IN_NOW}
  ORDER BY m.joined_at DESC, client.name, client.id`;

/** Nothing of an erased or test record is shown, as the sync keeps nothing of one. */
const SHOWN = "p.erased_at IS NULL AND p.test_record = 0";

const CLIENT_COHORTS = `SELECT c.posthog_id AS id, c.name, m.joined_at FROM usage_cohort_members m
  JOIN usage_cohorts c ON c.posthog_id = m.cohort_id JOIN people p ON p.id = m.person_id
  WHERE m.person_id = ?1 AND m.left_at IS NULL AND c.removed_at IS NULL AND ${SHOWN}
  ORDER BY m.joined_at DESC, c.name`;

const CLIENT_KEY = `SELECT k.usage_key FROM usage_keys k JOIN people p ON p.id = k.person_id
  WHERE k.person_id = ?1 AND k.forgotten_at IS NULL AND ${SHOWN}`;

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

/** A client's cohorts and newest named actions, the actions kept five minutes where a cache is given. */
export async function clientUsage(
  db: D1Database,
  platform: UsagePlatform | null,
  personId: string,
  { cache }: { readonly cache: Cache | null },
): Promise<ClientUsage> {
  if (!(await usageMeasured(db, personId))) return { measured: false, cohorts: [], actions: [], person_url: null };
  const [{ results: cohorts }, keyed] = await Promise.all([
    db.prepare(CLIENT_COHORTS).bind(personId).all<{ id: number; name: string; joined_at: string }>(),
    db.prepare(CLIENT_KEY).bind(personId).first<{ usage_key: string }>(),
  ]);
  if (keyed === null || platform === null) return { measured: true, cohorts, actions: [], person_url: null };
  const { pages } = platform;
  return {
    measured: true,
    cohorts,
    actions: await newestActions(platform, keyed.usage_key, cache),
    person_url: pages === null ? null : `${pages}/person/${encodeURIComponent(keyed.usage_key)}`,
  };
}

/** The key's newest named actions, kept under a hash of it; null where PostHog could not be read. */
async function newestActions(
  platform: UsagePlatform,
  key: string,
  cache: Cache | null,
): Promise<ClientUsage["actions"]> {
  const request = new Request(`https://usage.cache.maneman.in/${await sha256Hex(key)}`);
  const kept = await cache?.match(request).catch(() => undefined);
  if (kept !== undefined) return kept.json<ClientUsage["actions"]>();
  const answer = await platform.recentEvents(key);
  if (answer.kind !== "read") return null;
  const actions = namedActions(answer.value, platform.pages);
  const keeping = new Response(JSON.stringify(actions), {
    headers: { "Cache-Control": `max-age=${String(KEPT_SECONDS)}` },
  });
  await cache?.put(request, keeping).catch(() => undefined);
  return actions;
}

function namedActions(events: readonly UsageRecent[], pages: string | null): ClientUsage["actions"] {
  return events
    .flatMap((event) => {
      const name = usageActionNameOf(event);
      if (name === null) return [];
      const recording =
        pages === null || event.sessionId === null ? null : `${pages}/replay/${encodeURIComponent(event.sessionId)}`;
      return [{ name, at: event.at, recording_url: recording }];
    })
    .slice(0, NAMED);
}
