// The hatching of a drive, on the day's board (./DayTimeline.tsx) and in its key (./Legend.tsx).

import { useId } from "react";

export interface Stretch {
  readonly from: number;
  readonly to: number;
}

/** A drive, hatched, from one percent across its box to another: before its visit, and whole in the key to it. */
export function Hatch({ className, from, to }: Stretch & { readonly className: string | undefined }) {
  const hatch = useId();
  return (
    <svg className={className} data-line="drive" aria-hidden="true" focusable="false">
      <pattern id={hatch} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="3" height="6" />
      </pattern>
      <rect x={`${String(from)}%`} width={`${String(to - from)}%`} height="100%" fill={`url(#${hatch})`} />
    </svg>
  );
}
