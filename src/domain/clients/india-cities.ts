// The cities of India as the pincode directory has them (../../policy/india-cities.ts), read from it.

import { citiesOf, cityOfDistrict, type District, type IndiaCity } from "../../policy/india-cities.ts";
import { listCities } from "../cities/cities.ts";

/** Every city of India, by name. "NA" is the state the directory gives its delivery centres, which are in none. */
export async function indiaCities(db: D1Database): Promise<IndiaCity[]> {
  const { results } = await db
    .prepare("SELECT DISTINCT state, district FROM pincode_directory WHERE state <> 'NA'")
    .all<District>();
  return citiesOf(results);
}

/** The city a pincode is in, by the directory; null for one it does not list. */
export async function directoryCity(db: D1Database, pincode: string): Promise<string | null> {
  const found = await db
    .prepare("SELECT state, district FROM pincode_directory WHERE pincode = ?1 AND state <> 'NA'")
    .bind(pincode)
    .first<District>();
  return found === null ? null : cityOfDistrict(found);
}

/** How a list says a city: "Mumbai" for one of ours, "Pune, Maharashtra" for any other. */
export async function placesNamed(db: D1Database): Promise<(city: string | null) => string | null> {
  const [ours, all] = await Promise.all([listCities(db), indiaCities(db)]);
  const known = new Set(ours.map((city) => city.name));
  const states = new Map(all.map((city) => [city.name, city.state]));
  return (city) => {
    const state = city === null || known.has(city) ? undefined : states.get(city);
    // A name two places share already says its state.
    return state === undefined || city?.endsWith(`, ${state}`) === true ? city : `${city ?? ""}, ${state}`;
  };
}
