// The visit's own row as its demo becomes a service of the client's own hair patch, for the batch that changes it
// (../booking/demo-to-service.ts, docs/decisions/0425-clients-who-wear-their-own-hair-patch.md).

import { OWN_PATCH_TIER } from "../../policy/own-patch.ts";

/**
 * Written only where that batch recorded the change, at `at`. The visit keeps the demo's time on the day where the
 * service would be done before it, as at a demo begun early.
 */
export const becomesServiceStatement = (
  db: D1Database,
  changed: { readonly visitId: string; readonly at: string; readonly endsAt: string },
): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE appointments SET type = 'service', tier = ?3, window_end = MAX(window_end, ?4)
       WHERE id = ?1 AND EXISTS (SELECT 1 FROM changed_demos WHERE appointment_id = ?1 AND changed_at = ?2)`,
    )
    .bind(changed.visitId, changed.at, OWN_PATCH_TIER, changed.endsAt);
