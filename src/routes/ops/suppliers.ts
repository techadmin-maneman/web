// Suppliers, behind Access (docs/decisions/0165-suppliers.md).
//
// Admin's to keep. Every write answers the whole of GET's answer, so the screen follows without reading again.

import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import {
  allSuppliers,
  addSupplier,
  changeSupplier,
  putBackSupplierItem,
  retireSupplier,
  setSupplierItem,
  takeOffSupplierItem,
  undoSupplierRetirement,
  addSupplierItems,
} from "../../domain/purchasing/suppliers.ts";
import { written } from "../../http/audit.ts";
import { GST_RATES } from "../../config/gst.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { COUNTRY, CURRENCY, GSTIN, SUPPLIER_BOUNDS } from "../../policy/suppliers.ts";
import { TakenOffSchema, UNDO_LATE, UNDO_WRONG, UndoBody } from "../schemas/taken-off.ts";

const Words = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^\p{Cc}]+$/u);

const Days = (max: number) => z.number().int().min(0).max(max);

const SupplierFieldsSchema = z
  .object({
    name: Words(80),
    gstin: z.string().regex(GSTIN).nullable().openapi({ description: "India's GST number; null for none." }),
    country: z.string().regex(COUNTRY).openapi({ description: "ISO 3166 alpha-2, as IN." }),
    currency: z.string().regex(CURRENCY).openapi({ description: "ISO 4217, as INR: the one its invoices are in." }),
    contact_name: Words(80).nullable(),
    contact_phone: z
      .string()
      .regex(/^\+[1-9]\d{6,14}$/)
      .nullable(),
    contact_email: z.email().max(120).nullable(),
    payment_terms_days: Days(SUPPLIER_BOUNDS.paymentTermsDays),
    warranty_days: Days(SUPPLIER_BOUNDS.warrantyDays).openapi({
      description: "How long after a piece is fitted the supplier takes it back if it fails; nought for none.",
    }),
  })
  .strict();

const ItemSchema = z
  .object({
    consumable_code: z.string().min(1).max(64),
    their_code: Words(40).nullable(),
    unit_price: z
      .number()
      .int()
      .min(0)
      .max(SUPPLIER_BOUNDS.unitPrice)
      .nullable()
      .openapi({
        description:
          "One SKU's price before GST, in the supplier's currency, in its smallest unit: paise for rupees. Null until " +
          "filled in; a purchase order refuses the item until it is.",
      }),
    gst_percent: z
      .number()
      .refine((percent) => GST_RATES.includes(percent))
      .default(0)
      .openapi({ description: "The GST charged on it, one of gst_rates; charged only by a supplier with a GSTIN." }),
    pack_size: z.number().int().min(1).max(SUPPLIER_BOUNDS.packSize),
    minimum_order: z.number().int().min(1).max(SUPPLIER_BOUNDS.minimumOrder),
    lead_time_days: Days(SUPPLIER_BOUNDS.leadTimeDays)
      .nullable()
      .openapi({ description: "As the supplier promises; null until filled in." }),
  })
  .strict();

/** What taking one off answers as its `undo`: every figure it had, and what its price was agreed for. */
const ItemTakenOffSchema = ItemSchema.extend({
  priced_for: z
    .object({ sku: z.string().max(100), sku_size: z.number().int().min(1), currency: z.string().max(3) })
    .strict()
    .optional(),
}).openapi("SupplierItem");

const AddItemsSchema = z
  .object({
    consumable_codes: z
      .array(z.string().min(1).max(64))
      .min(1)
      .max(SUPPLIER_BOUNDS.itemsAtOnce)
      .refine((codes) => new Set(codes).size === codes.length, "Each stock code once.")
      .openapi({ description: "Stock codes put on the list with their price and lead time left to fill in." }),
  })
  .strict();

const Text = z.string();
const MaybeText = z.union([z.string(), z.null()]);

const SuppliersSchema = z
  .object({
    suppliers: z.array(
      z
        .object({
          id: Text,
          name: Text,
          gstin: MaybeText,
          country: Text,
          currency: Text,
          contact_name: MaybeText,
          contact_phone: MaybeText,
          contact_email: MaybeText,
          payment_terms_days: z.number().int(),
          warranty_days: z.number().int(),
          retired_at: z.union([z.iso.datetime(), z.null()]),
          items: z.array(
            z
              .object({
                consumable_code: Text,
                their_code: MaybeText,
                unit_price: z.union([z.number().int(), z.null()]).openapi({
                  description:
                    "One SKU's, before GST, in the supplier's currency, its smallest unit; null till filled.",
                }),
                gst_percent: z.number().int(),
                pack_size: z.number().int(),
                minimum_order: z.number().int(),
                lead_time_days: z.union([z.number().int(), z.null()]),
              })
              .strict(),
          ),
        })
        .strict(),
    ),
    consumables: z
      .array(
        z
          .object({ code: z.string(), name: z.string(), unit: z.string(), sku: z.string(), sku_size: z.number().int() })
          .strict(),
      )
      .openapi({ description: "Every stock code, by name, for a supplier's items to name." }),
    gst_rates: z.array(z.number()).openapi({ description: "The GST rates an item may carry, in percent." }),
    undo: TakenOffSchema.optional(),
    // Without the pattern of a box: an answer says what is kept.
    undo_item: ItemTakenOffSchema.extend({ their_code: z.string().nullable() })
      .openapi("SupplierItemTakenOff", { description: "One taken off, to be sent back as it is." })
      .optional(),
  })
  .strict()
  .openapi("Suppliers");

const SUPPLIERS = { description: "Every supplier", ...json(SuppliersSchema) };
const supplierPath = { params: z.object({ id: z.string().min(1).max(64) }) };
const REFUSED = errorResponse(
  "invalid_request: fields names name for one another supplier has, id for no such supplier, or consumable_code for none",
);
const ADMIN = errorResponse("access_required");

const listRoute = opsRoute({
  method: "get",
  path: "/api/suppliers",
  summary: "Every supplier, by name, with what each supplies",
  responses: { 200: SUPPLIERS, 403: ADMIN },
});

const addRoute = opsRoute({
  method: "post",
  path: "/api/suppliers",
  summary: "A new supplier",
  request: { body: { required: true, ...json(SupplierFieldsSchema.openapi("SupplierFields")) } },
  responses: { 200: SUPPLIERS, 400: REFUSED, 403: ADMIN },
});

const changeRoute = opsRoute({
  method: "post",
  path: "/api/suppliers/{id}",
  summary: "A supplier's record changed",
  request: { ...supplierPath, body: { required: true, ...json(SupplierFieldsSchema) } },
  responses: { 200: SUPPLIERS, 400: REFUSED, 403: ADMIN },
});

const NO_SUPPLIER = errorResponse("not_found: no such supplier");

const retireRoute = opsRoute({
  method: "post",
  path: "/api/suppliers/{id}/retire",
  summary: "A supplier taken off new orders",
  request: supplierPath,
  responses: { 200: SUPPLIERS, 403: ADMIN, 404: NO_SUPPLIER },
});

const restoreRoute = opsRoute({
  method: "post",
  path: "/api/suppliers/{id}/restore",
  summary: "A retired supplier put back; with undo, as it stood before that retirement",
  request: { ...supplierPath, body: UndoBody },
  responses: {
    200: SUPPLIERS,
    400: errorResponse(UNDO_WRONG),
    403: ADMIN,
    404: NO_SUPPLIER,
    409: errorResponse(UNDO_LATE),
  },
});

const itemRoute = opsRoute({
  method: "post",
  path: "/api/suppliers/{id}/items",
  summary:
    "What a supplier supplies of one stock code, set afresh; with priced_for, one taken off put back by its Undo",
  request: { ...supplierPath, body: { required: true, ...json(ItemTakenOffSchema) } },
  responses: {
    200: SUPPLIERS,
    400: REFUSED,
    403: ADMIN,
    404: errorResponse("not_found: with priced_for, the supplier or the stock code is gone"),
    409: errorResponse(UNDO_LATE),
  },
});

const addItemsRoute = opsRoute({
  method: "post",
  path: "/api/suppliers/{id}/items/add",
  summary: "Stock codes put on a supplier's list together, their figures left to fill in",
  request: { ...supplierPath, body: { required: true, ...json(AddItemsSchema.openapi("SupplierItemsAdded")) } },
  responses: { 200: SUPPLIERS, 400: REFUSED, 403: ADMIN },
});

const removeRoute = opsRoute({
  method: "post",
  path: "/api/suppliers/{id}/items/{code}/remove",
  summary: "A stock code taken off a supplier's list",
  request: { params: z.object({ id: z.string().min(1).max(64), code: z.string().min(1).max(64) }) },
  responses: { 200: SUPPLIERS, 400: REFUSED, 403: ADMIN },
});

async function suppliersAnswer(c: Context<AppEnv>) {
  const [suppliers, consumables] = await Promise.all([
    allSuppliers(c.env.DB),
    c.env.DB.prepare(
      "SELECT code, name, unit, COALESCE(sku, unit) AS sku, sku_size FROM consumables ORDER BY name COLLATE NOCASE",
    ).all<{ code: string; name: string; unit: string; sku: string; sku_size: number }>(),
  ]);
  return {
    suppliers: suppliers.map((supplier) => ({
      id: supplier.id,
      name: supplier.name,
      gstin: supplier.gstin,
      country: supplier.country,
      currency: supplier.currency,
      contact_name: supplier.contactName,
      contact_phone: supplier.contactPhone,
      contact_email: supplier.contactEmail,
      payment_terms_days: supplier.paymentTermsDays,
      warranty_days: supplier.warrantyDays,
      retired_at: supplier.retiredAt,
      items: supplier.items.map((item) => ({
        consumable_code: item.code,
        their_code: item.theirCode,
        unit_price: item.unitPrice,
        gst_percent: item.gstPercent,
        pack_size: item.packSize,
        minimum_order: item.minimumOrder,
        lead_time_days: item.leadTimeDays,
      })),
    })),
    consumables: consumables.results,
    gst_rates: [...GST_RATES],
  };
}

const fieldsOf = (body: z.infer<typeof SupplierFieldsSchema>) => ({
  name: body.name,
  gstin: body.gstin,
  country: body.country,
  currency: body.currency,
  contactName: body.contact_name,
  contactPhone: body.contact_phone,
  contactEmail: body.contact_email,
  paymentTermsDays: body.payment_terms_days,
  warrantyDays: body.warranty_days,
});

export function registerOpsSuppliers(app: App): void {
  app.openapi(listRoute, async (c) => c.json(await suppliersAnswer(c), 200));

  app.openapi(addRoute, async (c) => {
    const added = await addSupplier(c.env.DB, fieldsOf(c.req.valid("json")), written(c));
    if (!added.ok) return refuse(c, "invalid_request", added.fields);
    return c.json(await suppliersAnswer(c), 200);
  });

  app.openapi(changeRoute, async (c) => {
    const changed = await changeSupplier(c.env.DB, c.req.valid("param").id, fieldsOf(c.req.valid("json")), written(c));
    if (!changed.ok) return refuse(c, "invalid_request", changed.fields);
    return c.json(await suppliersAnswer(c), 200);
  });

  app.openapi(retireRoute, async (c) => {
    const done = await retireSupplier(c.env.DB, c.req.valid("param").id, true, written(c));
    if (done === "not_found") return refuse(c, "not_found");
    return c.json({ ...(await suppliersAnswer(c)), undo: done ?? undefined }, 200);
  });

  app.openapi(restoreRoute, async (c) => {
    const { id } = c.req.valid("param");
    const { undo } = c.req.valid("json");
    const back =
      undo === undefined
        ? await retireSupplier(c.env.DB, id, false, written(c))
        : await undoSupplierRetirement(c.env.DB, id, undo, written(c));
    if (back === "not_found" || back === "not_changeable") return refuse(c, back);
    return c.json(await suppliersAnswer(c), 200);
  });

  app.openapi(itemRoute, async (c) => {
    const body = c.req.valid("json");
    const item = {
      theirCode: body.their_code,
      unitPrice: body.unit_price,
      gstPercent: body.gst_percent,
      packSize: body.pack_size,
      minimumOrder: body.minimum_order,
      leadTimeDays: body.lead_time_days,
    };
    const { id: supplierId } = c.req.valid("param");
    if (body.priced_for !== undefined) {
      const back = { supplierId, item: { code: body.consumable_code, ...item }, for: body.priced_for };
      const put = await putBackSupplierItem(c.env.DB, back, written(c));
      return put === "restored" ? c.json(await suppliersAnswer(c), 200) : refuse(c, put);
    }
    const set = { supplierId, code: body.consumable_code, item };
    const done = await setSupplierItem(c.env.DB, set, written(c));
    if (!done.ok) return refuse(c, "invalid_request", done.fields);
    return c.json(await suppliersAnswer(c), 200);
  });

  app.openapi(addItemsRoute, async (c) => {
    const add = { supplierId: c.req.valid("param").id, codes: c.req.valid("json").consumable_codes };
    const done = await addSupplierItems(c.env.DB, add, written(c));
    if (!done.ok) return refuse(c, "invalid_request", done.fields);
    return c.json(await suppliersAnswer(c), 200);
  });

  app.openapi(removeRoute, async (c) => {
    const { id, code } = c.req.valid("param");
    const took = await takeOffSupplierItem(c.env.DB, { supplierId: id, code }, written(c));
    const undo_item =
      took === null ? undefined : { consumable_code: code, ...took.figures, priced_for: took.pricedFor };
    return c.json({ ...(await suppliersAnswer(c)), undo_item }, 200);
  });
}
