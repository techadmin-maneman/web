// What Settings says of the calls made to us (../call-rules/CallRules.tsx).

import type { CallRuleRefusal } from "@rules/policy/call-rules.ts";
import { callSaid } from "./call-said.ts";
import { changed, FAILED, NOT_PERMITTED, OFFLINE, UNCONFIRMED } from "./common.ts";
import { settings } from "./settings.ts";

const { errors } = callSaid;
const NO_BRACES = "Leave out anything in braces.";

export const callRules = {
  title: "Calls to us",
  names: settings.callRules,
  hours: "Care’s hours",
  notSet: "Not set",
  /** What does not work while a number is empty. */
  without: {
    care_number: "No number for Care, so nobody can be passed to them. Each one who asks becomes a task.",
    line_number: "No number for the assistant, so it can’t answer calls to us.",
  },
  ours: {
    care_number: "That is one of our own numbers, which leads back to the assistant. Give another.",
    line_number: "We use that number already. Give another.",
  },
  why: {
    number: "Give a 10-digit number.",
    says_name: NO_BRACES,
    holes: NO_BRACES,
    empty: errors.empty,
    price: errors.price,
    visits: errors.visits,
    placeholder: errors.placeholder,
    length: errors.length,
    hair_system: errors.hair_system,
    link: errors.link,
    language: errors.language,
    // A message's alone, which no words said on a call are refused for.
    first_line: FAILED,
    starts_on_detail: FAILED,
    ends_on_detail: FAILED,
  } satisfies Record<Exclude<CallRuleRefusal, "our_number">, string>,
  errors: {
    superseded: changed("Someone changed this first."),
    not_permitted: NOT_PERMITTED,
    offline: OFFLINE,
    unconfirmed: UNCONFIRMED,
    unknown: FAILED,
  },
};
