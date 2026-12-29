// Figures to compare at a glance: a line each, its name, a bar as long as its share of the largest, or of a whole the
// caller names (100 for a percentage), and the figure itself beside it, so the chart is read as well as seen. The first
// bar is the strong one. The bars grow once, as they are first seen.

import type { ReactNode } from "react";
import { typeLook } from "./type.ts";
import { useNearView } from "./useNearView.ts";
import styles from "./bar-chart.module.css";

export interface Bar {
  readonly key: string;
  readonly label: string;
  /** Null where there is no figure: no bar and no track, where nought keeps its track. */
  readonly value: number | null;
  /** The figure as the page writes it: "12", "34%", "Rs. 2,360"; NoValue where there is none. */
  readonly shown: ReactNode;
}

function Track({ share }: { readonly share: number }) {
  return (
    <span className={styles.track} aria-hidden="true">
      {share > 0 && (
        <span
          ref={(fill) => {
            // Through the CSSOM, which the policy allows where it refuses a style attribute; there before the first paint.
            fill?.style.setProperty("--local-share", `${String(share * 100)}%`);
          }}
          className={styles.fill}
        />
      )}
    </span>
  );
}

export function BarChart({
  label,
  bars,
  outOf,
}: {
  readonly label: string;
  readonly bars: readonly Bar[];
  /** What a full bar stands for; a figure past it fills the bar and no more. */
  readonly outOf?: number;
}) {
  const [chart, seen] = useNearView<HTMLElement>("0px");
  const full = outOf ?? Math.max(...bars.map((bar) => bar.value ?? 0), 0);
  return (
    <figure ref={chart} className={styles.chart} aria-label={label} data-seen={seen ? "" : undefined}>
      <ul className={styles.bars}>
        {bars.map(({ key, label: name, value, shown }) => (
          <li key={key} className={typeLook("body", styles.row)}>
            <span className={styles.label}>{name}</span>
            {value === null ? <span /> : <Track share={full <= 0 ? 0 : Math.min(Math.max(value, 0) / full, 1)} />}
            <span className={styles.value}>{shown}</span>
          </li>
        ))}
      </ul>
    </figure>
  );
}
