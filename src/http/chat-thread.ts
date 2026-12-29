// What the routes of one chat share (src/routes/ops/conversations.ts, conversations.account.ts): who acts on it, and the
// thread as it stands.

import type { Context } from "hono";
import { conversationThread, type Thread } from "../domain/care/chat-thread.ts";
import { coverOn } from "../domain/care/cover.ts";
import type { InboxContext } from "../domain/care/inbox.ts";
import { actorOf } from "./audit.ts";
import type { AppEnv } from "./context.ts";
import { opsInputs } from "./ops-inputs.ts";
import { indiaDate } from "../lib/india-time.ts";

/** Today, the Care hours ops set, and who covers whom. */
export async function inboxContext(c: Context<AppEnv>): Promise<InboxContext> {
  const today = indiaDate(c.var.deps.now());
  const [{ careHours }, cover] = await Promise.all([opsInputs(c), coverOn(c.env.DB, today)]);
  return { today, hours: careHours, cover };
}

/** Who acts, and when, as each change records it. */
export const changeOf = (c: Context<AppEnv>, conversationId: string) => ({
  conversationId,
  actor: actorOf(c),
  requestId: c.var.requestId,
  now: c.var.deps.now(),
});

/** The thread as it now stands; null for one we do not have. */
export const threadNow = async (c: Context<AppEnv>, id: string): Promise<Thread | null> =>
  conversationThread(c.env.DB, c.env.BACKUPS, id, {
    ...(await inboxContext(c)),
    now: c.var.deps.now(),
    lapseDays: (await opsInputs(c)).taskLapseDays,
  });
