// How long a queued request has left before the day it falls due, as the Tasks design
// words its last column, and in red once it has run over. Every queue reads
// its due day from the API, which counts it as the Tasks board does, so the two
// can never disagree (src/policy/tasks.ts).

import { classes } from "@maneman/ui/classes";
import { waiting } from "../content.ts";
import { daysUntil } from "./due.ts";
import { typeLook } from "@maneman/ui/type";
import styles from "./left.module.css";

function wordsOf(days: number): string {
  if (days < 0) return waiting.over(-days);
  return days === 0 ? waiting.today : waiting.left(days);
}

export function Left({ due, now, beneath = false }: { due: string; now: Date; beneath?: boolean }) {
  const days = daysUntil(due, now);
  return (
    <span
      className={classes(
        days < 0 ? typeLook("body", styles.late) : typeLook("body", styles.left),
        beneath && styles.beneath,
      )}
    >
      {wordsOf(days)}
    </span>
  );
}
