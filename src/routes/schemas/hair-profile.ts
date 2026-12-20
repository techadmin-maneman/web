// A client's hair profile as the API takes and gives it (docs/decisions/0106-a-clients-hair-profile.md): the fit
// spec and the history the technician's profile step sends, which ops' correction sends too, and the profile the
// technician's card and the client's page in the console read. The lists and ranges are src/policy/hair-profile.ts.
// For one release a phone or console of the build before may still send what the profile no longer records, and is given
// each as null (docs/decisions/0385-the-questions-before-a-visit.md).

import { z } from "@hono/zod-openapi";
import { VISIT_TYPES } from "../../config/visit-types.ts";
import {
  ATTACHMENTS,
  COLOURS,
  DENSITIES,
  GREY_PERCENT,
  MEASUREMENTS,
  NO_GREY,
  NORWOOD_STAGES,
  REMEDIES,
  RETIRED_CENTIMETRES,
  RETIRED_FIELDS,
  SKIN_AND_ALLERGIES_MAX,
} from "../../policy/hair-profile.ts";
import { PRICE_TIER } from "../../policy/services.ts";
import { PATCH_SAID } from "../../domain/field/job-event-bodies.ts";

/** A measurement in its range, to one decimal; null where it was not taken. */
const measured = ({ min, max }: { readonly min: number; readonly max: number }, unit: string) => {
  return z
    .number()
    .min(min)
    .max(max)
    .multipleOf(0.1)
    .nullable()
    .openapi({ description: `In ${unit}, ${String(min)} to ${String(max)}, to one decimal.` });
};

const listed = <T extends readonly [string, ...string[]]>(codes: T) => z.enum(codes).nullable();

export const FitSpecSchema = z
  .object({
    norwood_stage: listed(NORWOOD_STAGES),
    base_width_in: measured(MEASUREMENTS.base_width_in, "inches"),
    base_length_in: measured(MEASUREMENTS.base_length_in, "inches"),
    colour: listed(COLOURS).openapi({ description: "The suppliers' colour code, #1B written 1B." }),
    grey_percent: z.number().int().min(GREY_PERCENT.min).max(GREY_PERCENT.max).nullable(),
    density_percent: z
      .union([
        z.literal(DENSITIES[0]),
        z.literal(DENSITIES[1]),
        z.literal(DENSITIES[2]),
        z.literal(DENSITIES[3]),
        z.literal(DENSITIES[4]),
      ])
      .nullable()
      .openapi({ description: "In per cent." }),
    product: z.string().regex(PRICE_TIER).nullable().openapi({
      description: "The product, by the tier of its first-fit service: one the services table holds, retired or not.",
    }),
    attachment: listed(ATTACHMENTS).openapi({ description: "Tape, glue, or both." }),
  })
  .strict()
  .openapi("HairFitSpec", { description: "Every field is sent, null where it was not taken." });

/** A field the profile no longer records. */
const retired = z
  .union([z.number(), z.string(), z.null()])
  .optional()
  .openapi({ deprecated: true, description: "Taken and not kept, for one release." });

/** The fit spec a write sends, with what the build before also sends. fitSent gives it as the fit spec. */
export const FitSpecWriteSchema = FitSpecSchema.extend({
  head_circumference_in: retired,
  front_to_nape_in: retired,
  ear_to_ear_in: retired,
  temple_to_temple_in: retired,
  wave: retired,
  hairline: retired,
  head_circumference_cm: retired,
  front_to_nape_cm: retired,
  ear_to_ear_cm: retired,
  temple_to_temple_cm: retired,
} satisfies Record<(typeof RETIRED_FIELDS)[number] | (typeof RETIRED_CENTIMETRES)[number], typeof retired>)
  .strict()
  .openapi("HairFitSpecWrite", {
    description: "Every field is sent, null where it was not taken; a null grey is kept as 0.",
  });

/** The fit spec a write sent, a grey left blank kept as none, 0. */
export function fitSent(sent: z.infer<typeof FitSpecWriteSchema>): z.infer<typeof FitSpecSchema> {
  const fit = FitSpecSchema.strip().parse(sent);
  return { ...fit, grey_percent: fit.grey_percent ?? NO_GREY };
}

export const HistorySchema = z
  .object({
    remedies: z.array(z.enum(REMEDIES)).max(REMEDIES.length).openapi({
      description: "Every remedy the client has tried, each once; none, said alone, for none. Empty: not answered.",
    }),
    transplant_year: z.number().int().min(1900).max(2100).nullable().openapi({
      description: "With a transplant only, and no later than this year.",
    }),
    skin_and_allergies: z.string().trim().min(1).max(SKIN_AND_ALLERGIES_MAX).nullable(),
  })
  .strict()
  .openapi("HairHistory", {
    description: "Health information the client told us: our records alone, never Zoho or a log.",
  });

const retiredAsRead = z.null().optional().openapi({ deprecated: true, description: "Null, for one release." });

const FitSpecReadSchema = FitSpecSchema.extend({
  product_name: z.union([z.string(), z.null()]).openapi({ description: "The product's name, never its price." }),
  head_circumference_in: retiredAsRead,
  front_to_nape_in: retiredAsRead,
  ear_to_ear_in: retiredAsRead,
  temple_to_temple_in: retiredAsRead,
  wave: retiredAsRead,
  hairline: retiredAsRead,
} satisfies Record<(typeof RETIRED_FIELDS)[number] | "product_name", z.ZodType>).openapi("HairFitSpecRead");

/** The version a write's form started from, so a write from an older copy is not taken for the latest silently. */
export const BasedOnSchema = z.union([z.uuid(), z.null()]).openapi({
  description: "The id of the version the form started from: the latest as it was read; null where there was none.",
});

/** The profile as it stands: a version, the latest. */
export const HairProfileSchema = z
  .object({
    id: z.uuid().openapi({ description: "The version's own ID, which a write names as based_on." }),
    recorded_at: z.iso.datetime(),
    measured_at: z.union([z.iso.datetime(), z.null()]).openapi({
      description:
        "When a technician or ops last recorded it: before recorded_at where the client has answered the questions before a visit since; null where those answers are all it holds.",
    }),
    fit: FitSpecReadSchema,
    history: z.union([HistorySchema, z.null()]).openapi({
      description: "Null where none was recorded.",
    }),
  })
  .strict()
  .openapi("HairProfile");

export const HairProfileVersionSchema = HairProfileSchema.extend({
  recorded_by: z.discriminatedUnion("kind", [
    z
      .object({ kind: z.literal("technician"), name: z.union([z.string(), z.null()]) })
      .strict()
      .openapi({ description: "The technician, by first name." }),
    z
      .object({ kind: z.literal("ops"), staff: z.string() })
      .strict()
      .openapi({ description: "The Access e-mail of the member of staff who corrected it." }),
    z
      .object({ kind: z.literal("client") })
      .strict()
      .openapi({ description: "The client, answering the questions before a visit." }),
  ]),
  visit: z
    .union([
      z
        .object({
          id: z.uuid(),
          date: z.union([z.iso.date(), z.null()]).openapi({ description: "Its day in India." }),
          type: z.union([z.enum(VISIT_TYPES), z.null()]),
        })
        .strict(),
      z.null(),
    ])
    .openapi({ description: "The visit it was taken at; null for a correction, and for the client's answers." }),
}).openapi("HairProfileVersion");

/** The patch on the client's head at a service of one we did not supply: each answer given, not known being one. */
const ServicedPatchSchema = z
  .object({ brand: PATCH_SAID.brand, kind: PATCH_SAID.kind, fitted_month: PATCH_SAID.fitted_month })
  .strict()
  .refine((patch) => patch.kind !== "none", { message: "they wear one", path: ["kind"] })
  .openapi("ServicedPatch", {
    description:
      "At a service of a patch we did not supply, and there alone, where it is needed: whose it is, its type and the " +
      "month it was fitted (docs/decisions/0425-clients-who-wear-their-own-hair-patch.md).",
  });

/** The technician's profile step, as their phone sends it. */
export const ProfileRequestSchema = z
  .object({
    fit: FitSpecWriteSchema,
    history: z.union([HistorySchema, z.null()]),
    based_on: BasedOnSchema,
    birth_year: z
      .union([z.number().int(), z.null()])
      .optional()
      .openapi({
        description:
          "At a demo, the year the client was born, where it is another than the card's: from 1940 to 18 years before " +
          "this one, or null to take theirs off. Left out, theirs stays as it is.",
      }),
    hair_patch: ServicedPatchSchema.optional(),
  })
  .strict()
  .openapi("TechnicianProfileRequest", {
    description:
      "The client's whole profile as it stands now: the card's latest, changed where the technician changed it. " +
      "Each is a new version.",
  });
