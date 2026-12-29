// The key to what a board draws: each look beside its name, or its name in the look itself, read by the same roles as
// VisitBlock so the two cannot differ.
//
//   <Legend label="Key" items={[{ key: "service", look: "service", name: "Service visit" }]} />

import type { ReactNode } from "react";
import { Hatch } from "./DayTimeline.tsx";
import { typeLook } from "./type.ts";
import { visitLook, type VisitLook } from "./VisitBlock.tsx";
import styles from "./legend.module.css";

/** A look in small, for a choice or a line that names it; the drive's hatching too. */
export function LegendMark({ look }: { readonly look: VisitLook | "drive" }) {
  if (look === "drive")
    return (
      <span className={styles.mark}>
        <Hatch className={styles.hatch} from={0} to={100} />
      </span>
    );
  return <span className={visitLook(look, styles.mark)} aria-hidden="true" />;
}

interface LegendItem {
  readonly key: string;
  readonly name: string;
  readonly look: VisitLook | "drive";
}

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
      {items.map(({ key, name, look }) =>
        filled && look !== "drive" ? (
          <li key={key} className={visitLook(look, styles.filled)}>
            {name}
          </li>
        ) : (
          <li key={key} className={styles.item}>
            <LegendMark look={look} />
            {name}
          </li>
        ),
      )}
      {children}
    </ul>
  );
}
