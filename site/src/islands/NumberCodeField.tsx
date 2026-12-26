// The WhatsApp code's field, beneath the number it went to (useNumberCode.ts): the shared field, on /book's paper or
// /try's ink, with what is wrong and the way to a new code beneath it.

import "./refs-as-props.ts";
import { CodeField } from "@maneman/ui/CodeField";
import { Label } from "@maneman/ui/Field";
import { InlineMessage, messageLook } from "@maneman/ui/InlineMessage";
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
  onInput: (code: string) => void;
  onAgain: (event: Event) => void;
  /** False where the page moves focus to the field itself, as each code is sent, rather than as the field appears. */
  focusOnShow?: boolean;
  /** Why this code was sent, read with the field as focus comes to it; none for most. */
  note?: string | null;
}) {
  const { idPrefix, onInk, classes, failure } = props;
  const field = useRef<HTMLInputElement>(null);
  const bad = failure !== null;
  const errorId = `${idPrefix}-code-error`;
  const noteId = `${idPrefix}-code-note`;
  const note = props.note ?? null;
  const describedBy = [note === null ? null : noteId, bad ? errorId : null].filter((id) => id !== null).join(" ");

  // The field appears once the code is on its way, and is where the visitor goes next.
  const focusOnShow = props.focusOnShow ?? true;
  useEffect(() => {
    if (focusOnShow) field.current?.focus();
  }, [focusOnShow]);

  return (
    <div data-ground={onInk ? "ink" : undefined}>
      <Label htmlFor={`${idPrefix}-code`} onInk={onInk}>
        {words.label}
      </Label>
      <CodeField
        id={`${idPrefix}-code`}
        ref={field}
        className={styles.field}
        label={words.label}
        value={props.code}
        invalid={bad}
        describedBy={describedBy === "" ? undefined : describedBy}
        onChange={props.onInput}
      />
      {note !== null && (
        <InlineMessage tone="note" ground={onInk ? "ink" : "paper"} id={noteId} className={classes.error}>
          {note}
        </InlineMessage>
      )}
      <div aria-live="polite">
        {bad && (
          <div
            id={errorId}
            class={messageLook({ tone: "error", ground: onInk ? "ink" : "paper", className: classes.error })}
          >
            {failure}
          </div>
        )}
      </div>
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
