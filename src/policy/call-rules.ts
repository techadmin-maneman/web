// What ops set for the calls made to us (docs/decisions/0471-what-a-call-to-us-comes-to.md): whom a caller is passed to, the
// number the assistant answers, and what it says while Care are away. A number is empty until it is filled.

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
