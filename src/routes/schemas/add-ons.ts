// Add-ons as Settings, Services and fees reads them (src/routes/ops/services.ts; docs/decisions/0431-add-ons.md).

import { z } from "@hono/zod-openapi";
import { ADD_ON_VISITS } from "../../policy/add-ons.ts";
import { PriceRowSchema } from "./prices.ts";

const Visit = z.enum(ADD_ON_VISITS);

export const AddOnSettingSchema = z
  .object({
    code: z.string().openapi({ description: "Made from its name when it was added; never changed." }),
    name: z.string(),
    minutes: z.union([z.number().int(), z.null()]).openapi({
      description: "How long it usually adds to a visit; null until ops set it, and it is offered nowhere till then.",
    }),
    goes_with: z.array(Visit).openapi({ description: "The kinds of visit it may be added to, in their order." }),
    consumable: z
      .union([z.object({ code: z.string(), name: z.string() }).strict(), z.null()])
      .openapi({ description: "What each takes one of from the technician's kit; null for nothing." }),
    offered: z.boolean().openapi({ description: "False once switched off: offered no more, never deleted." }),
    prices: z
      .array(PriceRowSchema)
      .openapi({ description: "Its usual prices (add_on:<code>, standard tier), newest first." }),
    visits: z
      .array(
        z
          .object({
            kind: Visit,
            tier: z.string(),
            minutes: z.union([z.number().int(), z.null()]).openapi({
              description: "How long it adds to this service, where that differs from its own; null to take its own.",
            }),
            prices: z.array(PriceRowSchema).openapi({
              description: "This service's own prices for it (add_on:<code>:<kind>, under its tier); newest first.",
            }),
          })
          .strict(),
      )
      .openapi({ description: "Each service it goes with whose minutes or price differ from its own." }),
  })
  .strict()
  .openapi("OpsAddOn");
