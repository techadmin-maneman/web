// The last moment a call may be placed (docs/decisions/0441-calls-in-the-flows.md): one made ahead of a visit is never
// made on the visit's day, nor after the visit.

import { addDays, indiaDate, indiaInstant } from "../lib/india-time.ts";
import { cameAt, hadCome, type ValueOf } from "./flow-times.ts";
import { isWait, type Action, type RunNow, type Wait } from "./flow-walk.ts";
import { followsOf, type FlowDefinition } from "./flows.ts";

type Steps = Pick<FlowDefinition, "steps">;

/** A wait for a moment of its own, such as the visit's; one from when they started is not. */
function isForMoment({ until }: Wait): boolean {
  if ("events" in until) return false;
  const from = "before" in until ? until.before : until.after;
  return typeof from === "string" && from !== "trigger";
}

/** Whether a step leads to another past no wait for a moment of its own. */
function leadsTo({ steps }: Steps, from: string, id: string): boolean {
  const reached = new Set([from]);
  for (const each of reached) {
    const step = steps.find((one) => one.id === each);
    if (step === undefined || (isWait(step) && isForMoment(step))) continue;
    for (const next of followsOf(step)) reached.add(next);
  }
  return reached.has(id);
}

interface Ahead {
  /** The last moment it may reach them. */
  readonly by: Date;
  /** The time of the visit it is ahead of; null where that is no visit. */
  readonly visit: Date | null;
}

/**
 * What a step with hours of its own is ahead of, and its last moment: the end of those hours the day before, where its
 * wait's time came on an earlier day, else what it is ahead of itself, as it is for whoever came once that time had gone
 * by and went the wait's other way. Null for a step ahead of nothing.
 */
export function aheadOf(
  flow: Steps,
  { id, hours }: Pick<Action, "id" | "hours">,
  { moments, since }: Pick<RunNow, "moments" | "since">,
  valueOf: ValueOf,
): Ahead | null {
  if (hours === undefined) return null;
  const ahead = flow.steps.filter(isWait).flatMap((wait): Ahead[] => {
    if (!("before" in wait.until) || typeof wait.until.before !== "string") return [];
    const { before, if_past: past } = wait.until;
    const moment = moments[before];
    const came = moment === undefined ? null : cameAt(wait, moment, valueOf);
    if (moment === undefined || came === null) return [];
    const wentPast = past !== undefined && since !== null && hadCome(wait, moment, since, valueOf);
    if (!leadsTo(flow, wentPast ? past : wait.next, id)) return [];
    const visit = before === "visit" ? moment : null;
    if (wentPast || indiaDate(came) >= indiaDate(moment)) return came < moment ? [{ by: moment, visit }] : [];
    const dayBefore = addDays(indiaDate(moment), -1);
    return [{ by: indiaInstant(dayBefore, `${String(hours.to).padStart(2, "0")}:00`), visit }];
  });
  return ahead.toSorted((a, b) => a.by.getTime() - b.by.getTime())[0] ?? null;
}
