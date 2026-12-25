// A wait with no end the screen can name: a ring turning, beside the words that say what is awaited, which a screen
// reader hears instead. One size in a button, one in an icon's place or a box, one on a page. It shows once the wait has
// lasted long enough to be seen (./useLate.ts), and under less motion it fades and comes back rather than turn.

import { classes } from "./classes.ts";
import styles from "./spinner.module.css";

export type SpinnerSize = "sm" | "md" | "lg";

export function Spinner({
  size = "lg",
  atOnce = false,
  className,
}: {
  readonly size?: SpinnerSize;
  /** The wait it stands for has already lasted long enough, as a busy button's has. */
  readonly atOnce?: boolean;
  readonly className?: string | undefined;
}) {
  return (
    <span className={classes(styles.spinner, styles[size], atOnce && styles.atOnce, className)} aria-hidden="true" />
  );
}
