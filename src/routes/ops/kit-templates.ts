// Kit templates, and what there is to send technicians, behind Access (docs/decisions/0378-tools-and-kits.md).
//
// A template is the same everywhere; what each place holds and the technicians named keep to the caller's cities. Every
// write answers the whole of GET's answer, so the screen follows it without reading again.

import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { MAX_SKUS_SENT } from "../../config/kit-requests.ts";
import { isWithin, techniciansWithin } from "../../domain/clients/places.ts";
import { allConsumables, isOffered } from "../../domain/inventory/consumables.ts";
import { hairSystemSpecs } from "../../domain/inventory/hair-systems.ts";
import {
  addTemplate,
  allTemplates,
  changeTemplate,
  deleteTemplate,
  heldToSend,
  joiners,
} from "../../domain/inventory/kit-templates.ts";
import { allPlaces, isPlaceWithin, placesWithin } from "../../domain/inventory/stock-places.ts";
import { written } from "../../http/audit.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { readsCosts, reachOf, routeReach } from "../../http/staff-access.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { KitLines, linesOf } from "../schemas/kit-lines.ts";
import { PlaceRef, placeRef } from "../schemas/tools.ts";
import { PlaceId } from "../schemas/stock.ts";

const Person = z.object({ id: z.string(), name: z.string() }).strict();

const TemplatesSchema = z
  .object({
    templates: z.array(
      z
        .object({
          id: z.string(),
          name: z.string(),
          lines: z.array(z.object({ consumable_code: z.string(), quantity: z.number().int() }).strict()),
          technicians: z.array(Person).openapi({ description: "Whose kit came from it, by name." }),
        })
        .strict()
        .openapi("KitTemplate"),
    ),
    items: z
      .array(
        z
          .object({
            code: z.string(),
            name: z.string(),
            unit: z.string(),
            sku: z.string(),
            sku_size: z.number().int(),
            sku_cost: z.union([z.number().int(), z.null()]).openapi({
              description: "In paise, for one SKU; null for a caller who reads no costs.",
            }),
            tool: z.boolean(),
            offered: z.boolean().openapi({ description: "Whether it is still offered today." }),
          })
          .strict()
          .openapi("KitItem"),
      )
      .openapi({ description: "Every tool and consumable a kit may hold, by name." }),
    places: z
      .array(PlaceRef)
      .openapi({ description: "The open places the caller may send from, down the tree: no kit." }),
    held: z
      .array(z.object({ place_id: PlaceId, consumable_code: z.string(), quantity: z.number().int() }).strict())
      .openapi({ description: "What each of them holds to send, in whole SKUs; nothing for none." }),
    joiners: z.array(Person).openapi({ description: "The active technicians with no kit yet, by name." }),
    max_quantity: z.number().int().openapi({ description: "The most SKUs of one item sent at once." }),
  })
  .strict()
  .openapi("KitTemplates");

const TEMPLATES = { description: "Every kit template, and what there is to send", ...json(TemplatesSchema) };
const REFUSED = errorResponse(
  "invalid_request: fields names name for one another template has, or lines for what no kit holds",
);
const MISSING = errorResponse("not_found: no such template");

const Name = z
  .string()
  .trim()
  .min(1)
  .max(60)
  .regex(/^[^\p{Cc}]+$/u);

const fields = (name: string) => ({
  required: true,
  ...json(z.object({ name: Name, lines: KitLines }).strict().openapi(name)),
});
const templatePath = { params: z.object({ id: z.uuid() }) };

const templatesRoute = opsRoute({
  method: "get",
  path: "/api/kit-templates",
  summary: "Every kit template, what each place holds to send, and the technicians with no kit yet",
  responses: { 200: TEMPLATES },
});

const addRoute = opsRoute({
  method: "post",
  path: "/api/kit-templates",
  summary: "Add a kit template",
  request: { body: fields("NewKitTemplate") },
  responses: { 201: TEMPLATES, 400: REFUSED },
});

const changeRoute = opsRoute({
  method: "patch",
  path: "/api/kit-templates/{id}",
  summary: "Change a kit template: its name and all of its lines. Kits issued already stay as they were",
  request: { ...templatePath, body: fields("KitTemplateChange") },
  responses: { 200: TEMPLATES, 400: REFUSED, 404: MISSING },
});

const deleteRoute = opsRoute({
  method: "delete",
  path: "/api/kit-templates/{id}",
  summary: "Delete a kit template. Kits issued already stay as they were",
  request: templatePath,
  responses: { 204: { description: "Deleted" }, 404: MISSING },
});

/** GET's answer, which adding and changing one answer too. */
async function answer(c: Context<AppEnv>) {
  const db = c.env.DB;
  const today = indiaDate(c.var.deps.now());
  const [technicians, acts, costs, templates, consumables, specs, places, held, waiting] = await Promise.all([
    routeReach(c).then((reach) => techniciansWithin(db, reach)),
    reachOf(c, { level: "act", area: "supply_chain" }).then((reach) => placesWithin(db, reach)),
    readsCosts(c),
    allTemplates(db),
    allConsumables(db),
    hairSystemSpecs(db),
    allPlaces(db),
    heldToSend(db),
    joiners(db),
  ]);
  const theirs = (people: readonly { id: string; name: string }[]) =>
    people.filter((person) => isWithin(technicians, person.id)).map(({ id, name }) => ({ id, name }));
  const from = places.filter((place) => place.kind !== "kit" && place.active && isPlaceWithin(acts, place.id));
  const senders = new Set(from.map((place) => place.id));
  return {
    templates: templates.map(({ id, name, lines, technicians: issued }) => ({
      id,
      name,
      lines: lines.map((line) => ({ consumable_code: line.code, quantity: line.quantity })),
      technicians: theirs(issued),
    })),
    items: consumables
      .filter((item) => !specs.has(item.code))
      .map((item) => ({
        code: item.code,
        name: item.name,
        unit: item.unit,
        sku: item.sku,
        sku_size: item.skuSize,
        sku_cost: costs ? item.skuCost : null,
        tool: item.tool,
        offered: isOffered(item, today),
      })),
    places: from.map(placeRef),
    held: held
      .filter((each) => senders.has(each.place) && each.quantity > 0)
      .map((each) => ({ place_id: each.place, consumable_code: each.code, quantity: each.quantity })),
    joiners: theirs(waiting),
    max_quantity: MAX_SKUS_SENT,
  };
}

export function registerOpsKitTemplates(app: App): void {
  app.openapi(templatesRoute, async (c) => c.json(await answer(c), 200));

  app.openapi(addRoute, async (c) => {
    const { name, lines } = c.req.valid("json");
    const added = await addTemplate(c.env.DB, { name, lines: linesOf(lines) }, written(c));
    return added.ok ? c.json(await answer(c), 201) : refuse(c, added.code, added.fields);
  });

  app.openapi(changeRoute, async (c) => {
    const { name, lines } = c.req.valid("json");
    const { id } = c.req.valid("param");
    const changed = await changeTemplate(c.env.DB, id, { name, lines: linesOf(lines) }, written(c));
    return changed.ok ? c.json(await answer(c), 200) : refuse(c, changed.code, changed.fields);
  });

  app.openapi(deleteRoute, async (c) => {
    const deleted = await deleteTemplate(c.env.DB, c.req.valid("param").id, written(c));
    return deleted.ok ? c.body(null, 204) : refuse(c, deleted.code);
  });
}
