// POST /api/me/own-patch/accept: the client accepts, once, that we cannot guarantee a patch we did not supply
// (docs/decisions/0406-service-your-own-patch.md). Only their own app says so; pressed again, the first stands.

import { z } from "@hono/zod-openapi";
import { acceptOwnPatch } from "../../domain/clients/own-patch.ts";
import { clientOf } from "../../http/client-session.ts";
import type { App } from "../../http/context.ts";
import { errorResponse } from "../../http/errors.ts";
import { clientRoute } from "../../http/session-routes.ts";
import { OWN_PATCH_TERMS } from "../../policy/own-patch.ts";

// In the query, not a body: an app open since there was one wording sends no body, and a body is never optional here.
const AcceptQuery = z
  .object({
    wording: z.enum(OWN_PATCH_TERMS).optional().openapi({
      description: "The wording the app showed. An app that says none is one from when there was only the first",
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
    const { wording = OWN_PATCH_TERMS[0] } = c.req.valid("query");
    await acceptOwnPatch(c.env.DB, { personId: clientOf(c).subjectId, wording, now: c.var.deps.now() });
    return c.body(null, 204);
  });
}
