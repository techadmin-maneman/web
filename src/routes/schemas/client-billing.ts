// A client's payment links and the invoices of their finished visits, as the console's Payments tab reads them on the
// client's record (src/domain/money/client-billing.ts).

import { z } from "@hono/zod-openapi";
import { VISIT_TYPES } from "../../config/visit-types.ts";
import { INVOICE_STATES, LINK_PURPOSES, LINK_STATES } from "../../domain/money/client-billing.ts";

export const ClientPaymentLinkSchema = z
  .object({
    id: z.uuid(),
    purpose: z
      .enum(LINK_PURPOSES)
      .openapi({ description: "visit: it pays for a visit; advance: an advance on the fit." }),
    product: z.string().openapi({
      description: "The service it pays for, by its name now; an advance's, the hair system it is towards.",
    }),
    visit_date: z
      .union([z.iso.date(), z.null()])
      .openapi({ description: "India's date of the visit it pays for; null where the visit has no start." }),
    amount: z.number().int().openapi({ description: "In paise, GST included." }),
    reference: z.union([z.string(), z.null()]).openapi({
      description: "As the client reads it on Razorpay's page; null on a link made before links had one.",
    }),
    short_url: z
      .union([z.string(), z.null()])
      .openapi({ description: "The address Razorpay texted the client; null until Razorpay has made the link." }),
    sent_at: z.union([z.iso.datetime(), z.null()]),
    state: z.enum(LINK_STATES).openapi({
      description:
        "making: Razorpay has not made it yet, and it is asked again; open: sent and not paid; paid; refused: " +
        "Razorpay would not make it, so ops send one by hand; lapsed: closed unpaid.",
    }),
    paid_at: z.union([z.iso.datetime(), z.null()]),
  })
  .strict()
  .openapi("ClientPaymentLink");

export const ClientInvoiceSchema = z
  .object({
    visit_id: z.uuid(),
    date: z.iso.date(),
    type: z.enum(VISIT_TYPES),
    state: z.enum(INVOICE_STATES).openapi({
      description: "to_raise: Books holds none yet; draft: Books holds it unsent; issued: sent to the client.",
    }),
    issued_at: z.union([z.iso.datetime(), z.null()]),
  })
  .strict()
  .openapi("ClientInvoice");
