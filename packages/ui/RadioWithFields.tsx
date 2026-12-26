// One way of a choice with boxes of its own beneath it (docs/decisions/0328-a-notice-in-its-own-wash.md): a
// technician's own week under "Their own week", a typed code under "Type a code".

import type { ReactNode } from "react";
import { classes } from "./classes.ts";
import { Radio } from "./Field.tsx";
import styles from "./field.module.css";

/**
 * Every box in view and at rest whichever way is chosen, since any can be typed in; one typed in chooses its way, as
 * its caller says on change.
 */
export function RadioWithFields({
  label,
  name,
  chosen,
  onChoose,
  className,
  children,
}: {
  readonly label: ReactNode;
  readonly name: string;
  readonly chosen: boolean;
  readonly onChoose: () => void;
  readonly className?: string | undefined;
  readonly children: ReactNode;
}) {
  return (
    <div className={classes(styles.option, className)}>
      <Radio name={name} label={label} checked={chosen} onChange={onChoose} />
      <div className={styles.optionFields}>{children}</div>
    </div>
  );
}
