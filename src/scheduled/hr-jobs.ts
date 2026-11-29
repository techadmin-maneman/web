// The HR sync's work from the cron (docs/hr/frappe-hr-design.md): sending the leave waiting to reach Frappe, and
// switching off the technicians Frappe says have left.

import { switchOffRelieved } from "../domain/hr/employees.ts";
import { pushPending } from "../domain/hr/leave-push.ts";
import { indiaDate } from "../lib/india-time.ts";
import type { CronContext } from "./cron.ts";

/** Each night: technicians whose relieving date has passed are switched off (src/domain/hr/employees.ts). */
export const hrRelievingJob = async ({ env, deps, slot }: CronContext) => ({
  switched_off: await switchOffRelieved(env.DB, slot?.date ?? indiaDate(deps.now()), deps.now()),
});

/** Every five minutes: leave recorded or taken back in the console that has not yet reached Frappe. */
export async function hrPendingJob({ env, deps, config, inputs }: CronContext) {
  const hr = deps.hr;
  if (hr === null) return { sent: 0 };
  const context = {
    db: env.DB,
    hr,
    environment: config.environment,
    now: deps.now(),
    hours: (await inputs()).workingHours,
  };
  return { sent: await pushPending(context) };
}
