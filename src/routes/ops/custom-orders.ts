// Custom orders, on the client's page in the console (docs/decisions/0174-custom-orders.md).
//
// Within the reader's places, as the client's page is: reading with Customer care VIEW, refunding with MANAGE, the rest
// with ACT; a free order whose purchase order is approved is cancelled with Supply chain MANAGE. Each write answers the client's whole list. Recording a payment or a refund made outside Razorpay is
// ./custom-orders.record.ts.

import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import {
  cancelCustomOrder,
  customOrder,
  customOrdersOf,
  paidFirstFit,
  raiseCustomOrder,
  specReady,
  type CustomOrder,
} from "../../domain/purchasing/custom-orders.ts";
import { customOrderNumber, sendCustomOrderLink } from "../../domain/money/custom-order-links.ts";
import { draftCustomOrderPo } from "../../domain/purchasing/custom-order-po.ts";
import { REFUND_REASONS, refundCustomOrder } from "../../domain/money/custom-order-refunds.ts";
import { opsInputs } from "../../http/ops-inputs.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { clientInReach, permits, wouldPermit } from "../../http/staff-access.ts";
import { need } from "../../policy/route-need.ts";
import { MAX_NOTE } from "../../config/consumables.ts";
import { written } from "../../http/audit.ts";
import { paymentsTab } from "../../domain/platform/alerts.ts";
import { ALERT_WORDS } from "../../config/alert-words.ts";
import { linkDepsOf } from "../../http/queue-message.ts";

const Note = z
  .string()
  .trim()
  .min(1)
  .max(MAX_NOTE)
  .regex(/^[^\p{Cc}]+$/u);

const OrderSchema = z.object({
  id: z.string(),
  number: z.number().int(),
  product: z.string(),
  base_width_in: z.number(),
  base_length_in: z.number(),
  colour: z.string(),
  grey_percent: z.number().int(),
  density_percent: z.number().int(),
  wave: z.null().optional().openapi({ deprecated: true, description: "Null, for one release." }),
  note: z.string().nullable(),
  supplier_id: z.string(),
  supplier_price: z.number().int(),
  currency: z.string(),
  amount: z.number().int().openapi({ description: "What the client pays, in paise." }),
  promised_on: z.string().nullable(),
  status: z.enum(["awaiting_payment", "paid", "ordered", "arrived", "refunded", "cancelled"]),
  refund_reason: z.enum(REFUND_REASONS).nullable(),
  short_url: z.string().nullable(),
  link_sent_at: z.string().nullable(),
  paid_at: z.string().nullable(),
  paid_by: z.enum(["free", "razorpay", "upi", "bank_transfer", "cash"]).nullable().openapi({
    description: "How it was paid: free with the client's paid first fit, by its link, or by hand; null until paid.",
  }),
  po_number: z.number().int().nullable(),
  po_id: z.string().nullable().openapi({ description: "Its purchase order, to open on Purchasing; null until paid." }),
  piece_at: z.string().nullable().openapi({
    description: "Where its piece is held once arrived: the warehouse, a stockroom or a kit; null otherwise.",
  }),
  raised_at: z.string(),
  may_cancel: z.boolean().openapi({
    description: "Whether it may still be cancelled: unpaid, or free with its purchase order still a draft.",
  }),
});

export const ORDERS = {
  description: "The client's custom orders, and the suppliers one may be raised with",
  ...json(
    z
      .object({
        orders: z.array(OrderSchema),
        suppliers: z.array(z.object({ id: z.string(), name: z.string(), currency: z.string() })),
        profile_ready: z.boolean().openapi({
          description: "Whether the client's hair profile holds every part of the spec an order is made to.",
        }),
        first_fit_paid_at: z.string().nullable().openapi({
          description:
            "When the client's first fit was paid, so an order raised now is free and ordered at once; null for a client who pays.",
        }),
      })
      .openapi("ClientCustomOrders"),
  ),
};
const clientPath = { params: z.object({ id: z.uuid() }) };
export const orderPath = { params: z.object({ id: z.string().min(1).max(64) }) };
export const ACCESS = errorResponse("access_required");
export const MISSING = errorResponse("not_found: no such client, or custom order, within the reader's places");

const listRoute = opsRoute({
  method: "get",
  path: "/api/clients/{id}/custom-orders",
  summary: "The client's custom orders, and the suppliers one may be raised with",
  request: clientPath,
  responses: { 200: ORDERS, 403: ACCESS, 404: MISSING },
});

const raiseRoute = opsRoute({
  method: "post",
  path: "/api/clients/{id}/custom-orders",
  summary:
    "A custom order raised to the client's profile, and its payment link sent; free and ordered at once for a client with a paid first fit",
  request: {
    ...clientPath,
    body: {
      required: true,
      ...json(
        z
          .object({
            supplier_id: z.string().min(1).max(64),
            supplier_price: z.number().int().min(0).max(100_000_000).openapi({
              description: "One piece from the supplier, in its currency's smallest unit.",
            }),
            amount: z
              .number()
              .int()
              .min(0)
              .max(100_000_000)
              .refine((amount) => amount === 0 || amount >= 100)
              .openapi({
                description:
                  "What the client pays, in paise: at least 100, or 0 for a client with a paid first fit. Kept as 0 for one whatever is sent.",
              }),
            promised_on: z.iso.date().nullable(),
            wave: z.string().max(20).nullish().openapi({
              deprecated: true,
              description: "Taken and not kept, for one release.",
            }),
            note: Note.nullable(),
          })
          .strict()
          .openapi("CustomOrderRaise"),
      ),
    },
  },
  responses: {
    200: ORDERS,
    400: errorResponse(
      "invalid_request: fields names profile for a hair profile missing part of the spec, supplier_id for no active supplier, or amount for 0 where the client has no paid first fit",
    ),
    403: ACCESS,
    404: MISSING,
  },
});

const stepRoute = (step: "send-link" | "cancel", summary: string) =>
  opsRoute({
    method: "post",
    path: `/api/custom-orders/{id}/${step}`,
    summary,
    request: orderPath,
    responses: {
      200: ORDERS,
      403: ACCESS,
      404: MISSING,
      409: errorResponse("order_state: the order is paid, cancelled, or free with its purchase order sent"),
    },
  });

const orderOut = (order: CustomOrder, managesSupply: boolean) => ({
  id: order.id,
  number: order.number,
  product: order.product,
  base_width_in: order.baseWidthIn,
  base_length_in: order.baseLengthIn,
  colour: order.colour,
  grey_percent: order.greyPercent,
  density_percent: order.densityPercent,
  wave: null,
  note: order.note,
  supplier_id: order.supplierId,
  supplier_price: order.supplierPrice,
  currency: order.currency,
  amount: order.amount,
  promised_on: order.promisedOn,
  status: order.status,
  short_url: order.shortUrl,
  link_sent_at: order.linkSentAt,
  paid_at: order.paidAt,
  paid_by: order.paidBy,
  po_number: order.poNumber,
  po_id: order.poId,
  piece_at: order.pieceAt,
  refund_reason: order.refundReason,
  raised_at: order.raisedAt,
  may_cancel: order.cancelledBy === "care" || (order.cancelledBy === "supply_manager" && managesSupply),
});

/** What cancelling an approved purchase order asks, as POST /api/purchase-orders/{id}/cancel asks. */
const CANCELS_APPROVED = need("supply_chain", "manage");

export async function ordersAnswer(c: Context<AppEnv>, personId: string) {
  const [orders, suppliers, profileReady, firstFitPaidAt, managesSupply] = await Promise.all([
    customOrdersOf(c.env.DB, personId),
    c.env.DB.prepare(
      "SELECT id, name, currency FROM suppliers WHERE retired_at IS NULL ORDER BY name COLLATE NOCASE",
    ).all<{ id: string; name: string; currency: string }>(),
    specReady(c.env.DB, personId),
    paidFirstFit(c.env.DB, personId),
    wouldPermit(c, CANCELS_APPROVED),
  ]);
  return {
    orders: orders.map((order) => orderOut(order, managesSupply)),
    suppliers: suppliers.results,
    profile_ready: profileReady,
    first_fit_paid_at: firstFitPaidAt,
  };
}

/** The order named, where its client is within the reader's places. */
export async function reachedOrder(c: Context<AppEnv>, id: string): Promise<CustomOrder | null> {
  const order = await customOrder(c.env.DB, id);
  if (order === null || (await clientInReach(c, order.personId)) === null) return null;
  return order;
}

/** A paid order's purchase order drafted at once, or ops told where it could not be. */
export async function draftPo(c: Context<AppEnv>, orderId: string, personId: string): Promise<void> {
  if (await draftCustomOrderPo(c.env.DB, orderId, written(c))) return;
  const order = await customOrder(c.env.DB, orderId);
  await c.var.deps.alertOnce({
    key: `custom_order_po_not_drafted:${orderId}`,
    message: ALERT_WORDS.custom_order_po_not_drafted({ order: customOrderNumber(order?.number ?? 0) }),
    link: `/clients/${personId}/pieces`,
  });
}

/** The order's Razorpay link cancelled, where it has one, or ops told it is still open. */
export async function cancelLink(c: Context<AppEnv>, order: CustomOrder, linkId: string | null): Promise<void> {
  if (linkId === null) return;
  try {
    await c.var.deps.payments.cancelPaymentLink(linkId);
  } catch (error) {
    c.var.log.warn("custom_order_link_not_cancelled", { custom_order_id: order.id, error });
    // Still open, the link can take a payment for an order no longer to be made, or paid already.
    await c.var.deps.alertOnce({
      key: `custom_order_link_not_cancelled:${order.id}`,
      message: ALERT_WORDS.custom_order_link_not_cancelled({
        order: customOrderNumber(order.number),
        link: linkId,
      }),
      link: paymentsTab(order.personId),
    });
  }
}

const refundRoute = opsRoute({
  method: "post",
  path: "/api/custom-orders/{id}/refund",
  summary: "A paid custom order refunded in full: not yet ordered, late past the grace, or failed its check",
  request: {
    ...orderPath,
    body: {
      required: true,
      ...json(
        z
          .object({ reason: z.enum(REFUND_REASONS) })
          .strict()
          .openapi("CustomOrderRefund"),
      ),
    },
  },
  responses: {
    200: ORDERS,
    403: ACCESS,
    404: MISSING,
    409: errorResponse(
      "refund_not_due: the reason given does not hold, the order was free or paid by hand, or it is refunded already; " +
        "refund_asked: another refund of its payment is or may be on its way",
    ),
    503: errorResponse("unavailable: Razorpay did not make the refund; ops are told to make it by hand"),
  },
});

export function registerOpsCustomOrders(app: App): void {
  app.openapi(refundRoute, async (c) => {
    const order = await reachedOrder(c, c.req.valid("param").id);
    if (order === null) return refuse(c, "not_found");
    const { customOrderGraceDays } = await opsInputs(c);
    const refunded = await refundCustomOrder(
      c.env.DB,
      c.var.deps,
      { orderId: order.id, reason: c.req.valid("json").reason, graceDays: customOrderGraceDays },
      written(c),
    );
    if (refunded.kind === "missing") return refuse(c, "not_found");
    if (refunded.kind === "not_due") return refuse(c, "refund_not_due");
    if (refunded.kind === "held") return refuse(c, "refund_asked");
    if (refunded.kind === "left_to_ops") return refuse(c, "unavailable");
    return c.json(await ordersAnswer(c, order.personId), 200);
  });

  app.openapi(listRoute, async (c) => {
    const { id } = c.req.valid("param");
    if ((await clientInReach(c, id)) === null) return refuse(c, "not_found");
    return c.json(await ordersAnswer(c, id), 200);
  });

  app.openapi(raiseRoute, async (c) => {
    const { id } = c.req.valid("param");
    if ((await clientInReach(c, id)) === null) return refuse(c, "not_found");
    const body = c.req.valid("json");
    const raised = await raiseCustomOrder(
      c.env.DB,
      {
        personId: id,
        supplierId: body.supplier_id,
        supplierPrice: body.supplier_price,
        amount: body.amount,
        promisedOn: body.promised_on,
        note: body.note,
      },
      written(c),
    );
    if (!raised.ok) return refuse(c, "invalid_request", raised.fields);
    if (!raised.free) await sendCustomOrderLink(c.env.DB, linkDepsOf(c), raised.id, c.var.deps.now());
    else await draftPo(c, raised.id, id);
    return c.json(await ordersAnswer(c, id), 200);
  });

  app.openapi(
    stepRoute("send-link", "A custom order's payment link sent again, where it could not be made"),
    async (c) => {
      const order = await reachedOrder(c, c.req.valid("param").id);
      if (order === null) return refuse(c, "not_found");
      if (order.status !== "awaiting_payment") return refuse(c, "order_state");
      await sendCustomOrderLink(c.env.DB, linkDepsOf(c), order.id, c.var.deps.now());
      return c.json(await ordersAnswer(c, order.personId), 200);
    },
  );

  app.openapi(
    stepRoute(
      "cancel",
      "A custom order not yet paid cancelled with its link, or a free one with its purchase order: a draft, or one approved, by Supply chain MANAGE",
    ),
    async (c) => {
      const order = await reachedOrder(c, c.req.valid("param").id);
      if (order === null) return refuse(c, "not_found");
      if (order.cancelledBy === "supply_manager" && !(await permits(c, CANCELS_APPROVED))) {
        return refuse(c, "not_permitted");
      }
      const by = (await wouldPermit(c, CANCELS_APPROVED)) ? "supply_manager" : "care";
      if (!(await cancelCustomOrder(c.env.DB, order.id, by, written(c)))) return refuse(c, "order_state");
      const linkId = await c.env.DB.prepare("SELECT razorpay_link_id FROM custom_orders WHERE id = ?1")
        .bind(order.id)
        .first<string | null>("razorpay_link_id");
      await cancelLink(c, order, linkId);
      return c.json(await ordersAnswer(c, order.personId), 200);
    },
  );
}
