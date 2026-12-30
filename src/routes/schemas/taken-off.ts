// What a removal answers as `undo`, and its Undo sends back untouched on the call that puts the thing back
// (docs/decisions/0478-what-is-taken-off-is-put-back.md).

import { z } from "@hono/zod-openapi";

const When = z.union([z.iso.date(), z.iso.datetime()]);

export const TakenOffSchema = z.object({ from: When, was: When.nullable() }).strict().openapi("TakenOff");

/** The body of a put-back: with no `undo`, or none sent at all as an older console does, it puts back whatever stands. */
export const UndoBody = {
  required: true,
  content: {
    "application/json": { schema: z.object({ undo: TakenOffSchema.optional() }).strict().openapi("PutBack") },
  },
} as const;

export const UNDO_WRONG = "invalid_request: undo is not what a removal answers";
export const UNDO_LATE = "not_changeable: with undo, it has been changed since it was taken off";
