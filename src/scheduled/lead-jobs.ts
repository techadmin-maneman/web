// The cron's part in following leads up (docs/decisions/0413-leads-for-growth.md). Every minute, each lead waiting for an
// owner is given one. Every quarter of an hour, those lost until today are open again, and the leads of whoever left
// Growth wait for another. And every hour, whoever was fitted of late and has no Care person gets theirs.

import { careForTheFitted } from "../domain/care/care-people.ts";
import { giveLeadOwners, leadsLeftBehind } from "../domain/leads/lead-owners.ts";
import { tryLostAgain } from "../domain/leads/try-again.ts";
import { DAY_MS } from "../lib/durations.ts";
import type { CronContext, CronJob } from "./cron.ts";

/** How far back a fit is looked for: far enough that a cron stopped over a weekend misses none. */
const FITTED_WITHIN_DAYS = 4;

async function leadOwnersJob({ env, deps, log }: CronContext): Promise<void> {
  const given = await giveLeadOwners(env.DB, deps.now());
  if (given > 0) log.info("lead_owners_given", { given });
}

async function leadsToTryJob({ env, deps, inputs, log }: CronContext): Promise<void> {
  const now = deps.now();
  const { careHours: hours } = await inputs();
  const opened = await tryLostAgain(env.DB, { now, hours });
  const waiting = await leadsLeftBehind(env.DB, now);
  if (opened + waiting > 0) log.info("leads_opened", { opened, waiting });
}

async function fittedCareJob({ env, deps, log }: CronContext): Promise<void> {
  const now = deps.now();
  const since = new Date(now.getTime() - FITTED_WITHIN_DAYS * DAY_MS).toISOString();
  const looked = await careForTheFitted(env.DB, { since, now });
  if (looked > 0) log.info("care_people_given", { looked });
}

export const LEAD_JOBS: readonly CronJob[] = [
  { name: "lead_owners", needs: "nothing", every: 1, at: 0, run: leadOwnersJob },
  { name: "leads_to_try", needs: "nothing", every: 15, at: 9, run: leadsToTryJob },
  { name: "fitted_care", needs: "nothing", every: 60, at: 27, run: fittedCareJob },
];
