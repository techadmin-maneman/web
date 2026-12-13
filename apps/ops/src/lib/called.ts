// What someone is called wherever the console names them: their name, or, for one who wrote to us and has given none
// (docs/decisions/0396-whoever-writes-is-a-lead.md), their number.

import { hasName } from "@rules/lib/person-name.ts";
import { phoneWords } from "./phone.ts";

export const calledOf = (name: string, mobile: string): string => (hasName(name) ? name : phoneWords(mobile));
