// A one visit's hair system as the client approves and pays for it before the fit starts, as the technician's card and
// the client's visit read it (docs/decisions/0358-the-fit-is-paid-before-it-starts.md). The technician's never carries
// an amount.

import { z } from "@hono/zod-openapi";
import { FIT_APPROVAL_STATES } from "../../domain/money/fit-approvals.ts";
import { PricePartsSchema } from "./booking.ts";

/** A price as the client pays it: named apart from the console's price book's own "Price", which shares a spec. */
const FitPriceSchema = z
  .object({
    amount_ex_gst: z.number().int().openapi({ description: "In paise, before GST." }),
    amount: z.number().int().openapi({ description: "In paise, GST included: what the client pays." }),
    gst_percent: z.number(),
  })
  .strict()
  .openapi("FitPrice");

const approvalFields = {
  state: z.enum(FIT_APPROVAL_STATES).openapi({
    description:
      "asked: waiting for the client to approve and pay; not_this_one: the client asked for another hair system; " +
      "paid: paid in the app, so the fit may start; free: a code left nothing to pay; withdrawn: nothing was fitted " +
      "that day before it was paid.",
  }),
  product: z.string().openapi({ description: "The first fit's service chosen, by its tier." }),
  asks: z
    .number()
    .int()
    .openapi({ description: "How many times it was asked: again for each hair system chosen again." }),
  asked_at: z.iso.datetime(),
  answered_at: z.union([z.iso.datetime(), z.null()]).openapi({ description: "When the client last answered." }),
  paid_at: z.union([z.iso.datetime(), z.null()]).openapi({ description: "When it was paid; null till then." }),
  refunded: z.boolean().openapi({
    description: "Paid, and given back in full since: the fit waits until it is asked again and paid.",
  }),
};

export const FitApprovalSchema = z.object(approvalFields).strict().openapi("FitApproval");

const productName = z
  .union([z.string(), z.null()])
  .openapi({ description: "The hair system's name, as the console names it; null for one no longer named." });

/** The approval as the console's visit story reads it: by the hair system's name, and whether the visit fitted it. */
export const NamedFitApprovalSchema = z
  .object({
    ...approvalFields,
    product_name: productName,
    fitted: z.boolean().openapi({
      description: "The visit closed with this hair system fitted: a refund since is of a fit made, not of one left.",
    }),
  })
  .strict()
  .openapi("NamedFitApproval");

export const ClientFitApprovalSchema = z
  .object({
    ...approvalFields,
    product_name: productName,
    price: z.union([FitPriceSchema, z.null()]).openapi({
      description: "What the client pays, GST included, their code taken off; null while it has no price that day.",
    }),
    list_price: z.union([FitPriceSchema, z.null()]).openapi({ description: "The price before the code." }),
    parts: z.union([PricePartsSchema, z.null()]).openapi({
      description: "The price in its parts: the hair system, the code taken off it, and the package's service visit.",
    }),
    list_parts: z.union([PricePartsSchema, z.null()]).openapi({
      description:
        "The two parts before the code, which add up to `list_price` with each add-on's own `list_price`; null where " +
        "that price cannot be split.",
    }),
    add_ons: z
      .array(
        z.object({ code: z.string(), name: z.string(), price: FitPriceSchema, list_price: FitPriceSchema }).strict(),
      )
      .openapi({
        description:
          "The add-ons booked with the visit, each at its own price, which `price` holds, and at its price before the " +
          "code (docs/decisions/0431-add-ons.md).",
      }),
    code: z.union([z.string(), z.null()]).openapi({ description: "The discount code on the visit; null for none." }),
    advance: z
      .number()
      .int()
      .nullable()
      .openapi({
        description:
          "In paise, with GST: the client's paid advance Approve and pay takes off `price` " +
          "(docs/decisions/0432-an-advance-on-the-fit.md); null for none.",
      }),
    advance_paid_on: z.union([z.iso.date(), z.null()]).openapi({
      description: "The day in India that advance was paid; null for none.",
    }),
  })
  .strict()
  .openapi("ClientFitApproval");

export const FitPaySchema = z
  .discriminatedUnion("kind", [
    z
      .object({
        kind: z.literal("pay"),
        checkout: z
          .object({
            key_id: z.string(),
            order_id: z.string(),
            amount: z.number().int(),
            currency: z.literal("INR"),
            name: z.string(),
            description: z.string(),
            prefill: z.object({ name: z.string(), contact: z.string() }).strict(),
          })
          .strict(),
      })
      .strict(),
    z.object({ kind: z.literal("free") }).strict(),
    z.object({ kind: z.literal("paid") }).strict(),
  ])
  .openapi("FitPay", {
    description: "Checkout's options to pay with; or nothing to pay, as a code covers it all, or it is paid already.",
  });
