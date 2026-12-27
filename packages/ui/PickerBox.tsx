// The box a day or a time is typed in (./DatePicker.tsx, ./TimePicker.tsx), what it opens said by the mark at its end;
// what cannot be read stays as typed, with why beneath.

import { keptWhole } from "@maneman/web-kit/kept-whole";
import type { ComponentProps, ReactNode } from "react";
import { widthOf, type BoxWidth } from "./box-look.ts";
import { classes } from "./classes.ts";
import { Icon } from "./Icon.tsx";
import { TextInput } from "./text-box.tsx";
import { typeLook } from "./type.ts";
import styles from "./picker-box.module.css";

/** What holds a box and the panel beside it, as wide as what it holds. */
export const pickerLook = (width: BoxWidth | undefined): string => classes(styles.whole, widthOf(width));

export function PickerBox({
  id,
  icon,
  words,
  onType,
  why,
  unread = false,
  beside = null,
  besideId,
  "aria-describedby": describedBy,
  "aria-invalid": invalid,
  ...rest
}: Omit<ComponentProps<typeof TextInput>, "id" | "icon" | "value" | "onChange" | "className" | "width"> & {
  readonly id: string;
  /** The mark at its end: a calendar or a clock. */
  readonly icon: string;
  /** As typed, or as the app writes it. */
  readonly words: string;
  readonly onType: (text: string) => void;
  /** Why the words cannot be taken; null while they can, or while nobody has asked. */
  readonly why: string | null;
  /** Whether they name no day or time, said yet or not: its form is held back (./marked.ts). */
  readonly unread?: boolean;
  /** Said in the box before its mark, by the id that describes it: how long a stretch of time is. */
  readonly beside?: ReactNode;
  readonly besideId?: string | undefined;
}) {
  const whyId = `${id}-unread`;
  return (
    <div className={styles.box}>
      <TextInput
        {...rest}
        id={id}
        type="text"
        autoComplete="off"
        className={styles.input}
        aria-describedby={classes(describedBy, besideId, why !== null && whyId) || undefined}
        data-untaken={unread ? "" : undefined}
        aria-invalid={invalid ?? (why === null ? undefined : true)}
        value={words}
        onChange={(event) => {
          onType(event.target.value);
        }}
      />
      {beside}
      <span className={styles.icon}>
        <Icon d={icon} size="sm" />
      </span>
      {why !== null && (
        <p id={whyId} role="alert" className={typeLook("secondary", styles.unread)}>
          {keptWhole(why)}
        </p>
      )}
    </div>
  );
}
