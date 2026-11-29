// The words access is decided in (./decide.ts): a level, a place, and the departments that work is done by. A place is
// national, a zone of cities, or one city. What a person may do is the roles they hold (./roles.ts).

import type { HeldRole } from "./roles.ts";

export const DEPARTMENTS = ["operations", "customer_care", "finance", "growth", "admin"] as const;
export type Department = (typeof DEPARTMENTS)[number];

/** In rising order: each level can do everything the ones before it can. */
export const LEVELS = ["view", "act", "manage"] as const;
export type Level = (typeof LEVELS)[number];

export const GEOGRAPHIES = ["national", "zone", "city"] as const;

/** Where a role is given, or where a record is. */
export type Place =
  | { readonly geography: "national" }
  | { readonly geography: "zone"; readonly name: string }
  | { readonly geography: "city"; readonly name: string };

export const NATIONAL: Place = { geography: "national" };

/** Each city's zone, by the city's name. A city in no zone is not in the map. */
export type ZoneOfCity = ReadonlyMap<string, string>;

/**
 * Who is calling. A person not on the Staff list is an inactive person, holding no role. A service token on the list
 * reads what anyone may read, nationally, and changes nothing: a leaked CI secret then refunds, waives, erases and
 * prices nothing.
 */
type Caller =
  { readonly kind: "person"; readonly active: boolean } | { readonly kind: "service"; readonly allowed: boolean };

/** What one call is judged by: whether the list is enforced, who the caller is, each city's zone, and their roles. */
export interface CallerAccess {
  readonly enforced: boolean;
  readonly caller: Caller;
  readonly zoneOf: ZoneOfCity;
  readonly roles: readonly HeldRole[];
}

/** Whether `outer` takes in all of `inner`: national takes in everything, a zone itself and its cities, a city itself. */
export function takesIn(outer: Place, inner: Place, zoneOf: ZoneOfCity): boolean {
  if (outer.geography === "national") return true;
  if (inner.geography === "national") return false;
  if (outer.geography === "city") return inner.geography === "city" && inner.name === outer.name;
  if (inner.geography === "zone") return inner.name === outer.name;
  return zoneOf.get(inner.name) === outer.name;
}

/**
 * The places a caller's work in a department reaches: everywhere, or only some cities. A record is in one city, found
 * by src/domain/clients/places.ts; a record whose city cannot be found is reached only everywhere.
 */
export type PlacesReached =
  { readonly kind: "everywhere" } | { readonly kind: "cities"; readonly cities: ReadonlySet<string> };

export const EVERYWHERE: PlacesReached = { kind: "everywhere" };
export const NOWHERE: PlacesReached = { kind: "cities", cities: new Set() };

/** The cities a zone or a city names. National names none: it reaches everywhere. */
export function citiesIn(place: Place, zoneOf: ZoneOfCity): string[] {
  if (place.geography === "national") return [];
  if (place.geography === "city") return [place.name];
  const cities: string[] = [];
  for (const [city, zone] of zoneOf) {
    if (zone === place.name) cities.push(city);
  }
  return cities;
}

/** The reach narrowed to one city asked: that city alone where it is within reach, nowhere where it is not. */
export function narrowedTo(reached: PlacesReached, city: string | undefined): PlacesReached {
  if (city === undefined) return reached;
  return reachesCity(reached, city) ? { kind: "cities", cities: new Set([city]) } : NOWHERE;
}

/** Whether a record in this city is within reach. One with no city is reached only everywhere. */
export function reachesCity(reached: PlacesReached, city: string | null): boolean {
  if (reached.kind === "everywhere") return true;
  return city !== null && reached.cities.has(city);
}

export function samePlace(one: Place, other: Place): boolean {
  if (one.geography === "national" || other.geography === "national") return one.geography === other.geography;
  return one.geography === other.geography && one.name === other.name;
}
