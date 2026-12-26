import { begin, type Act } from "@maneman/web-kit/mid-act";
import { useLayoutEffect } from "react";

/** Says an act is under way while `on`, so the page is not loaded again, left or covered in the middle of it. */
export function useAct(act: Act, on: boolean): void {
  useLayoutEffect(() => (on ? begin(act) : undefined), [act, on]);
}
