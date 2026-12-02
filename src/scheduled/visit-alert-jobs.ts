// The cron's jobs that tell ops of a visit waiting on someone: one nobody has begun, and a one visit's hair system the
// client has not paid for a quarter of an hour after it was sent (docs/decisions/0358-the-fit-is-paid-before-it-starts.md).

import { alertVisitsNotBegun } from "../domain/dispatch/not-begun.ts";
import { alertUnpaidFits } from "../domain/money/fit-approvals.ts";
import { indiaDate, indiaInstant } from "../lib/india-time.ts";
import type { CronContext } from "./cron.ts";

export async function visitsNotBegunJob({ env, deps, inputs, log }: CronContext): Promise<void> {
  const now = deps.now();
  const { bookingRules } = await inputs();
  const todayStarts = indiaInstant(indiaDate(now), "00:00").toISOString();
  const open = await alertVisitsNotBegun(env.DB, deps.alertOnce, { now, todayStarts, arrival: bookingRules.arrival });
  if (open > 0) log.info("visits_not_begun", { open });
}

export async function fitsUnpaidJob({ env, deps, log }: CronContext): Promise<void> {
  const told = await alertUnpaidFits(env.DB, deps.alertOnce, deps.now());
  if (told > 0) log.info("fits_unpaid", { told });
}
