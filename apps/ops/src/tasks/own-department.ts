// The department a person's own work is in, as a task they write is first offered to: where their role reaches
// highest among each department's areas (DEPARTMENT_AREAS), the first of the departments in their order where two
// reach as high. A Care agent's is Customer Care, though the role also reads Dispatch.

import { DEPARTMENTS, LEVELS, type Department } from "@rules/policy/access.ts";
import { DEPARTMENT_AREAS } from "@rules/policy/decide.ts";
import type { RoleLevels } from "@rules/policy/roles.ts";

/** How high a role reaches in a department's areas: its highest level there; -1 for none. */
function reachIn(levels: RoleLevels, department: Department): number {
  const reached = DEPARTMENT_AREAS[department].map((area) => {
    const level = levels[area];
    return level === undefined ? -1 : LEVELS.indexOf(level);
  });
  return Math.max(-1, ...reached);
}

/** The department a role works in most; Operations for none. */
export function ownDepartment(levels: RoleLevels | undefined): Department {
  if (levels === undefined) return "operations";
  let best: Department = "operations";
  let highest = -1;
  for (const department of DEPARTMENTS) {
    const reach = reachIn(levels, department);
    if (reach > highest) {
      best = department;
      highest = reach;
    }
  }
  return best;
}
