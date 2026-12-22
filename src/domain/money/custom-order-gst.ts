// The GST within what a client paid for a custom order: its fit's own, as the order's line on that fit's invoice in
// Books is taxed (docs/decisions/0428-where-books-stands-and-why.md), and no payment of an order holds it.

import { STANDARD_TIER, type VisitType } from "../../config/visit-types.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { gstPercentOf, visitPriceOf, type PricedVisit } from "../booking/client-prices.ts";
import { fittedOn } from "./custom-order-invoice.ts";

interface PaidOrder {
  readonly razorpay_payment_id: string;
  readonly product: string;
  /** The fit that is done, each null until one is. */
  readonly type: VisitType | null;
  readonly tier: string | null;
  readonly window_start: string | null;
  readonly service_city: string | null;
}

/** The fit the order is sold with: the one done, on its day, or a first fit of its hair system today until then. */
function fitOf(order: PaidOrder, personId: string, today: string): PricedVisit {
  if (order.type === null || order.window_start === null) {
    return { type: "first_fit", tier: order.product, on: today, city: null, personId };
  }
  const on = indiaDate(new Date(order.window_start));
  return { type: order.type, tier: order.tier ?? STANDARD_TIER, on, city: order.service_city, personId };
}

/** The GST rate within each custom order the person paid for, by its payment's Razorpay ID; 0 where its fit has none. */
export async function customOrderGst(
  db: D1Database,
  personId: string,
  now: Date,
): Promise<ReadonlyMap<string, number>> {
  const { results } = await db
    .prepare(
      `SELECT k.razorpay_payment_id, k.product, a.type, a.tier, a.window_start, a.service_city
       FROM custom_orders k LEFT JOIN appointments a ON a.id = COALESCE(k.invoiced_fit_id,
         (SELECT f.id FROM appointments f WHERE f.person_id = k.person_id AND f.status = 'completed'
            AND f.deleted_at IS NULL AND ${fittedOn("k.id", "f.id")} ORDER BY f.window_start LIMIT 1))
       WHERE k.person_id = ?1 AND k.razorpay_payment_id IS NOT NULL`,
    )
    .bind(personId)
    .all<PaidOrder>();
  const today = indiaDate(now);
  const rates = results.map(async (order) => {
    const fit = fitOf(order, personId, today);
    const rate = await gstPercentOf(await visitPriceOf(db, fit), () => visitPriceOf(db, { ...fit, on: today }));
    return [order.razorpay_payment_id, rate] as const;
  });
  return new Map(await Promise.all(rates));
}
