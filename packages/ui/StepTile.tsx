// One step of a few side by side, in a list its page draws: its number as the page writes it, its title and its words, and
// its picture. Steps down a page are ./NumberedSteps.tsx.
//
//   <ol class="steps"><StepTile number="01" title={step.title} text={step.body} note={step.meta}>…</StepTile></ol>

import type { ReactNode } from "react";
import { classes } from "./classes.ts";
import { strong, typeLook } from "./type.ts";
import styles from "./step-tile.module.css";

export function StepTile({
  number,
  title,
  text,
  note,
  children,
}: {
  readonly number?: string;
  readonly title: string;
  readonly text: string;
  /** A quieter line beneath the words. */
  readonly note: string;
  readonly children?: ReactNode;
}) {
  return (
    <li className={styles.tile}>
      <div className={classes(styles.words, number !== undefined && styles.numbered)}>
        {number !== undefined && (
          <span className={typeLook("card", styles.number)} aria-hidden="true">
            {number}
          </span>
        )}
        <h3 className={typeLook("card", styles.title)}>{title}</h3>
        <p className={typeLook("body", styles.text)}>{text}</p>
        <p className={typeLook("secondary", styles.note)}>{note}</p>
      </div>
      {children !== undefined && <div className={styles.picture}>{children}</div>}
    </li>
  );
}
