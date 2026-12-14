// The patch a person wears that we did not supply, as the console and the technician's phone read and record it
// (docs/decisions/0407-the-patch-they-wear.md).

import { z } from "@hono/zod-openapi";
import { MonthSchema, PatchKindSchema } from "../../domain/field/job-event-bodies.ts";

export const PatchWornSchema = z.object({
  kind: PatchKindSchema.openapi({ description: "Its type; none for someone who wears none." }),
  fitted_month: z
    .union([MonthSchema, z.null()])
    .openapi({ description: "The month it was fitted, as 2026-09; null where they do not know." }),
  ends_month: z
    .union([MonthSchema, z.null()])
    .openapi({ description: "The month it ends, as 2027-03; null where nobody can say." }),
});

export const CurrentPatchSchema = z
  .object({
    patch: z.union([PatchWornSchema.strict(), z.null()]).openapi({ description: "Null until it is recorded." }),
    calls_stopped: z.boolean().openapi({ description: "They asked not to be called about it." }),
    call_on: z.union([z.iso.date(), z.null()]).openapi({
      description:
        "India's day Care call about it, four weeks before the month it ends; null with nothing to call for.",
    }),
  })
  .strict()
  .openapi("CurrentPatch");
