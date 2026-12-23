// The messages of a draft that would go at a time their words deny (docs/decisions/0436-flows-as-data.md): ops change the
// words or the wait before it is published. The words are read as they go out now (./time-words.ts).

import { textOf } from "./flow-edits.ts";
import { waitsBefore } from "./flow-place.ts";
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
 * else, as nothing says which of those ends last.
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
      step.kind === "wait" && reachedFrom(byId, step.id).has(message.id) && !from.has(countsOf(step)),
  );
  return [...before, ...others];
}

const lengthOf = ({ until }: Wait): string => textOf("events" in until ? until : { ...until, if_past: undefined });

/** When a message goes: its hour, how late it still may, and those waits. */
const goesBy = (message: Message, waits: readonly Wait[]): string =>
  textOf([message.goes, message.late, [...new Set(waits.map(lengthOf))].toSorted()]);

/** How many days before the visit words that name a day are true. */
const DAYS_BEFORE: Partial<Record<TimeNamed, number>> = { tomorrow: 1, today: 0 };

/** Whether words that name a day are surely true, whatever the version in force had: it goes on that day before the visit, or not at all. */
function isTrue({ time }: TimeSaid, message: Message, waits: readonly Wait[]): boolean {
  const days = DAYS_BEFORE[time];
  if (days === undefined || waits.length === 0 || message.late !== "same_day") return false;
  return waits.every(({ until }) => "before" in until && "days" in until.by && until.by.days === days);
}

/** Each message a draft would send at another time than the version in force, while its words name one; one switched off too, as it would go so once on again. */
export function untrueIn(
  was: FlowDefinition,
  now: FlowDefinition,
  times: ReadonlyMap<string, readonly TimeSaid[]>,
): Untrue[] {
  const old = new Map(was.steps.flatMap((step) => (step.kind === "message" ? [[step.id, step] as const] : [])));
  return now.steps.flatMap((step): Untrue[] => {
    const before = step.kind === "message" ? old.get(step.id) : undefined;
    if (step.kind !== "message" || before === undefined) return [];
    const [waits, had] = [heldBy(now, step), heldBy(was, before)];
    if (goesBy(step, waits) === goesBy(before, had)) return [];
    const said = times.get(step.template)?.find((each) => !isTrue(each, step, waits));
    if (said === undefined) return [];
    const known = new Set(had.map(lengthOf));
    return [{ step: step.id, word: said.word, wait: waits.find((wait) => !known.has(lengthOf(wait)))?.id ?? null }];
  });
}
