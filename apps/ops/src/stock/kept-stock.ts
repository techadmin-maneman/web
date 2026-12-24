// Each item at each place that keeps it, which On hand (./OnHand.tsx) groups by item or by place and the value above it
// (./StockValue.tsx) sums. A place keeps an item it holds, one on its way there, or one with a level set for its
// kind of place; the warehouse, where stock comes in, keeps every item still offered.

import type { Loaded } from "@maneman/ui/useLoad";
import { sumOf } from "@maneman/web-kit/figures";
import type { Stock } from "../api.ts";
import { holdingOf } from "./holdings.ts";
import { isEnough, reorderAt, stateOf, type Consumable, type State } from "./stock-state.tsx";

export type Place = Stock["places"][number];

/** What one of each item's units costs us, in paise, by its code. */
export type UnitCosts = ReadonlyMap<string, number>;

/** An item at a place that keeps it. */
export interface Kept {
  readonly item: Consumable;
  readonly place: Place;
  readonly quantity: number;
  readonly reserved: number;
  readonly onItsWay: number;
  readonly state: State | null;
  /** More than the level it is low at there. */
  readonly enough: boolean;
  /** That level; null where none is set, or the item or place is no longer in use. */
  readonly level: number | null;
  /** The soonest of its lots there to expire. */
  readonly expires: string | null;
  readonly countedAt: string | null;
}

export type StockView = "item" | "place";

/** The items' read as each unit's cost; null until it is read. */
export const unitCosts = (
  loaded: Loaded<{ readonly consumables: readonly { code: string; sku_cost: number; sku_size: number }[] }>,
): UnitCosts | null =>
  loaded.state === "loaded"
    ? new Map(loaded.value.consumables.map((each) => [each.code, each.sku_cost / each.sku_size]))
    : null;

/** What is held, at cost: nothing for a place below zero. */
export const valueOf = (kept: readonly Kept[], costs: UnitCosts): number =>
  sumOf(kept, ({ item, quantity }) => Math.max(quantity, 0) * (costs.get(item.code) ?? 0));

function keptAt(stock: Stock, item: Consumable, place: Place): Kept | null {
  const holding = holdingOf(stock, item.code, place.id);
  const quantity = holding?.quantity ?? 0;
  const onItsWay = sumOf(
    stock.in_transit.filter((each) => each.consumable_code === item.code && each.to === place.id),
    (each) => each.quantity,
  );
  const offered = place.active && !item.retired;
  const level = offered ? reorderAt(stock, item, place.id) : null;
  const stocked = level !== null || (offered && place.kind === "warehouse");
  if (quantity === 0 && onItsWay === 0 && !stocked) return null;
  return {
    item,
    place,
    quantity,
    reserved: holding?.reserved ?? 0,
    onItsWay,
    state: stateOf(stock, item, place.id),
    enough: isEnough(stock, item, place.id),
    level,
    expires: holding?.lots.find((lot) => lot.expires_on !== null)?.expires_on ?? null,
    countedAt: holding?.counted_at ?? null,
  };
}

/** Every item at every place that keeps it. */
export const keptIn = (stock: Stock): readonly Kept[] =>
  stock.consumables.flatMap((item) => stock.places.flatMap((place) => keptAt(stock, item, place) ?? []));

const NEEDS: readonly State["need"][] = ["below", "out", "low"];

/** How many of these are below zero, out and low. */
export const needsOf = (kept: readonly Kept[]): readonly number[] =>
  NEEDS.map((need) => kept.filter(({ state }) => state?.need === need).length);

/** The more pressing the higher: any below zero, then by how many are out, then low. */
export const pressing = (group: { readonly kept: readonly Kept[] }): number =>
  needsOf(group.kept).reduce((sum, count) => sum * 1000 + count, 0);

/** The states these stand in, the most pressing first, and how many are in each. */
export const statesOf = (kept: readonly Kept[]): readonly { readonly state: State; readonly count: number }[] =>
  NEEDS.flatMap((need) => {
    const those = kept.flatMap(({ state }) => (state?.need === need ? [state] : []));
    return those[0] === undefined ? [] : [{ state: those[0], count: those.length }];
  });

const KINDS: readonly Place["kind"][] = ["warehouse", "hub", "stockroom", "kit"];
const inOrder = new Intl.Collator("en-IN", { numeric: true }).compare;

/** Down the tree of places: the warehouse, the hubs, the stockrooms, then the kits, each by name. */
export const placeOrder = (place: Place): string => `${String(KINDS.indexOf(place.kind))} ${place.name}`;

/** An item with the places that keep it, or a place with the items it keeps. */
export interface Group {
  readonly key: string;
  readonly item: Consumable;
  readonly place: Place;
  readonly kept: readonly Kept[];
}

/** The rows of a view, the most pressing first, and those no longer offered or in use last. */
export function groupsOf(kept: readonly Kept[], view: StockView): readonly Group[] {
  const byItem = view === "item";
  const byName = (a: Kept, b: Kept) => inOrder(a.item.name, b.item.name);
  const byPlace = (a: Kept, b: Kept) => inOrder(placeOrder(a.place), placeOrder(b.place));
  return [...Map.groupBy(kept, (each) => (byItem ? each.item.code : each.place.id))]
    .flatMap(([key, each]) => {
      const [first] = each;
      if (first === undefined) return [];
      return [{ key, item: first.item, place: first.place, kept: each.sort(byItem ? byPlace : byName) }];
    })
    .sort(
      (a, b) =>
        pressing(b) - pressing(a) ||
        (byItem
          ? Number(a.item.retired) - Number(b.item.retired) || inOrder(a.item.name, b.item.name)
          : Number(b.place.active) - Number(a.place.active) || inOrder(placeOrder(a.place), placeOrder(b.place))),
    );
}
