// One figure that matters, large under its name, a short line beneath it where there is one, the whole
// tile a link to where it is acted on, an arrow at the end of its name. A figure takes the tone of the state it counts.
//
//   <StatTile label={copy.overdue} value={4} tone="error" to="/tasks" />

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { quantity } from "@maneman/web-kit/figures";
import type { ReactElement, ReactNode } from "react";
import { Link } from "./router.tsx";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import { VisuallyHidden } from "./VisuallyHidden.tsx";
import { states } from "./words.ts";
import { typeLook } from "./type.ts";
import styles from "./stat-tile.module.css";

export type StatTone = "plain" | "attention" | "error";

export function StatTile({
  label,
  value,
  tone = "plain",
  note,
  to,
  onOpen,
  size,
  className,
}: {
  readonly label: string;
  /** The figure, or NoValue where there is none; null while it is on its way, a grey block in its room, said as loading. */
  readonly value: string | number | ReactElement | null;
  readonly tone?: StatTone;
  /** A short line beneath the figure: what it is made of, or the one to look at first. Empty, it keeps the line's room. */
  readonly note?: string | undefined;
  readonly className?: string | undefined;
} & (
  | {
      /** Where the figure is acted on; a tile without one is not a link. */
      readonly to?: string;
      readonly onOpen?: undefined;
      readonly size?: undefined;
    }
  | {
      /** Opens the list it counts, on the same page. */
      readonly onOpen: () => void;
      readonly to?: undefined;
      readonly size?: undefined;
    }
  /** In a small StatTiles, a term and its figure: it opens nothing. */
  | { readonly size: "small"; readonly to?: undefined; readonly onOpen?: undefined }
)) {
  const small = size === "small";
  const Name = small ? "dt" : "span";
  const Value = small ? "dd" : "span";
  const body = (
    <>
      <Name className={typeLook("secondary", styles.label)}>
        {label}
        {(to ?? onOpen) !== undefined && <Icon className={styles.opens} d={ACTION_ICONS.arrowRight} size="xs" />}
      </Name>
      <Value className={classes(typeLook("figure", styles.value), styles[tone])}>
        {(typeof value === "number" ? quantity(value) : value) ?? (
          <>
            <span className={styles.pending} aria-hidden="true" />
            <VisuallyHidden>{states.loading}</VisuallyHidden>
          </>
        )}
      </Value>
      {note !== undefined && (
        <span className={typeLook("secondary", styles.note)} title={note === "" ? undefined : note}>
          {note}
        </span>
      )}
    </>
  );
  if (onOpen !== undefined) {
    return (
      <button type="button" className={classes(styles.tile, styles.link, styles.button, className)} onClick={onOpen}>
        {body}
      </button>
    );
  }
  if (to === undefined) return <div className={classes(styles.tile, small && styles.small, className)}>{body}</div>;
  return (
    <Link className={classes(styles.tile, styles.link, className)} to={to}>
      {body}
    </Link>
  );
}

/**
 * A row of figures joined into one strip, as the console draws them: one edge round them all, a rule between each, as
 * many to a row as fit (`fit`); or, for four long amounts, two to a row, all four across a wide page, and one to a row
 * where two have no room (`pairs`). `small`, a record's few facts inside a panel, in a list of its own: no edge and no
 * rules, three to a row where they have the room.
 */
export function StatTiles({
  layout = "fit",
  size,
  children,
  className,
}: {
  readonly layout?: "fit" | "pairs";
  /** Its tiles are small too. */
  readonly size?: "small";
  readonly children: ReactNode;
  readonly className?: string;
}) {
  if (size === "small") {
    return (
      <div className={classes(styles.smallBox, className)} data-roomed="">
        <dl className={styles.smallRow}>{children}</dl>
      </div>
    );
  }
  return (
    <div className={classes(styles.strip, layout === "pairs" && styles.pairsBox, className)}>
      <div className={classes(styles.stripRow, layout === "pairs" && styles.pairs)}>{children}</div>
    </div>
  );
}
