// A technician's payslips in their app (docs/hr/frappe-hr-design.md, "Payslips in the tech app"): their submitted
// payslips read from Frappe HR when they open Pay, and a payslip's PDF streamed from there, never kept. Their own alone.

import type { Context } from "hono";
import { z } from "@hono/zod-openapi";
import { hrEmployeeOf } from "../../domain/dispatch/technician-roster.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { techRoute } from "../../http/session-routes.ts";
import { technicianOf } from "../../http/technician-session.ts";

const SESSION_REFUSED = errorResponse(
  "session_required; device_revoked; technician_inactive: ops switched the technician off",
);

const PayslipsSchema = z
  .object({
    payslips: z.array(
      z
        .object({
          id: z.string().openapi({ description: "Frappe's name for the payslip, as the PDF is asked for by." }),
          month: z.string().openapi({ example: "2026-12" }),
          net: z.number().int().openapi({ description: "Net pay, in paise." }),
        })
        .strict(),
    ),
  })
  .strict()
  .openapi("Payslips");

const listRoute = techRoute({
  method: "get",
  path: "/api/tech/payslips",
  summary: "The technician's payslips, the latest first; none where HR is off or Frappe does not know them",
  responses: { 200: { description: "Their payslips", ...json(PayslipsSchema) }, 401: SESSION_REFUSED },
});

const pdfRoute = techRoute({
  method: "get",
  path: "/api/tech/payslips/pdf",
  summary: "One of the technician's payslips, as a PDF from Frappe HR, never kept",
  request: { query: z.object({ slip: z.string().min(1).max(140) }) },
  responses: {
    200: { description: "The PDF", content: { "application/pdf": { schema: z.string() } } },
    401: SESSION_REFUSED,
    404: errorResponse("not_found: no such payslip of this technician's"),
  },
});

/** The technician's Frappe employee, where HR is on and Frappe knows them. */
async function employeeOf(c: Context<AppEnv>): Promise<string | null> {
  if (c.var.deps.hr === null) return null;
  return hrEmployeeOf(c.env.DB, technicianOf(c).technicianId);
}

export function registerTechPayslips(app: App): void {
  app.openapi(listRoute, async (c) => {
    const employee = await employeeOf(c);
    const hr = c.var.deps.hr;
    const found = employee === null || hr === null ? [] : await hr.payslipsOf(employee);
    return c.json({ payslips: found.map((slip) => ({ id: slip.id, month: slip.month, net: slip.netPaise })) }, 200);
  });

  app.openapi(pdfRoute, async (c) => {
    const employee = await employeeOf(c);
    const hr = c.var.deps.hr;
    const pdf = employee === null || hr === null ? null : await hr.payslipPdf(employee, c.req.valid("query").slip);
    if (pdf === null) return refuse(c, "not_found");
    return new Response(pdf, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'inline; filename="payslip.pdf"',
        "Cache-Control": "private, no-store",
      },
    });
  });
}
