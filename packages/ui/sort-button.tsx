// The button in a column's head that sorts by it (./Table.tsx gives it out).

import type { ReactNode } from "react";
import styles from "./sort-button.module.css";

const ARROWS = { ascending: "↑", descending: "↓" } as const;

/**
 * A column head's name as the button that sorts by it, with the arrow of the order it sorts in. Its `th` carries
 * aria-sort, which a screen reader reads.
 */
export function SortButton({
  direction,
  onSort,
  children,
}: {
  readonly direction: "ascending" | "descending" | undefined;
  readonly onSort: () => void;
  readonly children: ReactNode;
}) {
  return (
    <button type="button" className={styles.sort} onClick={onSort}>
      {children}
      {direction !== undefined && (
        <span className={styles.arrow} aria-hidden="true">
          {ARROWS[direction]}
        </span>
      )}
    </button>
  );
}
