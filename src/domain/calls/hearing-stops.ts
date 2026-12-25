// No call is placed that nobody would hear a wish not to be called on. What a call is read for is kept at the provider
// (docs/decisions/0457-an-agent-for-each-kind-of-call.md), where anybody with our account can take it out between two of
// the daily looks (./checking-agents.ts), so it is asked for as calls are about to go.

import type { CallBudget } from "../../lib/call-budget.ts";
import type { Logger } from "../../log.ts";
import type { CallingProvider, StopHeard } from "../../providers/calling/index.ts";
import { stopHeard, stopNotHeard } from "./call-agents.ts";

interface Asking {
  readonly db: D1Database;
  readonly provider: CallingProvider;
  readonly budget: CallBudget;
  readonly now: Date;
  readonly log: Logger;
}

/**
 * Those of the kinds with a call due that a wish would be heard on, by one outside call each, side by side. The calls of
 * the rest stay due: of an agent that would not hear it, until it would, which the daily look sees to, and of one whose
 * provider did not say, until it does. Each is asked of again the next minute.
 */
export async function kindsHeard(
  { db, provider, budget, now, log }: Asking,
  kinds: readonly string[],
): Promise<{ readonly kinds: readonly string[]; readonly isKeyRefused: boolean }> {
  const asked = await Promise.all(
    kinds.map(async (kind) => {
      const answer: StopHeard = budget.spend(1) ? await provider.hearsStop(kind) : { state: "not_known" };
      if (answer.state !== "yes") log.warn("call_stop_not_heard", { kind, state: answer.state });
      if (answer.state === "no") await stopNotHeard(db, provider.name, answer.agent, now).run();
      if (answer.state === "yes") await stopHeard(db, provider.name, kind).run();
      return { kind, state: answer.state };
    }),
  );
  return {
    kinds: asked.flatMap(({ kind, state }) => (state === "yes" ? [kind] : [])),
    isKeyRefused: asked.some(({ state }) => state === "key_refused"),
  };
}
