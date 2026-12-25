// The box to tick and the dot to choose, which ./Field.tsx gives out as Checkbox and Radio.

import { ICONS } from "@maneman/brand/icons";
import type { InputHTMLAttributes, ReactNode } from "react";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import { typeLook } from "./type.ts";
import styles from "./field.module.css";

/**
 * A box to tick, drawn, with the browser's own box unseen over it, so a tap, the keyboard and a screen reader work as
 * they do with any. The words that name it stand beside it; with no `label`, the box stands alone, named by its
 * aria-label, as in a table's row. On the ink, its edge and its fill are the ink's.
 */
export function Checkbox({
  label,
  onInk = false,
  some = false,
  className,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "id" | "children"> & {
  readonly label?: ReactNode;
  readonly onInk?: boolean;
  /** Some of what it ticks is ticked, not all: a dash in place of the tick. */
  readonly some?: boolean;
}) {
  const showSome = (input: HTMLInputElement | null) => {
    if (input !== null) input.indeterminate = some;
  };
  const alone = label === undefined;
  const box = (
    <span className={classes(styles.tick, onInk && styles.tickOnInk, alone && styles.tickAlone, alone && className)}>
      <input {...rest} ref={showSome} className={styles.tickInput} type="checkbox" />
      <Icon className={styles.tickMark} d={some ? ICONS.minus : ICONS.tick} size="xs" />
    </span>
  );
  if (alone) return box;
  return (
    <label className={classes(styles.checkLine, className)}>
      {box}
      <span className={typeLook("body", styles.checkLabel)}>{label}</span>
    </label>
  );
}

/**
 * One of a few to choose between, with the words that name it beside it, and a line beneath them where the name needs
 * one; a `ChoiceGroup` holds the few.
 */
export function Radio({
  label,
  detail,
  className,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "id"> & {
  readonly label: ReactNode;
  readonly detail?: ReactNode;
}) {
  // The whole line is the label, as a box to tick's is: a press anywhere on it chooses.
  return (
    <label className={classes(styles.checkLine, className)}>
      <input {...rest} className={styles.check} type="radio" />
      <span className={typeLook("body", styles.checkLabel)}>
        {label}
        {detail !== undefined && <span className={typeLook("secondary", styles.checkDetail)}>{detail}</span>}
      </span>
    </label>
  );
}
