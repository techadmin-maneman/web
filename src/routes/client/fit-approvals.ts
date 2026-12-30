// The client approves the hair system the technician chose at a one visit, and pays for it, in their own app, before
// the fit starts (docs/decisions/0358-the-fit-is-paid-before-it-starts.md): with their discount code, if any, by
// Checkout on an order made for the price as it stands; or they ask for another. Only once the technician has asked,
// and only on a visit of theirs.

import { z } from "@hono/zod-openapi";
import type { Context } from "hono";
import { serviceOf } from "../../domain/booking/services.ts";
import { clientFitApproval } from "../../domain/money/client-fit-approval.ts";
import {
  enterCodeForFit,
  whoPaysForFit,
  notThisOne,
  payForFit,
  removeCodeForFit,
} from "../../domain/money/fit-approvals.ts";
import { hairSystemName } from "../../domain/money/payment-links.ts";
import { mayCheckCode } from "../../http/code-checks.ts";
import { takeOne } from "../../domain/sign-in/rate-limit.ts";
import { clientOf } from "../../http/client-session.ts";
import type { App, AppEnv } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { clientRoute } from "../../http/session-routes.ts";
import { takesPaymentsOnline } from "../../providers/payments/index.ts";
import { ClientFitApprovalSchema, FitPaySchema } from "../schemas/fit-approval.ts";

const params = z.object({ id: z.uuid().openapi({ description: "The visit's ID." }) });
const NOT_FOUND = errorResponse("not_found: no such visit of this client's, or none is asked of them");
const NOT_ASKED = "fit_not_asked: the technician has not asked yet, or has asked for another hair system since";
const STANDING = { description: "The approval as it now stands", ...json(ClientFitApprovalSchema) };

const payRoute = clientRoute({
  method: "post",
  path: "/api/visits/{id}/fit-approval/pay",
  summary: "Approve the hair system the technician chose and pay for it: what Checkout opens with",
  request: { params },
  responses: {
    200: { description: "Checkout's options, or nothing to pay", ...json(FitPaySchema) },
    401: errorResponse("session_required"),
    404: NOT_FOUND,
    409: errorResponse(
      `${NOT_ASKED}; fit_unpriced: the hair system has no price that day; fit_price_changing: a code went on or ` +
        "came off as the order was made, so pay again",
    ),
    429: errorResponse("rate_limited: too many tries this hour"),
    503: errorResponse("unavailable: Razorpay did not make the order; pay again"),
  },
});

const notThisOneRoute = clientRoute({
  method: "post",
  path: "/api/visits/{id}/fit-approval/not-this-one",
  summary: "Ask for another hair system: the technician chooses again with the client",
  request: { params },
  responses: { 200: STANDING, 401: errorResponse("session_required"), 404: NOT_FOUND, 409: errorResponse(NOT_ASKED) },
});

const enterCodeRoute = clientRoute({
  method: "post",
  path: "/api/visits/{id}/fit-approval/discount-code",
  summary: "Enter the client's discount code on the hair system they are approving, before paying",
  request: {
    params,
    body: {
      required: true,
      ...json(
        z
          .object({ code: z.string().trim().min(1).max(32) })
          .strict()
          .openapi("FitCodeEntry"),
      ),
    },
  },
  responses: {
    200: STANDING,
    400: errorResponse("invalid_request: see error.fields"),
    401: errorResponse("session_required"),
    404: NOT_FOUND,
    409: errorResponse(`${NOT_ASKED}; already_discounted: one code a visit; price_settled: it is paid for already`),
    422: errorResponse("code_not_applicable: whatever the reason, which is logged and not told"),
    429: errorResponse("rate_limited: too many codes checked; try later"),
  },
});

const removeCodeRoute = clientRoute({
  method: "delete",
  path: "/api/visits/{id}/fit-approval/discount-code",
  summary: "Take the client's discount code off the hair system they are approving, before paying",
  request: { params },
  responses: {
    204: { description: "Taken off; the visit, read again, has the new price" },
    401: errorResponse("session_required"),
    404: errorResponse("not_found: no such visit of this client's, or no code on it"),
    409: errorResponse(`${NOT_ASKED}; price_settled: it is paid for already`),
  },
});

type Ctx = Context<AppEnv>;

/** Whether a client pays for the fit in the app: the switch on, and payments online (ADR 0209). */
const paysInApp = (c: Ctx): boolean => c.var.config.settings.payBeforeFit && takesPaymentsOnline(c.var.deps.payments);

/** The approval as it now stands, for the client; not found once it is not theirs or none is asked. */
async function standing(c: Ctx, id: string) {
  const approval = await clientFitApproval(c.env.DB, id);
  return approval === null ? refuse(c, "not_found") : c.json(approval, 200);
}

/** What Checkout opens with for the fit's order: the hair system's name, and the client's name and number. */
async function checkoutOf(c: Ctx, id: string, order: { readonly orderId: string; readonly amount: number }) {
  const who = await whoPaysForFit(c.env.DB, id);
  const product = who === null ? null : await serviceOf(c.env.DB, "first_fit", who.tier);
  return {
    key_id: c.var.config.settings.razorpay?.keyId ?? "",
    order_id: order.orderId,
    amount: order.amount,
    currency: "INR" as const,
    name: "Mane Man",
    description: hairSystemName(product?.name),
    prefill: { name: who?.name ?? "", contact: who?.mobile_e164 ?? "" },
  };
}

export function registerClientFitApprovals(app: App): void {
  app.openapi(payRoute, async (c) => {
    if (!paysInApp(c)) return refuse(c, "not_found");
    const { id } = c.req.valid("param");
    const { deps, log } = c.var;
    const given = { appointmentId: id, personId: clientOf(c).subjectId, now: deps.now() };
    const counted = { now: given.now, settings: c.var.config.settings };
    if (!(await takeOne(c.env.DB, "fit_pay:person", given.personId, counted))) return refuse(c, "rate_limited");
    let paying;
    try {
      paying = await payForFit(c.env.DB, deps.payments, given);
    } catch (error) {
      log.warn("fit_order_failed", { appointment_id: id, error: String(error) });
      return refuse(c, "unavailable");
    }
    if (paying === "not_found") return refuse(c, "not_found");
    if (paying === "not_asked") return refuse(c, "fit_not_asked");
    if (paying === "unpriced") return refuse(c, "fit_unpriced");
    if (paying === "code_changing") return refuse(c, "fit_price_changing");
    if (paying.kind !== "pay") return c.json(paying, 200);
    return c.json({ kind: "pay" as const, checkout: await checkoutOf(c, id, paying) }, 200);
  });

  app.openapi(notThisOneRoute, async (c) => {
    if (!paysInApp(c)) return refuse(c, "not_found");
    const { id } = c.req.valid("param");
    const answered = await notThisOne(c.env.DB, {
      appointmentId: id,
      personId: clientOf(c).subjectId,
      now: c.var.deps.now(),
    });
    if (answered === "not_found") return refuse(c, "not_found");
    if (answered === "not_asked") return refuse(c, "fit_not_asked");
    return standing(c, id);
  });

  app.openapi(enterCodeRoute, async (c) => {
    if (!paysInApp(c)) return refuse(c, "not_found");
    const { subjectId: personId } = clientOf(c);
    if (!(await mayCheckCode(c, personId))) return refuse(c, "rate_limited");
    const { id } = c.req.valid("param");
    const { deps, log } = c.var;
    const given = { appointmentId: id, personId, text: c.req.valid("json").code, now: deps.now() };
    const entered = await enterCodeForFit(c.env.DB, given);
    if (entered === "not_asked") return refuse(c, "fit_not_asked");
    if (entered.kind === "not_applicable") {
      log.info("discount_code_refused", { appointment_id: id, reason: entered.reason });
      return refuse(c, "code_not_applicable");
    }
    if (entered.kind === "not_found") return refuse(c, "not_found");
    if (entered.kind === "already_discounted") return refuse(c, "already_discounted");
    if (entered.kind !== "applied") return refuse(c, "price_settled");
    log.info("discount_code_applied", { appointment_id: id });
    return standing(c, id);
  });

  app.openapi(removeCodeRoute, async (c) => {
    if (!paysInApp(c)) return refuse(c, "not_found");
    const { id } = c.req.valid("param");
    const removed = await removeCodeForFit(c.env.DB, {
      appointmentId: id,
      personId: clientOf(c).subjectId,
      requestId: c.var.requestId,
      now: c.var.deps.now(),
    });
    if (removed === "not_asked") return refuse(c, "fit_not_asked");
    if (removed === "not_found" || removed === "none") return refuse(c, "not_found");
    if (removed === "price_settled") return refuse(c, "price_settled");
    return c.body(null, 204);
  });
}
