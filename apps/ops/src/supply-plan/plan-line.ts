// A line of the supply plan as the page reads it (docs/decisions/0180-supply-plan.md): where it goes or whom it is
// bought from, its figures in its unit, and what an order costs in its supplier's currency.

import type { Success } from "@maneman/web-kit/api";
import { amountOf } from "@maneman/web-kit/figures";
import { inCurrencyWhole } from "@maneman/web-kit/money";
import type { paths } from "../api-schema.ts";
import { supplyPlan as copy } from "../content/supply-plan.ts";

export type Plan = Success<paths["/api/supply-plan"]["get"]>;
export type Line = Plan["lines"][number];

/** What a decision answered: the whole plan, or the refusal. */
export type Answer =
  | { readonly ok: true; readonly body: Plan }
  | { readonly ok: false; readonly code: string; readonly fields: readonly string[] };

/** Where a transfer goes, a kit by whose it is, or the supplier an order is for: what its lines are grouped by. */
export function whereOf(line: Line): string {
  if (line.kind === "order") return line.supplier ?? copy.everyCity;
  if (line.to === null) return copy.everyCity;
  return line.to_kit ? copy.kitOf(line.to) : line.to;
}

/** A need in the item's unit, rounded up as a need is: "412 ml". */
export const needOf = (value: number, line: Line): string => amountOf(Math.ceil(value), line.unit);

export const holdsOf = (line: Line): string => amountOf(line.usable, line.unit);

interface Priced {
  readonly unit_price: number;
  readonly currency: string;
}

/** What one SKU of an order costs, before GST; null for a transfer, and where the supplier lists no price. */
export const priceOf = ({ unit_price, currency }: Line): Priced | null =>
  unit_price === null || currency === null ? null : { unit_price, currency };

/** What so many SKUs of a line cost, "Rs. 21,600"; null where no price is known. */
export function costOf(line: Line, count: number): string | null {
  const price = priceOf(line);
  return price === null ? null : inCurrencyWhole(price.unit_price * count, price.currency);
}

/** What a supplier's lines come to at the quantities proposed, those without a price left out; null where none has one. */
export function costOfAll(lines: readonly Line[]): string | null {
  let sum = 0;
  let currency: string | null = null;
  for (const line of lines) {
    const price = priceOf(line);
    if (price === null) continue;
    sum += price.unit_price * line.proposed;
    currency = price.currency;
  }
  return currency === null ? null : inCurrencyWhole(sum, currency);
}
