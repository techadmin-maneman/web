// What the Stock screen reads (docs/decisions/0087-consumables-and-stock.md, 0155-the-stock-place-tree.md): every place
// within reach, what each holds of each consumable from its balance, which is low, the lots each holds, and the
// latest movements. The movements themselves are written by src/domain/inventory/stock.ts.

import { indiaDate } from "../../lib/india-time.ts";
import { isLow, levelAt } from "../../policy/stock.ts";
import { allConsumables, isOffered, type Consumable } from "./consumables.ts";
import type { Reason } from "./stock.ts";
import { heldLots, type HeldLot } from "./stock-lots.ts";
import { allPlaces, isPlaceWithin, WAREHOUSE, type Place, type StockPlace } from "./stock-places.ts";

interface Holding {
  readonly code: string;
  readonly place: Place;
  readonly quantity: number;
  readonly low: boolean;
  /** When this place last counted it; null if never. */
  readonly countedAt: string | null;
  /** The lots it holds some of, soonest to expire first. */
  readonly lots: readonly HeldLot[];
  /** Of its pieces, those reserved to a client's custom order: never another client's (ADR 0175). */
  readonly reserved: number;
}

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

interface StockView {
  /** Every consumable offered, and any retired one a place still holds. */
  readonly consumables: readonly Consumable[];
  /** Every open place within reach down the tree, and any closed one still holding stock. */
  readonly places: readonly StockPlace[];
  readonly holdings: readonly Holding[];
  /** The latest movements, newest first. */
  readonly movements: readonly StockMovement[];
  /** The places those movements name that `places` does not hold: a kit of a technician who left, a closed room. */
  readonly otherPlaces: readonly StockPlace[];
}

/** How many of the latest movements the screen holds beneath the table, to sort and narrow there. */
const MOVEMENTS_SHOWN = 500;

type BalanceRow = {
  consumable_code: string;
  place: string;
  quantity: number;
  counted_at: string | null;
};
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

/**
 * What the places hold. `within` are the places the caller's cities reach (src/domain/inventory/stock-places.ts); null
 * reaches every one. A kit of a technician who left, or a closed stockroom, keeps its column while it holds anything,
 * so it can be counted or emptied.
 */
export async function stockView(
  db: D1Database,
  now: Date,
  within: ReadonlySet<Place> | null = null,
): Promise<StockView> {
  const today = indiaDate(now);
  const [balances, every, recent, lots, reserved, offered] = await Promise.all([
    db.prepare("SELECT consumable_code, place, quantity, counted_at FROM stock_balances").all<BalanceRow>(),
    allPlaces(db),
    db
      .prepare(
        // A service token by its label on the Staff list, as Activity names it, and a technician by name.
        `SELECT m.created_at, m.consumable_code, ${ROW_PLACE} AS place, m.quantity, m.reason, m.note,
           COALESCE((SELECT label FROM staff_service_tokens WHERE client_id = m.actor),
             (SELECT name FROM technicians WHERE id = m.actor), m.actor) AS actor
         FROM stock_movements m
         WHERE ?2 IS NULL OR ${ROW_PLACE} IN (SELECT value FROM json_each(?2))
         ORDER BY m.created_at DESC, m.rowid DESC LIMIT ?1`,
      )
      .bind(MOVEMENTS_SHOWN, within === null ? null : JSON.stringify([...within]))
      .all<MovementRow>(),
    heldLots(db),
    db
      .prepare(
        `SELECT place, consumable_code, COUNT(*) AS pieces FROM stock_units INDEXED BY stock_units_reserved
         WHERE custom_order_id IS NOT NULL AND state = 'held' GROUP BY place, consumable_code`,
      )
      .all<{ place: string; consumable_code: string; pieces: number }>(),
    allConsumables(db),
  ]);
  const held = balances.results.filter((row) => isPlaceWithin(within, row.place));
  const holding = held.filter((row) => row.quantity !== 0);
  const heldSomewhere = new Set(holding.map((row) => row.consumable_code));
  const consumables = offered.filter(
    (consumable) => isOffered(consumable, today) || heldSomewhere.has(consumable.code),
  );
  const places = every.filter(
    (place) => isPlaceWithin(within, place.id) && (place.active || holding.some((each) => each.place === place.id)),
  );

  const holdings = consumables.flatMap((consumable) =>
    places.map((place): Holding => {
      const row = held.find((each) => each.consumable_code === consumable.code && each.place === place.id);
      const quantity = row?.quantity ?? 0;
      const level = levelAt(consumable, place.kind);
      return {
        code: consumable.code,
        place: place.id,
        quantity,
        low: isOffered(consumable, today) && isLow(quantity, level),
        countedAt: row?.counted_at ?? null,
        lots: lots.filter((lot) => lot.code === consumable.code && lot.place === place.id),
        reserved:
          reserved.results.find((each) => each.consumable_code === consumable.code && each.place === place.id)
            ?.pieces ?? 0,
      };
    }),
  );

  const movements = recent.results.map((row) => ({
    at: row.created_at,
    code: row.consumable_code,
    place: row.place,
    quantity: row.quantity,
    reason: row.reason,
    by: row.actor,
    note: row.note,
  }));
  const listed = new Set(places.map((place) => place.id));
  const named = new Set(recent.results.flatMap((row) => [row.place, row.actor]));
  const otherPlaces = every.filter((place) => !listed.has(place.id) && named.has(place.id));
  return { consumables, places, holdings, movements, otherPlaces };
}
