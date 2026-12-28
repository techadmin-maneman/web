// The number the assistant answers (docs/decisions/0472-the-main-line-answered.md), as ops set it: linked at the
// provider to the agent that answers our line, and to no agent once it is changed, emptied or calls are switched off. What
// is linked is read from the provider each time, so a link whose answer was lost is put right by the next look.

import { ANSWERS_OUR_LINE } from "../../policy/call-kinds.ts";
import type { AgentKeeper, Answered, LineNumber } from "../../providers/calling/agents.ts";
import type { CallBudget } from "../../lib/call-budget.ts";

/**
 * `missing` where the account has no such number, `taken` where an agent not ours answers it, which is never taken from
 * it, `refused` where it would not be linked, and `held` where our agent still answers one the provider would not let go.
 */
export type LineKept = "answers" | "nobody" | "missing" | "taken" | "refused" | "held" | "later";

export interface Line {
  readonly db: D1Database;
  readonly keeper: AgentKeeper;
  readonly budget: CallBudget;
  /** The number to answer; null for none. */
  readonly wanted: string | null;
}

class NotNow extends Error {
  readonly state: LineKept;
  constructor(state: LineKept) {
    super(state);
    this.state = state;
  }
}

/** One outside call, for its value; null where what it is of is gone. `ifRefused` is what its refusal comes to. */
async function ask<Value>({ budget }: Line, call: () => Promise<Answered<Value>>, ifRefused: LineKept = "later") {
  if (!budget.spend(1)) throw new NotNow("later");
  const answered = await call();
  if (answered.state === "done") return { value: answered.value };
  if (answered.state === "gone") return null;
  throw new NotNow(answered.state === "refused" ? ifRefused : "later");
}

async function keep(line: Line, agent: string): Promise<LineKept> {
  const { keeper, wanted } = line;
  const numbers = async () => (await ask(line, () => keeper.numbers()))?.value ?? [];
  let all = await numbers();
  const isOurs = (number: LineNumber) => number.agent !== null && keeper.isSame(number.agent, agent);
  const number = all.find((each) => each.number === wanted);
  if (wanted !== null && (number === undefined || !isOurs(number))) {
    if (number === undefined) return "missing";
    const { agent: other } = number;
    // One deleted, as our own before it was made again, answers nobody.
    if (other !== null && (await ask(line, () => keeper.isThere(other))) !== null) return "taken";
    if ((await ask(line, () => keeper.link(agent, number), "refused")) === null) return "later";
    all = await numbers(); // The provider may have let go of the one before by itself.
  }
  // Only now is the number before let go: one mistyped, taken or refused leaves it answered.
  const old = all.filter((each) => isOurs(each) && each.number !== wanted);
  for (const each of old) await ask(line, () => keeper.unlink(each), "held");
  return wanted === null ? "nobody" : "answers";
}

/** Has the number answered by our agent, and no other of ours. Null where the kind has no agent that is live. */
export async function keepLine(line: Line): Promise<LineKept | null> {
  const agent = await line.db
    .prepare("SELECT agent_id FROM call_agents WHERE provider = ?1 AND kind_id = ?2 AND live_version IS NOT NULL")
    .bind(line.keeper.name, ANSWERS_OUR_LINE)
    .first<string | null>("agent_id");
  if (agent === null) return null;
  try {
    return await keep(line, agent);
  } catch (error) {
    if (error instanceof NotNow) return error.state;
    throw error;
  }
}
