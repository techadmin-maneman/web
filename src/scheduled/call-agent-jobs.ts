// The cron's part in the agents of the kinds of call (docs/decisions/0457-an-agent-for-each-kind-of-call.md): every few
// minutes one is brought in step, and once a day all are looked at. Both run while calls are off, and place none.

import { ALERT_WORDS } from "../config/alert-words.ts";
import { callRules } from "../domain/calls/call-rules.ts";
import { checkAgents } from "../domain/calls/checking-agents.ts";
import { followTries } from "../domain/calls/ending-tries.ts";
import { keepAgents, TOLD_AFTER_MS, type Keeping } from "../domain/calls/keeping-agents.ts";
import { keepLine } from "../domain/calls/our-line.ts";
import { createCallBudget, type CallBudget } from "../lib/call-budget.ts";
import type { CronContext, CronJob } from "./cron.ts";
import { STILL_RUNNING } from "./schedule.ts";

/** Enough to make one agent whole; the rest of the run's outside calls are for the jobs that share its minute. */
const CALLS_AT_MOST = 25;

/** The run's budget, of which these jobs take no more than their part. */
function partOf(budget: CallBudget): CallBudget {
  const own = createCallBudget(CALLS_AT_MOST);
  return {
    spend: (wanted) => (own.left() < wanted ? own.spend(wanted) : budget.spend(wanted) && own.spend(wanted)),
    left: () => Math.min(own.left(), budget.left()),
    ranOut: () => own.ranOut() || budget.ranOut(),
  };
}

const keepingOf = ({ env, deps, log, budget }: CronContext): Keeping | null =>
  deps.callAgents === null
    ? null
    : {
        db: env.DB,
        keeper: deps.callAgents,
        budget: partOf(budget),
        now: deps.now(),
        log,
      };

const tellOfKey = ({ deps }: CronContext) =>
  deps.alertOnce({ key: "call_agents_key", message: ALERT_WORDS.call_agents_key() });
const tellOfNoAnswer = ({ deps }: CronContext) =>
  deps.alertOnce({ key: "call_agents_unreachable", message: ALERT_WORDS.call_agents_unreachable() });

/** Has the number ops set answered while calls are on, and by nobody while they are off. Told without the number. */
async function keepOurLine({ deps, log }: CronContext, { db, keeper, budget }: Keeping): Promise<void> {
  const wanted = deps.calling === null ? null : (await callRules(db)).line_number;
  const kept = await keepLine({ db, keeper, budget, wanted });
  if (kept === "answers" || kept === "nobody") await deps.resolveAlert("call_line", "call_line_held");
  if (kept === "held") await deps.resolveAlert("call_line");
  if (kept === "held") await deps.alertOnce({ key: "call_line_held", message: ALERT_WORDS.call_line_held() });
  if (kept === "later") log.warn("call_line_not_kept");
  if (kept === "missing" || kept === "taken" || kept === "refused")
    await deps.alertOnce({ key: "call_line", message: ALERT_WORDS.call_line({ why: kept }) });
}

/** One agent brought in step, and then the number of the one that answers our line, whatever became of the first. */
async function callAgentsJob(context: CronContext): Promise<void> {
  const keeping = keepingOf(context);
  if (keeping === null) return;
  try {
    await keepOne(context, keeping);
  } finally {
    await keepOurLine(context, keeping);
  }
}

/** Told by the kind's ID: its name is what staff typed, and an alert goes outside. */
async function keepOne(context: CronContext, keeping: Keeping): Promise<void> {
  const kept = await keepAgents(keeping);
  if (kept === null) return;
  const { deps } = context;
  const { kind, state, since, isAnswered, waits } = kept;
  const key = `call_agent_not_updated:${kind}`;
  if (state === "in_step")
    await deps.resolveAlert(key, ...(isAnswered ? ["call_agents_unreachable", "call_agents_key"] : []));
  if (state === "key_refused") await tellOfKey(context);
  if (state === "refused" || state === "too_long")
    await deps.alertOnce({ key, message: ALERT_WORDS.call_agent_not_updated({ kind, why: state, waits }) });
  if (state === "gone")
    await deps.alertOnce({
      key: `call_agent_found:${kind}`,
      message: ALERT_WORDS.call_agent_found({ kind, found: "gone" }),
    });
  if (state === "unreachable" && since !== null && keeping.now.getTime() - Date.parse(since) >= TOLD_AFTER_MS)
    await tellOfNoAnswer(context);
}

/** One not finished stays due, and is told of once it has been for an hour. */
async function callAgentsCheckJob(context: CronContext): Promise<unknown> {
  const keeping = keepingOf(context);
  if (keeping === null) return undefined;
  const { deps, log, slot } = context;
  const { found, left } = await checkAgents(keeping, slot?.start);
  for (const { kind, found: what } of found)
    await deps.alertOnce(
      what === "refused"
        ? { key: `call_agent_look_refused:${kind}`, message: ALERT_WORDS.call_agent_look_refused({ kind }) }
        : { key: `call_agent_found:${kind}`, message: ALERT_WORDS.call_agent_found({ kind, found: what }) },
    );
  if (left === null) {
    await deps.resolveAlert("call_agents_unreachable", "call_agents_key");
    return undefined;
  }
  log.warn("call_agents_check_unfinished", { left });
  if (left === "key_refused") await tellOfKey(context);
  const isLate = slot !== undefined && keeping.now.getTime() - slot.start.getTime() >= TOLD_AFTER_MS;
  if (left === "unreachable" && isLate) await tellOfNoAnswer(context);
  return STILL_RUNNING;
}

/** What the test calls of the kinds came to; one is given up in its time while calls are off too. */
const callTriesJob = ({ env, deps, log, budget }: CronContext): Promise<void> =>
  followTries({ db: env.DB, provider: deps.calling, budget: partOf(budget), now: deps.now(), log });

export const CALL_AGENT_JOBS: readonly CronJob[] = [
  { name: "call_tries", needs: "nothing", every: 1, at: 0, run: callTriesJob },
  { name: "call_agents", needs: "nothing", every: 5, at: 3, run: callAgentsJob },
  { name: "call_agents_check", needs: "nothing", every: 60, at: 52, slot: { hour: 5 }, run: callAgentsCheckJob },
];
