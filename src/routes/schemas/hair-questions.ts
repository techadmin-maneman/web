// The questions before a visit as the API asks them and takes their answers
// (docs/decisions/0385-the-questions-before-a-visit.md): in the app, whose session says whose they are, and on the
// site's booked page, where a signed token does (docs/decisions/0395-the-questions-once-booked.md).

import { z } from "@hono/zod-openapi";
import { CLIENT_STAGES } from "../../policy/hair-profile.ts";
import { HistorySchema } from "./hair-profile.ts";

/** Which of them are left to ask. */
export const questionsShape = {
  stage: z.boolean().openapi({ description: "Their hair loss stage." }),
  remedies: z.boolean().openapi({ description: "The remedies they have tried." }),
  skin: z.boolean().openapi({ description: "Their skin conditions and allergies." }),
};

export const answersShape = {
  norwood_stage: z.union([z.enum(CLIENT_STAGES), z.null()]).openapi({
    description: "Null where they are not sure, or were not asked.",
  }),
  ...HistorySchema.pick({ remedies: true, skin_and_allergies: true }).shape,
};

/** The questions a booking's answer asks, and the token their answers are sent with. */
export const BookedQuestionsSchema = z
  .union([
    z
      .object({
        token: z
          .string()
          .openapi({ description: "Sent with the answers to POST /api/hair-questions; good for a day." }),
        ...questionsShape,
      })
      .strict(),
    z.null(),
  ])
  .openapi({
    description: "Which of the questions before a visit to ask once booked. Null for none, and for a request.",
  });
