// What the client's app asks of another brand's hair patch before we first service it
// (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md): whose it is, when it was fitted and when it was last
// serviced, each only where nobody has said, and once, as any of them may be left empty.

import { FITTED, servicedSql } from "./fitted.ts";

/** Which of them are left to ask. */
export interface PatchQuestions {
  readonly brand: boolean;
  readonly fitted_month: boolean;
  readonly last_service_date: boolean;
}

const LEFT = `SELECT p.brand IS NULL AS brand, p.fitted_month IS NULL AS fitted_month,
    p.last_service_date IS NULL AS last_service_date
  FROM current_patches p
  WHERE p.person_id = ?1 AND p.replaced_at IS NULL AND p.kind <> 'none' AND p.answered_at IS NULL AND NOT ${FITTED}
    AND NOT EXISTS (SELECT 1 FROM appointments a WHERE a.person_id = ?1 AND ${servicedSql("a")})`;

/** Null for nothing left to ask. */
export async function patchQuestionsFor(db: D1Database, personId: string): Promise<PatchQuestions | null> {
  const row = await db.prepare(LEFT).bind(personId).first<Record<keyof PatchQuestions, number>>();
  if (row === null) return null;
  const left = {
    brand: row.brand === 1,
    fitted_month: row.fitted_month === 1,
    last_service_date: row.last_service_date === 1,
  };
  return Object.values(left).includes(true) ? left : null;
}
