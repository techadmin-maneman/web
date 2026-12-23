// The last moment a call may be placed (docs/decisions/0441-calls-in-the-flows.md): one made ahead of a visit is never
// made on the visit's day, nor after the visit.

import { addDays, indiaDate, indiaInstant } from "../lib/india-time.ts";
import { cameAt, type ValueOf } from "./flow-times.ts";
import { isWait, type Action, type RunNow, type Wait } from "./flow-walk.ts";
import { followsOf, type FlowDefinition } from "./flows.ts";

type Steps = Pick<FlowDefinition, "steps">;

const isForMoment = ({ until }: Wait): boolean =>
  !("events" in until) && typeof ("before" in until ? until.before : until.after) === "string";

/** The waits before a named moment that lead to a step, past no other moment's. */
function waitsAhead({ steps }: Steps, id: string): Wait[] {
  const byId = new Map(steps.map((step) => [step.id, step]));
  return steps.filter(isWait).filter((wait) => {
    if (!("before" in wait.until) || typeof wait.until.before !== "string") return false;
    const reached = new Set([wait.next]);
    for (const each of reached) {
      const step = byId.get(each);
      if (step === undefined || (isWait(step) && isForMoment(step))) continue;
      for (const next of followsOf(step)) reached.add(next);
    }
    return reached.has(id);
  });
}

/**
 * The last moment a step with hours of its own may reach them: the end of those the day before what it is ahead of, where
 * its wait's time came on an earlier day, else what it is ahead of. Null for a step ahead of nothing.
 */
export function placeBy(
  flow: Steps,
  { id, hours }: Pick<Action, "id" | "hours">,
  moments: RunNow["moments"],
  valueOf: ValueOf,
): Date | null {
  if (hours === undefined) return null;
  const last = waitsAhead(flow, id).flatMap((wait) => {
    const moment = "before" in wait.until && typeof wait.until.before === "string" && moments[wait.until.before];
    const came = moment instanceof Date ? cameAt(wait, moment, valueOf) : null;
    if (!(moment instanceof Date) || came === null) return [];
    if (indiaDate(came) >= indiaDate(moment)) return came < moment ? [moment] : [];
    return [indiaInstant(addDays(indiaDate(moment), -1), `${String(hours.to).padStart(2, "0")}:00`)];
  });
  return last.toSorted((a, b) => a.getTime() - b.getTime())[0] ?? null;
}
