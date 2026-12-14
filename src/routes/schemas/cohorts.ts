// What a cohort's page shows, sends and lists to call, alike for a PostHog cohort (src/routes/ops/cohorts.ts) and one of
// people who have not booked yet (src/routes/ops/lead-groups.ts).

import { z } from "@hono/zod-openapi";
import { errorResponse } from "../../http/errors.ts";

export const ReachSchema = z.enum(["whatsapp", "call", "none"]).openapi({
  description:
    "whatsapp where the client takes news of launches on WhatsApp; call where they let us contact them, or only tried " +
    "a look on and never asked us not to, and never turned our WhatsApp off; otherwise none.",
});

export const CohortSendSchema = z
  .object({
    members: z.number().int().openapi({ description: "The caller's clients in the cohort now." }),
    sending: z.number().int().openapi({
      description: "Those it goes to on WhatsApp: who take news of launches there and had it not within the gap.",
    }),
    to_call: z.number().int().openapi({ description: "Those to call instead, as the cohort's calls list them." }),
    had_it: z.number().int().openapi({ description: "Those it would go to who had it within the gap, held back." }),
    sent: z.boolean(),
  })
  .strict()
  .openapi("CohortSendResult");

export const CohortCallsSchema = z
  .object({
    calls: z.array(
      z
        .object({
          id: z.uuid(),
          name: z.string().openapi({ description: "Empty for someone who has given us none: their number stands in." }),
          city: z.union([z.string(), z.null()]).openapi({
            description: "For someone who has not booked yet and is in none of our cities, the pincode they gave.",
          }),
          mobile: z.string(),
        })
        .strict(),
    ),
  })
  .strict()
  .openapi("CohortCalls");

export const unsentCohort = errorResponse(
  "template_awaiting: WhatsApp has not approved the template, so MSG91 would send none of it; nobody_to_send: " +
    "confirmed, it found no one left to send it to, as they had it meanwhile or their reach changed",
);
