// A pincode as the service area lists it, which GET /api/service-area answers and the routes that add pincodes give
// back (src/routes/ops/service-area.ts, src/routes/ops/pincode-directory.ts); and a pincode as the site's booking
// sends it (src/routes/public/consultations.ts, src/routes/public/lead-served.ts).

import { z } from "@hono/zod-openapi";

/** Six digits, and never starting with 0 or 9: India's pincodes. */
export const PincodeSchema = z
  .string()
  .regex(/^[1-8]\d{5}$/)
  .openapi({ description: "A six-digit Indian pincode." });

export const AreaSchema = z
  .object({
    pincode: z.string(),
    area: z.string(),
    neighbourhoods: z
      .array(z.string())
      .openapi({ description: "The names people know it by, beside its area name; empty until ops give some." }),
    city: z.string(),
    served: z.boolean(),
    launch_on: z.union([z.iso.date(), z.null()]),
    waiting: z.number().int().openapi({ description: "How many are on its waitlist." }),
    to_alert: z.number().int().openapi({
      description: "How many of them serving it would tell now: those who asked, and have not been told yet.",
    }),
    paused_until: z.union([z.iso.date(), z.null()]).openapi({
      description: "The day a paused pincode takes new clients again; null when it is not paused.",
    }),
    deletable: z
      .boolean()
      .openapi({ description: "Whether it may be deleted: we do not go there and nothing names it." }),
  })
  .strict()
  .openapi("ServedPincode");
