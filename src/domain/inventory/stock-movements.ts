// The movements of stock as the console reads them, newest first: the latest for the Stock screen's own read
// (./stock-view.ts), or those of a period (docs/decisions/0392-rows-deleted-together-totals-and-periods.md). They are
// written by ./stock.ts.

import { instantsOf, type Days } from "../../lib/india-time.ts";
import type { Reason } from "./stock.ts";
import { WAREHOUSE, type Place } from "./stock-places.ts";

interface StockMovement {
  readonly at: string;
  readonly code: string;
  readonly place: Place;
  readonly quantity: number;
  readonly reason: Reason;
  /** An e-mail for ops, the technician's ID for a job's use. */
  readonly by: string;
  readonly note: string | null;
}

export interface Movements {
  readonly movements: readonly StockMovement[];
  /** Whether older ones matched than are listed. */
  readonly more: boolean;
}

interface MovementsAsked extends Days {
  /** The places within reach (./stock-places.ts); null reaches every one. */
  readonly within: ReadonlySet<Place> | null;
}

/** How many movements one read lists, for the page to sort and narrow. */
export const MOVEMENTS_SHOWN = 500;

type MovementRow = {
  created_at: string;
  consumable_code: string;
  place: string;
  quantity: number;
  reason: Reason;
  actor: string;
  note: string | null;
};

/** A movement's place, as the balances name it. */
const ROW_PLACE = `COALESCE(m.place_id, m.technician_id, '${WAREHOUSE}')`;

export async function stockMovements(db: D1Database, { within, ...days }: MovementsAsked): Promise<Movements> {
  const { since, until } = instantsOf(days);
  const { results } = await db
    .prepare(
      // A service token by its label on the Staff list, as Activity names it, and a technician by name.
      `SELECT m.created_at, m.consumable_code, ${ROW_PLACE} AS place, m.quantity, m.reason, m.note,
         COALESCE((SELECT label FROM staff_service_tokens WHERE client_id = m.actor),
           (SELECT name FROM technicians WHERE id = m.actor), m.actor) AS actor
       FROM stock_movements m
       WHERE (?2 IS NULL OR ${ROW_PLACE} IN (SELECT value FROM json_each(?2)))
         AND m.created_at >= ?3 AND m.created_at < ?4
       ORDER BY m.created_at DESC, m.rowid DESC LIMIT ?1`,
    )
    .bind(
      MOVEMENTS_SHOWN + 1,
      within === null ? null : JSON.stringify([...within]),
      // Open ends as the first and last there could be, so the index by time serves both.
      since ?? "",
      until ?? "9999",
    )
    .all<MovementRow>();
  return {
    movements: results.slice(0, MOVEMENTS_SHOWN).map((row) => ({
      at: row.created_at,
      code: row.consumable_code,
      place: row.place,
      quantity: row.quantity,
      reason: row.reason,
      by: row.actor,
      note: row.note,
    })),
    more: results.length > MOVEMENTS_SHOWN,
  };
}
