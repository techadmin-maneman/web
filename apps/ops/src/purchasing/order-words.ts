// An order's lines and total, in the words the draft, the order, its receipts and the printed sheet share.

import { sizedName } from "@maneman/web-kit/figures";
import { inCurrency } from "@maneman/web-kit/money";
import { purchasing as copy } from "../content/purchasing.ts";
import type { Order, Orders } from "./types.ts";

/** A line's item by the size ordered, "Solvent (250 ml)". */
export function lineName(orders: Orders, line: Order["lines"][number]): string {
  const item = orders.consumables.find((each) => each.code === line.consumable_code);
  return item === undefined ? line.consumable_code : sizedName(item.name, { ...item, sku_size: line.sku_size });
}

/** The total, with its GST where any is charged; each amount in the currency's smallest unit. */
export const totalWords = (before: number, gst: number, currency: string): string =>
  copy.order.total(
    inCurrency(before, currency),
    gst === 0 ? null : inCurrency(gst, currency),
    inCurrency(before + gst, currency),
  );
