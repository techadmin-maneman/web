// The fit an advance is taken off (docs/decisions/0432-an-advance-on-the-fit.md), set as the fit is booked.

/**
 * For the batch that books a hold as the visit `visitId`, once its row is written: the advance the hold's price was
 * net of taken off that fit, and the advance of the fit it replaces carried to it.
 */
export function advanceToFit(
  db: D1Database,
  booked: { readonly holdId: string; readonly visitId: string; readonly at: string },
): D1PreparedStatement {
  return db
    .prepare(
      `UPDATE advance_links SET fit_id = (SELECT id FROM appointments WHERE id = ?1), updated_at = ?2
       WHERE EXISTS (SELECT 1 FROM appointments WHERE id = ?1)
         AND ((id = (SELECT advance_link_id FROM slot_holds WHERE id = ?3) AND fit_id IS NULL)
           OR fit_id = (SELECT moves_appointment_id FROM slot_holds WHERE id = ?3 AND move_kind = 'replace'))`,
    )
    .bind(booked.visitId, booked.at, booked.holdId);
}
