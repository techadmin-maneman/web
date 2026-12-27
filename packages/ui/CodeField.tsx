// A one-time code's boxes, as one labelled field: assistive technology sees a single input, and the boxes
// only draw what is typed into it. The client app's login, the technician app's and the site's number checks draw it,
// all alike; its ground's roles (data-ground) colour the boxes. What is wrong with a code is its Field's line.

import { useLayoutEffect, useRef, type Ref, type RefObject } from "react";
import { ONE_TIME_CODE } from "@rules/policy/one-time-code.ts";
import { NOT_RECORDED } from "@maneman/web-kit/usage";
import { classes } from "./classes.ts";
import { strong, typeLook } from "./type.ts";
import styles from "./code-field.module.css";

/** What was typed, as a code: its digits alone, no more of them than a code has. */
export const codeDigits = (typed: string): string => typed.replace(/\D/g, "").slice(0, ONE_TIME_CODE.digits);

/** An edit takes something out, or puts something in without saying what: none of it counts as typed. */
const PUTS_NOTHING = /^(?:delete|history|insertFrom)/;

/** What an edit put in the box: a key's digit, what was pasted; all of it where the browser filled the box itself. */
function putIn(box: HTMLInputElement, event: Event): string {
  const { data, inputType } = event as Partial<InputEvent>;
  if (typeof data === "string") return codeDigits(data);
  return PUTS_NOTHING.test(inputType ?? "") ? "" : codeDigits(box.value);
}

/**
 * Leaves the box with a code's digits alone, its caret by the digit it was at, and says what it holds. A whole code put
 * in takes the place of the one there; of anything less only what there is room for goes in, so that a digit typed into
 * a full box is refused. It is written to the box itself, as Preact leaves there what a form did not keep.
 */
function settle(box: HTMLInputElement, put: string): string {
  const whole = put.length === ONE_TIME_CODE.digits;
  const caret = box.selectionStart ?? box.value.length;
  const after = whole ? "" : codeDigits(box.value.slice(caret));
  const before = whole ? put : codeDigits(box.value.slice(0, caret)).slice(0, ONE_TIME_CODE.digits - after.length);
  const code = before + after;
  if (code !== box.value) {
    box.value = code;
    box.setSelectionRange(before.length, before.length);
  }
  return code;
}

interface Props {
  /** The input's id, where a visible label above it names it too. */
  readonly id?: string | undefined;
  readonly value: string;
  readonly label: string;
  readonly invalid?: boolean;
  /** The id of the line that says what is wrong, read with the field. */
  readonly describedBy?: string | undefined;
  readonly disabled?: boolean;
  /** While the code is on its way: its boxes dim and hold what they have, and the keyboard stays where it is. */
  readonly checking?: boolean;
  /** Whether the keyboard starts in it, as it does on a screen that asks for nothing else. */
  readonly autoFocus?: boolean;
  readonly className?: string | undefined;
  readonly onChange: (value: string) => void;
  /**
   * The code once its last digit is typed or pasted, which both sign-ins send at once: never one with a digit left in
   * it of a code refused, as each send is one of a few tries.
   */
  readonly onComplete?: (code: string) => void;
  /** The input itself, so a screen can put focus back in it after a wrong code. */
  readonly ref?: Ref<HTMLInputElement>;
}

/**
 * A whole code refused is marked, and is known until none of it is left. Once pressed, what is put in next begins
 * another whether it is marked yet or not: keys waiting on a busy phone are read before the mark is drawn.
 */
function useRefused(own: RefObject<HTMLInputElement | null>, wrong: boolean) {
  const refused = useRef<string | null>(null);
  const pressed = useRef(false);
  const mark = (input: HTMLInputElement) => {
    if (wrong && input.value === refused.current) input.setSelectionRange(0, input.value.length);
  };
  // Before the next key: Preact runs an ordinary effect only once the page is painted.
  useLayoutEffect(() => {
    const input = own.current;
    if (!wrong || input?.value.length !== ONE_TIME_CODE.digits) return;
    refused.current = input.value;
    if (document.activeElement === input) input.setSelectionRange(0, input.value.length);
  }, [own, wrong]);
  return {
    mark,
    press: () => {
      pressed.current = true;
    },
    /** Whether what is put in now begins another code, the box having held `held` before it. */
    begins: (held: string) => pressed.current && wrong && held === refused.current,
    left: () => refused.current !== null,
    /** The box holds something else, and whether all of it was typed since. */
    changed: (anew: boolean) => {
      pressed.current = false;
      if (anew) refused.current = null;
    },
  };
}

export function CodeField(props: Props) {
  const {
    id,
    value,
    label,
    invalid = false,
    describedBy,
    disabled,
    checking = false,
    autoFocus,
    className,
    onChange,
    onComplete,
    ref,
  } = props;
  const wrong = invalid && !checking;
  const own = useRef<HTMLInputElement>(null);
  const hold = (input: HTMLInputElement | null) => {
    own.current = input;
    if (typeof ref === "function") ref(input);
    else if (ref) ref.current = input;
  };
  const { mark, press, begins, left, changed } = useRefused(own, wrong);

  const typed = (input: HTMLInputElement, event: Event) => {
    if (checking) {
      input.value = value;
      return;
    }
    const put = putIn(input, event);
    if (put !== "" && begins(value)) input.value = put;
    const code = settle(input, put);
    if (code === value) return;
    changed(code === put);
    onChange(code);
    if (code.length === ONE_TIME_CODE.digits && !left()) onComplete?.(code);
  };
  return (
    <div className={classes(styles.field, className)} data-invalid={wrong} data-checking={checking}>
      <input
        ref={hold}
        id={id}
        className={typeLook("body", styles.input)}
        value={value}
        disabled={disabled}
        readOnly={checking}
        // The digits are taken out before they are counted, so a code pasted as "123 456" goes in whole.
        onChange={(event) => {
          typed(event.target, event.nativeEvent);
        }}
        onClick={(event) => {
          press();
          // Once the press is over: a browser takes the mark off words pressed on while marked, after their click.
          setTimeout(mark, 0, event.currentTarget);
        }}
        onFocus={(event) => {
          mark(event.currentTarget);
        }}
        inputMode="numeric"
        autoComplete="one-time-code"
        aria-label={label}
        aria-invalid={wrong}
        aria-describedby={describedBy}
        autoFocus={autoFocus}
      />
      {/* The digits stand here as words, which a recording would keep where it hides what is typed. */}
      <div className={classes(strong, styles.boxes, NOT_RECORDED)} aria-hidden="true">
        {Array.from({ length: ONE_TIME_CODE.digits }, (_, index) => (
          <div
            key={index}
            className={styles.box}
            data-next={index === Math.min(value.length, ONE_TIME_CODE.digits - 1)}
          >
            {value[index] ?? (index === value.length ? <span className={styles.caret} /> : null)}
          </div>
        ))}
      </div>
    </div>
  );
}
