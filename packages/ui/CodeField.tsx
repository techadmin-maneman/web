// A one-time code's boxes, as one labelled field: assistive technology sees a single input, and the boxes
// only draw what is typed into it. The client app's login, the technician app's and the site's number checks draw it,
// all alike; its ground's roles (data-ground) colour the boxes. What is wrong with a code is its Field's line.

import type { Ref } from "react";
import { ONE_TIME_CODE } from "@rules/policy/one-time-code.ts";
import { NOT_RECORDED } from "@maneman/web-kit/usage";
import { classes } from "./classes.ts";
import { strong, typeLook } from "./type.ts";
import styles from "./code-field.module.css";

/** What was typed, as a code: its digits alone, no more of them than a code has. */
export const codeDigits = (typed: string): string => typed.replace(/\D/g, "").slice(0, ONE_TIME_CODE.digits);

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
  /** The code once its last digit is typed or pasted, which both sign-ins send at once. */
  readonly onComplete?: (code: string) => void;
  /** The input itself, so a screen can put focus back in it after a wrong code. */
  readonly ref?: Ref<HTMLInputElement>;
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
  return (
    <div className={classes(styles.field, className)} data-invalid={wrong} data-checking={checking}>
      <input
        ref={ref}
        id={id}
        className={typeLook("body", styles.input)}
        value={value}
        disabled={disabled}
        readOnly={checking}
        // The digits are taken out before they are counted, so a code pasted as "123 456" goes in whole.
        onChange={(event) => {
          if (checking) return;
          const typed = codeDigits(event.target.value);
          onChange(typed);
          if (typed.length === ONE_TIME_CODE.digits && typed !== value) onComplete?.(typed);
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
