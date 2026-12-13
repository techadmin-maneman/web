// A client may write, call and book from more than the number they sign in with: two records of theirs merged leave the
// other's number theirs too (second_numbers, docs/decisions/0397-merging-two-clients.md). These say in SQL whose a
// number is, which numbers are someone's and which records, for every look-up but signing in, which reads people.mobile_e164 alone.

/** The ID of whoever's number `number` is; null for nobody's. */
export const personOfNumberSql = (number: string): string =>
  `COALESCE((SELECT holder.id FROM people holder WHERE holder.mobile_e164 = ${number}),
     (SELECT second.person_id FROM second_numbers second WHERE second.mobile_e164 = ${number}))`;

/** The ID of whoever's number this is; null for nobody's. */
export const personOfNumber = (db: D1Database, mobileE164: string): Promise<string | null> =>
  db
    .prepare(`SELECT ${personOfNumberSql("?1")} AS id`)
    .bind(mobileE164)
    .first<string>("id");

/** The number to write whoever holds `number` under: the one they sign in with, where it is a second number of theirs. */
export const signInNumberSql = (number: string): string =>
  `COALESCE((SELECT holder.mobile_e164 FROM second_numbers second JOIN people holder ON holder.id = second.person_id
     WHERE second.mobile_e164 = ${number}), ${number})`;

/** The ID of the client's record and of each merged into it, as a list: what stays with the one that made it is read of all. */
export const recordsOfSql = (person: string): string =>
  `(SELECT record.id FROM people record WHERE record.id = ${person} OR record.merged_into = ${person})`;

/** Every number of the person `person`, as a list to look in: theirs to sign in with, and their second ones. */
export const numbersOfSql = (person: string): string =>
  `(SELECT own.mobile_e164 FROM people own WHERE own.id = ${person}
    UNION ALL SELECT second.mobile_e164 FROM second_numbers second WHERE second.person_id = ${person})`;
