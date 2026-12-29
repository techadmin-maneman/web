// Waiting for a city, with no pincode (docs/decisions/0424-a-city-with-no-pincode.md): who does, as the city staff set
// for them says; and who hears of a launch, by their city or by the pincode they joined with
// (docs/decisions/0479-told-of-their-own-visit.md).

import { askedNotSql, numberFoundWrongSql, saidNoToVisitsSql } from "../../lib/asked-not.ts";
import { ELSEWHERE } from "../../policy/leads.ts";
import { leadSql } from "../clients/leads.ts";
import { waitlistCitySql, withinReach } from "../clients/places.ts";
import { numberProvedSql } from "../clients/number-checked.ts";
import { latestConsentSql } from "../privacy/consents.ts";
import { hasTheirOwnSql } from "../privacy/own-visit-messages.ts";

const givenAt = (person: string, purpose: "contact" | "whatsapp_visits" | "whatsapp_launches"): string =>
  `(SELECT given.created_at FROM consents given WHERE given.person_id = ${person} AND given.purpose = '${purpose}'
    ORDER BY given.created_at DESC, given.rowid DESC LIMIT 1)`;

/**
 * That the person whose ID `person` is hears of a launch in the city staff set for them, as SQL: once, unless they said no
 * to news of launches, to messages about their visits or to being contacted. Never asked, a number found not to be theirs
 * hears nothing, nor one only typed on the waitlist's form, its launch box left empty and nobody having shown it theirs.
 */
export const hearsOfCityLaunchSql = (person: string): string =>
  `(CASE ${latestConsentSql(person, "whatsapp_launches")} WHEN 1 THEN 1 WHEN 0 THEN 0
    ELSE NOT ${saidNoToVisitsSql(person)} AND NOT ${askedNotSql(person)} AND NOT ${numberFoundWrongSql(person)}
      AND (${hasTheirOwnSql(person)}
      OR NOT EXISTS (SELECT 1 FROM waitlist_entries unticked
                     WHERE unticked.person_id = ${person} AND unticked.pincode IS NOT NULL AND unticked.launch_alert = 0)
      OR EXISTS (SELECT 1 FROM people shown WHERE shown.id = ${person} AND ${numberProvedSql("shown")})) END)`;

/**
 * That the person of `row`, a waitlist entry by pincode, hears of its launch, as SQL: joining was the yes, which the entry
 * keeps, unless they said no to news of launches or to being contacted, or the number was found not to be theirs.
 */
export const hearsByTheirEntrySql = (row: string): string =>
  `(${row}.launch_alert = 1 AND CASE ${latestConsentSql(`${row}.person_id`, "whatsapp_launches")} WHEN 1 THEN 1 WHEN 0 THEN 0
    ELSE NOT ${askedNotSql(`${row}.person_id`)} AND NOT ${numberFoundWrongSql(`${row}.person_id`)} END)`;

/** That the person hears of a launch, by their city or by an entry of theirs, as SQL. */
export const hearsOfALaunchSql = (person: string): string => `(${hearsOfCityLaunchSql(person)}
  OR EXISTS (SELECT 1 FROM waitlist_entries joined
    WHERE joined.person_id = ${person} AND joined.pincode IS NOT NULL AND ${hearsByTheirEntrySql("joined")}))`;

/**
 * When the person whose ID `person` is agreed to what lets us tell them of a launch, as SQL; null where nothing does: the
 * date their record keeps, and not whether they are told.
 * Their latest word on news of launches decides. Where they never gave one, it is their yes to being contacted or to
 * WhatsApp about their visits, unless they left the launch box empty on the waitlist's form, turned our WhatsApp off or
 * asked us not to contact them.
 */
export const launchConsentAtSql = (person: string): string => {
  const [launches, contact, visits] = [
    latestConsentSql(person, "whatsapp_launches"),
    latestConsentSql(person, "contact"),
    latestConsentSql(person, "whatsapp_visits"),
  ];
  return `(CASE WHEN ${launches} = 1 THEN ${givenAt(person, "whatsapp_launches")}
    WHEN ${launches} = 0 OR ${visits} = 0 OR ${askedNotSql(person)}
      OR EXISTS (SELECT 1 FROM waitlist_entries unticked
                 WHERE unticked.person_id = ${person} AND unticked.pincode IS NOT NULL AND unticked.launch_alert = 0)
      THEN NULL
    WHEN ${contact} = 1 THEN ${givenAt(person, "contact")}
    WHEN ${visits} = 1 THEN ${givenAt(person, "whatsapp_visits")} END)`;
};

/**
 * Whether the person of `row`, a waitlist entry, has been told of a launch in its city by another entry of theirs, one of
 * the two by city alone: they hear of a city once, whichever of the two a launch answers first, on any day.
 */
export const toldOfItsCitySql = (row: string): string =>
  `EXISTS (SELECT 1 FROM waitlist_entries told_by WHERE told_by.person_id = ${row}.person_id AND told_by.id <> ${row}.id
    AND told_by.alerted_at IS NOT NULL AND (told_by.pincode IS NULL OR ${row}.pincode IS NULL)
    AND ${waitlistCitySql("told_by")} = ${waitlistCitySql(row)})`;

/**
 * Whether `row`, a place by city with no pincode, still waits: nobody has told them of a launch there, and its city is
 * not served yet, or they are to hear of the next pincode in it. The one rule, for a person's page, the list,
 * its names and what a launch counts.
 */
export const stillWaitsSql = (row: string): string =>
  `(${row}.alerted_at IS NULL AND NOT ${toldOfItsCitySql(row)} AND (${hearsOfCityLaunchSql(`${row}.person_id`)}
    OR NOT EXISTS (SELECT 1 FROM cities gone_to WHERE gone_to.name = ${row}.city AND gone_to.served = 1
                   AND gone_to.active = 1)))`;

/** Whether the person would be told of a launch now. */
export const hearsOfLaunches = async (db: D1Database, personId: string): Promise<boolean> =>
  (await db
    .prepare(`SELECT 1 WHERE ${hearsOfALaunchSql("?1")}`)
    .bind(personId)
    .first()) !== null;

/** Whether news of a launch is still to come to them: a place of theirs not told yet, or a message not sent yet. */
export const waitsForALaunch = async (db: D1Database, personId: string): Promise<boolean> =>
  (await db
    .prepare(
      `SELECT 1 WHERE EXISTS (SELECT 1 FROM waitlist_entries w WHERE w.person_id = ?1 AND w.alerted_at IS NULL
           AND iif(w.pincode IS NULL, ${hearsOfCityLaunchSql("?1")}, ${hearsByTheirEntrySql("w")}))
         OR (${hearsOfALaunchSql("?1")} AND EXISTS (SELECT 1 FROM outbound_messages m
           WHERE m.person_id = ?1 AND m.kind = 'launch_alert' AND m.state = 'queued'))`,
    )
    .bind(personId)
    .first()) !== null;

/**
 * When the person agreed to what would tell them of a launch in the city they wait for, or lets a message of one leave
 * that is still to be sent; null where nothing would.
 */
export const waitsAgreedAt = (db: D1Database, personId: string): Promise<string | null> =>
  db
    .prepare(
      `SELECT ${launchConsentAtSql("p.id")} AS at FROM people p WHERE p.id = ?1
         AND (EXISTS (SELECT 1 FROM waitlist_entries w
                      WHERE w.person_id = p.id AND w.pincode IS NULL AND w.alerted_at IS NULL)
           OR EXISTS (SELECT 1 FROM outbound_messages m
                      WHERE m.person_id = p.id AND m.kind = 'launch_alert' AND m.state = 'queued'))`,
    )
    .bind(personId)
    .first<string | null>("at");

/**
 * The city the person whose ID `person` is waits for as staff set it, as SQL; null where they have no place by city. One
 * already waiting for it keeps their place once we serve it, for the next pincode there (stillWaitsSql).
 */
const waitsFor = (person: string): string => `(SELECT said.said_city FROM people said
  WHERE said.id = ${person} AND said.erased_at IS NULL AND said.said_city <> '${ELSEWHERE}'
    AND (NOT EXISTS (SELECT 1 FROM cities ours
                     WHERE ours.name = said.said_city AND ours.served = 1 AND ours.active = 1)
      OR EXISTS (SELECT 1 FROM waitlist_entries placed
                 WHERE placed.person_id = said.id AND placed.pincode IS NULL AND placed.city = said.said_city))
    AND NOT EXISTS (SELECT 1 FROM addresses lives WHERE lives.person_id = said.id AND lives.replaced_at IS NULL)
    AND NOT EXISTS (SELECT 1 FROM waitlist_entries pinned WHERE pinned.person_id = said.id AND pinned.pincode IS NOT NULL
                    AND ${waitlistCitySql("pinned")} = said.said_city))`;

/**
 * The person's place by city made what the city staff set for them says, for a batch that has just changed what it rests
 * on: their place moved with its day, or ended, or given. One who was told of a launch is told again only of another city.
 */
export function cityWaitlistStatements(db: D1Database, personId: string, at: string): D1PreparedStatement[] {
  return [
    db
      .prepare(`DELETE FROM waitlist_entries WHERE person_id = ?1 AND pincode IS NULL AND ${waitsFor("?1")} IS NULL`)
      .bind(personId),
    db
      .prepare(
        `UPDATE waitlist_entries SET city = ${waitsFor("?1")}, alerted_at = NULL
         WHERE person_id = ?1 AND pincode IS NULL AND city <> ${waitsFor("?1")}`,
      )
      .bind(personId),
    db
      .prepare(
        `INSERT INTO waitlist_entries (id, pincode, city, person_id, contact_consent_at, created_at)
         SELECT ?2, NULL, p.said_city, p.id, ${launchConsentAtSql("p.id")}, ?3 FROM people p
         WHERE p.id = ?1 AND ${waitsFor("p.id")} IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM waitlist_entries held WHERE held.person_id = p.id AND held.pincode IS NULL)`,
      )
      .bind(personId, crypto.randomUUID(), at),
  ];
}

/** A place by city for each person staff have said is in `city`, once we serve it no more. */
export const placesInCity = (db: D1Database, city: string, at: string): D1PreparedStatement =>
  db
    .prepare(
      `INSERT INTO waitlist_entries (id, pincode, city, person_id, contact_consent_at, created_at)
       SELECT lower(hex(randomblob(16))), NULL, p.said_city, p.id, ${launchConsentAtSql("p.id")}, ?2 FROM people p
       WHERE p.said_city = ?1 AND ${waitsFor("p.id")} IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM waitlist_entries held WHERE held.person_id = p.id AND held.pincode IS NULL)`,
    )
    .bind(city, at);

/** Someone waiting for a city, as its list shows them. */
export interface WaitingPerson {
  readonly id: string;
  /** Empty for someone who has given none, whom their number then names. */
  readonly name: string;
  readonly mobile_e164: string;
  readonly is_lead: boolean;
  readonly added_at: string;
  /** Whether a launch there would tell them. */
  readonly hears: boolean;
}

/** Those still waiting for a city with no pincode given, within `reach` (reachBinding), the longest wait first. */
export async function peopleWaitingIn(db: D1Database, city: string, reach: string | null): Promise<WaitingPerson[]> {
  const { results } = await db
    .prepare(
      `SELECT p.id, p.name, p.mobile_e164, ${leadSql("p")} AS is_lead, w.created_at AS added_at,
         ${hearsOfCityLaunchSql("p.id")} AS hears
       FROM waitlist_entries w JOIN people p ON p.id = w.person_id
       WHERE w.pincode IS NULL AND w.city = ?1 AND ${stillWaitsSql("w")} AND p.erased_at IS NULL
         AND ${withinReach("waitlist_entry", "w", "?2")}
       ORDER BY w.created_at, p.id`,
    )
    .bind(city, reach)
    .all<Omit<WaitingPerson, "is_lead" | "hears"> & { is_lead: number; hears: number }>();
  return results.map((row) => ({ ...row, is_lead: row.is_lead === 1, hears: row.hears === 1 }));
}
