// The client's word on a patch we did not supply (docs/decisions/0406-service-your-own-patch.md), as the technician's
// card and the client's Home read it.

import { z } from "@hono/zod-openapi";

export const OwnPatchSchema = z
  .object({
    accepted_at: z.union([z.iso.datetime(), z.null()]).openapi({
      description: "When the client accepted, once for every such service; null until they have.",
    }),
    asked_at: z.union([z.iso.datetime(), z.null()]).openapi({
      description: "When a technician last asked from a visit; null while nobody had to.",
    }),
    asks: z.number().int(),
  })
  .strict()
  .openapi("OwnPatch");
