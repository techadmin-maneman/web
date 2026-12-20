// Where someone in a cohort stands (docs/decisions/0423-cohorts-by-the-day-they-joined.md; COHORT_STATUSES,
// src/policy/lead-groups.ts): the one rule the bars, the lists, the messages and the call lists of Growth › Cohorts all
// read, so no two of them differ.

import type { CohortStatus } from "../../policy/lead-groups.ts";
import { REACH } from "../privacy/reached-by.ts";
import { lastRepliedSql } from "./lead-steps.ts";

const named = (status: CohortStatus): string => `'${status}'`;

/** Whether the cohort send `alias` went, or still may: one stopped at its turn, before any try, was never had. */
export const sendStandsSql = (alias: string): string => `NOT EXISTS (SELECT 1 FROM outbound_messages stopped
  WHERE stopped.subject_id = ${alias}.id AND stopped.state = 'skipped' AND stopped.attempts = 0)`;

/**
 * When a cohort's message last went to the person `person` names: not one WhatsApp refused, which reached nobody, though
 * it still holds back the next (sendStandsSql).
 */
export const lastMessagedSql = (person: string): string => `(SELECT MAX(sent.created_at) FROM cohort_sends sent
  WHERE sent.person_id = ${person} AND ${sendStandsSql("sent")} AND NOT EXISTS (SELECT 1 FROM outbound_messages refused
    WHERE refused.subject_id = sent.id AND refused.state = 'failed'))`;

/**
 * Whether we have contacted the person `person` names since `since`: a call or a meeting, which a lead taken by phone
 * is too, a message one of us wrote, or a cohort's. An automatic reply is none of these.
 */
const contactedSql = (person: string, since: string): string => `(
    EXISTS (SELECT 1 FROM lead_contacts t WHERE t.person_id = ${person} AND t.at >= ${since})
    OR EXISTS (SELECT 1 FROM leads t WHERE t.person_id = ${person} AND t.source = 'phone' AND t.created_at >= ${since})
    OR COALESCE(${lastRepliedSql(person)} >= ${since}, 0)
    OR COALESCE(${lastMessagedSql(person)} >= ${since}, 0))`;

/**
 * Where the person in the row `client` stands, `pa` their person_attribution and `booked` whether they have booked, in
 * SQL; a contact counts from `since`.
 */
export const cohortStatusSql = ({ booked, since }: { readonly booked: string; readonly since: string }): string =>
  `CASE WHEN ${booked} THEN ${named("booked")}
    WHEN pa.lost_reason IS NOT NULL THEN ${named("lost")}
    WHEN ${REACH} = 'none' THEN ${named("dont_contact")}
    WHEN ${contactedSql("client.id", since)} THEN ${named("contacted")}
    ELSE ${named("not_contacted")} END`;
