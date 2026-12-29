// A row of the price book as the console reads it (src/routes/ops/prices.ts, services.ts), and of a city's own.

import { z } from "@hono/zod-openapi";
import { PRICE_ITEMS, type PriceItem } from "../../domain/money/price-book.ts";
import { ADD_ON_ITEM } from "../../policy/add-ons.ts";

const ITEM_WORDS = "A kind of visit, a hair system, one of the two late fees, or an add-on (add_on:<code>[:<kind>]).";

/** What a price is for, as the console sends it. */
export const PriceItemSchema = z
  .union([
    z.enum(PRICE_ITEMS),
    z
      .string()
      .regex(ADD_ON_ITEM)
      .transform((item): PriceItem => `add_on:${item.slice("add_on:".length)}`),
  ])
  .openapi({ description: ITEM_WORDS });

export const PriceRowSchema = z
  .object({
    item: z.union([z.enum(PRICE_ITEMS), z.string().regex(ADD_ON_ITEM)]).openapi({ description: ITEM_WORDS }),
    tier: z.string(),
    amount_ex_gst: z.number().int().openapi({ description: "In paise, before GST." }),
    amount: z.number().int().openapi({ description: "In paise, GST included: what the client pays." }),
    gst_percent: z.number().int(),
    valid_from: z.iso.date().openapi({ description: "India's date it applies from." }),
    in_force: z.boolean(),
  })
  .strict()
  .openapi("Price");

export const CityPriceSchema = z
  .object({
    city: z.string(),
    item: PriceItemSchema,
    tier: z.string(),
    amount_ex_gst: z.number().int(),
    amount: z.number().int().openapi({ description: "In paise, GST included." }),
    gst_percent: z.number().int(),
    valid_from: z.iso.date(),
    in_force: z.boolean(),
  })
  .strict()
  .openapi("CityPrice");
