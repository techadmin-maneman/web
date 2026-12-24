// What a wait's time of day asks of the message after it (docs/decisions/0448-messages-and-calls-added-to-a-flow.md): one
// that goes at once goes as that time comes. Where the time had passed as the wait was reached, as for a visit booked or
// brought forward late in the evening, it goes at once by day alone, and at night as the day's hours open.

import { indiaTime } from "../lib/india-time.ts";
import { inDaytime } from "./flow-daytime.ts";
import { waitsBefore } from "./flow-place.ts";
import { cameAt, hadCome } from "./flow-times.ts";
import { momentOf, type Action, type Clock, type RunNow, type Wait, type Walkable } from "./flow-walk.ts";
import { reachedFrom, type FlowStep } from "./flows.ts";

/** The longest between two looks at one flow (src/scheduled/nudge-jobs.ts), so a time that came as it should is no older. */
const BETWEEN_LOOKS_MS = 3_600_000;

const hasTime = ({ until }: Wait): boolean => !("events" in until) && "days" in until.by && until.at !== undefined;

/** Whether a wait's time had passed as it was reached: before what the flow is about was there, or a step before it was done. */
function hadPassed({ steps }: Walkable, wait: Wait, run: RunNow, at: Clock): boolean {
  const moment = momentOf(wait, run);
  const came = moment === null ? null : cameAt(wait, moment, at.valueOf);
  if (moment === null || came === null) return false;
  if (at.now.getTime() - came.getTime() > BETWEEN_LOOKS_MS) return true;
  if (run.since !== null && hadCome(wait, moment, run.since, at.valueOf)) return true;
  const byId = new Map((steps as readonly FlowStep[]).map((step) => [step.id, step]));
  return [...run.done].some((settled) => settled[1].at > came && reachedFrom(byId, settled[0]).has(wait.id));
}

/**
 * Whether a message open now is kept until the day's hours. Where several waits lead at once to it, by any of them, as
 * which one the run passed is not kept.
 */
export function isKeptForDay(
  flow: Walkable,
  { step, after }: { readonly step: Action; readonly after: string },
  run: RunNow,
  at: Clock,
): boolean {
  const time = indiaTime(at.now);
  if (step.kind !== "message" || step.goes !== "any_time" || inDaytime(time) === time) return false;
  // One a call's result led to goes by that, whatever wait was before the call.
  if (!flow.steps.some(({ id, kind }) => id === after && kind === "wait")) return false;
  return waitsBefore(flow, step.id).some((wait) => hasTime(wait) && hadPassed(flow, wait, run, at));
}
