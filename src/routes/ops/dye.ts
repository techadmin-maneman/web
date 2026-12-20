// Dye's minutes, behind Access (docs/decisions/0428-dye.md): how long it usually adds to a visit, and how long it adds
// to one service where that differs. Its prices are the price book's (./prices.ts). Each change is audited with it,
// and answers with every service as it now stands, as Settings · Services and fees reads them (./services.ts).

import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { setServiceDyeMinutes, setUsualDyeMinutes, type DyeRefusal } from "../../domain/booking/dye.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { answered, Path, servicesBody, writeOf } from "./services.ts";

const dyeRefused = {
  400: errorResponse("invalid_request: minutes is outside the bounds dye may take"),
  404: errorResponse("not_found: no service of that kind has that code, or its kind never takes dye"),
};

const usualDyeRoute = opsRoute({
  method: "post",
  path: "/api/dye/minutes",
  summary: "How long dye usually adds to a visit, from now on. A visit held or booked before keeps its own",
  request: {
    body: { required: true, ...json(z.object({ minutes: z.number().int() }).strict().openapi("DyeMinutes")) },
  },
  responses: { 200: answered, ...dyeRefused },
});

const serviceDyeRoute = opsRoute({
  method: "post",
  path: "/api/services/{kind}/{tier}/dye-minutes",
  summary: "How long dye adds to one service, from now on; null to take the usual again",
  request: {
    params: Path,
    body: {
      required: true,
      ...json(
        z
          .object({ minutes: z.union([z.number().int(), z.null()]) })
          .strict()
          .openapi("ServiceDyeMinutes"),
      ),
    },
  },
  responses: { 200: answered, ...dyeRefused },
});

/** A dye write's answer: the services as they now stand, or why not. */
async function dyeAnswer(c: Context<AppEnv>, refusal: DyeRefusal | null) {
  if (refusal === null) return c.json(await servicesBody(c), 200);
  c.var.log.warn("dye_refused", { reason: refusal.refused });
  return refusal.refused === "invalid" ? refuse(c, "invalid_request", [refusal.field]) : refuse(c, "not_found");
}

export function registerOpsDye(app: App): void {
  app.openapi(usualDyeRoute, async (c) =>
    dyeAnswer(c, await setUsualDyeMinutes(c.env.DB, { ...writeOf(c), minutes: c.req.valid("json").minutes })),
  );

  // A package's service too: its dye is not one of the package's figures.
  app.openapi(serviceDyeRoute, async (c) => {
    const { kind, tier } = c.req.valid("param");
    const minutes = c.req.valid("json").minutes;
    return dyeAnswer(c, await setServiceDyeMinutes(c.env.DB, { ...writeOf(c), kind, tier, minutes }));
  });
}
