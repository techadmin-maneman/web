// What keeps a drawer open (./Drawer.tsx) while something in it is on its way: left then, by the cross or Escape, it
// would be done with nobody told, and done again. What sends says so from wherever it stands in the drawer
// (./useOneAtATime.ts), so no form has to tell its drawer.

import { createContext, useCallback, useEffect, useContext, useState } from "react";

/** Holds the drawer it is called in; what it gives back lets go. Null outside a drawer. */
export const HoldOpen = createContext<(() => () => void) | null>(null);

/** Whether anything in a drawer holds it, and what HoldOpen gives its contents. */
export function useHolds(): readonly [boolean, () => () => void] {
  const [holds, setHolds] = useState(0);
  const hold = useCallback(() => {
    setHolds((count) => count + 1);
    return () => {
      setHolds((count) => count - 1);
    };
  }, []);
  return [holds > 0, hold] as const;
}

/** Holds the drawer this is drawn in, if it is in one, for as long as `busy`. */
export function useHoldOpen(busy: boolean): void {
  const hold = useContext(HoldOpen);
  useEffect(() => (busy && hold !== null ? hold() : undefined), [busy, hold]);
}
