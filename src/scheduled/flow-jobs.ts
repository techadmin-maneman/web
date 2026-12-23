// The cron's part in the timed flows (docs/decisions/0439-the-flow-engine.md): each job serves the waits it always has,
// at its own minute, and queues what they wrote; one the queue refuses, the sweeper sends minutes later. And each minute
// the clients something changed about are moved, and once a day everyone is looked at
// (docs/decisions/0440-flows-move-by-events.md). The new words ops give a message go to WhatsApp, and its answers are
// read (docs/decisions/0441-new-wording-goes-to-whatsapp.md).

import { ALERT_WORDS } from "../config/alert-words.ts";
import type { MessagingMessage } from "../config/pipeline.ts";
import type { ReminderHours } from "../domain/cities/city-rules.ts";
import { moveAll, moveTold } from "../domain/flows/moving.ts";
import type { Source } from "../domain/flows/pass.ts";
import { serveTimed } from "../domain/flows/timed.ts";
import { readAnswers, submitApproved } from "../domain/messages/wordings-at-whatsapp.ts";
import { enqueueBatch } from "../domain/platform/enqueue.ts";
import type { CronContext, CronJob } from "./cron.ts";

/** Serves the sources, queues what they wrote and says how many; ops are told once of a flow that cannot be walked. */
export async function sendDue(
  { env, deps, log, inputs }: Pick<CronContext, "env" | "deps" | "log" | "inputs">,
  sources: readonly Source[],
  { hours, requestId }: { readonly hours: ReminderHours; readonly requestId: string },
): Promise<number> {
  const given = { db: env.DB, now: deps.now(), log, hours, figures: await inputs() };
  const { messages, flows } = await serveTimed(given, sources);
  const requests = messages.map((id) => ({
    body: { message_id: id, request_id: requestId } satisfies MessagingMessage,
  }));
  await enqueueBatch(env.MESSAGE_QUEUE, requests, { log, ifLost: "sweeper" });
  for (const { id, name, problems } of flows) {
    const key = `flow_stopped:${id}`;
    const [problem] = problems;
    if (problem === undefined) {
      await deps.resolveAlert(key);
      continue;
    }
    log.error("flow_stopped", { flow: id, problems });
    await deps.alertOnce({ key, message: ALERT_WORDS.flow_stopped({ flow: name, problem }) });
  }
  return messages.length;
}

async function flowChangesJob({ env, deps, log, inputs }: CronContext): Promise<void> {
  const people = await moveTold({ db: env.DB, now: deps.now(), log }, inputs);
  if (people > 0) log.info("flow_changes_looked_at", { people });
}

const flowPlacesJob = async ({ env, deps, log, inputs }: CronContext): Promise<void> =>
  moveAll({ db: env.DB, now: deps.now(), log }, await inputs());

async function messageWordsJob({ env, deps, config, log }: CronContext): Promise<void> {
  const { msg91 } = config.settings.messaging;
  if (msg91 === null) return;
  const context = { db: env.DB, msg91, environment: config.environment, fetch: deps.fetch, now: deps.now, log };
  await readAnswers(context);
  await submitApproved(context);
}

export const FLOW_JOBS: readonly CronJob[] = [
  { name: "flow_changes", needs: "nothing", every: 1, at: 0, run: flowChangesJob },
  // Before the day's first message, so what nobody told of is right by then.
  { name: "flow_places", needs: "nothing", every: 60, at: 51, slot: { hour: 4 }, run: flowPlacesJob },
  { name: "message_words", needs: "nothing", every: 15, at: 9, run: messageWordsJob },
];
