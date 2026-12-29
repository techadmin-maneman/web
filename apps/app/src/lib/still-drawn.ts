import { useEffect, useRef, type RefObject } from "react";

/**
 * Whether the page that asked is still the one shown, read once an answer has come: a person who has gone elsewhere
 * meanwhile is not moved, and is told in a message instead.
 */
export function useStillDrawn(): RefObject<boolean> {
  const drawn = useRef(true);
  useEffect(() => {
    drawn.current = true;
    return () => {
      drawn.current = false;
    };
  }, []);
  return drawn;
}
