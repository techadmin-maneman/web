// The client's word on a patch we did not supply (docs/decisions/0406-service-your-own-patch.md), as the technician's
// card and the client's Home read it; and on an add-on added at their visit (docs/decisions/0430-add-ons.md).

import { z } from "@hono/zod-openapi";
import { CHANGED_PAYMENTS } from "../../domain/clients/own-patch.ts";
import { ADD_ON_PAYMENTS } from "../../domain/money/add-on-links.ts";

export const OwnPatchSchema = z
  .object({
    accepted_at: z.union([z.iso.datetime(), z.null()]).openapi({
      description: "When the client accepted, once for every such service; null until they have.",
    }),
    asked_at: z.union([z.iso.datetime(), z.null()]).openapi({
      description: "When a technician last asked from a visit; null while nobody had to.",
    }),
    asks: z.number().int(),
    price: z.union([z.number().int(), z.null()]).openapi({
      description:
        "On a demo changed into the service, the price they agree to with the line, in paise, GST included, at this " +
        "visit whatever they accepted before (ADR 0425). Null on one booked.",
    }),
  })
  .strict()
  .openapi("OwnPatch");

/** What Home asks of them. */
export const OwnPatchAskedSchema = z
  .object({
    accepted: z.boolean(),
    changed: z.union([
      z
        .object({
          price: z
            .number()
            .int()
            .openapi({ description: "In paise, GST included; 0 where a free service visit or a code covers it." }),
          minutes: z.number().int().openapi({ description: "How long the service takes." }),
          payment: z.enum(CHANGED_PAYMENTS).openapi({
            description:
              "Its payment link: to_pay, no_link until Razorpay has made one, paid, or free where there was nothing to pay.",
          }),
          url: z.union([z.string(), z.null()]).openapi({ description: "The link, while it takes payment." }),
        })
        .strict(),
      z.null(),
    ]),
  })
  .strict()
  .openapi("OwnPatchAsked", {
    description:
      "Whether they have accepted; and, where their demo was changed into the service at the visit, its price, which " +
      "they agree to with the line, and its payment after (ADR 0425).",
  });

/** An add-on the technician added at the visit under way, as Home asks the client to agree to it. */
export const AddOnAskedSchema = z
  .object({
    appointment_id: z.string(),
    code: z.string(),
    name: z.string(),
    minutes: z.number().int().openapi({ description: "How much longer the visit takes for it." }),
    price: z.number().int().openapi({ description: "In paise, GST included; 0 where a credit or code covers it." }),
    agreed: z.boolean(),
    payment: z.union([z.enum(ADD_ON_PAYMENTS), z.null()]).openapi({
      description: "Null until they agree; then to_pay, no_link until Razorpay has made one, paid, or free.",
    }),
    url: z.union([z.string(), z.null()]).openapi({ description: "The link, while it takes payment." }),
  })
  .strict()
  .openapi("AddOnAsked");
