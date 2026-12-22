// The Leads page's list (docs/decisions/0413-leads-for-growth.md): every lead the caller reaches, the next to contact
// first, a page at a time, narrowed by where they stand, their city, source, owner, patch, follow-up and the day they
// joined. Each lead is read once, light, and sorted here, as when each is contacted next is the policy's to say
// (./next-contact.ts); what a row shows besides is read for its page alone.

import { numberCheckedSql, sameAsSql } from "../clients/number-checked.ts";
import type { PatchKind } from "../../config/patch-kinds.ts";
import type { VisitType } from "../../config/visit-types.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { clientChannelSql, type ChannelCode } from "../../policy/channels.ts";
import { LEAD_STEPS, type LeadStep } from "../../policy/leads.ts";
import { owedAnAnswer } from "../care/waiting-chats.ts";
import { leadSql } from "../clients/leads.ts";
import { serviceDueSql } from "../clients/own-patch-list.ts";
import { askedNotSql } from "../../lib/asked-not.ts";
import { clientCityOf, withinReach } from "../clients/places.ts";
import { campaignSql } from "../attribution/person-link.ts";
import { joinedSql } from "./joined.ts";
import { lastContactColumns, lastOf, type LastContact, type LastContactRow } from "./last-contact.ts";
import { followUpStandsSql, lastRepliedSql, nextVisitSql, owedACallSql, stepSql, triesSql } from "./lead-steps.ts";
import { dueToday, nextContact, type ContactClock, type ContactFacts, type NextContact } from "./next-contact.ts";

/** How many leads a page lists. */
export const LEADS_PER_PAGE = 50;
/** The most leads one look reads, the latest to reach us first. */
const LEADS_READ = 5000;

export const LEAD_PATCHES = ["wears", "none", "not_asked"] as const;
export const LEAD_FOLLOW_UPS = ["due", "overdue", "none"] as const;

/** What the list is narrowed to; everything left out narrows nothing. */
export interface LeadFilter {
  readonly step?: LeadStep | undefined;
  readonly city?: string | undefined;
  readonly source?: ChannelCode | undefined;
  /** A member of staff by e-mail, or "" for those nobody has. */
  readonly owner?: string | undefined;
  readonly patch?: (typeof LEAD_PATCHES)[number] | undefined;
  readonly followUp?: (typeof LEAD_FOLLOW_UPS)[number] | undefined;
  /** India's days they reached us, each included. */
  readonly joinedFrom?: string | undefined;
  readonly joinedTo?: string | undefined;
  /** Part of a name, or of a number's digits. */
  readonly search?: { readonly by: "name" | "number"; readonly text: string } | undefined;
}

/** A lead as the list sorts and narrows it. */
interface LightRow extends ContactFacts {
  readonly id: string;
  readonly joined_at: string;
  readonly city: string | null;
  readonly owner: string | null;
  readonly channel: ChannelCode | null;
  readonly patch_kind: PatchKind | null;
}

const LIGHT = `SELECT p.id, ${joinedSql("p")} AS joined_at, ${clientCityOf("p")} AS city, o.email AS owner,
    ${clientChannelSql("pa")} AS channel, ${stepSql("p.id", "pa.lost_reason")} AS step, f.at AS follow_up_at,
    f.why AS follow_up_why, f.set_at AS follow_up_set_at,
    (SELECT MIN(g.created_at) FROM leads g WHERE g.person_id = p.id AND ${owedACallSql("g", "p")}) AS call_owed_since,
    (SELECT MAX(c.last_inbound_at) FROM conversations c INDEXED BY conversations_by_person
      WHERE c.person_id = p.id AND ${owedAnAnswer("c")}) AS waiting_since,
    (SELECT MAX(k.at) FROM lead_contacts k WHERE k.person_id = p.id) AS contacted_at,
    CASE WHEN f.at IS NOT NULL OR cp.last_service_date IS NOT NULL THEN ${lastRepliedSql("p.id")} END AS replied_at,
    cp.kind AS patch_kind, cp.recorded_at AS patch_recorded_at,
    iif(cp.calls_stopped_at IS NULL AND NOT EXISTS (SELECT 1 FROM task_closures c
      WHERE c.task_group = 'patch_ending' AND c.subject_id = cp.id) AND NOT ${askedNotSql("p.id")}, cp.ends_month, NULL) AS patch_ends,
    CASE WHEN cp.last_service_date IS NOT NULL AND cp.kind <> 'none' AND cp.calls_stopped_at IS NULL
      AND NOT ${askedNotSql("p.id")} THEN ${serviceDueSql("cp.last_service_date", "p.package", "p.service_every_days")} END AS patch_service_due,
    CASE WHEN cp.last_service_date IS NOT NULL THEN (SELECT MAX(d.window_start) FROM appointments d
      WHERE d.person_id = p.id AND d.deleted_at IS NULL AND d.status = 'completed') END AS seen_at
  FROM people p LEFT JOIN person_attribution pa ON pa.person_id = p.id
    LEFT JOIN lead_owners o ON o.person_id = p.id
    LEFT JOIN lead_follow_ups f ON f.person_id = p.id AND ${followUpStandsSql("f")}
    LEFT JOIN current_patches cp ON cp.person_id = p.id AND cp.replaced_at IS NULL
  WHERE ${leadSql("p")} AND ${withinReach("client", "p", "?1")}
    AND (?2 IS NULL OR instr(lower(iif(?3 = 'number', p.mobile_e164, p.name)), lower(?2)) > 0
      OR (?3 = 'number' AND EXISTS (SELECT 1 FROM second_numbers s
        WHERE s.person_id = p.id AND instr(s.mobile_e164, ?2) > 0)))`;

/** What a row shows, read for the page's leads alone. */
const SHOWN = `SELECT p.id, p.name, p.mobile_e164, ${triesSql("p.id")} AS tries,
    ${nextVisitSql("p.id", "type")} AS visit_type, ${nextVisitSql("p.id", "window_start")} AS visit_at,
    ${campaignSql("pa")} AS campaign,
    (SELECT r.name FROM referral_attributions ra JOIN referral_codes rc ON rc.code = ra.code
       JOIN people r ON r.id = rc.person_id WHERE ra.referred_person_id = p.id AND r.erased_at IS NULL) AS invited_by,
    cp.ends_month AS patch_ends_month, cp.brand AS patch_brand, cp.last_service_date AS patch_serviced_on,
    ${serviceDueSql("cp.last_service_date", "p.package", "p.service_every_days")} AS patch_service_due,
    pa.lost_reason, pa.lost_objection, pa.lost_at, pa.lost_try_on, ${askedNotSql("p.id")} AS no_contact,
    f.lost_reason AS was_lost_reason, f.lost_objection AS was_lost_objection,
    ${lastContactColumns("p.id")},
    ${numberCheckedSql("p")} AS number_checked, ${sameAsSql("p", "?2")} IS NOT NULL AS same_as
  FROM people p LEFT JOIN person_attribution pa ON pa.person_id = p.id
    LEFT JOIN current_patches cp ON cp.person_id = p.id AND cp.replaced_at IS NULL
    LEFT JOIN lead_follow_ups f ON f.person_id = p.id AND ${followUpStandsSql("f")}
  WHERE p.id IN (SELECT value FROM json_each(?1))`;

interface ShownRow extends LastContactRow {
  readonly id: string;
  readonly name: string;
  readonly mobile_e164: string;
  readonly tries: number;
  readonly visit_type: VisitType | null;
  readonly visit_at: string | null;
  readonly campaign: string | null;
  readonly invited_by: string | null;
  readonly patch_ends_month: string | null;
  readonly patch_brand: string | null;
  readonly patch_serviced_on: string | null;
  readonly patch_service_due: string | null;
  readonly lost_reason: string | null;
  readonly lost_objection: string | null;
  readonly lost_at: string | null;
  readonly lost_try_on: string | null;
  readonly no_contact: number;
  readonly was_lost_reason: string | null;
  readonly was_lost_objection: string | null;
  readonly number_checked: number;
  readonly same_as: number;
}

export interface ListedLead {
  readonly id: string;
  readonly name: string;
  readonly mobile: string;
  readonly joined_at: string;
  readonly city: string | null;
  readonly channel: ChannelCode | null;
  /** The campaign, the society or the friend that brought them; null where none is known. */
  readonly brought_by: string | null;
  readonly patch: {
    readonly brand: string | null;
    readonly kind: PatchKind;
    readonly ends_month: string | null;
    /** India's day another place last serviced it, as we have serviced no lead's; null while nobody knows. */
    readonly last_service_on: string | null;
    readonly next_service_on: string | null;
  } | null;
  readonly step: LeadStep;
  readonly visit: { readonly type: VisitType; readonly starts_at: string } | null;
  /** The calls unanswered since they were last reached. */
  readonly tries: number;
  readonly last: LastContact | null;
  readonly next: NextContact | null;
  readonly owner: string | null;
  /** They asked us not to contact them, and have not agreed to it since. */
  readonly no_contact: boolean;
  /** Whether their number is shown to be theirs (../clients/number-checked.ts). */
  readonly number_checked: boolean;
  /** Whether another record the caller reaches may be them, one digit apart; its page names it. */
  readonly same_as: boolean;
  readonly lost: {
    readonly reason: string;
    readonly objection: string | null;
    readonly at: string;
    readonly try_on: string | null;
  } | null;
  /** Why one tried again was lost, until the next contact with them is logged. */
  readonly was_lost: { readonly reason: string; readonly objection: string | null } | null;
}

type Sorted = LightRow & { readonly next: NextContact | null };

const listedOf = (lead: Sorted, row: ShownRow): ListedLead => ({
  id: lead.id,
  name: row.name,
  mobile: row.mobile_e164,
  joined_at: lead.joined_at,
  city: lead.city,
  channel: lead.channel,
  brought_by: row.invited_by ?? row.campaign,
  patch:
    lead.patch_kind === null
      ? null
      : {
          ...{ brand: row.patch_brand, kind: lead.patch_kind, ends_month: row.patch_ends_month },
          last_service_on: row.patch_serviced_on,
          next_service_on: row.patch_service_due,
        },
  step: lead.step,
  visit: row.visit_type === null || row.visit_at === null ? null : { type: row.visit_type, starts_at: row.visit_at },
  tries: row.tries,
  last: lastOf(row),
  next: lead.next,
  owner: lead.owner,
  no_contact: row.no_contact === 1,
  number_checked: row.number_checked === 1,
  same_as: row.same_as === 1,
  lost:
    row.lost_reason === null || row.lost_at === null
      ? null
      : {
          reason: row.lost_reason,
          objection: row.lost_objection,
          at: row.lost_at,
          try_on: row.lost_try_on,
        },
  was_lost: row.was_lost_reason === null ? null : { reason: row.was_lost_reason, objection: row.was_lost_objection },
});

const patchOf = ({ patch_kind: kind }: LightRow): (typeof LEAD_PATCHES)[number] => {
  if (kind === null) return "not_asked";
  return kind === "none" ? "none" : "wears";
};

/** Whether a lead is one the filter keeps, where they stand aside: the steps count what the rest of it finds. */
function kept(lead: Sorted, filter: LeadFilter, now: Date): boolean {
  const joined = indiaDate(new Date(lead.joined_at));
  const { next } = lead;
  return (
    (filter.city === undefined || lead.city === filter.city) &&
    (filter.source === undefined || (lead.channel ?? "direct") === filter.source) &&
    (filter.owner === undefined || (lead.owner ?? "") === filter.owner) &&
    (filter.patch === undefined || patchOf(lead) === filter.patch) &&
    (filter.joinedFrom === undefined || joined >= filter.joinedFrom) &&
    (filter.joinedTo === undefined || joined <= filter.joinedTo) &&
    (filter.followUp === undefined ||
      (filter.followUp === "none" && next === null) ||
      (filter.followUp === "due" && dueToday(next, now)) ||
      (filter.followUp === "overdue" && next?.late === true))
  );
}

/** The next to contact first; then those with nothing set, the latest to reach us first; those lost, the latest first. */
function inTurn(one: Sorted, other: Sorted): number {
  if (one.next !== null && other.next !== null) return one.next.at.localeCompare(other.next.at);
  if (one.next !== null || other.next !== null) return one.next === null ? 1 : -1;
  return other.joined_at.localeCompare(one.joined_at);
}

export interface LeadsPage {
  readonly leads: ListedLead[];
  readonly more: boolean;
  /** How many stand at each step, and how many are open, over the rest of the filter. */
  readonly counts: Readonly<Record<LeadStep | "open", number>>;
  /** How many of those open are to be contacted today, or were before. */
  readonly due: number;
  /** Whoever has a lead the caller reaches, by e-mail, for the filter to offer. */
  readonly owners: string[];
}

export async function listLeads(
  db: D1Database,
  asked: {
    readonly filter: LeadFilter;
    readonly reach: string | null;
    readonly page: number;
    readonly clock: ContactClock;
  },
): Promise<LeadsPage> {
  const { filter, clock } = asked;
  const { results } = await db
    .prepare(`${LIGHT} ORDER BY p.created_at DESC LIMIT ${String(LEADS_READ)}`)
    .bind(asked.reach, filter.search?.text ?? null, filter.search?.by ?? "name")
    .all<LightRow>();
  const all: Sorted[] = results.map((row) => ({ ...row, next: nextContact(row, clock) }));
  const found = all.filter((lead) => kept(lead, filter, clock.now));
  const open = found.filter((lead) => lead.step !== "lost");
  const counts = {
    open: open.length,
    ...Object.fromEntries(LEAD_STEPS.map((step) => [step, found.filter((lead) => lead.step === step).length])),
  } as LeadsPage["counts"];
  const listed = (filter.step === undefined ? open : found.filter((lead) => lead.step === filter.step)).sort(inTurn);
  const from = asked.page * LEADS_PER_PAGE;
  const page = listed.slice(from, from + LEADS_PER_PAGE);
  return {
    leads: await shown(db, page, asked.reach),
    more: listed.length > from + LEADS_PER_PAGE,
    counts,
    due: open.filter((lead) => dueToday(lead.next, clock.now)).length,
    owners: [...new Set(all.flatMap(({ owner }) => (owner === null ? [] : [owner])))].sort(),
  };
}

async function shown(db: D1Database, page: readonly Sorted[], reach: string | null): Promise<ListedLead[]> {
  if (page.length === 0) return [];
  const { results } = await db
    .prepare(SHOWN)
    .bind(JSON.stringify(page.map(({ id }) => id)), reach)
    .all<ShownRow>();
  const rows = new Map(results.map((row) => [row.id, row]));
  return page.flatMap((lead) => {
    const row = rows.get(lead.id);
    return row === undefined ? [] : [listedOf(lead, row)];
  });
}

/** One lead as the list has them; null for anyone who is none, or whom the caller does not reach. */
export async function oneLead(
  db: D1Database,
  asked: { readonly personId: string; readonly reach: string | null; readonly clock: ContactClock },
): Promise<ListedLead | null> {
  const row = await db
    .prepare(`${LIGHT} AND p.id = ?4`)
    .bind(asked.reach, null, "name", asked.personId)
    .first<LightRow>();
  if (row === null) return null;
  const [lead] = await shown(db, [{ ...row, next: nextContact(row, asked.clock) }], asked.reach);
  return lead ?? null;
}
