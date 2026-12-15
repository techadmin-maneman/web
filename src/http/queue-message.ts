// Messages already written to the outbox in D1, put on the messaging queue for this request. One the queue refuses
// is sent by the sweeper minutes later (src/scheduled/unsent-messages.ts), so the request goes on either way.

import type { Context } from "hono";
import { enqueueBatch, notifyMessage } from "../domain/platform/enqueue.ts";
import type { AppEnv } from "./context.ts";
import { type MessagingMessage } from "../config/pipeline.ts";
import type { LinkDeps } from "../domain/money/payment-links.ts";

export async function queueMessage(c: Context<AppEnv>, messageId: string): Promise<void> {
  await notifyMessage(c.env.MESSAGE_QUEUE, { id: messageId, requestId: c.var.requestId }, c.var.log);
}

/** What sending a client a payment link needs from the request, its WhatsApp message put on the queue at once. */
export const linkDepsOf = (c: Context<AppEnv>): LinkDeps => ({
  ...c.var.deps,
  log: c.var.log,
  messagingSettings: c.var.config.settings.messaging,
  sendNow: (messageId: string) => queueMessage(c, messageId),
});

/** Messages each held back for its own number of seconds, so that a long run of them leaves in a paced line. */
export async function queuePacedMessages(
  c: Context<AppEnv>,
  messages: readonly { readonly id: string; readonly delaySeconds: number }[],
): Promise<void> {
  const requests = messages.map((message) => ({
    body: { message_id: message.id, request_id: c.var.requestId } satisfies MessagingMessage,
    delaySeconds: message.delaySeconds,
  }));
  await enqueueBatch(c.env.MESSAGE_QUEUE, requests, { log: c.var.log, ifLost: "sweeper" });
}
