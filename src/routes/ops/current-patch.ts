// The patch a client wears that we did not supply, on their page in the console
// (docs/decisions/0407-the-patch-they-wear.md): Care record it, change it, and stop calls about it. Each is
// audited. On the ops surface behind Access.

import { z } from "@hono/zod-openapi";
import { currentPatchOf, patchForCare, setCurrentPatch } from "../../domain/clients/current-patch.ts";
import { staffMemberOf } from "../../http/audit.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { queueMessage } from "../../http/queue-message.ts";
import { opsInputs } from "../../http/ops-inputs.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { clientInReach } from "../../http/staff-access.ts";
import { indiaDate } from "../../lib/india-time.ts";
import { monthsWorn } from "../../policy/current-patch.ts";
import { CurrentPatchSchema, PatchSaidSchema } from "../schemas/current-patch.ts";

const saveRoute = opsRoute({
  method: "post",
  path: "/api/clients/{id}/current-patch",
  summary: "Record the patch a client wears that we did not supply, and whether they may be called about it, audited",
  request: {
    params: z.object({ id: z.uuid() }),
    body: {
      required: true,
      ...json(
        PatchSaidSchema.safeExtend({
          calls_stopped: z.boolean().openapi({ description: "They asked not to be called about it." }),
        }).openapi("CurrentPatchSave"),
      ),
    },
  },
  responses: {
    200: { description: "Recorded, as it now stands", ...json(CurrentPatchSchema) },
    400: errorResponse("invalid_request: see error.fields"),
    403: errorResponse("access_required: no Access token, or a service token, which names no member of staff"),
    404: errorResponse(
      "not_found: no such client, one we have fitted, who wears ours, or one erased or outside the caller's cities",
    ),
  },
});

export function registerOpsCurrentPatch(app: App): void {
  app.openapi(saveRoute, async (c) => {
    const { id } = c.req.valid("param");
    const { calls_stopped: callsStopped, ...patch } = c.req.valid("json");
    const staff = staffMemberOf(c);
    if (staff === null) return refuse(c, "access_required");
    if ((await clientInReach(c, id)) === null) return refuse(c, "not_found");
    if ((await currentPatchOf(c.env.DB, id)) === null) return refuse(c, "not_found");
    const now = c.var.deps.now();
    if ((patch.last_service_date ?? "") > indiaDate(now)) return refuse(c, "invalid_request", ["last_service_date"]);
    const { patchWear } = await opsInputs(c);
    const welcome = await setCurrentPatch(c.env.DB, {
      personId: id,
      patch,
      worn: monthsWorn(patchWear),
      callsStopped,
      now,
      audit: { surface: "ops", actor: staff, requestId: c.var.requestId },
    });
    if (welcome !== null) await queueMessage(c, welcome);
    const saved = patchForCare(await currentPatchOf(c.env.DB, id), patchWear);
    return saved === null ? refuse(c, "not_found") : c.json(saved, 200);
  });
}
