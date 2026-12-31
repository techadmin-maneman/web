// A month's visit pay and holiday pay sent to Frappe HR's payroll from the Technician pay page (Finance;
// docs/hr/frappe-hr-design.md, "Visit pay and holiday pay"). Sending again replaces the month's figures while its
// slips are drafts; the 1st's cron sends the month before on its own.

import { z } from "@hono/zod-openapi";
import { payrollSent, sendPayrollInputs } from "../../domain/hr/payroll-inputs.ts";
import { payrollToSend } from "../../domain/hr/payroll-to-send.ts";
import { actorOf } from "../../http/audit.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { hrContext } from "../../http/hr-push.ts";
import { json } from "../../http/openapi.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { NOT_READ, PayrollSendSchema, PayrollToSendSchema } from "../schemas/payroll.ts";

const MONTH = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

const toSendRoute = opsRoute({
  method: "get",
  path: "/api/technician-pay/payroll",
  summary: "Whom sending a month to payroll would pay, and how much",
  request: { query: z.object({ month: MONTH }) },
  responses: {
    200: { description: "The month as a send would now find it", ...json(PayrollToSendSchema) },
    400: errorResponse("invalid_request: month is YYYY-MM"),
    503: errorResponse("hr_off: HR is not switched on here"),
  },
});

/** What the question showed: sent back, so a month that has moved since does not go. */
const AGREED = z.object({ total: z.number().int(), unread: z.number().int(), expenses_unread: z.boolean() }).strict();

const sendRoute = opsRoute({
  method: "post",
  path: "/api/technician-pay/send-to-payroll",
  summary: "Send a month's visit pay and holiday pay to Frappe HR's payroll",
  request: {
    body: {
      required: true,
      ...json(z.object({ month: MONTH, agreed: AGREED.optional() }).strict()),
    },
  },
  responses: {
    200: {
      description: "The month as it now stands in payroll, how many people Frappe refused, and what could not be read",
      ...json(PayrollSendSchema.extend(NOT_READ).openapi("PayrollSent")),
    },
    400: errorResponse("invalid_request: month is YYYY-MM"),
    409: errorResponse(
      "in_progress: another send of the month is under way; pay_changed: the sum is not the one agreed to; pay_unread: more could not be read than was agreed to",
    ),
    503: errorResponse("hr_off: HR is not switched on here"),
  },
});

export function registerOpsTechnicianPayroll(app: App): void {
  app.openapi(toSendRoute, async (c) => {
    const { hr, expense } = c.var.deps;
    if (hr === null) return refuse(c, "hr_off");
    const { month } = c.req.valid("query");
    const { holidayPay, withoutRate, notInFrappe, expensesUnread, ...rest } = await payrollToSend(
      await hrContext(c, hr),
      month,
      expense,
    );
    return c.json(
      {
        month,
        ...rest,
        holiday_pay: holidayPay,
        without_rate: [...withoutRate],
        not_in_frappe: [...notInFrappe],
        expenses_unread: expensesUnread,
      },
      200,
    );
  });

  app.openapi(sendRoute, async (c) => {
    const hr = c.var.deps.hr;
    if (hr === null) return refuse(c, "hr_off");
    const { month, agreed } = c.req.valid("json");
    const { expense } = c.var.deps;
    const context = await hrContext(c, hr);
    const stop = async () => {
      if (agreed === undefined) return null;
      const now = await payrollToSend(context, month, expense);
      if (now.unread > agreed.unread || (now.expensesUnread && !agreed.expenses_unread)) return "pay_unread";
      return now.total === agreed.total ? null : "pay_changed";
    };
    const sent = await sendPayrollInputs(context, month, { by: actorOf(c).id, expense }, stop);
    if (sent === "busy") return refuse(c, "in_progress");
    if (typeof sent === "string") return refuse(c, sent);
    const record = await payrollSent(c.env.DB, month);
    if (record === null) return refuse(c, "unavailable");
    // The record counts those not read with the refused, as the monthly run's task does; here they are told apart.
    return c.json(
      { ...record, refused: sent.refusedOnly, unread: sent.unread, expenses_unread: sent.expensesUnread },
      200,
    );
  });
}
