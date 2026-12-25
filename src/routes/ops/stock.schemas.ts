// The shapes the Stock routes share (src/routes/ops/stock.ts and its stock.*.ts): what every place holds, and the
// figures, lots and labels a movement takes.

import { z } from "@hono/zod-openapi";
import { CONSUMABLE_BOUNDS } from "../../config/consumables.ts";
import { isPieceCode } from "../../config/pieces.ts";
import { MOVEMENT_REASONS } from "../../domain/inventory/stock.ts";
import { PLACE_KINDS } from "../../domain/inventory/stock-places.ts";
import { MAX_LABELLED } from "../../domain/inventory/stock-units.ts";
import { json } from "../../http/openapi.ts";
import { PlaceId } from "../schemas/stock.ts";

const PlaceSchema = z
  .object({
    id: PlaceId,
    kind: z.enum(PLACE_KINDS),
    name: z.string().openapi({ description: "A kit's is its technician's name." }),
    parent_id: z
      .union([PlaceId, z.null()])
      .openapi({ description: "The place it hangs from; null for the warehouse." }),
    zone: z.union([z.string(), z.null()]),
    city: z.union([z.string(), z.null()]),
    active: z.boolean().openapi({ description: "Open; a kit is open while its technician is." }),
    delivery_address: z.union([z.string(), z.null()]).openapi({
      description:
        "Where a purchase order is delivered, as it prints: a hub's or stockroom's own, the warehouse's the letterhead's; null until set.",
    }),
  })
  .strict();

const MovementSchema = z
  .object({
    at: z.iso.datetime(),
    consumable_code: z.string(),
    place_id: PlaceId,
    quantity: z.number().int().openapi({ description: "Into the place, positive; out of it, negative." }),
    reason: z.enum(MOVEMENT_REASONS),
    by: z.string().openapi({
      description:
        "Who: ops' Access identity, a service token by its label on the Staff list, or the technician's ID " +
        "for a job's use.",
    }),
    note: z.union([z.string(), z.null()]),
  })
  .strict();

export const StockSchema = z
  .object({
    consumables: z.array(
      z
        .object({
          code: z.string(),
          name: z.string(),
          unit: z.string(),
          sku: z.string().openapi({ description: "What it is bought and sent in: bottle, pack." }),
          sku_size: z.number().int().openapi({ description: "How many of its unit one SKU holds." }),
          retired: z.boolean().openapi({ description: "No longer offered, and still held somewhere." }),
          tool: z.boolean().openapi({ description: "A technicians' tool, whose pieces are each labelled." }),
          hair_system: z.boolean().openapi({ description: "A hair system, whose pieces are each labelled." }),
          reorder_kit: z.union([z.number().int(), z.null()]),
          reorder_central: z.union([z.number().int(), z.null()]),
          reorder_store: z.union([z.number().int(), z.null()]),
        })
        .strict(),
    ),
    places: z.array(PlaceSchema).openapi({
      description:
        "Every open place down the tree, the warehouse first, and any closed one still holding stock: those in the caller's cities, a hub with every city of its zone, and the warehouse only with a role given nationally.",
    }),
    other_places: z.array(PlaceSchema).openapi({
      description:
        "The places the latest movements and the transfers on the way name that places does not hold: a kit of a technician who left, a closed room, or the warehouse for a city's own staff, so each says where it was; none with its address.",
    }),
    holdings: z.array(
      z
        .object({
          consumable_code: z.string(),
          place_id: PlaceId,
          quantity: z.number().int().openapi({ description: "The sum of the place's rows; below nought is a gap." }),
          low: z.boolean().openapi({ description: "At or below the level for its kind of place." }),
          counted_at: z.union([z.iso.datetime(), z.null()]).openapi({ description: "When it was last counted there." }),
          reserved: z
            .number()
            .int()
            .openapi({ description: "Of its pieces there, those reserved to a client's custom order." }),
          free: z.number().int().openapi({
            description:
              "Of what it holds, what may be sent to a visit: less what is expired, recalled, reserved or for repair.",
          }),
          lots: z
            .array(
              z
                .object({
                  id: z.string(),
                  lot_code: z
                    .string()
                    .openapi({ description: "The supplier's lot, or R- and the day it was received." }),
                  expires_on: z.union([z.iso.date(), z.null()]),
                  quantity: z.number().int(),
                  free: z.number().int().openapi({ description: "Of it, what may be sent to a visit." }),
                })
                .strict(),
            )
            .openapi({ description: "The lots the place holds some of, soonest to expire first." }),
        })
        .strict(),
    ),
    movements: z.array(MovementSchema).openapi({ description: "The latest movements, newest first." }),
    today: z.iso.date(),
    expiry_warning_days: z
      .number()
      .int()
      .openapi({ description: "How many days before it expires a lot is listed as expiring, as ops set it." }),
    max_quantity: z.number().int(),
    in_transit: z
      .array(
        z
          .object({
            id: z.string(),
            consumable_code: z.string(),
            quantity: z.number().int(),
            from: PlaceId,
            to: PlaceId,
            sent_at: z.iso.datetime(),
            sent_by: z.string(),
          })
          .strict(),
      )
      .openapi({ description: "Transfers on their way, the oldest first: those either end of which is within reach." }),
    recordable_places: z.array(PlaceId).nullable().openapi({
      description:
        "The places the caller may record movements at, of those they see; null where they reach every place.",
    }),
    zones: z.array(z.string()).openapi({ description: "The zones a hub may be for." }),
    cities: z.array(z.string()).openapi({ description: "The active cities a stockroom may be in." }),
  })
  .strict()
  .openapi("Stock");

/** The movements of a period, read apart from the rest of the stock. */
export const MovementsSchema = z
  .object({
    movements: z.array(MovementSchema).openapi({ description: "Newest first." }),
    more: z.boolean().openapi({ description: "Whether older ones of the days asked are left out." }),
    other_places: z.array(PlaceSchema).openapi({
      description:
        "The places these movements name that Stock's own places and other_places may not hold; none with its address.",
    }),
  })
  .strict()
  .openapi("StockMovements");

export const STOCK = { description: "What every place holds", ...json(StockSchema) };
/** The answer to a write that is done, where what it changed could not be read after it. */
export const NOT_READ = { description: "Done, but what it changed could not be read again" };

export const Quantity = z.number().int().min(1).max(CONSUMABLE_BOUNDS.maxQuantity);

/** A hair system's pieces by their labels, as scanned: one movement takes as many as one delivery labels. */
export const Labels = z
  .array(z.string().max(32).refine(isPieceCode))
  .min(1)
  .max(MAX_LABELLED)
  .openapi({ description: "A hair system's pieces by their labels, as scanned; as many as the quantity." });

export const LotCode = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .regex(/^[^\p{Cc}]+$/u)
  .openapi({ description: "The supplier's lot, as printed on the stock." });
