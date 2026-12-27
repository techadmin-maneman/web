// The name and the mobile number, as every form that takes them draws them: /book, an invite's page and the try-on's
// gate. Each is required, and says what is wrong beneath it as it is marked.

import { Field, TextInput } from "@maneman/ui/Field";
import { MobileInput } from "@maneman/ui/MobileInput";
import { MOST_NAME_LENGTH } from "@maneman/web-kit/names";

/** A form's words for the two fields: the booking forms' (referral.form) or the gate's (tryOn.gate). */
interface PersonWords {
  readonly name: string;
  readonly nameError: string;
  readonly nameLetters: string;
  readonly mobile: string;
  readonly mobileError: string;
}

interface FieldProps {
  /** The input's id; its error's is this with "-error". */
  readonly id: string;
  readonly value: string;
  readonly bad: boolean;
  readonly words: PersonWords;
  readonly onInput: (value: string) => void;
}

export function NameField({ id, value, bad, words, onInput }: FieldProps) {
  return (
    <Field id={id} label={words.name} error={bad ? nameProblem(value, words) : null}>
      {(control) => (
        <TextInput
          {...control}
          value={value}
          autocomplete="name"
          maxLength={MOST_NAME_LENGTH}
          aria-required="true"
          onInput={(event) => {
            onInput(event.currentTarget.value);
          }}
        />
      )}
    </Field>
  );
}

/** What is wrong with a name the form refuses: left empty, or typed with something not a letter. */
export const nameProblem = (value: string, words: PersonWords): string =>
  value.trim() === "" ? words.nameError : words.nameLetters;

/** The ten digits behind +91, spaced as typed: "98100 00000". */
export function MobileField({ id, value, bad, words, onInput }: FieldProps) {
  return (
    <Field id={id} label={words.mobile} error={bad ? words.mobileError : null}>
      {(control) => (
        <MobileInput
          {...control}
          prefix="+91"
          value={value}
          aria-required="true"
          onInput={(event) => {
            onInput(event.currentTarget.value);
          }}
        />
      )}
    </Field>
  );
}
