// Whether a person's number is shown to be theirs, and the record a mistyped number may have made of them
// (src/domain/clients/number-checked.ts), as a lead and a client's record give them.

import { z } from "@hono/zod-openapi";

const NumberCheckedSchema = z.boolean().openapi({
  description:
    "Whether their number is shown to be theirs: a WhatsApp code proved it, they wrote to us from it, signed in with " +
    "it, or a visit was booked for them.",
});

const SameAsSchema = z
  .union([z.object({ id: z.uuid(), name: z.string(), mobile: z.string() }).strict(), z.null()])
  .openapi({
    description:
      "Another record they may be: first on record within a day of them, one digit apart, one of the two numbers " +
      "checked and the other not; null for none.",
  });

/** Both, as a client's record gives them beside the rest. */
export const NUMBER_STANDING = { number_checked: NumberCheckedSchema, same_as: SameAsSchema };

/** As a lead on Leads gives them: whether another record may be them, its name and number left to its own page. */
export const LEAD_NUMBER_STANDING = {
  number_checked: NumberCheckedSchema,
  same_as: z.boolean().openapi({
    description: "Whether another record the caller reaches may be them (see the client's record for which).",
  }),
};
