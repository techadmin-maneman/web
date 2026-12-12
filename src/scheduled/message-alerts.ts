// The cron's part in Care's alerts (docs/decisions/0388-every-message-in-the-chat.md), every minute: the phones ring for
// the messages waiting on us that are due it (src/domain/care/message-alerts.ts).

import { ringForMessages } from "../domain/care/message-alerts.ts";
import type { CronContext } from "./cron.ts";

export async function messageAlertsJob({ env, deps, inputs, budget, log }: CronContext): Promise<void> {
  const { careHours } = await inputs();
  const sent = await ringForMessages(env.DB, { push: deps.push, budget, now: deps.now(), hours: careHours });
  if (sent > 0) log.info("message_alerts_sent", { sent });
}
