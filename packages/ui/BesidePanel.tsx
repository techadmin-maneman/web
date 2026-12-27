// What a picker opens beside its button or its box, over everything: a calendar, a period's days, a grid of times. It has
// the menu's frame (./Popover.tsx), grows from what opened it and goes back the same way.

import { useRef, type ReactNode, type Ref, type RefObject } from "react";
import { classes } from "./classes.ts";
import { typeLook } from "./type.ts";
import { useBeside } from "./useBeside.ts";
import { useSeenLeaving } from "./useSeenLeaving.ts";
import styles from "./beside-panel.module.css";

export function BesidePanel(props: {
  readonly id?: string | undefined;
  /** What it stands beside. */
  readonly at: RefObject<HTMLElement | null>;
  /** Its name, where it is a dialog of its own to a screen reader. */
  readonly label?: string;
  readonly inside?: Ref<HTMLDivElement>;
  readonly className?: string | undefined;
  readonly children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useBeside(true, props.at, panel);
  useSeenLeaving(panel);
  return (
    <div
      ref={panel}
      id={props.id}
      popover="manual"
      role={props.label === undefined ? undefined : "dialog"}
      aria-label={props.label}
      className={typeLook("body", classes(styles.panel, styles.picker))}
      data-ground="card"
    >
      <div ref={props.inside} className={classes(props.className)}>
        {props.children}
      </div>
    </div>
  );
}
