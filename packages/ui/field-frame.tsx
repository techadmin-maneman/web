// A field's own frame (./Field.tsx says how it is used): its label, its control and the line beneath them, in a file of
// its own so a page that draws one box, as a sign-in does, loads none of the others.

import { createContext, useContext, useId, type ReactNode } from "react";
import { classes } from "./classes.ts";
import { VisuallyHidden } from "./VisuallyHidden.tsx";
import { strong, typeLook } from "./type.ts";
import styles from "./field.module.css";

const labelLook = typeLook("secondary", styles.label);
export const errorLook = typeLook("secondary", styles.error);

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
export function describedBy(hint: string | null, error: string | null): string | undefined {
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

/** Whether the form says what is wrong itself, once for all its boxes: each shows its line, and does not say it too. */
export const SaidByForm = createContext(false);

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
  /**
   * What is wrong with the value, in the hint's place and said the moment it comes; "" marks it with no words, and null
   * or absent while nothing is.
   */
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
  const errorId = error === null || error === "" ? null : `${id}-error`;
  const hinted = hint !== undefined && hint !== null;
  const hintId = hinted && errorId === null ? `${id}-hint` : null;
  const invalid = error === null ? undefined : true;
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
  const role = useContext(SaidByForm) ? undefined : "alert";
  return (
    <div className={classes(styles.told, props.opens && styles.opens)} data-told="">
      {props.id !== null && (
        <div className={styles.toldRoom}>
          <p className={classes(errorLook, props.look)} id={props.id} role={role}>
            {props.children}
          </p>
        </div>
      )}
    </div>
  );
}
