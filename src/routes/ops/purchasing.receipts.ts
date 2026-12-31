// Receipts against purchase orders, behind Access (docs/decisions/0167-receipts-and-landed-cost.md).
//
// Receiving with Operations ACT in the place the order is delivered to, closing with MANAGE. Each answers the whole of
// GET /api/purchase-orders.

import { MICRO_PER_PAISA } from "../../config/currencies.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import { closeOrder } from "../../domain/purchasing/purchase-orders.ts";
import { receiveOrder } from "../../domain/purchasing/receipts.ts";
import { placesWithin } from "../../domain/inventory/stock-places.ts";
import { routeReach } from "../../http/staff-access.ts";
import { MAX_LABELLED } from "../../domain/inventory/stock-units.ts";
import { receiptIdOf } from "../../lib/receipt-id.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { writtenUnread } from "../../http/idempotency.ts";
import { json } from "../../http/openapi.ts";
import { checkedPoints } from "../../domain/purchasing/qc-points.ts";
import { ORDERS } from "./purchasing.schemas.ts";
import { after, Note, orderPath, ordersAnswer, written } from "./purchasing.ts";

const Count = z.number().int().min(0).max(1_000_000);
const Paise = z.number().int().min(0).max(10_000_000_000);

const ReceiptSchema = z
  .object({
    lines: z
      .array(
        z
          .object({
            po_line_id: z.string().min(1).max(64),
            received: Count.openapi({ description: "Accepted into stock; a hair system's at most MAX_LABELLED." }),
            damaged: Count,
            qc_failed: Count,
            qc_failed_points: z
              .array(z.string().min(1).max(64))
              .max(20)
              .optional()
              .openapi({
                description:
                  "What a hair system's failed pieces failed, by their IDs, of the points ops check (GET /api/qc-points); needed where " +
                  "a hair system's line has qc_failed while ops check any point, and named on no other line.",
              }),
            lot_code: z.string().trim().min(1).max(40).nullable(),
            expires_on: z.iso.date().nullable(),
          })
          .strict(),
      )
      .min(1)
      .max(100),
    supplier_invoice: z.string().trim().min(1).max(60).nullable(),
    rate_micro_rupees: z
      .number()
      .int()
      .min(1)
      .max(1_000_000_000_000)
      .nullable()
      .optional()
      .openapi({
        description:
          "Micro-rupees to one whole unit of the order's currency, as Rs. 83.25 to the dollar is 83,250,000 and Rs. " +
          "0.56 to the yen 560,000; null for rupees.",
      }),
    rupee_rate: z.number().int().min(1).max(10_000_000).nullable().optional().openapi({
      description: "Deprecated: send rate_micro_rupees. Paise to one unit of the order's currency.",
    }),
    freight_paise: Paise,
    duty_paise: Paise,
    clearing_paise: Paise,
    note: Note.nullable(),
  })
  .strict()
  .openapi("PurchaseOrderReceipt");

const receiptRoute = opsRoute({
  method: "post",
  path: "/api/purchase-orders/{id}/receipts",
  summary: "What arrived of an order at the place it is delivered to, with its lots and landed cost",
  request: { ...orderPath, body: { required: true, ...json(ReceiptSchema) } },
  responses: {
    200: ORDERS,
    204: { description: "Received, but the orders could not be read again" },
    400: errorResponse(
      `invalid_request: fields names lines.N for a line not of the order or more than ${String(MAX_LABELLED)} pieces of a hair system, lines for nothing received, or rate_micro_rupees for none on an order in another currency`,
    ),
    404: errorResponse("not_found: no such order, or one delivered outside the caller's places"),
    409: errorResponse("order_state: the order is not sent or part received, or moved to another place meanwhile"),
  },
});

const closeRoute = opsRoute({
  method: "post",
  path: "/api/purchase-orders/{id}/close",
  summary: "An order part received closed short",
  request: orderPath,
  responses: {
    200: ORDERS,
    404: errorResponse("not_found: no such order"),
    409: errorResponse("order_state: the order is not part received"),
  },
});

/** The rate sent, in micro-rupees: the console's own, or a console built before it sending whole paise. */
const rateOf = (body: { rate_micro_rupees?: number | null; rupee_rate?: number | null }): number | null => {
  if (body.rate_micro_rupees !== undefined && body.rate_micro_rupees !== null) return body.rate_micro_rupees;
  return body.rupee_rate === undefined || body.rupee_rate === null ? null : body.rupee_rate * MICRO_PER_PAISA;
};

const PRESS = z.uuid();

/** The ID of the receipt this press makes, by the key it was sent under; null for a key that is no UUID, or none. */
async function pressIdOf(key: string | undefined): Promise<string | null> {
  const press = PRESS.safeParse(key);
  return press.success ? await receiptIdOf(press.data.toLowerCase()) : null;
}

export function registerOpsReceipts(app: App): void {
  app.openapi(receiptRoute, async (c) => {
    const body = c.req.valid("json");
    const received = await receiveOrder(
      c.env.DB,
      {
        poId: c.req.valid("param").id,
        lines: body.lines.map((line) => ({
          poLineId: line.po_line_id,
          received: line.received,
          damaged: line.damaged,
          qcFailed: line.qc_failed,
          qcFailedPoints: line.qc_failed_points ?? [],
          lotCode: line.lot_code,
          expiresOn: line.expires_on,
        })),
        supplierInvoice: body.supplier_invoice,
        checks: (await checkedPoints(c.env.DB)).map((point) => point.id),
        rateMicro: rateOf(body),
        extras: { freight: body.freight_paise, duty: body.duty_paise, clearing: body.clearing_paise },
        note: body.note,
        within: await placesWithin(c.env.DB, await routeReach(c)),
        pressId: await pressIdOf(c.req.header("Idempotency-Key")),
      },
      written(c),
    );
    if (!received.ok) return refuse(c, received.code, received.fields);
    try {
      return c.json(await ordersAnswer(c), 200);
    } catch (error) {
      // It is in all the same: a failure answered here would have its stock brought in twice.
      c.var.log.error("orders_not_read_after_write", { error });
      return writtenUnread(c);
    }
  });

  app.openapi(closeRoute, async (c) => after(c, await closeOrder(c.env.DB, c.req.valid("param").id, written(c))));
}
