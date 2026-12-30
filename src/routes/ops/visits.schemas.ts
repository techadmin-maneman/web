// The shapes of the console's booking routes (./visits.ts): a visit's price and service, who is free, how it would
// be paid, the remakes it may make good, and the fortnight's windows for a client.

import { z } from "@hono/zod-openapi";
import { BOOKING_WINDOWS } from "../../config/scheduling.ts";
import { VISIT_TYPES } from "../../config/visit-types.ts";
import { PAYS } from "../../domain/booking/visit-booking.ts";
import { PersonNameSchema } from "../../http/openapi.ts";
import { AddOnCodesSchema, AddOnsQuery, FormStartSchema, ServiceSchema, startOnDate } from "../schemas/booking.ts";
import { ClientAddressSchema } from "../schemas/clients.ts";
import { PRICE_TIER } from "../../policy/services.ts";

/** What the console asks the fortnight of windows for. */
export const AvailabilityQuerySchema = z.object({
  client: z.uuid(),
  kind: z.enum(VISIT_TYPES),
  tier: z.string().regex(PRICE_TIER).optional().openapi({
    description:
      "The service; left out, the one the client's profile recommends for a first fit, else the standard one.",
  }),
  from: z.iso.date().optional().openapi({ description: "The first day; tomorrow if left out, or if earlier." }),
  one_visit: z
    .enum(["true", "false"])
    .optional()
    .openapi({ description: "A first fit booked as a consultation and fit in one visit: held for both." }),
  add_ons: AddOnsQuery,
});
export type AvailabilityQuery = z.infer<typeof AvailabilityQuerySchema>;

/** A visit's price, as the client's app gives it; the console's own "Price" is a row of the price book. */
const PriceSchema = z
  .object({
    amount_ex_gst: z.number().int().openapi({ description: "In paise, before GST." }),
    amount: z.number().int().openapi({ description: "In paise, GST included: what the client pays." }),
    gst_percent: z.number(),
  })
  .strict()
  .openapi("VisitPrice");

/** An add-on offered with the visit: its code and name, the minutes it adds, and its price. */
const AddOnOfferSchema = z
  .object({ code: z.string(), name: z.string(), minutes: z.number().int(), price: PriceSchema })
  .strict()
  .openapi("AddOnOffer");

const TechnicianSchema = z.object({ id: z.string(), name: z.string() }).strict().openapi("FreeTechnician");

/** A technician who can take a start, and the minutes of driving it adds to their day. */
const StartTakerSchema = z
  .object({ id: z.string(), name: z.string(), added_drive_minutes: z.number().int() })
  .strict()
  .openapi("StartTaker");

const ServiceOfferSchema = z
  .object({ tier: z.string(), name: z.string(), minutes: z.number().int(), price: PriceSchema })
  .strict()
  .openapi("ServiceOffer");

const PaysSchema = z.enum(PAYS).openapi({
  description:
    "How the visit is paid for: nothing at booking (free, or a consultation and fit in one visit, paid by a link " +
    "once fitted), a service-visit credit, a payment link Razorpay texts the client, or, while online payment is " +
    "off, by UPI at the visit, which ops then record.",
});

const OwedSchema = z
  .object({
    id: z
      .string()
      .openapi({ description: "The visit left partly done, or the piece to replace: what `covers` names." }),
    why: z.enum(["partial", "recall", "failed"]).openapi({
      description: "Left partly done, a piece of a recalled lot, or a piece that failed with none fitted since.",
    }),
    piece_code: z.union([z.string(), z.null()]),
    since: z.string().openapi({ description: "When it became owed: the visit's start, the recall, or the failure." }),
  })
  .strict()
  .openapi("OwedRemake");

export const OpsAvailabilitySchema = z
  .object({
    kind: z.enum(VISIT_TYPES),
    needs_profile: z.boolean().openapi({
      description:
        "A first fit for a client with no hair profile, which booking refuses: record it first. A one visit measures " +
        "it there and then, so is not held back by it.",
    }),
    services: z.array(ServiceOfferSchema).openapi({ description: "The kind's services offered on the first day." }),
    service: ServiceSchema.openapi({
      description:
        "The service the windows are for: the one asked; for a first fit, else the client's recommended one; else the standard one.",
    }),
    recommended: z.union([z.string(), z.null()]).openapi({
      description: "A first fit's hair system as the client's latest profile recommends it, by tier; null for none.",
    }),
    pays: PaysSchema,
    advance: z
      .number()
      .int()
      .nullable()
      .openapi({
        description:
          "In paise, with GST: the client's paid advance a first fit booked now is net of " +
          "(docs/decisions/0432-an-advance-on-the-fit.md). Null for none, a one visit and every other kind.",
      }),
    credits: z.number().int().openapi({ description: "The service-visit credits the client has to spend." }),
    add_ons: z.array(AddOnOfferSchema).openapi({
      description:
        "The add-ons offered with the service on the first day (docs/decisions/0431-add-ons.md): their minutes and " +
        "prices, which a one visit pays with its fit; none for a demo, or while none has a price and minutes.",
    }),
    owed: z.array(OwedSchema).openapi({
      description:
        "What a visit of this kind may make good for the client, free and with no late fee, oldest first " +
        "(docs/decisions/0192-free-remakes.md).",
    }),
    address: z.union([ClientAddressSchema, z.null()]).openapi({
      description:
        "The address the visit would go to, the client's own now, whole or not. Null while they have none, and to a " +
        "caller who may not open the client's record, nor work for Growth on one still a lead.",
    }),
    address_pincode: z.union([z.string(), z.null()]).openapi({
      description:
        "That address's pincode, for every caller; empty where it was left out. Null only while they have none.",
    }),
    address_refusal: z.union([z.enum(["address_required", "not_served"]), z.null()]).openapi({
      description:
        "What the address stops the visit for, as booking it would be refused: address_required, with none or a part " +
        "missing; not_served, in a pincode we do not come to, or, for a consultation or a one visit, one taking no new " +
        "clients. No days are given with either. Null where nothing stops it.",
    }),
    days: z.array(
      z
        .object({
          date: z.iso.date(),
          windows: z.array(
            z
              .object({
                window: z.enum(BOOKING_WINDOWS),
                start: z.string().openapi({ description: "When the window starts that day, in India's time." }),
                end: z.string(),
                technicians: z.array(TechnicianSchema).openapi({
                  description:
                    "Who in the caller's cities is free for the visit: never the technician who took the client's visit " +
                    "just before or just after it.",
                }),
              })
              .strict(),
          ),
          starts: z
            .array(
              z
                .object({
                  time: z.string().openapi({ description: "India's clock, as 11:30." }),
                  starts_at: z.iso.datetime(),
                  technicians: z.array(StartTakerSchema).openapi({
                    description: "Who in the caller's cities can take it, the least added driving first.",
                  }),
                })
                .strict()
                .openapi("OpsStart"),
            )
            .openapi({
              description: "The day's starts someone can take (docs/decisions/0210-booking-by-start-time.md).",
            }),
        })
        .strict(),
    ),
  })
  .strict()
  .openapi("OpsAvailability");

/** What the console books. */
export const VisitToBookSchema = z
  .object({
    client: z.uuid(),
    kind: z.enum(VISIT_TYPES),
    tier: z.string().regex(PRICE_TIER).optional().openapi({
      description: "The service; left out, the kind's standard one. A first fit names the hair system.",
    }),
    technician: z
      .string()
      .min(1)
      .max(100)
      .optional()
      .openapi({
        description:
          "The technician ops chose; left out, whoever is free. Never the one who took the client's visit just before or " +
          "just after it.",
      }),
    date: z.iso.date(),
    window: z.enum(BOOKING_WINDOWS),
    starts_at: FormStartSchema,
    one_visit: z
      .boolean()
      .optional()
      .openapi({ description: "A consultation and fit in one visit: a first fit, morning or afternoon." }),
    code: z.string().min(1).max(40).optional().openapi({ description: "A discount code the client gave." }),
    add_ons: AddOnCodesSchema.optional().openapi({
      description:
        "The add-ons with the visit, by code, from availability's `add_ons`: their minutes and prices added; a one " +
        "visit's are paid with its fit.",
    }),
    name: PersonNameSchema.optional().openapi({
      description: "The client's name, which a booking needs: for one who has given none, as they may on WhatsApp.",
    }),
    covers: z.string().min(1).max(64).optional().openapi({
      description:
        "One of availability's `owed`, which the visit makes good: free, with no late fee. Not with a one visit or a code.",
    }),
  })
  .strict()
  .refine(startOnDate, { message: "the start is on another day", path: ["starts_at"] })
  .openapi("VisitToBook");

const OUTCOMES = ["booked", "being_booked", "awaiting_payment"] as const;

export const OpsBookingSchema = z
  .object({
    hold_id: z.uuid(),
    outcome: z.enum(OUTCOMES).openapi({
      description:
        "booked: the visit is written. being_booked: it is on its way to the field record, within a minute. " +
        "awaiting_payment: the slot is held and the link sent; the visit is booked once the client pays.",
    }),
    visit_id: z.union([z.uuid(), z.null()]).openapi({ description: "The visit, once booked." }),
    pays: PaysSchema,
    service: ServiceSchema,
    price: PriceSchema.openapi({ description: "What the client pays: the service's price less any code." }),
    date: z.iso.date(),
    window: z.enum(BOOKING_WINDOWS),
    starts_at: z.iso.datetime().openapi({ description: "The start the visit is booked at." }),
    technician: TechnicianSchema,
    technician_draft: z.boolean().openapi({
      description:
        "Whether the technician is a draft the evening's re-plan may still change, fixed the evening before " +
        "(ADR 0290); never where ops chose them.",
    }),
    link: z
      .union([
        z
          .object({
            url: z.string(),
            open_until: z.iso.datetime(),
            texted: z.boolean().openapi({
              description:
                "Whether Razorpay texted it: never to a number messaging may not text (a staging test record).",
            }),
          })
          .strict(),
        z.null(),
      ])
      .openapi({
        description: "The payment link for the client, whether it was texted, and when it closes and the slot goes.",
      }),
  })
  .strict()
  .openapi("OpsBooking");
