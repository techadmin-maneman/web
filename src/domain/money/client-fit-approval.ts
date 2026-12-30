// A one visit's hair system as the client's app shows it while they approve it
// (docs/decisions/0358-the-fit-is-paid-before-it-starts.md): what it costs, in its parts, before their code and after,
// and the advance taken off it. What is charged is ./fit-approvals.ts.

import { indiaDate } from "../../lib/india-time.ts";
import type { PriceParts } from "../../policy/packages.ts";
import { advanceForVisit } from "./advance-links.ts";
import { codeOnVisit, priceAfterCode } from "./discount-code-uses.ts";
import { namedFitApproval, visitOf, type NamedFitApproval } from "./fit-approvals.ts";
import { fittedParts, fittedPrice } from "./fitted-price.ts";
import type { Price } from "./price-book.ts";

/** The approval as the client's app shows it: the hair system, its price, and what is left once their code is off. */
export interface ClientFitApproval extends NamedFitApproval {
  /** What the client pays, GST included, their code taken off; null while the hair system has no price that day. */
  readonly price: Price | null;
  readonly list_price: Price | null;
  /** The price in its parts: the hair system, the code off it, and the package's service visit. */
  readonly parts: PriceParts | null;
  /** The two parts before the code: with the add-ons' list prices, `list_price` to the paisa. */
  readonly list_parts: PriceParts | null;
  /** The add-ons booked with the visit, each at its own price, which `price` holds, and at its price before the code. */
  readonly add_ons: {
    readonly code: string;
    readonly name: string;
    readonly price: Price;
    readonly list_price: Price;
  }[];
  readonly code: string | null;
  /** In paise, with GST: the paid advance Approve and pay takes off `price`; null for none. */
  readonly advance: number | null;
  /** The day in India that advance was paid; null for none. */
  readonly advance_paid_on: string | null;
}

/** The client's view of the visit's approval; null while none was asked for. */
export async function clientFitApproval(db: D1Database, appointmentId: string): Promise<ClientFitApproval | null> {
  const approval = await namedFitApproval(db, appointmentId);
  if (approval === null) return null;
  const visit = await visitOf(db, appointmentId, null);
  const listed = visit === null ? null : await fittedPrice(db, { ...visit, tier: approval.product });
  const code = (await codeOnVisit(db, appointmentId))?.code ?? null;
  if (visit === null || listed === null) {
    const unpriced = { price: null, list_price: null, parts: null, list_parts: null, add_ons: [] };
    return { ...approval, ...unpriced, code, advance: null, advance_paid_on: null };
  }
  const { price } = await priceAfterCode(db, appointmentId, listed);
  const { parts, listParts, addOns } = await fittedParts(db, visit, approval.product, { listed, price });
  const add_ons = addOns.map((addOn) => ({
    code: addOn.code,
    name: addOn.name,
    price: addOn.price,
    list_price: addOn.listPrice,
  }));
  const advance = await advanceForVisit(db, visit);
  return {
    ...approval,
    price,
    list_price: listed,
    parts,
    list_parts: listParts,
    add_ons,
    code,
    advance: advance?.amount ?? null,
    advance_paid_on: advance?.paid_at ? indiaDate(new Date(advance.paid_at)) : null,
  };
}
