// What staff type to find a client or a lead by: part of a name, or of a number. Sent in a request's body, never in its
// URL, so no number reaches a log.

import { z } from "@hono/zod-openapi";
import { typedDigits } from "@maneman/web-kit/mobile";

/** A name is searched from two letters, a number from four digits, so no search lists everybody. */
const NAME_MIN = 2;
const DIGITS_MIN = 4;

/** What a search looks in: the number, when it is digits as a number is typed, else the name. */
export interface ClientSearch {
  readonly by: "number" | "name";
  readonly text: string;
}

export function searchOf(typed: string): ClientSearch | null {
  const digits = typed.replace(/[\s+-]/g, "");
  if (/^\d+$/.test(digits)) return digits.length >= DIGITS_MIN ? { by: "number", text: typedDigits(digits) } : null;
  return typed.length >= NAME_MIN ? { by: "name", text: typed } : null;
}

export const ClientSearchSchema = z
  .string()
  .trim()
  .max(60)
  .refine((text) => searchOf(text) !== null, `${String(NAME_MIN)} letters or ${String(DIGITS_MIN)} digits`)
  .openapi({ description: "Any part of a name, or of a number typed any of the usual ways." });
