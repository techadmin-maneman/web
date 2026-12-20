// The technician API's schemas (./jobs.ts): what each call takes and answers.

import { FitApprovalSchema } from "../schemas/fit-approval.ts";
import { OwnPatchSchema } from "../schemas/own-patch.ts";
import { SignOffSchema } from "../schemas/sign-off.ts";
import { RescheduleAskedSchema } from "../schemas/reschedule.ts";
import { z } from "@hono/zod-openapi";
import { ANGLES, PHASES } from "../../domain/field/visit-photos.ts";
import { PatchSeenSchema } from "../../domain/field/job-event-bodies.ts";
import { BOOKED_VIA, REMINDER_STATES } from "../../domain/field/job-card.ts";
import { CARD_STEPS, SENT_BACK_KINDS } from "../../policy/in-job-steps.ts";
import { HairProfileSchema } from "../schemas/hair-profile.ts";
import { ServiceEverySchema } from "../schemas/current-patch.ts";
import { PieceSchema } from "./pieces.ts";
import { HandoffSchema, TechnicianAlertsSchema } from "../schemas/client-record.ts";
import { JobSheetItemSchema } from "../schemas/job-sheet.ts";
import { AddressSchema, JobSummarySchema } from "../schemas/tech-jobs.ts";

export const jobId = z.object({ id: z.uuid() });

/** The header every write carries, so a replay lands once. */
export const EVENT_ID_HEADER = "X-Client-Event-Id";
/** The job's start as the phone holds it, which a write may carry. */
export const JOB_STARTS_AT_HEADER = "X-Job-Starts-At";
export const EventIdSchema = z
  .object({
    "x-client-event-id": z
      .string()
      .regex(/^[A-Za-z0-9_-]{8,64}$/)
      .openapi({
        description:
          "The phone's own ID for this write; a replay of it changes nothing. A UUIDv7 carries the moment it was queued.",
      }),
    "x-job-starts-at": z.iso.datetime().optional().openapi({
      description:
        "The job's starts_at as the phone holds it. When ops have moved the job since, the write is superseded, field time.",
    }),
  })
  .openapi({ description: "Every write's headers." });

const ProgressSchema = z
  .object({
    checked_in_at: z.union([z.iso.datetime(), z.null()]),
    wait_ends_at: z.union([z.iso.datetime(), z.null()]).openapi({
      description:
        "When the job may close as a no-show, from the check-in we hold, or from the booked start for one before it; " +
        "null before one landed.",
    }),
    distance_m: z.union([z.number().int(), z.null()]).openapi({
      description: "How far from the address that check-in was; null when nothing could be measured.",
    }),
    started_at: z.union([z.iso.datetime(), z.null()]),
    steps_done: z.array(z.enum(CARD_STEPS)).openapi({
      description: "The steps that have reached us, in that order: the job's events, and the profile once recorded.",
    }),
    outcome: z.union([z.string(), z.null()]),
  })
  .strict()
  .openapi("TechnicianJobProgress");

const OfferedSchema = z
  .object({
    code: z.string().openapi({ description: "What the consumables step sends back." }),
    name: z.string(),
    unit: z.string().openapi({ description: "What one is counted in: strip, ml, sachet." }),
    expected: z.number().int().openapi({
      description: "How many this job's service is expected to use; 0 for one it lists no use for.",
    }),
    in_kit: z.number().openapi({ description: "What the technician's kit holds; below 0 where more was used." }),
  })
  .strict()
  .openapi("TechnicianConsumable");

const KitHairSystemSchema = z
  .object({
    code: z.string().openapi({ description: "What the piece step sends back as stock_code." }),
    name: z.string(),
    held: z.number().int().openapi({ description: "How many pieces of it the kit holds." }),
    product: z.string().openapi({ description: "The tier of the first-fit service it is sold as." }),
    base_width_in: z.number(),
    base_length_in: z.number(),
    colour: z.string(),
    grey_percent: z.number().int(),
    density_percent: z.number().int(),
    units: z
      .array(
        z
          .object({
            code: z.string().openapi({ description: "The label, as the piece step sends it back as piece_code." }),
            lot_code: z.union([z.string(), z.null()]),
            expires_on: z.union([z.iso.date(), z.null()]),
          })
          .strict(),
      )
      .openapi({ description: "Its pieces the kit holds labelled, soonest to expire first." }),
  })
  .strict()
  .openapi("KitHairSystem");

const ProductSchema = z
  .object({
    tier: z.string().openapi({ description: "What the piece step sends back as product." }),
    name: z.string(),
  })
  .strict()
  .openapi("TechnicianProduct");

export const JobDetailSchema = JobSummarySchema.extend({
  address: AddressSchema,
  access_notes: z.union([z.string(), z.null()]),
  client: z
    .union([
      z
        .object({
          name: z.string(),
          mobile: z.string(),
          note: z.union([z.string(), z.null()]),
          whatsapp: z.boolean().openapi({
            description: "Whether they take messages about their visits on WhatsApp, as the card's presets go.",
          }),
        })
        .strict(),
      z.null(),
    ])
    .openapi({ description: "Null until the day before the visit." }),
  progress: ProgressSchema,
  no_show_wait_min: z.number().int().openapi({
    description:
      "How long this visit's type waits before a no-show may be closed, so a phone with no signal can count it.",
  }),
  checkin_from: z.iso.datetime().openapi({
    description:
      "The earliest moment the job takes a check-in or a start: the booked start less the minutes ops allow.",
  }),
  checkin_radius_m: z.number().int().openapi({
    description: "How near the address a check-in must be, in metres, as ops set it.",
  }),
  pieces: z
    .union([z.array(PieceSchema), z.null()])
    .openapi({ description: "The client's pieces, newest fit first. Null until the day before the visit." }),
  last_visit: z
    .union([
      z
        .object({
          date: z.iso.date(),
          technician: z.union([z.string(), z.null()]).openapi({ description: "The first name of who did it." }),
        })
        .strict(),
      z.null(),
    ])
    .openapi({ description: "The client's latest earlier visit with after photographs; null for a first visit." }),
  reminder: z
    .union([
      z.object({ state: z.enum(REMINDER_STATES), delivered_at: z.union([z.iso.datetime(), z.null()]) }).strict(),
      z.null(),
    ])
    .openapi({
      description:
        "The day-before or arrival WhatsApp to the client: on its way, sent, or delivered and when; null when none went, as when one was skipped or failed.",
    }),
  steps: z.array(z.enum(CARD_STEPS)).openapi({
    description:
      "The steps this visit type runs, in order; a consultation's, a one visit's and a first fit's take the profile.",
  }),
  checklist: z
    .array(JobSheetItemSchema)
    .openapi({ description: "This kind of visit's checklist, as ops set it in the console, in its order." }),
  checklist_if_declined: z.array(JobSheetItemSchema).openapi({
    description:
      "On a one visit, the checklist it runs once the client decides against the fit: the consultation's alone. " +
      "Empty on any other visit.",
  }),
  partial_reasons: z
    .array(JobSheetItemSchema)
    .openapi({ description: "The reasons a job may be left partly done, as ops set them, in their order." }),
  lost_reasons: z.array(JobSheetItemSchema).openapi({
    description:
      "On a consultation and a one visit, why a client may not go ahead with a fit, as ops set them, in their " +
      "order (ADR 0149). Empty for any other visit.",
  }),
  not_fitted_reasons: z.array(JobSheetItemSchema).openapi({
    description:
      "On a visit that fits a piece, why it may not be fitted today, as ops set them, in their order (ADR 0270). " +
      "Empty for any other visit.",
  }),
  failure_reasons: z.array(JobSheetItemSchema).openapi({
    description:
      "On a replacement, why the piece that came off may have failed, as ops set them, in their order: what the " +
      "technician picks from where it came off before it was due (ADR 0273). Empty for any other visit.",
  }),
  consumables: z.array(OfferedSchema).openapi({
    description:
      "Every consumable the technician may record, those this job's service is expected to use first, " +
      "each with the count its stepper starts at.",
  }),
  kit_hair_systems: z.array(KitHairSystemSchema).openapi({
    description:
      "On a visit that fits a piece, the hair systems the technician's kit holds, by name, with the spec each is " +
      "matched to the client's hair profile by. Empty for any other visit.",
  }),
  products: z.array(ProductSchema).openapi({
    description:
      "On a visit that takes the hair profile (a consultation, a one visit and a first fit), the products by name " +
      "and never by price: the first fit's services offered on the visit's day, in ops' order, which a one visit's " +
      "client chooses from and the profile names. Empty for any other visit.",
  }),
  payment_link: z
    .union([
      z
        .object({
          url: z.union([z.string(), z.null()]).openapi({
            description: "The link Razorpay texted the client, to show them; null until Razorpay has made it.",
          }),
          paid: z.boolean(),
          closed: z.boolean().openapi({
            description: "Whether it has closed unpaid, as the Tasks board counts it: sent again, nothing would go.",
          }),
        })
        .strict(),
      z.null(),
    ])
    .openapi({ description: "On a one visit closed as done with the client fitted, its payment link; else null." }),
  discount_code: z
    .union([
      z
        .object({
          code: z.string(),
          given_by: z.enum(["client", "technician", "ops"]).openapi({
            description: "client: as they booked; ops: on the booking in the console; technician: at the visit.",
          }),
        })
        .strict(),
      z.null(),
    ])
    .openapi({
      description:
        "On a one visit, the discount code already on it, so the outcome step asks for none; never what it takes " +
        "off. Null on any other visit, and on a one visit with no code.",
    }),
  client_choice: z
    .union([
      z.object({ declined: z.literal(true) }).strict(),
      z
        .object({ product: z.string().openapi({ description: "The product's tier, from the card's products." }) })
        .strict(),
      z.object({ product: z.string(), fit_later: z.literal(true) }).strict(),
      z.null(),
    ])
    .openapi({
      description:
        "On a one visit, what the client decided as its piece step recorded it: the product they chose, fitted " +
        "then or with its fit booked for another day, or that they decided against the fit. Null until the piece " +
        "step lands, and on any other visit.",
    }),
  profile: z.union([HairProfileSchema, z.null()]).openapi({
    description:
      "The client's hair profile as it stands, for the piece card and for the profile step to start from. Null until " +
      "the day before the visit, or before one is recorded.",
  }),
  birth_year: z.union([z.number().int(), z.null()]).openapi({
    description:
      "The year the client was born, for a demo to start from. Null until someone asks them, at any other visit, and " +
      "until the day before this one.",
  }),
  client_alerts: TechnicianAlertsSchema,
  current_patch: z.union([PatchSeenSchema, z.null()]).openapi({
    description:
      "The patch the client wears that we did not supply, as last recorded, for the close to start from " +
      "(docs/decisions/0407-the-patch-they-wear.md). Null until it is, once we have fitted them, and until the day " +
      "before the visit.",
  }),
  service_every: z.union([ServiceEverySchema, z.null()]).openapi({
    description: "At a service visit, for the close to start from (ADR 0426); null at any other, and while locked.",
  }),
  handoff: HandoffSchema,
  client_visits: z
    .union([
      z
        .object({
          count: z.number().int().nonnegative(),
          first: z.union([z.iso.date(), z.null()]).openapi({ description: "The first's day in India; null for none." }),
        })
        .strict(),
      z.null(),
    ])
    .openapi({
      description:
        "How many of the client's visits closed before this one, as Client history lists them, and when the first " +
        "was. Null until the day before the visit.",
    }),
  reschedule_asked: z.union([RescheduleAskedSchema, z.null()]).openapi({
    description: "The technician's open ask that ops move the visit, until it is settled; null for none.",
  }),
  booked_via: z.union([z.enum(BOOKED_VIA), z.null()]).openapi({
    description:
      "Where the visit was booked: the client's app, the site, or ops in the console. Null until the day before the " +
      "visit, and for one booked before this was kept.",
  }),
  pay_before_fit: z
    .boolean()
    .openapi({ description: "A one visit whose client pays in the app before the fit (ADR 0358)." }),
  fit_approval: z
    .union([FitApprovalSchema, z.null()])
    .openapi({ description: "That approval; null before it is asked." }),
  own_patch: z.union([OwnPatchSchema, z.null()]).openapi({
    description:
      "On the service of a patch we did not supply, whether the client has accepted its line (ADR 0406): the " +
      "checklist waits until they have. Null for every other visit.",
  }),
  may_be_service: z.boolean().openapi({
    description:
      "A demo whose client we have not fitted, which may become a service of their own hair patch (ADR 0425).",
  }),
  sign_off: z.union([SignOffSchema, z.null()]).openapi({
    description:
      "A fit's sign-off (ADR 0254): asked, flagged with the client's words, signed or declined. Null before it is " +
      "asked, and for a visit that takes none. Outcome's done waits for signed or declined.",
  }),
  sent_back: z
    .array(
      z
        .object({
          kind: z.enum(SENT_BACK_KINDS),
          reason: z.string().openapi({ description: "Why ops sent it back, as they wrote it." }),
          sent_at: z.iso.datetime(),
        })
        .strict(),
    )
    .openapi({
      description:
        "The steps ops sent back to the technician, oldest first: each opens again, lands even after the close, and " +
        "leaves this list once it has (ADR 0246).",
    }),
}).openapi("TechnicianJobDetail");

export const AcceptedSchema = z
  .object({
    event_id: z.string(),
    replayed: z.boolean().openapi({ description: "True when this write had already landed." }),
    write_state: z.enum(["pending", "written", "rejected"]).openapi({
      description: '"written" once the step has landed, which it has.',
    }),
    fsm_write_state: z.enum(["pending", "written", "rejected"]).openapi({
      description: "write_state, under its old name, for phones that read it.",
      deprecated: true,
    }),
    progress: ProgressSchema,
  })
  .strict()
  .openapi("TechnicianWriteAccepted");

export const CheckInRequestSchema = z
  .object({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    accuracy_m: z.number().min(0).max(100_000).nullable().optional(),
    at: z.iso.datetime().optional().openapi({
      description:
        "The phone's clock, kept within bounds and never later than we received it; left out, the event ID's time, else ours.",
    }),
  })
  .strict()
  .openapi("CheckInRequest");

export const CheckInSchema = z
  .object({
    passed: z.boolean(),
    distance_m: z.union([z.number().int(), z.null()]).openapi({
      description: "Null when the address has no coordinates, so nothing could be measured.",
    }),
    radius_m: z.number().int(),
    checked_in_at: z.iso.datetime(),
    wait_ends_at: z
      .union([z.iso.datetime(), z.null()])
      .openapi({ description: "When the job may be closed as a no-show; null when the check-in failed." }),
    accepted: z.union([AcceptedSchema, z.null()]),
  })
  .strict()
  .openapi("CheckIn");

export const UploadUrlRequestSchema = z
  .object({ phase: z.enum(PHASES), angle: z.enum(ANGLES) })
  .strict()
  .openapi("TechnicianPhotoUrlRequest");

export const UploadUrlSchema = z
  .object({
    upload_url: z.string().openapi({ description: "A path on this host. PUT the photograph there." }),
    small_upload_url: z.string().openapi({
      description: "A path on this host. PUT the photograph's small copy there, once the photograph is in.",
    }),
    expires_at: z.iso.datetime(),
  })
  .strict()
  .openapi("TechnicianPhotoUrl");

export const PhotosRequestSchema = z
  .object({ phase: z.enum(PHASES), unavailable: z.literal(true).optional() })
  .strict()
  .openapi("TechnicianPhotosRequest");

export const NoShowSchema = z
  .object({
    closed: z.boolean(),
    wait_ends_at: z.iso.datetime(),
    case_id: z.union([z.uuid(), z.null()]),
    accepted: z.union([AcceptedSchema, z.null()]),
  })
  .strict()
  .openapi("NoShowClose");

export const ProfileRecordedSchema = z
  .object({
    event_id: z.string(),
    replayed: z.boolean().openapi({ description: "True when this write had already landed." }),
    progress: ProgressSchema,
  })
  .strict()
  .openapi("TechnicianProfileRecorded", { description: "Kept in our records alone." });
