// The key to what a board draws: each look beside its name, or its name in the look itself, read by the same roles as
// VisitBlock so the two cannot differ.
//
//   <Legend label="Key" items={[{ key: "service", look: "service", name: "Service visit" }]} />
//
// A chart's key gives each part's tone (./chart-tone.ts) in place of a look, and its name may be a button.

import type { ReactNode } from "react";
import { chartTone, type ChartTone } from "./chart-tone.ts";
import { classes } from "./classes.ts";
import { Hatch } from "./Hatch.tsx";
import { typeLook } from "./type.ts";
import { visitLook, type VisitLook } from "./VisitBlock.tsx";
import styles from "./legend.module.css";

type Marked =
  | { readonly look: VisitLook | "drive"; readonly tone?: undefined }
  | { readonly tone: ChartTone; readonly look?: undefined };

/** A look or a chart's colour in small, for a choice or a line that names it; the drive's hatching too. */
export function LegendMark({ look, tone }: Marked) {
  if (tone !== undefined)
    return (
      <span className={classes(styles.tone, tone === "before" && styles.line, chartTone(tone))} aria-hidden="true" />
    );
  if (look === "drive")
    return (
      <span className={styles.mark}>
        <Hatch className={styles.hatch} from={0} to={100} />
      </span>
    );
  return <span className={visitLook(look, styles.mark)} aria-hidden="true" />;
}

type LegendItem = Marked & { readonly key: string; readonly name: ReactNode };

export function Legend({
  label,
  items,
  filled = false,
  children,
}: {
  readonly label: string;
  readonly items: readonly LegendItem[];
  /** Each name in its look, as the board's own blocks are; a drive keeps its mark. */
  readonly filled?: boolean;
  /** After them, such as the states a block may say: each an `li`. */
  readonly children?: ReactNode;
}) {
  return (
    <ul className={typeLook("secondary", styles.legend)} aria-label={label}>
      {items.map((item) =>
        filled && item.look !== undefined && item.look !== "drive" ? (
          <li key={item.key} className={visitLook(item.look, styles.filled)}>
            {item.name}
          </li>
        ) : (
          <li key={item.key} className={styles.item}>
            <LegendMark {...item} />
            {item.name}
          </li>
        ),
      )}
      {children}
    </ul>
  );
}
