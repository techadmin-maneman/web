// The technician's kit as their app reads it (src/routes/tech/kit.ts, kit.items.ts), which every write answers too. No
// cost reaches the phone.

import { z } from "@hono/zod-openapi";
import { REQUEST_REASONS } from "../../config/kit-requests.ts";
import { errorResponse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { HELD_TOOL_STATUSES } from "../../policy/tools.ts";

/** How an item is counted: in its unit, and bought and sent in its SKU. */
const inSkus = {
  unit: z.string(),
  sku: z.string().openapi({ description: "What it is bought and sent in: bottle, pack, roll." }),
  sku_size: z.number().int().positive().openapi({ description: "How many of its unit one SKU holds." }),
};

const Lot = z.object({ lot_code: z.string(), expires_on: z.union([z.iso.date(), z.null()]) }).strict();

const KitSchema = z
  .object({
    held: z.array(
      z
        .object({
          code: z.string(),
          name: z.string(),
          ...inSkus,
          quantity: z.number().int(),
          low: z
            .boolean()
            .openapi({ description: "What it holds fit to use, at or below the kit level ops set for it." }),
          ops_told: z.boolean().openapi({
            description:
              "Whether ops' own count, the whole balance, finds it low, so they have been told; where it is low only " +
              "for its expired or recalled lots, they are told once those are handed back.",
          }),
          usable: z.number().int().openapi({
            description:
              "What it holds fit to use: its count less its expired and recalled lots, which go back to ops.",
          }),
          hair_system: z.boolean(),
          lots: z
            .array(
              Lot.extend({
                quantity: z.number().int(),
                use_first: z.boolean().openapi({
                  description: "It expires within the days ops are warned before, and has not yet: use it first.",
                }),
                recalled: z
                  .boolean()
                  .openapi({ description: "In a recall: it goes back to ops, as expired stock does." }),
              }).strict(),
            )
            .openapi({ description: "The lots it holds some of, soonest to expire first." }),
          units: z
            .array(
              z
                .object({
                  code: z.string(),
                  lot_code: z.union([z.string(), z.null()]),
                  expires_on: z.union([z.iso.date(), z.null()]),
                })
                .strict(),
            )
            .openapi({ description: "A hair system's pieces the kit holds labelled." }),
        })
        .strict(),
    ),
    coming: z
      .array(
        z
          .object({
            id: z.string(),
            code: z.string(),
            name: z.string(),
            ...inSkus,
            quantity: z.number().int(),
            from: z.string().openapi({ description: "The place it was sent from, by name." }),
            sent_at: z.iso.datetime(),
            units: z.array(z.string()).openapi({ description: "The labels of a hair system's pieces on their way." }),
          })
          .strict(),
      )
      .openapi({ description: "Top-ups on their way, each to receive once in hand, the oldest first." }),
    returned: z
      .array(
        z
          .object({
            piece_code: z.string(),
            returned_at: z.iso.datetime(),
            reason: z.union([z.string(), z.null()]),
          })
          .strict(),
      )
      .openapi({ description: "Pieces that came off clients, held to hand back, the oldest first." }),
    forecast: z
      .array(
        z
          .object({
            code: z.string(),
            name: z.string(),
            ...inSkus,
            need: z.number().int().openapi({ description: "What the visits booked are expected to use." }),
            have: z.number().int().openapi({ description: "What the kit holds of it fit to use now." }),
            coming: z.number().int().openapi({ description: "What is on its way to it." }),
          })
          .strict(),
      )
      .openapi({
        description:
          "The consumables the technician's visits from today to six days on are expected to use, by the job sheet, " +
          "against what the kit holds. Hair systems are left out: they are in pieces.",
      }),
    visits: z
      .number()
      .int()
      .nonnegative()
      .openapi({ description: "The visits booked from today to six days on, which the forecast is taken from." }),
    pieces: z
      .array(
        z
          .object({
            product: z.string(),
            name: z.string().openapi({ description: "The product as its first fit is sold." }),
            need: z.number().int().openapi({ description: "The first fits and replacements booked that need one." }),
            have: z.number().int().openapi({ description: "The kit's pieces of it fit to use now." }),
          })
          .strict(),
      )
      .openapi({
        description:
          "For each product the first fits and replacements from today to six days on need a piece of, against the " +
          "kit's pieces of it. Shown only: a hair system comes for its own fit.",
      }),
    asked: z
      .union([
        z
          .object({
            id: z.string(),
            asked_at: z.iso.datetime(),
            reason: z.union([z.enum(REQUEST_REASONS), z.null()]).openapi({
              description: "Null for one from before reasons were asked.",
            }),
            note: z.union([z.string(), z.null()]),
            items: z.array(
              z
                .object({ code: z.string(), name: z.string(), ...inSkus, quantity: z.number().int().positive() })
                .strict(),
            ),
          })
          .strict(),
        z.null(),
      ])
      .openapi({ description: "The technician's request of ops for items, open until ops settle it; null for none." }),
    deliveries: z
      .array(
        z
          .object({
            id: z.string(),
            kind: z.enum(["kit", "items"]),
            sent_at: z.iso.datetime(),
            lines: z.array(
              z
                .object({
                  transfer_id: z.string(),
                  code: z.string(),
                  name: z.string(),
                  label: z.union([z.string(), z.null()]).openapi({ description: "A tool's." }),
                  quantity: z.number().int().positive().openapi({ description: "How many of its sku." }),
                  sku: z.string(),
                })
                .strict(),
            ),
          })
          .strict(),
      )
      .openapi({ description: "What ops sent, each received in one go, the oldest first." }),
    tools: z
      .array(
        z
          .object({
            code: z.string().openapi({ description: "Its item's." }),
            label: z.string(),
            name: z.string(),
            status: z.enum(HELD_TOOL_STATUSES),
          })
          .strict(),
      )
      .openapi({ description: "The tools the kit holds." }),
    check_by: z.union([z.iso.date(), z.null()]).openapi({
      description: "The day to say the tools are still there by, once a quarter; null where that is done.",
    }),
    items: z
      .array(
        z
          .object({
            code: z.string(),
            name: z.string(),
            ...inSkus,
            tool: z.boolean(),
            held: z.number().int().openapi({ description: "What the kit's count says it holds." }),
          })
          .strict(),
      )
      .openapi({ description: "What the technician may ask ops for." }),
    today: z.iso.date(),
  })
  .strict()
  .openapi("TechnicianKit");

export const KIT = { description: "The technician's kit", ...json(KitSchema) };
export const SIGNED_IN = errorResponse(
  "session_required; device_revoked; technician_inactive: ops switched the technician off",
);
