// The box to tick and the dot to choose, which ./Field.tsx gives out as Checkbox, Radio and RadioDot.

import { ICONS } from "@maneman/brand/icons";
import type { InputHTMLAttributes, ReactNode } from "react";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import { strong, typeLook } from "./type.ts";
import choice from "./choice-card.module.css";
import styles from "./ticks.module.css";

/**
 * A box to tick, drawn, with the browser's own box unseen over it, so a tap, the keyboard and a screen reader work as
 * they do with any. The words that name it stand beside it, and a press on them ticks it; with no `label`, the box
 * stands alone, named by its aria-label, as in a table's row. On the ink, its edge and its fill are the ink's.
 */
export function Checkbox({
  label,
  onInk = false,
  some = false,
  row = false,
  card = false,
  end,
  className,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "id" | "children"> & {
  readonly label?: ReactNode;
  readonly onInk?: boolean;
  /** Some of what it ticks is ticked, not all: a dash in place of the tick. */
  readonly some?: boolean;
  /** A checklist's line, over a rule, its words quieter once ticked. */
  readonly row?: boolean;
  /** A card, the whole of it ticked, as one of a few is drawn (./ChoiceCard.tsx). */
  readonly card?: boolean;
  /** What stands across from the words of a `card`, as its price does. */
  readonly end?: ReactNode;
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
  const rowLook = row ? styles.checkRow : undefined;
  const shape = card ? classes(choice.edged, styles.checkCard, strong) : rowLook;
  return (
    <label className={classes(styles.checkLine, shape, className)}>
      {box}
      <span className={typeLook("body", styles.checkLabel)}>{label}</span>
      {end !== undefined && <span className={typeLook("body", classes(strong, styles.checkEnd))}>{end}</span>}
    </label>
  );
}

/** The dot itself, unheard: in a Radio it follows the browser's own, and elsewhere it is told whether it is `chosen`. */
export function RadioDot({ chosen = false, off = false }: { readonly chosen?: boolean; readonly off?: boolean }) {
  return (
    <span className={classes(styles.radioDot, chosen && styles.dotChosen, off && styles.dotOff)} aria-hidden="true" />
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
      <span className={styles.dotRoom}>
        <input {...rest} className={styles.tickInput} type="radio" />
        <RadioDot />
      </span>
      <span className={typeLook("body", styles.checkLabel)}>
        {label}
        {detail !== undefined && <span className={typeLook("secondary", styles.checkDetail)}>{detail}</span>}
      </span>
    </label>
  );
}
