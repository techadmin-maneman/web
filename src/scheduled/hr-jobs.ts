// The HR sync's work from the cron (docs/hr/frappe-hr-design.md): switching off the technicians Frappe says have left.

import { switchOffRelieved } from "../domain/hr/employees.ts";
import { indiaDate } from "../lib/india-time.ts";
import type { CronContext } from "./cron.ts";

/** Each night: technicians whose relieving date has passed are switched off (src/domain/hr/employees.ts). */
export const hrRelievingJob = async ({ env, deps, slot }: CronContext) => ({
  switched_off: await switchOffRelieved(env.DB, slot?.date ?? indiaDate(deps.now()), deps.now()),
});
