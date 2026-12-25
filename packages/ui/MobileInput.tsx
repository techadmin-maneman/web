// An Indian mobile number to type: the country's +91 drawn before the box, the digits in figures of one width. On the
// ink, as sign-in draws it, or on paper, as a new number is asked for.

import type { InputHTMLAttributes, Ref } from "react";
import { classes } from "./classes.ts";
import { typeLook } from "./type.ts";
import styles from "./mobile-input.module.css";

export function MobileInput({
  prefix,
  onInk = false,
  className,
  ref,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "inputMode" | "autoComplete"> & {
  /** "+91", in the app's words. */
  readonly prefix: string;
  readonly onInk?: boolean;
  readonly ref?: Ref<HTMLInputElement>;
}) {
  return (
    <div className={classes(styles.field, onInk ? styles.onInk : styles.onPaper, className)}>
      <span className={typeLook("body", styles.prefix)} aria-hidden="true">
        {prefix}
      </span>
      <input
        {...rest}
        ref={ref}
        className={typeLook("body", styles.input)}
        type="tel"
        inputMode="numeric"
        autoComplete="tel-national"
      />
    </div>
  );
}
