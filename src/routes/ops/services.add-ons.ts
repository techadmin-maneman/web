// Add-ons, behind Access (docs/decisions/0431-add-ons.md): one added with its first price, one changed, and how long one
// adds to a service where that differs. Later prices are the price book's (./prices.ts). Each change is audited with it,
// and answers with every service and add-on as they now stand, as Settings · Services and fees reads them (./services.ts).

import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import {
  addAddOn,
  changeAddOn,
  setAddOnVisitMinutes,
  type AddOnRefusal,
} from "../../domain/booking/add-on-settings.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { ADD_ON_NAME_MAX, ADD_ON_VISITS } from "../../policy/add-ons.ts";
import { answered, Path, servicesBody, writeOf } from "./services.ts";

const Visits = z.array(z.enum(ADD_ON_VISITS));
const Code = z.object({ code: z.string().regex(/^[a-z][a-z0-9_]*$/) });

const addOnRefused = {
  400: errorResponse("invalid_request: fields names the box refused"),
  404: errorResponse("not_found: no add-on has that code, or it does not go with that service"),
};

const addRoute = opsRoute({
  method: "post",
  path: "/api/add-ons",
  summary: "A new add-on, offered, with its first price from today",
  request: {
    body: {
      required: true,
      ...json(
        z
          .object({
            name: z.string().max(ADD_ON_NAME_MAX),
            amount: z.number().int().openapi({ description: "In paise, GST included." }),
            gst_percent: z.number().int(),
            minutes: z.number().int(),
            goes_with: Visits,
            consumable: z.union([z.string(), z.null()]).openapi({ description: "A consumable's code; null for none." }),
          })
          .strict()
          .openapi("NewAddOn"),
      ),
    },
  },
  responses: { 200: answered, ...addOnRefused },
});

const changeRoute = opsRoute({
  method: "patch",
  path: "/api/add-ons/{code}",
  summary: "An add-on changed, from now on. A visit held or booked before keeps what it was booked with",
  request: {
    params: Code,
    body: {
      required: true,
      ...json(
        z
          .object({
            minutes: z.number().int().optional(),
            goes_with: Visits.optional(),
            consumable: z.union([z.string(), z.null()]).optional(),
            offered: z.boolean().optional(),
          })
          .strict()
          .openapi("AddOnChange"),
      ),
    },
  },
  responses: { 200: answered, ...addOnRefused },
});

const visitMinutesRoute = opsRoute({
  method: "post",
  path: "/api/add-ons/{code}/services/{kind}/{tier}/minutes",
  summary: "How long an add-on adds to one service, from now on; null to take the add-on's own again",
  request: {
    params: Path.extend(Code.shape),
    body: {
      required: true,
      ...json(
        z
          .object({ minutes: z.union([z.number().int(), z.null()]) })
          .strict()
          .openapi("AddOnServiceMinutes"),
      ),
    },
  },
  responses: { 200: answered, ...addOnRefused },
});

/** An add-on write's answer: the services as they now stand, or why not. */
async function addOnAnswer(c: Context<AppEnv>, refusal: AddOnRefusal | null) {
  if (refusal === null) return c.json(await servicesBody(c), 200);
  c.var.log.warn("add_on_refused", { reason: refusal.refused });
  return refusal.refused === "invalid" ? refuse(c, "invalid_request", [refusal.field]) : refuse(c, "not_found");
}

export function registerOpsAddOns(app: App): void {
  app.openapi(addRoute, async (c) => {
    const added = await addAddOn(c.env.DB, { ...writeOf(c), addOn: c.req.valid("json") });
    return addOnAnswer(c, "refused" in added ? added : null);
  });

  app.openapi(changeRoute, async (c) => {
    const { code } = c.req.valid("param");
    return addOnAnswer(c, await changeAddOn(c.env.DB, { ...writeOf(c), code, change: c.req.valid("json") }));
  });

  // A package's service too: an add-on's minutes are not one of the package's figures.
  app.openapi(visitMinutesRoute, async (c) => {
    const { code, kind, tier } = c.req.valid("param");
    const minutes = c.req.valid("json").minutes;
    return addOnAnswer(c, await setAddOnVisitMinutes(c.env.DB, { ...writeOf(c), code, kind, tier, minutes }));
  });
}
