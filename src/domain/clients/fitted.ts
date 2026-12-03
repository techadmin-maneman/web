/** Whether the client `person` names has been fitted: a first fit, or any visit after one, has been done. As SQL. */
const fittedSql = (person: string): string => `EXISTS (SELECT 1 FROM appointments a
  WHERE a.person_id = ${person} AND a.deleted_at IS NULL
  AND a.window_start IS NOT NULL AND a.window_end IS NOT NULL AND a.status = 'completed'
  AND a.type IN ('first_fit', 'service', 'replacement'))`;

/** Whether the client ?1 has been fitted. */
export const FITTED = fittedSql("?1");

/** Whether the client ?1 may refer: a consultation, or a first fit or any visit after one, has been done. */
export const REFERS = `EXISTS (SELECT 1 FROM appointments a
  WHERE a.person_id = ?1 AND a.deleted_at IS NULL
  AND a.window_start IS NOT NULL AND a.window_end IS NOT NULL AND a.status = 'completed'
  AND a.type IN ('consultation', 'first_fit', 'service', 'replacement'))`;

/**
 * Whether the client ?1 is given prices (docs/decisions/0361-prices-after-the-consultation.md): once they may refer, or,
 * in a one visit still under way, once the technician has sent the hair system chosen, whose price is then on Home.
 */
export const CONSULTED = `(${REFERS} OR EXISTS (SELECT 1 FROM fit_approvals f JOIN appointments a ON a.id = f.appointment_id
  WHERE a.person_id = ?1 AND a.deleted_at IS NULL))`;
