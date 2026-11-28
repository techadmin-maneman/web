// The cities switched off, where serving a pincode switches its city on (docs/decisions/0327-a-city-switched-off.md),
// as Served loads them, less any a save here has since switched on, so each check that serves a pincode there says so
// first, and only while it is true.

import { createContext, useCallback, useMemo, useState, type ReactNode } from "react";
import type { AreaChange, ServedPincode } from "../api.ts";

interface Kept {
  readonly off: ReadonlySet<string>;
  /** Cities a save has just switched on. */
  readonly switchedOn: (cities: readonly string[]) => void;
}

export const OffCities = createContext<Kept>({ off: new Set(), switchedOn: () => undefined });

export function OffCitiesKept({ loaded, children }: { loaded: readonly string[]; children: ReactNode }) {
  const [off, setOff] = useState<ReadonlySet<string>>(() => new Set(loaded));
  const switchedOn = useCallback((cities: readonly string[]) => {
    setOff((was) => new Set([...was].filter((city) => !cities.includes(city))));
  }, []);
  const kept = useMemo(() => ({ off, switchedOn }), [off, switchedOn]);
  return <OffCities.Provider value={kept}>{children}</OffCities.Provider>;
}

/** The cities of the pincodes these changes would serve, each once. */
export function servedIn(pincodes: readonly ServedPincode[], changes: readonly AreaChange[]): string[] {
  const cities = new Set<string>();
  for (const change of changes) {
    if (!change.served) continue;
    const held = pincodes.find((each) => each.pincode === change.pincode);
    if (held !== undefined && !held.served) cities.add(held.city);
  }
  return [...cities];
}

/** The cities switched off that these changes would serve a pincode in, each once. */
export const switchedOnBy = (
  pincodes: readonly ServedPincode[],
  changes: readonly AreaChange[],
  off: ReadonlySet<string>,
): string[] => servedIn(pincodes, changes).filter((city) => off.has(city));
