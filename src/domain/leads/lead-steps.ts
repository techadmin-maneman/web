// Where each lead stands (docs/decisions/0413-leads-for-growth.md), in SQL over the column naming them: at the first of
// these that holds: lost; a visit booked; consulted; reached, by a call they took or by writing to us and being
// answered (by writing back to us once we reached out, for one who wrote first); tried; else new. Who is a lead is
// ../clients/leads.ts's.

import { statusIn, VISIT_LIVE } from "../../config/statuses.ts";
import { REACHED_THEM } from "../../policy/leads.ts";
import { AUTO_REPLY } from "../care/after-hours.ts";
import { askedNotSql } from "../../lib/asked-not.ts";
import { personOfNumberSql } from "../../lib/second-numbers.ts";
import { leadSql } from "../clients/leads.ts";
import { latestConsentSql } from "../privacy/consents.ts";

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
        : ` AND sm.author NOT IN ('system', 'client', '${AUTO_REPLY}') AND COALESCE(sm.delivery, 'sent') = 'sent'`
    }`;

/** When they last wrote to us, and when one of us last wrote to them. */
export const lastWroteSql = (person: string): string => `(SELECT MAX(sm.sent_at) ${said(person, "in")})`;
export const lastRepliedSql = (person: string): string => `(SELECT MAX(sm.sent_at) ${said(person, "out")})`;

const CONTACTED = (person: string): string => `EXISTS (SELECT 1 FROM lead_contacts t WHERE t.person_id = ${person})`;
const REPLIED = (person: string): string => `EXISTS (SELECT 1 ${said(person, "out")})`;

/** That the person `person` became a lead by writing to us on WhatsApp, and never left their details on the site. */
const WROTE_FIRST = (person: string): string => `(EXISTS (SELECT 1 FROM leads w WHERE w.person_id = ${person}
    AND w.source = 'whatsapp')
  AND NOT EXISTS (SELECT 1 FROM leads s WHERE s.person_id = ${person} AND s.source IN ('form', 'tryon')))`;

/** That they wrote to us after one of us reached out from `since` on, by a message written or a call logged. */
const WROTE_BACK = (person: string, since: string): string => `EXISTS (SELECT 1 FROM conversations bc
    JOIN chat_messages bm ON bm.conversation_id = bc.id
  WHERE bc.person_id = ${person} AND bm.direction = 'in' AND bm.sent_at > ${since}
    AND (EXISTS (SELECT 1 ${said(person, "out")} AND sm.sent_at >= ${since} AND sm.sent_at < bm.sent_at)
      OR EXISTS (SELECT 1 FROM lead_contacts t WHERE t.person_id = ${person} AND t.at >= ${since} AND t.at < bm.sent_at)))`;

/** Where the lead `person` stands; `reason` is the column of why they were lost. */
export const stepSql = (person: string, reason: string): string => `CASE
    WHEN ${reason} IS NOT NULL THEN 'lost'
    WHEN EXISTS (SELECT 1 ${COMING(person)}) THEN 'booked'
    WHEN ${CONSULTED(person)} THEN 'deciding'
    WHEN EXISTS (SELECT 1 FROM lead_contacts r WHERE r.person_id = ${person} AND r.outcome IN (${reachedThem}))
      OR EXISTS (SELECT 1 FROM leads c WHERE c.person_id = ${person} AND c.source = 'phone')
      OR (EXISTS (SELECT 1 ${said(person, "in")}) AND (${REPLIED(person)} OR ${CONTACTED(person)})
        AND (NOT ${WROTE_FIRST(person)} OR ${WROTE_BACK(person, "''")})) THEN 'talking'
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

/** When the person `person` was last called, written to by one of us or seen at a visit done; '' for never. */
const LAST_IN_TOUCH = (person: string): string => `MAX(
    COALESCE((SELECT MAX(t.at) FROM lead_contacts t WHERE t.person_id = ${person}), ''),
    COALESCE(${lastRepliedSql(person)}, ''),
    COALESCE((SELECT MAX(d.window_start) FROM appointments d WHERE d.person_id = ${person} AND d.deleted_at IS NULL
      AND d.status = 'completed'), ''))`;

/**
 * That the lead row `left` of the person row `person` is owed a call, and they never turned our messages off: they left
 * their details on the site, to book, where we may contact them, or for the look they tried on, and none of us has been
 * in touch since; or they wrote to us first on WhatsApp (docs/decisions/0433-a-call-for-whoever-wrote-first.md), and
 * neither spoke with us on a call, wrote back once we had reached out, nor came to a visit since. Our messages and
 * unanswered calls leave theirs owed. One who joined a waitlist has agreed to no call, and one who asked us not to
 * contact them has refused it.
 */
export const owedACallSql = (left: string, person: string): string => `(((
      ${left}.source IN ('form', 'tryon')
      AND (${person}.contactable = 1 OR (${left}.source = 'tryon' AND NOT ${askedNotSql(`${person}.id`)}))
      AND ${left}.created_at > ${LAST_IN_TOUCH(`${person}.id`)})
    OR (${left}.source = 'whatsapp' AND ${WROTE_FIRST(`${person}.id`)} AND NOT ${askedNotSql(`${person}.id`)}
      AND NOT EXISTS (SELECT 1 FROM lead_contacts r WHERE r.person_id = ${person}.id AND r.outcome IN (${reachedThem})
        AND r.at >= ${left}.created_at)
      AND NOT ${WROTE_BACK(`${person}.id`, `${left}.created_at`)}
      AND NOT EXISTS (SELECT 1 FROM appointments d WHERE d.person_id = ${person}.id AND d.deleted_at IS NULL
        AND d.status = 'completed' AND d.window_start >= ${left}.created_at)))
    AND ${latestConsentSql(`${person}.id`, "whatsapp_visits")} IS NOT 0)`;

/** What of a lead's message can clear a task: a STOP not asked before, or words back to us that close a call owed. */
const CLEARS = {
  stop: `NOT ${askedNotSql("p.id")}`,
  words: `EXISTS (SELECT 1 FROM leads o WHERE o.person_id = p.id AND ${owedACallSql("o", "p")}
    AND (${lastRepliedSql("p.id")} >= o.created_at
      OR EXISTS (SELECT 1 FROM lead_contacts t WHERE t.person_id = p.id AND t.at >= o.created_at)))`,
};

/**
 * The lead who wrote to us first from the number `mobileE164`, by their chat there, or by the number where it has none
 * yet, as their message will be filed; null for anyone else, and where the message can clear none of their tasks, so
 * one message after another reads no board.
 */
export async function leadWhoseTasksItClears(
  db: D1Database,
  mobileE164: string,
  message: keyof typeof CLEARS,
): Promise<string | null> {
  return db
    .prepare(
      `SELECT p.id FROM people p
        WHERE p.id = COALESCE((SELECT wc.person_id FROM conversations wc WHERE wc.mobile_e164 = ?1), ${personOfNumberSql("?1")})
          AND ${leadSql("p")} AND ${WROTE_FIRST("p.id")} AND ${CLEARS[message]}`,
    )
    .bind(mobileE164)
    .first<string>("id");
}
