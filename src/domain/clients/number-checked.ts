// Whether a person's number is known to be theirs, and the record a mistyped number may have made of them
// (docs/decisions/0419-a-number-not-checked.md). /book's first step and ops' Add a client keep a number before any code
// proves it, so one digit typed wrong makes a record nobody answers on, while the person writes to us from their own.

import { hasNumberSql } from "../../lib/mobile.ts";
import type { Logger } from "../../log.ts";
import type { PlacesReached } from "../../policy/access.ts";
import { WRONG_NUMBER } from "../../policy/leads.ts";
import { reachBinding, withinReach } from "./places.ts";

/** That whoever holds the number of the person in the row `p` wrote to us from it, or pressed a button in its chat. */
const wroteFromItSql = (
  p: string,
): string => `EXISTS (SELECT 1 FROM conversations wrote WHERE wrote.mobile_e164 = ${p}.mobile_e164
    AND (wrote.last_inbound_at IS NOT NULL
      OR EXISTS (SELECT 1 FROM chat_messages m WHERE m.conversation_id = wrote.id AND m.direction = 'in')))`;

/** The most digits an E.164 number has, with its +. */
const LONGEST_NUMBER = 16;

/**
 * That the person in the row `p` showed the number they have now to be theirs by an act of their own, as SQL: a code
 * proved it, kept on a lead (keepNumberProved) or a try-on's claim; they wrote to us from it (kept on the chat when its
 * messages are archived) or pressed a button in its chat; or they hold a session in the app on it, which is all that is
 * left of a sign-in from before sign-ins were kept on the lead. An archived chat alone shows nothing, as the archive takes
 * chats of our messages too. A lead or a try-on says that a code was entered and not for which number, and a merge brings
 * the other record's, so once one was merged into theirs only what goes with the number counts: words from it, or a
 * sign-in that still stands, as each ends when a record gives its number up.
 */
export const numberProvedSql = (p: string): string => `(
  ${wroteFromItSql(p)}
  OR EXISTS (SELECT 1 FROM sessions stands WHERE stands.subject_kind = 'client' AND stands.subject_id = ${p}.id
    AND stands.revoked_at IS NULL AND stands.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  OR (NOT EXISTS (SELECT 1 FROM people other WHERE other.merged_into = ${p}.id) AND (
    EXISTS (SELECT 1 FROM leads proved WHERE proved.person_id = ${p}.id AND proved.number_proved_at IS NOT NULL)
    OR EXISTS (SELECT 1 FROM tryon_jobs tried WHERE tried.person_id = ${p}.id AND tried.number_proved_at IS NOT NULL)
    OR EXISTS (SELECT 1 FROM sessions signed WHERE signed.subject_kind = 'client' AND signed.subject_id = ${p}.id))))`;

/**
 * That a call of ours found the number of the person whose ID `person` is to be somebody else's, until it changes. Who says
 * so on a call to us had rung a wrong number themselves.
 */
export const wrongOnCallSql = (person: string): string => `EXISTS (SELECT 1 FROM calls rung
  WHERE rung.person_id = ${person} AND rung.made_to_us = 0
    AND rung.state = 'ended' AND rung.result = 'wrong_number' AND rung.number_left_at IS NULL)`;

/**
 * That, or that staff marked them lost for a wrong number, which ends as they come back to us
 * (src/domain/attribution/lost-again.ts). Words from the number do not lift it: whoever holds it may have written them.
 */
export const numberFoundWrongSql = (person: string): string => `(${wrongOnCallSql(person)}
  OR EXISTS (SELECT 1 FROM person_attribution wrong
    WHERE wrong.person_id = ${person} AND wrong.lost_reason = '${WRONG_NUMBER}'))`;

/**
 * Keeps for good that a code proved `mobile`, on the site or signing in to the app, on the last lead of whoever signs in
 * with it, whatever they have booked; nothing where a lead of theirs says so already, nor for a second number of theirs,
 * which proves nothing of the one they sign in with. Everyone has a lead from the day they are on record.
 */
export const numberProvedStatement = (db: D1Database, mobile: string, now: Date): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE leads SET number_proved_at = ?2
       WHERE id = (SELECT l.id FROM leads l JOIN people holder ON holder.id = l.person_id
           WHERE holder.mobile_e164 = ?1 ORDER BY l.created_at DESC LIMIT 1)
         AND NOT EXISTS (SELECT 1 FROM leads said
           WHERE said.person_id = leads.person_id AND said.number_proved_at IS NOT NULL)`,
    )
    .bind(mobile, now.toISOString());

/** Keeps it as numberProvedStatement says. What the code was entered for goes on whether or not it is kept. */
export async function keepNumberProved(
  db: D1Database,
  proved: { readonly mobile: string; readonly now: Date; readonly log: Logger },
): Promise<void> {
  await numberProvedStatement(db, proved.mobile, proved.now)
    .run()
    .catch((error: unknown) => {
      proved.log.warn("number_proof_not_kept", { error });
    });
}

/**
 * That the number of the person in the row `p` is checked, as SQL: they proved it themselves, or a visit was booked or
 * held for them. A record with no number (one given up to someone else) has nothing to check.
 */
export const numberCheckedSql = (p: string): string => `(
  NOT ${hasNumberSql(`${p}.mobile_e164`)}
  OR ${numberProvedSql(p)}
  OR EXISTS (SELECT 1 FROM slot_holds held WHERE held.person_id = ${p}.id)
  OR EXISTS (SELECT 1 FROM appointments booked WHERE booked.person_id = ${p}.id))`;

/** Every place of a number after its +, and every digit, as SQL tables to cross: no table is read to make them. */
const PLACES = `(SELECT column1 AS place FROM (VALUES ${Array.from({ length: LONGEST_NUMBER - 1 }, (_, n) => `(${String(n + 2)})`).join(", ")}))`;
const DIGITS = `(SELECT column1 AS digit FROM (VALUES ${Array.from({ length: 10 }, (_, n) => `('${String(n)}')`).join(", ")}))`;

/**
 * Every number one digit apart from the number `mobile`, as SQL: each place after the +, each other digit there. A
 * number is then found by its own index, so looking costs the same however many people there are: CROSS JOIN keeps
 * the made numbers outside, as SQLite joins in the order written.
 */
const oneDigitApart = (mobile: string): string => `SELECT substr(${mobile}, 1, place - 1) || digit
    || substr(${mobile}, place + 1) AS number
  FROM ${PLACES}, ${DIGITS} WHERE place <= length(${mobile}) AND digit <> substr(${mobile}, place, 1)`;

/**
 * The record the person in the row `p` may be, as SQL giving its ID, name and number as JSON, or NULL: someone else
 * first on record within a day of them, whose number is one digit apart, where one of the two numbers is checked and
 * they have not both been proved by the people themselves. Each of the two names the other, or neither does, and a visit
 * booked on either ends nothing, as ops can book one on the mistyped record. Neither erased, nor merged into another,
 * which erases the one let go; none for a record with no number. Only one the caller reaches, the cities bound at
 * `reach` (reachBinding), so nobody is named to staff who may not see them.
 */
export const sameAsSql = (p: string, reach: string): string => `(SELECT json_object('id', other.id, 'name', other.name,
    'mobile', other.mobile_e164)
  FROM (${oneDigitApart(`${p}.mobile_e164`)}) typo CROSS JOIN people other ON other.mobile_e164 = typo.number
  WHERE ${hasNumberSql(`${p}.mobile_e164`)}
    AND other.erased_at IS NULL
    AND other.created_at BETWEEN strftime('%Y-%m-%dT%H:%M:%fZ', ${p}.created_at, '-1 day')
      AND strftime('%Y-%m-%dT%H:%M:%fZ', ${p}.created_at, '+1 day')
    AND (${numberCheckedSql("other")} OR ${numberCheckedSql(p)})
    AND NOT (${numberProvedSql("other")} AND ${numberProvedSql(p)})
    AND ${withinReach("client", "other", reach)}
  ORDER BY other.created_at LIMIT 1)`;

/** The record someone may be: its ID, name and number. */
export interface SameAs {
  readonly id: string;
  readonly name: string;
  readonly mobile: string;
}

/** The record someone may be, read from sameAsSql's JSON. */
const sameAsOf = (json: string | null): SameAs | null => (json === null ? null : (JSON.parse(json) as SameAs));

/** Whether one person's number is checked, and the record they may be within `reach`, as their record gives them. */
export async function numberStanding(
  db: D1Database,
  personId: string,
  reach: PlacesReached,
): Promise<{ readonly number_checked: boolean; readonly same_as: SameAs | null }> {
  const row = await db
    .prepare(
      `SELECT ${numberCheckedSql("p")} AS checked, ${sameAsSql("p", "?2")} AS same_as FROM people p WHERE p.id = ?1`,
    )
    .bind(personId, reachBinding(reach))
    .first<{ checked: number; same_as: string | null }>();
  return { number_checked: row?.checked !== 0, same_as: sameAsOf(row?.same_as ?? null) };
}
