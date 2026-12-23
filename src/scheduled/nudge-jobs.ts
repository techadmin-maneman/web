// The cron's WhatsApp reminder before a consultation and its nudges (docs/decisions/0359-reminder-and-nudges.md):
// each written once by its own pass, then queued; one the queue refuses, the sweeper sends minutes later.

import { FIT_NUDGES, INVITE, REVIEW } from "../domain/flows/after-visit.ts";
import { OWN_PATCH_NUDGE } from "../domain/flows/own-patch.ts";
import { TWO_HOURS_BEFORE } from "../domain/flows/visit-day.ts";
import { hoursOf } from "./allotment-jobs.ts";
import type { CronContext, CronJob } from "./cron.ts";
import { sendDue } from "./flow-jobs.ts";

/** Each consultation's reminder, two hours before it, whatever the hour unless ops set it to wait for the reminder's. */
async function consultationsSoonJob(context: CronContext): Promise<void> {
  const hours = await hoursOf(context.env.DB, (await context.inputs()).reminderHour);
  await sendDue(context, [TWO_HOURS_BEFORE], { hours, requestId: "consultations-soon" });
}

/** The nudges to book a fit, review us and invite a friend, and to book a service of their own hair patch, from the reminder hour. */
async function nudgesJob(context: CronContext): Promise<void> {
  const hours = await hoursOf(context.env.DB, (await context.inputs()).reminderHour);
  await sendDue(context, [FIT_NUDGES, REVIEW, INVITE, OWN_PATCH_NUDGE], { hours, requestId: "nudges" });
}

export const NUDGE_JOBS: readonly CronJob[] = [
  { name: "consultations_soon", needs: "messaging", every: 15, at: 2, run: consultationsSoonJob },
  { name: "nudges", needs: "messaging", every: 60, at: 48, run: nudgesJob },
];
