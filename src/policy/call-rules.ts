// What ops set for the calls made to us (docs/decisions/0471-what-a-call-to-us-comes-to.md): whom a caller is passed to, the
// number the assistant answers, and what it says while Care are away. A number is empty until it is filled.

import { toE164 } from "../lib/mobile.ts";
import { FIRST_NAME, scriptRefusal, type Refusal } from "./call-words.ts";

export const CALL_RULE_KEYS = ["care_number", "line_number", "away_en", "away_hi"] as const;
export type CallRuleKey = (typeof CALL_RULE_KEYS)[number];

export interface CallRules {
  /** Null until it is set: nobody can be passed to Care. */
  readonly care_number: string | null;
  /** Null until it is set: the assistant answers no call. */
  readonly line_number: string | null;
  readonly away_en: string;
  readonly away_hi: string;
}
export const CALL_RULES: CallRules = {
  care_number: null,
  line_number: null,
  away_en: "Care are away now. I’ll ask them to call you as soon as they’re back.",
  away_hi: "Care team अभी नहीं है। उनके आते ही आपको call करने को कहती हूँ।",
};

/** The longest the words may be, in characters. */
export const LONGEST_AWAY = 300;

export type CallRuleRefusal = Refusal | "language" | "number" | "our_number" | "says_name";
export type CallRuleKept =
  { readonly value: string | null; readonly why: null } | { readonly value: null; readonly why: CallRuleRefusal };

/**
 * What is kept of a rule as it is given: a number whole, null where it is emptied, or words. `isOurs` says which numbers a
 * caller cannot be passed to, as each would lead back to the assistant, and which it cannot answer, as somebody else does.
 */
export function callRuleKept(key: CallRuleKey, given: string, isOurs: (number: string) => boolean): CallRuleKept {
  const said = given.trim();
  if (key === "care_number" || key === "line_number") {
    if (said === "") return { value: null, why: null };
    // Either may be a landline.
    const whole = said.replace(/[\s()-]/g, "");
    const landline = /^\+91\d{10}$/.test(whole) ? whole : null;
    const number = toE164(whole) ?? landline;
    if (number === null) return { value: null, why: "number" };
    return isOurs(number) ? { value: null, why: "our_number" } : { value: number, why: null };
  }
  if (said.includes(FIRST_NAME)) return { value: null, why: "says_name" };
  const why = scriptRefusal(said, key === "away_hi" ? "hi" : "en", LONGEST_AWAY);
  return why === null ? { value: said, why } : { value: null, why };
}
