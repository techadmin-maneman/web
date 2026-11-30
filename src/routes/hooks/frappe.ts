// Frappe HR's webhook (docs/hr/frappe-hr-design.md, "Webhooks"). Frappe signs each delivery:
// X-Frappe-Webhook-Signature is the base64 HMAC-SHA256 of the raw body under the webhook's secret. The body only names
// a document; the console fetches it from Frappe itself and applies it once the answer has gone, so nothing Frappe
// sends is taken on its word. Frappe gives up after three quick tries, so a delivery lost here is read by the hourly
// pass (src/domain/hr/reconcile.ts).
//
// Staging's webhooks fire for Test employees alone, production's for everyone else (scripts/lib/frappe-setup-plan.ts).

import { createRoute } from "@hono/zod-openapi";
import { z } from "zod";
import { applyEmployee } from "../../domain/hr/employees.ts";
import { applyFrappeLeave } from "../../domain/hr/leave-pull.ts";
import { postHeardPayroll, postPayout } from "../../domain/hr/payroll-post.ts";
import { webhookRefused, webhookTaken } from "../../domain/platform/hook-alerts.ts";
import { afterResponse } from "../../http/after-response.ts";
import { cappedBody } from "../../http/capped-body.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { hrContext } from "../../http/hr-push.ts";
import { HrRefused, signedByFrappe, type HrProvider } from "../../providers/hr/index.ts";
import type { Context } from "hono";

const frappeHookRoute = createRoute({
  method: "post",
  path: "/api/hooks/frappe",
  summary: "Frappe HR's webhook: employees and leave",
  responses: {
    200: { description: "Taken, or ignored. Either way Frappe need not send it again" },
    401: errorResponse("unauthorized: the signature does not match"),
    404: errorResponse("not_found: the webhook is not switched on (no FRAPPE_WEBHOOK_SECRET, or HR is off)"),
  },
});

/** The longest body read: Frappe's names a document, a few hundred bytes. */
const MAX_BODY_BYTES = 64 * 1024;

const DeliverySchema = z.object({ doctype: z.string(), name: z.string().min(1) });

/** Fetches what the delivery names from Frappe, and applies it. */
async function apply(c: Context<AppEnv>, hr: HrProvider, delivery: z.infer<typeof DeliverySchema>): Promise<void> {
  const context = await hrContext(c, hr);
  if (delivery.doctype === "Employee") {
    const employee = await hr.employee(delivery.name);
    if (employee !== null) await applyEmployee(context, employee);
  } else if (delivery.doctype === "Leave Application") {
    const leave = await hr.leave(delivery.name);
    if (leave !== null) await applyFrappeLeave(context, leave);
  } else if (delivery.doctype === "Salary Slip") {
    // Each payslip submitted; the month reaches Books once its Payroll Entry's every payslip is.
    const entry = await hr.slipPayroll(delivery.name);
    if (entry !== null) await postHeardPayroll(context, c.var.deps.books, entry);
  } else if (delivery.doctype === "Journal Entry") {
    const payout = {
      expense: c.var.deps.expense,
      bankAccountId: c.var.config.settings.zohoBooks?.bankAccountId ?? null,
    };
    await postPayout(context, c.var.deps.books, payout, delivery.name);
  }
}

export function registerFrappeHook(app: App): void {
  app.openapi(frappeHookRoute, async (c) => {
    const { log, config, deps } = c.var;
    const secret = config.settings.frappe?.webhookSecret ?? null;
    const hr = deps.hr;
    if (secret === null || hr === null) return refuse(c, "not_found");

    const bytes = await cappedBody(c.req.raw, MAX_BODY_BYTES);
    const body = bytes === null ? null : new TextDecoder().decode(bytes);
    const signature = c.req.header("X-Frappe-Webhook-Signature") ?? "";
    if (body === null || !(await signedByFrappe(secret, body, signature))) {
      log.warn("frappe_hook_unauthorized");
      await webhookRefused({ db: c.env.DB, alertOnce: deps.alertOnce, now: deps.now() }, "frappe");
      return refuse(c, "unauthorized");
    }
    await webhookTaken(deps.resolveAlert, "frappe");

    let json: unknown = null;
    try {
      json = JSON.parse(body);
    } catch {
      // Signed but not JSON: nothing to fetch, and nothing Frappe can do about it.
    }
    const parsed = DeliverySchema.safeParse(json);
    if (!parsed.success) {
      log.warn("frappe_hook_unreadable");
      return c.body(null, 200);
    }
    const work = apply(c, hr, parsed.data).catch((error: unknown) => {
      // Staging's guard passing over a real employee is expected; anything else waits for the hourly pass.
      if (error instanceof HrRefused && error.reason === "not_test") return;
      log.warn("frappe_hook_unapplied", {
        doctype: parsed.data.doctype,
        error: error instanceof Error ? error.name : "unknown",
      });
    });
    await afterResponse(c, work);
    return c.body(null, 200);
  });
}
