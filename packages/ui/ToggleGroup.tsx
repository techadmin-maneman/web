// A few filter pills (./ToggleButton.tsx) of which one is chosen, each a radio of the group. The keys are a browser's
// own radios': one Tab stop, and the arrows, Home and End move and choose (./useRadioKeys.ts). For ways of showing the
// same thing, side by side in a track, use a ./Segmented.tsx.
//
//   <ToggleGroup label="Show"><ToggleButton pressed={all} onClick={showAll}>All</ToggleButton>...</ToggleGroup>

import type { ReactNode, RefObject } from "react";
import { InToggleGroup, useRadioKeys } from "./useRadioKeys.ts";

export function ToggleGroup({
  label,
  labelledBy,
  className,
  inert,
  ref,
  children,
}: {
  /** What the choice is, read out; or the id of the words on screen that say it. */
  readonly label?: string;
  readonly labelledBy?: string;
  /** How its pills stand on the screen. */
  readonly className?: string | undefined;
  /** While what it chooses among is on its way. */
  readonly inert?: boolean | undefined;
  readonly ref?: RefObject<HTMLDivElement | null>;
  readonly children: ReactNode;
}) {
  const keys = useRadioKeys(ref);
  return (
    <div
      {...keys}
      className={className}
      role="radiogroup"
      aria-label={label}
      aria-labelledby={labelledBy}
      inert={inert}
    >
      <InToggleGroup value={true}>{children}</InToggleGroup>
    </div>
  );
}
