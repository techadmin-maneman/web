// A name ops give something of their own, as a flow or a message: one that can be read.

import { z } from "@hono/zod-openapi";

/** Marks nobody sees that turn the text after them round, so a name would read as another. */
const TURNS_TEXT = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/;

export const nameUpTo = (longest: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(longest)
    .refine((name) => /[\p{L}\p{N}]/u.test(name) && !TURNS_TEXT.test(name), "not a name that can be read");
