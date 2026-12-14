// A task of Growth's is about someone who may still be a lead, for whom Growth may do more than for a client
// (docs/decisions/0413-leads-for-growth.md): what is drawn beneath asks so. The API looks whether they still are.

import { TASK_AREAS } from "@rules/policy/areas.ts";
import type { ReactNode } from "react";
import type { TaskGroup } from "../api.ts";
import { OfALead } from "../lib/access.ts";

export const AboutALead = ({ group, children }: { group: TaskGroup["group"]; children: ReactNode }) => (
  <OfALead value={TASK_AREAS[group] === "growth"}>{children}</OfALead>
);
