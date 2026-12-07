// What a kit template holds, or a delivery sends, as the console sends it (src/routes/ops/kit-templates.ts,
// src/routes/ops/technician-kit.ts).

import { z } from "@hono/zod-openapi";
import { MAX_SKUS_SENT } from "../../config/kit-requests.ts";

export const KitLines = z
  .array(
    z
      .object({ consumable_code: z.string().min(1).max(64), quantity: z.number().int().min(1).max(MAX_SKUS_SENT) })
      .strict(),
  )
  .min(1)
  .max(100)
  .refine((lines) => new Set(lines.map((line) => line.consumable_code)).size === lines.length)
  .openapi({ description: "How many SKUs of each tool and consumable, each named once." });

export const linesOf = (lines: z.infer<typeof KitLines>) =>
  lines.map((line) => ({ code: line.consumable_code, quantity: line.quantity }));
