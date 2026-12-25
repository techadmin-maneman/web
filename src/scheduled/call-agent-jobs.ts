// The cron's part in the agents of the kinds of call (docs/decisions/0457-an-agent-for-each-kind-of-call.md): every few
// minutes one is brought in step, and once a day all are looked at. Both run while calls are off, and place none.

import { ALERT_WORDS } from "../config/alert-words.ts";
import { checkAgents } from "../domain/calls/checking-agents.ts";
import { keepAgents, TOLD_AFTER_MS, type Keeping } from "../domain/calls/keeping-agents.ts";
import type { CronContext, CronJob } from "./cron.ts";

const keepingOf = ({ env, deps, log, budget }: CronContext): Keeping | null =>
  deps.callAgents === null ? null : { db: env.DB, keeper: deps.callAgents, budget, now: deps.now(), log };

/** Told by the kind's ID: its name is what staff typed, and an alert goes outside. */
async function callAgentsJob(context: CronContext): Promise<void> {
  const keeping = keepingOf(context);
  const kept = keeping === null ? null : await keepAgents(keeping);
  if (keeping === null || kept === null) return;
  const { deps } = context;
  const { kind, state, since } = kept;
  const key = `call_agent_not_updated:${kind}`;
  if (state === "in_step") await deps.resolveAlert(key, "call_agents_unreachable");
  if (state === "refused" || state === "too_long")
    await deps.alertOnce({ key, message: ALERT_WORDS.call_agent_not_updated({ kind, why: state }) });
  if (state === "gone")
    await deps.alertOnce({
      key: `call_agent_found:${kind}`,
      message: ALERT_WORDS.call_agent_found({ kind, found: "gone" }),
    });
  if (state === "unreachable" && since !== null && keeping.now.getTime() - Date.parse(since) >= TOLD_AFTER_MS)
    await deps.alertOnce({ key: "call_agents_unreachable", message: ALERT_WORDS.call_agents_unreachable() });
}

async function callAgentsCheckJob(context: CronContext): Promise<void> {
  const keeping = keepingOf(context);
  if (keeping === null) return;
  for (const { kind, found } of await checkAgents(keeping))
    await context.deps.alertOnce({
      key: `call_agent_found:${kind}`,
      message: ALERT_WORDS.call_agent_found({ kind, found }),
    });
}

export const CALL_AGENT_JOBS: readonly CronJob[] = [
  { name: "call_agents", needs: "nothing", every: 5, at: 2, run: callAgentsJob },
  { name: "call_agents_check", needs: "nothing", every: 60, at: 52, slot: { hour: 5 }, run: callAgentsCheckJob },
];
