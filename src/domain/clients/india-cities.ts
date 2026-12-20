// The cities of India as the pincode directory has them (../../policy/india-cities.ts), read from it. It holds a row a
// pincode, some twenty thousand, and D1 counts every row read, so each read here steps from one name to the next by
// the index on state and district.

import {
  citiesOf,
  cityOfDistrict,
  districtsCalled,
  ONE_CITY,
  titledPlace,
  type District,
  type IndiaCity,
} from "../../policy/india-cities.ts";
import { listCities } from "../cities/cities.ts";

/** Every city of India, by name. "NA" is the state the directory gives its delivery centres, which are in none. */
export async function indiaCities(db: D1Database): Promise<IndiaCity[]> {
  const { results } = await db
    .prepare(
      `WITH RECURSIVE districts (state, district) AS (
         SELECT * FROM (SELECT state, district FROM pincode_directory ORDER BY state, district LIMIT 1)
         UNION ALL
         SELECT next.state, next.district FROM districts JOIN pincode_directory next ON next.rowid = COALESCE(
           (SELECT after.rowid FROM pincode_directory after
            WHERE after.state = districts.state AND after.district > districts.district
            ORDER BY after.district LIMIT 1),
           (SELECT after.rowid FROM pincode_directory after
            WHERE after.state > districts.state ORDER BY after.state, after.district LIMIT 1)))
       SELECT state, district FROM districts WHERE state <> 'NA'`,
    )
    .all<District>();
  return citiesOf(results);
}

/** Those of these names that are cities of India, each with its state. */
export async function indiaCitiesNamed(db: D1Database, names: readonly string[]): Promise<IndiaCity[]> {
  if (names.length === 0) return [];
  const { results } = await db
    .prepare(
      `WITH RECURSIVE states (name) AS (
         SELECT MIN(state) FROM pincode_directory
         UNION ALL
         SELECT (SELECT MIN(after.state) FROM pincode_directory after WHERE after.state > states.name)
         FROM states WHERE states.name IS NOT NULL)
       SELECT states.name AS state, sought.value AS district FROM states CROSS JOIN json_each(?1) sought
       WHERE states.name <> 'NA' AND EXISTS (
         SELECT 1 FROM pincode_directory held WHERE held.state = states.name AND held.district = sought.value)`,
    )
    .bind(JSON.stringify([...new Set(names.flatMap(districtsCalled))]))
    .all<District>();
  const sought = new Set(names);
  return [...ONE_CITY, ...citiesOf(results)].filter((city) => sought.has(city.name));
}

/** The city a pincode is in, by the directory; null for one it does not list. */
export async function directoryCity(db: D1Database, pincode: string): Promise<string | null> {
  const found = await db
    .prepare("SELECT state, district FROM pincode_directory WHERE pincode = ?1 AND state <> 'NA'")
    .bind(pincode)
    .first<District>();
  return found === null ? null : cityOfDistrict(found);
}

/** A city as a row has it, and the state the directory gives its pincode; null for a row with none. */
interface CityFound {
  readonly city: string | null;
  readonly state: string | null;
}

/**
 * How a list says each of these cities, in their order: "Mumbai" for one of ours, "Pune, Maharashtra" for any other.
 * Only a city with no pincode's state beside it is looked up.
 */
export async function placesNamed(db: D1Database, found: readonly CityFound[]): Promise<(string | null)[]> {
  const ours = new Set((await listCities(db)).map((city) => city.name));
  const stateless = found.flatMap(({ city, state }) =>
    city !== null && state === null && !ours.has(city) ? [city] : [],
  );
  const states = new Map((await indiaCitiesNamed(db, stateless)).map((city) => [city.name, city.state]));
  return found.map(({ city, state }) => {
    if (city === null || ours.has(city)) return city;
    const its = state === null || state === "NA" ? states.get(city) : titledPlace(state);
    // A name two places share already says its state.
    return its === undefined || city.endsWith(`, ${its}`) ? city : `${city}, ${its}`;
  });
}
