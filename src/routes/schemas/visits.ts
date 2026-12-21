// A visit as the client's app reads it in a list, with its photographs and any no-show note
// (src/routes/client/visits.ts), which their home, payments and the console's client record answer in too.

import { ClientFitApprovalSchema } from "./fit-approval.ts";
import { CLIENT_STEPS } from "../../policy/visit-plan.ts";
import { SignOffSchema } from "./sign-off.ts";
import { z } from "@hono/zod-openapi";
import { BOOKING_WINDOWS } from "../../config/scheduling.ts";
import { WindowHoursSchema } from "./booking.ts";
import { VISIT_TYPES } from "../../config/visit-types.ts";
import { ANGLES } from "../../domain/field/visit-photos.ts";
import { APPOINTMENT_STATUSES, STATUS_MEANINGS } from "../../domain/visits/visit-status.ts";
import { DISPUTE_RULINGS, NO_SHOW_DECISIONS } from "../../policy/no-show.ts";

const TechnicianSchema = z
  .object({ name: z.string(), initials: z.string() })
  .strict()
  .openapi("Technician", { description: "Display name and initials only." });

export const RemakeSchema = z
  .object({ type: z.enum(["first_fit", "replacement"]), why: z.enum(["partial", "recall"]) })
  .strict()
  .openapi("Remake", {
    description:
      "A first fit or replacement owed again, free, which ops call to book: one left partly done, or a hair system " +
      "of a recalled lot (docs/decisions/0192-free-remakes.md).",
  });

export const ConsultedSchema = z
  .object({
    date: z.iso.date().openapi({ description: "India's date of the consultation." }),
    technician: z.union([TechnicianSchema, z.null()]),
    recommended: z
      .string()
      .nullable()
      .openapi({
        description:
          "The tier of the first-fit service the technician recommended, as the hair profile records it; null for " +
          "none. booking.next offers the first fit as it, while it is offered.",
      }),
  })
  .strict()
  .openapi("Consulted", {
    description: "A consultation done: its day, who came, and the hair system recommended there.",
  });

export const OneVisitPriceSchema = z
  .object({
    covered: z.boolean().openapi({
      description:
        "The visit's discount code takes the whole price off every hair system offered on its day. No price is given " +
        "before the consultation (docs/decisions/0361-prices-after-the-consultation.md): the client meets it when " +
        "the technician sends the hair system to approve.",
    }),
    code: z.union([z.string(), z.null()]).openapi({ description: "The discount code on the visit; null for none." }),
  })
  .strict()
  .openapi("OneVisitPrice");

export const ProposedMoveSchema = z
  .object({
    id: z.uuid(),
    date: z.iso.date().openapi({ description: "India's date the visit would move to." }),
    window: z.enum(["morning", "afternoon", "evening"]),
    hours: WindowHoursSchema,
    technician: z.union([TechnicianSchema, z.null()]),
    expires_at: z.iso.datetime().openapi({ description: "The last moment it may be accepted." }),
  })
  .strict()
  .openapi("ProposedMove");

export const VisitSummarySchema = z
  .object({
    id: z.uuid(),
    date: z.iso.date().openapi({ description: "India's calendar date." }),
    window_label: z.enum(["morning", "afternoon", "evening"]),
    window_hours: WindowHoursSchema,
    starts_at: z.iso.datetime(),
    ends_at: z.iso.datetime(),
    arrives_by: z.iso
      .datetime()
      .openapi({ description: "The latest the technician arrives: the start and its arrival window." }),
    length_minutes: z.number().int(),
    type: z.union([z.enum(VISIT_TYPES), z.null()]),
    service: z.union([z.string(), z.null()]).openapi({
      description:
        "The service's name in the console, where it names more than the visit's kind: a first fit's hair system, " +
        "say. Null for a kind's standard service, and on a consultation and fit in one visit until the client chooses.",
    }),
    status: z.enum(APPOINTMENT_STATUSES).openapi({ description: STATUS_MEANINGS }),
    not_home: z.boolean().openapi({ description: "Closed because nobody was home: a no-show." }),
    add_ons: z.array(z.string()).openapi({
      description:
        "The names of the add-ons agreed with the visit and not taken off, in the order ops added them " +
        "(docs/decisions/0430-add-ons.md).",
    }),
    stage: z.union([z.enum(["booked", "arrived", "in_progress", "done", "closing", "missed"]), z.null()]).openapi({
      description:
        "For a visit not yet closed: still to come, the technician at the door (checked in), under way (started), closed as done " +
        "from the technician's phone, otherwise over and waiting to be closed, or over with nobody having " +
        "arrived. Null once it is closed.",
    }),
    prepaid: z.boolean().openapi({ description: "Paid for ahead, or covered by a visit credit: the visit's Prepaid." }),
    technician: z.union([TechnicianSchema, z.null()]),
    technician_pending: z.boolean().openapi({
      description:
        "Whether who is coming is still a draft, fixed and named the evening before (ADR 0290); a client is not told " +
        "the technician until then.",
    }),
    place: z
      .string()
      .openapi({ description: "The saved address's area, city and pincode, else the visit's city and pincode." }),
    client_note: z.union([z.string(), z.null()]).openapi({
      description: "The client's note to the technician on this visit, as they last wrote it; null for none.",
    }),
    pay_at_visit: z.union([z.number().int(), z.null()]).openapi({
      description: "What the client still pays by UPI at the visit, in paise; null where nothing is owed at the visit.",
    }),
    one_visit: z.union([OneVisitPriceSchema, z.null()]).openapi({
      description:
        "A consultation and fit in one visit not yet closed: the client pays only if they go ahead, once fitted, by " +
        "a link Razorpay texts them. Null for any other visit.",
    }),
    proposed_move: z.union([ProposedMoveSchema, z.null()]).openapi({
      description:
        "A move to another day ops asked the client to confirm, still open: the visit stays where it is until they " +
        "accept it (POST /api/visits/{id}/proposed-move/accept) or pick another time. Null for none.",
    }),
    latest_update: z
      .union([
        z
          .object({
            kind: z.enum(["on_the_way", "running_late", "at_the_gate"]),
            minutes: z.union([z.number().int(), z.null()]).openapi({
              description: "On the way: minutes away; running late: minutes late; null at the gate.",
            }),
            at: z.iso.datetime().openapi({ description: "When the technician sent it." }),
          })
          .strict(),
        z.null(),
      ])
      .openapi({
        description:
          "The technician's latest word while still to arrive (ADR 0145, 0255). Never where they are, nor their phone.",
      }),
    step: z
      .union([
        z
          .object({
            index: z.number().int().openapi({ description: "The step under way, counting from 1." }),
            of: z.number().int().openapi({ description: "How many steps the client is told of." }),
            name: z.enum(CLIENT_STEPS).openapi({ description: "The step, as the app names it." }),
          })
          .strict(),
        z.null(),
      ])
      .openapi({
        description:
          "The step of the visit under way, by the plan the technician's app works (src/policy/visit-plan.ts); null " +
          "unless in progress.",
      }),
    waits_until: z.union([z.iso.datetime(), z.null()]).openapi({
      description:
        "Checked in and not yet started: the last moment the technician waits at the door, the booked start or the " +
        "check-in, whichever is later, plus the wait ops set (no_show_wait_min). Null otherwise.",
    }),
    sign_off: z.union([SignOffSchema, z.null()]).openapi({
      description:
        "A fit's sign-off (ADR 0254): while the visit is under way, so the app can ask the client, and on the visit's " +
        "own page once it is done. Null before the technician asks, and for a visit that takes none.",
    }),
    fit_approval: z.union([ClientFitApprovalSchema, z.null()]).openapi({
      description:
        "A one visit's hair system, chosen with the technician, for the client to approve and pay for in the app " +
        "before the fit starts (ADR 0358); null before the technician asks, and for any other visit.",
    }),
  })
  .strict()
  .openapi("VisitSummary");
export const PhotoLinkSchema = z
  .object({
    angle: z.enum(ANGLES),
    url: z.string().openapi({ description: "Lasts 15 minutes; only the signed-in client can open it." }),
    thumbnail_url: z.union([z.string(), z.null()]).openapi({
      description:
        "Its small copy, for a row of thumbnails, likewise; null for a photograph with none, which the row shows " +
        "itself.",
    }),
    width: z.union([z.number().int(), z.null()]),
    height: z.union([z.number().int(), z.null()]),
  })
  .strict()
  .openapi("PhotoLink");
export const PhotoSetSchema = z
  .object({ before: z.array(PhotoLinkSchema), after: z.array(PhotoLinkSchema) })
  .strict()
  .openapi("PhotoSet", {
    description: "Each angle in the order front, top, left, right, hair; missing angles left out.",
  });
/** A visit the client was not home for, as their visit page and their Payments say it. */
export const NoShowNoteSchema = z
  .object({
    decision: z.enum(NO_SHOW_DECISIONS).openapi({
      description: "What ops ruled: undecided while they look at the evidence, charged, or waived.",
    }),
    waited_minutes: z.number().int().openapi({ description: "How long the technician waited at the door." }),
    charge: z
      .union([
        z
          .object({
            kept: z.number().int().openapi({ description: "In paise: what the charge kept of the visit's payment." }),
            credit_spent: z.boolean().openapi({ description: "Whether the charge spent the credit the visit used." }),
          })
          .strict(),
        z.null(),
      ])
      .openapi({
        description:
          "What the charge took, as the booking was sold to cost a no-show (ADR 0096). Null unless charged, and on a charge ruled before charges were recorded.",
      }),
    dispute: z.union([z.enum(["open", ...DISPUTE_RULINGS]), z.null()]).openapi({
      description:
        "The client's dispute of the charge: open while ops look, then refunded or upheld; null when none was raised.",
    }),
    disputable: z.boolean().openapi({
      description: "Whether the client may dispute the charge now: one that took something, not disputed yet.",
    }),
    dispute_closed_at: z.union([z.iso.datetime(), z.null()]).openapi({
      description:
        "When the days to dispute the charge ran out, once they have, for a charge that took something and was never disputed; null otherwise.",
    }),
    dispute_until: z.union([z.iso.datetime(), z.null()]).openapi({
      description:
        "The last moment the charge may be disputed, by the dispute window ops set, while `disputable`; null otherwise.",
    }),
  })
  .strict()
  .openapi("NoShowNote");
/**
 * The figures src/domain/visits/client-history.ts derives, which the client and ops
 * read from the one derivation. Each surface names its own replacement date
 * beside them: ops act on the day, the client is told only the month.
 */
export const HISTORY_FIGURES = {
  visits: z.number().int().openapi({ description: "Every visit done: a completed visit with a window." }),
  services: z.number().int(),
  replacements: z.number().int(),
  first_fit_on: z
    .union([z.iso.date(), z.null()])
    .openapi({ description: "India's date. Null when no first fit is on record, which is not the same as none." }),
  last_visit_on: z.union([z.iso.date(), z.null()]).openapi({ description: "India's date of the latest visit done." }),
  spend: z
    .number()
    .int()
    .openapi({ description: "In paise: every payment captured, less what has gone back. A credit adds nothing." }),
  spend_has_gst: z.boolean().openapi({ description: "Whether any payment in the spend carried GST." }),
};

/** A visit paid for, or booked free, on its way to being booked (ADR 0068): GET /api/me's `being_booked`. */
export const BeingBookedSchema = z
  .object({
    type: z.enum(VISIT_TYPES),
    date: z.iso.date(),
    window: z.enum(BOOKING_WINDOWS),
    hours: WindowHoursSchema,
    paid: z.boolean().openapi({ description: "Paid for in money, rather than free or covered by a credit." }),
    one_visit: z.union([OneVisitPriceSchema, z.null()]).openapi({
      description:
        "A consultation and fit in one visit, booked on /book: the code entered there, and whether it leaves " +
        "nothing to pay; no price before the consultation (ADR 0361). Null for any other visit.",
    }),
    told: z.boolean().openapi({
      description:
        "Whether the client is told on WhatsApp once it is booked: always for a payment, whose receipt goes " +
        "whatever their consent, else only with their consent to WhatsApp about visits.",
    }),
  })
  .strict();
