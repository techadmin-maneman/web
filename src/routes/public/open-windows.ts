// GET /api/availability/public: the days and starts the site's booking form can book at a pincode, for each of its
// plans (src/domain/booking/open-windows.ts), as ./consultations.ts then takes the booking.

import { createRoute, z } from "@hono/zod-openapi";
import { openDays, tellIfFullyBooked } from "../../domain/booking/open-windows.ts";
import { siteVisit } from "../../domain/booking/site-visit.ts";
import { takesNewClients } from "../../domain/clients/service-area.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { addDays, indiaDate, indiaInstant } from "../../lib/india-time.ts";
import { PLANS } from "../../policy/one-visit.ts";
import { takesPaymentsOnline } from "../../providers/payments/index.ts";
import { WindowHoursSchema } from "../schemas/booking.ts";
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
    own_patch_sold: z.boolean().openapi({
      description:
        "Whether a service of the visitor's own patch is sold at the pincode at all, for the form to list it or not.",
    }),
    pays_in_app: z.boolean().openapi({
      description:
        "A consultation and fit in one visit is approved and paid for in the client's app before the fit, not by a " +
        "link once fitted (docs/decisions/0358-the-fit-is-paid-before-it-starts.md).",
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
    const { pincode, plan } = c.req.valid("query");
    if (!(await takesNewClients(c.env.DB, pincode, c.var.deps.now()))) return refuse(c, "not_bookable");
    const { settings } = c.var.config;
    const now = c.var.deps.now();
    const paysOnline = settings.selfServeBooking && takesPaymentsOnline(c.var.deps.payments);
    const site = { selfServe: settings.selfServeConsultations, paysOnline };
    const sellsOwnPatch = site.selfServe && paysOnline;
    const [days, ownPatch] = await Promise.all([
      openDays(c.env.DB, { plan, pincode }, site, now),
      sellsOwnPatch ? siteVisit(c.env.DB, "own_patch", addDays(indiaDate(now), 1), pincode) : null,
    ]);
    await tellIfFullyBooked(c.env.DB, c.var.deps.alertOnce, { plan, pincode, days }, now);
    const answered = days.map((day) => ({
      ...day,
      starts: day.starts.map((start) => ({ ...start, starts_at: indiaInstant(day.date, start.time).toISOString() })),
    }));
    const paysInApp = settings.payBeforeFit && takesPaymentsOnline(c.var.deps.payments);
    return c.json({ plan, days: answered, own_patch_sold: ownPatch !== null, pays_in_app: paysInApp }, 200, {
      "Cache-Control": "public, max-age=60",
    });
  });
}
