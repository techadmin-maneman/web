import { useEffect, useRef, type RefObject } from "react";

/** Whether the page that asked is still shown as its answer comes: a person gone elsewhere is told in a message. */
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
