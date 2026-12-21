// The visit's own row as the technician adds an add-on to it, for the batch that adds it
// (../booking/add-ons-on-the-day.ts, docs/decisions/0428-add-ons.md).

/** The visit's end moved to `endsAt`, written only where that batch added the add-on, at `at`. */
export const addOnGrowsVisitStatement = (
  db: D1Database,
  added: { readonly visitId: string; readonly addOn: string; readonly at: string; readonly endsAt: string },
): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE appointments SET window_end = ?4 WHERE id = ?1 AND EXISTS (SELECT 1 FROM appointment_add_ons
         WHERE appointment_id = ?1 AND add_on = ?2 AND added_at = ?3 AND added_from = 'visit')`,
    )
    .bind(added.visitId, added.addOn, added.at, added.endsAt);
