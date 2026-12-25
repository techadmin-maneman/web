// One figure that matters, large under its name, a short line beneath it where there is one, the whole
// tile a link to where it is acted on. A figure to act on takes the warning's tone; one to look at, the attention's.
//
//   <StatTile label={copy.overdue} value={4} tone="warning" to="/tasks" />

import { quantity } from "@maneman/web-kit/figures";
import type { ReactElement, ReactNode } from "react";
import { Link } from "./router.tsx";
import { classes } from "./classes.ts";
import { VisuallyHidden } from "./VisuallyHidden.tsx";
import { states } from "./words.ts";
import { typeLook } from "./type.ts";
import styles from "./stat-tile.module.css";

export type StatTone = "plain" | "attention" | "warning" | "error";

export function StatTile({
  label,
  value,
  tone = "plain",
  note,
  to,
  className,
}: {
  readonly label: string;
  /** The figure, or NoValue where there is none; null while it is on its way, its room kept, a dash said as loading. */
  readonly value: string | number | ReactElement | null;
  readonly tone?: StatTone;
  /** A short line beneath the figure: what it is made of, or the one to look at first. Empty, it keeps the line's room. */
  readonly note?: string | undefined;
  /** Where the figure is acted on; a tile without one is not a link. */
  readonly to?: string;
  readonly className?: string | undefined;
}) {
  const body = (
    <>
      <span className={typeLook("secondary", styles.label)}>{label}</span>
      <span className={classes(typeLook("figure", styles.value), styles[tone])}>
        {(typeof value === "number" ? quantity(value) : value) ?? (
          <>
            <span className={styles.pending} aria-hidden="true">
              —
            </span>
            <VisuallyHidden>{states.loading}</VisuallyHidden>
          </>
        )}
      </span>
      {note !== undefined && (
        <span className={typeLook("secondary", styles.note)} title={note === "" ? undefined : note}>
          {note}
        </span>
      )}
    </>
  );
  if (to === undefined) return <div className={classes(styles.tile, className)}>{body}</div>;
  return (
    <Link className={classes(styles.tile, styles.link, className)} to={to}>
      {body}
    </Link>
  );
}

/**
 * A row of figures joined into one strip, as the console draws them: one edge round them all, a rule between each, as
 * many to a row as fit (`fit`); or, for four long amounts, two to a row, all four across a wide page, and one to a row
 * where two have no room (`pairs`).
 */
export function StatTiles({
  layout = "fit",
  children,
  className,
}: {
  readonly layout?: "fit" | "pairs";
  readonly children: ReactNode;
  readonly className?: string;
}) {
  return (
    <div className={classes(styles.strip, layout === "pairs" && styles.pairsBox, className)}>
      <div className={classes(styles.stripRow, layout === "pairs" && styles.pairs)}>{children}</div>
    </div>
  );
}
