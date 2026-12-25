// Whether something has lasted long enough to be worth showing: a wait shorter than this is over before it is seen, so
// a button or a spinner that showed it at once would only flicker.

import { useEffect, useState } from "react";

/** How long a wait lasts before it shows, in milliseconds. */
export const SHOWS_AFTER = 150;

export function useLate(on: boolean): boolean {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!on) return;
    const timer = setTimeout(() => {
      setLate(true);
    }, SHOWS_AFTER);
    return () => {
      clearTimeout(timer);
      setLate(false);
    };
  }, [on]);
  return on && late;
}
