// GET /api/availability/public: the days and starts the site's booking form can book at a pincode, for each of its
// plans (src/domain/booking/open-windows.ts), as ./consultations.ts then takes the booking.

import { createRoute, z } from "@hono/zod-openapi";
import { openDays, tellIfFullyBooked } from "../../domain/booking/open-windows.ts";
import { waitsOnLink } from "../../domain/booking/own-patch-from-form.ts";
import { siteDye } from "../../domain/booking/site-visit.ts";
import { siteBookingOf } from "../../http/public-form.ts";
import { takesNewClients } from "../../domain/clients/service-area.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { indiaInstant } from "../../lib/india-time.ts";
import { PLANS } from "../../policy/one-visit.ts";
import { takesPaymentsOnline } from "../../providers/payments/index.ts";
import { DyeSchema, WindowHoursSchema } from "../schemas/booking.ts";
import { PincodeSchema } from "../schemas/service-area.ts";

const OpenWindowsSchema = z
  .object({
    plan: z.enum(PLANS),
    days: z
      .array(
        z
          .object({
            date: z.iso.date(),
            windows: z
              .object({ morning: z.boolean(), afternoon: z.boolean(), evening: z.boolean() })
              .strict()
              .openapi({ description: "true where booking that window now would be taken; false where it is full." }),
            hours: z
              .object({ morning: WindowHoursSchema, afternoon: WindowHoursSchema, evening: WindowHoursSchema })
              .strict()
              .openapi({ description: "Each window's hours that day, as ops set them." }),
            starts: z
              .array(
                z
                  .object({ time: z.string(), starts_at: z.iso.datetime(), open: z.boolean() })
                  .strict()
                  .openapi("FormStart"),
              )
              .openapi({
                description:
                  "The day's starts a step apart, each open or taken (docs/decisions/0210-booking-by-start-time.md).",
              }),
            price: z
              .number()
              .int()
              .nullable()
              .openapi({
                description:
                  "What booking the day costs, in paise, paid online as it is booked: a service of the visitor's own " +
                  "patch. Null where nothing is paid to book, or the day cannot be booked.",
              }),
          })
          .strict(),
      )
      .openapi({
        description:
          "The days the form offers: 14, from today in India where ops let the plan's visit be booked for today " +
          "(same_day_booking), its starts from the lead time on, else from tomorrow.",
      }),
    pays_in_app: z.boolean().openapi({
      description:
        "A consultation and fit in one visit is approved and paid for in the client's app before the fit, not by a " +
        "link once fitted (docs/decisions/0358-the-fit-is-paid-before-it-starts.md).",
    }),
    link_waits: z.boolean().openapi({
      description: "Whether the hold asked about still waits to be paid by its link; false with none asked about.",
    }),
    dye: z.union([DyeSchema, z.null()]).openapi({
      description:
        "Dye on offer with a service of the visitor's own patch, at its price on the first day offered " +
        "(docs/decisions/0428-dye.md); null for the other plans, or while dye has no price or length. With dye=true, " +
        "each day's starts and price are for the service with it.",
    }),
  })
  .strict()
  .openapi("OpenWindows");

const openWindowsRoute = createRoute({
  method: "get",
  path: "/api/availability/public",
  summary: "The days and windows the booking form can book, open or full. Cacheable for a minute.",
  request: {
    query: z.object({
      pincode: PincodeSchema,
      plan: z.enum(PLANS).openapi({
        description:
          "The consultation alone, the consultation and fit in one visit, or a service of the visitor's own patch.",
      }),
      hold: z.uuid().optional().openapi({
        description:
          "A booking's hold_id, to be told whether its payment link still waits. The answer is then not kept.",
      }),
      dye: z
        .enum(["true", "false"])
        .optional()
        .openapi({ description: "With dye, for a service of their own patch: room and price for the visit with it." }),
    }),
  },
  responses: {
    200: { description: "Each day's three windows", content: { "application/json": { schema: OpenWindowsSchema } } },
    400: errorResponse("invalid_request: fields names the pincode or the plan"),
    422: errorResponse("not_bookable: the pincode is not served"),
  },
});

export function registerOpenWindows(app: App): void {
  app.openapi(openWindowsRoute, async (c) => {
    const { pincode, plan, hold, dye: withDye } = c.req.valid("query");
    if (!(await takesNewClients(c.env.DB, pincode, c.var.deps.now()))) return refuse(c, "not_bookable");
    const { settings } = c.var.config;
    const now = c.var.deps.now();
    const asked = { plan, pincode, dye: withDye === "true" };
    const days = await openDays(c.env.DB, asked, siteBookingOf(c), now);
    const dye = days[0] === undefined ? null : await siteDye(c.env.DB, plan, days[0].date, pincode);
    await tellIfFullyBooked(c.env.DB, c.var.deps.alertOnce, { plan, pincode, days }, now);
    const answered = days.map((day) => ({
      ...day,
      starts: day.starts.map((start) => ({ ...start, starts_at: indiaInstant(day.date, start.time).toISOString() })),
    }));
    const paysInApp = settings.payBeforeFit && takesPaymentsOnline(c.var.deps.payments);
    const linkWaits = hold !== undefined && (await waitsOnLink(c.env.DB, hold, now));
    return c.json({ plan, days: answered, pays_in_app: paysInApp, link_waits: linkWaits, dye }, 200, {
      "Cache-Control": hold === undefined ? "public, max-age=60" : "no-store",
    });
  });
}
