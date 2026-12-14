// Whoever asked us not to contact them, as staff noted when they were lost (docs/decisions/0413-leads-for-growth.md): the
// one rule that everything which could ask for a call to them reads.

/**
 * That the person whose ID `person` is asked us not to contact them, and has not agreed to it since, which makes them
 * contactable.
 */
export const askedNotSql = (person: string): string => `EXISTS (SELECT 1 FROM person_attribution asked JOIN people asker
  ON asker.id = asked.person_id WHERE asked.person_id = ${person} AND asked.lost_no_contact = 1 AND asker.contactable = 0)`;

/** That they asked so, for the JSON of a task that stays on the board all the same: it says so, and books nothing. */
export const askedNotFact = (person: string): string =>
  `'no_contact', json(iif(${askedNotSql(person)}, 'true', 'false'))`;

/** Whether the person asked so, and it stands. */
export const askedNot = async (db: D1Database, personId: string): Promise<boolean> =>
  (await db
    .prepare(`SELECT 1 WHERE ${askedNotSql("?1")}`)
    .bind(personId)
    .first()) !== null;
