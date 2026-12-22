// The supply plan, behind Access (docs/decisions/0180-supply-plan.md).
//
// Read with Operations VIEW, decided and drafted with MANAGE. Each write answers the whole of GET's answer.

import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { MAX_NOTE } from "../../config/consumables.ts";
import { draftPlan } from "../../domain/purchasing/supply-plan.ts";
import { leadsPastHorizon } from "../../domain/purchasing/lead-horizon.ts";
import { approvePlanLine, planLines, rejectPlanLine, type Decided } from "../../domain/purchasing/supply-plan-lines.ts";
import { written } from "../../http/audit.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { opsInputs } from "../../http/ops-inputs.ts";

const LineSchema = z.object({
  id: z.string(),
  kind: z.enum(["transfer", "order"]),
  consumable_code: z.string(),
  name: z.string(),
  unit: z.string().openapi({ description: "What one is counted in: strip, ml, sachet." }),
  sku: z.string().openapi({ description: "What it is sent and ordered in: bottle, pack, roll." }),
  sku_size: z.number().int().openapi({ description: "How many units one SKU holds." }),
  city: z.string().nullable(),
  from: z.string().nullable(),
  to: z.string().nullable(),
  to_kit: z.boolean().openapi({ description: "Whether it goes to a technician's kit, which `to` names by them." }),
  supplier: z.string().nullable(),
  unit_price: z.number().int().nullable().openapi({
    description:
      "An order's price for one SKU before GST, in its currency's smallest unit; null where the supplier lists none.",
  }),
  currency: z.string().nullable().openapi({ description: "The supplier's, for an order." }),
  proposed: z.number().int().openapi({ description: "In SKUs." }),
  quantity: z.number().int().nullable().openapi({ description: "In SKUs, as approved." }),
  usable: z.number().int().openapi({ description: "In units, as are need and safety." }),
  need: z.number(),
  safety: z.number(),
  state: z.enum(["proposed", "approved", "rejected"]),
  reject_reason: z.string().nullable(),
  po_number: z.number().int().nullable(),
});

const PLAN = {
  description: "The supply plan",
  ...json(
    z
      .object({
        lines: z.array(LineSchema),
        past_horizon: z
          .array(
            z
              .object({
                code: z.string(),
                name: z.string(),
                lead_time_days: z.number().int(),
                days_needed: z.number().int().openapi({ description: "Its lead time and a period, in whole periods" }),
              })
              .strict(),
          )
          .openapi({ description: "Each stock code whose supplier's lead time, and a period, runs past the forecast" }),
        forecast_days: z.number().int().openapi({ description: "How many days ahead the forecast looks" }),
      })
      .openapi("SupplyPlan"),
  ),
};
const ACCESS = errorResponse("access_required");
const linePath = { params: z.object({ id: z.string().min(1).max(64) }) };
const LINE_ANSWERS = {
  200: PLAN,
  400: errorResponse("invalid_request: fields names what the move was refused for, as stock moved since"),
  403: ACCESS,
  404: errorResponse("not_found: no such line"),
  409: errorResponse("order_state: the line is decided already"),
};

const planRoute = opsRoute({
  method: "get",
  path: "/api/supply-plan",
  summary: "The latest supply plan, each line with the figures behind it",
  responses: { 200: PLAN, 403: ACCESS },
});

const draftRoute = opsRoute({
  method: "post",
  path: "/api/supply-plan/draft",
  summary: "The supply plan drafted again now, from the latest forecast",
  responses: { 200: PLAN, 403: ACCESS, 409: errorResponse("order_state: no forecast has run yet") },
});

const approveRoute = opsRoute({
  method: "post",
  path: "/api/supply-plan/lines/{id}/approve",
  summary: "A proposal approved at a quantity of SKUs: its transfer sent, or its order drafted",
  request: {
    ...linePath,
    body: {
      required: true,
      ...json(
        z
          .object({ quantity: z.number().int().min(1).max(1_000_000) })
          .strict()
          .openapi("PlanLineApproval"),
      ),
    },
  },
  responses: LINE_ANSWERS,
});

const rejectRoute = opsRoute({
  method: "post",
  path: "/api/supply-plan/lines/{id}/reject",
  summary: "A proposal rejected, with why",
  request: {
    ...linePath,
    body: {
      required: true,
      ...json(
        z
          .object({ reason: z.string().trim().min(1).max(MAX_NOTE) })
          .strict()
          .openapi("PlanLineRejection"),
      ),
    },
  },
  responses: LINE_ANSWERS,
});

async function planAnswer(c: Context<AppEnv>) {
  const { planningPeriodDays, planningHorizonPeriods } = await opsInputs(c);
  const [lines, pastHorizon] = await Promise.all([
    planLines(c.env.DB, c.var.deps.now()),
    leadsPastHorizon(c.env.DB, { periodDays: planningPeriodDays, horizonPeriods: planningHorizonPeriods }),
  ]);
  return {
    past_horizon: pastHorizon,
    forecast_days: planningPeriodDays * planningHorizonPeriods,
    lines: lines.map((line) => ({
      id: line.id,
      kind: line.kind,
      consumable_code: line.code,
      name: line.name,
      unit: line.unit,
      sku: line.sku,
      sku_size: line.skuSize,
      city: line.city,
      from: line.from,
      to: line.to,
      to_kit: line.toKit,
      supplier: line.supplier,
      unit_price: line.unitPrice,
      currency: line.currency,
      proposed: line.proposed,
      quantity: line.quantity,
      usable: line.usable,
      need: line.need,
      safety: line.safety,
      state: line.state,
      reject_reason: line.rejectReason,
      po_number: line.poNumber,
    })),
  };
}

async function after(c: Context<AppEnv>, decided: Decided) {
  if (!decided.ok) return refuse(c, decided.code, decided.fields);
  return c.json(await planAnswer(c), 200);
}

export function registerOpsSupplyPlan(app: App): void {
  app.openapi(planRoute, async (c) => c.json(await planAnswer(c), 200));

  app.openapi(draftRoute, async (c) => {
    const run = await c.env.DB.prepare(
      "SELECT id FROM forecast_runs INDEXED BY forecast_runs_by_day ORDER BY run_on DESC LIMIT 1",
    ).first<string>("id");
    if (run === null) return refuse(c, "order_state");
    const { planningPeriodDays } = await opsInputs(c);
    await draftPlan(c.env.DB, run, c.var.deps.now(), planningPeriodDays);
    return c.json(await planAnswer(c), 200);
  });

  app.openapi(approveRoute, async (c) =>
    after(c, await approvePlanLine(c.env.DB, c.req.valid("param").id, c.req.valid("json").quantity, written(c))),
  );

  app.openapi(rejectRoute, async (c) =>
    after(c, await rejectPlanLine(c.env.DB, c.req.valid("param").id, c.req.valid("json").reason, written(c))),
  );
}
