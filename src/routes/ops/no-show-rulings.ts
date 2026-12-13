// Either side of ops' ruling on a no-show, behind Access (src/routes/ops/no-shows.ts rules on it).
//
// The charge is asked about once more before it is sent, with these figures, worked out as charging works them out.

import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import type { App } from "../../http/context.ts";
import { casesDecided } from "../../domain/no-shows/no-show-rulings.ts";
import { chargePreview } from "../../domain/no-shows/no-shows.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { capped, More } from "../../http/paging.ts";
import { opsInputs } from "../../http/ops-inputs.ts";
import { routeReach, withinRouteReach } from "../../http/staff-access.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { DaysQuery } from "../schemas/days.ts";

/** More than one day's rulings could run to; a longer period says where it stops. */
const LIMIT = 500;

const ChargePreviewSchema = z
  .object({
    paid: z.number().int().openapi({ description: "In paise: what was paid for the visit and not refunded." }),
    kept: z.number().int().openapi({ description: "In paise: what charging keeps of it. The rest is refunded." }),
    credit_kept: z.boolean().openapi({ description: "Whether charging keeps the credit the visit was paid with." }),
  })
  .strict()
  .openapi("NoShowChargePreview", { description: "What charging the case would do, worked out as charging does." });

const chargePreviewRoute = opsRoute({
  method: "get",
  path: "/api/no-shows/{id}/charge",
  summary: "What charging an undecided no-show would keep of the visit's payment, and refund",
  request: { params: z.object({ id: z.uuid() }) },
  responses: {
    200: { description: "What a charge would do", ...json(ChargePreviewSchema) },
    404: errorResponse("not_found: no such case in the caller's cities, or it was ruled on already"),
  },
});

const DecidedCaseSchema = z
  .object({
    id: z.uuid(),
    person: z
      .union([z.object({ id: z.uuid(), name: z.string() }).strict(), z.null()])
      .openapi({ description: "Whose visit it was; null once they have been erased." }),
    visit_date: z.union([z.iso.date(), z.null()]),
    decision: z.enum(["charged", "waived"]),
    decided_at: z.iso.datetime(),
    charge: z
      .union([
        z
          .object({
            kept: z.number().int().openapi({ description: "In paise: what the charge kept of the visit's payment." }),
            credit_spent: z.boolean().openapi({ description: "Whether the charge spent the credit the visit used." }),
          })
          .strict(),
        z.null(),
      ])
      .openapi({
        description: "What a charge took; null for a waiver, and for a charge ruled before it was recorded.",
      }),
  })
  .strict()
  .openapi("NoShowDecided");

const decidedRoute = opsRoute({
  method: "get",
  path: "/api/no-shows/decided",
  summary: "The no-shows in the caller's cities ruled on today in India, or on the days asked, the latest first",
  request: { query: z.object(DaysQuery) },
  responses: {
    200: {
      description: "The rulings, each with what it did",
      ...json(z.object({ cases: z.array(DecidedCaseSchema), more: More(LIMIT) }).strict()),
    },
    400: errorResponse("invalid_request: a day that is not one"),
  },
});

export function registerOpsNoShowRulings(app: App): void {
  app.openapi(chargePreviewRoute, async (c) => {
    const { id } = c.req.valid("param");
    if (!(await withinRouteReach(c, "no_show", id))) return refuse(c, "not_found");
    const preview = await chargePreview(c.env.DB, id, await opsInputs(c));
    if (preview === null) return refuse(c, "not_found");
    return c.json(preview, 200);
  });

  app.openapi(decidedRoute, async (c) => {
    const asked = c.req.valid("query");
    const today = { from: indiaDate(c.var.deps.now()) };
    const days = asked.from === undefined && asked.to === undefined ? today : asked;
    const read = await casesDecided(c.env.DB, days, LIMIT + 1, await routeReach(c));
    const { rows: cases, more } = capped(read, LIMIT);
    return c.json({ cases, more }, 200);
  });
}
