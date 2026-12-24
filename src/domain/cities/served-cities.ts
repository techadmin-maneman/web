// The cities the public site says it comes to: each with a pincode ops serve and not switched off in Cities, in the
// console's order, and the areas served in each, A to Z (src/routes/public/served-cities.ts).

export interface ServedCities {
  readonly cities: string[];
  /** Each city's served neighbourhoods, or a pincode's area name where it has none, each once, A to Z (ADR 0347). */
  readonly areas: Record<string, string[]>;
  /** Each of those names with its pincode, which /book matches a typed name to; a name under two pincodes is twice. */
  readonly places: { name: string; pincode: string }[];
}

/** A pincode's city not switched off in Cities: served and offered, or not a city of ours at all. */
const SWITCHED_ON = "COALESCE(k.served, 1) = 1 AND COALESCE(k.active, 1) = 1";

/** The pincodes served in each city. */
export async function servedPincodes(db: D1Database): Promise<Record<string, string[]>> {
  const { results } = await db
    .prepare(
      `SELECT p.city, p.pincode FROM serviceable_pincodes p LEFT JOIN cities k ON k.name = p.city
       WHERE p.served = 1 AND ${SWITCHED_ON} ORDER BY p.city, p.pincode`,
    )
    .all<{ city: string; pincode: string }>();
  const byCity: Record<string, string[]> = {};
  for (const { city, pincode } of results) (byCity[city] ??= []).push(pincode);
  return byCity;
}

export async function servedCities(db: D1Database): Promise<ServedCities> {
  const [cities, served] = await db.batch<{ city: string; pincode: string; area: string; neighbourhoods: string }>([
    db.prepare(
      `SELECT p.city FROM serviceable_pincodes p LEFT JOIN cities k ON k.name = p.city
       WHERE p.served = 1 AND ${SWITCHED_ON}
       GROUP BY p.city ORDER BY MIN(COALESCE(k.sort, 1000)), p.city`,
    ),
    db.prepare(
      `SELECT p.city, p.pincode, p.area, p.neighbourhoods FROM serviceable_pincodes p LEFT JOIN cities k ON k.name = p.city
       WHERE p.served = 1 AND ${SWITCHED_ON} ORDER BY p.city, p.pincode`,
    ),
  ]);
  // A pincode's neighbourhoods where ops gave some, its area name where they gave none.
  const places = (served?.results ?? []).flatMap((row) => {
    const names = JSON.parse(row.neighbourhoods) as string[];
    return (names.length > 0 ? names : [row.area]).map((name) => ({ city: row.city, name, pincode: row.pincode }));
  });
  const byCity: Record<string, string[]> = {};
  for (const place of places) {
    const names = (byCity[place.city] ??= []);
    if (!names.includes(place.name)) names.push(place.name);
  }
  for (const names of Object.values(byCity)) names.sort((one, other) => one.localeCompare(other));
  return {
    cities: (cities?.results ?? []).map((row) => row.city),
    areas: byCity,
    places: places.map(({ name, pincode }) => ({ name, pincode })),
  };
}
