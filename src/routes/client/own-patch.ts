// POST /api/me/own-patch/accept: the client accepts, once, that we cannot guarantee a patch we did not supply
// (docs/decisions/0406-service-your-own-patch.md), and, where their demo was changed into the service, to its price,
// whose payment link then goes (ADR 0425). Only their own app says so; pressed again, the first stands.

import { z } from "@hono/zod-openapi";
import { acceptOwnPatch } from "../../domain/clients/own-patch.ts";
import { agreeToPrice } from "../../domain/money/changed-demos.ts";
import { sendPaymentLink } from "../../domain/money/payment-links.ts";
import { refundIfUnserviced } from "../../domain/money/visit-given-back.ts";
import { clientOf } from "../../http/client-session.ts";
import type { App } from "../../http/context.ts";
import { errorResponse } from "../../http/errors.ts";
import { clientRoute } from "../../http/session-routes.ts";
import { linkDepsOf } from "../../http/queue-message.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { OWN_PATCH_TERMS, OWN_PATCH_TIER } from "../../policy/own-patch.ts";

// In the query, not a body: an app open since there was one wording sends no body, and a body is never optional here.
const AcceptQuery = z
  .object({
    wording: z.enum(OWN_PATCH_TERMS).optional().openapi({
      description: "The wording the app showed. An app that says none is one from when there was only the first",
    }),
    price: z.coerce
      .number()
      .int()
      .nonnegative()
      .optional()
      .openapi({
        description:
          "The price the app showed with it, in paise, where a demo was changed into the service: agreed to with the " +
          "line, and the payment link sent, or none where it is 0. One that is not what the visit costs them agrees " +
          "to the line alone",
      }),
  })
  .strict();

const acceptRoute = clientRoute({
  method: "post",
  path: "/api/me/own-patch/accept",
  summary: "Accept the service of a patch we did not supply",
  request: { query: AcceptQuery },
  responses: {
    204: { description: "Accepted, now or before" },
    400: errorResponse("invalid_request"),
    401: errorResponse("session_required"),
  },
});

export function registerClientOwnPatch(app: App): void {
  app.openapi(acceptRoute, async (c) => {
    const { wording = OWN_PATCH_TERMS[0], price } = c.req.valid("query");
    const personId = clientOf(c).subjectId;
    const now = c.var.deps.now();
    await acceptOwnPatch(c.env.DB, { personId, wording, now });
    const visit = price === undefined ? null : await agreeToPrice(c.env.DB, { personId, price, now });
    if (visit?.linked === true) {
      const { appointmentId, windowStart } = visit;
      // The link was written with the agreement, so both stand whatever happens here: the cron asks Razorpay again.
      const paidFor = { appointmentId, personId, tier: OWN_PATCH_TIER, day: indiaDate(new Date(windowStart)) };
      await sendPaymentLink(c.env.DB, linkDepsOf(c), paidFor, now);
      // The visit may have closed as one that couldn't be serviced while the link was made, with none to close then.
      await refundIfUnserviced(c.env.DB, linkDepsOf(c), appointmentId, now);
    }
    return c.body(null, 204);
  });
}
