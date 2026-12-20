// Dye on a service (docs/decisions/0428-dye.md): its minutes and its price, the service's own where they differ, else
// the usual ones (dye_minutes, and the price book's `dye`); null wherever dye is not offered.

import { priceFrom, priceInForce, type Price } from "../money/price-lookup.ts";
import { STANDARD_TIER, type VisitType } from "../../config/visit-types.ts";
import { takesDye } from "../../policy/dye.ts";

export interface Dye {
  readonly minutes: number;
  readonly price: Price;
}

/**
 * Dye on a service of this kind and tier, on a day (India's date) in a city: null for a demo, a service the table does
 * not hold, or while dye lacks minutes or a price.
 */
export async function dyeFor(
  db: D1Database,
  {
    kind,
    tier,
    on,
    city,
  }: { readonly kind: VisitType; readonly tier: string; readonly on: string; readonly city: string | null },
): Promise<Dye | null> {
  if (!takesDye(kind)) return null;
  const row = await db
    .prepare(
      `SELECT COALESCE(s.dye_minutes, (SELECT m.minutes FROM dye_minutes m)) AS minutes,
              COALESCE(${priceInForce("'dye_' || s.kind", "s.tier", "?3", "?4")},
                       ${priceInForce("'dye'", `'${STANDARD_TIER}'`, "?3", "?4")}) AS price
       FROM services s WHERE s.kind = ?1 AND s.tier = ?2`,
    )
    .bind(kind, tier, on, city)
    .first<{ minutes: number | null; price: string | null }>();
  if (row === null) return null;
  const price = priceFrom(row.price);
  return row.minutes !== null && price !== null ? { minutes: row.minutes, price } : null;
}
