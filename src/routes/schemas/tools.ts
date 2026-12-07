// A technicians' tool and the place it is at, as the ops routes answer them (src/routes/ops/tools.ts,
// src/routes/ops/technician-kit.ts).

import { z } from "@hono/zod-openapi";
import { PLACE_KINDS, type StockPlace } from "../../domain/inventory/stock-places.ts";
import type { Tool } from "../../domain/inventory/tools.ts";
import { TOOL_STATUSES } from "../../policy/tools.ts";

export const PlaceRef = z
  .object({
    id: z.string(),
    kind: z.enum(PLACE_KINDS),
    name: z.string().openapi({ description: "A kit's is its technician's name." }),
  })
  .strict()
  .openapi("PlaceRef");

export const placeRef = (place: StockPlace) => ({ id: place.id, kind: place.kind, name: place.name });

export const ToolSchema = z
  .object({
    id: z.string(),
    label: z.string(),
    code: z.string().openapi({ description: "The stock code it is a piece of." }),
    name: z.string(),
    status: z.enum(TOOL_STATUSES),
    place: z.union([PlaceRef, z.null()]).openapi({ description: "Where it is, is going, or last was." }),
    bought_on: z.iso.date(),
    cost: z.union([z.number().int(), z.null()]).openapi({
      description: "In paise, before GST; null for a caller who reads no costs.",
    }),
    moved_at: z.iso.datetime().openapi({ description: "When it came to where it is." }),
  })
  .strict()
  .openapi("Tool");

export const toolJson = (tool: Tool, readsCosts: boolean) => ({
  id: tool.id,
  label: tool.label,
  code: tool.code,
  name: tool.name,
  status: tool.status,
  place: tool.place === null ? null : placeRef(tool.place),
  bought_on: tool.boughtOn,
  cost: readsCosts ? tool.cost : null,
  moved_at: tool.movedAt,
});
