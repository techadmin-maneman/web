// Growth's tasks on the board (docs/decisions/0413-leads-for-growth.md): a lead to call, from the moment they left their
// details or first wrote to us; the follow-ups due today; a lead's message past its reply-by time, which is their owner's to answer; and
// a consultation asked for and not booked. Those about the hair patch they wear are ../ops/patch-tasks.ts's.
// Each is its lead's owner's until it is given to someone else (../ops/tasks.ts).

import { statusIn, statusNotIn, VISIT_CALLED_OFF, VISIT_LIVE } from "../../config/statuses.ts";
import type { SqlValue } from "../../lib/sql.ts";
import { replyBy, type CareHours } from "../../policy/care-hours.ts";
import { firstContactBy, type LeadRules } from "../../policy/leads.ts";
import type { TaskGroup } from "../../policy/tasks.ts";
import { chatAnsweredOn, owedAnAnswer } from "../care/waiting-chats.ts";
import { growthHasSql, leadSql } from "../clients/leads.ts";
import { askedNotSql } from "../../lib/asked-not.ts";
import { followUpStandsSql, lastRepliedSql, owedACallSql } from "./lead-steps.ts";

/** That the person `person` is a lead lost: no task asks for them until they are tried again. */
export const lostSql = (person: string): string => `EXISTS (SELECT 1 FROM person_attribution lost
  WHERE lost.person_id = ${person} AND lost.lost_reason IS NOT NULL)`;

const BOOKED = (person: string): string => `EXISTS (SELECT 1 FROM appointments v WHERE v.person_id = ${person}
  AND v.deleted_at IS NULL AND ${statusIn("v.status", VISIT_LIVE)})`;

/**
 * That a follow-up the lead `person` asked for on a call that ended `said` would be on the board: no visit is to come, and
 * since the call nobody marked them lost or set a follow-up, but by a call of theirs, which the later of the two settles.
 */
export const followUpSeenSql = (person: string, said: string): string => `(NOT ${BOOKED(person)}
  AND NOT EXISTS (SELECT 1 FROM person_attribution gone WHERE gone.person_id = ${person} AND gone.lost_reason IS NOT NULL
    AND gone.lost_at > ${said})
  AND NOT EXISTS (SELECT 1 FROM lead_follow_ups other WHERE other.person_id = ${person} AND other.set_at >= ${said}
    AND NOT (other.set_by = 'system' AND other.why = 'contact')))`;
export const isFollowUpSeen = async (db: D1Database, personId: string, said: Date): Promise<boolean> =>
  (await db
    .prepare(`SELECT ${followUpSeenSql("?1", "?2")} AS so`)
    .bind(personId, said.toISOString())
    .first("so")) === 1;

/**
 * Those who left their details or first wrote to us from ?1 on and are owed a call, with no visit to come; each time they come back is its own
 * task. One who asked for a consultation has a task of their own.
 */
const NEW_LEADS = `SELECT 'lead_to_contact' AS "group", p.id AS id, p.id AS person_id, p.name AS person_name,
    p.mobile_e164 AS detail, json_object('mobile', p.mobile_e164) AS facts, MIN(l.created_at) AS since,
    NULL AS due_by, MIN(l.created_at) AS episode
  FROM leads l JOIN people p ON p.id = l.person_id
 WHERE l.created_at >= ?1 AND ${owedACallSql("l", "p")} AND ${leadSql("p")}
   AND NOT ${lostSql("p.id")} AND NOT ${BOOKED("p.id")}
   AND NOT EXISTS (SELECT 1 FROM consultation_requests r WHERE r.person_id = p.id AND r.booked = 0)
 GROUP BY p.id`;

/**
 * The follow-ups of the leads still open that fall before ?1, tomorrow's first moment; each time set is its own task. One
 * tried again has why they were lost: in the words ops saved, or by its code where they saved none (../ops/task-facts.ts).
 * A message one of us writes them once it is set, from the day it falls due, answers it as a call would.
 */
const FOLLOW_UPS = `SELECT 'lead_follow_up' AS "group", f.person_id AS id, f.person_id AS person_id, p.name AS person_name,
    f.at AS detail, json_object('at', f.at, 'why', f.why, 'mobile', p.mobile_e164, 'was_lost',
      COALESCE((SELECT w.label FROM lost_reasons w WHERE w.code = f.lost_reason), f.lost_reason)) AS facts, f.at AS since,
    f.at AS due_by, f.at AS episode
  FROM lead_follow_ups f JOIN people p ON p.id = f.person_id
 WHERE f.at < ?1 AND ${leadSql("p")} AND NOT ${lostSql("p.id")} AND NOT ${BOOKED("p.id")} AND ${followUpStandsSql("f")}
   AND NOT COALESCE(${lastRepliedSql("f.person_id")} >=
     MAX(f.set_at, MIN(f.at, strftime('%Y-%m-%dT%H:%M:%fZ', ?1, '-1 day'))), 0)`;

/**
 * A consultation asked for is read only while the client has no consultation booked or done, `booked`, which the
 * database keeps as their consultations are written (migration 0056). One asked for as a consultation and fit in
 * one visit is booked too once ops have booked the client's first fit (migration 0061). Whoever asked us not to contact
 * them since asks for none, until they ask again.
 */
const CONSULTATIONS_ASKED = `SELECT 'consultation_request' AS "group", r.id AS id, r.person_id AS person_id, pe.name AS person_name,
         r.requested_date || ' ' || r.requested_window
           || CASE WHEN r.one_visit = 1 THEN ' one_visit' || COALESCE(' ' || r.discount_code, '')
                   WHEN f.id IS NULL THEN ''
                   ELSE ' first_fit ' || COALESCE(f.preferred_window, 'any') END AS detail,
         json_object('date', r.requested_date, 'window', r.requested_window,
           'one_visit', json(CASE WHEN r.one_visit = 1 THEN 'true' ELSE 'false' END),
           'discount_code', CASE WHEN r.one_visit = 1 THEN r.discount_code END,
           'first_fit', json(CASE WHEN r.one_visit = 0 AND f.id IS NOT NULL
             THEN json_object('window', NULLIF(f.preferred_window, 'any')) ELSE 'null' END)) AS facts,
         r.created_at AS since, NULL AS due_by, '' AS episode
    FROM consultation_requests r JOIN people pe ON pe.id = r.person_id
    LEFT JOIN first_fit_requests f ON f.person_id = r.person_id
   WHERE r.booked = 0 AND pe.erased_at IS NULL AND NOT ${lostSql("r.person_id")}
     AND NOT ${askedNotSql("r.person_id")}
     AND NOT (r.one_visit = 1 AND EXISTS (
       SELECT 1 FROM appointments fit
        WHERE fit.person_id = r.person_id AND fit.type = 'first_fit' AND fit.deleted_at IS NULL
          AND ${statusNotIn("fit.status", VISIT_CALLED_OFF)}))`;

/**
 * The chats waiting on us whose client is a lead of somebody's in Growth, until a call that reached them is logged
 * after their last message: it answers them as a reply would.
 */
const LEAD_CHATS = `SELECT 'lead_chat' AS "group", c.id AS id, c.person_id AS person_id, p.name AS person_name,
    ${chatAnsweredOn("c", "p")},
    c.last_inbound_at AS since, NULL AS due_by,
    '' AS episode
  FROM conversations c JOIN people p ON p.id = c.person_id
 WHERE ${owedAnAnswer("c")} AND ${growthHasSql("c.person_id")}`;

export const LEAD_QUEUES: readonly {
  readonly group: TaskGroup;
  readonly sql: string;
  readonly binds?: (at: { readonly newLeadsFrom: string; readonly tomorrowStarts: string }) => readonly SqlValue[];
}[] = [
  { group: "lead_to_contact", sql: NEW_LEADS, binds: (at) => [at.newLeadsFrom] },
  { group: "lead_follow_up", sql: FOLLOW_UPS, binds: (at) => [at.tomorrowStarts] },
  { group: "lead_chat", sql: LEAD_CHATS },
  { group: "consultation_request", sql: CONSULTATIONS_ASKED },
];

/** The groups that are their lead's owner's, until given to someone else. */
export const LEAD_OWNERS_GROUPS: readonly TaskGroup[] = [
  "lead_to_contact",
  "lead_follow_up",
  "lead_chat",
  "consultation_request",
  "first_fit_to_book",
  "patch_ending",
  "patch_service_due",
];

interface BoardRow {
  readonly group: string;
  readonly since: string;
  readonly due_by: string | null;
}

/** The board's rows with a hair patch's service past due left out beside any other task of its lead's: one at a time. */
export function oneALead<Row extends BoardRow & { readonly person_id: string | null }>(rows: readonly Row[]): Row[] {
  const others = new Set(
    rows
      .filter(({ group }) => group !== "patch_service_due" && (LEAD_OWNERS_GROUPS as readonly string[]).includes(group))
      .map((row) => row.person_id),
  );
  return rows.filter((row) => row.group !== "patch_service_due" || !others.has(row.person_id));
}

const CHATS: readonly string[] = ["unanswered_chat", "lead_chat"] satisfies readonly TaskGroup[];

/**
 * The board's rows, each chat due by its reply-by time, one still within it left off, and each new lead due their first
 * call by the minutes ops set, in Care's hours.
 */
export function dueByTheClock<Row extends BoardRow>(
  rows: readonly Row[],
  { hours, rules, now }: { readonly hours: CareHours; readonly rules: LeadRules; readonly now: Date },
): Row[] {
  return rows.flatMap((row) => {
    if (row.group === "lead_to_contact")
      return [{ ...row, due_by: firstContactBy(new Date(row.since), rules, hours).toISOString() }];
    if (!CHATS.includes(row.group)) return [row];
    const due = replyBy(new Date(row.since), hours);
    return due <= now ? [{ ...row, due_by: due.toISOString() }] : [];
  });
}
