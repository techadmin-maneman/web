// What a call is to find out (docs/decisions/0441-calls-in-the-flows.md), each question with a key its answer is kept by.

import { z } from "zod";

/** The key a step, or an answer, is known by. */
export const Id = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/);

export const Ask = z.discriminatedUnion("type", [
  z.strictObject({ key: Id, name: z.string().min(1), type: z.enum(["yes_no", "day", "time", "number", "words"]) }),
  z.strictObject({
    key: Id,
    name: z.string().min(1),
    type: z.literal("one_of"),
    options: z.array(z.string().min(1)).min(2),
  }),
]);
export type Ask = z.infer<typeof Ask>;
export const ASK_TYPES = [
  "yes_no",
  "day",
  "number",
  "words",
  "one_of",
  "time",
] as const satisfies readonly Ask["type"][];

/** Whether a branch may ask if an answer is this: a yes or no, or a choice of its list. */
export const mayBeAnswer = (ask: Ask, is: boolean | string): boolean =>
  ask.type === "yes_no"
    ? typeof is === "boolean"
    : ask.type === "one_of" && ask.options.some((option) => option === is);
