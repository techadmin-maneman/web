// Whether a person's number is shown to be theirs, and the record a mistyped number may have made of them
// (src/domain/clients/number-checked.ts), as a lead and a client's record give them.

import { z } from "@hono/zod-openapi";

const NumberCheckedSchema = z.boolean().openapi({
  description:
    "Whether their number is shown to be theirs: a WhatsApp code proved it, on a lead or a try-on's claim; they wrote " +
    "to us from it or pressed a button in its chat; they hold an app session on it; or a visit was booked or held for " +
    "them. True for a record with no number, which has nothing to check.",
});

const SameAsSchema = z
  .union([z.object({ id: z.uuid(), name: z.string(), mobile: z.string() }).strict(), z.null()])
  .openapi({
    description:
      "Another record they may be, client or not: first on record within a day of them, one digit apart, one of the " +
      "two numbers checked and not both proved by the people themselves, in the caller's cities; null for none, or for " +
      "one not named to the caller (`same_as_a_client`).",
  });

const SameAsAClientSchema = z.boolean().openapi({
  description:
    "Whether the record they may be is a client's, fitted already, that the caller is not told more of: their roles " +
    "there only follow up leads, as Growth's do.",
});

/** All of it, as a client's record gives it beside the rest. */
export const NUMBER_STANDING = {
  number_checked: NumberCheckedSchema,
  same_as: SameAsSchema,
  same_as_a_client: SameAsAClientSchema,
};

/** As a lead on Leads gives it: whether another record may be them, its name and number left to its own page. */
export const LEAD_NUMBER_STANDING = {
  number_checked: NumberCheckedSchema,
  same_as: z.boolean().openapi({
    description: "Whether another record the caller reaches may be them (see the client's record for which).",
  }),
};
