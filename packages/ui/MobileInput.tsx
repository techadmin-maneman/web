// An Indian mobile number to type: the country's +91, a hairline, then the number, spaced as it is read out however it
// was typed, pasted or filled in ("98100 00001"). The prefix is a label of the box, so a screen reader hears it with
// the name. On the ink, as sign-in draws it, or on paper, as a new number is asked for.

import { formatMobileField } from "@maneman/web-kit/mobile";
import { useId, type InputHTMLAttributes, type Ref } from "react";
import { classes } from "./classes.ts";
import { typeLook } from "./type.ts";
import field from "./field.module.css";
import styles from "./mobile-input.module.css";

const digitsIn = (typed: string): number => typed.replace(/\D/g, "").length;

/**
 * Where the caret goes once a number is spaced: as many digits after it as before. Of the two sides of the space, the
 * near one, so Backspace goes on to the digit before it; the far one for Delete, which goes on to the digit after.
 */
export function caretIn(spaced: string, digitsAfter: number, forward: boolean): number {
  const places = Array.from({ length: spaced.length + 1 }, (_, place) => place).filter(
    (place) => digitsIn(spaced.slice(place)) === digitsAfter,
  );
  return (forward ? places.at(-1) : places[0]) ?? spaced.length;
}

/** Spaces the number in its box, the caret kept by the digit it was at, before the form that asked for it hears of it. */
function space(input: HTMLInputElement, forward: boolean): void {
  const spaced = formatMobileField(input.value);
  if (spaced === input.value) return;
  const after = digitsIn(input.value.slice(input.selectionStart ?? input.value.length));
  input.value = spaced;
  const caret = caretIn(spaced, after, forward);
  input.setSelectionRange(caret, caret);
}

export function MobileInput({
  prefix,
  onInk = false,
  className,
  id: named,
  value,
  onInput,
  ref,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "inputMode" | "autoComplete" | "value" | "onBeforeInput"> & {
  /** "+91", in the app's words. */
  readonly prefix: string;
  /** The number, spaced or not. */
  readonly value: string;
  readonly onInk?: boolean;
  readonly ref?: Ref<HTMLInputElement>;
}) {
  const ownId = useId();
  const id = named ?? ownId;
  return (
    <span className={typeLook("body", classes(field.box, field.line, field.holder, onInk && field.onInk, className))}>
      <label className={classes(field.beside, styles.prefix, onInk && styles.onInk)} htmlFor={id}>
        {prefix}
      </label>
      <input
        {...rest}
        id={id}
        ref={ref}
        className={classes(field.bare, styles.input)}
        type="tel"
        inputMode="numeric"
        autoComplete="tel-national"
        value={formatMobileField(value)}
        onInput={(event) => {
          const { inputType } = event.nativeEvent;
          space(event.currentTarget, inputType === "deleteContentForward");
          onInput?.(event);
        }}
      />
    </span>
  );
}
