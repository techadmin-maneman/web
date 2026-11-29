// A technician's asks for leave from their phone (src/domain/dispatch/leave-requests.ts): each ask and where it stands,
// and a new one, which Operations decide on Tasks. Their own alone.

import { z } from "@hono/zod-openapi";
import { requestLeave, requestsOf } from "../../domain/dispatch/leave-requests.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { techRoute } from "../../http/session-routes.ts";
import { technicianOf } from "../../http/technician-session.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { HR_LEAVE_TYPES } from "../../providers/hr/index.ts";
import type { Context } from "hono";
import type { AppEnv } from "../../http/context.ts";

const LeaveRequestsSchema = z
  .object({
    requests: z.array(
      z
        .object({
          id: z.uuid(),
          from: z.iso.date(),
          to: z.iso.date().openapi({ description: "Counted, as the first day is." }),
          note: z.union([z.string(), z.null()]),
          state: z.enum(["asked", "approved", "declined"]),
          requested_at: z.iso.datetime(),
          leave_type: z.union([z.enum(HR_LEAVE_TYPES), z.null()]).openapi({ description: "Null for none named." }),
        })
        .strict(),
    ),
    balances: z
      .union([z.object({ casual: z.number(), sick: z.number(), privilege: z.number() }).strict(), z.null()])
      .openapi({
        description: "The days left of each kind, from Frappe HR; null where Frappe does not know them yet.",
      }),
  })
  .strict()
  .openapi("TechnicianLeaveRequests", { description: "The asks not yet past, the latest first." });

const LeaveAskSchema = z
  .object({
    from: z.iso.date(),
    to: z.iso.date(),
    note: z
      .string()
      .trim()
      .min(1)
      .max(300)
      .optional()
      .openapi({ description: "Why, in a line; never a medical detail." }),
    leave_type: z
      .enum(HR_LEAVE_TYPES)
      .optional()
      .openapi({ description: "The kind; a phone on the release before sends none, and Frappe takes it as casual." }),
  })
  .strict()
  .openapi("TechnicianLeaveAsk");

const SESSION_REFUSED = errorResponse(
  "session_required; device_revoked; technician_inactive: ops switched the technician off",
);

const listRoute = techRoute({
  method: "get",
  path: "/api/tech/leave",
  summary: "The technician's asks for leave not yet past, and where each stands",
  responses: { 200: { description: "The asks", ...json(LeaveRequestsSchema) }, 401: SESSION_REFUSED },
});

const askRoute = techRoute({
  method: "post",
  path: "/api/tech/leave",
  summary: "Ask for leave, from today on; Operations decide it on Tasks",
  request: { body: { required: true, ...json(LeaveAskSchema) } },
  responses: {
    201: { description: "Asked, and every ask as it now stands", ...json(LeaveRequestsSchema) },
    400: errorResponse("invalid_request: from before today, to before from, or further ahead than leave is kept"),
    401: SESSION_REFUSED,
  },
});

/** What is left of each kind, from Frappe; null where HR is off, Frappe does not know them, or does not answer. */
async function balancesOf(c: Context<AppEnv>, technicianId: string, today: string) {
  const hr = c.var.deps.hr;
  if (hr === null) return null;
  const employee = await c.env.DB.prepare("SELECT hr_employee FROM technicians WHERE id = ?1")
    .bind(technicianId)
    .first<string | null>("hr_employee");
  if (employee === null) return null;
  return hr.balances(employee, today).catch(() => null);
}

/** The asks, and what is left of each kind. */
async function leaveOf(c: Context<AppEnv>, technicianId: string, today: string) {
  const [requests, balances] = await Promise.all([
    requestsOf(c.env.DB, technicianId, today),
    balancesOf(c, technicianId, today),
  ]);
  return { requests, balances };
}

export function registerTechLeave(app: App): void {
  app.openapi(listRoute, async (c) => {
    const today = indiaDate(c.var.deps.now());
    return c.json(await leaveOf(c, technicianOf(c).technicianId, today), 200);
  });

  app.openapi(askRoute, async (c) => {
    const { from, to, note, leave_type: leaveType } = c.req.valid("json");
    const now = c.var.deps.now();
    const today = indiaDate(now);
    const { technicianId } = technicianOf(c);
    const ask = { technicianId, from, to, note: note ?? null, leaveType: leaveType ?? null, today, now };
    const asked = await requestLeave(c.env.DB, ask);
    if (asked === "bad_dates") return refuse(c, "invalid_request", ["to"]);
    return c.json(await leaveOf(c, technicianId, today), 201);
  });
}
