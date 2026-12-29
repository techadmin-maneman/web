import { useLayoutEffect, useRef, type RefObject } from "react";

/**
 * A value a drawing is sized by, given to its styles as the property `name`: through the CSSOM, which the policy allows
 * where it refuses a style attribute. It is there before the first paint.
 */
export function useDrawnValue<T extends HTMLElement>(name: `--${string}`, value: string): RefObject<T | null> {
  const drawn = useRef<T>(null);
  useLayoutEffect(() => {
    drawn.current?.style.setProperty(name, value);
  }, [name, value]);
  return drawn;
}
