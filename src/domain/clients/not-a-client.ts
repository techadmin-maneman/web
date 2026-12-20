// Someone who wrote to our number and is no client to be, a supplier or a wrong number, as Care mark them in the chat
// (docs/decisions/0396-whoever-writes-is-a-lead.md): their record and their chat stay, and no list or count of leads
// holds them. The mark is in force only while writing is all they have done: once they book, leave their number or hold
// a time, they are a lead like any other.

/** That writing to us is all the person `alias` names has done, in SQL: nothing booked, held or asked for. */
export const onlyWroteSql = (alias: string): string => `(${alias}.client_since IS NULL AND ${alias}.erased_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM leads did WHERE did.person_id = ${alias}.id AND did.source IS NOT 'whatsapp')
  AND NOT EXISTS (SELECT 1 FROM slot_holds held WHERE held.person_id = ${alias}.id AND held.state <> 'released'))`;

/** That the person `alias` names is marked not a client, in SQL. */
export const notAClientSql = (alias: string): string =>
  `(${alias}.not_client_at IS NOT NULL AND ${onlyWroteSql(alias)})`;

/** That the person `alias` names is a lead or a client we hold, in SQL: not erased, nor marked not a client. */
export const isHeldSql = (alias: string): string => `(${alias}.erased_at IS NULL AND NOT ${notAClientSql(alias)})`;

/** That the person `alias` names may be marked so, in SQL: all they did was write, and nobody has marked them. */
export const markableSql = (alias: string): string => `(${alias}.not_client_at IS NULL AND ${onlyWroteSql(alias)})`;

/** Whether the person is marked not a client. */
export async function isNotAClient(db: D1Database, personId: string): Promise<boolean> {
  const row = await db
    .prepare(`SELECT ${notAClientSql("p")} AS marked FROM people p WHERE p.id = ?1`)
    .bind(personId)
    .first<{ marked: number }>();
  return row?.marked === 1;
}

/**
 * The mark on someone who only wrote, with the lead and whoever they were given gone, for a caller's batch;
 * nothing for anyone who has done more, or is marked.
 */
export function notAClientStatements(
  db: D1Database,
  marked: { readonly personId: string; readonly by: string; readonly at: string },
): D1PreparedStatement[] {
  const isMarked = `EXISTS (SELECT 1 FROM people p WHERE p.id = ?1 AND ${notAClientSql("p")})`;
  return [
    db
      .prepare(`UPDATE people SET not_client_at = ?2, not_client_by = ?3 WHERE id = ?1 AND ${markableSql("people")}`)
      .bind(marked.personId, marked.at, marked.by),
    db.prepare(`DELETE FROM leads WHERE person_id = ?1 AND source = 'whatsapp' AND ${isMarked}`).bind(marked.personId),
    db.prepare(`DELETE FROM care_owners WHERE person_id = ?1 AND ${isMarked}`).bind(marked.personId),
    db.prepare(`DELETE FROM lead_owners WHERE person_id = ?1 AND ${isMarked}`).bind(marked.personId),
  ];
}

/** The mark taken back, for a caller's batch. */
export const aLeadAgain = (db: D1Database, personId: string): D1PreparedStatement =>
  db.prepare("UPDATE people SET not_client_at = NULL, not_client_by = NULL WHERE id = ?1").bind(personId);
