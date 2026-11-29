// A route's leave change goes to Frappe HR once the response has gone (src/domain/hr/leave-push.ts). It is waiting in
// D1 already, so a push lost here is sent by the five-minute pass instead.

import type { Context } from "hono";
import { pushLeave, type LeaveKind } from "../domain/hr/leave-push.ts";
import { afterResponse } from "./after-response.ts";
import type { AppEnv } from "./context.ts";
import { opsInputs } from "./ops-inputs.ts";

export async function pushLeaveSoon(c: Context<AppEnv>, kind: LeaveKind, leaveId: string): Promise<void> {
  const hr = c.var.deps.hr;
  if (hr === null) return;
  const work = (async () => {
    const context = {
      db: c.env.DB,
      hr,
      environment: c.var.config.environment,
      now: c.var.deps.now(),
      hours: (await opsInputs(c)).workingHours,
    };
    await pushLeave(context, kind, leaveId);
  })().catch((error: unknown) => {
    c.var.log.warn("hr_push_failed", { kind, error: error instanceof Error ? error.name : "unknown" });
  });
  await afterResponse(c, work);
}
