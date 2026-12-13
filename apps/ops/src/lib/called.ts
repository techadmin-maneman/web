// What someone is called wherever the console names them: their name, or, for one who wrote to us and has given none
// (docs/decisions/0396-whoever-writes-is-a-lead.md), their number; neither once that number is someone else's.

import { hasName } from "@rules/lib/person-name.ts";
import { NO_NAME_OR_NUMBER, NO_NUMBER } from "../content/common.ts";
import { phoneWords } from "./phone.ts";

export function calledOf(name: string, mobile: string | null): string {
  if (hasName(name)) return name;
  const number = mobile === null ? NO_NUMBER : phoneWords(mobile);
  return number === NO_NUMBER ? NO_NAME_OR_NUMBER : number;
}

/** What the initials beside them are drawn from, given what they are called: nothing of a name for one with neither. */
export const markOf = (called: string): string => (called === NO_NAME_OR_NUMBER ? "" : called);
