// A city's own prices at Admin › Cities (docs/decisions/0198-cities-as-data.md): set from a day, and one still to come
// taken back, with its Undo; each audited under the member of staff who made it, in its batch.

import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { cityNamed } from "../../domain/cities/cities.ts";
import {
  cityPrices,
  setCityPrice,
  undoCityPriceWithdrawal,
  withdrawCityPrice,
} from "../../domain/money/city-prices.ts";
import { priceRefusal } from "../../domain/money/price-book.ts";
import { actorOf } from "../../http/audit.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorBody, errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { PRICE_BOUNDS } from "../../policy/ops-settings.ts";
import { PRICE_TIER } from "../../policy/services.ts";
import { PriceItemSchema } from "../schemas/prices.ts";
import { UNDO_LATE } from "./taken-off.schemas.ts";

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

const NameParam = z.object({ name: z.string().min(1).max(60) });

/** A city's price set; what taking one back answers as its `undo` is one, with `before`. */
const CityPriceSetSchema = z
  .object({
    item: PriceItemSchema,
    tier: z.string().regex(PRICE_TIER),
    amount: z
      .number()
      .int()
      .min(PRICE_BOUNDS.minPaise)
      .max(PRICE_BOUNDS.maxPaise)
      .openapi({ description: "In paise, GST included: what the client pays." }),
    gst_percent: z.number().int().min(PRICE_BOUNDS.minGstPercent).max(PRICE_BOUNDS.maxGstPercent),
    valid_from: z.iso.date(),
    before: z.iso.date().nullable().optional().openapi({
      description: "Given by an Undo alone: the day of the price next before it as it was taken back; null for none.",
    }),
  })
  .strict()
  .openapi("CityPriceChange");

const setPriceRoute = opsRoute({
  method: "post",
  path: "/api/cities/{name}/prices",
  summary: "A price of the city's own from a day, as the book's are dated, before the book's there",
  request: {
    params: NameParam,
    body: {
      required: true,
      ...json(CityPriceSetSchema),
    },
  },
  responses: {
    201: { description: "The price set", ...json(z.object({ price: CityPriceSchema }).strict()) },
    400: errorResponse("invalid_request: fields names what was refused; service_retired: retired by then"),
    404: errorResponse("not_found: no such city"),
    409: errorResponse(UNDO_LATE),
  },
});

const withdrawPriceRoute = opsRoute({
  method: "post",
  path: "/api/cities/{name}/prices/withdraw",
  summary:
    "A city's price still to come taken back, answering what its Undo sends. The one in force and the spent ones stay",
  request: {
    params: NameParam,
    body: { required: true, ...json(CityPriceSetSchema.pick({ item: true, tier: true, valid_from: true }).strict()) },
  },
  responses: {
    200: { description: "Taken back", ...json(z.object({ undo: CityPriceSetSchema }).strict()) },
    404: errorResponse("not_found: the city holds no such price still to come"),
  },
});

const deletePriceRoute = opsRoute({
  method: "delete",
  path: "/api/cities/{name}/prices/{item}/{tier}/{valid_from}",
  summary: "The same, with no Undo",
  request: {
    params: z.object({
      name: z.string().min(1).max(60),
      item: PriceItemSchema,
      tier: z.string().regex(PRICE_TIER),
      valid_from: z.iso.date(),
    }),
  },
  responses: {
    204: { description: "Taken back" },
    404: errorResponse("not_found: the city holds no such price still to come"),
  },
});

const auditOf = (c: Context<AppEnv>) => ({ surface: "ops", actor: actorOf(c), requestId: c.var.requestId }) as const;

export function registerOpsCityPrices(app: App): void {
  app.openapi(setPriceRoute, async (c) => {
    const { name } = c.req.valid("param");
    if ((await cityNamed(c.env.DB, name)) === null) return refuse(c, "not_found");
    const { before, ...body } = c.req.valid("json");
    const now = c.var.deps.now();
    const today = indiaDate(now);
    const isUndo = before !== undefined;
    // An Undo whose day has come is told so by the write, and not that a day is wrong.
    const refusal = !isUndo
      ? await setCityPrice(c.env.DB, { ...body, city: name }, auditOf(c), { now, today })
      : body.valid_from > today
        ? await priceRefusal(c.env.DB, body, today)
        : null;
    if (refusal !== null) {
      const code = refusal.retired === true ? "service_retired" : "invalid_request";
      return c.json(errorBody(code, c.var.requestId, [refusal.field]), 400);
    }
    if (isUndo) {
      const back = await undoCityPriceWithdrawal(c.env.DB, { city: name, price: { ...body, before } }, auditOf(c), now);
      if (back !== "restored") return refuse(c, back);
    }
    const price = (await cityPrices(c.env.DB, today)).find(
      (each) =>
        each.city === name && each.item === body.item && each.tier === body.tier && each.valid_from === body.valid_from,
    );
    if (price === undefined) return refuse(c, "not_found");
    return c.json({ price }, 201);
  });

  const withdraw = (c: Context<AppEnv>, price: Parameters<typeof withdrawCityPrice>[1]) => {
    const now = c.var.deps.now();
    return withdrawCityPrice(c.env.DB, price, auditOf(c), { now, today: indiaDate(now) });
  };
  app.openapi(withdrawPriceRoute, async (c) => {
    const undo = await withdraw(c, { ...c.req.valid("json"), city: c.req.valid("param").name });
    return undo === null ? refuse(c, "not_found") : c.json({ undo }, 200);
  });
  app.openapi(deletePriceRoute, async (c) => {
    const { name, ...price } = c.req.valid("param");
    return (await withdraw(c, { ...price, city: name })) === null ? refuse(c, "not_found") : c.body(null, 204);
  });
}
