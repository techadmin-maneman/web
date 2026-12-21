// A one visit's payment link, behind Access.
//
// The Tasks board's "Payment owed" row names the link by its own ID. The call is audited as every ops call is.

import { opsRoute } from "../../http/session-routes.ts";
import { z } from "@hono/zod-openapi";
import type { App } from "../../http/context.ts";
import { resendLink } from "../../domain/money/payment-links.ts";
import { sendAdvanceLink } from "../../domain/money/advance-links.ts";
import { AdvanceSentSchema } from "../schemas/advance-link.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { actorOf } from "../../http/audit.ts";
import { logIfNothingSent } from "../../http/link-not-sent.ts";
import { linkDepsOf } from "../../http/queue-message.ts";
import { clientInReach } from "../../http/staff-access.ts";

const ResentSchema = z
  .object({
    outcome: z.enum(["resent", "sent", "not_texted", "paid", "refused", "closed"]).openapi({
      description:
        "resent: sent again, by Razorpay's text and WhatsApp, or WhatsApp alone for a visit booked in the app; " +
        "sent: the link was never made, and now is and has been sent, the same way; " +
        "not_texted: messaging may not text this number (a staging test record), so nothing was sent; " +
        "paid: the client has paid, so nothing was sent; refused: Razorpay refused to make it, so ops send one from " +
        "Razorpay's dashboard; closed: the link has closed, so nothing was sent, and ops send one from the dashboard.",
    }),
  })
  .strict()
  .openapi("PaymentLinkResent");

const resendRoute = opsRoute({
  method: "post",
  path: "/api/payment-links/{id}/resend",
  summary: "Text the client their payment link again",
  request: { params: z.object({ id: z.uuid().openapi({ description: "The link's own ID, as the task names it." }) }) },
  responses: {
    200: { description: "What sending it again came to", ...json(ResentSchema) },
    403: errorResponse("access_required, or not_permitted"),
    404: errorResponse("not_found: no such link, or its client is erased"),
    503: errorResponse("unavailable: Razorpay did not answer; try again in a minute"),
  },
});

const advanceRoute = opsRoute({
  method: "post",
  path: "/api/clients/{id}/advance-link",
  summary: "Send the client an advance link for a share of their recommended hair system's fit price",
  description: "The amount is worked out here from Settings and the price today; any amount sent is not read.",
  request: { params: z.object({ id: z.uuid().openapi({ description: "The client's ID." }) }) },
  responses: {
    200: { description: "What sending it came to", ...json(AdvanceSentSchema) },
    403: errorResponse("access_required, or not_permitted"),
    404: errorResponse("not_found: no such client, or the client has been erased or is outside the caller's cities"),
    503: errorResponse("unavailable: Razorpay did not make the link; try again in a minute"),
  },
});

export function registerOpsPaymentLinks(app: App): void {
  app.openapi(advanceRoute, async (c) => {
    const { id } = c.req.valid("param");
    if ((await clientInReach(c, id)) === null) return refuse(c, "not_found");
    const asked = { personId: id, appointmentId: null, sentBy: actorOf(c).id };
    const sent = await sendAdvanceLink(c.env.DB, linkDepsOf(c), asked, c.var.deps.now());
    if (sent.kind === "not_found" || sent.kind === "unavailable") return refuse(c, sent.kind);
    return c.json({ outcome: sent.kind, amount: sent.kind === "sent" ? sent.amount : null }, 200);
  });

  app.openapi(resendRoute, async (c) => {
    const { deps } = c.var;
    const { id } = c.req.valid("param");
    const outcome = await resendLink(c.env.DB, linkDepsOf(c), id, deps.now());
    if (outcome === "not_found") return refuse(c, "not_found");
    if (outcome === "unavailable") return refuse(c, "unavailable");
    await logIfNothingSent(c, { actor: actorOf(c), link: id, outcome });
    return c.json({ outcome }, 200);
  });
}
