// The client's switch for usage measurement in Profile › Privacy (docs/posthog/DESIGN.md, 5.6): on until they turn it
// off. Each change is kept as its own row; a repeat of the state it holds keeps none. The call itself is audited as
// every signed-in client's change is (src/http/audit.ts).

import { z } from "@hono/zod-openapi";
import { recordUsageChoice } from "../../domain/analytics/usage-choice.ts";
import { clientOf } from "../../http/client-session.ts";
import type { App } from "../../http/context.ts";
import { errorResponse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { clientRoute, signedIn } from "../../http/session-routes.ts";

const UsageMeasurementSchema = z.object({ measured: z.boolean() }).strict().openapi("UsageMeasurement");

const usageRoute = clientRoute({
  method: "put",
  path: "/api/me/usage-measurement",
  summary: "Turn the measurement of the client's use of the app on or off",
  description:
    "On until the client turns it off. Each change is kept, with its date; a repeat of the state it holds is not one.",
  request: { body: { required: true, ...json(UsageMeasurementSchema) } },
  responses: {
    200: { description: "The state it now holds", ...json(UsageMeasurementSchema) },
    400: errorResponse("invalid_request: measured is not true or false"),
    ...signedIn,
  },
});

export function registerClientUsageChoice(app: App): void {
  app.openapi(usageRoute, async (c) => {
    const { measured } = c.req.valid("json");
    const personId = clientOf(c).subjectId;
    await recordUsageChoice(c.env.DB, { personId, measured, source: "app_profile", at: c.var.deps.now() }).run();
    return c.json({ measured }, 200);
  });
}
