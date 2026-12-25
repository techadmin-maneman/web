// Over a list with rows chosen (./useRowSelection.ts): how many, what can be done to them all, and a way to let them go.
// Buttons alone, on one line: what one of them asks for, as whom to assign, is in the panel it opens (./Popover.tsx).
//
//   <SelectionBar count={3} onClear={selection.clear}>
//     <Button size="control" onClick={takeAll}>{copy.take(3)}</Button>
//   </SelectionBar>

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { Button } from "./Button.tsx";
import type { ReactNode } from "react";
import { classes } from "./classes.ts";
import { tables } from "./words.ts";
import { strong, typeLook } from "./type.ts";
import styles from "./selection-bar.module.css";

export function SelectionBar({
  count,
  inPanel = false,
  onClear,
  children,
}: {
  readonly count: number;
  /** Between a panel's tools and its table, rather than over the panel. */
  readonly inPanel?: boolean;
  readonly onClear: () => void;
  /** What can be done to every row chosen. */
  readonly children: ReactNode;
}) {
  return (
    <div className={classes(styles.bar, inPanel && styles.inPanel)} role="group" aria-label={tables.chosen(count)}>
      <span className={typeLook("body", classes(strong, styles.count))} aria-live="polite">
        {tables.chosen(count)}
      </span>
      <div className={styles.actions}>{children}</div>
      <Button variant="secondary" size="small" icon={ACTION_ICONS.x} onClick={onClear}>
        {tables.clearChosen}
      </Button>
    </div>
  );
}
