// The cities switched off, where serving a pincode switches its city on (docs/decisions/0327-a-city-switched-off.md),
// as Served reads them, less any a save here has since switched on, so each check that serves a pincode there says so
// first, and only while it is true.

import { createContext } from "react";
import type { AreaChange, ServedPincode } from "../api.ts";

interface Kept {
  readonly off: ReadonlySet<string>;
  /** Cities a save has just switched on. */
  readonly switchedOn: (cities: readonly string[]) => void;
}

export const OffCities = createContext<Kept>({ off: new Set(), switchedOn: () => undefined });

/** The pincodes these changes would serve that are not served yet: a served one a file only re-dates is not. */
export function newlyServed(pincodes: readonly ServedPincode[], changes: readonly AreaChange[]): ServedPincode[] {
  return changes.flatMap((change) => {
    const held = pincodes.find((each) => each.pincode === change.pincode);
    return change.served && held !== undefined && !held.served ? [held] : [];
  });
}

/** The cities of the pincodes these changes would serve, each once. */
export const servedIn = (pincodes: readonly ServedPincode[], changes: readonly AreaChange[]): string[] => [
  ...new Set(newlyServed(pincodes, changes).map((each) => each.city)),
];

/** The cities switched off that these changes would serve a pincode in, each once. */
export const switchedOnBy = (
  pincodes: readonly ServedPincode[],
  changes: readonly AreaChange[],
  off: ReadonlySet<string>,
): string[] => servedIn(pincodes, changes).filter((city) => off.has(city));
