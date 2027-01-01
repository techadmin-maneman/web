// A route's change for Frappe HR goes there once the response has gone: leave (src/domain/hr/leave-push.ts), or a
// person's weekly off (src/domain/hr/weekly-off.ts). Leave is waiting in D1 already and the weekly offs are given
// again each night, so a push lost here is sent by the passes instead.

import type { Context } from "hono";
import type { HrProvider } from "../providers/hr/index.ts";
import { pushLeave, type LeaveKind, type PushContext } from "../domain/hr/leave-push.ts";
import type { PayContext } from "../domain/hr/employees.ts";
import { assignWeeklyOff } from "../domain/hr/weekly-off.ts";
import { indiaDate } from "../lib/india-time.ts";
import { afterResponse } from "./after-response.ts";
import type { AppEnv } from "./context.ts";
import { opsInputs } from "./ops-inputs.ts";

/** What the HR sync works with in a request: the site, and ops' working day and half day. */
export async function hrContext(c: Context<AppEnv>, hr: HrProvider): Promise<PushContext & PayContext> {
  const { workingHours, halfDayLeaveHours } = await opsInputs(c);
  return {
    db: c.env.DB,
    hr,
    environment: c.var.config.environment,
    now: c.var.deps.now(),
    clock: c.var.deps.now,
    hours: workingHours,
    halfDayMinutes: halfDayLeaveHours * 60,
  };
}

/** Runs `work` for Frappe after the response, where HR is on; its failure is logged, never the route's. */
async function forHr(c: Context<AppEnv>, kind: LeaveKind, work: (context: PushContext) => Promise<unknown>) {
  const hr = c.var.deps.hr;
  if (hr === null) return;
  const done = (async () => {
    await work(await hrContext(c, hr));
  })().catch((error: unknown) => {
    c.var.log.warn("hr_push_failed", { kind, error: error instanceof Error ? error.name : "unknown" });
  });
  await afterResponse(c, done);
}

export const pushLeaveSoon = (c: Context<AppEnv>, kind: LeaveKind, leaveId: string): Promise<void> =>
  forHr(c, kind, (context) => pushLeave(context, kind, leaveId));

/** The person's weekly off, from today: a technician's by their ID, a Care member's by their e-mail. */
export const assignWeeklyOffSoon = (c: Context<AppEnv>, kind: LeaveKind, id: string): Promise<void> =>
  forHr(c, kind, (context) => assignWeeklyOff(context, kind, id, indiaDate(context.now)));
