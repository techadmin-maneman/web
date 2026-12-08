// What a form inside WhatsApp is answered with, and what comes of a field in it
// (docs/decisions/0376-booking-inside-whatsapp.md).

import { formLine } from "@maneman/web-kit/kept-whole";
import { z } from "zod";

/** What a form shows next: a screen with what it fills in. */
export interface FormAnswer<Screen extends string = string> {
  readonly screen: Screen;
  readonly data: Readonly<Record<string, unknown>>;
}

/** The answer, with what is wrong said on its screen; as it is where nothing is. */
export const withError = <Answer extends FormAnswer>(answer: Answer, error: string | null): Answer =>
  error === null ? answer : { ...answer, data: { ...answer.data, error_message: formLine(error) } };

/** What a field holds: words, or, for a number's field, a number; a field left empty may not come at all. */
export const FormText = z
  .union([z.string(), z.number()])
  .nullish()
  .transform((value) => String(value ?? ""))
  .pipe(z.string().trim().max(300));

/** What a press's work came to: done, or what the form is answered with instead. */
export type PressOutcome = { readonly ok: true; readonly body: unknown } | { readonly ok: false };

/**
 * Runs a press's work once, however often the same press comes; `again` where an earlier press did it. Null while the
 * first is still at it.
 */
export type OncePerPress<Outcome> = (
  asked: object,
  work: () => Promise<Outcome>,
) => Promise<{ readonly outcome: Outcome; readonly again: boolean } | null>;
