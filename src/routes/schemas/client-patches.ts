// Another brand's hair patch in the client's own app (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md): the
// one they wear now, on Home, and each one they have worn.

import { z } from "@hono/zod-openapi";
import { PATCH_KINDS } from "../../config/patch-kinds.ts";

const patch = {
  brand: z.string().nullable().openapi({ description: "Null while nobody has said." }),
  kind: z.enum(PATCH_KINDS).openapi({ description: "Its type, by the hair patch of our range it is made like." }),
  fitted_month: z.string().nullable().openapi({ description: "The month it was fitted, 2026-07." }),
};

export const TheirPatchNowSchema = z
  .object({
    ...patch,
    ends_month: z.string().nullable().openapi({ description: "The month it is due to be replaced." }),
    last_service_on: z.iso
      .date()
      .nullable()
      .openapi({ description: "India's day it was last serviced, by us or elsewhere." }),
    next_service_on: z.iso.date().nullable().openapi({ description: "India's day its next service falls due." }),
  })
  .strict()
  .openapi("TheirPatchNow");

export const TheirPatchSchema = z
  .object({
    id: z.uuid(),
    ...patch,
    came_off: z
      .string()
      .nullable()
      .openapi({ description: "The day ours took its place, or the month another did; null while it is worn." }),
  })
  .strict()
  .openapi("TheirPatch");
