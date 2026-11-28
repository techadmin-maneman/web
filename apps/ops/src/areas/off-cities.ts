// The cities switched off, where serving a pincode switches its city on (docs/decisions/0327-a-city-switched-off.md),
// as Served loads them, so each check that serves a pincode there says so first.

import { createContext } from "react";
import type { AreaChange, ServedPincode } from "../api.ts";

export const OffCities = createContext<ReadonlySet<string>>(new Set());

/** The cities switched off that these changes would serve a pincode in, each once. */
export function switchedOnBy(
  pincodes: readonly ServedPincode[],
  changes: readonly AreaChange[],
  off: ReadonlySet<string>,
): string[] {
  const cities = new Set<string>();
  for (const change of changes) {
    if (!change.served) continue;
    const held = pincodes.find((each) => each.pincode === change.pincode);
    if (held !== undefined && !held.served && off.has(held.city)) cities.add(held.city);
  }
  return [...cities];
}
