// When a message that goes at once is kept from the night (docs/decisions/0448-messages-and-calls-added-to-a-flow.md):
// where a call that rang nobody led to it, as one may be let go at any hour. It goes then as the day's hours open.

import { addDays, indiaDate, indiaTime } from "../lib/india-time.ts";
import { inDaytime } from "./flow-daytime.ts";
import { lastCall } from "./flow-place.ts";
import { NOTHING_CAME, type Action, type Clock, type RunNow, type Settled, type Walkable } from "./flow-walk.ts";

/** Whether a call was over with nobody rung: never placed, or its time gone by. One nobody took rang them. */
const rangNobody = ({ result, ranOut = false }: Settled): boolean =>
  result === NOTHING_CAME || result === "failed" || (result === "no_answer" && ranOut);

/**
 * Whether a message open now is kept until the day's hours. Never where those open on the day of the visit it is ahead of
 * or later: what comes after it would be lost, and words for the day before would come on the day.
 */
export function isKeptForDay(flow: Walkable, step: Action, run: RunNow, { now }: Clock): boolean {
  const time = indiaTime(now);
  const opens = inDaytime(time);
  if (step.kind !== "message" || step.goes !== "any_time" || opens === time) return false;
  const call = lastCall(flow, step.id, run);
  if (call === undefined || !rangNobody(call)) return false;
  const { visit } = run.moments;
  const opensOn = addDays(indiaDate(now), opens > time ? 0 : 1);
  return visit === undefined || visit <= now || opensOn < indiaDate(visit);
}
