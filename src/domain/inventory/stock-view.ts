// What the Stock screen reads (docs/decisions/0087-consumables-and-stock.md, 0155-the-stock-place-tree.md): every place
// within reach, what each holds of each consumable from its balance, which is low, the lots each holds, the latest
// movements (./stock-movements.ts) and the transfers on the way (./stock-transit.ts).

import { indiaDate } from "../../lib/india-time.ts";
import { isLow, levelAt } from "../../policy/stock.ts";
import { allConsumables, isOffered, type Consumable } from "./consumables.ts";
import { freeStock, type Free } from "./free-stock.ts";
import { heldLots, type HeldLot } from "./stock-lots.ts";
import { stockMovements, type Movements } from "./stock-movements.ts";
import { allPlaces, isPlaceWithin, type Place, type StockPlace } from "./stock-places.ts";
import { inTransit, type InTransit } from "./stock-transit.ts";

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
  /** Of what it holds, what may be sent to a visit (./free-stock.ts). */
  readonly free: number;
}

interface StockView {
  /** Every consumable offered, and any retired one a place still holds. */
  readonly consumables: readonly Consumable[];
  /** Every open place within reach down the tree, and any closed one still holding stock. */
  readonly places: readonly StockPlace[];
  readonly holdings: readonly Holding[];
  /** The latest movements, newest first. */
  readonly movements: Movements["movements"];
  /** The transfers on the way from or to a place within reach. */
  readonly transfers: readonly InTransit[];
  /**
   * The places those movements and transfers name that `places` does not hold: a kit of a technician who left, a closed
   * room, the warehouse for a city's own staff.
   */
  readonly otherPlaces: readonly StockPlace[];
}

type BalanceRow = {
  consumable_code: string;
  place: string;
  quantity: number;
  counted_at: string | null;
};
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
  const [balances, every, recent, moving, lots, reserved, free, offered] = await Promise.all([
    db.prepare("SELECT consumable_code, place, quantity, counted_at FROM stock_balances").all<BalanceRow>(),
    allPlaces(db),
    stockMovements(db, { within }),
    inTransit(db),
    heldLots(db, today),
    db
      .prepare(
        `SELECT place, consumable_code, COUNT(*) AS pieces FROM stock_units INDEXED BY stock_units_reserved
         WHERE custom_order_id IS NOT NULL AND state = 'held' GROUP BY place, consumable_code`,
      )
      .all<{ place: string; consumable_code: string; pieces: number }>(),
    freeStock(db, today).all<Free>(),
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
        free: free.results.find((each) => each.code === consumable.code && each.place === place.id)?.quantity ?? 0,
      };
    }),
  );

  const listed = new Set(places.map((place) => place.id));
  const transfers = moving.filter((each) => isPlaceWithin(within, each.from) || isPlaceWithin(within, each.to));
  const named = new Set([
    ...recent.movements.flatMap((each) => [each.place, each.by]),
    ...transfers.flatMap((each) => [each.from, each.to]),
  ]);
  const otherPlaces = every.filter((place) => !listed.has(place.id) && named.has(place.id));
  return { consumables, places, holdings, movements: recent.movements, transfers, otherPlaces };
}
