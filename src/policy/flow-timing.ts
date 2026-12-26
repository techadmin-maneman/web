// The messages that would go at a time their words deny (docs/decisions/0436-flows-as-data.md): ops change the words or
// the wait before a draft is published, and words are not approved that the waits in force deny. ./time-words.ts reads
// them.

import { textOf } from "./flow-edits.ts";
import { countsFromStep, waitsBefore } from "./flow-place.ts";
import type { Wait } from "./flow-walk.ts";
import { reachedFrom, type FlowDefinition, type FlowStep } from "./flows.ts";
import type { TimeNamed, TimeSaid } from "./time-words.ts";

type Message = Extract<FlowStep, { kind: "message" }>;

/** A message whose words name a time it would no longer go at. */
export interface Untrue {
  readonly step: string;
  /** The words that name it. */
  readonly word: string;
  /** The wait that changed it; null where its hour, how late it may go or a wait gone did. */
  readonly wait: string | null;
}

/**
 * The waits that say when a message goes: those it is judged by, and any other on the way that counts from something
 * else, as nothing says which of those ends last. One counted from the message itself is for the next time it goes.
 */
function heldBy(flow: FlowDefinition, message: Message): Wait[] {
  const byId = new Map(flow.steps.map((step) => [step.id, step]));
  const before = waitsBefore(flow, message.id);
  const countsOf = ({ until }: Wait) => {
    if ("events" in until) return textOf(until.events);
    return textOf("before" in until ? until.before : until.after);
  };
  const from = new Set(before.map(countsOf));
  const others = flow.steps.filter(
    (step): step is Wait =>
      step.kind === "wait" &&
      countsFromStep(step) !== message.id &&
      reachedFrom(byId, step.id).has(message.id) &&
      !from.has(countsOf(step)),
  );
  return [...before, ...others];
}

const lengthOf = ({ until }: Wait): string => textOf("events" in until ? until : { ...until, if_past: undefined });

/** When a message goes: its hour, how late it still may, and those waits. */
const goesBy = (message: Message, waits: readonly Wait[]): string =>
  textOf([message.goes, message.late, [...new Set(waits.map(lengthOf))].toSorted()]);

/**
 * How many hours before a visit, or after its start, are taken as its own day: no day of visits starts before 6 am
 * (./slot-times.ts), and one late in the day has its message held to it as it is sent (../queues/messaging.ts).
 */
const SAME_DAY_HOURS = 6;
/** How long before a visit "soon" is true, which is when a demo's reminder goes. */
export const SOON_MINUTES = 120;

type Timed = Exclude<Wait["until"], { events: unknown }>;
type Far = { readonly minutes: number } | { readonly days: number };

/** How far a wait is from its moment; null where a setting says. */
function farOf({ by }: Timed): Far | null {
  if ("days" in by) return typeof by.days === "number" ? { days: by.days } : null;
  const [length, minutes] = "hours" in by ? [by.hours, 60] : [by.minutes, 1];
  return typeof length === "number" ? { minutes: length * minutes } : null;
}

const DAY_HOURS = 24;
/** How long after a visit it can no longer be its day. */
const LATER_DAY_MINUTES = (DAY_HOURS - SAME_DAY_HOURS) * 60;

/** Whether a wait after a visit ends on its day; null where that turns on the visit's own hour. */
function isOnVisitDay(far: Far): boolean | null {
  if ("days" in far) return far.days === 0;
  if (far.minutes <= SAME_DAY_HOURS * 60) return true;
  return far.minutes >= LATER_DAY_MINUTES ? false : null;
}

/** How many days before a visit, or the end of a client's credits, words that name a day are true. */
const DAYS_BEFORE: Partial<Record<TimeNamed, number>> = { tomorrow: 1, today: 0 };

function isTrueBefore(time: TimeNamed, late: Message["late"], isVisit: boolean, far: Far): boolean | null {
  const day = DAYS_BEFORE[time];
  if ("days" in far) {
    // Sent late, on another day, the sender holds it back for its words.
    if (day === far.days) return late === "same_day" || null;
    return isVisit && (day !== undefined || time === "counted") ? false : null;
  }
  if (!isVisit || time === "yesterday" || time === "since" || time === "either") return null;
  // Nothing reads how many hours are counted: this near the visit they may be right.
  if (time === "counted") return far.minutes > SOON_MINUTES ? false : null;
  const isNear = far.minutes <= SAME_DAY_HOURS * 60;
  // Further off, the day turns on the visit's own hour, until it can be no other.
  if (!isNear && day !== undefined && far.minutes < (day + 1) * DAY_HOURS * 60) return null;
  const holds = time === "today" ? isNear : time === "soon" && far.minutes <= SOON_MINUTES;
  return holds && (late === "same_day" || late === "until_moment" || null);
}

function isTrueAfterVisit(time: TimeNamed, far: Far): boolean | null {
  if (time === "today") return isOnVisitDay(far);
  // By another day "yesterday" may be right, in hours as in days.
  return (time === "yesterday" || time === "since") && "minutes" in far && far.minutes < LATER_DAY_MINUTES
    ? false
    : null;
}

/**
 * Whether words that name a time are true of a message that goes after a wait, or not at all; null where nothing here
 * says, as "a few weeks on" from a wait of days, or "answer soon" the day before.
 */
function isTrue(time: TimeNamed, { late }: Message, { until }: Wait): boolean | null {
  if ("events" in until) return null;
  const far = farOf(until);
  if (far === null) return null;
  if ("before" in until) return isTrueBefore(time, late, until.before === "visit", far);
  return until.after === "visit" ? isTrueAfterVisit(time, far) : null;
}

/** The first time a message's words name that a wait before it denies; null where none is surely untrue. */
function deniedAt(flow: FlowDefinition, step: Message, said: readonly TimeSaid[]): Untrue | null {
  const waits = waitsBefore(flow, step.id);
  for (const { time, word } of said) {
    const wait = waits.find((each) => isTrue(time, step, each) === false);
    if (wait !== undefined) return { step: step.id, word, wait: wait.id };
  }
  return null;
}

/**
 * Each message a draft would send at another time than the version in force, while its words name one; one switched off
 * too, as it would go so once on again. One the version in force has not is told of where its words are surely untrue.
 */
export function untrueIn(
  was: FlowDefinition | null,
  now: FlowDefinition,
  times: ReadonlyMap<string, readonly TimeSaid[]>,
): Untrue[] {
  const old = new Map(was?.steps.flatMap((step) => (step.kind === "message" ? [[step.id, step] as const] : [])));
  return now.steps.flatMap((step): Untrue[] => {
    if (step.kind !== "message") return [];
    const before = old.get(step.id);
    if (was === null || before === undefined) {
      const denied = deniedAt(now, step, times.get(step.template) ?? []);
      return denied === null ? [] : [denied];
    }
    const [waits, had] = [heldBy(now, step), heldBy(was, before)];
    if (goesBy(step, waits) === goesBy(before, had)) return [];
    const isSure = ({ time }: TimeSaid) => waits.length > 0 && waits.every((wait) => isTrue(time, step, wait) === true);
    const said = times.get(step.template)?.find((each) => !isSure(each));
    if (said === undefined) return [];
    const known = new Set(had.map(lengthOf));
    return [{ step: step.id, word: said.word, wait: waits.find((wait) => !known.has(lengthOf(wait)))?.id ?? null }];
  });
}

/**
 * The first time a message's words would deny in a flow as it stands, for words about to be approved or gone back to: so
 * no message is held back as it is sent, unsaid, for words that never fitted. Null where none is surely untrue.
 */
export function deniedIn(flow: FlowDefinition, template: string, said: readonly TimeSaid[]): Untrue | null {
  const found = flow.steps.flatMap(
    (step) => (step.kind === "message" && step.template === template ? deniedAt(flow, step, said) : null) ?? [],
  );
  return found[0] ?? null;
}
