// POST /api/me/add-ons/{appointment}/{code}/agree: the client agrees to an add-on the technician added at their visit
// under way (docs/decisions/0430-add-ons.md), at the price their app showed, and its payment link then goes, as a demo
// changed into a service is agreed to (./own-patch.ts). Pressed again, the first stands.

import { z } from "@hono/zod-openapi";
import { agreedBefore, agreeToAddOn } from "../../domain/money/add-on-links.ts";
import { sendAddOnLink } from "../../domain/money/payment-links.ts";
import { clientOf } from "../../http/client-session.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { linkDepsOf } from "../../http/queue-message.ts";
import { clientRoute } from "../../http/session-routes.ts";
import { indiaDate } from "../../lib/india-time.ts";

const AgreeParams = z.object({ appointment: z.uuid(), code: z.string().regex(/^[a-z][a-z0-9_]*$/) });

const AgreeQuery = z
  .object({
    price: z.coerce.number().int().nonnegative().openapi({
      description: "The price the app showed, in paise, GST included; 0 where a credit or code covers it.",
    }),
  })
  .strict();

const agreeRoute = clientRoute({
  method: "post",
  path: "/api/me/add-ons/{appointment}/{code}/agree",
  summary: "Agree to an add-on added at the visit",
  request: { params: AgreeParams, query: AgreeQuery },
  responses: {
    204: { description: "Agreed, now or before; its payment link sent where there is anything to pay" },
    400: errorResponse("invalid_request"),
    401: errorResponse("session_required"),
    404: errorResponse("not_found: not waiting for them at that price, or the visit closed"),
  },
});

export function registerClientAddOns(app: App): void {
  app.openapi(agreeRoute, async (c) => {
    const { appointment: appointmentId, code } = c.req.valid("param");
    const { price } = c.req.valid("query");
    const personId = clientOf(c).subjectId;
    const now = c.var.deps.now();
    const asked = { personId, appointmentId, code };
    const agreed = await agreeToAddOn(c.env.DB, { ...asked, price, now });
    if (agreed === null) return (await agreedBefore(c.env.DB, asked)) ? c.body(null, 204) : refuse(c, "not_found");
    if (agreed.linked) {
      // The link was written with the agreement, so both stand whatever happens here: the cron asks Razorpay again.
      const visit = { appointmentId, personId, day: indiaDate(new Date(agreed.windowStart)), addOn: code };
      await sendAddOnLink(c.env.DB, linkDepsOf(c), visit, now);
    }
    return c.body(null, 204);
  });
}
