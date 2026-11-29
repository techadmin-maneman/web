// A client's service-visit credits, as Home and Refer both say them (src/routes/client/me.ts, src/routes/client/refer.ts),
// and where those a client holds came from, as the console's record and its credits change both answer it.

import { z } from "@hono/zod-openapi";
import type { Balance } from "../../domain/money/credits.ts";
import { REMEDY_REASONS } from "../../policy/remedies.ts";

export const CreditsSchema = z
  .object({
    visits: z.number().int().openapi({ description: "Service-visit credits left." }),
    earliest_expiry: z.union([z.iso.datetime(), z.null()]).openapi({ description: "When the soonest expire." }),
    expiring_visits: z.number().int().openapi({ description: "How many of them expire then." }),
  })
  .strict()
  .openapi("Credits");

export const creditsBody = (balance: Balance): z.infer<typeof CreditsSchema> => ({
  visits: balance.visits,
  earliest_expiry: balance.earliestExpiry,
  expiring_visits: balance.expiringFirst,
});

/** Where the service visits a client holds came from, a line for each source and remedy reason, oldest first. */
export const CreditOriginsSchema = z
  .array(
    z
      .object({
        from: z.enum(["referral", "remedy", "ops", "import"]).openapi({
          description: "A referral's reward, a remedy Care gave, ops by hand, or the pre-January import.",
        }),
        reason: z.union([z.enum(REMEDY_REASONS), z.null()]).openapi({ description: "A remedy's reason; null else." }),
        visits: z.number().int().openapi({ description: "How many of the visits held now came this way." }),
      })
      .strict()
      .openapi("CreditOrigin"),
  )
  .openapi({ description: "Where the visits held came from." });
