// What each place holds of each item, and each item's SKU, looked up by key rather than searched for: the stock
// table asks once a cell, and a list of every holding read once a cell grows with places times items.

import type { Sku } from "@maneman/web-kit/figures";
import type { Stock } from "../api.ts";

type Holding = Stock["holdings"][number];

interface Index {
  readonly holdings: ReadonlyMap<string, Holding>;
  readonly items: ReadonlyMap<string, Stock["consumables"][number]>;
}

/** Each answer's index, made the first time it is asked and let go with the answer. */
const indexes = new WeakMap<Stock, Index>();

const keyOf = (code: string, place: string) => `${code} ${place}`;

function indexOf(stock: Stock): Index {
  const known = indexes.get(stock);
  if (known !== undefined) return known;
  const index = {
    holdings: new Map(stock.holdings.map((each) => [keyOf(each.consumable_code, each.place_id), each])),
    items: new Map(stock.consumables.map((each) => [each.code, each])),
  };
  indexes.set(stock, index);
  return index;
}

/** What a place holds of an item; undefined where it has never held any. */
export const holdingOf = (stock: Stock, code: string, place: string): Holding | undefined =>
  indexOf(stock).holdings.get(keyOf(code, place));

const UNNAMED: Sku = { unit: "", sku: "", sku_size: 1 };

/** An item's unit and SKU; none for an item the answer does not name. */
export const skuOf = (stock: Stock, code: string): Sku => indexOf(stock).items.get(code) ?? UNNAMED;

/** Each answer but for its tools, made the first time it is asked and let go with the answer. */
const counted = new WeakMap<Stock, Stock>();

/** The stock but for technicians' tools, which Inventory › Tools lists each by its label. */
export function withoutTools(stock: Stock): Stock {
  const known = counted.get(stock);
  if (known !== undefined) return known;
  const tools = new Set(stock.consumables.filter((each) => each.tool).map((each) => each.code));
  const rest = {
    ...stock,
    consumables: stock.consumables.filter((each) => !each.tool),
    holdings: stock.holdings.filter((each) => !tools.has(each.consumable_code)),
  };
  counted.set(stock, rest);
  return rest;
}
