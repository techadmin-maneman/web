// A filter that is on, as a chip with the set's cross to take it off: "Client · 2c41a8f0".

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { ICONS } from "@maneman/brand/icons";
import type { ReactNode } from "react";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import styles from "./chip.module.css";
import { useGlyph } from "./icon-actions.ts";

export function Chip({
  children,
  removeLabel,
  onRemove,
  className,
}: {
  readonly children: ReactNode;
  /** The remove button's name, which says what it takes off. */
  readonly removeLabel: string;
  readonly onRemove: () => void;
  readonly className?: string | undefined;
}) {
  const cross = useGlyph(ICONS.cross, ACTION_ICONS.x);
  return (
    <span className={classes(styles.chip, className)}>
      {children}
      <button type="button" className={styles.remove} aria-label={removeLabel} onClick={onRemove}>
        <Icon d={cross} size="xs" />
      </button>
    </span>
  );
}
