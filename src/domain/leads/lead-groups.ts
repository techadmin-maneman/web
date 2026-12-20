// Growth's cohorts of people who reached us and have not booked (docs/decisions/0391-cohorts-before-a-booking.md), read
// from our own records, so one who declined cookies is in them too. Each person is in one, the furthest they got in the
// days ops keep them there (`lead_group_days`), and leaves it as they book or Care mark them lost.

import { DAY_MS } from "../../lib/durations.ts";
import { clientChannelSql, type ChannelCode } from "../../policy/channels.ts";
import { LEAD_GROUP_IDS, type LeadGroupId } from "../../policy/lead-groups.ts";
import { notAClientSql } from "../clients/not-a-client.ts";
import { clientCityOf, withinReach } from "../clients/places.ts";
import { REACH, type Reached } from "../privacy/reached-by.ts";

/** A cohort as the page lists it. */
export interface LeadGroupListed {
  readonly id: LeadGroupId;
  readonly leads: number;
  readonly joined_today: number;
  /** When the newest of them stopped; null for an empty one. */
  readonly newest_at: string | null;
}

export interface GroupedLead {
  readonly id: string;
  readonly name: string;
  readonly mobile_e164: string;
  readonly city: string | null;
  /** The pincode they last gave, on /book or a waitlist: where they are, for one in no city of ours. */
  readonly pincode: string | null;
  readonly channel: ChannelCode;
  /** When they stopped. */
  readonly at: string;
  readonly reach: Reached;
}

/**
 * How far a lead shows its person got. /book and a city page's hero keep a form's lead at the number, then stamp it as
 * the code proves the number and as a pincode is given (../booking/public-lead.ts). A pincode we serve leads on to the
 * times; Book then gives the lead its city, which is all a lead from before pincodes were kept has. One who then gives
 * a pincode we do not serve is outside our area, whatever city Book gave.
 */
const STEP = `CASE l.source WHEN 'waitlist' THEN 'outside' WHEN 'tryon' THEN 'look' WHEN 'whatsapp' THEN 'wrote'
    WHEN 'instagram' THEN 'wrote' WHEN 'phone' THEN 'met' ELSE
      CASE WHEN l.pincode_served = 0 THEN 'outside'
        WHEN l.pincode_served = 1 OR l.city IS NOT NULL OR l.proposed_visit_date IS NOT NULL THEN 'times'
        WHEN l.number_proved_at IS NOT NULL THEN 'pincode' ELSE 'code' END END`;

/** The furthest anyone gets first: a person is in the first of these they reached. */
const RANK = `CASE step WHEN 'times' THEN 0 WHEN 'outside' THEN 1 WHEN 'pincode' THEN 2 WHEN 'code' THEN 3
    WHEN 'look' THEN 4 WHEN 'wrote' THEN 5 ELSE 6 END`;

/**
 * When a lead took its step. Only the one who got as far as the code goes by it: on any other lead it may be a later
 * sign-in's (../clients/number-checked.ts), and is no step of theirs.
 */
const STEP_AT = `CASE ${STEP} WHEN 'pincode' THEN l.number_proved_at ELSE COALESCE(l.pincode_at, l.created_at) END`;

/** Each person's furthest step since ?2, and when they last took it. */
const FURTHEST = `SELECT person_id, step, at FROM (
    SELECT person_id, step, at, ROW_NUMBER() OVER (PARTITION BY person_id ORDER BY ${RANK}, at DESC) AS nth FROM (
      SELECT l.person_id, ${STEP} AS step, ${STEP_AT} AS at
        FROM leads l WHERE l.created_at >= ?2
      UNION ALL
      SELECT c.person_id, 'wrote', c.last_inbound_at FROM conversations c
        WHERE c.last_inbound_at >= ?2 AND c.person_id IS NOT NULL))
  WHERE nth = 1`;

/**
 * Whether a person has a visit, holds a time or asked for a consultation, in SQL over the column naming them. A time
 * held and let go unpaid is no booking.
 */
export const bookedSql = (
  person: string,
): string => `(EXISTS (SELECT 1 FROM appointments a WHERE a.person_id = ${person} AND a.deleted_at IS NULL)
    OR EXISTS (SELECT 1 FROM slot_holds h WHERE h.person_id = ${person} AND h.state <> 'released')
    OR EXISTS (SELECT 1 FROM consultation_requests r WHERE r.person_id = ${person}))`;

/** Those of them the caller reaches (?1: reachBinding) who have booked nothing, nor been lost or marked not a client. */
const NOT_BOOKED = `FROM (${FURTHEST}) got JOIN people client ON client.id = got.person_id
    LEFT JOIN person_attribution pa ON pa.person_id = client.id
  WHERE client.erased_at IS NULL AND client.test_record = 0 AND pa.lost_reason IS NULL
    AND NOT ${notAClientSql("client")} AND NOT ${bookedSql("client.id")} AND ${withinReach("client", "client", "?1")}`;

const LISTED = `SELECT got.step AS id, COUNT(*) AS leads, SUM(got.at >= ?3) AS joined_today, MAX(got.at) AS newest_at
  ${NOT_BOOKED} GROUP BY got.step`;

const IN_GROUP = `SELECT client.id, client.name, client.mobile_e164, ${clientCityOf("client")} AS city,
    (SELECT pincode FROM (SELECT g.pincode, g.pincode_at AS at FROM leads g WHERE g.person_id = client.id
        UNION ALL SELECT w.pincode, w.created_at FROM waitlist_entries w WHERE w.person_id = client.id)
      WHERE pincode IS NOT NULL ORDER BY at DESC LIMIT 1) AS pincode,
    COALESCE(${clientChannelSql("pa")}, 'direct') AS channel, got.at, ${REACH} AS reach
  ${NOT_BOOKED} AND got.step = ?3 ORDER BY got.at DESC, client.name, client.id`;

const ONE_PERSONS = `SELECT got.step AS id ${NOT_BOOKED} AND client.id = ?3`;

/** The days a person stays in their cohort (`lead_group_days`), counted back from now. */
export interface LeadGroupWindow {
  readonly days: number;
  readonly now: Date;
}

const windowFrom = ({ days, now }: LeadGroupWindow): string => new Date(now.getTime() - days * DAY_MS).toISOString();

/** Every cohort, an empty one too, in the page's order; `todayFrom` is when today began in India, as an ISO time. */
export async function listLeadGroups(
  db: D1Database,
  asked: LeadGroupWindow & { readonly reach: string | null; readonly todayFrom: string },
): Promise<LeadGroupListed[]> {
  const { results } = await db
    .prepare(LISTED)
    .bind(asked.reach, windowFrom(asked), asked.todayFrom)
    .all<LeadGroupListed>();
  return LEAD_GROUP_IDS.map(
    (id) => results.find((group) => group.id === id) ?? { id, leads: 0, joined_today: 0, newest_at: null },
  );
}

/** A cohort's people the caller reaches, the latest to stop first. */
export async function leadsInGroup(
  db: D1Database,
  group: LeadGroupId,
  asked: LeadGroupWindow & { readonly reach: string | null },
): Promise<GroupedLead[]> {
  return (await db.prepare(IN_GROUP).bind(asked.reach, windowFrom(asked), group).all<GroupedLead>()).results;
}

/** The cohort a person is in now; null for one in none, as once they book. */
export async function leadGroupOf(
  db: D1Database,
  personId: string,
  window: LeadGroupWindow,
): Promise<LeadGroupId | null> {
  return db.prepare(ONE_PERSONS).bind(null, windowFrom(window), personId).first<LeadGroupId>("id");
}
