// The rules for the calls made to us, as Settings shows them (docs/decisions/0472-the-main-line-answered.md), with a fake that keeps
// what is set. Every number and word is made up.

import type { Page } from "@playwright/test";
import { CALL_RULES, LONGEST_AWAY } from "../../../src/policy/call-rules.ts";
import { answer, fails, json, type Answer, type Answers, type OpsReply } from "../answer.ts";

type Rules = OpsReply<"/api/call-rules">;
type Rule = keyof Rules["rules"];

export const CARE = "+919810000081";
export const LINE = "+919810000082";
/** A number of ours that a caller is never passed to. */
export const OURS = "+919810000083";

/** As long as each language's words may be. */
const filled = (words: string) => words.repeat(LONGEST_AWAY).slice(0, LONGEST_AWAY).trim();
export const LONGEST: Partial<Rules["rules"]> = {
  away_en: filled("Care are away now and will call you back. "),
  away_hi: filled("Care team अभी नहीं है। "),
};

/** The rules as the API keeps them, each write read again after it. */
export function keptRules(over: Partial<Rules["rules"]> = {}, mine = true) {
  let now: Rules = {
    rules: { ...CALL_RULES, care_number: CARE, line_number: LINE, ...over },
    care_hours: { opens: 540, closes: 1260 },
    mine,
  };
  const put = (rule: Rule, value: string) => {
    now = { ...now, rules: { ...now.rules, [rule]: value === "" ? null : value } };
  };
  const read: Answer = (route) => json(now)(route);
  const answers: Answers = {
    "GET /api/call-rules": read,
    "PATCH /api/call-rules/{rule}": (route) => {
      const rule = new URL(route.request().url()).pathname.split("/").at(-1) as Rule;
      const { value, was } = route.request().postDataJSON() as { value: string; was: string | null };
      if (value === OURS) return fails(400, "invalid_request", ["value.our_number"])(route);
      if (was !== now.rules[rule]) return fails(409, "superseded")(route);
      put(rule, value);
      return json(now)(route);
    },
  };
  return {
    answers,
    read,
    /** Somebody else sets a rule, while it is open. */
    setBySomeoneElse: put,
  };
}

export async function openCallRules(page: Page, kept = keptRules(), more: Answers = {}) {
  await answer(page, { ...kept.answers, ...more });
  await page.goto("/settings/call-rules");
  return kept;
}
