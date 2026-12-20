// Those who gave a city and no pincode (docs/decisions/0424-a-city-with-no-pincode.md), as Served reads them, less any a
// save here has since told: the first pincode served in their city messages them, so each check that serves one says so.

import { createContext } from "react";
import type { CityWaiting } from "../api.ts";

interface Kept {
  readonly waiting: readonly CityWaiting[];
  /** Cities a save has just served a pincode in. */
  readonly told: (cities: readonly string[]) => void;
}

export const CitiesWaiting = createContext<Kept>({ waiting: [], told: () => undefined });

/** Those still waiting once these cities are served: there, the rest had not agreed to hear, and wait no more. */
export const afterTold = (waiting: readonly CityWaiting[], cities: readonly string[]): CityWaiting[] =>
  waiting.filter((each) => !cities.includes(each.city));
