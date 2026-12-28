// How rows that change stand together (./EditableRow.tsx, ./ValueRow.tsx).
//
//   <SettingPairs label={rule.title}>{rows}</SettingPairs>

import { useContext, type ReactNode } from "react";
import { classes } from "./classes.ts";
import { InDrawer } from "./Drawer.tsx";
import styles from "./settings-layout.module.css";

/** A rule's rows: one to a line on a page; in a drawer two to a row at a desk, and one beneath another short of it. */
export function SettingPairs(props: {
  readonly label?: string;
  readonly className?: string | undefined;
  readonly children: ReactNode;
}) {
  const inDrawer = useContext(InDrawer);
  return (
    <div
      className={classes(inDrawer ? styles.inPairs : styles.toALine, props.className)}
      role={props.label === undefined ? undefined : "group"}
      aria-label={props.label}
    >
      {props.children}
    </div>
  );
}
