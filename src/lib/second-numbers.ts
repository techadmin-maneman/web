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

/** The person's numbers beside the one they sign in with, the first theirs first. */
export async function numbersBeside(db: D1Database, personId: string): Promise<string[]> {
  const { results } = await db
    .prepare("SELECT mobile_e164 FROM second_numbers WHERE person_id = ?1 ORDER BY added_at, mobile_e164")
    .bind(personId)
    .all<{ mobile_e164: string }>();
  return results.map((row) => row.mobile_e164);
}

/** The number to write whoever holds `number` under: the one they sign in with, where it is a second number of theirs. */
export const signInNumberSql = (number: string): string =>
  `COALESCE((SELECT holder.mobile_e164 FROM second_numbers second JOIN people holder ON holder.id = second.person_id
     WHERE second.mobile_e164 = ${number}), ${number})`;

/** The ID of the client's record and of each merged into it, as a list: what stays with the one that made it is read of all. */
export const recordsOfSql = (person: string): string =>
  `(SELECT record.id FROM people record WHERE record.id = ${person} OR record.merged_into = ${person})`;

/** The same, for what is kept under each record's ID outside the database. */
export async function recordsOf(db: D1Database, personId: string): Promise<string[]> {
  const { results } = await db
    .prepare(`SELECT id FROM people WHERE id IN ${recordsOfSql("?1")}`)
    .bind(personId)
    .all<{ id: string }>();
  return results.map((row) => row.id);
}

/** The record that stands for this one, in SQL: the one it was merged into, else itself. */
export const standingRecordSql = (record: string): string =>
  `(SELECT COALESCE(was.merged_into, was.id) FROM people was WHERE was.id = ${record})`;

/** The record that stands for this one, as an old link or an order at Razorpay may name it; null for nobody's. */
export const standingRecord = (db: D1Database, id: string): Promise<string | null> =>
  db
    .prepare(`SELECT ${standingRecordSql("?1")} AS id`)
    .bind(id)
    .first<string>("id");

/** Whose the call to us `h` is while it is not settled: the record its number was let go by, else the one that has it. */
export const whoCalledSql = (h: string): string =>
  `IIF(${h}.let_go_by IS NULL, ${personOfNumberSql(`${h}.mobile_e164`)}, ${standingRecordSql(`${h}.let_go_by`)})`;

/** Every number of the person `person`, as a list to look in: theirs to sign in with, and their second ones. */
export const numbersOfSql = (person: string): string =>
  `(SELECT own.mobile_e164 FROM people own WHERE own.id = ${person}
    UNION ALL SELECT second.mobile_e164 FROM second_numbers second WHERE second.person_id = ${person})`;
