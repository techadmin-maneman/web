// What the weeks ahead will use, behind Access (docs/decisions/0160-demand-and-opening-counts.md).
//
// It keeps to the caller's cities: a city reached, and visits of no city found only with a role given nationally.

import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import { kitShortfalls } from "../../domain/purchasing/kit-shortfalls.ts";
import { stockDemand } from "../../domain/purchasing/stock-demand.ts";
import type { App } from "../../http/context.ts";
import { opsInputs } from "../../http/ops-inputs.ts";
import { json } from "../../http/openapi.ts";
import { reachOf } from "../../http/staff-access.ts";
import { indiaDate } from "../../lib/india-time.ts";

const DemandSchema = z
  .object({
    days: z.number().int().openapi({ description: "How far ahead the visits booked are read." }),
    demand: z.array(
      z
        .object({
          consumable_code: z.string(),
          city: z.union([z.string(), z.null()]),
          expected: z.number().int().openapi({ description: "What the visits booked are expected to use." }),
          held: z.number().int().openapi({ description: "What the city's places hold now, a kit in its city." }),
        })
        .strict(),
    ),
    at_risk: z
      .array(
        z
          .object({
            appointment_id: z.string(),
            window_start: z.iso.datetime(),
            city: z.union([z.string(), z.null()]),
            consumable_code: z.union([z.string(), z.null()]).openapi({
              description: "The hair system it needs; null where the client has no profile to match one by.",
            }),
          })
          .strict(),
      )
      .openapi({ description: "Fits booked whose hair system no place in their city holds enough of, soonest first." }),
    kits_short: z
      .array(
        z
          .object({
            technician_id: z.string(),
            technician: z.string().openapi({ description: "The technician's name." }),
            city: z.union([z.string(), z.null()]),
            consumable_code: z.string(),
            expected: z
              .number()
              .int()
              .openapi({ description: "What their visits allotted ahead are expected to use." }),
            held: z.number().int().openapi({ description: "What their kit holds now." }),
          })
          .strict(),
      )
      .openapi({
        description:
          "Each kit short of a stock code for its technician's visits already allotted (not drafts); the visits not " +
          "yet allotted are in the city's demand alone.",
      }),
  })
  .strict()
  .openapi("StockDemand");

const demandRoute = opsRoute({
  method: "get",
  path: "/api/stock/demand",
  summary: "What the next four weeks' visits will use, by city, beside what each city holds",
  responses: {
    200: { description: "The demand ahead", ...json(DemandSchema) },
  },
});

export function registerOpsStockDemand(app: App): void {
  app.openapi(demandRoute, async (c) => {
    const reached = await reachOf(c, { department: "operations", level: "view", area: "supply_chain" });
    const within = (city: string | null) =>
      reached.kind === "everywhere" || (city !== null && reached.cities.has(city));
    const days = (await opsInputs(c)).stockWatch.demand_days;
    const today = indiaDate(c.var.deps.now());
    const [{ demand, atRisk }, kits] = await Promise.all([
      stockDemand(c.env.DB, today, days),
      kitShortfalls(c.env.DB, today, days),
    ]);
    return c.json(
      {
        days,
        demand: demand
          .filter((row) => within(row.city))
          .map((row) => ({ consumable_code: row.code, city: row.city, expected: row.expected, held: row.held })),
        at_risk: atRisk
          .filter((fit) => within(fit.city))
          .map((fit) => ({
            appointment_id: fit.appointmentId,
            window_start: fit.date,
            city: fit.city,
            consumable_code: fit.code,
          })),
        kits_short: kits
          .filter((kit) => within(kit.city))
          .map((kit) => ({
            technician_id: kit.technicianId,
            technician: kit.name,
            city: kit.city,
            consumable_code: kit.code,
            expected: kit.expected,
            held: kit.held,
          })),
      },
      200,
    );
  });
}
