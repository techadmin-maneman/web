// The rules ops set for the calls made to us (src/policy/call-rules.ts), each a row of its own; one with none is as it
// comes. They are set in ./setting-call-rules.ts, apart, as the jobs that read them set nothing.

import { z } from "zod";
import type { Rows } from "../../lib/rows.ts";
import { storedJson } from "../../lib/stored-json.ts";
import { ANSWERS_OUR_LINE } from "../../policy/call-kinds.ts";
import { CALL_RULE_KEYS, CALL_RULES, type CallRuleKey, type CallRules } from "../../policy/call-rules.ts";
import type { RulesToUs } from "../../policy/words-to-us.ts";

export async function callRules(db: D1Database): Promise<CallRules> {
  const { results } = await db
    .prepare("SELECT key, value FROM call_rules")
    .all<Pick<Rows["call_rules"], "key" | "value">>();
  const set = new Map(results.map(({ key, value }) => [key, value]));
  const valueOf = (key: CallRuleKey) => set.get(key) ?? CALL_RULES[key];
  return { ...CALL_RULES, ...Object.fromEntries(CALL_RULE_KEYS.map((key) => [key, valueOf(key)])) };
}

const Sent = z.object({ care_number: z.string().nullable(), away_en: z.string(), away_hi: z.string() });

/** The rules an agent was last sent, from its row; as they come where it has none. */
export const rulesSent = (kept: string | null): RulesToUs =>
  kept === null ? CALL_RULES : storedJson(Sent, kept, "call_agents.rules_sent");

/** Whether the agent that answers our line can pass a caller to Care: it has the number that is set now. */
export const canPassToCare = async (db: D1Database, provider: string): Promise<boolean> =>
  (await db
    .prepare(
      `SELECT 1 FROM call_agents a JOIN call_rules r ON r.key = 'care_number' AND r.value = a.rules_sent ->> '$.care_number'
       WHERE a.provider = ?1 AND a.kind_id = ?2`,
    )
    .bind(provider, ANSWERS_OUR_LINE)
    .first()) !== null;
