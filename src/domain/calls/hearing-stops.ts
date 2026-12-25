// No call is placed that nobody would hear a wish not to be called on. What a call is read for is kept at the provider
// (docs/decisions/0457-an-agent-for-each-kind-of-call.md), where anybody with our account can take it out between two of
// the daily looks (./checking-agents.ts), so it is asked for as calls are about to go.

import type { CallBudget } from "../../lib/call-budget.ts";
import type { Logger } from "../../log.ts";
import type { CallingProvider, StopHeard } from "../../providers/calling/index.ts";
import { agentMissing } from "./call-agents.ts";
import type { DueCall } from "./calls.ts";

interface Asking {
  readonly db: D1Database;
  readonly provider: CallingProvider;
  readonly budget: CallBudget;
  readonly log: Logger;
}

/**
 * Those of the calls due that a wish would be heard on, one outside call for each of their kinds. The rest stay due: one
 * of an agent that would not hear it waits for the daily look, as where the provider no longer has the agent, and one
 * whose provider did not say for the next minute. One of no kind goes by no agent of ours.
 */
export async function heardCalls(
  { db, provider, budget, log }: Asking,
  due: readonly DueCall[],
): Promise<{ readonly calls: readonly DueCall[]; readonly isKeyRefused: boolean }> {
  const kinds = [...new Set(due.flatMap(({ kind }) => (kind === null ? [] : [kind])))];
  const heard = new Map<string, StopHeard["state"]>();
  for (const kind of kinds) {
    const answer: StopHeard = budget.spend(1) ? await provider.hearsStop(kind) : { state: "not_known" };
    heard.set(kind, answer.state);
    if (answer.state === "yes") continue;
    log.warn("call_stop_not_heard", { kind, state: answer.state });
    if (answer.state === "no") await agentMissing(db, provider.name, answer.agent).run();
  }
  return {
    calls: due.filter(({ kind }) => kind === null || heard.get(kind) === "yes"),
    isKeyRefused: [...heard.values()].includes("key_refused"),
  };
}
