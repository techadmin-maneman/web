// A field: its label, its control, and beneath them one line, the hint or, when
// the value is wrong, what is wrong in the hint's place. The three are tied
// together for a screen reader -- the label names the control, the line
// describes it, and the control is marked invalid while there is an error --
// so no screen has to wire ids by hand.
//
// The control is the caller's, drawn through `children`, which is given the id
// and the attributes to put on it:
//
//   <Field label={copy.reason} hint={copy.hint}>
//     {(control) => <TextArea {...control} value={reason} onChange={...} />}
//   </Field>
//
// Every box has the one look of ./field.module.css, with the edge ADR 0025,
// item 36 rules for every field; a caller's own class places it.

import {
  createContext,
  useContext,
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from "react";
import { classes } from "./classes.ts";
import { VisuallyHidden } from "./VisuallyHidden.tsx";
// The field's own styles first, then the ruled list's, so a ruled list's gap of none wins over the choices' 8 px.
import { strong, typeLook } from "./type.ts";
import { boxLook, lineOf, type BoxWidth, type Sized } from "./box-look.ts";
import { TextInput } from "./text-box.tsx";
import styles from "./field.module.css";
import list from "./choice-list.module.css";

export type { BoxWidth } from "./box-look.ts";
export { BoxUnit, NumberInput } from "./figure-box.tsx";
export { TextArea } from "./text-area.tsx";
export { TextInput } from "./text-box.tsx";
export { Checkbox, Radio } from "./ticks.tsx";

const labelLook = typeLook("secondary", styles.label);
const errorLook = typeLook("secondary", styles.error);

/** What a field gives its control. */
export interface FieldControl {
  readonly id: string;
  readonly "aria-describedby": string | undefined;
  readonly "aria-invalid": true | undefined;
}

/** The words that say a box may be left empty, at the end of its label. */
const OPTIONAL = /^(.+?)\s(\(optional\))$/s;

/** A field's label, bold, "(optional)" at its end lighter than the name it follows. */
function labelOf(label: ReactNode): { readonly look: string | undefined; readonly words: ReactNode } {
  const [, name, optional] = typeof label === "string" ? (OPTIONAL.exec(label) ?? []) : [];
  if (optional === undefined) return { look: strong, words: label };
  const words = (
    <>
      <span className={strong}>{name}</span> <span className={styles.optional}>{optional}</span>
    </>
  );
  return { look: undefined, words };
}

/** The ids of what describes a control, the hint first; none when there is nothing to say. */
function describedBy(hint: string | null, error: string | null): string | undefined {
  const ids = [hint, error].filter((id): id is string => id !== null);
  return ids.length === 0 ? undefined : ids.join(" ");
}

/** A screen's own classes for a field's words, added to its own: the apps' boards draw their labels their way. */
export interface FieldLook {
  readonly label?: string | undefined;
  /** The label's line, where something stands `beside` it. */
  readonly line?: string | undefined;
  readonly hint?: string | undefined;
  readonly error?: string | undefined;
}

/**
 * The words for a box a form's last send was refused on, by the name the API refused it by, and null for any other:
 * a form that sets it has each Field naming its `box` say that box's refusal.
 */
export const RefusedBoxes = createContext<(box: string) => string | null>(() => null);

export function Field({
  id: named,
  label,
  hint,
  error: given,
  box,
  onInk = false,
  labelHidden = false,
  beside,
  look,
  className,
  children,
}: {
  /** The control's id, where the page itself goes to it; its line's is this and "-error" or "-hint". */
  readonly id?: string;
  readonly label: ReactNode;
  readonly hint?: ReactNode;
  /** What is wrong with the value, in the hint's place and said the moment it comes; null or absent while nothing is. */
  readonly error?: ReactNode;
  /** The name the API refuses this box by, under a form that sets RefusedBoxes. */
  readonly box?: string | undefined;
  /** On the ink, as every technician app screen is: its words in the ink's own muted tone. */
  readonly onInk?: boolean;
  /** Read to a screen reader and not shown, where the board draws the box alone. */
  readonly labelHidden?: boolean;
  /** At the end of the label's line: the way back a step, the number a code went to. */
  readonly beside?: ReactNode;
  readonly look?: FieldLook;
  /** The field's place on its screen. */
  readonly className?: string | undefined;
  readonly children: (control: FieldControl) => ReactNode;
}) {
  const ownId = useId();
  const id = named ?? ownId;
  const refusedOf = useContext(RefusedBoxes);
  const error = given ?? (box === undefined ? null : refusedOf(box));
  const errorId = error === null ? null : `${id}-error`;
  const hinted = hint !== undefined && hint !== null;
  const hintId = hinted && errorId === null ? `${id}-hint` : null;
  const invalid = errorId === null ? undefined : true;
  const called = labelOf(label);
  const words = (
    <label className={classes(labelLook, called.look, look?.label)} htmlFor={id}>
      {called.words}
    </label>
  );
  return (
    <div className={classes(onInk && styles.inkWords, labelHidden && styles.holdsHidden, className)}>
      {labelHidden && <VisuallyHidden>{words}</VisuallyHidden>}
      {!labelHidden && beside === undefined && words}
      {!labelHidden && beside !== undefined && (
        <div className={classes(styles.labelLine, look?.line)}>
          {words}
          {beside}
        </div>
      )}
      {/* One part in a form's grid (./forms.module.css), where a row's boxes stand level; elsewhere no box of its own. */}
      <div className={styles.answer}>
        {children({ id, "aria-describedby": describedBy(hintId, errorId), "aria-invalid": invalid })}
        {hintId !== null && (
          <p className={classes(typeLook("secondary", styles.hint), look?.hint)} id={hintId}>
            {hint}
          </p>
        )}
        <Told look={look?.error} id={errorId} opens={!hinted}>
          {error}
        </Told>
      </div>
    </div>
  );
}

/** What is wrong, said as it comes, since it answers what was typed or pressed; with no hint in its place, the line opens. */
function Told(props: {
  readonly id: string | null;
  readonly opens: boolean;
  readonly look?: string | undefined;
  readonly children: ReactNode;
}) {
  return (
    <div className={classes(styles.told, props.opens && styles.opens)} data-told="">
      {props.id !== null && (
        <div className={styles.toldRoom}>
          <p className={classes(errorLook, props.look)} id={props.id} role="alert">
            {props.children}
          </p>
        </div>
      )}
    </div>
  );
}

/**
 * A day to pick, the whole date shown beside the picker's button; or with `month`, a month, "2026-09", typed so where the
 * browser offers no picker, in a box that fills the room it is given.
 */
export function DateInput({
  className,
  compact,
  onInk,
  width,
  month = false,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "width"> & Sized & { month?: boolean }) {
  const wide = width ?? (month ? undefined : "date");
  return (
    <input
      {...rest}
      type={month ? "month" : "date"}
      placeholder={month ? "YYYY-MM" : undefined}
      className={classes(boxLook, lineOf({ compact, onInk, width: wide }), styles.figure, className)}
    />
  );
}

/**
 * A day picked with the phone's own calendar and shown written out, as "Thu, 26 Nov": the date input lies unseen over
 * the words, so a tap opens the calendar, and the day reads as the rest of the app writes days.
 */
export function DayInput({
  shown,
  className,
  width,
  pill = false,
  onClick,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "width"> &
  Sized & { readonly shown: string; readonly pill?: boolean }) {
  return (
    <span className={classes(boxLook, lineOf({ width: width ?? "date" }), styles.day, pill && styles.pill, className)}>
      <span className={styles.dayShown} aria-hidden="true">
        {shown}
      </span>
      <input
        {...rest}
        type="date"
        className={styles.dayInput}
        onClick={(event) => {
          // Where the browser opens the calendar only from its own icon, a tap anywhere opens it.
          try {
            event.currentTarget.showPicker();
          } catch {
            // Not offered here; the phone opens its own on the tap.
          }
          onClick?.(event);
        }}
      />
    </span>
  );
}

/**
 * One of a few, with the one arrow every select in the apps draws; `pill`, a list that narrows what a page shows, drawn
 * as the redesign's filter chip.
 */
export function Select({
  className,
  compact,
  onInk,
  width,
  pill = false,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement> & Sized & { readonly pill?: boolean }) {
  return (
    <select
      {...rest}
      className={classes(boxLook, lineOf({ compact, onInk, width }), styles.select, pill && styles.pill, className)}
    />
  );
}

/**
 * How a fieldset's legend reads: a field's label, a section's title, or said to a screen reader alone where the box
 * inside already shows the name.
 */
export type LegendLook = "label" | "title" | "hidden";

function LegendOf({ look, children }: { readonly look: LegendLook; readonly children: ReactNode }) {
  if (look === "hidden") return <VisuallyHidden as="legend">{children}</VisuallyHidden>;
  const style = look === "title" ? "section" : "secondary";
  return <legend className={typeLook(style, classes(strong, styles.legend))}>{children}</legend>;
}

/** Fields that belong together under one name: a fieldset and its legend. */
export function Fieldset({
  legend,
  legendLook = "label",
  disabled,
  className,
  children,
}: {
  readonly legend: ReactNode;
  readonly legendLook?: LegendLook;
  readonly disabled?: boolean;
  readonly className?: string | undefined;
  readonly children: ReactNode;
}) {
  return (
    <fieldset className={classes(styles.group, className)} disabled={disabled}>
      <LegendOf look={legendLook}>{legend}</LegendOf>
      {children}
    </fieldset>
  );
}

/** Boxes or choices that answer one question, named by it: a fieldset and its legend, with a hint beneath. */
export function ChoiceGroup({
  legend,
  legendLook = "label",
  hint,
  error: given,
  box,
  disabled,
  ruled = false,
  inline = false,
  className,
  children,
}: {
  readonly legend: ReactNode;
  readonly legendLook?: LegendLook;
  /** Each choice a row of the tap's height over a rule, as a list of reasons is drawn. */
  readonly ruled?: boolean;
  /** The choices side by side, wrapping, where they are few and short. */
  readonly inline?: boolean;
  readonly hint?: ReactNode;
  /** What is wrong with the choice, said once it is; null or absent while nothing is. */
  readonly error?: ReactNode;
  /** The name the API refuses the choice by, under a form that sets RefusedBoxes, as a Field's `box`. */
  readonly box?: string;
  readonly disabled?: boolean;
  readonly className?: string | undefined;
  readonly children: ReactNode;
}) {
  const id = useId();
  const refusedOf = useContext(RefusedBoxes);
  const error = given ?? (box === undefined ? null : refusedOf(box));
  const hintId = hint === undefined ? null : `${id}-hint`;
  const errorId = error === null ? null : `${id}-error`;
  return (
    <fieldset
      className={classes(styles.group, className)}
      disabled={disabled}
      aria-describedby={describedBy(hintId, errorId)}
      aria-invalid={errorId === null ? undefined : true}
    >
      <LegendOf look={legendLook}>{legend}</LegendOf>
      <div className={classes(styles.choices, ruled ? list.ruled : styles.unruled, inline && styles.inline)}>
        {children}
      </div>
      {hintId !== null && (
        <p className={typeLook("secondary", styles.hint)} id={hintId}>
          {hint}
        </p>
      )}
      {errorId !== null && (
        <p className={errorLook} id={errorId} role="alert">
          {error}
        </p>
      )}
    </fieldset>
  );
}

/** A file to choose or drop, as a photograph or a supplier's invoice: the browser's own chooser, in a box to drop on. */
export function FileInput({ className, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, "type">) {
  return <input {...rest} type="file" className={classes(boxLook, styles.file, className)} />;
}

/**
 * A value along a scale, as how much of a photograph to show. `over` lays it unseen across what it moves, as the
 * site's before-and-after draws its own handle, so a drag anywhere on the picture moves it.
 */
export function RangeInput({
  over = false,
  className,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { readonly over?: boolean }) {
  return <input {...rest} type="range" className={classes(over ? styles.rangeOver : styles.range, className)} />;
}

/** A choice: its value, its name alone, and the heading it sits under, where it is one of a group. */
export type Choice = readonly [value: string, name: string, group?: string];

/**
 * A select's options: each by its name alone, never with a state added to it ("Delhi · low"), those of a group
 * beneath its own heading, after the rest: "No longer in use".
 */
export function ChoiceOptions({ choices }: { readonly choices: readonly Choice[] }) {
  const loose = choices.filter(([, , group]) => group === undefined);
  const groups = [...new Set(choices.flatMap(([, , group]) => (group === undefined ? [] : [group])))];
  return (
    <>
      {loose.map(([value, name]) => (
        <option key={value} value={value}>
          {name}
        </option>
      ))}
      {groups.map((group) => (
        <optgroup key={group} label={group}>
          {choices
            .filter(([, , each]) => each === group)
            .map(([value, name]) => (
              <option key={value} value={value}>
                {name}
              </option>
            ))}
        </optgroup>
      ))}
    </>
  );
}

/** What a form's commonest rows share: a labelled choice of a few, and a labelled box of words. */
interface RowProps {
  readonly label: ReactNode;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly hint?: ReactNode;
  /** What is wrong with the value, once it is; null or absent while nothing is. */
  readonly error?: ReactNode;
  readonly className?: string;
  readonly width?: BoxWidth;
  /** The name the API refuses this box by, under a form that sets RefusedBoxes. */
  readonly box?: string;
  readonly required?: boolean;
  readonly disabled?: boolean;
  readonly autoComplete?: string;
}

/**
 * One of a few, labelled: each choice by its value and its name. `pill`, a list that narrows what a page shows, drawn
 * as the redesign's filter chip, its name said aloud rather than written above it.
 */
export function SelectField(props: RowProps & { readonly choices: readonly Choice[]; readonly pill?: boolean }) {
  return (
    <Field
      label={props.label}
      labelHidden={props.pill === true}
      className={props.className}
      hint={props.hint}
      error={props.error}
      box={props.box}
    >
      {(control) => (
        <Select
          {...control}
          required={props.required}
          disabled={props.disabled}
          autoComplete={props.autoComplete}
          pill={props.pill === true}
          width={props.width ?? "choice"}
          value={props.value}
          onChange={(event) => {
            props.onChange(event.target.value);
          }}
        >
          <ChoiceOptions choices={props.choices} />
        </Select>
      )}
    </Field>
  );
}

/** Words to type, labelled, no longer than `maxLength`; digits alone, a pincode or whole rupees, with `numeric`. */
export function TextField(props: RowProps & { readonly maxLength: number; readonly numeric?: boolean }) {
  return (
    <Field label={props.label} className={props.className} hint={props.hint} error={props.error} box={props.box}>
      {(control) => (
        <TextInput
          {...control}
          required={props.required}
          disabled={props.disabled}
          autoComplete={props.autoComplete}
          width={props.width}
          maxLength={props.maxLength}
          inputMode={props.numeric === true ? "numeric" : undefined}
          value={props.value}
          onChange={(event) => {
            props.onChange(event.target.value);
          }}
        />
      )}
    </Field>
  );
}
