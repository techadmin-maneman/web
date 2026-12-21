// The patch a person wears that we did not supply, as the console and the technician's phone read and record it
// (docs/decisions/0407-the-patch-they-wear.md).

import { z } from "@hono/zod-openapi";
import { PATCH_KINDS } from "../../config/patch-kinds.ts";
import { MonthSchema, PATCH_SAID, PatchSeenSchema, WORN_OR_NOTHING } from "../../domain/field/job-event-bodies.ts";

/** A patch as staff say it, its end worked out from its type and the month it was fitted. */
export const PatchSaidSchema = z
  .object(PATCH_SAID)
  .strict()
  .refine(...WORN_OR_NOTHING);

const PatchWornSchema = z
  .object({
    ...PATCH_SAID,
    ends_month: z
      .union([MonthSchema, z.null()])
      .openapi({ description: "The month it is due to be replaced, as 2027-03; null where nobody can say." }),
  })
  .strict();

const months = z.number().int();

export const MonthsWornSchema = z
  .object({ mono: months, french_lace: months, silk: months, skin: months, other: months })
  .strict()
  .openapi({ description: "How many months each type is worn, as ops set it, for the end of one picked." });

const day = (description: string) => z.union([z.iso.date(), z.null()]).openapi({ description });

/** The one of ours a client wears, in the same facts as theirs (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md). */
const OurPatchSchema = z
  .object({
    base: z
      .union([z.string(), z.null()])
      .openapi({ description: "As its piece's was recorded; null with no piece in wear, or none recorded." }),
    fitted_on: day("India's day it was fitted."),
    due_on: day("India's day it is due to be replaced."),
    last_service_on: day("India's day of our last service visit; null before the first."),
    next_service_on: day("India's day the next falls due, after the last visit that fitted or serviced it."),
  })
  .strict()
  .openapi("OurPatch");

/** One of another brand's a person wears or wore. */
export const TheirPatchSchema = z
  .object({
    id: z.string(),
    brand: z.union([z.string(), z.null()]),
    kind: z.enum(PATCH_KINDS),
    fitted_month: z.union([MonthSchema, z.null()]),
    ends_month: z.union([MonthSchema, z.null()]).openapi({ description: "The month it was due to be replaced." }),
    came_off: z.union([z.iso.date(), MonthSchema, z.null()]).openapi({
      description: "India's day ours took its place, or the month another of theirs did; null for the one worn now.",
    }),
  })
  .strict()
  .openapi("TheirPatch");

export const CurrentPatchSchema = z
  .object({
    patch: z.union([PatchWornSchema, z.null()]).openapi({ description: "Null until it is recorded." }),
    calls_stopped: z.boolean().openapi({ description: "They asked not to be called about it." }),
    no_contact: z.boolean().openapi({
      description: "They asked us not to contact them at all, and have not agreed to it since: no call either.",
    }),
    call_on: z.union([z.iso.date(), z.null()]).openapi({
      description:
        "India's day we call about it, the days ops set before the month it ends; null with nothing to call for.",
    }),
    months_worn: MonthsWornSchema,
    last_service_on: z.union([z.iso.date(), z.null()]).openapi({
      description: "India's day it was last serviced, by us or elsewhere; null while nobody knows.",
    }),
    service_days: z.number().int().openapi({ description: "Days from one service to the next, by their package." }),
    next_service_on: z.union([z.iso.date(), z.null()]).openapi({
      description: "India's day its next service falls due; null with no last one known.",
    }),
    welcome: z.union([z.enum(["goes", "no_consent"]), z.null()]).openapi({
      description:
        "Whether marking them now sends the welcome on WhatsApp, or they have not agreed to it; null where none is due.",
    }),
  })
  .strict()
  .openapi("CurrentPatch");

const RECORDED_FROM = ["console", "demo", "service", "booking", "questions"] as const;

/** Another brand's, as Clients lists whoever wears it. */
export const ListedOwnPatchSchema = z
  .object({
    brand: z.union([z.string(), z.null()]),
    kind: z.enum(PATCH_KINDS),
    ends_month: z.union([MonthSchema, z.null()]).openapi({ description: "The month it is due to be replaced." }),
    added_at: z.iso.datetime().openapi({ description: "When the first one of theirs was recorded." }),
    added_from: z.union([z.enum(RECORDED_FROM), z.null()]).openapi({
      description: "Where that was; null on those from before it was kept.",
    }),
    added_by: z.union([z.string(), z.null()]).openapi({
      description:
        "The member of staff who recorded it, or booked the service that did, by e-mail; null for anyone else.",
    }),
    services_done: z.number().int().nonnegative().openapi({ description: "The services of it we have done." }),
    last_service_on: day("India's day it was last serviced, by us or elsewhere."),
    next_service_on: day("India's day its next service falls due; null with no last one known."),
  })
  .strict()
  .openapi("ListedOwnPatch");

/** A client's own days from one service visit to the next (docs/decisions/0429-a-clients-own-service-interval.md). */
export const ServiceEveryDaysSchema = z.union([z.number().int(), z.null()]).openapi({
  description: "Their own days between service visits, 7 to most; null to follow their package.",
});

export const ServiceEverySchema = z
  .object({
    own: ServiceEveryDaysSchema,
    package: z.number().int().openapi({ description: "Their package's days, which they follow while own is null." }),
    most: z
      .number()
      .int()
      .openapi({ description: "The most their own may be: 90, or how far ahead clients may book." }),
  })
  .strict()
  .openapi("ServiceEvery");

/** The hair patch card of a client's page: theirs or ours, and how often they are serviced. */
export const PATCH_CARD = {
  current_patch: z.union([CurrentPatchSchema, z.null()]).openapi({
    description:
      "The patch they wear that we did not supply (docs/decisions/0407-the-patch-they-wear.md); null once we have " +
      "fitted them, as they wear ours.",
  }),
  our_patch: z
    .union([OurPatchSchema, z.null()])
    .openapi({ description: "Ours, which they wear; null until we fit them." }),
  service_every: ServiceEverySchema,
};

/** The hair patch on a technician's job: theirs as last recorded, and how often they are serviced. */
export const JOB_PATCH = {
  current_patch: z.union([PatchSeenSchema, z.null()]).openapi({
    description:
      "The patch the client wears that we did not supply, as last recorded, for the close to start from " +
      "(docs/decisions/0407-the-patch-they-wear.md). Null until it is, once we have fitted them, and until the day " +
      "before the visit.",
  }),
  service_every: z.union([ServiceEverySchema, z.null()]).openapi({
    description: "At a service visit, for the close to start from (ADR 0429); null at any other, and while locked.",
  }),
};
