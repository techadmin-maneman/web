// The cities the public site says it comes to: each with a pincode ops serve and not switched off in Cities, in the
// console's order, and the areas served in each, A to Z (src/routes/public/served-cities.ts).

export interface ServedCities {
  readonly cities: string[];
  readonly areas: Record<string, string[]>;
}

/** A pincode's city not switched off in Cities: served and offered, or not a city of ours at all. */
const SWITCHED_ON = "COALESCE(k.served, 1) = 1 AND COALESCE(k.active, 1) = 1";

export async function servedCities(db: D1Database): Promise<ServedCities> {
  const [cities, areas] = await db.batch<{ city: string; area: string }>([
    db.prepare(
      `SELECT p.city FROM serviceable_pincodes p LEFT JOIN cities k ON k.name = p.city
       WHERE p.served = 1 AND ${SWITCHED_ON}
       GROUP BY p.city ORDER BY MIN(COALESCE(k.sort, 1000)), p.city`,
    ),
    db.prepare(
      `SELECT DISTINCT p.city, p.area FROM serviceable_pincodes p LEFT JOIN cities k ON k.name = p.city
       WHERE p.served = 1 AND ${SWITCHED_ON} ORDER BY p.city, p.area`,
    ),
  ]);
  const byCity: Record<string, string[]> = {};
  for (const row of areas?.results ?? []) (byCity[row.city] ??= []).push(row.area);
  return { cities: (cities?.results ?? []).map((row) => row.city), areas: byCity };
}
