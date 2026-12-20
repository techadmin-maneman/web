// Growth's cohorts of people who reached us (docs/decisions/0391-cohorts-before-a-booking.md), read from our own records,
// so one who declined cookies is in them too. Each person is in one, the furthest they got, counted by the day they
// joined; where each stands, booked and lost among them, is ./cohort-status.ts's.

import { instantsOf, type Days } from "../../lib/india-time.ts";
import {
  COHORT_STATUSES,
  LEAD_GROUP_IDS,
  NOT_CONTACTED,
  STEPS_KEPT_FROM,
  type CohortStatus,
  type LeadGroupId,
} from "../../policy/lead-groups.ts";
import type { VisitType } from "../../config/visit-types.ts";
import type { LeadStep } from "../../policy/leads.ts";
import { notAClientSql } from "../clients/not-a-client.ts";
import { withinReach } from "../clients/places.ts";
import { COHORT_PERSON, type CohortPersonRow } from "./cohort-person.ts";
import { cohortStatusSql } from "./cohort-status.ts";
import { joinedSql, joinedWithinSql } from "./joined.ts";
import { nextVisitSql, stepSql } from "./lead-steps.ts";
import { periodBefore, type PeriodBefore } from "./period-before.ts";

/** How many came, and how many of them booked. */
interface CameAndBooked {
  readonly came: number;
  readonly booked: number;
}

/** A cohort as the page lists it: who came to it in the days chosen, by where they stand. */
type LeadGroupListed = Readonly<Record<CohortStatus, number>> & {
  readonly id: LeadGroupId;
  /** The same for the days before; null where those hold no step to tell it by. */
  readonly before: CameAndBooked | null;
};

export interface LeadGroupsListed {
  readonly groups: LeadGroupListed[];
  /** The days before, and everyone who came in them; null where there are none to compare. */
  readonly before: (PeriodBefore & CameAndBooked) | null;
}

export interface GroupedLead extends CohortPersonRow {
  readonly lead_group: LeadGroupId;
  /** Where the Leads list says they stand. */
  readonly step: LeadStep;
  readonly visit_type: VisitType | null;
  readonly lost_reason: string | null;
  /** The pincode they last gave, on /book or a waitlist: where they are, for one in no city of ours. */
  readonly pincode: string | null;
}

/** That something had happened by the moment asked about (?4; null for now), in SQL over when it did. */
const byThen = (at: string): string => `(?4 IS NULL OR ${at} <= ?4)`;

/**
 * How far a lead shows its person got. /book and a city page's hero keep a form's lead at the number, then stamp it as
 * the code proves the number and as a pincode is given (../booking/public-lead.ts). A pincode we serve leads on to the
 * times; Book then gives the lead its city, which is all a lead from before pincodes were kept has. One who then gives
 * a pincode we do not serve is outside our area, whatever city Book gave.
 */
const STEP = `CASE l.source WHEN 'waitlist' THEN 'outside' WHEN 'tryon' THEN 'look' WHEN 'whatsapp' THEN 'wrote'
    WHEN 'instagram' THEN 'wrote' WHEN 'phone' THEN 'met' ELSE
      CASE WHEN l.pincode_at IS NOT NULL AND NOT ${byThen("l.pincode_at")}
          THEN iif(l.number_proved_at IS NOT NULL AND ${byThen("l.number_proved_at")}, 'pincode', 'code')
        WHEN l.pincode_served = 0 THEN 'outside'
        WHEN l.pincode_served = 1 OR l.city IS NOT NULL OR l.proposed_visit_date IS NOT NULL THEN 'times'
        WHEN l.number_proved_at IS NOT NULL AND ${byThen("l.number_proved_at")} THEN 'pincode' ELSE 'code' END END`;

/** The furthest anyone gets first: a person is in the first of these they reached. */
const RANK = `CASE step WHEN 'times' THEN 0 WHEN 'outside' THEN 1 WHEN 'pincode' THEN 2 WHEN 'code' THEN 3
    WHEN 'look' THEN 4 WHEN 'wrote' THEN 5 ELSE 6 END`;

/** The steps people had taken by then: one a lead, and one for having written to us. */
const LEAD_STEP = `SELECT l.person_id, ${STEP} AS step FROM leads l`;
const WROTE = `SELECT c.person_id, 'wrote' AS step FROM conversations c
  WHERE c.person_id IS NOT NULL AND c.last_inbound_at IS NOT NULL
    AND (?4 IS NULL OR EXISTS (SELECT 1 FROM chat_messages w
      WHERE w.conversation_id = c.id AND w.direction = 'in' AND w.sent_at <= ?4))`;

const IN_ORDER = `SELECT person_id, step, ROW_NUMBER() OVER (PARTITION BY person_id ORDER BY ${RANK}) AS nth`;

/** Each person's furthest step. Nobody who joined since ?2 has a lead from before it, so the leads are read from there. */
const FURTHEST = `SELECT person_id, step FROM (${IN_ORDER} FROM (
    ${LEAD_STEP} INDEXED BY leads_by_created WHERE l.created_at >= COALESCE(?2, '') AND ${byThen("l.created_at")}
    UNION ALL ${WROTE})) WHERE nth = 1`;

/** The same for one person alone (?5). */
const ONE_FURTHEST = `SELECT person_id, step FROM (${IN_ORDER} FROM (
    ${LEAD_STEP} WHERE l.person_id = ?5 AND ${byThen("l.created_at")} UNION ALL ${WROTE} AND c.person_id = ?5)) WHERE nth = 1`;

/**
 * Whether a person has a visit, holds a time or asked for a consultation, in SQL over the column naming them; with `by`,
 * one that had come by then, given when each did. A time held and let go unpaid is no booking.
 */
export const bookedSql = (
  person: string,
  by: (at: string) => string = () => "1",
): string => `(EXISTS (SELECT 1 FROM appointments a WHERE a.person_id = ${person} AND a.deleted_at IS NULL
      AND ${by("COALESCE(a.first_seen_at, a.synced_at)")})
    OR EXISTS (SELECT 1 FROM slot_holds h WHERE h.person_id = ${person} AND h.state <> 'released'
      AND ${by("h.created_at")})
    OR EXISTS (SELECT 1 FROM consultation_requests r WHERE r.person_id = ${person} AND ${by("r.created_at")}))`;

/**
 * Everyone the caller reaches (?1: reachBinding) who came to a cohort and joined in the days chosen (?2 and ?3:
 * instantsOf), as they stood at the moment asked about (?4), whether they booked or were lost since or not.
 */
const WHO_CAME = `JOIN people client ON client.id = got.person_id
    LEFT JOIN person_attribution pa ON pa.person_id = client.id
  WHERE client.erased_at IS NULL AND client.test_record = 0 AND NOT ${notAClientSql("client")}
    AND ${withinReach("client", "client", "?1")} AND ${joinedWithinSql("client", "?2", "?3")}`;

const CAME = `FROM (${FURTHEST}) got ${WHO_CAME}`;

const STATUS = cohortStatusSql({ booked: bookedSql("client.id"), since: "''" });

const LISTED = `SELECT got.step AS id, ${STATUS} AS status, COUNT(*) AS people ${CAME} GROUP BY 1, 2`;

const LISTED_BEFORE = `SELECT got.step AS id, COUNT(*) AS came, SUM(${bookedSql("client.id", byThen)}) AS booked
  ${CAME} GROUP BY 1`;

/** One cohort's people (?5), or for null those in every cohort; of `?6`'s status alone where it names one. */
const IN_GROUP = `SELECT ${COHORT_PERSON}, got.step AS lead_group, ${STATUS} AS status,
    ${stepSql("client.id", "pa.lost_reason")} AS step, ${nextVisitSql("client.id", "type")} AS visit_type, pa.lost_reason,
    (SELECT pincode FROM (SELECT g.pincode, g.pincode_at AS at FROM leads g WHERE g.person_id = client.id
        UNION ALL SELECT w.pincode, w.created_at FROM waitlist_entries w WHERE w.person_id = client.id)
      WHERE pincode IS NOT NULL ORDER BY at DESC LIMIT 1) AS pincode
  ${CAME} AND (?5 IS NULL OR got.step = ?5) AND (?6 IS NULL OR ${STATUS} = ?6)
  ORDER BY ${joinedSql("client")} DESC, client.name, client.id`;

const ONE_PERSONS = `SELECT got.step AS id FROM (${ONE_FURTHEST}) got ${WHO_CAME} AND pa.lost_reason IS NULL
  AND NOT ${bookedSql("client.id")}`;

/** Whom the caller reaches, the days they joined in, and now. */
export interface CameIn {
  readonly reach: string | null;
  readonly joined: Days;
  readonly now: Date;
}

const zeros = Object.fromEntries(COHORT_STATUSES.map((status) => [status, 0])) as Record<CohortStatus, number>;

/** Every cohort, an empty one too, in the page's order, beside the days before. */
export async function listLeadGroups(db: D1Database, { reach, joined, now }: CameIn): Promise<LeadGroupsListed> {
  const { since, until } = instantsOf(joined);
  const before = periodBefore(joined, now);
  const [{ results: counted }, earlier] = await Promise.all([
    db.prepare(LISTED).bind(reach, since, until, null).all<{ id: LeadGroupId; status: CohortStatus; people: number }>(),
    before === null ? [] : cameBefore(db, reach, before),
  ]);
  const rowsCompare = before !== null && before.from >= STEPS_KEPT_FROM;
  const of = (id: LeadGroupId) => earlier.find((group) => group.id === id) ?? { came: 0, booked: 0 };
  return {
    groups: LEAD_GROUP_IDS.map((id) => ({
      ...zeros,
      ...Object.fromEntries(counted.filter((row) => row.id === id).map((row) => [row.status, row.people])),
      id,
      before: rowsCompare ? { came: of(id).came, booked: of(id).booked } : null,
    })),
    before:
      before === null
        ? null
        : {
            ...before,
            came: earlier.reduce((sum, group) => sum + group.came, 0),
            booked: earlier.reduce((sum, group) => sum + group.booked, 0),
          },
  };
}

async function cameBefore(db: D1Database, reach: string | null, before: PeriodBefore) {
  const { since, until } = instantsOf(before);
  const { results } = await db
    .prepare(LISTED_BEFORE)
    .bind(reach, since, until, before.stoodAt)
    .all<CameAndBooked & { id: LeadGroupId }>();
  return results;
}

/** A cohort's people, or everyone nobody has contacted whichever cohort they are in, the latest to join first. */
export async function leadsInGroup(
  db: D1Database,
  group: LeadGroupId | typeof NOT_CONTACTED,
  { reach, joined }: Omit<CameIn, "now">,
): Promise<GroupedLead[]> {
  const { since, until } = instantsOf(joined);
  const which = group === NOT_CONTACTED ? [null, NOT_CONTACTED] : [group, null];
  return (
    await db
      .prepare(IN_GROUP)
      .bind(reach, since, until, null, ...which)
      .all<GroupedLead>()
  ).results;
}

/** The cohort a person who has not booked is in now; null for one in none, as once they book or are lost. */
export async function leadGroupOf(db: D1Database, personId: string): Promise<LeadGroupId | null> {
  return db.prepare(ONE_PERSONS).bind(null, null, null, null, personId).first<LeadGroupId>("id");
}
