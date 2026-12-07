// One figure that matters, large in the serif under its name, a short line beneath it where there is one, the whole
// tile a link to where it is acted on. A figure to act on takes the warning's tone; one to look at, the attention's.
//
//   <StatTile label={copy.overdue} value={4} tone="warning" to="/tasks" />

import type { ReactElement, ReactNode } from "react";
import { Link } from "./router.tsx";
import { classes } from "./classes.ts";
import { VisuallyHidden } from "./VisuallyHidden.tsx";
import { states } from "./words.ts";
import styles from "./stat-tile.module.css";

export type StatTone = "plain" | "attention" | "warning";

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
      <span className={styles.label}>{label}</span>
      <span className={classes(styles.value, styles[tone])}>
        {value ?? (
          <>
            <span className={styles.pending} aria-hidden="true">
              —
            </span>
            <VisuallyHidden>{states.loading}</VisuallyHidden>
          </>
        )}
      </span>
      {note !== undefined && (
        <span className={styles.note} title={note === "" ? undefined : note}>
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
 * many to a row as fit (`fit`); two to a row where the strip has room for amounts in the lakhs, else one (`pairs`);
 * or one to a row everywhere (`stacked`), for amounts of ten lakh and more.
 */
export function StatTiles({
  layout = "fit",
  children,
  className,
}: {
  readonly layout?: "fit" | "pairs" | "stacked";
  readonly children: ReactNode;
  readonly className?: string;
}) {
  return (
    <div className={classes(styles.strip, layout === "pairs" && styles.pairsBox, className)}>
      <div className={classes(styles.stripRow, layout !== "fit" && styles[layout])}>{children}</div>
    </div>
  );
}
