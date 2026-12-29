// A technician's leave (./field.ts): what is still to end, each with the jobs booked on it; leave recorded, which
// the board and booking both refuse; and leave taken back.

import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import { json } from "../../http/openapi.ts";
import { VISIT_TYPES } from "../../config/visit-types.ts";
import { cancelLeave, LEAVE_MAX_DAYS, recordLeave, restoreLeave, standingLeave } from "../../domain/dispatch/leave.ts";
import { rosterTechnician } from "../../domain/dispatch/technician-roster.ts";
import { actorOf } from "../../http/audit.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { withinRouteReach } from "../../http/staff-access.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { DayTime } from "../schemas/technician-days.ts";
import { pushLeaveSoon } from "../../http/hr-push.ts";
import { HR_LEAVE_TYPES } from "../../providers/hr/index.ts";

/** Part of one day, India's clock; both null for whole days. */
const LEAVE_TIMES = {
  from_time: z.union([z.string(), z.null()]),
  to_time: z.union([z.string(), z.null()]),
};

const LeaveRequestSchema = z
  .object({
    from: z.iso.date(),
    to: z.iso.date(),
    note: z.string().min(1).max(200).optional().openapi({ description: "Why, in ops' words. Never a medical detail." }),
    from_time: DayTime.optional().openapi({ description: "For leave over part of one day: when it starts." }),
    to_time: DayTime.optional().openapi({ description: "For leave over part of one day: when it ends." }),
    leave_type: z
      .enum(HR_LEAVE_TYPES)
      .optional()
      .openapi({ description: "The kind, as Frappe HR counts balances; casual where none." }),
  })
  .strict()
  .openapi("TechnicianLeaveRequest");

/** The leave ops asked for, as it is recorded. */
const leaveAsked = (technicianId: string, actor: string, asked: z.infer<typeof LeaveRequestSchema>) => ({
  technicianId,
  from: asked.from,
  to: asked.to,
  fromTime: asked.from_time ?? null,
  toTime: asked.to_time ?? null,
  note: asked.note ?? null,
  actor,
  leaveType: asked.leave_type ?? null,
});
const JobOnLeaveSchema = z
  .object({
    appointment_id: z.uuid(),
    starts_at: z.iso.datetime(),
    type: z.union([z.enum(VISIT_TYPES), z.null()]),
    client: z.union([z.string(), z.null()]),
  })
  .strict()
  .openapi("TechnicianJobOnLeave", {
    description:
      "A job booked on a day the technician is away, which the leave moves nowhere: ops move it on the dispatch " +
      "board, and it waits on the Tasks board until they do.",
  });
const LeaveRecordedSchema = z
  .object({
    id: z.uuid(),
    jobs: z.array(JobOnLeaveSchema).openapi({ description: "The jobs already booked on those days, soonest first." }),
  })
  .strict()
  .openapi("TechnicianLeaveRecorded");
const StandingLeaveSchema = z
  .object({
    leave: z
      .array(
        z
          .object({
            id: z.uuid(),
            from: z.iso.date(),
            to: z.iso.date().openapi({ description: "Inclusive: a single day's leave has the same date twice." }),
            ...LEAVE_TIMES,
            note: z.union([z.string(), z.null()]),
            jobs: z
              .array(JobOnLeaveSchema)
              .openapi({ description: "The jobs still booked on its days from today on, soonest first." }),
          })
          .strict(),
      )
      .openapi({ description: "Their leave that has not ended yet, soonest first." }),
  })
  .strict()
  .openapi("TechnicianStandingLeave");

const standingLeaveRoute = opsRoute({
  method: "get",
  path: "/api/technicians/{id}/leave",
  summary: "A technician's leave that has not ended, each with the jobs still booked on its days",
  request: { params: z.object({ id: z.uuid() }) },
  responses: {
    200: { description: "The leave", ...json(StandingLeaveSchema) },
    404: errorResponse("not_found: no such technician, or they are outside the caller's cities"),
  },
});

const leaveRoute = opsRoute({
  method: "post",
  path: "/api/technicians/{id}/leave",
  summary: "Record leave. Those days are then refused to booking and to the dispatch board alike",
  request: { params: z.object({ id: z.uuid() }), body: { required: true, ...json(LeaveRequestSchema) } },
  responses: {
    200: { description: "Recorded", ...json(LeaveRecordedSchema) },
    400: errorResponse(
      `invalid_request: to is before from, more than ${String(LEAVE_MAX_DAYS)} days ahead, or times for more than one day or the wrong way round`,
    ),
    404: errorResponse("not_found: no such active technician in the caller's cities"),
  },
});

const cancelLeaveRoute = opsRoute({
  method: "post",
  path: "/api/technicians/{id}/leave/{leave}/cancel",
  summary: "Take leave back, so those days can be worked again",
  request: { params: z.object({ id: z.uuid(), leave: z.uuid() }) },
  responses: {
    200: { description: "Cancelled", ...json(z.object({ cancelled: z.boolean() }).strict()) },
    404: errorResponse("not_found: no such leave of that technician's, or they are not in the caller's cities"),
  },
});

const restoreLeaveRoute = opsRoute({
  method: "post",
  path: "/api/technicians/{id}/leave/{leave}/restore",
  summary: "Put back leave taken back, so those days are refused again",
  request: { params: z.object({ id: z.uuid(), leave: z.uuid() }) },
  responses: {
    200: {
      description: "Back, with the jobs booked on its days since",
      ...json(LeaveRecordedSchema.pick({ jobs: true })),
    },
    404: errorResponse(
      "not_found: no such leave of that technician's taken back, or they are not in the caller's cities",
    ),
    409: errorResponse("not_changeable: the technician has been switched off since"),
  },
});

export function registerOpsTechnicianLeave(app: App): void {
  app.openapi(standingLeaveRoute, async (c) => {
    const { id } = c.req.valid("param");
    const technician = await rosterTechnician(c.env.DB, id);
    if (technician === null || !(await withinRouteReach(c, "technician", id))) {
      return refuse(c, "not_found");
    }
    const periods = await standingLeave(c.env.DB, id, indiaDate(c.var.deps.now()));
    const leave = periods.map((period) => ({
      id: period.id,
      from: period.from,
      to: period.to,
      from_time: period.from_time,
      to_time: period.to_time,
      note: period.note,
      jobs: period.jobs,
    }));
    return c.json({ leave }, 200);
  });

  app.openapi(leaveRoute, async (c) => {
    const staff = actorOf(c);
    const { id } = c.req.valid("param");
    const asked = c.req.valid("json");
    const { from, to } = asked;
    const now = c.var.deps.now();
    if (!(await withinRouteReach(c, "technician", id))) return refuse(c, "not_found");

    const outcome = await recordLeave({
      db: c.env.DB,
      leave: leaveAsked(id, staff.id, asked),
      today: indiaDate(now),
      now,
      audit: {
        surface: "ops",
        actor: staff,
        action: "technician.leave",
        subject: { kind: "technician", id },
        requestId: c.var.requestId,
        detail: { from, to },
      },
    });
    if (outcome.kind === "no_such_technician") return refuse(c, "not_found");
    if (outcome.kind === "bad_dates") return refuse(c, "invalid_request", ["to"]);
    if (outcome.kind === "bad_times") return refuse(c, "invalid_request", ["from_time", "to_time"]);
    await pushLeaveSoon(c, "technician", outcome.id);
    return c.json({ id: outcome.id, jobs: outcome.jobs }, 200);
  });

  app.openapi(cancelLeaveRoute, async (c) => {
    const staff = actorOf(c);
    const { id, leave } = c.req.valid("param");
    const now = c.var.deps.now();
    if (!(await withinRouteReach(c, "technician", id))) return refuse(c, "not_found");

    const cancelled = await cancelLeave(
      c.env.DB,
      {
        technicianId: id,
        leaveId: leave,
        actor: staff.id,
        audit: {
          surface: "ops",
          actor: staff,
          action: "technician.leave_cancelled",
          subject: { kind: "technician", id },
          requestId: c.var.requestId,
          detail: { leave_id: leave },
        },
      },
      now,
    );
    if (!cancelled) return refuse(c, "not_found");
    await pushLeaveSoon(c, "technician", leave);
    return c.json({ cancelled: true }, 200);
  });

  registerLeaveRestore(app);
}

/** Leave taken back put back, apart from the changes above. */
function registerLeaveRestore(app: App): void {
  app.openapi(restoreLeaveRoute, async (c) => {
    const { id, leave } = c.req.valid("param");
    const now = c.var.deps.now();
    if (!(await withinRouteReach(c, "technician", id))) return refuse(c, "not_found");
    const audit = {
      surface: "ops",
      actor: actorOf(c),
      action: "technician.leave_restored",
      subject: { kind: "technician", id },
      requestId: c.var.requestId,
      detail: { leave_id: leave },
    } as const;
    const back = await restoreLeave(c.env.DB, { technicianId: id, leaveId: leave, audit }, now);
    if (back !== "restored") return refuse(c, back);
    await pushLeaveSoon(c, "technician", leave);
    // It is back whatever becomes of this read, so a failure here is never the answer.
    const periods = await standingLeave(c.env.DB, id, indiaDate(now)).catch((error: unknown) => {
      c.var.log.warn("leave_jobs_unread", { error: error instanceof Error ? error.name : "unknown" });
      return [];
    });
    return c.json({ jobs: periods.find((period) => period.id === leave)?.jobs ?? [] }, 200);
  });
}
