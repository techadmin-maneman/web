// A month's visit pay and holiday pay sent to Frappe HR's payroll from the Technician pay page (Finance;
// docs/hr/frappe-hr-design.md, "Visit pay and holiday pay"). Sending again replaces the month's figures while its
// slips are not approved; the 1st's cron sends the month before on its own.

import { z } from "@hono/zod-openapi";
import { payrollSent, sendPayrollInputs } from "../../domain/hr/payroll-inputs.ts";
import { actorOf } from "../../http/audit.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { hrContext } from "../../http/hr-push.ts";
import { json } from "../../http/openapi.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { PayrollSendSchema } from "../schemas/payroll.ts";

const sendRoute = opsRoute({
  method: "post",
  path: "/api/technician-pay/send-to-payroll",
  summary: "Send a month's visit pay and holiday pay to Frappe HR's payroll",
  request: {
    body: {
      required: true,
      ...json(z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) }).strict()),
    },
  },
  responses: {
    200: {
      description: "The month as it now stands in payroll, and how many people Frappe has not confirmed",
      ...json(PayrollSendSchema),
    },
    400: errorResponse("invalid_request: month is YYYY-MM"),
    409: errorResponse("in_progress: another send of the month is under way"),
    503: errorResponse("unavailable: HR is not switched on here"),
  },
});

export function registerOpsTechnicianPayroll(app: App): void {
  app.openapi(sendRoute, async (c) => {
    const hr = c.var.deps.hr;
    if (hr === null) return refuse(c, "unavailable");
    const { month } = c.req.valid("json");
    const sender = { by: actorOf(c).id, expense: c.var.deps.expense };
    if ((await sendPayrollInputs(await hrContext(c, hr), month, sender)) === "busy") return refuse(c, "in_progress");
    const record = await payrollSent(c.env.DB, month);
    if (record === null) return refuse(c, "unavailable");
    return c.json(record, 200);
  });
}
