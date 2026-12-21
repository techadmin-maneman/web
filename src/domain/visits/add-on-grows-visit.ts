// The visit's own row as the technician adds an add-on to it, for the batch that adds it
// (../booking/add-ons-on-the-day.ts, docs/decisions/0431-add-ons.md).

/**
 * The visit's end moved on by the add-on's minutes, from its end as it is written or from `at` where that has passed,
 * written only where that batch added the add-on, at `at`. Worked from the row itself, so two added at once both count.
 */
export const addOnGrowsVisitStatement = (
  db: D1Database,
  added: { readonly visitId: string; readonly addOn: string; readonly at: string; readonly minutes: number },
): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE appointments SET window_end = strftime('%Y-%m-%dT%H:%M:%fZ', MAX(window_end, ?3), '+' || ?4 || ' minutes')
       WHERE id = ?1 AND EXISTS (SELECT 1 FROM appointment_add_ons
         WHERE appointment_id = ?1 AND add_on = ?2 AND added_at = ?3 AND added_from = 'visit')`,
    )
    .bind(added.visitId, added.addOn, added.at, added.minutes);
