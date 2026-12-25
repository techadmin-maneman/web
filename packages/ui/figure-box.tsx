// The box a figure is typed in, which ./Field.tsx gives out as NumberInput.

import { ACTION_ICONS } from "@maneman/brand/action-icons";
import { groupedTyped } from "@maneman/web-kit/figures";
import { createContext, useContext, useId, useState, type InputHTMLAttributes } from "react";
import { boxLook, lineOf, type Sized } from "./box-look.ts";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import styles from "./field.module.css";

/** What a row says its one figure counts in, which the figure's box draws: "days" (./EditableRow.tsx, ./SettingRow.tsx). */
export const BoxUnit = createContext<string | undefined>(undefined);

/**
 * A figure to type: a count, a price in rupees, a share, its digits lined up. A number box by default; a caller that
 * takes a figure as text, to keep what was typed, says type="text". It is an amount's width unless it says otherwise,
 * and wider by what stands in it: a sign before the figure or its unit after, each a label of the box, so a screen
 * reader hears it with the name and a press on it types. At rest the figure reads with India's commas, which are drawn
 * over it and never in it: what is typed is what is sent. One read and not changed has a lock at its end.
 */
export function NumberInput({
  className,
  type = "number",
  compact,
  onInk,
  width = "amount",
  before,
  unit: given,
  id: named,
  onChange,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, "width"> &
  Sized & {
    /** What the figure is in, ahead of it: "Rs.". */
    readonly before?: string;
    /** What the figure counts, after it: "days", "%". */
    readonly unit?: string | undefined;
  }) {
  const ownId = useId();
  const id = named ?? ownId;
  const unit = useContext(BoxUnit) ?? given;
  const [kept, setKept] = useState(rest.defaultValue);
  const typed = String(rest.value ?? kept ?? "");
  const read = groupedTyped(typed);
  const locked = rest.readOnly === true;
  const beside = (words: string, place: string | undefined) => (
    <label className={classes(styles.beside, place)} htmlFor={id}>
      {words}
    </label>
  );
  return (
    <span
      className={classes(
        boxLook,
        lineOf({ compact, onInk, width }),
        styles.holder,
        (before ?? unit) !== undefined && styles.holdsUnit,
        locked && styles.locked,
        className,
      )}
    >
      {before !== undefined && beside(before, styles.before)}
      <span className={styles.figureRoom}>
        <input
          {...rest}
          id={id}
          type={type}
          className={classes(styles.bare, styles.figure, read !== typed && styles.hasRead)}
          onChange={(event) => {
            setKept(event.currentTarget.value);
            onChange?.(event);
          }}
        />
        {read !== typed && (
          <span className={styles.read} aria-hidden="true">
            {read}
          </span>
        )}
      </span>
      {unit !== undefined && beside(unit, styles.unit)}
      {locked && (
        <span className={styles.endIcon}>
          <Icon d={ACTION_ICONS.lock} size="sm" />
        </span>
      )}
    </span>
  );
}
