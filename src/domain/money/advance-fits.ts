// The fit an advance is taken off (docs/decisions/0432-an-advance-on-the-fit.md), set as the fit is booked.

import type { VisitType } from "../../config/visit-types.ts";
import { type AdvanceOff, KEPT_ADVANCE, lessAdvance, unusedAdvanceOf } from "./advance-links.ts";
import type { Price } from "./price-lookup.ts";

/** The kept advance taken off the fit `visitId`, which a visit booked in its place carries; null for none. */
async function advanceOnFit(db: D1Database, visitId: string): Promise<AdvanceOff | null> {
  return db
    .prepare(
      `SELECT a.id, a.amount, a.amount_ex_gst FROM advance_links a
       WHERE a.fit_id = ?1 AND EXISTS (SELECT 1 FROM payments p WHERE p.advance_link_id = a.id AND ${KEPT_ADVANCE})`,
    )
    .bind(visitId)
    .first<AdvanceOff>();
}

/** The advance a hold is priced net of: a new first fit's, the client's unused one; a late move's, its fit's. */
async function advanceOfHold(
  db: D1Database,
  personId: string,
  hold: {
    readonly type: VisitType;
    readonly oneVisit: boolean;
    readonly moves?: { readonly kind: "move" | "replace"; readonly visit: { readonly visitId: string } } | undefined;
  },
): Promise<AdvanceOff | null> {
  if (hold.moves?.kind === "replace") return advanceOnFit(db, hold.moves.visit.visitId);
  if (hold.moves !== undefined || hold.oneVisit || hold.type !== "first_fit") return null;
  return unusedAdvanceOf(db, personId);
}

/** A hold's price less the kept advance it is net of (advanceOfHold), and the advance it names. */
export async function heldNetOf(
  db: D1Database,
  personId: string,
  price: Price,
  hold: Parameters<typeof advanceOfHold>[2],
) {
  const advance = await advanceOfHold(db, personId, hold);
  return { price: lessAdvance(price, advance), advanceLinkId: advance?.id ?? null };
}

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

/**
 * For the batch that closes the visit `visitId`, after it is moved: the advance taken off it freed where the visit
 * ended not done (a no-show, or partly done), so it counts against the fit booked next and stays refundable in full.
 */
export const advanceFreedFrom = (db: D1Database, visitId: string, at: string): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE advance_links SET fit_id = NULL, updated_at = ?2
       WHERE fit_id = ?1 AND EXISTS (SELECT 1 FROM appointments WHERE id = ?1 AND status = 'terminated')`,
    )
    .bind(visitId, at);
