// A camera's shutter, the one round control: a white disc in a white ring, on the camera's dark. It waits, dimmed, until
// the camera has its first frame, and its ring turns while the photograph is kept.

import { classes } from "./classes.ts";
import styles from "./shutter.module.css";

export function Shutter({
  label,
  disabled = false,
  saving = false,
  onTake,
  className,
}: {
  /** What it does, for a screen reader: "Take". */
  readonly label: string;
  readonly disabled?: boolean;
  /** The photograph is being kept: another press does nothing. */
  readonly saving?: boolean;
  readonly onTake: () => void;
  readonly className?: string | undefined;
}) {
  return (
    <button
      type="button"
      className={classes(styles.shutter, className)}
      aria-label={label}
      aria-busy={saving ? true : undefined}
      disabled={disabled}
      onClick={() => {
        if (!saving) onTake();
      }}
    >
      <span className={styles.ring} />
      <span className={styles.disc} />
    </button>
  );
}
