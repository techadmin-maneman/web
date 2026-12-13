// What purchase orders and claims come to (./PurchasingScreen.tsx, ./Claims.tsx): suppliers are paid in their own
// currencies, so each currency has its own sum; and what was cancelled or refused comes to nothing, so it is left out
// and the total's name says so, unless it is all there is to add up
// (docs/decisions/0392-rows-deleted-together-totals-and-periods.md).

import { inCurrency } from "@maneman/web-kit/money";

/** An amount in its currency's smallest unit. */
interface Amount {
  readonly amount: number;
  readonly currency: string;
}

/** "Rs. 1,20,000 + USD 450.00": a sum for each currency, rupees first, each kept on one line. */
export function inEachCurrency(amounts: readonly Amount[]): string {
  const sums = new Map<string, number>();
  for (const { amount, currency } of amounts) sums.set(currency, (sums.get(currency) ?? 0) + amount);
  return [...sums]
    .sort(([a], [b]) => Number(b === "INR") - Number(a === "INR") || a.localeCompare(b))
    .map(([currency, sum]) => inCurrency(sum, currency).replaceAll(" ", "\u00a0"))
    .join(" + ");
}

/** The rows a total adds up: those that stand, or every one where none does. */
export function standingOnes<Row>(rows: readonly Row[], stands: (row: Row) => boolean): readonly Row[] {
  const standing = rows.filter(stands);
  return standing.length === 0 ? rows : standing;
}

/** Whether a total leaves some of the rows out, which its name then says. */
export const leavesSomeOut = <Row>(rows: readonly Row[], stands: (row: Row) => boolean): boolean =>
  standingOnes(rows, stands).length < rows.length;
