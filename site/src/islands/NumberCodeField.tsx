// The WhatsApp code's field, beneath the number it went to (useNumberCode.ts): the shared field, on /book's paper or
// /try's ink, with what is wrong and the way to a new code beneath it.

import "./refs-as-props.ts";
import { CodeField } from "@maneman/ui/CodeField";
import { Field } from "@maneman/ui/Field";
import { TextButton } from "@maneman/ui/TextLink";
import { useEffect, useRef } from "preact/hooks";
import { numberCode as words } from "../content/site.ts";
import styles from "./NumberCodeField.module.css";

/** A page's class for what is wrong beneath the boxes. */
export interface CodeFieldClasses {
  readonly error: string | undefined;
}

export function NumberCodeField(props: {
  idPrefix: string;
  code: string;
  failure: string | null;
  onInk: boolean;
  classes: CodeFieldClasses;
  /** While the code is on its way. */
  checking: boolean;
  onInput: (code: string) => void;
  onAgain: (event: Event) => void;
  /** False where the page moves focus to the field itself, as each code is sent, rather than as the field appears. */
  focusOnShow?: boolean;
  /** Why this code was sent, read with the field as focus comes to it; none for most. */
  note?: string | null;
}) {
  const { idPrefix, onInk, failure } = props;
  const field = useRef<HTMLInputElement>(null);

  // The field appears once the code is on its way, and is where the visitor goes next.
  const focusOnShow = props.focusOnShow ?? true;
  useEffect(() => {
    if (focusOnShow) field.current?.focus();
  }, [focusOnShow]);

  return (
    <div data-ground={onInk ? "ink" : undefined}>
      <Field
        id={`${idPrefix}-code`}
        label={words.label}
        onInk={onInk}
        hint={props.note ?? undefined}
        error={failure}
        look={{ hint: props.classes.error, error: props.classes.error }}
      >
        {(control) => (
          <CodeField
            id={control.id}
            ref={field}
            className={styles.field}
            label={words.label}
            value={props.code}
            invalid={failure !== null}
            describedBy={control["aria-describedby"]}
            checking={props.checking}
            onChange={props.onInput}
          />
        )}
      </Field>
      <TextButton
        tone={onInk ? "onNavy" : "plain"}
        className={styles.again}
        onClick={(event) => {
          props.onAgain(event);
        }}
      >
        {words.again}
      </TextButton>
    </div>
  );
}
