// A custom order's payment, and its refund, made outside Razorpay and recorded by ops
// (docs/decisions/0427-free-and-hand-recorded-custom-orders.md): with Money MANAGE, within the reader's places, as the
// order's refund through Razorpay is. Each answers the client's whole list, as ./custom-orders.ts does.

import { z } from "@hono/zod-openapi";
import { PAID_BY_HAND, recordCustomOrderPayment } from "../../domain/money/custom-order-payments.ts";
import { REFUND_REASONS, refundCustomOrderByHand } from "../../domain/money/custom-order-refunds.ts";
import { written } from "../../http/audit.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { opsInputs } from "../../http/ops-inputs.ts";
import { json } from "../../http/openapi.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { indiaDate } from "../../lib/india-time.ts";
import {
  ACCESS,
  cancelLink,
  draftPo,
  MISSING,
  ORDERS,
  orderPath,
  ordersAnswer,
  reachedOrder,
} from "./custom-orders.ts";

/** The reference a bank, a UPI app or a cash receipt gives: letters and digits, with . _ / - between. */
const Reference = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._/-]{3,59}$/)
  .openapi({ description: "The bank's, the UPI app's or the cash receipt's reference, kept in capitals." });

const paymentRoute = opsRoute({
  method: "post",
  path: "/api/custom-orders/{id}/payment",
  summary: "A custom order's payment made outside Razorpay, recorded: its receipt sent and its purchase order drafted",
  request: {
    ...orderPath,
    body: {
      required: true,
      ...json(
        z
          .object({
            amount: z.number().int().min(100).max(100_000_000).openapi({
              description: "What the client paid, in paise: the order's price and no other.",
            }),
            method: z.enum(PAID_BY_HAND),
            reference: Reference,
            paid_on: z.iso.date(),
          })
          .strict()
          .openapi("CustomOrderPayment"),
      ),
    },
  },
  responses: {
    200: ORDERS,
    400: errorResponse(
      "invalid_request: fields names amount for any but the order's price, or paid_on for a day ahead or before it was raised",
    ),
    403: ACCESS,
    404: MISSING,
    409: errorResponse(
      "order_state: the order is not awaiting payment; reference_used: that reference is recorded against another payment",
    ),
  },
});

const handRefundRoute = opsRoute({
  method: "post",
  path: "/api/custom-orders/{id}/refund-by-hand",
  summary: "A custom order paid by hand, its whole price paid back from the bank, recorded",
  request: {
    ...orderPath,
    body: {
      required: true,
      ...json(
        z
          .object({ reason: z.enum(REFUND_REASONS), reference: Reference, refunded_on: z.iso.date() })
          .strict()
          .openapi("CustomOrderHandRefund"),
      ),
    },
  },
  responses: {
    200: ORDERS,
    400: errorResponse("invalid_request: fields names refunded_on for a day ahead or before it was paid"),
    403: ACCESS,
    404: MISSING,
    409: errorResponse(
      "refund_not_due: the reason given does not hold, the order was not paid by hand, or it is refunded already; " +
        "reference_used: that reference is recorded against another refund",
    ),
  },
});

export function registerOpsCustomOrdersByHand(app: App): void {
  app.openapi(paymentRoute, async (c) => {
    const order = await reachedOrder(c, c.req.valid("param").id);
    if (order === null) return refuse(c, "not_found");
    const body = c.req.valid("json");
    const today = indiaDate(c.var.deps.now());
    if (body.paid_on > today || body.paid_on < indiaDate(new Date(order.raisedAt)))
      return refuse(c, "invalid_request", ["paid_on"]);
    const recorded = await recordCustomOrderPayment(
      c.env.DB,
      { ...body, orderId: order.id, reference: body.reference.toUpperCase(), paidOn: body.paid_on },
      written(c),
    );
    if (recorded.kind === "missing") return refuse(c, "not_found");
    if (recorded.kind === "wrong_amount") return refuse(c, "invalid_request", ["amount"]);
    if (recorded.kind !== "recorded") return refuse(c, recorded.kind);
    c.var.log.info("custom_order_payment_recorded", { custom_order_id: order.id, payment_id: recorded.paymentId });
    await cancelLink(c, order, recorded.linkId);
    await draftPo(c, order.id, order.personId);
    return c.json(await ordersAnswer(c, order.personId), 200);
  });

  app.openapi(handRefundRoute, async (c) => {
    const order = await reachedOrder(c, c.req.valid("param").id);
    if (order === null) return refuse(c, "not_found");
    const body = c.req.valid("json");
    const paidOn = order.paidAt === null ? null : indiaDate(new Date(order.paidAt));
    if (body.refunded_on > indiaDate(c.var.deps.now()) || (paidOn !== null && body.refunded_on < paidOn))
      return refuse(c, "invalid_request", ["refunded_on"]);
    const { customOrderGraceDays } = await opsInputs(c);
    const refunded = await refundCustomOrderByHand(
      c.env.DB,
      {
        orderId: order.id,
        reason: body.reason,
        graceDays: customOrderGraceDays,
        reference: body.reference.toUpperCase(),
        refundedOn: body.refunded_on,
      },
      written(c),
    );
    if (refunded.kind === "missing") return refuse(c, "not_found");
    if (refunded.kind === "reference_used") return refuse(c, "reference_used");
    if (refunded.kind !== "refunded") return refuse(c, "refund_not_due");
    return c.json(await ordersAnswer(c, order.personId), 200);
  });
}
