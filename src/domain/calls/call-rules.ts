// The rules ops set for the calls made to us (src/policy/call-rules.ts), each a row of its own; one with none is as it
// comes.

import type { Rows } from "../../lib/rows.ts";
import { CALL_RULE_KEYS, CALL_RULES, type CallRuleKey, type CallRules } from "../../policy/call-rules.ts";

export async function callRules(db: D1Database): Promise<CallRules> {
  const { results } = await db
    .prepare("SELECT key, value FROM call_rules")
    .all<Pick<Rows["call_rules"], "key" | "value">>();
  const set = new Map(results.map(({ key, value }) => [key, value]));
  const valueOf = (key: CallRuleKey) => set.get(key) ?? CALL_RULES[key];
  return { ...CALL_RULES, ...Object.fromEntries(CALL_RULE_KEYS.map((key) => [key, valueOf(key)])) };
}
