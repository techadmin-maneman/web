// The box a table stands in where it may be wider than its panel (./Table.tsx gives it out).

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { classes } from "./classes.ts";
import { watchBox } from "./table-box.ts";
import styles from "./table-scroll.module.css";
import table from "./table.module.css";

/**
 * What a table that may be wider than its panel stands in. While it fits, its heads are held at the page's top; wider,
 * it scrolls inside its box, heads and all (./table-box.ts). The keyboard can then reach the box, so the columns past
 * the edge can be scrolled to with the arrow keys, and it is named by its panel's title (`labelledBy`).
 */
export function TableScroll({ labelledBy, children }: { readonly labelledBy: string; readonly children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  // After every draw, as its table may have come in place of another; before it is painted, so it never jumps.
  useLayoutEffect(() => (box.current === null ? undefined : watchBox(box.current)));
  return (
    // Its panel knows it by data-table, and lets it run to its foot (./panel.module.css). The columns give way by its
    // width, which no scroll bar in the box changes.
    <div className={classes(table.holder, styles.ringed)} data-table="">
      <div ref={box} className={styles.scroll} role="group" aria-labelledby={labelledBy}>
        {children}
      </div>
    </div>
  );
}
