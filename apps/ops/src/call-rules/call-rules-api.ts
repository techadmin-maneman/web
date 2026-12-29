// What is set for the calls made to us, over the console's API (src/routes/ops/call-rules.ts).

import { urlOf } from "@maneman/web-kit/api";
import type { CallRuleKey } from "@rules/policy/call-rules.ts";
import type { components } from "../api-schema.ts";
import { client } from "../api.ts";

export type Rules = components["schemas"]["CallRules"];

export const callRulesApi = {
  rules: () => client.get("/api/call-rules"),
  set: (rule: CallRuleKey, value: string, was: string | null) =>
    client.patch("/api/call-rules/{rule}", { path: { rule }, body: { value, was } }),
  /** Once a rule is seen as it stands, a change of it made again word for word is a new one. */
  letGo: (rule: CallRuleKey) => {
    client.letGo(urlOf("/api/call-rules/{rule}", { rule }, undefined));
  },
};
