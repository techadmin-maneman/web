// The patch a client wears that we did not supply, on their page in the console
// (docs/decisions/0407-the-patch-they-wear.md): Care record it, change when it ends, and stop calls about it. Each is
// audited. On the ops surface behind Access.

import { z } from "@hono/zod-openapi";
import { currentPatchOf, patchForCare, setCurrentPatch } from "../../domain/clients/current-patch.ts";
import { staffMemberOf } from "../../http/audit.ts";
import type { App } from "../../http/context.ts";
import { errorResponse, refuse } from "../../http/errors.ts";
import { json } from "../../http/openapi.ts";
import { opsInputs } from "../../http/ops-inputs.ts";
import { opsRoute } from "../../http/session-routes.ts";
import { clientInReach } from "../../http/staff-access.ts";
import { PatchWornSchema, CurrentPatchSchema } from "../schemas/current-patch.ts";

const saveRoute = opsRoute({
  method: "post",
  path: "/api/clients/{id}/current-patch",
  summary: "Record the patch a client wears that we did not supply, and whether they may be called about it, audited",
  request: {
    params: z.object({ id: z.uuid() }),
    body: {
      required: true,
      ...json(
        PatchWornSchema.extend({
          calls_stopped: z.boolean().openapi({ description: "They asked not to be called about it." }),
        })
          .strict()
          .refine((patch) => patch.kind !== "none" || (patch.fitted_month === null && patch.ends_month === null), {
            message: "no patch was fitted, or ends",
            path: ["kind"],
          })
          .refine(({ fitted_month: fitted, ends_month: ends }) => fitted === null || ends === null || ends >= fitted, {
            message: "it ends before it was fitted",
            path: ["ends_month"],
          })
          .openapi("CurrentPatchSave"),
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
    await setCurrentPatch(c.env.DB, {
      personId: id,
      patch,
      callsStopped,
      now: c.var.deps.now(),
      audit: { surface: "ops", actor: staff, requestId: c.var.requestId },
    });
    const saved = patchForCare(await currentPatchOf(c.env.DB, id), (await opsInputs(c)).patchWear);
    return saved === null ? refuse(c, "not_found") : c.json(saved, 200);
  });
}
