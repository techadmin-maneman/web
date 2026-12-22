// Failure rates and value at risk, behind Access (docs/decisions/0188-failure-rates-and-value-at-risk.md).
//
// Failure rates read with Operations VIEW, the same in every place but for the technicians, named in the caller's places
// alone, and the suppliers, named to a caller in every place; the value at risk with MANAGE in the caller's places, since
// it values stock.

import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import { placesWithin } from "../../domain/inventory/stock-places.ts";
import { expiryRisk, failureRates, type FailureGroup } from "../../domain/inventory/stock-quality.ts";
import { jobSheet } from "../../domain/field/job-sheet-settings.ts";
import type { App } from "../../http/context.ts";
import { opsInputs } from "../../http/ops-inputs.ts";
import { json } from "../../http/openapi.ts";
import { routeReach } from "../../http/staff-access.ts";
import { addDays, indiaDate, indiaInstant } from "../../lib/india-time.ts";

const Group = z.object({
  name: z.string(),
  fitted: z.number().int(),
  failed: z.number().int(),
  rate_percent: z.number().nullable(),
});

const failuresRoute = opsRoute({
  method: "get",
  path: "/api/quality/failures",
  summary: "The labelled pieces fitted in the last year and how many failed, five ways",
  responses: {
    200: {
      description: "Failure rates",
      ...json(
        z
          .object({
            since: z.iso.date(),
            fewest_fitted: z.number().int().openapi({
              description: "How many of a group must have been fitted before its rate is marked as above the rest.",
            }),
            by_code: z.array(Group),
            by_lot: z.array(Group),
            by_supplier: z.array(Group).openapi({ description: "None for a caller whose role is not in every place." }),
            by_technician: z.array(Group),
            by_reason: z.array(Group).openapi({
              description:
                "Of every piece fitted, how many failed for each reason, by the failure list's words (ADR 0273); " +
                "fitted is all of them.",
            }),
          })
          .openapi("FailureRates"),
      ),
    },
  },
});

const riskRoute = opsRoute({
  method: "get",
  path: "/api/stock/expiry-risk",
  summary: "Each lot that will not all be used before it expires, valued at its landed cost",
  responses: {
    200: {
      description: "Value at risk",
      ...json(
        z
          .object({
            total_value: z.number().openapi({ description: "In paise." }),
            lots: z.array(
              z.object({
                place_id: z.string(),
                place: z.string(),
                consumable_code: z.string(),
                name: z.string(),
                unit: z.string(),
                lot_id: z.string(),
                lot_code: z.string(),
                expires_on: z.iso.date(),
                quantity: z.number(),
                value: z.number().openapi({ description: "In paise, at the lot's landed cost." }),
                suggestion: z.enum(["write_off", "move", "use_first"]),
                move_to: z.string().nullable(),
              }),
            ),
          })
          .openapi("ExpiryRisk"),
      ),
    },
  },
});

const groupJson = (group: FailureGroup) => ({
  name: group.name,
  fitted: group.fitted,
  failed: group.failed,
  rate_percent: group.ratePercent,
});

export function registerOpsStockQuality(app: App): void {
  app.openapi(failuresRoute, async (c) => {
    const { failure_days, fewest_fitted } = (await opsInputs(c)).stockQuality;
    const since = addDays(indiaDate(c.var.deps.now()), -failure_days);
    const sheet = await jobSheet(c.env.DB);
    const within = await placesWithin(c.env.DB, await routeReach(c));
    const reasons = [...sheet.failureReasons.items, ...sheet.failureReasons.retired];
    const rates = await failureRates(c.env.DB, since, reasons, within);
    return c.json(
      {
        since,
        fewest_fitted,
        by_code: rates.byCode.map(groupJson),
        by_lot: rates.byLot.map(groupJson),
        by_supplier: rates.bySupplier.map(groupJson),
        by_technician: rates.byTechnician.map(groupJson),
        by_reason: rates.byReason.map(groupJson),
      },
      200,
    );
  });

  app.openapi(riskRoute, async (c) => {
    const today = indiaDate(c.var.deps.now());
    const paceDays = (await opsInputs(c)).stockQuality.pace_days;
    const since = indiaInstant(addDays(today, -paceDays), "00:00").toISOString();
    const within = await placesWithin(c.env.DB, await routeReach(c));
    const lots = await expiryRisk(c.env.DB, { today, since, paceDays }, within);
    return c.json(
      {
        total_value: lots.reduce((total, lot) => total + lot.value, 0),
        lots: lots.map((lot) => ({
          place_id: lot.placeId,
          place: lot.place,
          consumable_code: lot.code,
          name: lot.name,
          unit: lot.unit,
          lot_id: lot.lotId,
          lot_code: lot.lotCode,
          expires_on: lot.expiresOn,
          quantity: lot.quantity,
          value: lot.value,
          suggestion: lot.suggestion,
          move_to: lot.moveTo,
        })),
      },
      200,
    );
  });
}
