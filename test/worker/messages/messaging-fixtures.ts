// What the messaging tests share (messaging*.test.ts): a logger and a message as the queue carries it.

import { env } from "cloudflare:workers";
import type { MessagingMessage } from "../../../src/config/pipeline.ts";
import { createCallBudget } from "../../../src/lib/call-budget.ts";
import { createLogger } from "../../../src/log.ts";
import type { Connection } from "../../../src/providers/messaging/index.ts";
import { requeueUnsentMessages } from "../../../src/scheduled/unsent-messages.ts";
import { fakeDependencies } from "../basics.ts";

export const log = createLogger();

export function message(id = "m1") {
  return env.DB.prepare(
    "SELECT state, attempts, provider_message_id, last_error, sent_at, sending_at FROM outbound_messages WHERE id = ?",
  )
    .bind(id)
    .first();
}

/** Half the day Cloudflare's queue may hold a message back: stricter, so that one made to wait a night is refused here. */
const LONGEST_DELAY_SECONDS = 12 * 60 * 60;
const OPEN: Connection = { open: true };

/** The sweeper's pass at a moment: each message it hands to the queue, and in how many seconds that lets it go. */
export async function swept(now: Date, connection = OPEN): Promise<{ id: string; seconds: number }[]> {
  const handed: { id: string; seconds: number }[] = [];
  const queue = {
    sendBatch: (messages: Iterable<MessageSendRequest>) => {
      const batch = [...messages].map(({ body, delaySeconds = 0 }) => ({
        id: (body as MessagingMessage).message_id,
        seconds: delaySeconds,
      }));
      if (batch.some(({ seconds }) => seconds > LONGEST_DELAY_SECONDS)) return Promise.reject(new Error("too long"));
      handed.push(...batch);
      return Promise.resolve();
    },
  } as unknown as Queue;
  const messaging = {
    send: () => Promise.reject(new Error("The sweeper sends nothing itself.")),
    connection: () => Promise.resolve(connection),
  };
  const deps = fakeDependencies({ messaging });
  await requeueUnsentMessages({ db: env.DB, queue, deps, log, now, budget: createCallBudget(50) });
  return handed;
}
