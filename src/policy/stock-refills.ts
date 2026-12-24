// What the button on a Low or Out row of On hand opens (docs/decisions/0451-what-to-send-or-order.md, point 11): what the
// visits booked already ask for that place, else what lifts it to one above its level, or one SKU where it has none. Each
// place is worked out alone against what the visits' moves leave: taken in turn they would use up the warehouse on paper.

import { heldBy } from "./stock-expiry.ts";
import type { Coming, PlaceAt, Standing, StockMove } from "./stock-moves.ts";
import { deliveredTo, sourcesOf, supplierOf } from "./stock-sources.ts";
import type { Worked } from "./stock-to-send.ts";
import { isLow, levelAt, type Levels } from "./stock.ts";
import { orderQuantity, upToSkus } from "./supply-plan.ts";

export interface Refill {
  readonly code: string;
  readonly place: string;
  readonly moves: readonly StockMove[];
}

/** An item, with what is on its way or on order that anyone may use. */
interface Item {
  readonly worked: Worked;
  readonly size: number;
  readonly coming: readonly Coming[];
}

const comesTo = ({ coming }: Item, place: string | undefined): boolean => coming.some((each) => each.to === place);
const waiting = ({ worked }: Item, place: string | undefined): StockMove[] =>
  worked.moves.filter((move) => move.comingId === null && move.to === place);

/** What the visits ask for has a day and who needs it; what a level asks for has neither. */
const refill = (
  item: Item,
  place: PlaceAt,
  move: Pick<StockMove, "kind" | "amount"> & Partial<StockMove>,
): StockMove => ({
  id: `level/${item.worked.code}/${place.id}/${move.kind}`,
  code: item.worked.code,
  from: null,
  supplierId: null,
  to: place.id,
  there: null,
  day: null,
  needs: [],
  leadDays: null,
  comingId: null,
  goodOn: null,
  ...move,
});

/** An order for the rest, or the one the visits ask for there; none where some is coming there already. */
function orderFor(at: Standing, item: Item, place: PlaceAt, units: number): StockMove[] {
  const to = deliveredTo(at, place);
  if (comesTo(item, to?.id)) return [];
  const asked = waiting(item, to?.id).filter((move) => move.kind === "order");
  if (asked.length > 0) return asked;
  const supplier = supplierOf(at.terms, item.worked.code);
  const skus = units / item.size;
  return [
    refill(item, place, {
      kind: "order",
      supplierId: supplier?.supplierId ?? null,
      to: to?.id ?? null,
      amount: (supplier === undefined ? skus : orderQuantity(skus, supplier.packSize, supplier.minimum)) * item.size,
      leadDays: supplier?.leadDays ?? null,
    }),
  ];
}

/** One transfer, from the first place that can spare it all, else the first that can spare any, and an order for the rest. */
function lift(at: Standing, item: Item, place: PlaceAt, units: number): StockMove[] {
  // What the warehouse lacks is ordered: stock comes in there.
  const sources = place.kind === "warehouse" ? [] : sourcesOf(at, place, place.city, place.kind === "kit");
  const has = sources
    .map((source) => ({ source, spare: item.worked.spare(source, place.city) }))
    .filter(({ spare }) => spare > 0);
  const from = has.find(({ spare }) => spare >= units) ?? has[0];
  if (from === undefined) return orderFor(at, item, place, units);
  const amount = Math.min(from.spare, units);
  const sent = refill(item, place, {
    kind: "transfer",
    from: from.source.id,
    amount,
    there: item.worked.left(from.source),
  });
  return amount === units ? [sent] : [sent, ...orderFor(at, item, place, units - amount)];
}

function refillsOf(at: Standing, item: Item, levels: Levels, heldAt: ReadonlyMap<string, number>): Refill[] {
  return at.places.flatMap((place) => {
    const held = Math.max(0, heldAt.get(place.id) ?? 0);
    const level = levelAt(levels, place.kind);
    if (!place.active || !(held === 0 || isLow(held, level))) return [];
    let moves: readonly StockMove[] = waiting(item, place.id);
    // The warehouse keeps every item; any other place, with no level for one, is not expected to hold it.
    if (moves.length === 0 && !comesTo(item, place.id) && (level !== null || place.kind === "warehouse")) {
      moves = lift(at, item, place, upToSkus(Math.max(1, (level ?? 0) + 1 - held), item.size));
    }
    return moves.length === 0 ? [] : [{ code: item.worked.code, place: place.id, moves }];
  });
}

/** What each Low or Out place is to be sent, or have ordered for it; `levels` are those of the items On hand lists. */
export function stockRefills(at: Standing, worked: readonly Worked[], levels: ReadonlyMap<string, Levels>): Refill[] {
  const held = Map.groupBy(at.held, (row) => row.code);
  const coming = Map.groupBy(
    at.coming.filter((each) => each.free > 0),
    (each) => each.code,
  );
  return worked.flatMap((each) => {
    const [own, size] = [levels.get(each.code), at.sizes.get(each.code)];
    if (own === undefined || size === undefined) return [];
    const item: Item = { worked: each, size, coming: coming.get(each.code) ?? [] };
    return refillsOf(at, item, own, heldBy(held.get(each.code) ?? []));
  });
}
