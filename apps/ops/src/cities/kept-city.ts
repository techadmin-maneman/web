// The cities as a city's change leaves them, before they are read again: the next change sends the city whole.

import type { Success } from "@maneman/web-kit/api";
import type { paths } from "../api-schema.ts";
import type { Cities } from "./types.ts";

export type KeptCity = Success<paths["/api/cities/{name}"]["patch"]>["city"];

/** Its own rules and prices stand by its name in lists of their own, and go with it to a new one, as the API moves them. */
export function withCity(cities: Cities, was: string, city: KeptCity): Cities {
  const named = <Row extends { readonly city: string }>(rows: readonly Row[]): Row[] =>
    rows.map((row) => (row.city === was ? { ...row, city: city.name } : row));
  return {
    ...cities,
    cities: cities.cities.map((each) => (each.name === was ? { ...each, ...city } : each)),
    rules: named(cities.rules),
    prices: named(cities.prices),
  };
}
