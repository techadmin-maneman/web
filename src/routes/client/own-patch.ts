// POST /api/me/own-patch/accept: the client accepts, once, that we cannot guarantee a patch we did not supply
// (docs/decisions/0406-service-your-own-patch.md). Only their own app says so; pressed again, the first stands.

import { acceptOwnPatch } from "../../domain/clients/own-patch.ts";
import { clientOf } from "../../http/client-session.ts";
import type { App } from "../../http/context.ts";
import { errorResponse } from "../../http/errors.ts";
import { clientRoute } from "../../http/session-routes.ts";

const acceptRoute = clientRoute({
  method: "post",
  path: "/api/me/own-patch/accept",
  summary: "Accept the service of a patch we did not supply",
  responses: {
    204: { description: "Accepted, now or before" },
    401: errorResponse("session_required"),
  },
});

export function registerClientOwnPatch(app: App): void {
  app.openapi(acceptRoute, async (c) => {
    await acceptOwnPatch(c.env.DB, clientOf(c).subjectId, c.var.deps.now());
    return c.body(null, 204);
  });
}
