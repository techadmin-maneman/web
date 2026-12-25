// Growth's WhatsApp messages to a cohort's members, a PostHog cohort's (ADR 0367) or one of people who have not booked
// yet (docs/decisions/0391-cohorts-before-a-booking.md): a row in cohort_sends for each member a send queued one for,
// the message's subject, and what the message says once its turn in the paced line comes.

import { PUBLIC_ORIGIN, type EnvironmentName } from "../../config/environments.ts";
import { COHORT_TEMPLATES, type CohortTemplate } from "../../config/message-templates.ts";
import { DAY_MS } from "../../lib/durations.ts";
import { instantsOf, type Days } from "../../lib/india-time.ts";
import { firstNameOf } from "../../lib/names.ts";
import { isOneOf } from "../../lib/one-of.ts";
import { hasName } from "../../lib/person-name.ts";
import {
  MESSAGED_LEAD_GROUPS,
  REACHED_STATUSES,
  type LeadGroupId,
  type NOT_CONTACTED,
  type ReachedStatus,
} from "../../policy/lead-groups.ts";
import { clientCityOf } from "../clients/places.ts";
import { sendStandsSql } from "../leads/cohort-status.ts";
import { joinedSql } from "../leads/joined.ts";
import { leadGroupOf, leadsInGroup } from "../leads/lead-groups.ts";
import { joinPacedLine } from "../messages/paced-line.ts";
import { queueCohortMessages } from "../messages/queued-messages.ts";
import type { Composed } from "../messages/visit-message-text.ts";
import { consentGiven } from "../privacy/consents.ts";
import { REACH, type Reached } from "../privacy/reached-by.ts";
import { IN_NOW, MEMBER_STATUS } from "./usage-console.ts";

const isCohortTemplate = (name: string): name is CohortTemplate =>
  (COHORT_TEMPLATES as readonly string[]).includes(name);

/** Whether someone is still in a cohort we invite to book: not once they book or are lost, nor found outside our area. */
async function stillInvited(db: D1Database, personId: string): Promise<boolean> {
  const group = await leadGroupOf(db, personId);
  return group !== null && isOneOf(MESSAGED_LEAD_GROUPS, group);
}

/**
 * What a cohort's message says. It leaves minutes after the send, in the paced line, or days after where a call nobody
 * had read held it, so what it rests on is read again here: a consent withdrawn meanwhile stops it, as does being marked
 * lost, or a booking made by one of those who had made none, and an erased client's send is gone. One a call held is not
 * sent to those who left the cohort meanwhile.
 */
export async function composeCohortMessage(
  db: D1Database,
  sendId: string,
  personId: string,
  { environment, wasHeld }: { readonly environment: EnvironmentName; readonly wasHeld: boolean },
): Promise<Composed> {
  if (!(await consentGiven(db, personId, "whatsapp_launches")))
    return { skip: "no consent to WhatsApp about launches" };
  const row = await db
    .prepare(
      `SELECT s.template, s.lead_group, p.name, pa.lost_reason IS NOT NULL AS lost,
         EXISTS (SELECT 1 FROM usage_cohort_members m WHERE m.cohort_id = s.cohort_id AND m.person_id = s.person_id
           AND m.left_at >= s.created_at) AND NOT EXISTS (SELECT 1 FROM usage_cohort_members back
           WHERE back.cohort_id = s.cohort_id AND back.person_id = s.person_id AND back.left_at IS NULL) AS gone
       FROM cohort_sends s
         JOIN people p ON p.id = s.person_id LEFT JOIN person_attribution pa ON pa.person_id = p.id
       WHERE s.id = ?1 AND s.person_id = ?2`,
    )
    .bind(sendId, personId)
    .first<{ template: string; lead_group: string | null; name: string; lost: 0 | 1; gone: 0 | 1 }>();
  if (row === null) return { skip: "no such send" };
  if (!isCohortTemplate(row.template)) return { skip: "not a cohort template" };
  if (row.lost === 1 || (row.lead_group !== null && !(await stillInvited(db, personId))))
    return { skip: "no longer to be invited" };
  if (wasHeld && row.gone === 1) return { skip: "they left the cohort" };
  // WhatsApp refuses a template with an empty word in it.
  const name = hasName(row.name) ? firstNameOf(row.name) : "there";
  return row.template === "cohort_consultation_v1"
    ? { template: row.template, params: [name, `${PUBLIC_ORIGIN[environment]}/book`], hindi: {} }
    : { template: row.template, params: [name], hindi: {} };
}

/**
 * Whom a message or a call list is for: a PostHog cohort, one of people who have not booked yet, or everyone nobody has
 * contacted whichever of those they are in.
 */
export type CohortSentTo =
  | { readonly kind: "cohort"; readonly id: number }
  | { readonly kind: "lead_group"; readonly id: LeadGroupId | typeof NOT_CONTACTED };

/** A member to call (REACH, ../privacy/reached-by.ts). */
export interface CallRow {
  readonly id: string;
  readonly name: string;
  readonly status: ReachedStatus;
  /** For someone who has not booked yet and is in none of our cities, the pincode they gave. */
  readonly city: string | null;
  readonly mobile_e164: string;
}

/** A member a message or a call may be for: never one booked, lost or not to be contacted. */
type MemberRow = CallRow & { readonly reach: Reached; readonly lead_group: LeadGroupId | null };

/** Someone a message goes to, with their own cohort of people who have not booked yet, if it is for those. */
export type CohortRecipient = Pick<MemberRow, "id" | "lead_group">;

/** What a send would do for those who stand alike: who gets it, how many are to be called, and how many had it lately. */
export interface CohortSendPart {
  readonly members: number;
  /** The members it goes to, newest first. */
  readonly sending: readonly CohortRecipient[];
  readonly toCall: number;
  /** Members it would go to who had this template within the gap. */
  readonly hadIt: number;
}

export type CohortSendPlan = Readonly<Record<ReachedStatus, CohortSendPart>>;

const MEMBERS = `SELECT * FROM (SELECT client.id, client.name, ${clientCityOf("client")} AS city, client.mobile_e164,
    ${REACH} AS reach, ${MEMBER_STATUS} AS status, NULL AS lead_group
  FROM usage_cohort_members m JOIN people client ON client.id = m.person_id
    LEFT JOIN person_attribution pa ON pa.person_id = client.id
  WHERE m.cohort_id = ?4 AND ${IN_NOW}
  ORDER BY ${joinedSql("client")} DESC, client.name, client.id)
  WHERE status IN (${REACHED_STATUSES.map((status) => `'${status}'`).join(", ")})`;

const isOpen = async (db: D1Database, cohortId: number): Promise<boolean> =>
  (await db
    .prepare("SELECT 1 FROM usage_cohorts WHERE posthog_id = ?1 AND removed_at IS NULL")
    .bind(cohortId)
    .first()) !== null;

interface Asked {
  readonly to: CohortSentTo;
  /** What the caller reaches (reachBinding). */
  readonly reach: string | null;
  /** The days they joined in. */
  readonly joined: Days;
}

/** Its members the caller may message or call, the latest to join first; null for a PostHog cohort closed or unknown. */
async function membersOf(db: D1Database, { to, reach, joined }: Asked): Promise<readonly MemberRow[] | null> {
  if (to.kind === "lead_group") {
    const leads = await leadsInGroup(db, to.id, { reach, joined });
    return leads.flatMap(({ status, ...lead }) =>
      isOneOf(REACHED_STATUSES, status) ? [{ ...lead, status, city: lead.city ?? lead.pincode }] : [],
    );
  }
  if (!(await isOpen(db, to.id))) return null;
  const { since, until } = instantsOf(joined);
  return (await db.prepare(MEMBERS).bind(reach, since, until, to.id).all<MemberRow>()).results;
}

/** A cohort's members the caller reaches by a call, the latest to join first; null for a PostHog cohort closed or unknown. */
export async function cohortCalls(db: D1Database, asked: Asked): Promise<CallRow[] | null> {
  const members = await membersOf(db, asked);
  if (members === null) return null;
  return members
    .filter((member) => member.reach === "call")
    .map(({ id, name, status, city, mobile_e164 }) => ({ id, name, status, city, mobile_e164 }));
}

const HAD_IT = `SELECT DISTINCT s.person_id AS id FROM cohort_sends s JOIN json_each(?1) ON json_each.value = s.person_id
  WHERE s.template = ?2 AND s.created_at >= ?3 AND ${sendStandsSql("s")}`;

/** Whether a message to book may go to someone: not where they are outside our area. */
const maySend = ({ lead_group: group }: MemberRow): boolean => group === null || isOneOf(MESSAGED_LEAD_GROUPS, group);

const gapFrom = (now: Date, gapDays: number): string => new Date(now.getTime() - gapDays * DAY_MS).toISOString();

/**
 * Who a template would reach in a cohort, as its members stand now, apart for those contacted and not: on WhatsApp, those
 * whose latest word on news of launches is yes and who have had it from no cohort within `gapDays`; and those we reach by
 * a call (../privacy/reached-by.ts). `among` keeps it to the people it names. Null for a PostHog cohort closed or unknown.
 */
export async function cohortSendPlan(
  db: D1Database,
  asked: Asked & {
    readonly template: CohortTemplate;
    readonly gapDays: number;
    readonly among?: readonly string[] | undefined;
    readonly now: Date;
  },
): Promise<CohortSendPlan | null> {
  const all = await membersOf(db, asked);
  if (all === null) return null;
  const named = asked.among === undefined ? null : new Set(asked.among);
  const members = all.filter((member) => maySend(member) && (named === null || named.has(member.id)));
  const onWhatsApp = members.filter((member) => member.reach === "whatsapp");
  const { results } = await db
    .prepare(HAD_IT)
    .bind(JSON.stringify(onWhatsApp.map((member) => member.id)), asked.template, gapFrom(asked.now, asked.gapDays))
    .all<{ id: string }>();
  const hadIt = new Set(results.map((row) => row.id));
  const partOf = (status: ReachedStatus): CohortSendPart => {
    const theirs = (member: MemberRow) => member.status === status;
    const takers = onWhatsApp.filter(theirs);
    return {
      members: members.filter(theirs).length,
      sending: takers.filter(({ id }) => !hadIt.has(id)).map(({ id, lead_group }) => ({ id, lead_group })),
      toCall: members.filter((member) => theirs(member) && member.reach === "call").length,
      hadIt: takers.filter(({ id }) => hadIt.has(id)).length,
    };
  };
  return { not_contacted: partOf("not_contacted"), contacted: partOf("contacted") };
}

/** A member's send: its row, its message, and the message's place in the paced line. */
export interface CohortSend {
  readonly id: string;
  readonly messageId: string;
  readonly personId: string;
  readonly leadGroup: LeadGroupId | null;
  readonly delaySeconds: number;
  readonly dueAt: string;
}

/** The most people one batch of a send writes: each is a few hundred bytes of the list its statements are given. */
export const SEND_PART = 1000;

/**
 * The statements that send a cohort template to the members `sending` names, at most SEND_PART of them, for the
 * caller's batch: a cohort_sends row for each who has not had it within `gapDays`, read again as the batch writes so a
 * send confirmed twice goes once, and their message, at their turn in the paced line, only where that row was written.
 * Each statement writes everyone, as D1 allows a request only so many.
 */
export async function cohortSendStatements(
  db: D1Database,
  input: {
    readonly to: CohortSentTo;
    readonly template: CohortTemplate;
    readonly sending: readonly CohortRecipient[];
    readonly gapDays: number;
    readonly now: Date;
  },
): Promise<{ sends: CohortSend[]; statements: D1PreparedStatement[] }> {
  const at = input.now.toISOString();
  const since = gapFrom(input.now, input.gapDays);
  const sends = await joinPacedLine(
    db,
    input.now,
    input.sending.map(({ id: personId, lead_group: leadGroup }) => ({
      id: crypto.randomUUID(),
      messageId: crypto.randomUUID(),
      personId,
      leadGroup,
    })),
  );
  const statements = [
    db
      .prepare(
        `INSERT INTO cohort_sends (id, cohort_id, lead_group, person_id, template, created_at)
         SELECT json_each.value ->> '$.id', ?2, json_each.value ->> '$.leadGroup', p.id, ?3, ?4
         FROM json_each(?1) JOIN people p ON p.id = json_each.value ->> '$.personId'
         WHERE p.erased_at IS NULL
           AND NOT EXISTS (SELECT 1 FROM cohort_sends s
             WHERE s.person_id = p.id AND s.template = ?3 AND s.created_at >= ?5 AND ${sendStandsSql("s")})`,
      )
      .bind(JSON.stringify(sends), input.to.kind === "cohort" ? input.to.id : null, input.template, at, since),
    queueCohortMessages(
      db,
      sends.map((send) => ({ id: send.messageId, sendId: send.id, dueAt: send.dueAt })),
      at,
    ),
  ];
  return { sends, statements };
}

/** Of `sends`, those whose row the batch wrote: a send confirmed twice at once writes each member's once. */
export async function writtenSends(db: D1Database, sends: readonly CohortSend[]): Promise<CohortSend[]> {
  const { results } = await db
    .prepare("SELECT id FROM cohort_sends WHERE id IN (SELECT value FROM json_each(?1))")
    .bind(JSON.stringify(sends.map((send) => send.id)))
    .all<{ id: string }>();
  const written = new Set(results.map((row) => row.id));
  return sends.filter((send) => written.has(send.id));
}
