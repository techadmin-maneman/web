// The name a booking needs (docs/decisions/0396-whoever-writes-is-a-lead.md), asked first in the booking's drawer for
// someone who wrote to us and has given none; anyone else is booked under the name we have.

import { Field, TextInput } from "@maneman/ui/Field";
import { isPersonName, MOST_NAME_LENGTH } from "@maneman/web-kit/names";
import { boxError, type Failure } from "@maneman/web-kit/refusal";
import { hasName } from "@rules/lib/person-name.ts";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { copy } from "./book-slot.ts";
import shared from "./visit-dialog.module.css";

interface NameAsked {
  /** The name typed, to send with the booking; undefined where they have one. */
  readonly typed: string | undefined;
  /** Whether the booking may go: else the box says why, with the keyboard in it. */
  readonly isReady: () => boolean;
  /** The code of a refusal to say beneath the form; null for one of the name, which its box says. */
  readonly saidBeneath: (refusal: Failure) => string | null;
  readonly box: ReactNode;
}

export function useNameAsked(name: string, busy: boolean): NameAsked {
  const [typed, setTyped] = useState("");
  /** How many times the name was refused since it was last typed. */
  const [refused, setRefused] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const refuse = () => {
    setRefused((times) => times + 1);
  };
  // The keyboard goes to the box once refused, and not while it is switched off, as the booking is sent. Safari brings
  // a box it focuses barely into view, so the box and the words beneath it are scrolled to as well.
  useEffect(() => {
    if (refused === 0 || busy) return;
    input.current?.focus();
    input.current?.scrollIntoView({ block: "nearest" });
  }, [refused, busy]);
  if (hasName(name))
    return { typed: undefined, isReady: () => true, saidBeneath: (refusal) => refusal.code, box: null };
  return {
    typed: typed.trim(),
    isReady: () => {
      if (isPersonName(typed)) return true;
      refuse();
      return false;
    },
    saidBeneath: (refusal) => {
      if (boxError(copy.errors, refusal, "name") === null) return refusal.code;
      refuse();
      return null;
    },
    box: (
      <Field className={shared.name} label={copy.name} error={refused > 0 ? copy.errors.name : null}>
        {(control) => (
          <TextInput
            {...control}
            ref={input}
            autoComplete="off"
            maxLength={MOST_NAME_LENGTH}
            value={typed}
            disabled={busy}
            onChange={(event) => {
              setRefused(0);
              setTyped(event.target.value);
            }}
          />
        )}
      </Field>
    ),
  };
}
