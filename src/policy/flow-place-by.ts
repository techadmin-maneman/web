// The last moment a call may be placed (docs/decisions/0441-calls-in-the-flows.md): one made ahead of a visit is never
// made on the visit's day, nor after the visit. And the calls that leaves no moment for.

import { addDays, indiaDate, indiaInstant } from "../lib/india-time.ts";
import { CALL_TIMES, rungBetween, type CallTimes } from "./calls.ts";
import { cameAt, hadCome, offsetOf, timeOf, type ValueOf } from "./flow-times.ts";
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
  /** The wait whose time it follows. */
  readonly wait: string;
  /** The last moment it may reach them. */
  readonly by: Date;
  /** The time of the visit it is ahead of; null where that is no visit. */
  readonly visit: Date | null;
}

/**
 * What a step with hours of its own is ahead of, and its last moment: the end of those hours the day before, where its
 * wait's time came on an earlier day, else what it is ahead of itself. So it is for whoever came once that time had gone
 * by, at a step only the wait's other way leads to: one both ways lead to has the words for the day before. Null for a
 * step ahead of nothing.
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
    const about = { wait: wait.id, visit };
    const isForTheDay = wentPast && !leadsTo(flow, wait.next, id);
    if (isForTheDay || indiaDate(came) >= indiaDate(moment)) return came < moment ? [{ ...about, by: moment }] : [];
    const dayBefore = addDays(indiaDate(moment), -1);
    return [{ ...about, by: indiaInstant(dayBefore, `${String(hours.to).padStart(2, "0")}:00`) }];
  });
  return ahead.toSorted((a, b) => a.by.getTime() - b.by.getTime())[0] ?? null;
}

const minuteOf = (time: string): number => {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  return 60 * hours + minutes;
};

/** The times ops set for the calls, as the settings stand. */
export const callTimesNow = (valueOf: ValueOf): CallTimes => ({
  opens: valueOf({ setting: "call_hours", key: "opens" }) ?? CALL_TIMES.opens,
  closes: valueOf({ setting: "call_hours", key: "closes" }) ?? CALL_TIMES.closes,
});

/**
 * Whether a call begun now can be placed at no minute before it is over: its hours never meet those ops set, or the next
 * of them come once `by`, the last moment it may reach them, or its longest is past.
 */
export function cannotRing(
  { hours }: Pick<Action, "hours">,
  {
    now,
    by,
    longest,
    times,
  }: { readonly now: Date; readonly by: Date | undefined; readonly longest: Date; readonly times: CallTimes },
): boolean {
  const between = hours === undefined ? null : rungBetween(hours, times);
  if (between === null) return true;
  const today = indiaDate(now);
  const minute = (now.getTime() - indiaInstant(today, "00:00").getTime()) / 60_000;
  const opensOn = (day: string) => new Date(indiaInstant(day, "00:00").getTime() + between.opens * 60_000);
  const later = minute < between.opens ? opensOn(today) : opensOn(addDays(today, 1));
  const next = minute >= between.opens && minute < between.closes ? now : later;
  return next >= longest || (by !== undefined && next >= by);
}

/**
 * The calls nobody is rung by, whenever their visit is: their own hours never meet those ops set, or a wait before one
 * ends the day before what it is ahead of, once that day's hours are over.
 */
export const neverRungIn = (flow: Steps, times: CallTimes, valueOf: ValueOf): string[] =>
  flow.steps.flatMap((step) => {
    if (step.kind !== "call" || step.off === true) return [];
    const between = rungBetween(step.hours, times);
    if (between === null) return [step.id];
    const endsTooLate = (wait: Wait): boolean => {
      const offset = isForMoment(wait) && "before" in wait.until ? offsetOf(wait, valueOf) : null;
      const isDayBefore = offset !== null && "days" in offset && offset.days === -1;
      return isDayBefore && minuteOf(timeOf(wait)) >= between.closes && leadsTo(flow, wait.next, step.id);
    };
    return flow.steps.filter(isWait).some(endsTooLate) ? [step.id] : [];
  });
