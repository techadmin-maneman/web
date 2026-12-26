// Whether the last call waiting was just reviewed, which its page tells the list it goes back to.

import { useEffect, useState } from "react";

let wasLast = false;

export function wasTheLast(): void {
  wasLast = true;
}

/** True for the list opened next, and for no other after it. */
export function useWasLast(): boolean {
  const [is] = useState(() => wasLast);
  useEffect(() => {
    wasLast = false;
  }, []);
  return is;
}
