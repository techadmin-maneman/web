// The figures a hold's review is drawn from (docs/decisions/0045-self-serve-booking.md), beside what is paid for it: a
// fit's two parts before any code, the whole, and the advance taken off it (docs/decisions/0432-an-advance-on-the-fit.md).
// Nothing here is charged: the hold's own amount is, and the parts, the add-ons, the code and the advance add up to it.

import { isAFitting, type VisitType } from "../../config/visit-types.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { partsOf, type PriceParts } from "../../policy/packages.ts";
import { priceOf, type Price } from "../money/price-book.ts";
import type { AddOn } from "./add-ons.ts";
import { visitPriceOf } from "./client-prices.ts";

interface HeldFigures {
  readonly type: VisitType;
  readonly tier: string;
  readonly date: string;
  readonly city: string | null;
  readonly personId: string;
  readonly oneVisit: boolean;
  readonly moveKind: "move" | "replace" | null;
  /** What is paid for it: a code and an advance off. */
  readonly price: Price;
  /** The same before the code, with none the same figure. */
  readonly beforeCode: Price;
  readonly addOns: readonly AddOn[];
  /** The advance it is net of, and when that was paid. */
  readonly advance: { readonly amount: number; readonly paidAt: string | null } | null;
}

interface HoldFigures {
  readonly list_parts: PriceParts | null;
  readonly total: number;
  readonly advance: number | null;
  readonly advance_paid_on: string | null;
}

const addOnsOf = (hold: HeldFigures): number => hold.addOns.reduce((sum, addOn) => sum + addOn.price.amount, 0);

/**
 * The whole before a code and before an advance. An advance that covers the fit leaves nothing of its price on the hold,
 * so the price is read again from the price book; null where it has none now. A late move's code came off first.
 */
async function wholeOf(db: D1Database, hold: HeldFigures): Promise<number | null> {
  const left = hold.moveKind === "replace" ? hold.price.amount : hold.beforeCode.amount;
  if (hold.advance === null || left > 0) return hold.beforeCode.amount + (hold.advance?.amount ?? 0);
  const { type, tier, date: on, city, personId } = hold;
  const listed = await visitPriceOf(db, { type, tier, on, city, personId });
  return listed === null ? null : listed.amount + addOnsOf(hold);
}

export async function holdFigures(db: D1Database, hold: HeldFigures): Promise<HoldFigures> {
  const { date: on, tier, city, advance, price } = hold;
  const isInParts = isAFitting(hold.type) && !hold.oneVisit && hold.moveKind !== "move";
  const [whole, serviceVisit] = await Promise.all([
    wholeOf(db, hold),
    isInParts ? priceOf(db, "service", { on, tier, city }) : null,
  ]);
  if (whole === null) return { list_parts: null, total: price.amount, advance: null, advance_paid_on: null };
  return {
    list_parts: isInParts ? partsOf({ ...price, amount: whole - addOnsOf(hold) }, serviceVisit) : null,
    total: Math.max(0, whole - (hold.beforeCode.amount - price.amount)),
    advance: advance?.amount ?? null,
    advance_paid_on: advance?.paidAt ? indiaDate(new Date(advance.paidAt)) : null,
  };
}
