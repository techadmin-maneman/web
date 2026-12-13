// The cron's part in Care's chats. Every minute, the phones ring for the messages waiting on us that are due it
// (docs/decisions/0388-every-message-in-the-chat.md, src/domain/care/message-alerts.ts). And every quarter of an hour,
// whoever wrote and is no lead yet is made one (docs/decisions/0396-whoever-writes-is-a-lead.md,
// src/domain/care/leads-from-chats.ts).

import { leadsFromChats } from "../domain/care/leads-from-chats.ts";
import { ringForMessages } from "../domain/care/message-alerts.ts";
import { stopBeforeKnown } from "../domain/messages/stop-messages.ts";
import type { CronContext, CronJob } from "./cron.ts";

async function messageAlertsJob({ env, deps, inputs, budget, log }: CronContext): Promise<void> {
  const { careHours } = await inputs();
  const sent = await ringForMessages(env.DB, { push: deps.push, budget, now: deps.now(), hours: careHours });
  if (sent > 0) log.info("message_alerts_sent", { sent });
}

async function chatLeadsJob({ env, deps, config, log }: CronContext): Promise<void> {
  const { environment } = config;
  const making = { environment, requestId: "chat-leads", now: deps.now(), log, stopBeforeKnown };
  const made = await leadsFromChats(env.DB, making);
  if (made > 0) log.info("chat_leads_made", { made });
}

export const CARE_JOBS: readonly CronJob[] = [
  { name: "message_alerts", needs: "nothing", every: 1, at: 0, run: messageAlertsJob },
  { name: "chat_leads", needs: "nothing", every: 15, at: 7, run: chatLeadsJob },
];
