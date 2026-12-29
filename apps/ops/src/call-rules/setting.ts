// A rule for the calls made to us as it is set: what is typed is looked at first, and one that somebody else set
// meanwhile, or that nobody answered, is told from the rules read again.

import { errorText } from "@maneman/web-kit/refusal";
import { callRuleKept, type CallRuleKey } from "@rules/policy/call-rules.ts";
import { callRules as copy } from "../content/call-rules.ts";
import { asUnconfirmed, mayBeIn } from "../lib/may-be-in.ts";
import { callRulesApi, type Rules } from "./call-rules-api.ts";

const isNumber = (key: CallRuleKey) => key === "care_number" || key === "line_number";

interface Change {
  readonly key: CallRuleKey;
  readonly typed: string;
  /** What the rule is taken to be: where it is not so any more, nothing is set. */
  readonly was: string | null;
}

/**
 * Null once the rule is as it was typed, or the words of why it is not; `onRead` takes the rules as they then stand. It is
 * sent though it is as last read: after an answer that was lost, that need not be what is kept.
 */
export async function setRule({ key, typed, was }: Change, onRead: (rules: Rules) => void): Promise<string | null> {
  // Which numbers are ours is the API's to say.
  const kept = callRuleKept(key, typed, () => false);
  if (kept.why !== null) return kept.why === "our_number" ? copy.errors.unknown : copy.why[kept.why];
  const answer = await callRulesApi.set(key, kept.value ?? "", was);
  if (answer.ok) {
    onRead(answer.body);
    return null;
  }
  const words = errorText(
    { ...copy.errors, ...copy.why, ...(isNumber(key) && { our_number: copy.ours[key] }) },
    asUnconfirmed(answer),
  );
  if (answer.code !== "superseded" && answer.code !== "not_permitted" && !mayBeIn(answer.code)) return words;
  const again = await callRulesApi.rules();
  if (!again.ok) return words;
  callRulesApi.letGo(key);
  onRead(again.body);
  return again.body.rules[key] === kept.value ? null : words;
}

/** Puts back what a rule was before it was saved, only while the rule is still what was then saved. */
export const putBackRule = (
  { key, saved, was }: { readonly key: CallRuleKey; readonly saved: string; readonly was: string },
  onRead: (rules: Rules) => void,
): Promise<string | null> => setRule({ key, typed: was, was: callRuleKept(key, saved, () => false).value }, onRead);
