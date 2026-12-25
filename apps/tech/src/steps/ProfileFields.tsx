// The hair profile's fields (./Profile.tsx): a field's choices as one group named by its title, a figure typed with
// the range it must be in.

import { sayKnown } from "../lang/index.ts";
import { Field, TextInput } from "@maneman/ui/Field";
import { ToggleButton } from "@maneman/ui/ToggleButton";
import type { Choices, FitForm, greyBox } from "@maneman/web-kit/hair-profile";
import { useId, type KeyboardEvent } from "react";
import { strong, typeLook } from "@maneman/ui/type";
import { classes } from "@maneman/ui/classes";
import shared from "./steps.module.css";
import styles from "./profile-fields.module.css";

export interface Option<T> {
  readonly id: T;
  readonly label: string;
}

/** A list's choices in the order its words are written, each code with its words. */
export function optionsOf<K extends string>(labels: Readonly<Record<K, string>>): Option<K>[] {
  return (Object.keys(labels) as K[]).map((id) => ({ id, label: labels[id] }));
}

/** A list's choice on the fit spec: what choosing one does, and whether one is the one chosen. */
export function choosing(form: FitForm, onChange: (form: FitForm) => void) {
  return {
    choose:
      <K extends keyof Choices>(key: K) =>
      (id: NonNullable<Choices[K]>) => {
        onChange({ ...form, choices: { ...form.choices, [key]: id } });
      },
    chosen:
      <K extends keyof Choices>(key: K) =>
      (id: NonNullable<Choices[K]>) =>
        form.choices[key] === id,
  };
}

const ARROWS: Readonly<Record<string, number>> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/** The arrow keys move along a field's choices, as they do along any group of radio buttons. */
function moveAlong(event: KeyboardEvent<HTMLDivElement>): void {
  const step = ARROWS[event.key];
  if (step === undefined) return;
  const chips = [...event.currentTarget.querySelectorAll("button")];
  const at = chips.findIndex((chip) => chip === document.activeElement);
  chips[(at + step + chips.length) % chips.length]?.focus();
  event.preventDefault();
}

/**
 * A field's choices under its title, one tap each. One of them, as a radio group, where a tap on the one chosen keeps
 * it, so a stray tap never clears what the last profile said; or `many`, as buttons each pressed or not. Either way the group is named by its title, so a screen reader says which "Straight".
 */
export function Chips<T extends string | number>({
  title,
  options,
  isChosen,
  onChoose,
  many = false,
}: {
  title: string;
  options: readonly Option<T>[];
  isChosen: (id: T) => boolean;
  onChoose: (id: T) => void;
  many?: boolean;
}) {
  const titleId = useId();
  return (
    <section className={shared.field} aria-labelledby={titleId}>
      <h2 className={typeLook("secondary", classes(strong, shared.fieldTitle))} id={titleId}>
        {title}
      </h2>
      <div
        className={styles.chips}
        role={many ? "group" : "radiogroup"}
        aria-labelledby={titleId}
        onKeyDown={many ? undefined : moveAlong}
      >
        {options.map((option) => {
          const on = isChosen(option.id);
          return (
            <ToggleButton
              key={option.id}
              asRadio={!many}
              filled
              pressed={on}
              onClick={() => {
                onChoose(option.id);
              }}
            >
              {sayKnown(option.label)}
            </ToggleButton>
          );
        })}
      </div>
    </section>
  );
}

/**
 * One figure, typed; the range it must be in is said beneath it only once it is outside it. `describedBy` names a line
 * about it said elsewhere, as which way the base's figures run, which a screen reader reads with it.
 */
export function Figure({
  label,
  value,
  invalid,
  hint,
  describedBy,
  own,
  onChange,
  onLeave,
}: {
  label: string;
  value: string;
  invalid: boolean;
  hint: string;
  describedBy?: string;
  /** What the box reads and how it is typed in, where it has a way of its own: the grey's. */
  own?: ReturnType<typeof greyBox>;
  onChange: (text: string) => void;
  onLeave?: () => void;
}) {
  return (
    <Field
      className={styles.figure}
      label={label}
      error={invalid ? hint : null}
      look={{ label: shared.fieldLabel, error: typeLook("body", shared.hint) }}
    >
      {(control) => (
        <TextInput
          {...control}
          aria-describedby={[describedBy, control["aria-describedby"]].filter(Boolean).join(" ") || undefined}
          className={shared.box64}
          value={value}
          inputMode="decimal"
          autoComplete="off"
          onChange={(event) => {
            onChange(event.target.value);
          }}
          onBlur={onLeave}
          {...own}
        />
      )}
    </Field>
  );
}
