// The payment a client owes, as Home and their Payments both say it (src/routes/client/me.ts, src/routes/client/payments.ts).

import { z } from "@hono/zod-openapi";

/** A consultation and fit in one visit the client was fitted at and has not paid for yet, or an advance sent. */
export const OwedPaymentSchema = z
  .object({
    purpose: z
      .enum(["visit", "advance"])
      .openapi({ description: "visit: a one visit's fit; advance: an advance on the fit, its link still open." }),
    visit_id: z.union([z.uuid(), z.null()]).openapi({ description: "The one visit's; null for an advance." }),
    date: z.iso.date().openapi({ description: "India's date of the visit, or the day an advance was sent." }),
    amount: z
      .number()
      .int()
      .openapi({ description: "In paise, GST included, after any code: what the link asks for." }),
    product: z.string().openapi({
      description: 'The hair system fitted: "Mane Man Natural hair patch"; an advance\'s, the one it is towards.',
    }),
    url: z.union([z.string(), z.null()]).openapi({
      description: "The payment link Razorpay texted the client; null until it has made one.",
    }),
  })
  .strict()
  .openapi("OwedPayment");
