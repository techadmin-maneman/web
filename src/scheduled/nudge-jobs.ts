// The cron's WhatsApp reminder before a consultation and its nudges (docs/decisions/0359-reminder-and-nudges.md):
// each written once by its own pass, then queued; one the queue refuses, the sweeper sends minutes later.

import { TWO_HOURS_BEFORE } from "../domain/flows/visit-day.ts";
import { enqueueBatch } from "../domain/platform/enqueue.ts";
import { queueNudges } from "../domain/visits/nudges.ts";
import { queueOwnPatchNudges } from "../domain/visits/own-patch-messages.ts";
import type { MessagingMessage } from "../config/pipeline.ts";
import { hoursOf } from "./allotment-jobs.ts";
import type { CronContext, CronJob } from "./cron.ts";
import { sendDue } from "./flow-jobs.ts";

async function queued({ env, log }: Pick<CronContext, "env" | "log">, ids: readonly string[], requestId: string) {
  const requests = ids.map((id) => ({ body: { message_id: id, request_id: requestId } satisfies MessagingMessage }));
  await enqueueBatch(env.MESSAGE_QUEUE, requests, { log, ifLost: "sweeper" });
}

/** Each consultation's reminder, two hours before it, whatever the hour. */
const consultationsSoonJob = async (context: CronContext): Promise<unknown> =>
  sendDue(context, [TWO_HOURS_BEFORE], {
    hours: (await context.inputs()).reminderHour,
    requestId: "consultations-soon",
  });

/** The nudges to book a fit, review us and invite a friend, and to book a service of their own hair patch, from the reminder hour. */
async function nudgesJob({ env, deps, log, inputs }: CronContext): Promise<void> {
  const { reminderHour, ownPatchNudgeDays } = await inputs();
  const hours = await hoursOf(env.DB, reminderHour);
  const now = deps.now();
  await queued({ env, log }, await queueNudges(env.DB, now, hours), "nudges");
  await queued({ env, log }, await queueOwnPatchNudges(env.DB, now, ownPatchNudgeDays, hours), "own-patch-nudges");
}

export const NUDGE_JOBS: readonly CronJob[] = [
  { name: "consultations_soon", needs: "messaging", every: 15, at: 2, run: consultationsSoonJob },
  { name: "nudges", needs: "messaging", every: 60, at: 48, run: nudgesJob },
];
