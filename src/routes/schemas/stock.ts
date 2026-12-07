// What the Stock, Tools and kit routes each take: a place, a stock code, and a note in ops' words.

import { z } from "@hono/zod-openapi";
import { MAX_NOTE } from "../../config/consumables.ts";

/** A place, by its ID: "central" for the warehouse, a technician's ID for their kit. */
export const PlaceId = z
  .string()
  .min(1)
  .max(64)
  .openapi({ description: "A place by its ID: central for the warehouse, a kit by its technician's ID." });

export const Code = z.string().min(1).max(64);

export const Note = z
  .string()
  .trim()
  .min(1)
  .max(MAX_NOTE)
  .regex(/^[^\p{Cc}]+$/u);
