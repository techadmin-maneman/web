// The cron's part in the timed flows (docs/decisions/0439-the-flow-engine.md): each job serves the waits it always has,
// at its own minute, and queues what they wrote; one the queue refuses, the sweeper sends minutes later.

import { ALERT_WORDS } from "../config/alert-words.ts";
import type { MessagingMessage } from "../config/pipeline.ts";
import type { ReminderHours } from "../domain/cities/city-rules.ts";
import type { Source } from "../domain/flows/pass.ts";
import { serveTimed } from "../domain/flows/timed.ts";
import { enqueueBatch } from "../domain/platform/enqueue.ts";
import type { CronContext } from "./cron.ts";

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
