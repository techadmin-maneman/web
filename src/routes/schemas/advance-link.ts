// What sending an advance link came to, as the console and the technician's app are told it
// (docs/decisions/0429-an-advance-on-the-fit.md).

import { z } from "@hono/zod-openapi";

/** What sending an advance came to, as the console and the technician's app are told it. */
export const AdvanceSentSchema = z
  .object({
    outcome: z.enum(["sent", "no_system", "open", "unpriced"]).openapi({
      description:
        "sent: Razorpay made the link and it went to the client, for the amount; no_system: the client has no hair " +
        "system recommended, so nothing was sent; open: another advance link of theirs is open, or paid and not " +
        "refunded; unpriced: the recommended hair system has no price today.",
    }),
    amount: z.number().int().nullable().openapi({
      description: "In paise, with GST: the share in Settings of the fit's price today. Null when nothing was sent.",
    }),
  })
  .strict()
  .openapi("AdvanceSent");
