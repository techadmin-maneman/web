// A price, a service, a hold and a booking as the client's app reads them (src/routes/client/booking.ts), which its
// other routes, the console's and the site's published prices answer in too.

import { z } from "@hono/zod-openapi";
import { BOOKING_WINDOWS } from "../../config/scheduling.ts";
import { VISIT_TYPES } from "../../config/visit-types.ts";
import { CHARGES } from "../../policy/moving-a-visit.ts";
import { PRICE_TIER } from "../../policy/services.ts";

export const PriceSchema = z
  .object({
    amount_ex_gst: z.number().int().openapi({ description: "In paise, before GST: the main figure." }),
    amount: z.number().int().openapi({ description: "In paise, GST included: what the client pays." }),
    gst_percent: z.number(),
  })
  .strict()
  .openapi("Price");

/** A part's price: named apart from the console's price book's own "Price", as the client's visits share its spec. */
const PartPriceSchema = z
  .object({
    amount_ex_gst: z.number().int().openapi({ description: "In paise, before GST." }),
    amount: z.number().int().openapi({ description: "In paise, GST included: what the client pays for it." }),
    gst_percent: z.number(),
  })
  .strict()
  .openapi("PartPrice");

export const PricePartsSchema = z
  .object({ hair_system: PartPriceSchema, service_visit: PartPriceSchema })
  .strict()
  .openapi("PriceParts", {
    description:
      "A first fit's or a replacement's price in its two parts, GST included, whose amounts add up to it: the hair " +
      "system, any code taken off it, and the package's service visit.",
  });
const TechnicianSchema = z.object({ name: z.string(), initials: z.string() }).strict();

const TIME = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
  .openapi({ description: "India's clock, HH:MM." });

/** A window's hours on its day, as ops set them (ADR 0102): what every surface says the window is. */
export const WindowHoursSchema = z
  .object({ start: TIME, end: TIME })
  .strict()
  .openapi("WindowHours", { description: "The window's hours on its day, India's clock, as ops set them (ADR 0102)." });
/** An add-on on a visit, such as dye: its code and name, how long it adds and what it costs (docs/decisions/0431-add-ons.md). */
export const AddOnSchema = z
  .object({ code: z.string(), name: z.string(), minutes: z.number().int(), price: PriceSchema })
  .strict()
  .openapi("AddOn");

/** The most add-ons one visit may be asked with. */
const MOST_ADD_ONS = 20;

/** The add-ons asked for with a visit, by code, each once. */
export const AddOnCodesSchema = z
  .array(z.string().regex(/^[a-z][a-z0-9_]*$/))
  .max(MOST_ADD_ONS)
  .refine((codes) => new Set(codes).size === codes.length, { message: "each add-on once" });

/** The add-ons asked for in a query, by code, comma-separated: "dye,scalp_care"; as many as a hold takes, each once. */
export const AddOnsQuery = z
  .string()
  // Codes are made up to 40 letters long (src/domain/booking/add-on-settings.ts), each with its comma.
  .max(MOST_ADD_ONS * 41)
  .regex(/^[a-z][a-z0-9_]*(,[a-z][a-z0-9_]*)*$/)
  .transform((codes) => codes.split(","))
  .pipe(AddOnCodesSchema)
  .optional()
  .openapi({
    type: "string",
    description: "The add-ons asked with the visit, by code, comma-separated: each start has room for them too.",
  });

/** A service as a booking names it: its code within its kind, its name, and how long it takes. */
export const ServiceSchema = z
  .object({
    tier: z.string().openapi({ description: "Its code within its kind, which never changes." }),
    name: z.string(),
    minutes: z.number().int().openapi({ description: "How long the visit is booked for." }),
  })
  .strict()
  .openapi("VisitService");
/** A service's code within its kind, as the price book prices it (PRICE_TIER, src/policy/services.ts). */
export const Tier = z
  .string()
  .regex(PRICE_TIER)
  .optional()
  .openapi({
    description:
      "The service's code within its kind; left out, the kind's standard service while offered. A first fit has " +
      "none: it names the hair system.",
  });
export const HoldSchema = z
  .object({
    id: z.uuid(),
    type: z.enum(VISIT_TYPES),
    one_visit: z.boolean().openapi({
      description: "A consultation and fit in one visit, whose product is chosen at the visit, not the service named.",
    }),
    service: ServiceSchema.openapi({ description: "What it is for, with the length it is held and booked for." }),
    date: z.iso.date(),
    window: z.enum(BOOKING_WINDOWS),
    hours: WindowHoursSchema,
    starts_at: z.iso.datetime(),
    ends_at: z.iso.datetime(),
    arrives_by: z.iso
      .datetime()
      .openapi({ description: "The latest the technician arrives: the start and its arrival window." }),
    technician: z.union([TechnicianSchema, z.null()]).openapi({
      description: "Who is coming; null while it is a draft, fixed and named the evening before (ADR 0290).",
    }),
    price: PriceSchema,
    list_parts: z.union([PricePartsSchema, z.null()]).openapi({
      description:
        "A first fit's or a replacement's two parts before any code or advance: with the add-ons, less the code " +
        "(discount.list_price less price) and the advance, they are `price` to the paisa, or 0 where the advance is " +
        "above the total. Null for any other visit, one moved in its place, and where its price cannot be split.",
    }),
    total: z
      .number()
      .int()
      .openapi({ description: "In paise, GST included: the visit after its code, before its advance comes off." }),
    advance: z.union([z.number().int(), z.null()]).openapi({
      description:
        "In paise, GST included: the client's paid advance `price` is net of " +
        "(docs/decisions/0432-an-advance-on-the-fit.md); null for none.",
    }),
    advance_paid_on: z
      .union([z.iso.date(), z.null()])
      .openapi({ description: "The day in India that advance was paid; null for none, or not known." }),
    late_fee: z.union([PriceSchema, z.null()]).openapi({
      description: "The late fee moving it inside the notice costs, where it is sold to charge one; else null.",
    }),
    free_until: z.iso.datetime().openapi({ description: "Until then, moving or cancelling is free." }),
    change_notice_hours: z
      .number()
      .int()
      .openapi({
        description:
          "The notice it is sold under: how many hours before its start moving or cancelling stops being free, as " +
          "ops set it when the hold was made (24 to begin with).",
      }),
    late_change_charge: z.enum(CHARGES).openapi({
      description:
        "What moving or cancelling it inside the notice costs, as it is sold: nothing, its late fee (late_fee), or " +
        "the visit itself, whose payment is kept or whose credit is spent (visit).",
    }),
    expires_at: z.iso.datetime(),
    pay_by: z.iso.datetime().openapi({
      description:
        "The last moment a payment counts as made in time: expires_at and the grace after it. Checkout closes then.",
    }),
    state: z.enum(["held", "expired", "booked", "released"]),
    paid: z.boolean().openapi({ description: "Razorpay has confirmed the payment; the visit is being booked." }),
    told: z.boolean().openapi({
      description:
        "Whether they are told on WhatsApp once it is booked: always for a payment, whose receipt goes even after a no, " +
        "else unless they said no to WhatsApp about their visits. Booking in the app ends a stop, so it is read after.",
    }),
    under_way: z
      .boolean()
      .openapi({ description: "Paid for, or taken free, and not booked yet: `state` is still held." }),
    visit_id: z.union([z.uuid(), z.null()]).openapi({ description: "The visit it became, once booked." }),
    moves_visit_id: z
      .union([z.uuid(), z.null()])
      .openapi({ description: "The visit this hold moves; null for a new booking." }),
    move_kind: z.union([z.enum(["move", "replace"]), z.null()]).openapi({
      description:
        "How it moves that visit: `move`, in its place, its payment carried over; `replace`, late, as a new visit " +
        "paid for again. Null for a new booking.",
    }),
    credit: z
      .union([
        z
          .object({ remaining: z.number().int().openapi({ description: "Credits left once this one is used." }) })
          .strict(),
        z.null(),
      ])
      .openapi({ description: "A service-visit credit covers it, so payment is skipped." }),
    discount: z
      .union([
        z
          .object({
            code: z.string(),
            amount_ex_gst: z.union([z.number().int(), z.null()]).openapi({
              description: "In paise: what the code takes off before GST; null until the price it comes off is known.",
            }),
            list_price: z
              .union([PriceSchema, z.null()])
              .openapi({ description: "The price before the code; price is what is left, with GST on it." }),
          })
          .strict(),
        z.null(),
      ])
      .openapi({ description: "The discount code entered on it (docs/decisions/0108-discount-codes.md); else null." }),
    add_ons: z.array(AddOnSchema).openapi({
      description:
        "The add-ons held with it (docs/decisions/0431-add-ons.md), each its part of service.minutes and price, " +
        "which are the whole.",
    }),
  })
  .strict()
  .openapi("Hold");

export const BookingSchema = z
  .object({
    hold_id: z.uuid(),
    checkout: z
      .union([
        z
          .object({
            key_id: z.string(),
            order_id: z.string(),
            amount: z.number().int(),
            currency: z.literal("INR"),
            name: z.string(),
            description: z.string(),
            prefill: z.object({ name: z.string(), contact: z.string() }).strict(),
          })
          .strict(),
        z.null(),
      ])
      .openapi({ description: "What Razorpay Checkout opens with; null for a free visit, booked without paying." }),
  })
  .strict()
  .openapi("Booking");

/** What the client may book in the app, and what the booking sheet opens with. */
export const BookingOfferSchema = z
  .object({
    self_serve: z.boolean().openapi({ description: "Booking every kind of visit in the app is on." }),
    pay_before_fit: z.boolean().openapi({
      description:
        "A consultation and fit in one visit is approved and paid for in the app before the fit, not by a link once " +
        "fitted (docs/decisions/0358-the-fit-is-paid-before-it-starts.md).",
    }),
    self_serve_kinds: z.array(z.enum(VISIT_TYPES)).openapi({
      description:
        "The kinds of visit the client books, moves and cancels in the app; for any other the app opens WhatsApp.",
    }),
    types: z.array(z.enum(VISIT_TYPES)).openapi({ description: "What the client may book now." }),
    services: z
      .array(
        z
          .object({
            type: z.enum(VISIT_TYPES),
            tier: z.string().openapi({ description: "Its code within its kind, which booking it names." }),
            name: z.string(),
            description: z
              .union([z.string(), z.null()])
              .openapi({ description: "The line ops wrote to read under its name; null for none." }),
            minutes: z.number().int().openapi({ description: "How long the visit is booked for." }),
            price: PriceSchema.openapi({ description: "Its price tomorrow, the first day it can be booked." }),
            parts: z.union([PricePartsSchema, z.null()]).openapi({
              description: "A first fit's and a replacement's price in its parts; null for any other visit.",
            }),
            add_ons: z.array(AddOnSchema).openapi({
              description:
                "The add-ons on offer with it, at their prices tomorrow (docs/decisions/0431-add-ons.md); none for a " +
                "demo, or while none has a price and minutes.",
            }),
          })
          .strict()
          .openapi("OfferedService"),
      )
      .openapi({
        description:
          "Every service of those kinds offered and priced now, a kind at a time, in the console's order. A " +
          "first fit's are the hair systems ops offer; with none, a first fit cannot be booked yet.",
      }),
    one_visit: z
      .union([
        z
          .object({
            minutes: z.number().int().openapi({ description: "How long it is held: both visits'." }),
            add_ons: z
              .array(z.object({ code: z.string(), name: z.string(), minutes: z.number().int() }).strict())
              .openapi({
                description:
                  "The add-ons offered with it (docs/decisions/0431-add-ons.md), by their minutes: no price before " +
                  "the consultation, as theirs are paid with the fit.",
              }),
          })
          .strict(),
        z.null(),
      ])
      .openapi({
        description:
          "A consultation and fit in one visit, offered beside the consultation while a hair system is offered " +
          "tomorrow, with nothing paid until the client is fitted " +
          "(docs/decisions/0105-a-consultation-and-fit-in-one-visit.md); null where it is not.",
      }),
    next: z
      .union([
        z
          .object({
            type: z.enum(["first_fit", "service", "replacement"]),
            tier: z
              .string()
              .nullable()
              .openapi({
                description:
                  "The service it is offered as: the one the client's last visit of its kind was, while that is " +
                  "offered, else its kind's first in the console's order (ADR 0085). Null while its kind offers " +
                  "none, as a first fit does before ops offer a hair system: it cannot be booked yet.",
              }),
            due_on: z.iso.date().openapi({
              description:
                "India's day it fell or falls due: a service's from the last visit and the cadence, a " +
                "replacement's the piece's own, a first fit's from the consultation and the lead time.",
            }),
            date: z.iso.date().openapi({
              description: "India's day it is offered on: the day it falls due, or tomorrow once that has passed.",
            }),
            window: z.union([z.enum(BOOKING_WINDOWS), z.null()]),
          })
          .strict(),
        z.null(),
      ])
      .openapi({
        description:
          "What the app offers next, with nothing booked, for the booking sheet to open with: the first fit " +
          "once the consultation is done, from the lead time and in the consultation's window; " +
          "or the next service on its due day, in the last visit's window, or the replacement where the piece " +
          "falls due first, on the earlier of its own due day and the service's (ADR 0086).",
      }),
  })
  .strict();

/** A start on a day's grid (docs/decisions/0210-booking-by-start-time.md), as the client picks one. */
export const StartSchema = z
  .object({
    time: z.string().openapi({ description: "India's clock, as 11:30." }),
    starts_at: z.iso.datetime().openapi({ description: "When the visit starts." }),
    arrives_by: z.iso
      .datetime()
      .openapi({ description: "The latest the technician arrives: the start and its arrival window." }),
    open: z.boolean().openapi({
      description: "Whether a technician can take it, with room for the drives either side. False when taken.",
    }),
    change_charged: z.boolean().openapi({
      description: "Booked now, moving or cancelling it would already cost the client: it starts inside the notice.",
    }),
    recommended: z.boolean().openapi({
      description:
        "One of the day's open starts that cost least, as booking weighs who takes a start, as many as ops set, " +
        "marked Recommended " +
        "(docs/decisions/0293-steering-booking-times.md).",
    }),
  })
  .strict()
  .openapi("Start");

/** The start a site's form chose, beside the window it falls in. */
export const FormStartSchema = z.iso.datetime().optional().openapi({
  description: "The start chosen, on `date`; left out, any start in the window, the best first.",
});

/** Whether a form's start, where it named one, falls on its date in India. */
export const startOnDate = (form: { readonly date: string; readonly starts_at?: string | undefined }): boolean =>
  form.starts_at === undefined ||
  new Date(Date.parse(form.starts_at) + 330 * 60_000).toISOString().slice(0, 10) === form.date;
