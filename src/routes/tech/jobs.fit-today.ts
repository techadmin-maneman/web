// Fit today, from the technician's side (docs/decisions/0299-fit-today.md): whether a plain consultation they have just
// closed as done may become the client's fit on the spot, and booking it. Both need signal: the booking is the
// engine's own, never queued on the phone. A booking asked again, once the first was made, is answered with the fit
// booked, so a tap after the phone stopped waiting never reads as a refusal.

import { z } from "@hono/zod-openapi";
import { bookedAtTheDoor, fitTodayOf, holdFitToday, type FitTodayRefusal } from "../../domain/booking/fit-today.ts";
import { takesPaymentsOnline } from "../../providers/payments/index.ts";
import { driveCheckOf } from "../../http/drive-check.ts";
import { visitOfHold } from "../../domain/booking/booked-hold.ts";
import { bookHold } from "../../http/book-hold.ts";
import type { Context } from "hono";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse, type ErrorCode } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { techRoute } from "../../http/session-routes.ts";
import { tasksBefore } from "../../http/task-board.ts";
import { technicianOf } from "../../http/technician-session.ts";
import { jobId } from "./jobs.schemas.ts";

const REFUSALS = [
  "not_offered",
  "fit_booked",
  "visit_to_come",
  "terms_needed",
  "not_in_kit",
  "no_product",
  "no_room",
] as const satisfies readonly FitTodayRefusal[];

const FitTodaySchema = z
  .object({
    offer: z.union([
      z
        .object({
          product: z.string().openapi({ description: "The first fit's service, the client's profile's product." }),
          stock_code: z.string().openapi({ description: "The hair system in the kit made exactly to the profile." }),
          stock_name: z.string(),
          starts_at: z.iso.datetime(),
          minutes: z.number().int(),
          pays_by: z.enum(["app", "link", "at_visit"]).openapi({
            description:
              "How the client pays: in their app before the fit starts (PAY_BEFORE_FIT, ADR 0358); else once fitted, " +
              "by the link the close asks for, or by UPI at the visit while online payment is off (ADR 0209).",
          }),
        })
        .strict(),
      z.null(),
    ]),
    refusal: z.union([z.enum(REFUSALS), z.null()]).openapi({
      description:
        "Why it is not offered: not_offered (not this technician's plain consultation closed done today, the " +
        "client going ahead, within the hour they may check in ahead of a start), fit_booked (a first fit or a " +
        "consultation and fit to come, at this door or before), visit_to_come (a consultation or a first fit's " +
        "payment link to come), terms_needed (the client has " +
        "not agreed to today's terms on the site or in the app), not_in_kit (no piece made exactly to the profile, or " +
        "the client picked another product), no_product, no_room (no start near enough to begin now, or too late in " +
        "the day for a one visit). Null with an offer.",
    }),
  })
  .strict()
  .openapi("TechnicianFitToday");

const SIGNED_IN = errorResponse(
  "session_required; device_revoked: ops revoked this phone; technician_inactive: ops switched the technician off",
);

const fitTodayRoute = techRoute({
  method: "get",
  path: "/api/tech/jobs/{id}/fit-today",
  summary: "Whether the consultation just closed may become the client's fit on the spot, and with which piece",
  request: { params: jobId },
  responses: { 200: { description: "The offer, or why there is none", ...json(FitTodaySchema) }, 401: SIGNED_IN },
});

const bookFitTodayRoute = techRoute({
  method: "post",
  path: "/api/tech/jobs/{id}/fit-today",
  summary: "Books the client's fit on the spot, with this technician, as a consultation and fit in one visit",
  request: { params: jobId },
  responses: {
    201: {
      description:
        "Booked, or booked already at this door today: the visit's ID, or null where its visit is still being booked",
      ...json(
        z
          .object({ visit_id: z.union([z.uuid(), z.null()]) })
          .strict()
          .openapi("TechnicianFitTodayBooked"),
      ),
    },
    401: SIGNED_IN,
    404: errorResponse(
      "not_found: not this technician's plain consultation closed as done today, the client going ahead, within the " +
        "hour they may check in ahead of a start",
    ),
    409: errorResponse(
      "already_booked: the client has a first fit or a consultation and fit to come; taken: no room on the day from " +
        "now",
    ),
    422: errorResponse(
      "not_bookable: a consultation or a first fit's link to come, no piece in the kit made to the profile or of the " +
        "product the client picked, or the client has not agreed to today's terms; no_product: none on sale today",
    ),
  },
});

/** The error each refusal is answered with. */
const CODE_OF = {
  not_offered: "not_found",
  fit_booked: "already_booked",
  visit_to_come: "not_bookable",
  terms_needed: "not_bookable",
  not_in_kit: "not_bookable",
  no_product: "no_product",
  no_room: "taken",
} as const satisfies Readonly<Record<FitTodayRefusal, ErrorCode>>;

/** How the client pays for the fit booked at the door: in their app before it starts, by link once fitted, or by UPI. */
function paysBy(c: Context<AppEnv>): "app" | "link" | "at_visit" {
  if (!takesPaymentsOnline(c.var.deps.payments)) return "at_visit";
  return c.var.config.settings.payBeforeFit ? "app" : "link";
}

export function registerTechFitToday(app: App): void {
  app.openapi(fitTodayRoute, async (c) => {
    const asked = { technicianId: technicianOf(c).technicianId, jobId: c.req.valid("param").id, now: c.var.deps.now() };
    const offered = await fitTodayOf(c.env.DB, asked);
    if (!offered.ok) return c.json({ offer: null, refusal: offered.refusal }, 200);
    const { service, stock, startsAt } = offered.fit;
    const offer = {
      product: service.name,
      stock_code: stock.code,
      stock_name: stock.name,
      starts_at: startsAt.toISOString(),
      minutes: service.minutes,
      pays_by: paysBy(c),
    };
    return c.json({ offer, refusal: null }, 200);
  });

  app.openapi(bookFitTodayRoute, async (c) => {
    const asked = { technicianId: technicianOf(c).technicianId, jobId: c.req.valid("param").id, now: c.var.deps.now() };
    // The client's tasks before the booking, so those it clears are recorded as cleared by this technician.
    const offered = await fitTodayOf(c.env.DB, asked);
    const person = offered.ok ? offered.fit.personId : null;
    const by = `technician:${asked.technicianId}`;
    const recordExits = await tasksBefore(c, { person, how: "visit_booked", by });
    const held = await holdFitToday(c.env.DB, asked, driveCheckOf(c));
    if (!held.ok) {
      const again = held.refusal === "fit_booked" || held.refusal === "not_offered";
      const booked = again ? await bookedAtTheDoor(c.env.DB, asked) : undefined;
      if (booked !== undefined) return c.json({ visit_id: booked }, 201);
      return refuse(c, CODE_OF[held.refusal]);
    }
    await bookHold(c, held.holdId);
    await recordExits();
    c.var.log.info("fit_today_booked", { hold_id: held.holdId });
    return c.json({ visit_id: await visitOfHold(c.env.DB, held.holdId) }, 201);
  });
}
