// What someone is called wherever the console names them: their name, or, for one who wrote to us and has given none
// (docs/decisions/0396-whoever-writes-is-a-lead.md), their number; neither once that number is someone else's.

import { hasName } from "@rules/lib/person-name.ts";
import { NO_NAME_OR_NUMBER } from "../content/common.ts";
import { phoneWords } from "./phone.ts";

export function calledOf(name: string, mobile: string | null): string {
  if (hasName(name)) return name;
  return mobile === null ? NO_NAME_OR_NUMBER : phoneWords(mobile);
}
