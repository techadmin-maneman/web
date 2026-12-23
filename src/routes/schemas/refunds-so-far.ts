// Where a payment's refunds stand, as ops' lists give it and the refund drawer sends it back
// (src/domain/money/refund-asks.ts).

import { z } from "@hono/zod-openapi";

const count = z.number().int().nonnegative();

export const RefundsSoFarSchema = z
  .object({
    given_back: count.openapi({ description: "In paise: refunded, on its way back, or owed and not yet asked for." }),
    failed: count.openapi({ description: "How many refunds of it Razorpay failed." }),
    asked: count.openapi({ description: "How many drawers have asked for a refund of it." }),
  })
  .strict()
  .openapi("RefundsSoFar");
