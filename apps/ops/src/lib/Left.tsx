// How long a queued request has left before the day it falls due, as the Tasks design
// words its last column, and in red once it has run over. Every queue reads
// its due day from the API, which counts it as the Tasks board does, so the two
// can never disagree (src/policy/tasks.ts).

import { classes } from "@maneman/ui/classes";
import { waiting } from "../content.ts";
import { daysUntil } from "./due.ts";
import { typeLook } from "@maneman/ui/type";
import type { ReactNode } from "react";
import styles from "./left.module.css";

function wordsOf(days: number): string {
  if (days < 0) return waiting.over(-days);
  return days === 0 ? waiting.today : waiting.left(days);
}

/** A day gone by, or due and not met: as Left draws one run over, in the size of the words around it. */
export const Late = ({ children }: { readonly children: ReactNode }) => <span className={styles.late}>{children}</span>;

export function Left({ due, now, beneath = false }: { due: string; now: Date; beneath?: boolean }) {
  const days = daysUntil(due, now);
  return (
    <span
      className={classes(
        typeLook("body", styles.line),
        days < 0 ? styles.late : styles.left,
        beneath && styles.beneath,
      )}
    >
      {wordsOf(days)}
    </span>
  );
}
