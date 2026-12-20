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

/** Those still to hear once these cities have been told: whoever had not agreed to it. */
export const afterTold = (waiting: readonly CityWaiting[], cities: readonly string[]): CityWaiting[] =>
  waiting.map((each) =>
    cities.includes(each.city) ? { ...each, waiting: each.waiting - each.to_alert, to_alert: 0 } : each,
  );
