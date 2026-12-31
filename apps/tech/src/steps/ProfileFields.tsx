// The hair profile's fields (./Profile.tsx): a field's choices as one group named by its title, a figure typed with
// the range it must be in.

import { sayKnown } from "../lang/index.ts";
import { Card } from "@maneman/ui/Card";
import { Field, TextInput } from "@maneman/ui/Field";
import { SectionHead } from "@maneman/ui/SectionHead";
import { ToggleButton } from "@maneman/ui/ToggleButton";
import type { Choices, FitForm, greyBox } from "@maneman/web-kit/hair-profile";
import { useId } from "react";
import { Reasons } from "../frame/Needed.tsx";
import frame from "../frame/frame.module.css";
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

interface Pills<T> {
  readonly title: string;
  readonly options: readonly Option<T>[];
  readonly isChosen: (id: T) => boolean;
  readonly onChoose: (id: T) => void;
  readonly many?: boolean;
  /** A press found none chosen where one is needed. */
  readonly isMissed?: boolean;
}

/**
 * A field's choices, one tap each. One of them, as a radio group, where a tap on the one chosen keeps it, so a stray tap
 * never clears what the last profile said; or `many`, as buttons each pressed or not. Either way the group is named by
 * its title, so a screen reader says which "Straight".
 */
function Choosing<T extends string | number>({
  titleId,
  title,
  options,
  isChosen,
  onChoose,
  many = false,
  isMissed = false,
}: Pills<T> & { readonly titleId: string }) {
  const pills = options.map((option) => (
    <ToggleButton
      key={option.id}
      pressed={isChosen(option.id)}
      onClick={() => {
        onChoose(option.id);
      }}
    >
      {sayKnown(option.label)}
    </ToggleButton>
  ));
  return many ? (
    <div className={frame.reasons} role="group" aria-labelledby={titleId}>
      {pills}
    </div>
  ) : (
    <Reasons why={title} isMissed={isMissed}>
      {pills}
    </Reasons>
  );
}

/** A field of choices in a card with others, under the label a box's field has. */
export function PillField<T extends string | number>({
  className,
  ...pills
}: Pills<T> & { readonly className?: string | undefined }) {
  const titleId = useId();
  return (
    <section className={className} aria-labelledby={titleId}>
      <h2 className={typeLook("secondary", classes(strong, shared.fieldTitle))} id={titleId}>
        {pills.title}
      </h2>
      <Choosing titleId={titleId} {...pills} />
    </section>
  );
}

/** A question in a card of its own, under the head any card has. */
export function Chips<T extends string | number>(props: Pills<T>) {
  const titleId = useId();
  return (
    <Card as="section" labelledBy={titleId}>
      <SectionHead id={titleId} title={props.title} stands="plain" className={shared.fieldTitle} />
      <Choosing titleId={titleId} {...props} />
    </Card>
  );
}

/** A line said in a card of its own. */
export const NoteCard = ({ children }: { readonly children: string }) => (
  <Card>
    <p className={typeLook("body", shared.note)}>{children}</p>
  </Card>
);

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
    <Field className={styles.figure} label={label} error={invalid ? hint : null}>
      {(control) => (
        <TextInput
          {...control}
          aria-describedby={[describedBy, control["aria-describedby"]].filter(Boolean).join(" ") || undefined}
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
