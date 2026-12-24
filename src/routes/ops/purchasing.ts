// Purchase orders, behind Access (docs/decisions/0166-purchase-orders.md).
//
// Operations' to keep: drafting and sending with ACT, approving and cancelling with MANAGE, and changing where an
// approved order is delivered with MANAGE too. The list keeps to orders delivered to the caller's places. Every write
// answers the whole of GET's answer, so the screen follows without reading again.

import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { MAX_NOTE } from "../../config/consumables.ts";
import {
  approveOrder,
  cancelOrder,
  markSent,
  moveDelivery,
  purchaseOrder,
  purchaseOrders,
  type CustomOrderOf,
  type Only,
  type PurchaseOrder,
} from "../../domain/purchasing/purchase-orders.ts";
import { draftOrder } from "../../domain/purchasing/order-drafts.ts";
import {
  allPlaces,
  isPlaceWithin,
  placesWithin,
  WAREHOUSE,
  type StockPlace,
} from "../../domain/inventory/stock-places.ts";
import { permits, reachOf } from "../../http/staff-access.ts";
import { CLIENT_SEEN } from "../../policy/console-routes.ts";
import { need } from "../../policy/route-need.ts";
import { receiptsOf } from "../../domain/purchasing/receipts.ts";
import { allSuppliers, type Supplier } from "../../domain/purchasing/suppliers.ts";
import { poLetterhead, setPoLetterhead, type Letterhead } from "../../domain/purchasing/letterhead.ts";
import { written } from "../../http/audit.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { writtenUnread } from "../../http/idempotency.ts";
import { json } from "../../http/openapi.ts";
import { opsInputs } from "../../http/ops-inputs.ts";
import { needsSecondApproval, ownApprovalNeedsSecond } from "../../policy/purchasing.ts";
import { checkedPoints } from "../../domain/purchasing/qc-points.ts";
import { chargesGst, CIN, GSTIN } from "../../policy/suppliers.ts";
import { PlaceId } from "../schemas/stock.ts";
import { ORDERS } from "./purchasing.schemas.ts";

export const orderPath = { params: z.object({ id: z.string().min(1).max(64) }) };
const Asked = z.string().min(1).max(64).optional();
/** Orders or claims narrowed to one supplier's, as their page lists them, or to the one a link names. */
export const OnlyAsked = z.object({
  supplier: Asked.openapi({ description: "One supplier's alone, by its id; every supplier's, left out." }),
  id: Asked.openapi({ description: "One alone, by its id, however long ago it was settled." }),
});
const ACCESS = errorResponse("access_required");
const MISSING = errorResponse("not_found: no such order");
const STATE = errorResponse(
  "order_state: the order is past the step asked; same_approver: the manager who gave the first approval asked for the second",
);

const listRoute = opsRoute({
  method: "get",
  path: "/api/purchase-orders",
  summary: "Open orders and the latest settled, with the suppliers to order from",
  request: { query: OnlyAsked },
  responses: { 200: ORDERS, 403: ACCESS },
});

/** A supplier as an order names it; a retired one lists nothing to order. */
const supplierJson = (supplier: Supplier) => ({
  id: supplier.id,
  name: supplier.name,
  currency: supplier.currency,
  payment_terms_days: supplier.paymentTermsDays,
  items:
    supplier.retiredAt === null
      ? supplier.items.map((item) => ({
          consumable_code: item.code,
          unit_price: item.unitPrice,
          gst_percent: chargesGst(supplier) ? item.gstPercent : 0,
          pack_size: item.packSize,
          minimum_order: item.minimumOrder,
          lead_time_days: item.leadTimeDays,
        }))
      : [],
});

export const Note = z
  .string()
  .trim()
  .min(1)
  .max(MAX_NOTE)
  .regex(/^[^\p{Cc}]+$/u);

const letterheadRoute = opsRoute({
  method: "post",
  path: "/api/purchase-orders/letterhead",
  summary:
    "What a printed order says of us: the legal name, the registered office and CIN, the GSTIN and where the supplier delivers",
  request: {
    body: {
      required: true,
      ...json(
        z
          .object({
            legal_name: z.string().trim().min(2).max(120),
            registered_office: z.string().trim().min(5).max(400).nullable().default(null),
            cin: z.string().trim().toUpperCase().regex(CIN).nullable().default(null),
            gstin: z.string().trim().toUpperCase().regex(GSTIN).nullable(),
            deliver_to: z.string().trim().min(5).max(400),
          })
          .strict()
          .openapi("PurchaseOrderLetterhead"),
      ),
    },
  },
  responses: { 200: ORDERS, 400: errorResponse("invalid_request"), 403: ACCESS },
});

const draftRoute = opsRoute({
  method: "post",
  path: "/api/purchase-orders",
  summary: "A new order in SKUs, drafted from a supplier's list at its prices",
  request: {
    body: {
      required: true,
      ...json(
        z
          .object({
            supplier_id: z.string().min(1).max(64),
            lines: z
              .array(
                z
                  .object({
                    consumable_code: z.string().min(1).max(64),
                    quantity: z.number().int().min(1).max(1_000_000),
                  })
                  .strict(),
              )
              .min(1)
              .max(100),
            expected_on: z.iso.date().nullable(),
            note: Note.nullable(),
            delivery_place_id: PlaceId.default(WAREHOUSE).openapi({
              description:
                "The warehouse, or an open hub or stockroom with a delivery address; the warehouse when left out.",
            }),
            listed_at: z.iso.datetime().optional().openapi({
              description:
                "When the list of what to order was read (its read_at): refused where the place has been ordered one of the items since, by anyone.",
            }),
            sent_with: z.number().int().min(0).max(1000).optional().openapi({
              description:
                "With listed_at: how many of those orders were drafted by this same press, which refuse nothing.",
            }),
          })
          .strict()
          .openapi("PurchaseOrderDraft"),
      ),
    },
  },
  responses: {
    200: ORDERS,
    204: { description: "Drafted, but the orders could not be read again" },
    400: errorResponse(
      "invalid_request: fields names supplier_id for no active supplier, lines.N for a stock code it does not list or fewer than its minimum, lines.N.unit_price for one with no price yet, lines for one named twice, or delivery_place_id for a place an order may not be delivered to",
    ),
    403: ACCESS,
    409: errorResponse("already_sent: the place has been ordered one of the items since listed_at"),
  },
});

const STEP_ANSWERS = { 200: ORDERS, 403: ACCESS, 404: MISSING, 409: STATE };

const stepRoute = (step: "approve" | "send", summary: string) =>
  opsRoute({
    method: "post",
    path: `/api/purchase-orders/{id}/${step}`,
    summary,
    request: orderPath,
    responses: STEP_ANSWERS,
  });

const cancelRoute = opsRoute({
  method: "post",
  path: "/api/purchase-orders/{id}/cancel",
  summary: "An order cancelled, with why, before anything of it arrived",
  request: {
    ...orderPath,
    body: { required: true, ...json(z.object({ reason: Note }).strict().openapi("PurchaseOrderCancel")) },
  },
  responses: {
    ...STEP_ANSWERS,
    409: errorResponse(
      "order_state: the order is past the step asked; custom_order: it was raised for a client's custom order, which is cancelled from the client's page",
    ),
  },
});

const placeRoute = opsRoute({
  method: "post",
  path: "/api/purchase-orders/{id}/place",
  summary: "Where an order is delivered and received, changed before anything of it arrives",
  request: {
    ...orderPath,
    body: {
      required: true,
      ...json(z.object({ delivery_place_id: PlaceId }).strict().openapi("PurchaseOrderPlace")),
    },
  },
  responses: {
    ...STEP_ANSWERS,
    400: errorResponse(
      "invalid_request: fields names delivery_place_id for a place an order may not be delivered to, or an order carrying a custom order",
    ),
    403: errorResponse("access_required, or not_permitted: once approved, only Operations MANAGE changes it"),
    409: errorResponse("order_state: something of it has arrived, or it was cancelled"),
  },
});

/** The custom order a purchase order was drafted for, and its client, as the API names them. */
const customOrderJson = (order: CustomOrderOf) => ({
  id: order.id,
  number: order.number,
  person_id: order.personId,
  person_name: order.personName,
});

/** A receipt against an order, as the API names it; what each landed at only where costs are shown (`costed`). */
const receiptJson = (receipt: Awaited<ReturnType<typeof receiptsOf>>[number], costed: boolean) => ({
  id: receipt.id,
  received_by: receipt.receivedBy,
  received_at: receipt.receivedAt,
  supplier_invoice: receipt.supplierInvoice,
  books: receipt.books,
  books_refused: receipt.booksRefused,
  lines: receipt.lines.map((line) => ({
    po_line_id: line.poLineId,
    received: line.received,
    damaged: line.damaged,
    qc_failed: line.qcFailed,
    lot_code: line.lotCode,
    expires_on: line.expiresOn,
    landed_unit_paise: costed ? line.landedUnitPaise : null,
  })),
});

/** A place an order may name, as the API names it. */
const placeJson = (place: StockPlace) => ({
  id: place.id,
  kind: place.kind,
  name: place.name,
  active: place.active,
  delivery_address: place.deliveryAddress,
});

/** Whose the prints are, and where they ask for the goods, as the API names it. */
const letterheadJson = (letterhead: Letterhead) => ({
  legal_name: letterhead.legalName,
  registered_office: letterhead.registeredOffice,
  cin: letterhead.cin,
  gstin: letterhead.gstin,
  deliver_to: letterhead.deliverTo,
});

/** The places the caller's supply-chain View reaches; null for every place. */
export const viewedPlaces = async (c: Context<AppEnv>) =>
  placesWithin(c.env.DB, await reachOf(c, { level: "view", area: "supply_chain" }));

/** Every item with our cost; for one who reads only their own places (`theirs`), their orders' items alone, uncosted. */
function costsShown<Item extends { readonly code: string; readonly sku_cost: number }>(
  items: readonly Item[],
  theirs: readonly PurchaseOrder[] | null,
): (Omit<Item, "sku_cost"> & { sku_cost: number | null })[] {
  if (theirs === null) return [...items];
  const ordered = new Set(theirs.flatMap((order) => order.lines.map((line) => line.code)));
  return items.filter((each) => ordered.has(each.code)).map((each) => ({ ...each, sku_cost: null }));
}

/** What the print says of a line beside its price: the supplier's own code for the item, and how many SKUs its pack holds. */
function printedAs(suppliers: readonly Supplier[], supplierId: string, code: string) {
  const item = suppliers.find((each) => each.id === supplierId)?.items.find((each) => each.code === code);
  return { their_code: item?.theirCode ?? null, pack_size: item?.packSize ?? null };
}

export async function ordersAnswer(c: Context<AppEnv>, only: Only = {}) {
  const [within, clients, actsAt] = await Promise.all([
    viewedPlaces(c),
    reachOf(c, CLIENT_SEEN),
    reachOf(c, { level: "act", area: "supply_chain" }).then((reached) => placesWithin(c.env.DB, reached)),
  ]);
  const [{ orders, more }, suppliers, consumables, inputs, letterhead, places] = await Promise.all([
    purchaseOrders(c.env.DB, within, clients, only),
    allSuppliers(c.env.DB),
    c.env.DB.prepare(
      `SELECT code, name, unit, COALESCE(sku, unit) AS sku, sku_size,
         COALESCE(sku_cost_paise, unit_cost * sku_size) AS sku_cost
       FROM consumables ORDER BY name COLLATE NOCASE`,
    ).all<{ code: string; name: string; unit: string; sku: string; sku_size: number; sku_cost: number }>(),
    opsInputs(c),
    poLetterhead(c.env.DB),
    allPlaces(c.env.DB),
  ]);
  // One who sees only their own places sees the suppliers of their orders, and drafts none.
  const ordered = new Set(orders.map((order) => order.supplierId));
  const shownSuppliers = within === null ? suppliers : suppliers.filter((supplier) => ordered.has(supplier.id));
  const above = inputs.poSecondApprovalAboveRupees;
  const receipts = await receiptsOf(
    c.env.DB,
    orders.map((order) => order.id),
  );
  return {
    orders: orders.map((order) => ({
      id: order.id,
      number: order.number,
      supplier_id: order.supplierId,
      currency: order.currency,
      state: order.state,
      expected_on: order.expectedOn,
      note: order.note,
      delivery_place_id: order.deliveryPlaceId,
      gst: order.gst,
      total: order.total,
      lines: order.lines.map((line) => ({
        id: line.id,
        consumable_code: line.code,
        quantity: line.quantity,
        sku_size: line.skuSize,
        unit_price: line.unitPrice,
        gst_percent: line.gstPercent,
        received: line.received,
        hair_system: line.hairSystem,
        ...printedAs(suppliers, order.supplierId, line.code),
      })),
      drafted_by: order.draftedBy,
      drafted_at: order.draftedAt,
      approved_by: order.approvedBy,
      approved_by_name: order.approverName,
      second_approved_by: order.secondApprovedBy,
      sent_at: order.sentAt,
      cancel_reason: order.cancelReason,
      needs_second_approval:
        needsSecondApproval(order, above, inputs.poRupeesToOne) ||
        (order.state === "drafted" && ownApprovalNeedsSecond(order, order.approvedBy, inputs.poOwnApproval)),
      custom_order: order.customOrder === null ? null : customOrderJson(order.customOrder),
      receipts: receipts.filter((each) => each.poId === order.id).map((each) => receiptJson(each, within === null)),
    })),
    more,
    suppliers: shownSuppliers.map((supplier) =>
      within === null ? supplierJson(supplier) : { ...supplierJson(supplier), items: [] },
    ),
    consumables: costsShown(consumables.results, within === null ? null : orders),
    delivery_places: places.filter((place) => place.kind !== "kit" && isPlaceWithin(within, place.id)).map(placeJson),
    acts_at: actsAt === null ? null : [...actsAt],
    second_approval_above_rupees: above,
    receipt_checks: await checkedPoints(c.env.DB),
    letterhead: letterhead === null ? null : letterheadJson(letterhead),
  };
}

export { written };

export async function after(c: Context<AppEnv>, changed: Awaited<ReturnType<typeof markSent>>) {
  if (changed.ok) return c.json(await ordersAnswer(c), 200);
  return refuse(c, changed.code);
}

export function registerOpsPurchasing(app: App): void {
  app.openapi(listRoute, async (c) => {
    const { supplier, id } = c.req.valid("query");
    return c.json(await ordersAnswer(c, { supplierId: supplier, id }), 200);
  });

  app.openapi(letterheadRoute, async (c) => {
    const body = c.req.valid("json");
    const letterhead = {
      legalName: body.legal_name,
      registeredOffice: body.registered_office,
      cin: body.cin,
      gstin: body.gstin,
      deliverTo: body.deliver_to,
    };
    await setPoLetterhead(c.env.DB, letterhead, written(c));
    return c.json(await ordersAnswer(c), 200);
  });

  app.openapi(draftRoute, async (c) => {
    const body = c.req.valid("json");
    const draft = {
      supplierId: body.supplier_id,
      lines: body.lines.map((line) => ({ code: line.consumable_code, quantity: line.quantity })),
      expectedOn: body.expected_on,
      note: body.note,
      deliveryPlaceId: body.delivery_place_id,
      listedAt: body.listed_at ?? null,
      sentWith: body.sent_with ?? 0,
    };
    const drafted = await draftOrder(c.env.DB, draft, written(c));
    if (!drafted.ok) {
      return drafted.code === "already_sent" ? refuse(c, drafted.code) : refuse(c, "invalid_request", drafted.fields);
    }
    try {
      return c.json(await ordersAnswer(c), 200);
    } catch (error) {
      // It is drafted all the same: a failure answered here would have it drafted again.
      c.var.log.error("orders_not_read_after_write", { error });
      return writtenUnread(c);
    }
  });

  app.openapi(stepRoute("approve", "An approval: the first, or a second by another manager"), async (c) => {
    const { poSecondApprovalAboveRupees, poRupeesToOne, poOwnApproval } = await opsInputs(c);
    const rule = { aboveRupees: poSecondApprovalAboveRupees, rupeesToOne: poRupeesToOne, ownApproval: poOwnApproval };
    return after(c, await approveOrder(c.env.DB, c.req.valid("param").id, rule, written(c)));
  });

  app.openapi(stepRoute("send", "An approved order marked sent"), async (c) =>
    after(c, await markSent(c.env.DB, c.req.valid("param").id, written(c))),
  );

  app.openapi(placeRoute, async (c) => {
    const { id } = c.req.valid("param");
    const order = await purchaseOrder(c.env.DB, id);
    if (order === null) return refuse(c, "not_found");
    // Once approved, only one who may approve it moves it; the write holds to the state this was asked in.
    if (!["drafted", "approved", "sent"].includes(order.state)) return refuse(c, "order_state");
    const afterApproval = order.state !== "drafted";
    if (afterApproval && !(await permits(c, need("supply_chain", "manage")))) return refuse(c, "not_permitted");
    const move = { id, placeId: c.req.valid("json").delivery_place_id, afterApproval };
    const moved = await moveDelivery(c.env.DB, move, written(c));
    if (moved.ok) return c.json(await ordersAnswer(c), 200);
    return moved.code === "invalid_request" ? refuse(c, moved.code, moved.fields) : refuse(c, moved.code);
  });

  app.openapi(cancelRoute, async (c) =>
    after(c, await cancelOrder(c.env.DB, c.req.valid("param").id, c.req.valid("json").reason, written(c))),
  );
}
