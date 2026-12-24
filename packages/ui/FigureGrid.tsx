// Figures two to a row inside a panel, each large in the serif over its name: a record's at a glance. The name is
// read before its figure, though drawn beneath it.
//
//   <FigureGrid figures={[{ label: copy.paid, value: rupees(paid) }, { label: copy.due, value: due, tone: "error" }]} />

import { classes } from "./classes.ts";
import { NoValue } from "./NoValue.tsx";
import { typeLook } from "./type.ts";
import styles from "./figure-grid.module.css";

/** Amber for a figure to look at; the error's red for one past its day. */
export type FigureTone = "plain" | "attention" | "error";

export interface Figure {
  readonly label: string;
  /** Null for a value not there to give, drawn as every gap is (./NoValue.tsx). */
  readonly value: string | null;
  readonly tone?: FigureTone;
  /** A value that is words, not a figure, as "No hair patch fitted": set at the text's size, so it keeps its line. */
  readonly words?: boolean;
}

export function FigureGrid({ figures }: { readonly figures: readonly Figure[] }) {
  return (
    <dl className={styles.grid} data-roomed="">
      {figures.map((figure) => (
        <div key={figure.label} className={styles.figure}>
          <dt className={typeLook("caption", styles.label)}>{figure.label}</dt>
          <dd
            className={classes(
              typeLook("section", styles.value),
              styles[figure.tone ?? "plain"],
              figure.words === true && typeLook("body", styles.words),
            )}
          >
            {figure.value ?? <NoValue />}
          </dd>
        </div>
      ))}
    </dl>
  );
}
