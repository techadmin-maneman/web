// What the console shows of the PostHog cohorts (ADR 0366): each open cohort with the clients the caller reaches in it
// now, by the day they joined us, and what has come of everyone who has been in it; a cohort's members and how each is
// reached; and a client's cohorts and ten newest named actions, with links to PostHog. Nothing shows of a client who
// turned measurement off, or of a test record.

import { usageActionNameOf } from "../../config/usage-actions.ts";
import { sha256Hex } from "../../lib/hash.ts";
import { instantsOf, type Days } from "../../lib/india-time.ts";
import { clientChannelSql, type ChannelCode } from "../../policy/channels.ts";
import { NOT_CONTACTED, type CohortStatus } from "../../policy/lead-groups.ts";
import type { UsagePlatform, UsageRecent } from "../../providers/posthog/index.ts";
import { stageSql, type ClientStage, type StageDays } from "../clients/client-stage.ts";
import { clientCityOf, withinReach } from "../clients/places.ts";
import { campaignSql } from "../attribution/person-link.ts";
import { cohortStatusSql, lastMessagedSql } from "../leads/cohort-status.ts";
import { joinedSql, joinedWithinSql } from "../leads/joined.ts";
import { lastContactColumns, type LastContactRow } from "../leads/last-contact.ts";
import { bookedSql } from "../leads/lead-groups.ts";
import { REACH, type Reached } from "../privacy/reached-by.ts";
import { usageMeasured, usageMeasuredSql } from "./usage-choice.ts";

const NAMED = 10;
/** How long a client's newest named actions are kept, so a page opened again asks PostHog nothing. */
const KEPT_SECONDS = 5 * 60;

export interface CohortListed {
  readonly id: number;
  readonly name: string;
  /** The clients in it now who joined us in the days chosen, and those of them nobody has contacted since. */
  readonly members: number;
  readonly not_contacted: number;
  /** Everyone who has been in it and joined in those days, and how many booked or paid since they came into it. */
  readonly been: number;
  readonly booked_or_paid: number;
  /** All our clients in it now, whatever their place and the days chosen: what PostHog's own count is held against. */
  readonly our_count: number;
  readonly posthog_count: number;
  readonly synced_at: string | null;
}

export type OpenCohort = Pick<CohortListed, "id" | "name" | "posthog_count" | "synced_at">;

export interface CohortMember extends LastContactRow {
  readonly id: string;
  readonly name: string;
  readonly mobile_e164: string;
  readonly status: CohortStatus;
  readonly city: string | null;
  readonly stage: ClientStage;
  readonly channel: ChannelCode;
  readonly campaign: string | null;
  /** When they joined us, which may be long before they came into the cohort. */
  readonly joined_at: string;
  readonly messaged_at: string | null;
  readonly reach: Reached;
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
 * A member who may be shown: not erased; not a test record, who would otherwise stay until PostHog next calculates the
 * cohort; and still measured, should a restore put back rows that turning it off deleted.
 */
const MAY_SHOW = `client.erased_at IS NULL AND client.test_record = 0 AND ${usageMeasuredSql("client.id")} = 1`;

/** One the caller reaches (?1: reachBinding) who joined us in the days chosen (?2 and ?3: instantsOf). */
const CHOSEN = `${MAY_SHOW} AND ${withinReach("client", "client", "?1")} AND ${joinedWithinSql("client", "?2", "?3")}`;

/** The same, in the cohort now. */
export const IN_NOW = `m.left_at IS NULL AND ${CHOSEN}`;

/**
 * Where a member in the cohort stands, a contact counting from when they came into it. That they have booked is what
 * their stage says, so it is no status here.
 */
export const MEMBER_STATUS = cohortStatusSql({ booked: "0", since: "m.joined_at" });

const PEOPLE = `usage_cohort_members m JOIN people client ON client.id = m.person_id
    LEFT JOIN person_attribution pa ON pa.person_id = client.id`;

/** Whether someone has booked or paid since the moment `since` names, in SQL. */
const BOOKED_OR_PAID = `(${bookedSql("been.person_id", (at) => `${at} > been.since`)}
    OR EXISTS (SELECT 1 FROM payments paid WHERE paid.person_id = been.person_id AND paid.captured_at > been.since))`;

const LISTED = `SELECT c.posthog_id AS id, c.name, COALESCE(present.members, 0) AS members,
    COALESCE(present.not_contacted, 0) AS not_contacted, COALESCE(ever.been, 0) AS been,
    COALESCE(ever.booked_or_paid, 0) AS booked_or_paid,
    (SELECT COUNT(*) FROM usage_cohort_members m JOIN people client ON client.id = m.person_id
      WHERE m.cohort_id = c.posthog_id AND m.left_at IS NULL AND ${MAY_SHOW}) AS our_count,
    c.posthog_count, c.synced_at
  FROM usage_cohorts c
    LEFT JOIN (SELECT m.cohort_id, COUNT(*) AS members, SUM(${MEMBER_STATUS} = '${NOT_CONTACTED}') AS not_contacted
      FROM ${PEOPLE} WHERE ${IN_NOW} GROUP BY m.cohort_id) present ON present.cohort_id = c.posthog_id
    LEFT JOIN (SELECT been.cohort_id, COUNT(*) AS been, SUM(${BOOKED_OR_PAID}) AS booked_or_paid
      FROM (SELECT m.cohort_id, m.person_id, MIN(m.joined_at) AS since
        FROM usage_cohort_members m JOIN people client ON client.id = m.person_id
        WHERE ${CHOSEN} GROUP BY m.cohort_id, m.person_id) been
      GROUP BY been.cohort_id) ever ON ever.cohort_id = c.posthog_id
  WHERE c.removed_at IS NULL ORDER BY c.name, c.posthog_id`;

const OPEN_COHORT = `SELECT posthog_id AS id, name, posthog_count, synced_at FROM usage_cohorts
  WHERE posthog_id = ?1 AND removed_at IS NULL`;

const MEMBERS = `SELECT client.id, client.name, client.mobile_e164, ${MEMBER_STATUS} AS status,
    ${clientCityOf("client")} AS city, ${stageSql("client", "?5", "?6")} AS stage,
    COALESCE(${clientChannelSql("pa")}, 'direct') AS channel, ${campaignSql("pa")} AS campaign,
    ${joinedSql("client")} AS joined_at, ${lastContactColumns("client.id")},
    ${lastMessagedSql("client.id")} AS messaged_at, ${REACH} AS reach
  FROM ${PEOPLE} WHERE m.cohort_id = ?4 AND ${IN_NOW}
  ORDER BY joined_at DESC, client.name, client.id`;

/** Nothing of an erased or test record is shown, as the sync keeps nothing of one. */
const SHOWN = "p.erased_at IS NULL AND p.test_record = 0";

const CLIENT_COHORTS = `SELECT c.posthog_id AS id, c.name, m.joined_at FROM usage_cohort_members m
  JOIN usage_cohorts c ON c.posthog_id = m.cohort_id JOIN people p ON p.id = m.person_id
  WHERE m.person_id = ?1 AND m.left_at IS NULL AND c.removed_at IS NULL AND ${SHOWN}
  ORDER BY m.joined_at DESC, c.name`;

const CLIENT_KEY = `SELECT k.usage_key FROM usage_keys k JOIN people p ON p.id = k.person_id
  WHERE k.person_id = ?1 AND k.forgotten_at IS NULL AND ${SHOWN}`;

/** Whom the caller reaches, and the days they joined us in. */
interface Chosen {
  readonly reach: string | null;
  readonly joined: Days;
}

/** The open cohorts. */
export async function listCohorts(db: D1Database, { reach, joined }: Chosen): Promise<readonly CohortListed[]> {
  const { since, until } = instantsOf(joined);
  return (await db.prepare(LISTED).bind(reach, since, until).all<CohortListed>()).results;
}

/** An open cohort; null for a closed or unknown one. */
export const openCohort = (db: D1Database, cohortId: number): Promise<OpenCohort | null> =>
  db.prepare(OPEN_COHORT).bind(cohortId).first<OpenCohort>();

/** The members of a cohort the caller reaches, the latest to join us first. */
export async function cohortMembers(
  db: D1Database,
  cohortId: number,
  { reach, joined, days }: Chosen & { readonly days: StageDays },
): Promise<CohortMember[]> {
  const { since, until } = instantsOf(joined);
  const asked = db.prepare(MEMBERS).bind(reach, since, until, cohortId, days.grace, days.today);
  return (await asked.all<CohortMember>()).results;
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
