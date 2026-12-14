// Where each lead stands (docs/decisions/0413-leads-for-growth.md), in SQL over the column naming them: at the first of
// these that holds: lost; a visit booked; consulted; reached, by a call they took or by writing to us and being
// answered; tried; else new. Who is a lead is ../clients/leads.ts's.

import { statusIn, VISIT_LIVE } from "../../config/statuses.ts";
import { REACHED_THEM, type LeadStep } from "../../policy/leads.ts";
import { AUTO_REPLY } from "../care/after-hours.ts";
import { leadSql } from "../clients/leads.ts";

/** Their visits still to happen, the soonest first. */
const COMING = (person: string): string => `FROM appointments v WHERE v.person_id = ${person} AND v.deleted_at IS NULL
  AND v.window_start IS NOT NULL AND ${statusIn("v.status", VISIT_LIVE)}`;

/** The kind of their next visit, and when it starts; null for none. */
export const nextVisitSql = (person: string, column: "type" | "window_start"): string =>
  `(SELECT v.${column} ${COMING(person)} ORDER BY v.window_start LIMIT 1)`;

const CONSULTED = (person: string): string => `EXISTS (SELECT 1 FROM appointments d WHERE d.person_id = ${person}
  AND d.deleted_at IS NULL AND d.status = 'completed' AND d.type = 'consultation')`;

const reachedThem = REACHED_THEM.map((outcome) => `'${outcome}'`).join(", ");

/** Their own messages to us, and ours to them that somebody wrote. */
const said = (person: string, which: "in" | "out"): string => `FROM conversations sc JOIN chat_messages sm
    ON sm.conversation_id = sc.id WHERE sc.person_id = ${person} AND sm.direction = '${which}'${
      which === "in"
        ? ""
        : ` AND sm.author NOT IN ('system', 'client', '${AUTO_REPLY}') AND sm.menu IS NULL
      AND COALESCE(sm.delivery, 'sent') = 'sent'`
    }`;

/** When they last wrote to us, and when one of us last wrote to them. */
export const lastWroteSql = (person: string): string => `(SELECT MAX(sm.sent_at) ${said(person, "in")})`;
export const lastRepliedSql = (person: string): string => `(SELECT MAX(sm.sent_at) ${said(person, "out")})`;

const CONTACTED = (person: string): string => `EXISTS (SELECT 1 FROM lead_contacts t WHERE t.person_id = ${person})`;
const REPLIED = (person: string): string => `EXISTS (SELECT 1 ${said(person, "out")})`;

/** Where the lead `person` stands; `reason` is the column of why they were lost. */
export const stepSql = (person: string, reason: string): string => `CASE
    WHEN ${reason} IS NOT NULL THEN 'lost'
    WHEN EXISTS (SELECT 1 ${COMING(person)}) THEN 'booked'
    WHEN ${CONSULTED(person)} THEN 'deciding'
    WHEN EXISTS (SELECT 1 FROM lead_contacts r WHERE r.person_id = ${person} AND r.outcome IN (${reachedThem}))
      OR EXISTS (SELECT 1 FROM leads c WHERE c.person_id = ${person} AND c.source = 'phone')
      OR (EXISTS (SELECT 1 ${said(person, "in")}) AND (${REPLIED(person)} OR ${CONTACTED(person)})) THEN 'talking'
    WHEN ${CONTACTED(person)} OR ${REPLIED(person)} THEN 'trying'
    ELSE 'new' END`;

/** The calls unanswered since they were last reached. */
export const triesSql = (person: string): string => `(SELECT COUNT(*) FROM lead_contacts n WHERE n.person_id = ${person}
  AND n.outcome = 'no_answer' AND n.at > COALESCE((SELECT MAX(r.at) FROM lead_contacts r
    WHERE r.person_id = ${person} AND r.outcome IN (${reachedThem})), ''))`;

/**
 * That the follow-up `f` still stands: none of their visits has been done since it was set, as what was to be followed up
 * is then said. One cancelled leaves it standing, so they are called.
 */
export const followUpStandsSql = (f: string): string => `NOT EXISTS (SELECT 1 FROM appointments done
  WHERE done.person_id = ${f}.person_id AND done.deleted_at IS NULL AND done.status = 'completed'
    AND done.window_start > ${f}.set_at)`;

/**
 * When they first left their details with nobody having called since: null for one who only wrote, who is answered in
 * the chat, as they have not agreed to a call.
 */
export const leftDetailsSql = (person: string): string =>
  `(SELECT MIN(g.created_at) FROM leads g WHERE g.person_id = ${person} AND g.source NOT IN ('whatsapp', 'phone'))`;

/** Whether the person is a lead, and where they stand; null for anyone else. */
export async function leadStepOf(db: D1Database, personId: string): Promise<LeadStep | null> {
  return db
    .prepare(
      `SELECT ${stepSql("p.id", "pa.lost_reason")} AS step FROM people p
         LEFT JOIN person_attribution pa ON pa.person_id = p.id WHERE p.id = ?1 AND ${leadSql("p")}`,
    )
    .bind(personId)
    .first<LeadStep>("step");
}
