// The consumables ops keep, and what each service is expected to use, behind Access
// (docs/decisions/0087-consumables-and-stock.md).
//
// A change here needs no release. Each records the Access identity behind it,
// with what it changed, in the same batch as the change (ADR 0031). Every
// write answers the whole of GET's answer, so the screen follows it without
// reading again.

import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { CONSUMABLE_BOUNDS, CONSUMABLE_NAME, CONSUMABLE_UNIT } from "../../config/consumables.ts";
import { VISIT_TYPES } from "../../config/visit-types.ts";
import {
  addConsumable,
  allConsumables,
  changeConsumable,
  isOffered,
  deleteConsumable,
  retireConsumable,
  undoRetirement,
  type Consumable,
} from "../../domain/inventory/consumables.ts";
import { expectedUse, servicesForUse, setExpectedUse } from "../../domain/inventory/expected-use.ts";
import { hairSystemSpecs, type HairSystemSpec } from "../../domain/inventory/hair-systems.ts";
import { closeStaleLowStock } from "../../domain/inventory/low-stock.ts";
import { written } from "../../http/audit.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { PRICE_TIER } from "../../policy/services.ts";
import { Level, ShelfLife, SkuSize, UnitCost } from "../schemas/consumables.ts";
import { TakenOffSchema, UNDO_LATE, UNDO_WRONG, UndoBody } from "../schemas/taken-off.ts";

const Name = z.string().trim().regex(CONSUMABLE_NAME).openapi({
  description: "A letter or a digit first, then letters, digits, spaces and . , ' ( ) & / + % -; at most 60.",
});
const Unit = z
  .string()
  .trim()
  .regex(CONSUMABLE_UNIT)
  .openapi({ description: "strip, ml, sachet: at most 20 letters." });

const Sku = z
  .string()
  .trim()
  .toLowerCase()
  .regex(CONSUMABLE_UNIT)
  .openapi({ description: "What it is bought and sent in: bottle, pack, roll." });

const HairSystemSpecSchema = z
  .object({
    product: z.string().openapi({ description: "The tier of the first-fit service it is sold as." }),
    base_width_in: z.number(),
    base_length_in: z.number(),
    colour: z.string(),
    grey_percent: z.number().int(),
    density_percent: z.number().int(),
  })
  .strict()
  .openapi("HairSystemSpec", {
    description: "What a hair system's stock code is made to, matched exactly against a client's hair profile.",
  });

const ConsumableSchema = z
  .object({
    code: z.string(),
    name: z.string(),
    unit: z.string(),
    tool: z.boolean().openapi({ description: "A technicians' tool, each piece labelled; no job uses it up." }),
    sku: z.string().openapi({ description: "What it is bought and sent in: bottle, pack, roll." }),
    sku_size: z.number().int().openapi({ description: "How many of its units one SKU holds." }),
    sku_cost: z.number().int().openapi({ description: "In paise, for one SKU. Ours alone: no invoice carries it." }),
    reorder_kit: z.union([z.number().int(), z.null()]).openapi({
      description: "A kit is low at or below this, in the consumable's unit; null for no level.",
    }),
    reorder_central: z.union([z.number().int(), z.null()]).openapi({
      description: "The warehouse is low at or below this; null for no level.",
    }),
    reorder_store: z.union([z.number().int(), z.null()]).openapi({
      description: "A city stockroom or a hub is low at or below this; null tells nothing of a store.",
    }),
    retired_from: z.union([z.iso.date(), z.null()]).openapi({
      description: "The day in India it is no longer offered from; null while it is.",
    }),
    offered: z.boolean().openapi({ description: "Whether the technician app offers it today." }),
    shelf_life_days: z.union([z.number().int(), z.null()]).openapi({
      description:
        "Days from delivery to expiry, for a lot the supplier gives none; null for one that does not expire.",
    }),
    hair_system: z.union([HairSystemSpecSchema, z.null()]).openapi({
      description: "A hair system's spec, counted in pieces and taken by the piece step; null for a consumable.",
    }),
  })
  .strict()
  .openapi("Consumable");

const ExpectedSchema = z.object({ code: z.string(), quantity: z.number().int() }).strict();

const ServiceUseSchema = z
  .object({
    visit_type: z.enum(VISIT_TYPES),
    tier: z.string(),
    name: z.string().openapi({ description: "The service's name, as the console names it." }),
    retired_date: z.union([z.iso.date(), z.null()]).openapi({
      description:
        "India's date it is retired from, for a service no longer offered: a visit sold before is still done, and " +
        "reads what it uses. Null while it is offered.",
    }),
    expected: z.array(ExpectedSchema).openapi({ description: "What it is expected to use, by the consumable's name." }),
  })
  .strict()
  .openapi("ServiceUse", {
    description:
      "A service the console holds: a kind of visit at a tier (docs/decisions/0085-services-ops-can-edit.md).",
  });

const ConsumablesSchema = z
  .object({
    consumables: z.array(ConsumableSchema).openapi({ description: "Every consumable, retired ones too, by name." }),
    services: z.array(ServiceUseSchema),
    today: z.iso.date(),
    max_unit_cost: z.number().int(),
    max_expected: z.number().int(),
    max_reorder_level: z.number().int(),
    undo: TakenOffSchema.optional(),
  })
  .strict()
  .openapi("Consumables");

const CONSUMABLES = { description: "Every consumable and each service's expected use", ...json(ConsumablesSchema) };
const REFUSED = errorResponse("invalid_request: fields names what was refused, such as a name already taken");

const consumablesRoute = opsRoute({
  method: "get",
  path: "/api/consumables",
  summary: "Every consumable, and what each service is expected to use",
  responses: { 200: CONSUMABLES },
});

const addRoute = opsRoute({
  method: "post",
  path: "/api/consumables",
  summary: "Add a consumable. The technician app offers it from now on",
  request: {
    body: {
      required: true,
      ...json(
        z
          .object({
            name: Name,
            unit: Unit.optional().openapi({ description: "piece where none is given." }),
            tool: z.boolean().optional().openapi({ description: "A tool is counted in pieces, and takes no levels." }),
            sku: Sku.optional().openapi({ description: "Its unit where none is given." }),
            sku_size: SkuSize.optional().openapi({ description: "1 where none is given." }),
            sku_cost: UnitCost,
            reorder_kit: Level.optional(),
            reorder_central: Level.optional(),
            reorder_store: Level.optional(),
            shelf_life_days: ShelfLife.optional(),
          })
          .strict()
          .openapi("NewConsumable"),
      ),
    },
  },
  responses: { 200: CONSUMABLES, 400: REFUSED },
});

const code = z.object({ code: z.string().min(1).max(64) });

const changeRoute = opsRoute({
  method: "post",
  path: "/api/consumables/{code}",
  summary:
    "Rename a consumable, or change its unit, its SKU, its cost, its reorder levels or its shelf life. Only the fields sent change",
  request: {
    params: code,
    body: {
      required: true,
      ...json(
        z
          .object({
            name: Name.optional(),
            unit: Unit.optional(),
            sku: Sku.optional(),
            sku_size: SkuSize.optional(),
            sku_cost: UnitCost.optional(),
            reorder_kit: Level.optional(),
            reorder_central: Level.optional(),
            reorder_store: Level.optional(),
            shelf_life_days: ShelfLife.optional(),
          })
          .strict()
          .openapi("ConsumableChange"),
      ),
    },
  },
  responses: {
    200: CONSUMABLES,
    400: REFUSED,
    404: errorResponse("not_found: no such consumable"),
  },
});

const retireRoute = opsRoute({
  method: "post",
  path: "/api/consumables/{code}/retire",
  summary: "Stop offering a consumable from a day. Nothing already recorded moves",
  request: {
    params: code,
    body: { required: true, ...json(z.object({ from: z.iso.date() }).strict().openapi("ConsumableRetirement")) },
  },
  responses: {
    200: CONSUMABLES,
    400: errorResponse("invalid_request: fields names from, a day before today"),
    404: errorResponse("not_found: no such consumable"),
  },
});

const restoreRoute = opsRoute({
  method: "post",
  path: "/api/consumables/{code}/restore",
  summary: "Offer a retired consumable again; with undo, as it stood before that retirement",
  request: { params: code, body: UndoBody },
  responses: {
    200: CONSUMABLES,
    400: errorResponse(UNDO_WRONG),
    404: errorResponse("not_found: no such consumable"),
    409: errorResponse(UNDO_LATE),
  },
});

const deleteRoute = opsRoute({
  method: "post",
  path: "/api/consumables/{code}/delete",
  summary: "Delete a consumable or a tool added by mistake, while nothing names it",
  request: { params: code },
  responses: {
    200: CONSUMABLES,
    404: errorResponse("not_found: no such consumable"),
    409: errorResponse(
      "has_pieces: a tool with labelled pieces; has_stock: it is in stock or has been; used_on_visit: a visit used " +
        "it; has_orders: a purchase order names it; supplier_lists: a supplier lists it; in_use: a kit template, an " +
        "add-on, a count or the supply plan names it; retire it instead",
    ),
  },
});

const usageRoute = opsRoute({
  method: "post",
  path: "/api/service-usage",
  summary: "What one service is expected to use. The whole list: a consumable left out is expected no more",
  request: {
    body: {
      required: true,
      ...json(
        z
          .object({
            visit_type: z.enum(VISIT_TYPES),
            tier: z.string().regex(PRICE_TIER),
            items: z
              .array(
                z
                  .object({
                    code: z.string().min(1).max(64),
                    quantity: z.number().int().min(1).max(CONSUMABLE_BOUNDS.maxExpected),
                  })
                  .strict(),
              )
              .max(50),
          })
          .strict()
          .openapi("ServiceUsage"),
      ),
    },
  },
  responses: {
    200: CONSUMABLES,
    400: errorResponse(
      "invalid_request: fields names tier for a service the console does not hold, or items.N.code for a " +
        "consumable nobody added or one named twice",
    ),
  },
});

const specBody = (spec: HairSystemSpec) => ({
  product: spec.product,
  base_width_in: spec.baseWidthIn,
  base_length_in: spec.baseLengthIn,
  colour: spec.colour,
  grey_percent: spec.greyPercent,
  density_percent: spec.densityPercent,
});

function consumableBody(consumable: Consumable, today: string, spec: HairSystemSpec | undefined) {
  return {
    code: consumable.code,
    name: consumable.name,
    unit: consumable.unit,
    tool: consumable.tool,
    sku: consumable.sku,
    sku_size: consumable.skuSize,
    sku_cost: consumable.skuCost,
    reorder_kit: consumable.reorderKit,
    reorder_central: consumable.reorderCentral,
    reorder_store: consumable.reorderStore,
    retired_from: consumable.retiredDate,
    offered: isOffered(consumable, today),
    shelf_life_days: consumable.shelfLifeDays,
    hair_system: spec === undefined ? null : specBody(spec),
  };
}

/** What a tool is counted and bought in. */
const PIECE = { unit: "piece", sku: "piece", skuSize: 1 } as const;

/** GET's answer, which every write answers too. */
async function answer(c: Context<AppEnv>) {
  const db = c.env.DB;
  const today = indiaDate(c.var.deps.now());
  const [consumables, services, expected, specs] = await Promise.all([
    allConsumables(db),
    servicesForUse(db),
    expectedUse(db),
    hairSystemSpecs(db),
  ]);
  return {
    consumables: consumables.map((consumable) => consumableBody(consumable, today, specs.get(consumable.code))),
    services: services.map((service) => ({
      visit_type: service.visitType,
      tier: service.tier,
      name: service.name,
      retired_date: service.retiredDate,
      expected: expected
        .filter((each) => each.visitType === service.visitType && each.tier === service.tier)
        .map((each) => ({ code: each.code, quantity: each.quantity })),
    })),
    today,
    max_unit_cost: CONSUMABLE_BOUNDS.maxUnitCost,
    max_expected: CONSUMABLE_BOUNDS.maxExpected,
    max_reorder_level: CONSUMABLE_BOUNDS.maxReorderLevel,
  };
}

export function registerOpsConsumables(app: App): void {
  app.openapi(consumablesRoute, async (c) => c.json(await answer(c), 200));

  app.openapi(addRoute, async (c) => {
    const body = c.req.valid("json");
    const cost = { name: body.name, skuCost: body.sku_cost };
    const added =
      body.tool === true
        ? { ...cost, ...PIECE, tool: true, reorderKit: null, reorderCentral: null }
        : {
            ...cost,
            unit: body.unit ?? PIECE.unit,
            sku: body.sku ?? body.unit ?? PIECE.sku,
            skuSize: body.sku_size ?? 1,
            reorderKit: body.reorder_kit ?? null,
            reorderCentral: body.reorder_central ?? null,
            reorderStore: body.reorder_store ?? null,
            shelfLifeDays: body.shelf_life_days ?? null,
          };
    const saved = await addConsumable(c.env.DB, added, written(c));
    if (!saved.ok) return refuse(c, "invalid_request", saved.fields);
    return c.json(await answer(c), 200);
  });

  app.openapi(changeRoute, async (c) => {
    const body = c.req.valid("json");
    const saved = await changeConsumable(
      c.env.DB,
      c.req.valid("param").code,
      {
        name: body.name,
        unit: body.unit,
        sku: body.sku,
        skuSize: body.sku_size,
        skuCost: body.sku_cost,
        reorderKit: body.reorder_kit,
        reorderCentral: body.reorder_central,
        reorderStore: body.reorder_store,
        shelfLifeDays: body.shelf_life_days,
      },
      written(c),
    );
    if (saved === null) return refuse(c, "not_found");
    if (!saved.ok) return refuse(c, "invalid_request", saved.fields);
    return c.json(await answer(c), 200);
  });

  registerRetirement(app);

  app.openapi(deleteRoute, async (c) => {
    const deleted = await deleteConsumable(c.env.DB, c.req.valid("param").code, written(c));
    if (deleted === null) return refuse(c, "not_found");
    if (deleted !== "deleted") return refuse(c, deleted);
    return c.json(await answer(c), 200);
  });

  app.openapi(usageRoute, async (c) => {
    const body = c.req.valid("json");
    const saved = await setExpectedUse(c.env.DB, {
      service: { visitType: body.visit_type, tier: body.tier },
      items: body.items,
      ...written(c),
    });
    if (!saved.ok) return refuse(c, "invalid_request", saved.fields);
    return c.json(await answer(c), 200);
  });
}

function registerRetirement(app: App): void {
  app.openapi(retireRoute, async (c) => {
    const today = indiaDate(c.var.deps.now());
    const { from } = c.req.valid("json");
    const saved = await retireConsumable(c.env.DB, c.req.valid("param").code, from, { ...written(c), today });
    if (saved === null) return refuse(c, "not_found");
    if (!saved.ok) return refuse(c, "invalid_request", saved.fields);
    await closeStaleLowStock(c.env.DB, c.var.deps);
    return c.json({ ...(await answer(c)), undo: saved.undo }, 200);
  });

  app.openapi(restoreRoute, async (c) => {
    const { undo } = c.req.valid("json");
    if (undo !== undefined) {
      const back = await undoRetirement(c.env.DB, c.req.valid("param").code, undo, written(c));
      return back === "restored" ? c.json(await answer(c), 200) : refuse(c, back);
    }
    const today = indiaDate(c.var.deps.now());
    const saved = await retireConsumable(c.env.DB, c.req.valid("param").code, null, { ...written(c), today });
    if (saved === null) return refuse(c, "not_found");
    return c.json(await answer(c), 200);
  });
}
