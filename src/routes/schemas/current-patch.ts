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

type Rule = [holds: (patch: z.infer<typeof PatchWornSchema>) => boolean, said: { message: string; path: string[] }];

/** What a patch's months must agree on, for a schema's refine: none worn has none, and it ends no sooner than fitted. */
export const NONE_HAS_NO_MONTHS: Rule = [
  ({ kind, fitted_month: fitted, ends_month: ends }) => kind !== "none" || (fitted === null && ends === null),
  { message: "no patch was fitted, or ends", path: ["kind"] },
];
export const ENDS_ONCE_FITTED: Rule = [
  ({ fitted_month: fitted, ends_month: ends }) => fitted === null || ends === null || ends >= fitted,
  { message: "it ends before it was fitted", path: ["ends_month"] },
];

const months = z.number().int();

export const MonthsWornSchema = z
  .object({ mono: months, french_lace: months, silk: months, skin: months, other: months })
  .strict()
  .openapi({ description: "How many months each type is worn, as ops set it, for the end of one picked." });

export const CurrentPatchSchema = z
  .object({
    patch: z.union([PatchWornSchema.strict(), z.null()]).openapi({ description: "Null until it is recorded." }),
    calls_stopped: z.boolean().openapi({ description: "They asked not to be called about it." }),
    no_contact: z.boolean().openapi({
      description: "They asked us not to contact them at all, and have not agreed to it since: no call either.",
    }),
    call_on: z.union([z.iso.date(), z.null()]).openapi({
      description:
        "India's day we call about it, the days ops set before the month it ends; null with nothing to call for.",
    }),
    months_worn: MonthsWornSchema,
  })
  .strict()
  .openapi("CurrentPatch");
