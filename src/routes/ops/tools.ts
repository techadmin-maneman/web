// Technicians' tools, behind Access (docs/decisions/0374-tools-and-kits.md).
//
// Each keeps to the caller's cities, as the place a tool is at does; a lost or retired one, by the last place it was. So
// does its history, and what it cost and whom it was bought from are for those who reach every place. Every write answers
// the whole of the list, so the screen follows it without reading again.

import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { CONSUMABLE_BOUNDS } from "../../config/consumables.ts";
import { allConsumables, isOffered } from "../../domain/inventory/consumables.ts";
import { allPlaces, isPlaceWithin, placesWithin, type Place } from "../../domain/inventory/stock-places.ts";
import { addTools, changeTool, findTool, foundAt, loseTool, moveTool } from "../../domain/inventory/tool-changes.ts";
import { allTools, toolById, toolRecord, type Tool, type ToolEvent } from "../../domain/inventory/tools.ts";
import { written } from "../../http/audit.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { readsCosts, reachOf, routeReach } from "../../http/staff-access.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { UnitCost } from "../schemas/consumables.ts";
import { Code, Note, PlaceId } from "../schemas/stock.ts";
import { PlaceRef, placeRef, ToolSchema, toolJson } from "../schemas/tools.ts";

/** The most tools added at once. */
const MAX_ADDED = 50;

const ToolsSchema = z
  .object({
    tools: z.array(ToolSchema).openapi({ description: "Every tool we ever had, by name and then by label." }),
    items: z
      .array(
        z
          .object({
            code: z.string(),
            name: z.string(),
            cost: z.union([z.number().int(), z.null()]).openapi({
              description: "In paise, before GST; null for a caller who reads no costs.",
            }),
          })
          .strict(),
      )
      .openapi({ description: "The tools offered, each to add more of, with what one costs." }),
    places: z.array(PlaceRef).openapi({ description: "The open places the caller may move a tool to, down the tree." }),
    today: z.iso.date(),
    max_added: z.number().int().openapi({ description: "The most added at once." }),
    max_cost: z.number().int(),
  })
  .strict()
  .openapi("Tools");

const ToolRecordSchema = z
  .object({
    tool: ToolSchema,
    purchase: z.union([z.object({ supplier: z.string(), order: z.number().int() }).strict(), z.null()]).openapi({
      description:
        "Whom it was bought from, and the order's number; null for one added by hand, or a caller who reads no costs.",
    }),
    history: z
      .array(
        z
          .object({
            at: z.iso.datetime(),
            what: z.string().openapi({
              description:
                "held, in_transit, missing or written_off as it moved; in_repair, repaired, checked or not_found.",
            }),
            place: z.union([PlaceRef, z.null()]),
            template: z.union([z.string(), z.null()]).openapi({ description: "The kit template it was sent in." }),
            note: z.union([z.string(), z.null()]),
          })
          .strict(),
      )
      .openapi({ description: "What happened in the caller's cities, oldest first." }),
  })
  .strict()
  .openapi("ToolRecord");

const TOOLS = { description: "Every tool within the caller's cities", ...json(ToolsSchema) };
const MISSING = errorResponse(
  "not_found: no such tool, or one not in the caller's cities, or that would go back outside them",
);
const NOT_NOW = errorResponse("not_changeable: the tool is not where that can be done, as one already lost");

const NO_NOTE = errorResponse("invalid_request: fields names note for one left out, or too long");

const toolPath = { params: z.object({ id: z.string().min(1).max(64) }) };
const withNote = (name: string) => ({
  ...toolPath,
  body: { required: true, ...json(z.object({ note: Note }).strict().openapi(name)) },
});

const toolsRoute = opsRoute({
  method: "get",
  path: "/api/tools",
  summary: "Every tool: its label, where it is and what it cost",
  responses: { 200: TOOLS },
});

const addRoute = opsRoute({
  method: "post",
  path: "/api/tools",
  summary: "Tools added by hand at the warehouse, each labelled",
  request: {
    body: {
      required: true,
      ...json(
        z
          .object({
            consumable_code: Code,
            quantity: z.number().int().min(1).max(MAX_ADDED),
            cost: UnitCost,
            bought_on: z.iso.date(),
          })
          .strict()
          .openapi("NewTools"),
      ),
    },
  },
  responses: {
    201: TOOLS,
    400: errorResponse(
      "invalid_request: fields names consumable_code for what is no tool, or bought_on for a day to come",
    ),
  },
});

const recordRoute = opsRoute({
  method: "get",
  path: "/api/tools/{id}",
  summary: "One tool, with whom it was bought from and its history",
  request: toolPath,
  responses: { 200: { description: "The tool", ...json(ToolRecordSchema) }, 404: MISSING },
});

const changeRoute = opsRoute({
  method: "patch",
  path: "/api/tools/{id}",
  summary:
    "A tool's cost put right, or the tool sent for repair, with why, or back from it. Only the fields sent change",
  request: {
    ...toolPath,
    body: {
      required: true,
      ...json(
        z
          .object({
            cost: UnitCost.optional(),
            in_repair: z.boolean().optional(),
            note: Note.optional().openapi({ description: "Why it is sent for repair." }),
          })
          .strict()
          .openapi("ToolChange"),
      ),
    },
  },
  responses: {
    200: TOOLS,
    400: errorResponse("invalid_request: fields names note for a repair with none, or one too long"),
    403: errorResponse("access_required, or not_permitted: a cost is changed by those who read costs"),
    404: MISSING,
    409: NOT_NOW,
  },
});

const moveRoute = opsRoute({
  method: "post",
  path: "/api/tools/{id}/move",
  summary: "A tool moved: at once, or sent to a technician, who receives it",
  request: {
    ...toolPath,
    body: {
      required: true,
      ...json(
        z
          .object({
            to: PlaceId,
            delivery_id: z.uuid().openapi({ description: "The console's own, so a move tried again is made once." }),
          })
          .strict()
          .openapi("ToolMove"),
      ),
    },
  },
  responses: {
    200: TOOLS,
    400: errorResponse("invalid_request: fields names to for where it is, a closed place, or a kit while in repair"),
    404: MISSING,
    409: NOT_NOW,
  },
});

const lostRoute = opsRoute({
  method: "post",
  path: "/api/tools/{id}/lost",
  summary: "A tool lost, with what happened",
  request: withNote("ToolLost"),
  responses: { 200: TOOLS, 400: NO_NOTE, 404: MISSING, 409: NOT_NOW },
});

const foundRoute = opsRoute({
  method: "post",
  path: "/api/tools/{id}/found",
  summary: "A tool lost, not received or not found, found",
  request: toolPath,
  responses: { 200: TOOLS, 404: MISSING, 409: NOT_NOW },
});

const retireRoute = opsRoute({
  method: "post",
  path: "/api/tools/{id}/retire",
  summary: "A tool done with, with why",
  request: withNote("ToolRetired"),
  responses: { 200: TOOLS, 400: NO_NOTE, 404: MISSING, 409: NOT_NOW },
});

/** The places the caller's reach takes in; null for every one. */
const within = async (c: Context<AppEnv>): Promise<ReadonlySet<Place> | null> =>
  placesWithin(c.env.DB, await routeReach(c));

const isWithin = (places: ReadonlySet<Place> | null, tool: Tool): boolean =>
  places === null || (tool.place !== null && places.has(tool.place.id));

/** What happened to a tool in the places given: an event of no place, where the one before it was. */
function eventsWithin(places: ReadonlySet<Place> | null, history: readonly ToolEvent[]): readonly ToolEvent[] {
  if (places === null) return history;
  let at: Place | null = null;
  return history.filter((event) => {
    at = event.place?.id ?? at;
    return at !== null && places.has(at);
  });
}

/** GET's answer, which every write answers too. */
async function answer(c: Context<AppEnv>) {
  const today = indiaDate(c.var.deps.now());
  const [reach, acts, costs, tools, items, places] = await Promise.all([
    reachOf(c, { level: "view", area: "supply_chain" }).then((reached) => placesWithin(c.env.DB, reached)),
    reachOf(c, { level: "act", area: "supply_chain" }).then((reached) => placesWithin(c.env.DB, reached)),
    readsCosts(c),
    allTools(c.env.DB),
    allConsumables(c.env.DB),
    allPlaces(c.env.DB),
  ]);
  return {
    tools: tools.filter((tool) => isWithin(reach, tool)).map((tool) => toolJson(tool, costs)),
    items: items
      .filter((item) => item.tool && isOffered(item, today))
      .map((item) => ({ code: item.code, name: item.name, cost: costs ? item.skuCost : null })),
    places: places.filter((place) => place.active && isPlaceWithin(acts, place.id)).map(placeRef),
    today,
    max_added: MAX_ADDED,
    max_cost: CONSUMABLE_BOUNDS.maxUnitCost,
  };
}

async function inReach(c: Context<AppEnv>, id: string): Promise<boolean> {
  const tool = await toolById(c.env.DB, id);
  return tool !== null && isWithin(await within(c), tool);
}

export function registerOpsTools(app: App): void {
  app.openapi(toolsRoute, async (c) => c.json(await answer(c), 200));

  app.openapi(addRoute, async (c) => {
    const body = c.req.valid("json");
    if (body.bought_on > indiaDate(c.var.deps.now())) return refuse(c, "invalid_request", ["bought_on"]);
    const { consumable_code: code, quantity, cost, bought_on: boughtOn } = body;
    const added = await addTools(c.env.DB, { code, quantity, cost, boughtOn }, written(c));
    return added.ok ? c.json(await answer(c), 201) : refuse(c, added.code, added.fields);
  });

  app.openapi(recordRoute, async (c) => {
    const record = await toolRecord(c.env.DB, c.req.valid("param").id);
    const [places, costs] = await Promise.all([within(c), readsCosts(c)]);
    if (record === null || !isWithin(places, record.tool)) return refuse(c, "not_found");
    const history = eventsWithin(places, record.history).map((event) => ({
      at: event.at,
      what: event.what,
      place: event.place === null ? null : placeRef(event.place),
      template: event.template,
      note: event.note,
    }));
    return c.json({ tool: toolJson(record.tool, costs), purchase: costs ? record.purchase : null, history }, 200);
  });

  app.openapi(changeRoute, async (c) => {
    const { id } = c.req.valid("param");
    if (!(await inReach(c, id))) return refuse(c, "not_found");
    const { cost, in_repair: inRepair, note } = c.req.valid("json");
    if (inRepair === true && note === undefined) return refuse(c, "invalid_request", ["note"]);
    if (cost !== undefined && !(await readsCosts(c))) return refuse(c, "not_permitted");
    const changed = await changeTool(c.env.DB, id, { cost, inRepair, note }, written(c));
    return changed.ok ? c.json(await answer(c), 200) : refuse(c, changed.code);
  });

  app.openapi(moveRoute, async (c) => {
    const { id } = c.req.valid("param");
    const { to, delivery_id: deliveryId } = c.req.valid("json");
    if (!(await inReach(c, id)) || !isPlaceWithin(await within(c), to)) return refuse(c, "not_found");
    const moved = await moveTool(c.env.DB, id, { to, deliveryId }, written(c));
    return moved.ok ? c.json(await answer(c), 200) : refuse(c, moved.code, moved.fields);
  });

  app.openapi(lostRoute, async (c) => {
    const { id } = c.req.valid("param");
    if (!(await inReach(c, id))) return refuse(c, "not_found");
    const lost = await loseTool(c.env.DB, id, { as: "lost", note: c.req.valid("json").note }, written(c));
    return lost.ok ? c.json(await answer(c), 200) : refuse(c, lost.code);
  });

  app.openapi(foundRoute, async (c) => {
    const { id } = c.req.valid("param");
    const tool = await toolById(c.env.DB, id);
    const reach = await within(c);
    if (tool === null || !isWithin(reach, tool)) return refuse(c, "not_found");
    if (!isPlaceWithin(reach, await foundAt(c.env.DB, tool))) return refuse(c, "not_found");
    const found = await findTool(c.env.DB, id, written(c));
    return found.ok ? c.json(await answer(c), 200) : refuse(c, found.code);
  });

  app.openapi(retireRoute, async (c) => {
    const { id } = c.req.valid("param");
    if (!(await inReach(c, id))) return refuse(c, "not_found");
    const retired = await loseTool(c.env.DB, id, { as: "retired", note: c.req.valid("json").note }, written(c));
    return retired.ok ? c.json(await answer(c), 200) : refuse(c, retired.code);
  });
}
