// Whoever asked us not to contact them (docs/decisions/0413-leads-for-growth.md), as staff noted, or by a STOP of their own
// while a lead (docs/decisions/0416-the-try-on-notice-tells-of-a-call.md): the one rule that everything which could ask for
// a call to them reads.

/** That staff noted the person whose ID `person` is asked so, and they have not agreed since. */
export const staffNotedSql = (
  person: string,
): string => `EXISTS (SELECT 1 FROM person_attribution noted JOIN people noter
  ON noter.id = noted.person_id WHERE noted.person_id = ${person} AND noted.lost_no_contact = 1 AND noter.contactable = 0)`;

/**
 * That the person whose ID `person` is is our client by now: a fit or a service of theirs is on the books, whatever came of
 * it, or a hair patch is paid for and being made. Their STOP is to our messages alone: they are called about what they have.
 */
export const isServedSql = (person: string): string => `(EXISTS (SELECT 1 FROM appointments served
    WHERE served.person_id = ${person} AND served.deleted_at IS NULL AND served.status <> 'cancelled'
      AND (served.type IN ('first_fit', 'service', 'replacement') OR served.one_visit IN ('booked', 'fitted')))
  OR EXISTS (SELECT 1 FROM custom_orders made
    WHERE made.person_id = ${person} AND made.paid_at IS NOT NULL AND made.refunded_at IS NULL))`;

/**
 * That the person whose ID `person` is asked us not to contact them, and has not agreed to it since, which makes them
 * contactable.
 */
export const askedNotSql = (person: string): string => `EXISTS (SELECT 1 FROM person_attribution asked JOIN people asker
  ON asker.id = asked.person_id WHERE asked.person_id = ${person} AND asker.contactable = 0 AND (asked.lost_no_contact = 1
    OR (asked.calls_stopped_at IS NOT NULL AND NOT ${isServedSql("asked.person_id")})))`;

/** That they asked so, for the JSON of a task that stays on the board all the same: it says so, and books nothing. */
export const askedNotFact = (person: string): string =>
  `'no_contact', json(iif(${askedNotSql(person)}, 'true', 'false'))`;

/** Whether the person asked so, and it stands. */
export const askedNot = async (db: D1Database, personId: string): Promise<boolean> =>
  (await db
    .prepare(`SELECT 1 WHERE ${askedNotSql("?1")}`)
    .bind(personId)
    .first()) !== null;
