// What of a place's stock may be sent to a visit (docs/decisions/0451-what-to-send-or-order.md, point 5): what it holds,
// less its lots expired or recalled, and the pieces kept for a client's order or for repair.

import type { Place } from "./stock-places.ts";

/** Whether a lot, `lot` in the SQL, may no longer be used, false for no lot: expired before `today`, or recalled (docs/decisions/0187-recalls.md). */
export const isUnfit = (lot: string, today: string): string =>
  `(${lot}.recalled_at IS NOT NULL OR COALESCE(${lot}.expires_on < ${today}, 0))`;

/** Whether a unit is kept from anyone else: reserved to a client's custom order, or for repair. */
export const KEPT = "(custom_order_id IS NOT NULL OR repair_since IS NOT NULL)";

/** What a place holds of a stock code and may not send to a visit, in units: SQL, of the SQL that names each. */
export const notFree = (code: string, place: string, today: string): string =>
  `(COALESCE((SELECT SUM(held_lot.quantity) FROM stock_lots lot CROSS JOIN stock_lot_balances held_lot
       ON held_lot.lot_id = lot.id AND held_lot.place = ${place} AND held_lot.quantity > 0
       WHERE lot.consumable_code = ${code} AND ${isUnfit("lot", today)}), 0)
    + (SELECT COUNT(*) FROM stock_units unit INDEXED BY stock_units_held LEFT JOIN stock_lots lot ON lot.id = unit.lot_id
       WHERE unit.place = ${place} AND unit.consumable_code = ${code} AND unit.state = 'held' AND ${KEPT}
         AND NOT ${isUnfit("lot", today)}))`;

/**
 * What of the free stock expires on or after `?1` but before `?2`, by place and last day: each lot, less the pieces of
 * it kept from anyone else.
 */
export const freeUntil = (db: D1Database, today: string, last: string): D1PreparedStatement =>
  db
    .prepare(
      `SELECT lot.consumable_code AS code, held_lot.place, lot.expires_on AS until,
         SUM(held_lot.quantity - (SELECT COUNT(*) FROM stock_units unit INDEXED BY stock_units_by_lot
           WHERE unit.lot_id = lot.id AND unit.place = held_lot.place AND unit.state = 'held' AND ${KEPT})) AS quantity
       FROM stock_lots lot CROSS JOIN stock_lot_balances held_lot ON held_lot.lot_id = lot.id AND held_lot.quantity > 0
       WHERE lot.expires_on >= ?1 AND lot.expires_on < ?2 AND lot.recalled_at IS NULL GROUP BY 1, 2, 3`,
    )
    .bind(today, last);

export interface Free {
  readonly code: string;
  readonly place: Place;
  readonly quantity: number;
}

/** What each place may send of what it holds. */
export const freeStock = (db: D1Database, today: string): D1PreparedStatement =>
  db
    .prepare(
      `SELECT b.consumable_code AS code, b.place, MAX(0, b.quantity - ${notFree("b.consumable_code", "b.place", "?1")}) AS quantity
       FROM stock_balances b WHERE b.quantity > 0`,
    )
    .bind(today);
