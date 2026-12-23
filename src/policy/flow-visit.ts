// Whether a message ops wrote about a visit is still true as it is sent, which may be long after its step was reached, as
// when WhatsApp was down. Nothing reads its words, so it is held to the visit and to when its step says it goes.

import { indiaDate } from "../lib/india-time.ts";
import { cameIfBefore, type ValueOf } from "./flow-times.ts";
import { actionsAfter, isWait, type Walkable } from "./flow-walk.ts";
import type { FlowEvent } from "./flow-words.ts";

/** What starts a flow while its visit is still to come. */
const AHEAD_OF_IT: ReadonlySet<FlowEvent> = new Set<FlowEvent>(["visit_booked", "visit_moved", "move_proposed"]);

/** The step a message is of, in the version its run is on. */
interface Told {
  readonly event: FlowEvent;
  readonly steps: Walkable["steps"];
  readonly step: string;
  readonly writtenAt: Date;
}

interface VisitNow {
  readonly start: Date;
  /** Its start as the message was written. */
  readonly startThen: Date;
  /** Whether its technician has yet to begin it. */
  readonly isBooked: boolean;
}

/**
 * Why a message is no longer sent for its visit; null while it still is. One written ahead of the visit goes only ahead
 * of it, once its step's time has come for the visit as it now stands, and on the day it was due where its step says so.
 * One that follows the visit goes however late.
 */
export function visitRefusal(
  { event, steps, step, writtenAt }: Told,
  { start, startThen, isBooked }: VisitNow,
  { now, valueOf }: { readonly now: Date; readonly valueOf: ValueOf },
): string | null {
  if (indiaDate(start) !== indiaDate(startThen)) return "the visit moved off the day it was for";
  if (!AHEAD_OF_IT.has(event) || writtenAt >= startThen) return null;
  if (!isBooked || now >= start) return "the visit has begun";
  const waits = steps.filter(isWait).filter((wait) => actionsAfter(steps, wait).some(({ id }) => id === step));
  const hasCome = waits.some((wait) => {
    if (!("before" in wait.until) || wait.until.before !== "visit") return true;
    const before = cameIfBefore(wait, now, valueOf);
    return before === null || start.toISOString() < before;
  });
  if (waits.length > 0 && !hasCome) return "the visit moved, and its time has not come";
  const its = steps.find(({ id }) => id === step);
  const isForItsDay = its !== undefined && "late" in its && its.late === "same_day";
  return isForItsDay && indiaDate(writtenAt) !== indiaDate(now) ? "too late for the day it was for" : null;
}
